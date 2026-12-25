#!/usr/bin/env bash
# Levanta el API REAL de Black Ticket dentro del runner de macOS de GitHub, para que el simulador de iPhone/iPad
# vea el servidor de verdad (no pantallas inventadas): Postgres y Redis locales, migraciones del repo, una siembra de
# PRUEBA y el API compilado escuchando en http://localhost:4001 (la dirección que la app trae de fábrica).
#
# Uso (lo llama .github/workflows/ios-capturas.yml, una etapa por paso):
#   api-ci.sh clave      inventa la contraseña de las cuentas de prueba, la enmascara y la deja en BT_CLAVE
#   api-ci.sh bd         instala y arranca Postgres 16 y Redis (sin contraseña: solo escuchan en 127.0.0.1)
#   api-ci.sh preparar   genera Prisma, compila los paquetes y el API, aplica migraciones y siembra
#   api-ci.sh arrancar   arranca el API en segundo plano y espera a que responda
#   api-ci.sh verificar  inicia sesión con las cuentas de prueba (comprador, admin, promotor, taquilla, scanner, gerente, finanzas) y comprueba
#                        que lo sembrado llega (mapa y asientos, búsqueda de la puerta, «Entregar»; y, como aviso, los
#                        abonos, la liga de la lista de espera y las dos secciones del promotor)
#   api-ci.sh rearmar-espera  renueva 55 min el plazo de la liga de la lista de espera de prueba (lo llama el vigía de
#                        enlaces de `capturas-ios.sh` antes de abrir `boletera://espera/…`)
#   api-ci.sh cuenta-vacia    (ronda 7) registra por el API la cuenta de comprador `vacio@<dominio>` SIN boletos ni órdenes,
#                        con la misma contraseña inventada del runner: sirve para fotografiar los estados «vacío» del
#                        comprador (Boletos sin boletos). No es siembra: es un registro normal contra la base desechable.
#   api-ci.sh pagos-demo      (ronda 7) comprueba que el API del runner está en MODO DEMOSTRACIÓN de pagos (la compra de las
#                        capturas necesita `payments/config` con demo=true y la ruta `orders/:id/demo-confirm`); solo avisa
#
# Endpoints públicos y organización: el API resuelve la organización por el Host (`tenant.service.ts`); con
# `localhost` cae en «demo-boletera», la que crea la siembra. La app llama a `localhost:4001`, así que NO hace falta
# mandar `x-tenant-host`.
#
# Credenciales y seeders (regla de Adam, 13-12-2026): el seed con las cuentas demo REALES vive fuera de GitHub
# (`packages/database/scripts/seed.ts` está en .gitignore) y este flujo NO lo usa. La siembra de CI es
# `packages/database/scripts/seed-ci.ts`: solo el motor, con datos obviamente falsos (@ci.example.com, nombres
# genéricos) y sin ninguna contraseña escrita. La contraseña se inventa aquí con `openssl rand`, se enmascara en el
# log y muere con el runner; los secretos del API (JWT, QR, interno) también. Nada de esto toca producción ni el
# servidor: es la base desechable de esta máquina virtual.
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

  # La siembra de CI (solo motor, datos falsos). La contraseña viene de la etapa `clave`; el seed se niega a correr
  # si falta o si DATABASE_URL no apunta a esta máquina. Su salida va a un archivo que NO se sube.
  aviso "Sembrar los datos de prueba (packages/database/scripts/seed-ci.ts)"
  : "${BT_CLAVE:?falta BT_CLAVE: corre antes la etapa clave}"
  if ! (cd packages/database && CI_SEED_PASSWORD="$BT_CLAVE" node --import tsx scripts/seed-ci.ts) > "$TRABAJO/seed.log" 2>&1; then
    echo "::error::La siembra falló. Líneas de error:"
    grep -iE "error|exception|unique|violat|falta|se niega" "$TRABAJO/seed.log" | head -20 || true
    exit 1
  fi
  tail -n 1 "$TRABAJO/seed.log"
  fin
}

