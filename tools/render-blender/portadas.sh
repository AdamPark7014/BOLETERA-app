#!/usr/bin/env bash
# Renderiza las portadas de la demo con Blender (Cycles, tarjeta de video) y las deja en JPG en apps/web.
# Uso: bash tools/render-blender/portadas.sh [ancho alto muestras]
set -euo pipefail
cd "$(dirname "$0")/../.."
B="${BLENDER:-/c/Program Files/Blender Foundation/Blender 5.3/blender.exe}"
W=${1:-3840}; H=${2:-1600}; S=${3:-128}
TMP="${TMPDIR:-/tmp}/bt-render"; mkdir -p "$TMP"
OUT=${OUT:-apps/web/public/demo/portadas}
# nombre  recinto  estilo  vendido
while read -r nombre recinto estilo vendido; do
  [ -z "$nombre" ] && continue
  node packages/venue-engine/scripts/export-escena-3d.cjs "$recinto" "$TMP/$nombre.json" "$vendido"
  "$B" -b -P tools/render-blender/recinto.py -- "$TMP/$nombre.json" "$TMP/$nombre.png" portada "$W" "$H" "$S" "$estilo" > "$TMP/$nombre.log" 2>&1
  python -c "from PIL import Image; Image.open(r'$TMP/$nombre.png').convert('RGB').save(r'$OUT/$nombre.jpg', quality=86, optimize=True, progressive=True)"
  echo "listo $nombre"
done <<'LISTA'
gnp-concierto auditorio-gnp-concierto concierto 0.7
gnp-360 auditorio-gnp-360 concierto 0.7
metropolitano-gala auditorio-metropolitano teatro 0.8
metropolitano-comedia auditorio-metropolitano teatro 0.6
arena-cdmx arena-cdmx-concierto concierto 0.65
arena-monterrey arena-monterrey-concierto concierto 0.6
citibanamex auditorio-citibanamex-pista concierto 0.6
teatro-metropolitan teatro-metropolitan teatro 0.75
teatro-degollado teatro-degollado teatro 0.7
LISTA
