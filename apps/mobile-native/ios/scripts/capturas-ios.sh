#!/usr/bin/env bash
# Saca las capturas del simulador para el capataz: compila las pruebas de interfaz UNA vez y las corre por variante.
#
# Uso:  capturas-ios.sh <grupo>
#   grupos (ronda 7; cada uno corre en su propia máquina con su propia base desechable):
#            iphone-vertical      iPhone 16 Pro vertical (todos los perfiles, compra completa y estados) y admin en oscuro
#            iphone-letra-grande  iPhone 16 Pro vertical con la letra grande (AX L)
#            iphone-horizontal    iPhone 16 Pro horizontal
#            ipad-vertical        iPad de 11" (o 13") vertical
#            ipad-horizontal      iPad de 11" (o 13") horizontal
#            iphone-accesibilidad iPhone 16 Pro con la letra MÁXIMA (AX XXXL) en las pantallas clave y una pasada con
#                                 «Reducir movimiento» encendido
#            ipad                 (compatibilidad) iPad vertical y horizontal en la misma máquina
#
# Entorno (lo pone el flujo): IOS_DIR, OUT_DIR (PNG), LOGS_DIR, RESULTS_DIR, DERIVED, BT_CLAVE (contraseña demo);
# opcionales: PERFILES (lista separada por comas; vacío = lo que lleva cada variante por omisión).
#   Perfiles (pruebas): auth, comprador, admin, promotor, taquilla, puerta  — el recorrido de cada uno;
#                       compra     — la compra completa del comprador hasta el boleto con QR (modo demostración del API del CI);
#                       estados    — cargando, error, sin señal, sesión vencida y vacío de cada perfil (gancho -BT_SIMULAR_RED);
#                       maxima     — pantallas clave de cada perfil con la letra MÁXIMA (variante letra-maxima);
#                       movimiento — una pasada corta con «Reducir movimiento» (variante movimiento-reducido).
#   Cada elemento puede ser `perfil` (en todas las variantes que lo llevan) o `perfil@variante` (solo en esa variante:
#   vertical, letra-grande, oscuro, horizontal, letra-maxima o movimiento-reducido). Sirve para partir un grupo que no cabe en el
#   tiempo del trabajo, p. ej. `estados` solo para sacar los estados, o `taquilla@letra-grande` para repetir solo la taquilla.
#
# Cada variante corre en FASES, cada una con su propio `xcodebuild test-without-building` (XCTest ordena los métodos por nombre y
# la compra tiene que ir DESPUÉS de las demás pruebas para no mover las cifras de Admin, Promotor, Taquilla y Puerta):
#   1. recorridos (auth, comprador, admin, promotor, taquilla, puerta)   2. compra   3. estados   4. maxima   5. movimiento
#
# Presupuesto de tiempo: el paso del flujo tiene tope de 135 min y el trabajo de 150. Contados desde que arranca este script (con
# la compilación), una fase que EMPEZARÍA pasado `PRESUPUESTO_MIN` (por omisión 90) se OMITE y queda escrita en
# `resumen-tiempo-<grupo>.txt`: así lo que sí corrió se sube siempre y la fase omitida se repite aparte con `-f perfiles=<fase>`.
#
# NADA aborta el trabajo: si una variante falla a medias se sigue con las demás y se sube lo que haya. El veredicto
# lo da `verificar_resultado` (al menos 1 captura por perfil pedido en cada variante).
set -uo pipefail
INICIO_SCRIPT=$SECONDS

GRUPO="${1:-}"
IOS_DIR="${IOS_DIR:?falta IOS_DIR}"
OUT_DIR="${OUT_DIR:?falta OUT_DIR}"
LOGS_DIR="${LOGS_DIR:?falta LOGS_DIR}"
RESULTS_DIR="${RESULTS_DIR:?falta RESULTS_DIR}"
DERIVED="${DERIVED:?falta DERIVED}"
PERFILES="${PERFILES:-}"
PERFILES="${PERFILES// /}"
PRESUPUESTO_MIN="${PRESUPUESTO_MIN:-90}"
# Los perfiles de cada variante van en su propia entrada de VARIANTES (campo 5). Con PERFILES vacío corre todo lo que la variante
# lleva; con PERFILES puesto, solo lo que coincide (`perfil` o `perfil@variante`).
PERFILES_COMPLETOS="auth,comprador,admin,promotor,taquilla,puerta,compra"
PERFILES_COMPLETOS_Y_ESTADOS="auth,comprador,admin,promotor,taquilla,puerta,compra,estados"

