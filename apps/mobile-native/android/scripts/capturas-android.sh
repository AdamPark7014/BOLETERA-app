#!/usr/bin/env bash
# Corre DENTRO del emulador (lo llama `reactivecircus/android-emulator-runner` desde android-capturas.yml):
# prepara el teléfono (1080x2400, densidad 420, tema Noche, teclado de pantalla, permisos), instala el APK de
# depuración y lanza el recorrido de capturas de un perfil.
#
# Entradas por entorno: PERFIL (comprador|compra|admin|promotor|taquilla|puerta), APK, BT_CLAVE (contraseña inventada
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
adb shell wm size
adb shell getprop ro.build.version.sdk
# Tema Noche del sistema (la app abre en «Oscura» por omisión) y teclado de pantalla aunque haya teclado físico.
adb shell cmd uimode night yes || true
adb shell settings put secure show_ime_with_hard_keyboard 1 || true
adb shell settings put global window_animation_scale "${ESCALA_ANIM:-0}" || true
adb shell settings put global transition_animation_scale "${ESCALA_ANIM:-0}" || true
adb shell settings put global animator_duration_scale "${ESCALA_ANIM:-0}" || true
adb shell settings put system accelerometer_rotation 0 || true
adb shell settings put system user_rotation 0 || true
adb shell input keyevent 82 || true   # desbloquear

echo "== WebView del sistema"
adb shell dumpsys webviewupdate 2>/dev/null | head -8 || true

echo "== Instalar la app de depuración"
adb install -r -t "$APK" || { echo "::error::No se pudo instalar el APK"; exit 1; }
adb shell pm grant "$PAQUETE" android.permission.CAMERA || true
adb shell pm grant "$PAQUETE" android.permission.POST_NOTIFICATIONS || true

echo "== Recorrido: $PERFIL"
python3 -u "$SCRIPTS/capturas.py" "$PERFIL"
CODIGO=$?

echo "== Cierre"
adb shell screencap -p > /dev/null 2>&1 || true
adb logcat -d -t 4000 > "$DBG_DIR/logcat-$PERFIL.txt" 2>&1 || true
adb shell dumpsys meminfo "$PAQUETE" 2>/dev/null | head -30 > "$DBG_DIR/meminfo-$PERFIL.txt" || true
echo "Salida del guion: $CODIGO"
# Que falten capturas no tumba el trabajo: se suben las que hay y el resumen dice qué faltó.
exit 0
