#!/usr/bin/env bash
# El API REAL de Black Ticket dentro de un runner Linux (ubuntu) de GitHub, para el emulador de Android.
#
# La siembra y todo lo demás NO se duplican: este archivo solo cambia la etapa `bd` (Postgres y Redis), que en
# `apps/mobile-native/ios/scripts/api-ci.sh` usa `brew` (macOS). Cualquier otra etapa (clave, preparar, arrancar,
# verificar, cuenta-vacia, pagos-demo, rearmar-espera) se pasa tal cual a ese script, con las mismas contraseñas
# inventadas en el runner (`openssl rand`, enmascaradas) y la misma siembra de prueba (`seed-ci.ts`).
#
# El API escucha en 127.0.0.1:4001; el emulador lo ve en http://10.0.2.2:4001/api/v1 (la dirección que la app de
# depuración trae de fábrica). Nada de esto toca producción ni secretos: es la base desechable de esta máquina.
#
# Uso:  api-ci-linux.sh clave|bd|preparar|arrancar|verificar|cuenta-vacia|pagos-demo|rearmar-espera
set -euo pipefail

RAIZ="${GITHUB_WORKSPACE:-$(cd "$(dirname "$0")/../../../.." && pwd)}"
API_CI="$RAIZ/apps/mobile-native/ios/scripts/api-ci.sh"
TRABAJO="${RUNNER_TEMP:-/tmp}/bt-api"
LOGS="${LOGS_DIR:-$TRABAJO/logs}"
PG_PUERTO=5433
REDIS_PUERTO=6379
API_PUERTO=4001
mkdir -p "$TRABAJO" "$LOGS"

# El emulador llama al API como `10.0.2.2:4001`: ese host no es ninguna tienda y el API contestaba 404 «Tenant not found»
# (Inicio y Buscar salían vacíos). `API_TENANT_HOSTS` (ver `apiHostAlias` en apps/api/src/modules/tenant/tenant.service.ts)
# resuelve ese host como la tienda de pruebas. Se exporta aquí para que lo herede el `node` de la etapa `arrancar`.
export API_TENANT_HOSTS="10.0.2.2=localhost"

aviso() { echo "::group::$*"; }
fin() { echo "::endgroup::"; }

etapa_bd() {
  aviso "Postgres y Redis en Linux"
  PG_BIN=""
  for d in /usr/lib/postgresql/*/bin; do
    [ -x "$d/initdb" ] && PG_BIN="$d"
  done
  if [ -z "$PG_BIN" ]; then
    sudo apt-get update -y > "$LOGS/apt-update.log" 2>&1 || true
    sudo apt-get install -y postgresql postgresql-client > "$LOGS/apt-postgres.log" 2>&1
    for d in /usr/lib/postgresql/*/bin; do
      [ -x "$d/initdb" ] && PG_BIN="$d"
    done
  fi
  [ -n "$PG_BIN" ] || { echo "::error::No hay binarios de Postgres (initdb) en el runner"; exit 1; }
  export PATH="$PG_BIN:$PATH"
  [ -n "${GITHUB_PATH:-}" ] && echo "$PG_BIN" >> "$GITHUB_PATH"
  echo "Postgres en $PG_BIN"

  if ! command -v redis-server > /dev/null 2>&1; then
    sudo apt-get update -y > "$LOGS/apt-update.log" 2>&1 || true
    sudo apt-get install -y redis-server redis-tools > "$LOGS/apt-redis.log" 2>&1
  fi
  fin

  aviso "Arrancar Postgres en el puerto $PG_PUERTO"
  rm -rf "$TRABAJO/pg"
  initdb -D "$TRABAJO/pg" -U postgres --auth=trust -E UTF8 --locale=C.UTF-8 > "$LOGS/initdb.log" 2>&1
  pg_ctl -D "$TRABAJO/pg" -o "-p $PG_PUERTO -c listen_addresses=127.0.0.1 -c unix_socket_directories=$TRABAJO -c max_connections=200 -c fsync=off" \
    -l "$LOGS/postgres.log" -w start
  createdb -h 127.0.0.1 -p "$PG_PUERTO" -U postgres boletera
  psql -h 127.0.0.1 -p "$PG_PUERTO" -U postgres -d boletera -tAc "select version()" | head -1
  fin

  aviso "Arrancar Redis en el puerto $REDIS_PUERTO"
  if redis-cli -h 127.0.0.1 -p "$REDIS_PUERTO" ping > /dev/null 2>&1; then
    echo "Redis ya estaba arriba en $REDIS_PUERTO (lo dejó apt)."
  else
    redis-server --port "$REDIS_PUERTO" --bind 127.0.0.1 --daemonize yes --save "" --appendonly no \
      --logfile "$LOGS/redis.log"
    sleep 1
  fi
  redis-cli -h 127.0.0.1 -p "$REDIS_PUERTO" ping
  fin
}

# Lo que ve la app del emulador: el catálogo con `Host: 10.0.2.2:4001` debe dar 200 y traer eventos. Si no, el recorrido
# sacaría «No pudimos cargar la cartelera» en todo el perfil comprador, y es mejor fallar aquí que 1 h de emulador después.
etapa_alias_emulador() {
  aviso "Catálogo visto como lo ve el emulador (Host: 10.0.2.2:${API_PUERTO})"
  local salida="$TRABAJO/discovery-emulador.json" codigo
  codigo="$(curl -sS -m 30 -o "$salida" -w '%{http_code}' -H "Host: 10.0.2.2:${API_PUERTO}" \
    "http://127.0.0.1:${API_PUERTO}/api/v1/discovery/events" || echo 000)"
  local n
  n="$(python3 - "$salida" <<'PY' 2>/dev/null || echo 0
import json, sys
d = json.load(open(sys.argv[1]))
def cuenta(x):
    if isinstance(x, list):
        return len(x)
    if isinstance(x, dict):
        for k in ("items", "events", "data", "results", "eventos"):
            if isinstance(x.get(k), list):
                return len(x[k])
    return 0
print(cuenta(d))
PY
)"
  echo "  discovery/events con Host 10.0.2.2 -> HTTP $codigo, eventos: $n"
  fin
  if [ "$codigo" != "200" ] || [ "${n:-0}" -lt 1 ]; then
    echo "::error::El API no resuelve el host 10.0.2.2 (HTTP $codigo, $n eventos). Revisa API_TENANT_HOSTS."
    head -c 400 "$salida" || true
    echo
    tail -n 20 "$LOGS/api.log" 2>/dev/null || true
    exit 1
  fi
}

case "${1:-}" in
  bd) etapa_bd ;;
  verificar)
    bash "$API_CI" verificar
    etapa_alias_emulador
    ;;
  "") echo "Uso: api-ci-linux.sh clave|bd|preparar|arrancar|verificar|cuenta-vacia|pagos-demo|rearmar-espera" >&2; exit 2 ;;
  *) exec bash "$API_CI" "$@" ;;
esac