# Perfiles que corren en una variante: lo que esa variante lleva (`$2`) filtrado por PERFILES.
perfiles_de() {
  local var="$1" base="$2" lista="" p
  if [ -z "$PERFILES" ]; then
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
# Campos de cada variante, separados por «|»:
#   variante | orientación | letra (0 normal, 1 grande AX L, 2 máxima AX XXXL) | apariencia | perfiles | ventas de la taquilla | método de compra | apariencia de la app
# Ventas de la taquilla (BT_VENTAS): exacto, cambio, tarjeta y mixto, en ese orden, en la base desechable de ESTA máquina
# (cada grupo tiene la suya; las cifras «Quedan N» y el Corte de una variante no las toca otro grupo).
VENTAS_COMPLETAS="exacto,cambio,tarjeta,mixto"
case "$GRUPO" in
  iphone-vertical)
    FAMILIA=iphone
    VARIANTES=(
      "vertical|vertical|0|light|$PERFILES_COMPLETOS_Y_ESTADOS|$VENTAS_COMPLETAS|tarjeta"
      "oscuro|vertical|0|dark|admin||"
    )
    ;;
  iphone-letra-grande)
    FAMILIA=iphone
    VARIANTES=("letra-grande|vertical|1|light|$PERFILES_COMPLETOS|$VENTAS_COMPLETAS|spei")
    ;;
  iphone-horizontal)
    FAMILIA=iphone
    VARIANTES=("horizontal|horizontal|0|light|$PERFILES_COMPLETOS|$VENTAS_COMPLETAS|oxxo")
    ;;
  iphone-accesibilidad)
    FAMILIA=iphone
    VARIANTES=(
      "letra-maxima|vertical|2|light|maxima|exacto,cambio|"
      "movimiento-reducido|vertical|0|light|movimiento||"
    )
    ;;
  ipad)
    FAMILIA=ipad
    VARIANTES=(
      "vertical|vertical|0|light|$PERFILES_COMPLETOS|$VENTAS_COMPLETAS|tarjeta"
      "horizontal|horizontal|0|light|$PERFILES_COMPLETOS|$VENTAS_COMPLETAS|spei"
    )
    ;;
  ipad-vertical)
    FAMILIA=ipad
    VARIANTES=("vertical|vertical|0|light|$PERFILES_COMPLETOS|$VENTAS_COMPLETAS|tarjeta")
    ;;
  ipad-horizontal)
    FAMILIA=ipad
    VARIANTES=("horizontal|horizontal|0|light|$PERFILES_COMPLETOS|$VENTAS_COMPLETAS|spei")
    ;;
  *)
    echo "::error::Grupo desconocido '$GRUPO' (usa iphone-vertical, iphone-letra-grande, iphone-horizontal, iphone-accesibilidad, ipad, ipad-vertical o ipad-horizontal)"
    exit 2
    ;;
esac

