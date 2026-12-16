#!/usr/bin/env bash
# Crea (o deja igual) los registros A de blackticketapp.com hacia el Hetzner, por la API de Cloudflare.
# Solo DNS (nube gris): Traefik saca sus certificados con HTTP-01 y ve la IP real del visitante.
#
# Uso: bash infra/prueba/dns-cloudflare.sh
# Credenciales: C:\dev\secrets\cloudflare\production.env (CLOUDFLARE_EMAIL + CLOUDFLARE_API_KEY), nunca en el repo.
set -euo pipefail

ENV_FILE="${CF_ENV_FILE:-/c/dev/secrets/cloudflare/production.env}"
set -a
# shellcheck disable=SC1090
. "$ENV_FILE"
set +a

ZONA_NOMBRE=blackticketapp.com
IP="${BT_IP:-5.78.215.109}"
NOMBRES=(blackticketapp.com boletos admin taquilla api)

cf() {
  curl -sS -H "X-Auth-Email: $CLOUDFLARE_EMAIL" -H "X-Auth-Key: $CLOUDFLARE_API_KEY" \
    -H 'Content-Type: application/json' "$@"
}

ZONA=$(cf "https://api.cloudflare.com/client/v4/zones?name=$ZONA_NOMBRE" | python -c 'import sys,json;print(json.load(sys.stdin)["result"][0]["id"])')

for n in "${NOMBRES[@]}"; do
  fqdn="$n"
  [[ "$n" == "$ZONA_NOMBRE" ]] || fqdn="$n.$ZONA_NOMBRE"
  existente=$(cf "https://api.cloudflare.com/client/v4/zones/$ZONA/dns_records?type=A&name=$fqdn" |
    python -c 'import sys,json;r=json.load(sys.stdin)["result"];print(r[0]["id"]+" "+r[0]["content"] if r else "")')
  cuerpo="{\"type\":\"A\",\"name\":\"$fqdn\",\"content\":\"$IP\",\"ttl\":300,\"proxied\":false,\"comment\":\"Black Ticket entorno de prueba\"}"
  if [[ -z "$existente" ]]; then
    cf -X POST "https://api.cloudflare.com/client/v4/zones/$ZONA/dns_records" --data "$cuerpo" |
      python -c "import sys,json;d=json.load(sys.stdin);print('$fqdn', 'creado' if d['success'] else d['errors'])"
  elif [[ "${existente#* }" != "$IP" ]]; then
    cf -X PUT "https://api.cloudflare.com/client/v4/zones/$ZONA/dns_records/${existente%% *}" --data "$cuerpo" |
      python -c "import sys,json;d=json.load(sys.stdin);print('$fqdn', 'actualizado' if d['success'] else d['errors'])"
  else
    echo "$fqdn ya apunta a $IP"
  fi
done
