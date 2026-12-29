#!/usr/bin/env bash
# Despliega Black Ticket en el Hetzner, desde la laptop (Git Bash).
#
#   bash infra/servidor/desplegar.sh            # construye, sube, migra y levanta
#   bash infra/servidor/desplegar.sh --sin-build  # reusa la imagen local del commit actual
#   bash infra/servidor/desplegar.sh --solo-api   # migra y levanta solo la API (RESPALDO=1: respalda antes)
#   bash infra/servidor/desplegar.sh --resto      # con la API ya arriba: worker, tienda, panel, taquilla y portero
#   TIENDA=1 …                                     # la tienda también pasa a esta versión (si no, conserva BT_TAG_WEB)
#
# Con cambios de contrato en el cobro la API va primero y las pantallas después: usa --solo-api,
# comprueba la API y termina con --resto. SHA=<commit> fija qué commit se publica (por omisión HEAD).
#
# IMAGEN_TGZ=<ruta a blackticket-<tag>.tar.gz> usa la imagen que armó GitHub Actions (imagen-servidor.yml) y no toca
# Docker en la laptop (Adam, 24-12-2026: no encender Docker en su laptop). Sin IMAGEN_TGZ construye en la laptop.
#
# Construye en la laptop (el disco del servidor va justo y un build de Next ahí pesa ~7 GB),
# manda la imagen comprimida por SSH y levanta el compose en /opt/blackticket.
# Secretos: C:\dev\secrets\boletera\servidor\.env y usuarios.txt (nunca en el repo).
set -euo pipefail

RAIZ="$(cd "$(dirname "$0")/../.." && pwd)"
# Con BASE_MAIN el script corre desde main pero publica el clon desechable: RAIZ_CLON=<ruta del clon>. De ahí salen el
# commit, el docker-compose.yml y la ruta de Traefik de esa versión (no los de main).
[[ -z "${BASE_MAIN:-}" ]] || { [[ -d "${RAIZ_CLON:-}/.git" ]] || { echo "con BASE_MAIN hace falta RAIZ_CLON=<clon>"; exit 1; }; RAIZ="$(cd "$RAIZ_CLON" && pwd)"; }
SECRETOS=/c/dev/secrets/boletera/servidor
SSH=(ssh -o ConnectTimeout=15 -i "$HOME/.ssh/id_ed25519_nexara_hetzner" -p 2222 root@5.78.215.109)
SCP=(scp -o ConnectTimeout=15 -i "$HOME/.ssh/id_ed25519_nexara_hetzner" -P 2222)
DESTINO=/opt/blackticket
# Volcado de la base antes de migrar: 0 (por omisión, datos de prueba) o 1.
RESPALDO="${RESPALDO:-0}"
# La tienda puede ir en su propia versión (BT_TAG_WEB en el .env del servidor). TIENDA=1 la pone en la misma versión
# que lo demás (borra BT_TAG_WEB); sin TIENDA=1 la tienda se queda donde está aunque se publique el resto.
TIENDA="${TIENDA:-0}"

# BASE_MAIN=<commit de main> y RAIZ_CLON=<clon>: publica un parche sobre lo publicado sin rama, desde un clon desechable
# en HEAD separado cuyo commit desciende de BASE_MAIN (la imagen la arma imagen-servidor.yml con -f parche y el mismo árbol). Exige
# IMAGEN_TGZ. Sin BASE_MAIN, solo desde main y con un commit de origin/main, como siempre.
BASE_MAIN="${BASE_MAIN:-}"

cd "$RAIZ"
MODO="${1:-}"
case "$MODO" in ''|--sin-build|--solo-api|--resto) ;; *) echo "opción desconocida: $MODO"; exit 1;; esac
COMMIT="$(git rev-parse --verify "${SHA:-HEAD}^{commit}")"
if [[ -n "$BASE_MAIN" ]]; then
  [[ -n "${IMAGEN_TGZ:-}" || "$MODO" == "--resto" ]] || { echo "con BASE_MAIN solo se publica una imagen de Actions (IMAGEN_TGZ)"; exit 1; }
  BASE_MAIN="$(git rev-parse --verify "$BASE_MAIN^{commit}")"
  git merge-base --is-ancestor "$BASE_MAIN" origin/main || { echo "BASE_MAIN no está en origin/main"; exit 1; }
  git merge-base --is-ancestor "$BASE_MAIN" "$COMMIT" || { echo "el commit no desciende de BASE_MAIN"; exit 1; }
  [[ -z "$(git status --porcelain --untracked-files=no)" ]] || { echo "el clon tiene cambios sin commit"; exit 1; }
else
  [[ "$(git branch --show-current)" == main ]] || { echo "solo desde main"; exit 1; }
  git merge-base --is-ancestor "$COMMIT" origin/main || { echo "ese commit no está en origin/main"; exit 1; }