# --- Fase 1 de iOS (comprador, sistema v2): PERFILES=fase1 cambia las variantes del grupo --------------------------
# Con `-f perfiles=fase1` cada grupo saca SOLO el comprador (recorrido y compra) en Noche y en Marfil, y con la letra normal o
# la grande, en un iPhone de 402 pt (16 Pro) o de 375 pt (mini o SE). El grupo solo decide qué combinación le toca:
#   iphone-vertical      Noche y Marfil, letra normal, 402 pt        iphone-letra-grande   Noche y Marfil, AX L, 402 pt
#   iphone-horizontal    Noche y Marfil, letra normal, 375 pt        iphone-accesibilidad  Noche y Marfil, AX L, 375 pt
# Noche NO manda nada a la app (es la que trae por omisión) y el teléfono va en claro; Marfil manda `-apariencia claro` y el teléfono
# va en oscuro: así se ve que la app sigue su propia marca y no la del sistema. Campo 8 de la variante: apariencia que se le manda.
SIM_FAMILIA="$FAMILIA"
# `fase1-compra` / `fase1-comprador` sacan solo esa mitad (para repetir una fase sin gastar los 10 minutos de la otra).
if [[ ",$PERFILES," == *",fase1,"* || ",$PERFILES," == *",fase1-compra,"* || ",$PERFILES," == *",fase1-comprador,"* ]]; then
  FASE1_PERFILES="comprador,compra"
  [[ ",$PERFILES," == *",fase1-compra,"* ]] && FASE1_PERFILES="compra"
  [[ ",$PERFILES," == *",fase1-comprador,"* ]] && FASE1_PERFILES="comprador"
  PERFILES=""
  case "$GRUPO" in
    iphone-vertical)
      VARIANTES=("noche-402|vertical|0|light|$FASE1_PERFILES||tarjeta|" "marfil-402|vertical|0|dark|$FASE1_PERFILES||tarjeta|claro")
      ;;
    iphone-letra-grande)
      VARIANTES=("noche-ax-402|vertical|1|light|$FASE1_PERFILES||tarjeta|" "marfil-ax-402|vertical|1|dark|$FASE1_PERFILES||tarjeta|claro")
      ;;
    iphone-horizontal)
      SIM_FAMILIA=iphone-375
      VARIANTES=("noche-375|vertical|0|light|$FASE1_PERFILES||tarjeta|" "marfil-375|vertical|0|dark|$FASE1_PERFILES||tarjeta|claro")
      ;;
    iphone-accesibilidad)
      SIM_FAMILIA=iphone-375
      VARIANTES=("noche-ax-375|vertical|1|light|$FASE1_PERFILES||tarjeta|" "marfil-ax-375|vertical|1|dark|$FASE1_PERFILES||tarjeta|claro")
      ;;
    *)
      echo "::error::perfiles=fase1 solo existe en iphone-vertical, iphone-letra-grande, iphone-horizontal e iphone-accesibilidad"
      exit 2
      ;;
  esac
fi

# --- Ola 2 · la taquilla en Marfil ---------------------------------------------------------------------------------
# Las variantes de siempre sacan la taquilla en Noche (la que trae por omisión). Con `-f perfiles=taquilla-marfil` cada grupo saca
# SOLO la taquilla en Marfil (la app recibe `-apariencia claro` y el teléfono va en oscuro: así se ve que sigue su propia marca y no
# la del sistema), con las mismas ventas de pruebas, con la letra y la orientación que le toca a ese grupo:
#   iphone-vertical vertical · iphone-letra-grande AX L · iphone-horizontal acostado · ipad-vertical / ipad-horizontal iPad
#   iphone-accesibilidad  pantallas clave con la letra máxima (perfil `maxima`)
if [[ ",$PERFILES," == *",taquilla-marfil,"* ]]; then
  PERFILES=""
  case "$GRUPO" in
    iphone-vertical)      VARIANTES=("marfil|vertical|0|dark|taquilla|$VENTAS_COMPLETAS||claro") ;;
    iphone-letra-grande)  VARIANTES=("marfil-letra-grande|vertical|1|dark|taquilla|$VENTAS_COMPLETAS||claro") ;;
    iphone-horizontal)    VARIANTES=("marfil-horizontal|horizontal|0|dark|taquilla|$VENTAS_COMPLETAS||claro") ;;
    iphone-accesibilidad) VARIANTES=("marfil-letra-maxima|vertical|2|dark|maxima|exacto,cambio||claro") ;;
    ipad-vertical)        VARIANTES=("marfil|vertical|0|dark|taquilla|$VENTAS_COMPLETAS||claro") ;;
    ipad-horizontal)      VARIANTES=("marfil-horizontal|horizontal|0|dark|taquilla|$VENTAS_COMPLETAS||claro") ;;
    *)
      echo "::error::perfiles=taquilla-marfil no existe en el grupo '$GRUPO'"
      exit 2
      ;;
  esac
fi

# --- Taquilla en un iPhone chico (375 pt) -------------------------------------------------------------------------
# `-f perfiles=taquilla-chico` saca SOLO la taquilla con sus ventas en un mini o SE (el iPhone grande sale con
# `-f perfiles=taquilla`). Para ver si el botón de cobrar se puede pulsar cuando sobra poco alto.
if [[ ",$PERFILES," == *",taquilla-chico,"* ]]; then
  PERFILES=""
  SIM_FAMILIA=iphone-375
  case "$GRUPO" in
    iphone-vertical)      VARIANTES=("chico|vertical|0|light|taquilla|$VENTAS_COMPLETAS||") ;;
    iphone-letra-grande)  VARIANTES=("chico-letra-grande|vertical|1|light|taquilla|$VENTAS_COMPLETAS||") ;;
    iphone-accesibilidad) VARIANTES=("chico-letra-maxima|vertical|2|light|maxima|exacto,cambio||") ;;
    *)
      echo "::error::perfiles=taquilla-chico solo existe en iphone-vertical, iphone-letra-grande e iphone-accesibilidad"
      exit 2
      ;;
  esac