etapa_arrancar() {
  cd "$RAIZ/apps/api"
  entorno_api
  aviso "Arrancar el API en 127.0.0.1:$API_PUERTO"
  # Registro de diagnóstico SOLO para las capturas: cada respuesta 4xx/5xx del API deja «[HTTP] código método ruta» en api.log
  # (sin cuerpos, sin cabeceras, sin tokens). Sirve para saber qué llamada deja a la app en «Tu sesión venció».
  cat > "$LOGS/http-errores.cjs" <<'JS'
const http = require('http');
const emitir = http.Server.prototype.emit;
http.Server.prototype.emit = function (evento, req, res) {
  if (evento === 'request' && res && req) {
    res.on('finish', () => {
      if (res.statusCode >= 400) {
        console.log('[HTTP] ' + res.statusCode + ' ' + req.method + ' ' + String(req.url).split('?')[0]);
      }
    });
  }
  return emitir.apply(this, arguments);
};
JS
  nohup node -r "$LOGS/http-errores.cjs" dist/main.js > "$LOGS/api.log" 2>&1 &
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

# Contraseña de las cuentas de prueba: nace aquí, se enmascara y se guarda para el resto del trabajo en BT_CLAVE
# (GITHUB_ENV). No existe en ningún archivo del repo.
etapa_clave() {
  local clave
  clave="$(openssl rand -hex 12)"
  echo "::add-mask::$clave"
  if [ -n "${GITHUB_ENV:-}" ]; then
    echo "BT_CLAVE=$clave" >> "$GITHUB_ENV"
  fi
  echo "Contraseña de prueba generada (${#clave} caracteres, enmascarada)."
}

etapa_verificar() {
  : "${BT_CLAVE:?falta BT_CLAVE: corre antes la etapa clave}"
  local dominio="${CI_SEED_DOMINIO:-ci.example.com}"
  aviso "Iniciar sesión con las siete cuentas de prueba"
  local fallo=0
  for rol in comprador admin promotor taquilla scanner gerente finanzas; do
    local salida="$TRABAJO/login-$rol.json"
    local cuerpo
    cuerpo="$(printf '{"email":"%s@%s","password":"%s"}' "$rol" "$dominio" "$BT_CLAVE")"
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
    echo "::error::Alguna cuenta de prueba no pudo entrar al API. Últimas líneas del API:"
    tail -n 30 "$LOGS/api.log" || true
    exit 1
  fi
  etapa_datos
}

# Antes de gastar ~1 h de simulador: que lo sembrado llegue como la app lo necesita. Si algo de esto falla, las
# capturas saldrían vacías o cruzadas, así que es un error y no un aviso.
etapa_datos() {
  local base="http://localhost:${API_PUERTO}/api/v1"
  aviso "Comprobar los datos sembrados (mapa del recinto, asientos, puerta y entrega)"
  local fallo=0

  # 1. El evento con mapa trae su plano con asientos y la lista de estados por asiento.
  local ficha="$TRABAJO/ficha-mapa.json"
  curl -sS -m 30 -o "$ficha" "$base/discovery/events/gala-en-el-foro-de-prueba" || true
  local datos
  datos="$(python3 - "$ficha" <<'PY' 2>/dev/null || echo "0 0 -"
import json, sys
f = json.load(open(sys.argv[1]))
e = f.get('event', f)
mapa = (e.get('seatMap') or {}).get('snapshotData') or {}
secs = mapa.get('sections') or []
asientos = sum(len(s.get('seats') or []) for s in secs)
print(len(secs), asientos, e.get('id', '-'))
PY
)"
  local secciones asientos evento_mapa
  read -r secciones asientos evento_mapa <<< "$datos"
  echo "  mapa: $secciones secciones, $asientos asientos (evento $evento_mapa)"
  if [ "${secciones:-0}" -lt 4 ] || [ "${asientos:-0}" -lt 100 ]; then
    echo "::error::El evento con mapa no trae su plano (secciones=$secciones, asientos=$asientos)."
    fallo=1
  else
    local estados="$TRABAJO/asientos-mapa.json"
    curl -sS -m 30 -o "$estados" "$base/inventory/${evento_mapa}/seats?limit=5000" || true
    local resumen
    resumen="$(python3 - "$estados" <<'PY' 2>/dev/null || echo "0 0 0 0"
import json, sys
d = json.load(open(sys.argv[1]))
it = d.get('items') or []
c = lambda st: sum(1 for i in it if i.get('status') == st)
print(len(it), c('AVAILABLE'), c('SOLD'), c('HELD'))
PY
)"
    local total libres vendidos apartados
    read -r total libres vendidos apartados <<< "$resumen"
    echo "  asientos con estado: $total (libres $libres, vendidos $vendidos, apartados $apartados)"
    if [ "${total:-0}" -lt 100 ] || [ "${libres:-0}" -lt 1 ] || [ "${vendidos:-0}" -lt 1 ]; then
      echo "::error::El inventario por asiento no cuadra con el mapa (total=$total, libres=$libres, vendidos=$vendidos)."
      fallo=1
    fi
  fi

  # 2. La función de hoy: la puerta encuentra compradores y «Entregar» encuentra órdenes.
  local hoy="$TRABAJO/ficha-hoy.json"
  curl -sS -m 30 -o "$hoy" "$base/discovery/events/funcion-de-hoy" || true
  local evento_hoy
  evento_hoy="$(python3 -c "import json,sys; f=json.load(open(sys.argv[1])); print((f.get('event', f)).get('id',''))" "$hoy" 2>/dev/null || true)"
  local token_puerta token_taquilla
  token_puerta="$(python3 -c "import json,sys; print(json.load(open(sys.argv[1])).get('accessToken',''))" "$TRABAJO/login-scanner.json" 2>/dev/null || true)"
  token_taquilla="$(python3 -c "import json,sys; print(json.load(open(sys.argv[1])).get('accessToken',''))" "$TRABAJO/login-taquilla.json" 2>/dev/null || true)"
  if [ -n "$evento_hoy" ] && [ -n "$token_puerta" ]; then
    local busqueda="$TRABAJO/puerta-busqueda.json"
    curl -sS -m 30 -o "$busqueda" -H "Authorization: Bearer $token_puerta" \
      "$base/access/events/${evento_hoy}/lookup?q=pruebas" || true
    local encontrados
    encontrados="$(python3 -c "import json,sys; print(len(json.load(open(sys.argv[1])).get('tickets') or []))" "$busqueda" 2>/dev/null || echo 0)"
    echo "  puerta: la búsqueda «pruebas» trae $encontrados boletos"
    if [ "${encontrados:-0}" -lt 3 ]; then
      echo "::error::La búsqueda de la puerta no trae a los compradores de la función de hoy."
      fallo=1
    fi
  else
    echo "::error::No se pudo preparar la comprobación de la puerta (evento de hoy o sesión del scanner)."
    fallo=1
  fi
  if [ -n "$token_taquilla" ]; then
    local entrega="$TRABAJO/entrega-busqueda.json"
    curl -sS -m 30 -o "$entrega" -H "Authorization: Bearer $token_taquilla" -H 'content-type: application/json' \
      -d '{"q":"pruebas"}' "$base/taquilla/willcall/lookup" || true
    local ordenes
    ordenes="$(python3 -c "import json,sys; d=json.load(open(sys.argv[1])); print(len(d) if isinstance(d,list) else 0)" "$entrega" 2>/dev/null || echo 0)"
    echo "  entrega: la búsqueda «pruebas» trae $ordenes órdenes"
    if [ "${ordenes:-0}" -lt 3 ]; then
      echo "::error::«Entregar» no encuentra las órdenes de prueba."
      fallo=1
    fi
  else
    echo "::error::No se pudo preparar la comprobación de «Entregar» (sesión de taquilla)."
    fallo=1
  fi

  # 3. Lo que alimenta las pantallas de la ronda 4 (abonos, aviso de la lista de espera y las dos secciones del
  #    promotor). Son AVISOS y no errores: si falta algo, esa captura saldrá omitida con su motivo y el resto no se pierde.
  local abonos
  abonos="$(curl -sS -m 30 "$base/season/public/demo-boletera" 2>/dev/null \
    | python3 -c "import json,sys; print(len(json.load(sys.stdin).get('passes') or []))" 2>/dev/null || echo 0)"
  echo "  abonos: $abonos a la venta"
  [ "${abonos:-0}" -ge 1 ] || echo "::warning::No hay abonos a la venta: las capturas de «Abonos de temporada» saldrán vacías."

  local espera
  espera="$(curl -sS -m 30 -o /dev/null -w '%{http_code}' "$base/waitlist/claim/ci-espera-prueba-0001" || echo 000)"
  echo "  lista de espera: la liga de prueba responde HTTP $espera"
  [ "$espera" = "200" ] || echo "::warning::La liga de la lista de espera de prueba no responde 200 (HTTP $espera): no habrá captura del aviso."

  local token_promotor
  token_promotor="$(python3 -c "import json,sys; print(json.load(open(sys.argv[1])).get('accessToken',''))" "$TRABAJO/login-promotor.json" 2>/dev/null || true)"
  if [ -n "$token_promotor" ] && [ -n "$evento_hoy" ]; then
    local tipos="$TRABAJO/promotor-tipos.json" resumen_promotor="$TRABAJO/promotor-resumen.json"
    curl -sS -m 30 -o "$tipos" -H "Authorization: Bearer $token_promotor" \
      "$base/promoter/events/${evento_hoy}/buyer-types" || true
    curl -sS -m 30 -o "$resumen_promotor" -H "Authorization: Bearer $token_promotor" \
      "$base/promoter/events/${evento_hoy}/summary" || true
    local n_tipos n_dias
    n_tipos="$(python3 -c "import json,sys; print(len(json.load(open(sys.argv[1])).get('types') or []))" "$tipos" 2>/dev/null || echo 0)"
    n_dias="$(python3 -c "import json,sys; print(len(json.load(open(sys.argv[1])).get('door') or []))" "$resumen_promotor" 2>/dev/null || echo 0)"
    echo "  promotor (función de hoy): $n_tipos tipos de comprador, $n_dias días de puerta"
    [ "${n_tipos:-0}" -ge 2 ] || echo "::warning::El promotor ve menos de 2 tipos de comprador: no saldrá «Por tipo de comprador»."
    [ "${n_dias:-0}" -ge 1 ] || echo "::warning::El promotor no ve lecturas de puerta: no saldrá «Puerta por día»."
  else
    echo "::warning::No se pudo comprobar lo del promotor (sesión o evento de hoy)."
  fi
  fin
  if [ "$fallo" -ne 0 ]; then
    echo "Últimas líneas del API:"
    tail -n 30 "$LOGS/api.log" || true
    exit 1
  fi
}

