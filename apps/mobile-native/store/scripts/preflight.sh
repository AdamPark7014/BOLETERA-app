#!/usr/bin/env bash
# Pre-vuelo de la build de tienda de Black Ticket (compuertas 6, 9 y 12 del skill publicar-apps-tiendas).
#   uso: preflight.sh <estricto 0|1>
# Lee API_BASE_URL, WEB_BASE_URL y SOPORTE_EMAIL del entorno (el flujo ya cargó produccion.env).
# Estricto (envío a revisión / producción): cualquier falla corta con error.
# No estricto (prueba interna / TestFlight): las mismas fallas salen como aviso.
set -uo pipefail
ESTRICTO="${1:-0}"
FALLAS=0
TMP="$(mktemp -d)"

malo() {
  FALLAS=$((FALLAS + 1))
  if [ "$ESTRICTO" = "1" ]; then echo "::error::$*"; else echo "::warning::$*"; fi
}
ok() { echo "  ok  $*"; }

for v in API_BASE_URL WEB_BASE_URL SOPORTE_EMAIL; do
  val="${!v:-}"
  if [ -z "$val" ]; then malo "$v está vacío (se pone en apps/mobile-native/store/produccion.env)"; continue; fi
  if echo "$val" | grep -qiE 'localhost|127\.0\.0\.1|10\.0\.2\.2|dominio\.mx|REPLACE_|example\.|changeme|lorem'; then
    malo "$v=$val parece de prueba o marcador"; continue
  fi
  ok "$v=$val"
done
for v in API_BASE_URL WEB_BASE_URL; do
  val="${!v:-}"
  if [ -n "$val" ] && ! echo "$val" | grep -q '^https://'; then malo "$v debe ser https:// (vale: $val)"; fi
done

consulta() { # url archivo → código HTTP
  curl -s -L --max-redirs 3 -m 25 -o "$2" -w '%{http_code}' "$1" 2>/dev/null || echo 000
}

if [ -n "${API_BASE_URL:-}" ]; then
  code="$(consulta "$API_BASE_URL/health" "$TMP/health")"
  if [ "$code" = "200" ]; then ok "API $API_BASE_URL/health → 200 sin sesión"; else malo "API $API_BASE_URL/health responde $code sin sesión (debe ser 200; ¿sigue el portero del entorno de prueba?)"; fi
fi

if [ -n "${WEB_BASE_URL:-}" ]; then
  for ruta in privacidad terminos ayuda; do
    code="$(consulta "$WEB_BASE_URL/$ruta" "$TMP/$ruta")"
    if [ "$code" != "200" ]; then malo "$WEB_BASE_URL/$ruta responde $code sin sesión (Apple y Google exigen que abra sin login)"; continue; fi
    if grep -qiE 'Borrador pendiente|\[X\]|\[soporte@|dominio\.mx|\[Legal' "$TMP/$ruta"; then
      malo "$WEB_BASE_URL/$ruta abre pero sigue siendo BORRADOR con marcadores (revisión legal pendiente)"
    else
      ok "$WEB_BASE_URL/$ruta → 200 y sin marcadores"
    fi
  done
fi

rm -rf "$TMP"
if [ "$FALLAS" -gt 0 ]; then
  echo "Pre-vuelo: $FALLAS falla(s)."
  [ "$ESTRICTO" = "1" ] && exit 1
fi
echo "Pre-vuelo terminado."
exit 0