fi

# --- Sistema v4 · Inicio y Evento del comprador, en Noche y en Marfil ---------------------------------------------
# `-f perfiles=v4` saca SOLO la pasada corta `testV4` (Inicio, ficha sin mapa, ficha con el 3D, mapa completo y la vuelta del 3D): una
# variante en Noche (la que trae la app por omisión) y otra en Marfil (la app con `-apariencia claro`, el teléfono en oscuro).
#   iphone-vertical  letra normal, 402 pt        iphone-letra-grande  letra AX L, 402 pt
#   iphone-horizontal · ipad-vertical · ipad-horizontal  la misma pasada con el riel y los paneles de tableta
if [[ ",$PERFILES," == *",v4,"* ]]; then
  PERFILES=""
  case "$GRUPO" in
    iphone-vertical)
      VARIANTES=("noche|vertical|0|light|v4||tarjeta|" "marfil|vertical|0|dark|v4||tarjeta|claro")
      ;;
    iphone-letra-grande)
      VARIANTES=("noche-letra-grande|vertical|1|light|v4||tarjeta|" "marfil-letra-grande|vertical|1|dark|v4||tarjeta|claro")
      ;;
    # Tableta y teléfono acostado (maquetas 90 a 93): el riel flotante, Inicio, la ficha, Elegir lugares y el boleto.
    iphone-horizontal)
      VARIANTES=("noche-horizontal|horizontal|0|light|v4||tarjeta|" "marfil-horizontal|horizontal|0|dark|v4||tarjeta|claro")
      ;;
    ipad-vertical)
      VARIANTES=("noche|vertical|0|light|v4||tarjeta|" "marfil|vertical|0|dark|v4||tarjeta|claro")
      ;;
    ipad-horizontal)
      VARIANTES=("noche-horizontal|horizontal|0|light|v4||tarjeta|" "marfil-horizontal|horizontal|0|dark|v4||tarjeta|claro")
      ;;
    *)
      echo "::error::perfiles=v4 solo existe en iphone-vertical, iphone-letra-grande, iphone-horizontal, ipad-vertical e ipad-horizontal"
      exit 2
      ;;
  esac
fi

# --- Ronda 1 · todo en Noche -------------------------------------------------------------------------------------
# Con `-f perfiles=noche,<perfiles>` el grupo saca esos perfiles (todos los de siempre si solo se pide `noche`) en UNA variante
# `noche`: teléfono en claro y la app con `-apariencia oscuro` (Noche en el comprador y en el admin; promotor, taquilla y puerta ya
# traen su piel fija). Sirve para repartir los perfiles en corridas paralelas, cada una con su máquina y su base desechable:
#   gh workflow run ios-capturas.yml -f grupos=iphone-vertical -f perfiles=noche,comprador
if [[ ",$PERFILES," == *",noche,"* ]]; then
  PERFILES="$(echo ",$PERFILES," | sed 's/,noche,/,/g; s/^,//; s/,$//')"
  case "$GRUPO" in
    iphone-vertical)     VARIANTES=("noche|vertical|0|light|$PERFILES_COMPLETOS_Y_ESTADOS|$VENTAS_COMPLETAS|tarjeta|oscuro") ;;
    iphone-letra-grande) VARIANTES=("noche-letra-grande|vertical|1|light|$PERFILES_COMPLETOS_Y_ESTADOS|$VENTAS_COMPLETAS|spei|oscuro") ;;
    iphone-horizontal)   VARIANTES=("noche-horizontal|horizontal|0|light|$PERFILES_COMPLETOS_Y_ESTADOS|$VENTAS_COMPLETAS|oxxo|oscuro") ;;
    *)
      echo "::error::perfiles=noche solo existe en iphone-vertical, iphone-letra-grande e iphone-horizontal"
      exit 2
      ;;
  esac