# Renueva el plazo de la liga de la lista de espera de prueba (la siembra la deja vigente unas horas, pero un grupo de
# capturas dura más): la deja «NOTIFIED», con su token y 55 minutos por delante, para que el aviso salga con un reloj
# realista. Lo llama el vigía de enlaces de `capturas-ios.sh` justo antes de abrir la liga. Solo toca esta base desechable.
etapa_rearmar_espera() {
  local dominio="${CI_SEED_DOMINIO:-ci.example.com}"
  if ! command -v psql > /dev/null 2>&1; then
    echo "::warning::psql no está en el PATH: no se renovó el plazo de la lista de espera."
    return 0
  fi
  psql -h 127.0.0.1 -p "$PG_PUERTO" -U postgres -d boletera -v ON_ERROR_STOP=1 -q -c \
    "UPDATE \"WaitlistEntry\" SET status = 'NOTIFIED', \"claimToken\" = 'ci-espera-prueba-0001', \
     \"notifiedAt\" = (now() AT TIME ZONE 'utc'), \
     \"claimExpiresAt\" = (now() AT TIME ZONE 'utc') + interval '55 minutes' \
     WHERE email = 'espera.pruebas@${dominio}'" \
    || echo "::warning::No se pudo renovar el plazo de la lista de espera."
}

