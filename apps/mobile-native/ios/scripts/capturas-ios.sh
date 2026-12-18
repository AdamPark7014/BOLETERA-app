#!/usr/bin/env bash
# Saca las capturas del simulador para el capataz: compila las pruebas de interfaz UNA vez y las corre por variante.
#
# Uso:  capturas-ios.sh <grupo>
#   grupos:  iphone-vertical    iPhone 16 Pro vertical, con letra grande y admin en oscuro
#            iphone-horizontal  iPhone 16 Pro horizontal
#            ipad               iPad de 11" (o 13") vertical y horizontal
#            ipad-horizontal    iPad de 11" (o 13") solo horizontal (para repetir esa parte sin rehacer la vertical)
#
# Entorno (lo pone el flujo): IOS_DIR, OUT_DIR (PNG), LOGS_DIR, RESULTS_DIR, DERIVED, BT_CLAVE (contraseña demo);
# opcionales: PERFILES (lista separada por comas; vacío = todos: auth,comprador,admin,promotor,taquilla,puerta).
#   Cada elemento puede ser `perfil` (en todas las variantes que lo llevan) o `perfil@variante` (solo en esa variante:
#   vertical, letra-grande, oscuro u horizontal). Sirve para partir un grupo que no cabe en el tiempo del trabajo, p. ej.
#   `auth,comprador` en una corrida y `admin,promotor,taquilla,puerta` en otra, o `taquilla@letra-grande` para sacar solo
#   la pantalla de éxito del cobro en letra grande.
#
# NADA aborta el trabajo: si una variante falla a medias se sigue con las demás y se sube lo que haya. El veredicto
# lo da `verificar_resultado` (al menos 1 captura por perfil pedido en cada variante).
set -uo pipefail

GRUPO="${1:-}"
IOS_DIR="${IOS_DIR:?falta IOS_DIR}"
OUT_DIR="${OUT_DIR:?falta OUT_DIR}"
LOGS_DIR="${LOGS_DIR:?falta LOGS_DIR}"
RESULTS_DIR="${RESULTS_DIR:?falta RESULTS_DIR}"
DERIVED="${DERIVED:?falta DERIVED}"
PERFILES="${PERFILES:-}"
PERFILES="${PERFILES// /}"
TODOS_LOS_PERFILES="auth,comprador,admin,promotor,taquilla,puerta"
[ -n "$PERFILES" ] || PERFILES="$TODOS_LOS_PERFILES"

# Perfiles que corren en una variante: lo que esa variante lleva normalmente (`$2`, o todos) filtrado por PERFILES
# (`perfil` o `perfil@variante`).
perfiles_de() {
  local var="$1" solo="$2" base lista="" p
  base="${solo:-$TODOS_LOS_PERFILES}"
  if [ "$PERFILES" = "$TODOS_LOS_PERFILES" ]; then
    echo "$base"
    return 0
  fi
  for p in $(echo "$base" | tr ',' ' '); do
    case ",$PERFILES," in
      *",$p,"* | *",$p@$var,"*) lista="${lista:+$lista,}$p" ;;
    esac
  done
  echo "$lista"
}

mkdir -p "$OUT_DIR" "$LOGS_DIR" "$RESULTS_DIR" "$DERIVED"
if command -v xcbeautify > /dev/null 2>&1; then PRETTY=xcbeautify; else PRETTY=cat; fi

# --- Qué simulador y qué variantes lleva cada grupo -----------------------------------------------------------
case "$GRUPO" in
  iphone-vertical)
    FAMILIA=iphone
    # variante|orientación|letra grande|apariencia|perfiles (vacío = todos)
    VARIANTES=("vertical|vertical|0|light|" "letra-grande|vertical|1|light|" "oscuro|vertical|0|dark|admin")
    ;;
  iphone-horizontal)
    FAMILIA=iphone
    VARIANTES=("horizontal|horizontal|0|light|")
    ;;
  ipad)
    FAMILIA=ipad
    VARIANTES=("vertical|vertical|0|light|" "horizontal|horizontal|0|light|")
    ;;
  ipad-horizontal)
    FAMILIA=ipad
    VARIANTES=("horizontal|horizontal|0|light|")
    ;;
  *)
    echo "::error::Grupo desconocido '$GRUPO' (usa iphone-vertical, iphone-horizontal, ipad o ipad-horizontal)"
    exit 2
    ;;