fi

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
echo "::group::[$GRUPO] Crear y arrancar el simulador ($SIM_FAMILIA)"
SALIDA_SIM="$(python3 "$IOS_DIR/scripts/simulador-capturas.py" "$SIM_FAMILIA" "BlackTicket-capturas-$SIM_FAMILIA")" || {
  echo "::error::No se pudo crear un simulador de la familia $SIM_FAMILIA"
  exit 1
}
UDID="${SALIDA_SIM%%$'\t'*}"
NOMBRE_TIPO="${SALIDA_SIM#*$'\t'}"
SLUG="$(echo "$NOMBRE_TIPO" | tr '[:upper:]' '[:lower:]' | sed -E 's/[^a-z0-9]+/-/g; s/^-+//; s/-+$//')"
echo "Simulador: $NOMBRE_TIPO ($UDID) -> sufijo de las capturas: $SLUG"

# Todo lo que se le configura al simulador recién arrancado (o recién borrado con `erase`): barra de estado de anuncio, teclado
# sin avisos de primera vez, permisos concedidos y ubicación. Es una función porque en los grupos de iPad se repite antes de
# cada fase (ver `reiniciar_simulador_limpio`).
preparar_simulador() {
  # Barra de estado de anuncio: 9:41, batería llena, WiFi y cobertura completas (todas las capturas iguales).
  xcrun simctl status_bar "$UDID" override --time 9:41 --dataNetwork wifi --wifiMode active --wifiBars 3 \
    --cellularMode active --cellularBars 4 --batteryState discharging --batteryLevel 100 \
    || echo "::warning::status_bar override falló"
  # Sin el aviso de «deslizar para escribir» de la primera vez que sale el teclado: cubría media pantalla en las capturas
  # de los formularios (ronda 4, auth horizontal).
  local LLAVE SERVICIO
  for LLAVE in DidShowContinuousPathIntroduction DidShowGestureKeyboardIntroduction; do
    xcrun simctl spawn "$UDID" defaults write com.apple.keyboard.preferences "$LLAVE" -bool true || true
  done
  xcrun simctl spawn "$UDID" defaults write com.apple.keyboard.preferences KeyboardContinuousPathEnabled -bool false || true
  # Sin cámara que pida permiso: lo demás se concede de antemano.
  for SERVICIO in location photos microphone; do
    xcrun simctl privacy "$UDID" grant "$SERVICIO" mx.boletera.mobile || true
  done
  xcrun simctl location "$UDID" set 19.4326,-99.1332 || true
}

xcrun simctl boot "$UDID" || true
xcrun simctl bootstatus "$UDID" -b
preparar_simulador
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
        boletera://espera/ci-espera-vencida-*)
          # La liga ya vencida del seed de CI (pantalla «Tu tiempo terminó»): no hay plazo que renovar.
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

# --- Funciones de la vuelta por variante ------------------------------------------------------------------------
INICIO_GRUPO=$INICIO_SCRIPT
TIEMPO_OMITIDO="$OUT_DIR/resumen-tiempo-$GRUPO.txt"
: > "$TIEMPO_OMITIDO"

# Se repite tras reiniciar el simulador (sin borrarlo): barra de estado y ubicación.
fijar_barra_y_ubicacion() {
  xcrun simctl status_bar "$UDID" override --time 9:41 --dataNetwork wifi --wifiMode active --wifiBars 3 \
    --cellularMode active --cellularBars 4 --batteryState discharging --batteryLevel 100 \
    || echo "::warning::status_bar override falló"
  xcrun simctl location "$UDID" set 19.4326,-99.1332 || true
}

# R7 (iPad, run 50491299821): un gesto en el borde de arriba convirtió la app en una VENTANA FLOTANTE de iPadOS 26 y ese estado
# sobrevive a terminar y relanzar la app (todas las capturas de después salieron sobre el fondo de pantalla). Antes de cada fase de un
# grupo de iPad se borra el simulador (`erase`: vuelve a pantalla completa) y se le repite la preparación. `test-without-building`
# vuelve a instalar la app y el ejecutor de pruebas; el API y la base del runner no se tocan. En iPhone no hace falta.
reiniciar_simulador_limpio() {
  echo "::group::[$VARIANTE] simulador limpio (erase) antes de la fase $1"
  xcrun simctl shutdown "$UDID" || true
  sleep 3
  xcrun simctl erase "$UDID" || echo "::warning::simctl erase falló"
  xcrun simctl boot "$UDID" || true
  xcrun simctl bootstatus "$UDID" -b || true
  preparar_simulador
  xcrun simctl ui "$UDID" appearance "$APARIENCIA" || echo "::warning::no se pudo fijar la apariencia $APARIENCIA"
  echo "::endgroup::"
}

