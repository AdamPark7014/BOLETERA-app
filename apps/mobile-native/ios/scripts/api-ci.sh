#!/usr/bin/env bash
# Levanta el API REAL de Black Ticket dentro del runner de macOS de GitHub, para que el simulador de iPhone/iPad
# vea los mismos datos que la app de verdad (no datos inventados): Postgres y Redis locales, migraciones del repo,
# seed demo del repo y el API compilado escuchando en http://localhost:4001 (la dirección que la app trae de fábrica).
#
# Uso (lo llama .github/workflows/ios-capturas.yml, una etapa por paso):
#   api-ci.sh bd         instala y arranca Postgres 16 y Redis (sin contraseña: solo escuchan en 127.0.0.1)
#   api-ci.sh preparar   genera Prisma, compila los paquetes y el API, aplica migraciones y siembra la demo
#   api-ci.sh arrancar   arranca el API en segundo plano y espera a que responda
#   api-ci.sh verificar  inicia sesión con las cinco cuentas demo (comprador, admin, promotor, taquilla, scanner)
#
# Endpoints públicos y organización: el API resuelve la organización por el Host (`tenant.service.ts`); con
# `localhost` cae en «demo-boletera», la del seed. La app llama a `localhost:4001`, así que NO hace falta mandar
# `x-tenant-host`.
#
# Credenciales: ninguna vive en el repo por este flujo. Los secretos del API (JWT, QR, interno) se inventan aquí con
# `openssl rand` y mueren con el runner; Postgres entra por `trust` en loopback. La contraseña de las cuentas demo ya
# vive en el seed del repo y se LEE de ahí al correr (se enmascara en el log y va a las pruebas por BT_CLAVE).
set -euo pipefail

RAIZ="${GITHUB_WORKSPACE:-$(cd "$(dirname "$0")/../../../.." && pwd)}"
TRABAJO="${RUNNER_TEMP:-/tmp}/bt-api"
LOGS="${LOGS_DIR:-$TRABAJO/logs}"
PG_PUERTO=5433
REDIS_PUERTO=6379
API_PUERTO=4001
BASE_URL="postgresql://postgres@127.0.0.1:${PG_PUERTO}/boletera?schema=public"
mkdir -p "$TRABAJO" "$LOGS"

aviso() { echo "::group::$*"; }
fin() { echo "::endgroup::"; }

# Las mismas variables para preparar y arrancar. Los límites de ráfaga se suben: es una base desechable y varias
# pantallas piden 6 o 7 cosas a la vez; un 429 ensuciaría las capturas.
entorno_api() {
  export DATABASE_URL="$BASE_URL"
  export REDIS_URL="redis://127.0.0.1:${REDIS_PUERTO}"
  export NODE_ENV=development
  export API_PORT="$API_PUERTO"
  export API_HOST=127.0.0.1
  export WEB_URL="http://localhost:3000"
  export THROTTLE_BURST_LIMIT=500
  export THROTTLE_LIMIT=10000
  if [ ! -f "$TRABAJO/secretos.env" ]; then
    {
      echo "JWT_SECRET=$(openssl rand -hex 32)"
      echo "TICKET_QR_SECRET=$(openssl rand -hex 32)"
      echo "INTERNAL_API_SECRET=$(openssl rand -hex 32)"
    } > "$TRABAJO/secretos.env"
    chmod 600 "$TRABAJO/secretos.env"
  fi
  set -a
  # shellcheck disable=SC1091
  . "$TRABAJO/secretos.env"
  set +a
}

etapa_bd() {
  aviso "Instalar Postgres 16 y Redis"
  # Con reintentos: brew a veces falla por red al bajar una botella.
  n=0
  until brew install postgresql@16 redis; do
    n=$((n + 1))
    [ "$n" -ge 3 ] && { echo "::error::brew no pudo instalar postgresql@16 y redis"; exit 1; }
    sleep 15
  done
  fin

  PG_BIN="$(brew --prefix postgresql@16)/bin"
  export PATH="$PG_BIN:$PATH"
  [ -n "${GITHUB_PATH:-}" ] && echo "$PG_BIN" >> "$GITHUB_PATH"

  aviso "Arrancar Postgres en el puerto $PG_PUERTO"
  rm -rf "$TRABAJO/pg"
  initdb -D "$TRABAJO/pg" -U postgres --auth=trust -E UTF8 --locale=en_US.UTF-8 > "$LOGS/initdb.log" 2>&1
  pg_ctl -D "$TRABAJO/pg" -o "-p $PG_PUERTO -c listen_addresses=127.0.0.1 -c unix_socket_directories=$TRABAJO -c max_connections=200" \
    -l "$LOGS/postgres.log" -w start
  createdb -h 127.0.0.1 -p "$PG_PUERTO" -U postgres boletera
  psql -h 127.0.0.1 -p "$PG_PUERTO" -U postgres -d boletera -tAc "select version()" | head -1
  fin

  aviso "Arrancar Redis en el puerto $REDIS_PUERTO"
  redis-server --port "$REDIS_PUERTO" --bind 127.0.0.1 --daemonize yes --save "" --appendonly no \
    --logfile "$LOGS/redis.log"
  sleep 1
  redis-cli -h 127.0.0.1 -p "$REDIS_PUERTO" ping
  fin
}