# R7: la cuenta del comprador SIN nada (estados vacíos). Es el registro normal de la app (`POST auth/register`) contra la base
# desechable; el correo es @ci.example.com y la contraseña la inventada del runner (BT_CLAVE, enmascarada). Idempotente.
etapa_cuenta_vacia() {
  : "${BT_CLAVE:?falta BT_CLAVE: corre antes la etapa clave}"
  local dominio="${CI_SEED_DOMINIO:-ci.example.com}"
  local salida="$TRABAJO/registro-vacio.json"
  local cuerpo
  cuerpo="$(printf '{"email":"vacio@%s","password":"%s","firstName":"Cuenta","lastName":"Vacia","acceptTerms":true}' "$dominio" "$BT_CLAVE")"
  local codigo
  codigo="$(curl -sS -m 30 -o "$salida" -w '%{http_code}' -H 'content-type: application/json' \
    -d "$cuerpo" "http://127.0.0.1:${API_PUERTO}/api/v1/auth/register" || echo 000)"
  case "$codigo" in
    200|201) echo "Cuenta vacio@$dominio registrada (HTTP $codigo)." ;;
    409) echo "La cuenta vacio@$dominio ya existía (HTTP 409): se usa tal cual." ;;
    *) echo "::warning::No se pudo registrar vacio@$dominio (HTTP $codigo): los estados «vacío» del comprador saldrán con la cuenta normal." ;;
  esac
}