# «Reducir movimiento» del sistema: se escribe la preferencia de accesibilidad del simulador y se reinicia para que la tome.
# La prueba (`testMovimientoReducido`) lee UIAccessibility.isReduceMotionEnabled y anota en su resumen si lo tomó o no.
reducir_movimiento() {
  local valor="$1"
  xcrun simctl spawn "$UDID" defaults write com.apple.Accessibility ReduceMotionEnabled -bool "$valor" \
    || echo "::warning::no se pudo escribir ReduceMotionEnabled=$valor"
  xcrun simctl shutdown "$UDID" || true
  sleep 5
  xcrun simctl boot "$UDID" || true
  xcrun simctl bootstatus "$UDID" -b || true
  fijar_barra_y_ubicacion
}

# Las pruebas de una fase: perfil -> testPerfil; compra -> testCompra; estados, maxima y movimiento son varias.
pruebas_de() {
  local p="$1" cap
  case "$p" in
    compra) echo "testCompra" ;;
    taquilla) echo "testTaquilla testImpresoras" ;;
    estados) echo "testEstadosComprador testEstadosAdmin testEstadosPromotor testEstadosTaquilla testEstadosPuerta" ;;
    maxima) echo "testMaximaAuth testMaximaComprador testMaximaAdmin testMaximaPromotor testMaximaTaquilla testMaximaPuerta" ;;
    movimiento) echo "testMovimientoReducido" ;;
    *)
      cap="$(echo "${p:0:1}" | tr '[:lower:]' '[:upper:]')${p:1}"
      echo "test$cap"
      ;;
  esac
}

# ¿Qué perfiles de la lista caen en esta fase? (1 recorridos, 2 compra, 3 estados, 4 maxima, 5 movimiento)
perfiles_de_fase() {
  local fase="$1" lista="$2" p salida=""
  for p in $(echo "$lista" | tr ',' ' '); do
    case "$fase:$p" in
      1:auth|1:comprador|1:v4|1:admin|1:promotor|1:taquilla|1:puerta|2:compra|3:estados|4:maxima|5:movimiento) salida="${salida:+$salida,}$p" ;;
    esac
  done
  echo "$salida"
}

# Corre UNA fase de una variante (un xcodebuild). Variables: VARIANTE, RESULT, UDID, DERIVED (y las TEST_RUNNER_* ya exportadas).
correr_fase() {
  local fase="$1" lista="$2" nombre p t
  ONLY=()
  for p in $(echo "$lista" | tr ',' ' '); do
    for t in $(pruebas_de "$p"); do
      ONLY+=("-only-testing:BlackTicketUITests/CapturasUITests/$t")
    done
  done
  nombre="$VARIANTE-fase$fase"
  local intento=1 tope=3000 repetida=no colgadas
  while :; do
    rm -rf "$RESULTS_DIR/$nombre.xcresult"
    (
      cd "$IOS_DIR" || exit 99
      xcodebuild test-without-building \
        -project BlackTicket.xcodeproj \
        -scheme BlackTicket \
        -destination "id=$UDID" \
        -derivedDataPath "$DERIVED" \
        -resultBundlePath "$RESULTS_DIR/$nombre.xcresult" \
        "${ONLY[@]}" \
        -parallel-testing-enabled NO \
        -enableCodeCoverage NO \
        -test-timeouts-enabled YES \
        -default-test-execution-time-allowance "$tope" \
        -maximum-test-execution-time-allowance 3600 \
        "${FIRMA[@]}" 2>&1 | tee "$LOGS_DIR/$nombre-pruebas.log" | $PRETTY
      exit "${PIPESTATUS[0]}"
    )
    local estado=$?
    # Los diagnósticos del botón de cobrar (marcos, barra y quién queda encima) quedan en el registro del trabajo.
    grep -F '[cobrar]' "$LOGS_DIR/$nombre-pruebas.log" | head -120 || true
    echo "xcodebuild test-without-building (fase $fase: $lista) terminó con código $estado (intento $intento)"
    if [ "$estado" -ne 0 ]; then
      echo "::warning::[$VARIANTE · fase $fase] xcodebuild devolvió $estado. Fallos:"
      grep -E "error: |Test Case .* failed|XCTAssert|XCTFail|failed to launch" "$LOGS_DIR/$nombre-pruebas.log" | head -30 || true
    fi
    # El simulador a veces no arranca el ejecutor de pruebas («failed to launch ...xctrunner»): no dejó ninguna captura,
    # se reinicia el simulador y se repite una vez.
    local hechas
    hechas=$(find "$OUT_DIR" -maxdepth 1 -name "*-$VARIANTE.png" | wc -l | tr -d ' ')
    if [ "$estado" -ne 0 ] && [ "$hechas" -eq 0 ] && [ "$intento" -lt 2 ]; then
      echo "::warning::[$VARIANTE · fase $fase] sin ninguna captura; se reinicia el simulador y se repite (intento 2)"
      xcrun simctl shutdown "$UDID" || true
      sleep 5
      xcrun simctl boot "$UDID" || true
      xcrun simctl bootstatus "$UDID" -b || true
      fijar_barra_y_ubicacion
      intento=$((intento + 1))
      continue
    fi
    # A veces el simulador se queda esperando el teclado un minuto por toque: la prueba agota su tiempo, xcodebuild sigue con las
    # demás y sus capturas faltan sin que nadie lo diga. Se avisa y se repite UNA vez solo lo que se quedó a medias.
    colgadas=$(grep "exceeded execution time allowance" "$LOGS_DIR/$nombre-pruebas.log" \
      | sed -n 's/.*CapturasUITests \(test[A-Za-z0-9]*\)\].*/\1/p' | sort -u | tr '\n' ' ')
    if [ -n "$colgadas" ]; then
      echo "::warning::[$VARIANTE · fase $fase] sin terminar por tiempo: $colgadas"
      if [ "$repetida" = no ]; then
        repetida=si
        tope=1800
        ONLY=()
        for t in $colgadas; do
          ONLY+=("-only-testing:BlackTicketUITests/CapturasUITests/$t")
        done
        nombre="$nombre-repetida"
        xcrun simctl shutdown "$UDID" || true
        sleep 5
        xcrun simctl boot "$UDID" || true
        xcrun simctl bootstatus "$UDID" -b || true
        fijar_barra_y_ubicacion
        continue
      fi
    fi
    break
  done
}