fi
TAG="$(git rev-parse --short=8 "$COMMIT")"

if [[ "$MODO" == "--resto" ]]; then
  "${SSH[@]}" bash -s <<REMOTO
set -euo pipefail
cd $DESTINO
grep -qx "BT_TAG=$TAG" .env || { echo "la API publicada no es $TAG"; exit 1; }
[ "\$(docker inspect -f '{{.State.Health.Status}}' bt-api)" = healthy ] || { echo "la API no está sana"; exit 1; }
if [ "$TIENDA" = 1 ]; then cp -p .env .env.antes-tienda; sed -i "/^BT_TAG_WEB=/d" .env; fi
echo "TIENDA=\$(grep '^BT_TAG_WEB=' .env | cut -d= -f2 | grep . || echo $TAG)"
docker compose up -d --remove-orphans </dev/null
/opt/traefik/bin/install-route.sh $DESTINO/traefik-blackticket.yml blackticket.yml
docker compose ps
REMOTO
  echo "== listo: https://boletos.blackticketapp.com (pide acceso)"
  exit 0
fi

IMAGEN_TGZ="${IMAGEN_TGZ:-}"
if [[ -n "$IMAGEN_TGZ" ]]; then
  [[ -f "$IMAGEN_TGZ" && "$(basename "$IMAGEN_TGZ")" == "blackticket-$TAG.tar.gz" ]] \
    || { echo "IMAGEN_TGZ debe ser blackticket-$TAG.tar.gz (la del commit que se publica)"; exit 1; }
  if [[ -f "$IMAGEN_TGZ.sha256" ]]; then
    (cd "$(dirname "$IMAGEN_TGZ")" && sha256sum -c "$(basename "$IMAGEN_TGZ").sha256") || { echo "la imagen no coincide con su sha256"; exit 1; }
  fi
elif [[ "$MODO" != "--sin-build" ]] && ! docker image inspect "blackticket:$TAG" >/dev/null 2>&1; then
  # Desde el commit (git archive), no desde la carpeta: otros hilos dejan cambios sin commit.
  git archive --format=tar "$COMMIT" | docker build -f infra/servidor/Dockerfile -t "blackticket:$TAG" -
fi

echo "== disco del servidor"
"${SSH[@]}" "df -h / | tail -1"
LIBRE_GB=$("${SSH[@]}" "df --output=avail -BG / | tail -1 | tr -dc 0-9")
if (( LIBRE_GB < 6 )); then
  echo "Menos de 6 GB libres en el servidor; no se sube. Limpia la caché de build primero."; exit 1
fi

echo "== subiendo imagen $TAG"
if "${SSH[@]}" "docker image inspect blackticket:$TAG >/dev/null 2>&1" </dev/null; then
  echo "ya estaba cargada (un intento anterior se quedó después de subirla)"
elif [[ -n "$IMAGEN_TGZ" ]]; then
  "${SSH[@]}" "gunzip | docker load" < "$IMAGEN_TGZ"
else
  docker save "blackticket:$TAG" | gzip -1 | "${SSH[@]}" "gunzip | docker load"
fi
"${SSH[@]}" "docker image inspect blackticket:$TAG --format '{{.Id}}'" || { echo "la imagen no quedó cargada en el servidor"; exit 1; }

"${SSH[@]}" "mkdir -p $DESTINO && chmod 700 $DESTINO"
"${SCP[@]}" infra/servidor/docker-compose.yml "root@5.78.215.109:$DESTINO/docker-compose.yml"
"${SCP[@]}" infra/servidor/traefik-blackticket.yml "root@5.78.215.109:$DESTINO/traefik-blackticket.yml"
# El .env del servidor manda: si tiene variables que la copia local no trae (p. ej. las de CentumPay), no se pisa.
# LC_ALL=C: el servidor y la laptop ordenan distinto OPS_ALERT_EMAIL y OPS_ALERTS_ENABLED, y comm se detenía.
FALTAN=$(LC_ALL=C comm -23 <("${SSH[@]}" "[ -f $DESTINO/.env ] && cut -d= -f1 $DESTINO/.env | grep -E '^[A-Z_]+$' | grep -vx BT_TAG_WEB | LC_ALL=C sort -u" </dev/null) \
  <(tr -d '\r' < "$SECRETOS/.env" | cut -d= -f1 | grep -E '^[A-Z_]+$' | LC_ALL=C sort -u))
[[ -z "$FALTAN" ]] || { echo "la copia local del .env no trae: $FALTAN (cópiala del servidor primero)"; exit 1; }
"${SSH[@]}" "[ -f $DESTINO/.env ] && cp -p $DESTINO/.env $DESTINO/.env.anterior || true"
"${SCP[@]}" "$SECRETOS/.env" "root@5.78.215.109:$DESTINO/.env"
"${SCP[@]}" "$SECRETOS/usuarios.txt" "root@5.78.215.109:$DESTINO/usuarios.txt"