esac

# --- Compilar las pruebas una sola vez ------------------------------------------------------------------------
FIRMA=(CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY= DEVELOPMENT_TEAM=)

echo "::group::[$GRUPO] Compilar app y pruebas de interfaz (build-for-testing)"
(
  cd "$IOS_DIR" || exit 99
  xcodebuild build-for-testing \
    -project BlackTicket.xcodeproj \
    -scheme BlackTicket \
    -sdk iphonesimulator \
    -destination 'generic/platform=iOS Simulator' \
    -configuration Debug \
    -derivedDataPath "$DERIVED" \
    "${FIRMA[@]}" 2>&1 | tee "$LOGS_DIR/$GRUPO-compilar.log" | $PRETTY
  exit "${PIPESTATUS[0]}"
)
COMPILO=$?
echo "::endgroup::"
if [ "$COMPILO" -ne 0 ]; then
  echo "::error::La compilación de la app y de BlackTicketUITests falló (código $COMPILO). Errores de Swift:"
  grep -E "error: " "$LOGS_DIR/$GRUPO-compilar.log" | sed -E 's#^.*/(BlackTicket[^/]*/)#\1#' | sort -u | head -30
  exit 1
fi

# --- Simulador ------------------------------------------------------------------------------------------------
echo "::group::[$GRUPO] Crear y arrancar el simulador ($FAMILIA)"
SALIDA_SIM="$(python3 "$IOS_DIR/scripts/simulador-capturas.py" "$FAMILIA" "BlackTicket-capturas-$FAMILIA")" || {
  echo "::error::No se pudo crear un simulador de la familia $FAMILIA"
  exit 1
}
UDID="${SALIDA_SIM%%$'\t'*}"
NOMBRE_TIPO="${SALIDA_SIM#*$'\t'}"
SLUG="$(echo "$NOMBRE_TIPO" | tr '[:upper:]' '[:lower:]' | sed -E 's/[^a-z0-9]+/-/g; s/^-+//; s/-+$//')"
echo "Simulador: $NOMBRE_TIPO ($UDID) -> sufijo de las capturas: $SLUG"

xcrun simctl boot "$UDID" || true
xcrun simctl bootstatus "$UDID" -b
# Barra de estado de anuncio: 9:41, batería llena, WiFi y cobertura completas (todas las capturas iguales).
xcrun simctl status_bar "$UDID" override --time 9:41 --dataNetwork wifi --wifiMode active --wifiBars 3 \
  --cellularMode active --cellularBars 4 --batteryState discharging --batteryLevel 100 \
  || echo "::warning::status_bar override falló"
# Sin el aviso de «deslizar para escribir» de la primera vez que sale el teclado: cubría media pantalla en las capturas
# de los formularios (ronda 4, auth horizontal).
for LLAVE in DidShowContinuousPathIntroduction DidShowGestureKeyboardIntroduction; do
  xcrun simctl spawn "$UDID" defaults write com.apple.keyboard.preferences "$LLAVE" -bool true || true
done
xcrun simctl spawn "$UDID" defaults write com.apple.keyboard.preferences KeyboardContinuousPathEnabled -bool false || true
# Sin cámara que pida permiso: lo demás se concede de antemano.
for SERVICIO in location photos microphone; do
  xcrun simctl privacy "$UDID" grant "$SERVICIO" mx.boletera.mobile || true
done
xcrun simctl location "$UDID" set 19.4326,-99.1332 || true
echo "::endgroup::"