etapa_preparar() {
  cd "$RAIZ"
  entorno_api

  aviso "Generar el cliente de Prisma"
  pnpm --filter @boletera/database prisma:generate
  fin

  # Solo lo que el API necesita (crypto, payments, shared, venue-engine): los paquetes de las webs no se instalaron.
  aviso "Compilar los paquetes del workspace que usa el API"
  pnpm --filter "@boletera/api^..." --if-present run build
  fin

  aviso "Compilar el API"
  pnpm --filter @boletera/api run build
  test -f apps/api/dist/main.js
  fin

  aviso "Aplicar las migraciones"
  pnpm --filter @boletera/database exec prisma migrate deploy
  fin

  # El seed imprime un resumen con las cuentas: se manda a un archivo que NO se sube y, si falla, solo se muestran
  # las líneas de error (el log de Actions de un repo público lo ve cualquiera).
  aviso "Sembrar la demo (packages/database/scripts/seed.ts)"
  if ! (cd packages/database && node --import tsx scripts/seed.ts) > "$TRABAJO/seed.log" 2>&1; then
    echo "::error::El seed falló. Líneas de error:"
    grep -iE "error|exception|unique|violat" "$TRABAJO/seed.log" | head -20 || true
    exit 1
  fi
  echo "Seed terminado ($(wc -l < "$TRABAJO/seed.log" | tr -d ' ') líneas de resumen, no se muestran)."
  fin
}

etapa_arrancar() {
  cd "$RAIZ/apps/api"
  entorno_api
  aviso "Arrancar el API en 127.0.0.1:$API_PUERTO"
  nohup node dist/main.js > "$LOGS/api.log" 2>&1 &
  echo $! > "$TRABAJO/api.pid"
  disown || true
  for i in $(seq 1 90); do
    if curl -fsS -m 3 "http://127.0.0.1:${API_PUERTO}/api/v1/health" > /dev/null 2>&1; then
      echo "API listo tras ~${i} s (pid $(cat "$TRABAJO/api.pid"))."
      fin
      return 0
    fi
    if ! kill -0 "$(cat "$TRABAJO/api.pid")" 2>/dev/null; then
      echo "::error::El API murió al arrancar. Últimas líneas:"
      tail -n 40 "$LOGS/api.log" || true
      exit 1
    fi
    sleep 1
  done
  echo "::error::El API no respondió en 90 s. Últimas líneas:"
  tail -n 40 "$LOGS/api.log" || true
  exit 1
}

# La contraseña demo se lee del seed del repo (la única copia que ya existe), se enmascara y se guarda para el
# resto del trabajo en BT_CLAVE.
leer_clave_demo() {
  local clave
  clave="$(grep -oE "bcrypt\.hash\('[^']+'" "$RAIZ/packages/database/scripts/seed.ts" | head -1 | sed -E "s/bcrypt\.hash\('([^']+)'/\1/")"
  if [ -z "$clave" ]; then
    echo "::error::No se encontró la contraseña de las cuentas demo en el seed (¿cambió bcrypt.hash(...)?)"
    exit 1
  fi
  echo "::add-mask::$clave"
  if [ -n "${GITHUB_ENV:-}" ]; then echo "BT_CLAVE=$clave" >> "$GITHUB_ENV"; fi
  BT_CLAVE="$clave"
}

etapa_verificar() {
  leer_clave_demo
  aviso "Iniciar sesión con las cinco cuentas demo"
  local fallo=0
  for rol in comprador admin promotor taquilla scanner; do
    local salida="$TRABAJO/login-$rol.json"
    local cuerpo
    cuerpo="$(printf '{"email":"%s@demo.boletera.com","password":"%s"}' "$rol" "$BT_CLAVE")"
    local codigo
    codigo="$(curl -sS -m 30 -o "$salida" -w '%{http_code}' -H 'content-type: application/json' \
      -d "$cuerpo" "http://127.0.0.1:${API_PUERTO}/api/v1/auth/login" || echo 000)"
    if [ "$codigo" = "201" ] || [ "$codigo" = "200" ]; then
      local rol_api
      rol_api="$(python3 -c "import json,sys; print(json.load(open(sys.argv[1]))['user']['role'])" "$salida" 2>/dev/null || echo '?')"
      echo "  $rol -> HTTP $codigo, rol $rol_api"
    else
      echo "  $rol -> HTTP $codigo (FALLÓ)"
      fallo=1
    fi
  done
  fin
  if [ "$fallo" -ne 0 ]; then
    echo "::error::Alguna cuenta demo no pudo entrar al API. Últimas líneas del API:"
    tail -n 30 "$LOGS/api.log" || true
    exit 1
  fi
}

case "${1:-}" in
  bd) etapa_bd ;;
  preparar) etapa_preparar ;;
  arrancar) etapa_arrancar ;;
  verificar) etapa_verificar ;;
  *) echo "Uso: api-ci.sh bd|preparar|arrancar|verificar" >&2; exit 2 ;;
esac
