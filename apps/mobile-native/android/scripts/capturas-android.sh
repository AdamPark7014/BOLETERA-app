#!/usr/bin/env bash
# Corre DENTRO del emulador (lo llama `reactivecircus/android-emulator-runner` desde android-capturas.yml):
# prepara el teléfono (1080x2400, densidad 420, tema Noche, teclado de pantalla, permisos), instala el APK de
# depuración y lanza el recorrido de capturas de un perfil.
#
# Entradas por entorno: PERFIL (comprador|compra|admin|gerente|finanzas|promotor|taquilla|puerta), APK, BT_CLAVE (contraseña inventada
# en el runner, enmascarada), OUT_DIR y DBG_DIR (dónde dejar PNG y depuración).
set -uo pipefail

RAIZ="${GITHUB_WORKSPACE:-$(cd "$(dirname "$0")/../../../.." && pwd)}"
SCRIPTS="$RAIZ/apps/mobile-native/android/scripts"
export PATH="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-/usr/local/lib/android/sdk}}/platform-tools:$PATH"
: "${PERFIL:?falta PERFIL}"
: "${APK:?falta APK}"
export OUT_DIR="${OUT_DIR:-$RAIZ/build/capturas}"
export DBG_DIR="${DBG_DIR:-$RAIZ/build/debug}"
PAQUETE="mx.boletera.mobile.debug"
mkdir -p "$OUT_DIR" "$DBG_DIR"

echo "== Teléfono"
adb wait-for-device
until [ "$(adb shell getprop sys.boot_completed | tr -d '\r')" = "1" ]; do sleep 2; done
adb shell wm size 1080x2400
adb shell wm density 420
# Otra forma de pantalla (PANTALLA): tableta o teléfono acostado, sin girar el emulador (la app ve un ancho mayor que el alto). Android
# recorta `wm size` al doble del tamaño físico (2160 de ancho), así que las medidas caben ahí: tablet-v 756x1080 dp, tablet-h 1080x756 dp,
# telefono-h 844x390 dp, como los diseños 94 y 95.
case "${PANTALLA:-}" in
  tablet-v)   adb shell wm size 1512x2160; adb shell wm density 320 ;;
  tablet-h)   adb shell wm size 2160x1512; adb shell wm density 320 ;;
  telefono-h) adb shell wm size 2160x998;  adb shell wm density 410 ;;
  "") ;;
  *) echo "::warning::PANTALLA desconocida: ${PANTALLA} (usa tablet-v, tablet-h o telefono-h)" ;;
esac
adb shell wm size
adb shell getprop ro.build.version.sdk
# Letra grande del sistema (LETRA=1.3 o 2.0): el mismo ajuste que «Tamaño de fuente» en Ajustes del teléfono.
if [ -n "${LETRA:-}" ]; then
  adb shell settings put system font_scale "$LETRA" || echo "::warning::No se pudo poner font_scale=$LETRA"
  adb shell settings get system font_scale
fi
# Tema Noche del sistema (la app abre en «Oscura» por omisión) y teclado de pantalla aunque haya teclado físico.
adb shell cmd uimode night yes || true
adb shell settings put secure show_ime_with_hard_keyboard 1 || true
adb shell settings put global window_animation_scale "${ESCALA_ANIM:-0}" || true
adb shell settings put global transition_animation_scale "${ESCALA_ANIM:-0}" || true
adb shell settings put global animator_duration_scale "${ESCALA_ANIM:-0}" || true
adb shell settings put system accelerometer_rotation 0 || true
adb shell settings put system user_rotation 0 || true
adb shell input keyevent 82 || true   # desbloquear
# Sin diálogos de «no responde» del sistema (un emulador recién arrancado, con la CPU a tope, deja «Pixel Launcher no responde»
# encima de la app y el guion no ve nada), ni verificador de paquetes, ni servicios que gasten CPU durante el recorrido.
adb shell settings put global hide_error_dialogs 1 || true
adb shell settings put global package_verifier_enable 0 || true
adb shell settings put global verifier_verify_adb_installs 0 || true
adb shell settings put global stay_on_while_plugged_in 7 || true
adb shell settings put system screen_off_timeout 2147483647 || true

echo "== WebView del sistema"
adb shell dumpsys webviewupdate 2>/dev/null | head -8 || true

echo "== Instalar la app de depuración"
adb install -r -t "$APK" || { echo "::error::No se pudo instalar el APK"; exit 1; }
adb shell pm grant "$PAQUETE" android.permission.CAMERA || true
adb shell pm grant "$PAQUETE" android.permission.POST_NOTIFICATIONS || true

# La instalación deja a dex2oat trabajando un buen rato: se espera a que el teléfono se calme y se cierra cualquier diálogo.
echo "== Esperar a que el teléfono se calme"
adb shell am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS > /dev/null 2>&1 || true
for i in $(seq 1 24); do
  CARGA="$(adb shell cat /proc/loadavg 2>/dev/null | awk '{print $1}' | tr -d '\r')"
  echo "  carga del teléfono: ${CARGA:-?}"
  if awk -v c="${CARGA:-9}" 'BEGIN { exit !(c < 2.0) }'; then break; fi
  sleep 5
done
adb shell input keyevent 3 || true   # inicio
sleep 2

# El log del teléfono se va escribiendo a un archivo DESDE ANTES del recorrido: si el emulador se congela (le pasó a «comprador» y «compra»
# en tres corridas: ni la jerarquía de UI ni el pantallazo contestan y `adb logcat -d` se queda colgado), el archivo conserva lo que
# pasó justo antes. Un «top» cada 30 s dice quién se come la CPU y la memoria.
mkdir -p "$DBG_DIR"
adb logcat -b all -v time > "$DBG_DIR/logcat-continuo-$PERFIL.txt" 2>&1 &
PID_LOG=$!
while true; do
  { date -u +%T; timeout 20 adb shell "top -b -n 1 -m 8 2>/dev/null | head -16; cat /proc/meminfo | head -4"; } >> "$DBG_DIR/top-$PERFIL.txt" 2>&1
  sleep 30
done > /dev/null 2>&1 &
PID_TOP=$!

echo "== Recorrido: $PERFIL"
python3 -u "$SCRIPTS/capturas.py" "$PERFIL"
CODIGO=$?

echo "== Cierre"
# Con el emulador congelado estos comandos no deben colgar el trabajo: cada uno con su tope.
timeout 20 adb shell screencap -p > /dev/null 2>&1 || true
timeout 60 adb logcat -d -t 4000 > "$DBG_DIR/logcat-$PERFIL.txt" 2>&1 || true
timeout 30 adb shell dumpsys meminfo "$PAQUETE" 2>/dev/null | head -30 > "$DBG_DIR/meminfo-$PERFIL.txt" || true
kill "$PID_TOP" "$PID_LOG" 2>/dev/null || true
echo "Salida del guion: $CODIGO"
# Que falten capturas no tumba el trabajo: se suben las que hay y el resumen dice qué faltó.
exit 0