# --- Vigía de enlaces -----------------------------------------------------------------------------------------
# La prueba de interfaz no puede abrir un enlace `boletera://…` por sí sola. Cuando lo necesita (el aviso de la lista de
# espera) escribe la dirección en `$OUT_DIR/.abrir-url` y espera a que el archivo desaparezca; este vigía la lee, renueva
# el plazo de la liga de prueba (`api-ci.sh rearmar-espera`) y la abre con `simctl openurl`. Solo abre enlaces de la
# lista blanca de abajo.
vigia_de_enlaces() {
  local archivo="$OUT_DIR/.abrir-url" url
  while :; do
    if [ -f "$archivo" ]; then
      url="$(head -n 1 "$archivo" | tr -d '\r\n')"
      rm -f "$archivo"
      case "$url" in
        boletera://espera/ci-espera-prueba-*)
          bash "$IOS_DIR/scripts/api-ci.sh" rearmar-espera || true
          xcrun simctl openurl "$UDID" "$url" || echo "::warning::simctl openurl falló con $url"
          ;;
        *) echo "::warning::El vigía de enlaces rechazó una dirección fuera de la lista blanca: $url" ;;
      esac
    fi
    sleep 1
  done
}
vigia_de_enlaces &
VIGIA_PID=$!

# --- Una vuelta por variante ----------------------------------------------------------------------------------
TOTAL_VARIANTES=0
VENTA_HECHA=0
for ENTRADA in "${VARIANTES[@]}"; do
  IFS='|' read -r VAR ORIENT LETRA APARIENCIA SOLO <<< "$ENTRADA"
  VARIANTE="$SLUG-$VAR"
  LISTA="$(perfiles_de "$VAR" "$SOLO")"
  [ -n "$LISTA" ] || { echo "[$VARIANTE] ningún perfil pedido para esta variante; se omite"; continue; }
  INICIO_VARIANTE=$SECONDS

  echo "::group::[$VARIANTE] perfiles: $LISTA · apariencia $APARIENCIA · letra grande $LETRA · $ORIENT"
  xcrun simctl ui "$UDID" appearance "$APARIENCIA" || echo "::warning::no se pudo fijar la apariencia $APARIENCIA"

  ONLY=()
  for P in $(echo "$LISTA" | tr ',' ' '); do
    # auth -> testAuth, comprador -> testComprador, ...
    CAP="$(echo "${P:0:1}" | tr '[:lower:]' '[:upper:]')${P:1}"
    ONLY+=("-only-testing:BlackTicketUITests/CapturasUITests/test$CAP")
  done

  RESULT="$RESULTS_DIR/$VARIANTE.xcresult"
  rm -rf "$RESULT"
  export TEST_RUNNER_BT_SHOT_DIR="$OUT_DIR"
  export TEST_RUNNER_BT_VARIANTE="$VARIANTE"
  export TEST_RUNNER_BT_ORIENTACION="$ORIENT"
  export TEST_RUNNER_BT_LETRA_GRANDE="$LETRA"
  export TEST_RUNNER_BT_CLAVE="${BT_CLAVE:-}"
  # La ÚNICA escritura de negocio de las capturas: una venta completa en efectivo en la base DESECHABLE de este runner,
  # para ver la pantalla de éxito. Solo la hace la primera variante de cada corrida que lleva la taquilla (cada grupo
  # tiene su propia base); las demás abren y cancelan la hoja de cobro. La prueba no vende si esta variable no vale 1.
  export TEST_RUNNER_BT_VENTA_UNICA=0
  if [ "$VENTA_HECHA" -eq 0 ]; then
    case ",$LISTA," in
      *",taquilla,"*)
        export TEST_RUNNER_BT_VENTA_UNICA=1
        VENTA_HECHA=1
        ;;
    esac
  fi

  INTENTO=1
  while :; do
    rm -rf "$RESULT"
    (
      cd "$IOS_DIR" || exit 99
      xcodebuild test-without-building \
        -project BlackTicket.xcodeproj \
        -scheme BlackTicket \
        -destination "id=$UDID" \
        -derivedDataPath "$DERIVED" \
        -resultBundlePath "$RESULT" \
        "${ONLY[@]}" \
        -parallel-testing-enabled NO \
        -enableCodeCoverage NO \
        "${FIRMA[@]}" 2>&1 | tee "$LOGS_DIR/$VARIANTE-pruebas.log" | $PRETTY
      exit "${PIPESTATUS[0]}"
    )
    ESTADO=$?
    echo "xcodebuild test-without-building terminó con código $ESTADO (intento $INTENTO)"
    if [ "$ESTADO" -ne 0 ]; then
      echo "::warning::[$VARIANTE] xcodebuild devolvió $ESTADO. Fallos:"
      grep -E "error: |Test Case .* failed|XCTAssert|XCTFail|failed to launch" "$LOGS_DIR/$VARIANTE-pruebas.log" | head -30 || true
    fi
    # El simulador a veces no arranca el ejecutor de pruebas («failed to launch ...xctrunner»): no dejó ninguna captura,
    # se reinicia el simulador y se repite una vez.
    HECHAS=$(find "$OUT_DIR" -maxdepth 1 -name "*-$VARIANTE.png" | wc -l | tr -d ' ')
    if [ "$ESTADO" -ne 0 ] && [ "$HECHAS" -eq 0 ] && [ "$INTENTO" -lt 2 ]; then
      echo "::warning::[$VARIANTE] sin ninguna captura; se reinicia el simulador y se repite (intento 2)"
      xcrun simctl shutdown "$UDID" || true
      sleep 5
      xcrun simctl boot "$UDID" || true
      xcrun simctl bootstatus "$UDID" -b || true
      INTENTO=$((INTENTO + 1))
      continue
    fi
    break
  done
  echo "::endgroup::"
  echo "[$VARIANTE] terminó en $(( (SECONDS - INICIO_VARIANTE) / 60 )) min"
  # Lo omitido de cada perfil queda a la vista en el log (el detalle completo va en los resumen-*.txt del artefacto).
  echo "::group::[$VARIANTE] capturas omitidas (con su motivo)"
  for R in "$OUT_DIR"/resumen-*-"$VARIANTE".txt; do
    [ -f "$R" ] || continue
    echo "-- $(basename "$R")"
    sed -n '/^Omitidas/,$p' "$R"
  done
  echo "::endgroup::"
  TOTAL_VARIANTES=$((TOTAL_VARIANTES + 1))