"${SSH[@]}" bash -s <<REMOTO
set -euo pipefail
cd $DESTINO
chmod 600 .env usuarios.txt
[ ! -f .env.anterior ] || chmod 600 .env.anterior
# Alias temporal de bt-prueba-api (imágenes anteriores a 13054a3); ya no hace falta.
rm -f docker-compose.override.yml
sed -i "s/^BT_TAG=.*/BT_TAG=$TAG/" .env
# BT_TAG_WEB solo vive en el servidor (la copia local del .env no la trae): se conserva la de antes; TIENDA=1 la quita.
sed -i "/^BT_TAG_WEB=/d" .env
WEB_PREVIO=\$(grep '^BT_TAG_WEB=' .env.anterior 2>/dev/null || true)
[ "$TIENDA" = 1 ] || [ -z "\$WEB_PREVIO" ] || echo "\$WEB_PREVIO" >> .env
# Cuenta única de CentumPay: secreto del servidor, no vive en el .env local.
# CENTUMPAY_LIVE es de cada sistema: se conserva el que ya tenía el .env del servidor.
if [ -f /opt/secrets/centumpay.env ]; then
  LIVE_PREVIO=\$(grep '^CENTUMPAY_LIVE=' $DESTINO/.env.anterior 2>/dev/null || true)
  sed -i "/^CENTUMPAY_/d" .env
  grep -v '^CENTUMPAY_LIVE=' /opt/secrets/centumpay.env >> .env || true
  [ -z "\$LIVE_PREVIO" ] || echo "\$LIVE_PREVIO" >> .env
fi
docker compose up -d --no-recreate postgres redis </dev/null
# Respaldo comprobado antes de migrar: si no se puede leer completo, no se sigue.
# Apagado por omisión mientras todo es de prueba (Adam, 24-12-2026: «estamos en pruebas y todo es con datos de prueba,
# deja de hacer respaldos por el momento»). Para volver a hacerlo: RESPALDO=1 bash infra/servidor/desplegar.sh …
if [ "$RESPALDO" = 1 ]; then
mkdir -p respaldos && chmod 700 respaldos
umask 077
R=respaldos/blackticket-\$(date -u +%Y%m%d-%H%M)-antes-$TAG.dump
docker exec bt-postgres sh -c 'PGPASSWORD="\$POSTGRES_PASSWORD" pg_dump -h 127.0.0.1 -U blackticket -Fc blackticket' </dev/null > "\$R"
[ "\$(docker exec -i bt-postgres pg_restore --list < "\$R" | grep -c 'TABLE DATA')" -gt 20 ] || { echo "respaldo incompleto; no se migra"; exit 1; }
echo "RESPALDO=\$R"
else
echo "RESPALDO=omitido (datos de prueba; RESPALDO=1 lo hace)"
fi
docker compose run --rm -T --no-deps -w /app/packages/database api pnpm exec prisma migrate deploy </dev/null
# La API primero: si no queda sana, las pantallas siguen en la versión anterior.
docker compose up -d --no-deps api </dev/null
SALUD=
for i in \$(seq 1 40); do
  SALUD=\$(docker inspect -f '{{.State.Health.Status}}' bt-api); [ "\$SALUD" = healthy ] && break; sleep 3
done
echo "API_SALUD=\$SALUD"
[ "\$SALUD" = healthy ] || { docker logs --tail 60 bt-api; exit 1; }
if [ "$MODO" = "--solo-api" ]; then docker compose ps; exit 0; fi
if [ "$TIENDA" = 1 ]; then cp -p .env .env.antes-tienda; sed -i "/^BT_TAG_WEB=/d" .env; fi
echo "TIENDA=\$(grep '^BT_TAG_WEB=' .env | cut -d= -f2 | grep . || echo $TAG)"
docker compose up -d --remove-orphans </dev/null
/opt/traefik/bin/install-route.sh $DESTINO/traefik-blackticket.yml blackticket.yml
# Limpieza de imágenes viejas, sin tocar nunca las del despliegue anterior (BT_TAG y BT_TAG_WEB de .env.anterior):
# son el camino de vuelta. Antes se quedaban «las dos más nuevas» y, con la API y la tienda en versiones distintas, se
# borraba la imagen de la API que seguía siendo la de regreso (25-12-2026).
CONSERVAR=" $TAG \$(grep -hE '^BT_TAG(_WEB)?=' .env .env.anterior 2>/dev/null | cut -d= -f2 | tr '\n' ' ') "
docker images blackticket --format '{{.Tag}}' | tail -n +4 | while read -r T; do
  case "\$CONSERVAR" in *" \$T "*) ;; *) docker rmi "blackticket:\$T" || true ;; esac
done
docker compose ps
REMOTO

echo "== listo: https://boletos.blackticketapp.com (pide acceso)"