# R7: la compra de las capturas (`testCompra`) solo funciona si el API dice que los pagos son de demostración. Con
# NODE_ENV=development y sin credenciales del banco ni cuenta de pasarela en la siembra, lo es; si algún día la siembra crea una
# pasarela real, esto avisa ANTES de gastar el simulador. Nunca falla: solo avisa.
etapa_pagos_demo() {
  local base="http://localhost:${API_PUERTO}/api/v1"
  aviso "Comprobar que los pagos del runner son de demostración"
  local salida="$TRABAJO/pagos-config.json"
  local codigo
  codigo="$(curl -sS -m 30 -o "$salida" -w '%{http_code}' "$base/payments/config" || echo 000)"
  if [ "$codigo" = "200" ]; then
    local demo
    demo="$(python3 -c "import json,sys; d=json.load(open(sys.argv[1])); d=d.get('data', d); print(str(d.get('demo')).lower())" "$salida" 2>/dev/null || echo '?')"
    echo "  payments/config -> HTTP 200, demo=$demo"
    if [ "$demo" != "true" ]; then
      echo "::warning::payments/config no dice demo=true: la compra completa de las capturas no podrá simular el pago (no hay «Simular pago» ni demo-confirm)."
    fi
  else
    echo "::warning::payments/config devolvió HTTP $codigo: no se pudo comprobar el modo de pagos de demostración."
  fi
  fin
}

case "${1:-}" in
  clave) etapa_clave ;;
  bd) etapa_bd ;;
  preparar) etapa_preparar ;;
  arrancar) etapa_arrancar ;;
  verificar) etapa_verificar ;;
  rearmar-espera) etapa_rearmar_espera ;;
  cuenta-vacia) etapa_cuenta_vacia ;;
  pagos-demo) etapa_pagos_demo ;;
  *) echo "Uso: api-ci.sh clave|bd|preparar|arrancar|verificar|rearmar-espera|cuenta-vacia|pagos-demo" >&2; exit 2 ;;
esac