done

kill "$VIGIA_PID" 2>/dev/null || true
rm -f "$OUT_DIR/.abrir-url"

# --- Un respaldo por si se necesita volver a ver una captura sin descargar el .xcresult ------------------------
{
  echo "Dispositivo: $NOMBRE_TIPO"
  echo "UDID: $UDID"
  echo "Grupo: $GRUPO"
  echo "Xcode: $(xcodebuild -version | tr '\n' ' ')"
  echo "Commit: ${GITHUB_SHA:-?}"
  echo "Fecha (UTC): $(date -u +%Y-%m-%dT%H:%M:%SZ)"
} > "$OUT_DIR/LEEME-$GRUPO.txt"

xcrun simctl shutdown "$UDID" || true
xcrun simctl delete "$UDID" || true

# --- Veredicto: cada variante y perfil pedido tiene que haber dejado al menos una captura ---------------------
FALTAN=0
for ENTRADA in "${VARIANTES[@]}"; do
  IFS='|' read -r VAR ORIENT LETRA APARIENCIA SOLO <<< "$ENTRADA"
  VARIANTE="$SLUG-$VAR"
  LISTA="$(perfiles_de "$VAR" "$SOLO")"
  for P in $(echo "$LISTA" | tr ',' ' '); do
    N="$(ls "$OUT_DIR"/"$P"-*-"$VARIANTE".png 2>/dev/null | wc -l | tr -d ' ')"
    echo "  $VARIANTE · $P: $N capturas"
    if [ "$N" -eq 0 ]; then
      FALTAN=$((FALTAN + 1))
      echo "::warning::[$VARIANTE] el perfil $P no dejó ninguna captura"
    fi
  done
done
echo "Perfiles sin captura: $FALTAN"
exit 0