# --- Una vuelta por variante ----------------------------------------------------------------------------------
TOTAL_VARIANTES=0
for ENTRADA in "${VARIANTES[@]}"; do
  IFS='|' read -r VAR ORIENT LETRA APARIENCIA BASE VENTAS METODO APP_APAR <<< "$ENTRADA"
  VARIANTE="$SLUG-$VAR"
  LISTA="$(perfiles_de "$VAR" "$BASE")"
  [ -n "$LISTA" ] || { echo "[$VARIANTE] ningún perfil pedido para esta variante; se omite"; continue; }
  INICIO_VARIANTE=$SECONDS

  echo "::group::[$VARIANTE] perfiles: $LISTA · apariencia $APARIENCIA · letra $LETRA · $ORIENT · ventas: ${VENTAS:-ninguna} · compra: ${METODO:-no}"
  xcrun simctl ui "$UDID" appearance "$APARIENCIA" || echo "::warning::no se pudo fijar la apariencia $APARIENCIA"
  echo "::endgroup::"

  # «Reducir movimiento» solo en la variante que lo prueba (y se deshace al terminar para no contaminar otras variantes).
  MOVIMIENTO=0
  case ",$LISTA," in
    *",movimiento,"*)
      MOVIMIENTO=1
      echo "::group::[$VARIANTE] encender «Reducir movimiento» y reiniciar el simulador"
      reducir_movimiento true
      xcrun simctl ui "$UDID" appearance "$APARIENCIA" || true
      echo "::endgroup::"
      ;;
  esac

  export TEST_RUNNER_BT_SHOT_DIR="$OUT_DIR"
  export TEST_RUNNER_BT_VARIANTE="$VARIANTE"
  export TEST_RUNNER_BT_ORIENTACION="$ORIENT"
  export TEST_RUNNER_BT_LETRA_GRANDE="$LETRA"
  export TEST_RUNNER_BT_CLAVE="${BT_CLAVE:-}"
  export TEST_RUNNER_BT_MOVIMIENTO_REDUCIDO="$MOVIMIENTO"
  # Las ventas de la taquilla (efectivo exacto, efectivo con cambio, tarjeta y mixto) en la base DESECHABLE de esta máquina, con
  # el cobro de PRUEBAS: la lista va a BT_VENTAS y solo la lee la taquilla. BT_VENTA_UNICA queda en 0 (lo reemplaza BT_VENTAS).
  export TEST_RUNNER_BT_VENTAS="$VENTAS"
  export TEST_RUNNER_BT_VENTA_UNICA=0
  # La compra de las capturas (testCompra) solo se autoriza en la fase 2; el método rota entre variantes.
  export TEST_RUNNER_BT_COMPRA=0
  export TEST_RUNNER_BT_COMPRA_METODO="${METODO:-tarjeta}"
  # Apariencia que se le manda a la app (`-apariencia claro|oscuro`); vacío = la que trae por omisión (Noche en el comprador).
  export TEST_RUNNER_BT_APARIENCIA_APP="${APP_APAR:-}"

  for FASE in 1 2 3 4 5; do
    DE_LA_FASE="$(perfiles_de_fase "$FASE" "$LISTA")"
    [ -n "$DE_LA_FASE" ] || continue
    if [ $(( (SECONDS - INICIO_GRUPO) / 60 )) -ge "$PRESUPUESTO_MIN" ]; then
      echo "::warning::[$VARIANTE · fase $FASE] omitida: ya pasaron $(( (SECONDS - INICIO_GRUPO) / 60 )) min desde que arrancó el script (presupuesto $PRESUPUESTO_MIN)"
      echo "[$VARIANTE] fase $FASE ($DE_LA_FASE) OMITIDA por tiempo: pasaron $(( (SECONDS - INICIO_GRUPO) / 60 )) min (presupuesto $PRESUPUESTO_MIN). Se repite con -f perfiles=$DE_LA_FASE" >> "$TIEMPO_OMITIDO"
      continue
    fi
    if [ "$FASE" -eq 2 ]; then export TEST_RUNNER_BT_COMPRA=1; else export TEST_RUNNER_BT_COMPRA=0; fi
    if [ "$FAMILIA" = "ipad" ]; then reiniciar_simulador_limpio "$FASE"; fi
    INICIO_FASE=$SECONDS
    echo "::group::[$VARIANTE] fase $FASE: $DE_LA_FASE"
    correr_fase "$FASE" "$DE_LA_FASE"
    echo "::endgroup::"
    echo "[$VARIANTE] fase $FASE ($DE_LA_FASE) terminó en $(( (SECONDS - INICIO_FASE) / 60 )) min"
  done
  export TEST_RUNNER_BT_COMPRA=0

  if [ "$MOVIMIENTO" -eq 1 ]; then
    echo "::group::[$VARIANTE] apagar «Reducir movimiento»"
    reducir_movimiento false
    echo "::endgroup::"
  fi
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
echo "Tiempo total del script de este grupo (con compilación y simulador): $(( (SECONDS - INICIO_GRUPO) / 60 )) min"
[ -s "$TIEMPO_OMITIDO" ] && { echo "::warning::Hubo fases omitidas por tiempo:"; cat "$TIEMPO_OMITIDO"; }
[ -s "$TIEMPO_OMITIDO" ] || rm -f "$TIEMPO_OMITIDO"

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
# (compra, estados, maxima y movimiento no son un perfil: se cuentan por el nombre de sus capturas.)
FALTAN=0
for ENTRADA in "${VARIANTES[@]}"; do
  IFS='|' read -r VAR ORIENT LETRA APARIENCIA BASE VENTAS METODO APP_APAR <<< "$ENTRADA"
  VARIANTE="$SLUG-$VAR"
  LISTA="$(perfiles_de "$VAR" "$BASE")"
  for P in $(echo "$LISTA" | tr ',' ' '); do
    case "$P" in
      compra) PATRON="comprador-compra-*-$VARIANTE.png" ;;
      v4) PATRON="comprador-v4-*-$VARIANTE.png" ;;
      estados) PATRON="*-estado-*-$VARIANTE.png" ;;
      maxima | movimiento) PATRON="*-$VARIANTE.png" ;;
      *) PATRON="$P-*-$VARIANTE.png" ;;
    esac
    N="$(ls "$OUT_DIR"/$PATRON 2>/dev/null | wc -l | tr -d ' ')"
    echo "  $VARIANTE · $P: $N capturas"
    if [ "$N" -eq 0 ]; then
      FALTAN=$((FALTAN + 1))
      echo "::warning::[$VARIANTE] el perfil $P no dejó ninguna captura"
    fi
  done
done
echo "Perfiles sin captura: $FALTAN"
exit 0
