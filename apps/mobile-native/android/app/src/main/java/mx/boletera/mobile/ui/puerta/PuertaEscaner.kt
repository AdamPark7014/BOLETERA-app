package mx.boletera.mobile.ui.puerta

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.provider.Settings
import android.util.Size
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.camera.core.Camera
import androidx.camera.core.CameraSelector
import androidx.camera.core.ExperimentalGetImage
import androidx.camera.core.FocusMeteringAction
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.ImageProxy
import androidx.camera.core.Preview
import androidx.camera.core.resolutionselector.ResolutionSelector
import androidx.camera.core.resolutionselector.ResolutionStrategy
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.focusable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.detectTransformGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.wrapContentHeight
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.State
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.ClipOp
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.clipPath
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.boundsInWindow
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.layout.positionInWindow
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import com.google.mlkit.vision.barcode.BarcodeScanner
import com.google.mlkit.vision.barcode.BarcodeScannerOptions
import com.google.mlkit.vision.barcode.BarcodeScanning
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.common.InputImage
import kotlinx.coroutines.delay
import mx.boletera.mobile.BuildConfig
import mx.boletera.mobile.R
import mx.boletera.mobile.data.LecturaDeFotograma
import mx.boletera.mobile.data.ModoPuerta
import mx.boletera.mobile.data.ReglasZoom
import mx.boletera.mobile.data.TonoVeredicto
import mx.boletera.mobile.data.interpretarFotograma
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.BtVeredicto
import mx.boletera.mobile.ui.comun.ConLetraAcotada
import mx.boletera.mobile.ui.comun.MedidasEquipo
import mx.boletera.mobile.ui.comun.Ph
import mx.boletera.mobile.ui.comun.usaRielEquipo
import mx.boletera.mobile.ui.taquilla.AjustesDeEquipo
import mx.boletera.mobile.ui.taquilla.AlturaBotonPrincipal
import mx.boletera.mobile.ui.taquilla.BotonContorno
import mx.boletera.mobile.ui.taquilla.BotonGrande
import mx.boletera.mobile.ui.taquilla.Disposicion
import mx.boletera.mobile.ui.taquilla.Pastilla
import mx.boletera.mobile.ui.taquilla.Texto
import androidx.annotation.DrawableRes
import androidx.compose.ui.graphics.Shadow
import mx.boletera.mobile.ui.v4.LocalV4
import mx.boletera.mobile.ui.v4.V4Boton
import mx.boletera.mobile.ui.v4.V4EstiloBoton
import mx.boletera.mobile.ui.v4.V4Gl
import mx.boletera.mobile.ui.v4.V4GlEquipo
import mx.boletera.mobile.ui.v4.V4Icono
import mx.boletera.mobile.ui.v4.V4Letra
import mx.boletera.mobile.ui.v4.EsquemaDeEscaner
import mx.boletera.mobile.ui.v4.V4Oro
import mx.boletera.mobile.ui.v4.controlesEnColumna
import mx.boletera.mobile.ui.v4.esquemaDeEscaner
import mx.boletera.mobile.ui.v4.topeDelMarcoDeLectura
import mx.boletera.mobile.ui.v4.v4Cristal
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/** ¿Ya hay permiso de cámara? Se vuelve a revisar al regresar de Ajustes. */
@Composable
private fun rememberPermisoCamara(): State<Boolean> {
    val ctx = LocalContext.current
    val estado = remember { mutableStateOf(tienePermisoCamara(ctx)) }
    val dueno = LocalLifecycleOwner.current
    DisposableEffect(dueno) {
        val observador = LifecycleEventObserver { _, evento ->
            if (evento == Lifecycle.Event.ON_RESUME) estado.value = tienePermisoCamara(ctx)
        }
        dueno.lifecycle.addObserver(observador)
        onDispose { dueno.lifecycle.removeObserver(observador) }
    }
    return estado
}

private fun tienePermisoCamara(ctx: Context): Boolean =
    ContextCompat.checkSelfPermission(ctx, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED

/** Un toque para enfocar: dónde (px dentro de la vista) y un número que cambia con cada toque para repetir el enfoque. */
private data class PuntoDeEnfoque(val x: Float, val y: Float, val n: Int)

/**
 * Pestaña Escanear: cámara a pantalla completa y CONTINUA (el siguiente boleto se lee sin tocar nada). El marco de lectura va
 * CENTRADO en el espacio libre entre la franja de arriba y los controles de abajo, con una línea que sube y baja, y el resto de
 * la cámara oscurecido. Pellizcar acerca (zoom), tocar enfoca, y los controles (Entrada/Salida, linterna, zoom, escribir el
 * código, historial, sonido) quedan junto al pulgar; con el teléfono acostado pasan a una columna a la derecha. Un lector
 * externo (teclado Bluetooth o USB) también lee: sus teclas llegan como un código y cierran con Enter.
 */
@Composable
internal fun EscanerScreen(
    vm: PuertaViewModel,
    disp: Disposicion,
    lectorActivo: Boolean,
    onHistorial: () -> Unit,
    onEscribirCodigo: () -> Unit,
    cabecera: @Composable () -> Unit,
) {
    val ctx = LocalContext.current
    val permiso by rememberPermisoCamara()
    var pidioPermiso by rememberSaveable { mutableStateOf(false) }
    var linterna by rememberSaveable { mutableStateOf(false) }
    var tieneLinterna by remember { mutableStateOf(false) }
    var zoom by rememberSaveable { mutableFloatStateOf(1f) }
    var zoomMaximo by remember { mutableFloatStateOf(1f) }
    var enfoque by remember { mutableStateOf<PuntoDeEnfoque?>(null) }
    var anilloDeEnfoque by remember { mutableStateOf<Offset?>(null) }
    var cuentaDeToques by remember { mutableIntStateOf(0) }
    // La cámara no arrancó (la usa otra app, falla el equipo): se dice en pantalla y se puede reintentar o escribir el código.
    var camaraFallo by remember { mutableStateOf(false) }
    var intentoDeCamara by remember { mutableIntStateOf(0) }
    val lanzador = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { }

    // La primera vez se pide el permiso solo; si lo niega, la pantalla explica y manda a Ajustes.
    LaunchedEffect(permiso) {
        if (!permiso && !pidioPermiso) {
            pidioPermiso = true
            lanzador.launch(Manifest.permission.CAMERA)
        }
    }

    if (!permiso) {
        SinPermisoDeCamara(
            onPermitir = { lanzador.launch(Manifest.permission.CAMERA) },
            onAjustes = { abrirAjustesDeLaApp(ctx) },
            onEscribirCodigo = onEscribirCodigo,
            cabecera = cabecera,
        )
        return
    }

    if (camaraFallo) {
        CamaraNoArranco(
            onReintentar = {
                camaraFallo = false
                intentoDeCamara += 1
            },
            onEscribirCodigo = onEscribirCodigo,
            cabecera = cabecera,
        )
        return
    }

    // El marco usa el mismo tono que el veredicto: un pase sin señal que no se pudo comprobar se ve ámbar, no verde.
    // Sin veredicto el marco y la línea son champaña (diseño v4); con veredicto toman el color del tono.
    val color = vm.veredicto?.resultado?.let { colorDelTono(tonoDeResultado(it)) } ?: V4Oro.C300
    // Con riel (tableta, teléfono acostado) no hay barra de abajo que reparta los insets: la pila de controles y el aviso
    // los respetan ellos mismos, o la barra de tareas de una tableta los tapa (PU-B1) y la de gestos choca con el aviso.
    val conRiel = usaRielEquipo(disp.anchoDp, disp.altoDp) || disp.apaisado
    // Las cuatro formas del diseño 95: retrato, tableta vertical, tableta horizontal y teléfono acostado (ver V4PuertaEscanerLogica).
    val esquema = esquemaDeEscaner(disp.anchoDp, disp.altoDp)
    val enColumna = esquema.controlesEnColumna
    val acostado = esquema == EsquemaDeEscaner.TELEFONO_ACOSTADO
    // Solo en la versión de pruebas: una pulsación larga sobre la ayuda muestra el campo de códigos de demostración.
    var demo by rememberSaveable { mutableStateOf(false) }
    var libre by remember { mutableStateOf(Rect.Zero) }
    // Alto real del aviso de abajo («Apunta al QR…», con letra 2.0 son dos renglones): el marco deja sitio a ESE alto y no a 56 dp
    // fijos, así el aviso nunca se monta sobre la esquina del marco (A6-PUERTA-07).
    var altoDelAviso by remember { mutableStateOf(0) }
    var origen by remember { mutableStateOf(Offset.Zero) }

    // Lector externo (HID): la caja recibe el teclado mientras ninguna hoja ni campo lo necesite.
    val foco = remember { FocusRequester() }
    var cajaEnfocada by remember { mutableStateOf(false) }
    LaunchedEffect(lectorActivo) {
        if (lectorActivo) runCatching { foco.requestFocus() }
    }
    LaunchedEffect(enfoque) {
        if (enfoque != null) {
            delay(900)
            anilloDeEnfoque = null
        }
    }

    Box(
        Modifier
            .fillMaxSize()
            .background(Color.Black)
            .onGloballyPositioned { origen = it.positionInWindow() }
            .onPreviewKeyEvent { evento ->
                // Solo si la caja misma tiene el teclado (no el campo de demostración ni una hoja) y con el lector activo.
                if (!lectorActivo || !cajaEnfocada) return@onPreviewKeyEvent false
                val nativo = evento.nativeKeyEvent
                val esFin = evento.key == Key.Enter || evento.key == Key.NumPadEnter || evento.key == Key.Tab
                val caracter = nativo.unicodeChar.takeIf { it > 0 && !nativo.isCtrlPressed && !nativo.isAltPressed }?.toChar()
                if (caracter == null && !esFin) return@onPreviewKeyEvent false
                if (evento.type == KeyEventType.KeyDown) vm.teclaDeLector(caracter, esFin)
                true
            }
            .focusRequester(foco)
            .onFocusChanged { cajaEnfocada = it.isFocused }
            .focusable(),
    ) {
        key(intentoDeCamara) {
            CamaraQr(
                linterna = linterna,
                zoom = zoom,
                enfoqueEn = enfoque,
                onLectura = vm::leido,
                onVarios = vm::variosQrALaVista,
                onLinternaDisponible = { tieneLinterna = it },
                onZoomMaximo = { zoomMaximo = it },
                onFalla = { camaraFallo = true },
                modifier = Modifier.fillMaxSize(),
                comoTextura = conRiel,
            )
        }
        // Pellizcar acerca; tocar enfoca ahí. Va ENTRE la cámara y los controles: lo que está encima sigue tocándose normal.
        Box(
            Modifier
                .fillMaxSize()
                .pointerInput(zoomMaximo) {
                    detectTransformGestures { _, _, cambio, _ -> zoom = ReglasZoom.acotar(zoom * cambio, zoomMaximo) }
                }
                .pointerInput(Unit) {
                    detectTapGestures { punto ->
                        cuentaDeToques += 1
                        enfoque = PuntoDeEnfoque(punto.x, punto.y, cuentaDeToques)
                        anilloDeEnfoque = punto
                    }
                },
        )
        MarcoDeLectura(
            color = color,
            libre = libre.translate(-origen.x, -origen.y),
            reservaAbajoPx = altoDelAviso,
            topeDp = topeDelMarcoDeLectura(esquema, MedidasEquipo.ESCANER_MAX_DP),
            // Acostado el aviso y Entrada | Salida tienen su propio renglón bajo el marco: el marco ya no les deja sitio aparte.
            sinReserva = enColumna,
            modifier = Modifier.fillMaxSize(),
        )
        anilloDeEnfoque?.let { AnilloDeEnfoque(it) }

        val pastillas: @Composable BoxScope.() -> Unit = {
            Column(Modifier.align(Alignment.TopCenter).padding(top = 8.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(6.dp)) {
                if (vm.validando) Pastilla("Validando…", Color.White, conPunto = true)
                vm.avisoDeCamara?.let { Pastilla(it, BtVeredicto.PideId.fondo, conPunto = true, maxLineas = 3) }
                if (zoom > 1.05f) Pastilla("Zoom ${ReglasZoom.rotulo(zoom)}", Color.White)
            }
        }
        // Diseño v4: el aviso va suelto bajo el marco, sin caja. La sombra suave lo deja legible sobre una cámara clara.
        val aviso: @Composable (Modifier) -> Unit = { base ->
            Text(
                if (vm.modo == ModoPuerta.ENTRADA) "Apunta al QR del boleto" else "Apunta al QR para registrar la salida",
                color = Color.White,
                style = V4Letra.Strong.copy(
                    fontSize = 18.sp,
                    shadow = Shadow(Color.Black.copy(alpha = 0.7f), Offset(0f, 2f), 8f),
                ),
                textAlign = TextAlign.Center,
                modifier = base
                    .onSizeChanged { altoDelAviso = it.height }
                    // Aire bajo el aviso: acostado quedaba a ~12 px de la barra de gestos (PU-A4-15).
                    .padding(start = 16.dp, end = 16.dp, top = 4.dp, bottom = if (enColumna) 4.dp else 20.dp)
                    .then(
                        if (BuildConfig.DEBUG) {
                            Modifier.pointerInput(Unit) { detectTapGestures(onLongPress = { demo = !demo }) }
                        } else {
                            Modifier
                        },
                    )
                    .padding(horizontal = 16.dp, vertical = 6.dp),
            )
        }
        val centro: @Composable BoxScope.() -> Unit = {
            pastillas()
            aviso(Modifier.align(Alignment.BottomCenter))
        }

        val alZoom = { zoom = ReglasZoom.siguiente(zoom, zoomMaximo) }
        if (enColumna) {
            // Tableta horizontal y teléfono acostado (diseño 95): la cabecera de punta a punta, el marco centrado con el aviso justo bajo
            // él y, a la derecha, los cinco controles en una columna. Entrada | Salida: bajo el aviso en tableta, abajo a la izquierda
            // en teléfono.
            Column(Modifier.fillMaxSize()) {
                Box(Modifier.fillMaxWidth().background(Brush.verticalGradient(listOf(Color.Black.copy(alpha = 0.8f), Color.Transparent)))) { cabecera() }
                Row(Modifier.weight(1f).fillMaxWidth().navigationBarsPadding()) {
                    Column(Modifier.weight(1f).fillMaxHeight()) {
                        Box(Modifier.weight(1f).fillMaxWidth().onGloballyPositioned { libre = it.boundsInWindow() }) {
                            pastillas()
                            // Acostado la puerta elegida va arriba a la izquierda, junto a la función (no le quita sitio al marco).
                            if (acostado && vm.hayQueElegirPuerta) {
                                Box(Modifier.align(Alignment.TopStart).padding(start = 12.dp, top = 4.dp)) { ChipDePuerta(vm, sobreCamara = true) }
                            }
                            // Solo en debug (la prueba CampoDeDemostracionSoloDebugTest exige BuildConfig.DEBUG en la misma línea de la llamada).
                            if (BuildConfig.DEBUG && demo) Box(Modifier.align(Alignment.TopCenter).padding(top = 52.dp).widthIn(max = 380.dp).padding(horizontal = 12.dp)) { CampoDeDemostracion(vm) }
                        }
                        if (acostado) {
                            Row(Modifier.fillMaxWidth().padding(start = 12.dp, end = 12.dp, bottom = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                                Box(Modifier.weight(1f)) { InterruptorDeModo(vm, Modifier.width(176.dp)) }
                                aviso(Modifier)
                                Spacer(Modifier.weight(1f))
                            }
                        } else {
                            Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) { aviso(Modifier) }
                            Box(Modifier.fillMaxWidth().padding(top = 8.dp, bottom = 24.dp), contentAlignment = Alignment.Center) {
                                InterruptorDeModo(vm, Modifier.widthIn(max = 320.dp).fillMaxWidth())
                            }
                        }
                    }
                    Column(
                        Modifier
                            .width(if (acostado) 80.dp else 104.dp)
                            .fillMaxHeight()
                            .verticalScroll(rememberScrollState())
                            .padding(end = 12.dp),
                        verticalArrangement = Arrangement.spacedBy(if (acostado) 6.dp else 14.dp, Alignment.CenterVertically),
                        horizontalAlignment = Alignment.CenterHorizontally,
                    ) {
                        BotonesDeEscaner(vm, linterna, tieneLinterna, { linterna = !linterna }, zoom, zoomMaximo, alZoom, onHistorial, onEscribirCodigo, tam = if (acostado) 48.dp else 56.dp)
                    }
                }
            }
        } else {
            Column(Modifier.fillMaxSize()) {
                Box(Modifier.fillMaxWidth().background(Brush.verticalGradient(listOf(Color.Black.copy(alpha = 0.8f), Color.Transparent)))) { cabecera() }
                Box(
                    Modifier.weight(1f).fillMaxWidth().onGloballyPositioned { libre = it.boundsInWindow() },
                    content = centro,
                )
                Column(
                    Modifier
                        .fillMaxWidth()
                        .background(Brush.verticalGradient(listOf(Color.Transparent, Color.Black.copy(alpha = 0.8f))))
                        .then(if (conRiel) Modifier.navigationBarsPadding() else Modifier)
                        .padding(horizontal = 16.dp)
                        .padding(top = 8.dp, bottom = 10.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    // En tableta los controles no se estiran a todo el ancho: una columna centrada de 600 dp (G16).
                    Column(
                        Modifier.widthIn(max = MedidasEquipo.COLUMNA_MAX_DP.dp).fillMaxWidth(),
                        verticalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        ControlesDeEscaner(vm, esquema, linterna, tieneLinterna, { linterna = !linterna }, zoom, zoomMaximo, alZoom, onHistorial, onEscribirCodigo, demo = demo)
                    }
                }
            }
        }
    }
}

/** Un círculo que se ve un instante donde se tocó para enfocar. */
@Composable
private fun AnilloDeEnfoque(punto: Offset) {
    Canvas(Modifier.fillMaxSize()) {
        drawCircle(Color.White, radius = 34.dp.toPx(), center = punto, style = Stroke(width = 3.dp.toPx()))
    }
}

/**
 * Retrato y tableta vertical: Entrada/Salida abajo y, debajo, los botones redondos de 56 dp (linterna, zoom, escribir el código,
 * historial y sonido). Si no caben en una fila bajan a otra: nada se corta con letra grande ni en teléfonos angostos. En tableta
 * Entrada | Salida mide lo que el diseño (320 dp, centrada) y no se estira por toda la columna. En la versión de pruebas añade un
 * campo para teclear códigos de demostración (nunca en release).
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ControlesDeEscaner(
    vm: PuertaViewModel,
    esquema: EsquemaDeEscaner,
    linterna: Boolean,
    tieneLinterna: Boolean,
    onLinterna: () -> Unit,
    zoom: Float,
    zoomMaximo: Float,
    onZoom: () -> Unit,
    onHistorial: () -> Unit,
    onEscribirCodigo: () -> Unit,
    demo: Boolean,
) {
    ConLetraAcotada {
        if (esquema == EsquemaDeEscaner.TABLET_VERTICAL) {
            Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) {
                InterruptorDeModo(vm, Modifier.widthIn(max = 320.dp).fillMaxWidth())
            }
        } else {
            InterruptorDeModo(vm = vm, modifier = Modifier.fillMaxWidth())
        }
        FlowRow(
            Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(10.dp, Alignment.CenterHorizontally),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            BotonesDeEscaner(vm, linterna, tieneLinterna, onLinterna, zoom, zoomMaximo, onZoom, onHistorial, onEscribirCodigo)
        }
        if (BuildConfig.DEBUG && demo) CampoDeDemostracion(vm)
    }
}

/**
 * Los cinco botones redondos del escáner, sueltos (el contenedor decide si van en fila o en columna): linterna (si el equipo la
 * tiene), zoom (si la cámara lo ofrece), escribir el código, historial y sonido.
 */
@Composable
private fun BotonesDeEscaner(
    vm: PuertaViewModel,
    linterna: Boolean,
    tieneLinterna: Boolean,
    onLinterna: () -> Unit,
    zoom: Float,
    zoomMaximo: Float,
    onZoom: () -> Unit,
    onHistorial: () -> Unit,
    onEscribirCodigo: () -> Unit,
    tam: Dp = 56.dp,
) {
    val ctx = LocalContext.current
    val sonido = AjustesDeEquipo.sonido
    LaunchedEffect(Unit) { AjustesDeEquipo.cargar(ctx) }
    if (tieneLinterna) {
        BotonCircular(
            icono = V4GlEquipo.Flashlight,
            descripcion = if (linterna) "Apagar linterna" else "Encender linterna",
            activo = linterna,
            onClick = onLinterna,
            tam = tam,
        )
    }
    if (ReglasZoom.seOfrece(zoomMaximo)) {
        BotonCircular(
            icono = null,
            rotulo = ReglasZoom.rotulo(zoom),
            descripcion = "Acercar la cámara. Ahora ${ReglasZoom.rotulo(zoom)}",
            activo = zoom > 1.05f,
            onClick = onZoom,
            tam = tam,
        )
    }
    BotonCircular(V4GlEquipo.Keyboard, "Escribir el código del boleto", activo = false, onClick = onEscribirCodigo, tam = tam)
    BotonCircular(V4GlEquipo.Historial, "Ver los últimos escaneos", activo = false, onClick = onHistorial, tam = tam)
    BotonCircular(
        // Phosphor no trae «altavoz tachado»: el apagado sigue siendo el glifo de siempre.
        icono = if (sonido) V4GlEquipo.SpeakerHigh else R.drawable.ph_speaker_slash,
        descripcion = if (sonido) "Silenciar los sonidos" else "Activar los sonidos",
        activo = false,
        onClick = { AjustesDeEquipo.cambiarSonido(ctx, !sonido) },
        tam = tam,
    )
}

/**
 * Botón redondo de cristal de 56 dp (el mínimo táctil de la puerta), solo con el glifo (diseño v4). Con `rotulo` lleva texto («2×»)
 * en lugar de ícono. Encendido (linterna, zoom) se rellena de champaña, como la pestaña activa de la barra.
 */
@Composable
private fun BotonCircular(@DrawableRes icono: Int?, descripcion: String, activo: Boolean, onClick: () -> Unit, rotulo: String? = null, tam: Dp = 56.dp) {
    val c = LocalV4.current
    val tinta = if (activo) c.onInk else Color.White
    Box(
        Modifier
            .size(tam)
            .v4Cristal(CircleShape, if (activo) c.ink else Color.Black.copy(alpha = 0.55f))
            .clickable(role = Role.Button, onClickLabel = descripcion, onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        if (icono != null) {
            V4Icono(icono, tinta, tam = if (tam < 56.dp) 24.dp else 26.dp, descripcion = descripcion)
        } else if (rotulo != null) {
            Text(rotulo, color = tinta, style = V4Letra.FigS.copy(fontSize = 17.sp), maxLines = 1, softWrap = false)
        }
    }
}

/**
 * SOLO EN DEBUG (una pulsación larga sobre «Apunta al QR…» lo muestra): teclear «demo:pase», «demo:franja», «demo:rechazo»,
 * «demo:yaentro», «demo:equivocada», «demo:aviso» o «demo:sinred» enseña ese veredicto sin cámara; cualquier otro texto entra por
 * el mismo camino que un QR leído (el código escrito del boleto). En release este composable no se compila al flujo:
 * `BuildConfig.DEBUG` es falso y no se llama.
 */
@Composable
private fun CampoDeDemostracion(vm: PuertaViewModel) {
    val piel = LocalPiel.current
    var texto by rememberSaveable { mutableStateOf("") }
    Row(
        Modifier
            .fillMaxWidth()
            .background(Color.Black.copy(alpha = 0.8f), RoundedCornerShape(14.dp))
            .padding(horizontal = 10.dp, vertical = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        androidx.compose.foundation.text.BasicTextField(
            value = texto,
            onValueChange = { texto = it.take(60) },
            singleLine = true,
            textStyle = TextStyle(color = Color.White, fontSize = 16.sp),
            cursorBrush = SolidColor(Color.White),
            modifier = Modifier.weight(1f).heightIn(min = 56.dp).wrapContentHeight(Alignment.CenterVertically),
            decorationBox = { campo ->
                if (texto.isEmpty()) Text("DEBUG · demo:pase / demo:rechazo / código", color = Color.White.copy(alpha = 0.8f), fontSize = 16.sp, maxLines = 1)
                campo()
            },
        )
        Box(
            Modifier
                .heightIn(min = 56.dp)
                .background(piel.exito, RoundedCornerShape(10.dp))
                .clickable(role = Role.Button, onClickLabel = "Probar el código de demostración") {
                    if (!vm.leidoDeDemostracion(texto)) vm.leido(texto)
                }
                .padding(horizontal = 14.dp),
            contentAlignment = Alignment.Center,
        ) { Text("Probar", color = Color.Black, fontSize = 16.sp, fontWeight = FontWeight.Bold) }
    }
}

@Composable
private fun SinPermisoDeCamara(onPermitir: () -> Unit, onAjustes: () -> Unit, onEscribirCodigo: () -> Unit, cabecera: @Composable () -> Unit) {
    val c = LocalV4.current
    Column(Modifier.fillMaxSize().background(c.bg)) {
        cabecera()
        Column(
            Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(24.dp),
            verticalArrangement = Arrangement.Center,
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            GlifoDeEstado(R.drawable.ph_video_camera_slash, c.ink)
            Spacer(Modifier.height(20.dp))
            Text("Necesitamos la cámara", color = c.tx, style = V4Letra.Title.copy(fontSize = 26.sp, lineHeight = 30.sp), textAlign = TextAlign.Center)
            Spacer(Modifier.height(8.dp))
            Text(
                "Sin la cámara no se pueden leer los boletos. Solo se usa para escanear el QR: no se guarda ninguna foto.",
                color = c.tx2,
                style = V4Letra.Body.copy(fontSize = 18.sp, lineHeight = 26.sp),
                textAlign = TextAlign.Center,
            )
            Spacer(Modifier.height(24.dp))
            V4Boton("Permitir la cámara", onPermitir, Modifier.widthIn(max = MedidasEquipo.COLUMNA_MAX_DP.dp), V4EstiloBoton.Primario)
            Spacer(Modifier.height(12.dp))
            V4Boton("Abrir ajustes", onAjustes, Modifier.widthIn(max = MedidasEquipo.COLUMNA_MAX_DP.dp), V4EstiloBoton.Secundario)
            Spacer(Modifier.height(12.dp))
            // Sin cámara la puerta no se detiene: el código del boleto se escribe (o llega de un lector externo).
            V4Boton(
                "Escribir el código del boleto",
                onEscribirCodigo,
                Modifier.widthIn(max = MedidasEquipo.COLUMNA_MAX_DP.dp),
                V4EstiloBoton.Secundario,
                icono = V4GlEquipo.Keyboard,
            )
            Spacer(Modifier.height(10.dp))
            Text(
                "Si el permiso ya no se puede pedir, actívalo en Ajustes › Permisos › Cámara.",
                color = c.tx3,
                style = V4Letra.Meta,
                textAlign = TextAlign.Center,
            )
        }
    }
}

/** La cámara no arrancó: se dice, se puede reintentar y, mientras, la puerta sigue con el código escrito. */
@Composable
private fun CamaraNoArranco(onReintentar: () -> Unit, onEscribirCodigo: () -> Unit, cabecera: @Composable () -> Unit) {
    val c = LocalV4.current
    Column(Modifier.fillMaxSize().background(c.bg)) {
        cabecera()
        Column(
            Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(24.dp),
            verticalArrangement = Arrangement.Center,
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            GlifoDeEstado(R.drawable.ph_video_camera_slash, c.warn)
            Spacer(Modifier.height(20.dp))
            Text("La cámara no arrancó", color = c.tx, style = V4Letra.Title.copy(fontSize = 26.sp, lineHeight = 30.sp), textAlign = TextAlign.Center)
            Spacer(Modifier.height(8.dp))
            Text(
                "Puede que otra app la esté usando. Ciérrala y vuelve a intentar. Mientras tanto puedes escribir el código del boleto.",
                color = c.tx2,
                style = V4Letra.Body.copy(fontSize = 18.sp, lineHeight = 26.sp),
                textAlign = TextAlign.Center,
            )
            Spacer(Modifier.height(24.dp))
            V4Boton("Reintentar la cámara", onReintentar, Modifier.widthIn(max = MedidasEquipo.COLUMNA_MAX_DP.dp), V4EstiloBoton.Primario, alto = 64.dp)
            Spacer(Modifier.height(12.dp))
            V4Boton(
                "Escribir el código del boleto",
                onEscribirCodigo,
                Modifier.widthIn(max = MedidasEquipo.COLUMNA_MAX_DP.dp),
                V4EstiloBoton.Secundario,
                icono = V4GlEquipo.Keyboard,
            )
        }
    }
}

/** El glifo grande de un estado de la cámara, en un círculo de cristal con filo del color del aviso. */
@Composable
private fun GlifoDeEstado(@DrawableRes glifo: Int, tinte: Color) {
    Box(
        Modifier
            .size(96.dp)
            .v4Cristal(CircleShape, tinte.copy(alpha = 0.14f)),
        contentAlignment = Alignment.Center,
    ) {
        V4Icono(glifo, tinte, tam = 44.dp)
    }
}

private fun abrirAjustesDeLaApp(ctx: Context) {
    val intento = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", ctx.packageName, null))
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    runCatching { ctx.startActivity(intento) }
}

/**
 * Marco con esquinas centrado en `libre` (el espacio entre la franja de arriba y los controles), la cámara
 * oscurecida alrededor y una línea que sube y baja. Con las animaciones apagadas en el teléfono, la línea queda quieta.
 */
@Composable
private fun MarcoDeLectura(
    color: Color,
    libre: Rect,
    reservaAbajoPx: Int = 0,
    topeDp: Int = MedidasEquipo.ESCANER_MAX_DP,
    sinReserva: Boolean = false,
    modifier: Modifier = Modifier,
) {
    val ctx = LocalContext.current
    val sinMovimiento = remember {
        runCatching { Settings.Global.getFloat(ctx.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f }.getOrDefault(false)
    }
    val transicion = rememberInfiniteTransition(label = "linea")
    val avance by transicion.animateFloat(
        initialValue = 0.08f,
        targetValue = 0.92f,
        animationSpec = infiniteRepeatable(tween(1800, easing = LinearEasing), RepeatMode.Reverse),
        label = "avance",
    )
    Canvas(modifier) {
        val zona = if (libre.width > 1f && libre.height > 1f) libre else Rect(0f, 0f, size.width, size.height)
        // Deja sitio al texto de ayuda de abajo: el cuadrado nunca lo tapa.
        // Nunca pasa de 480 dp (en tableta el marco no se estira a todo el espacio) y siempre queda centrado.
        // Lo que pide el aviso medido (más 8 dp de aire), y nunca menos que los 56 dp de siempre.
        val reserva = if (sinReserva) 0f else maxOf(56.dp.toPx(), reservaAbajoPx + 8.dp.toPx())
        // El tope depende de la forma de la pantalla (440 tableta vertical, 360 horizontal, 190 teléfono acostado; diseño 95).
        val lado = (minOf(zona.width, zona.height - reserva) * (if (sinReserva) 0.9f else 0.82f))
            .coerceAtMost(topeDp.dp.toPx())
            .coerceAtLeast(0f)
        val izquierda = zona.left + (zona.width - lado) / 2f
        val arriba = zona.top + (zona.height - reserva - lado) / 2f + 4.dp.toPx()
        val radio = 28.dp.toPx()

        val hueco = Path().apply {
            addRoundRect(androidx.compose.ui.geometry.RoundRect(izquierda, arriba, izquierda + lado, arriba + lado, CornerRadius(radio)))
        }
        clipPath(hueco, clipOp = ClipOp.Difference) {
            drawRect(Color.Black.copy(alpha = 0.6f))
        }

        // Línea de lectura: un degradado horizontal que sube y baja dentro del marco.
        val y = arriba + lado * (if (sinMovimiento) 0.5f else avance)
        drawLine(
            brush = Brush.horizontalGradient(
                listOf(Color.Transparent, color.copy(alpha = 0.95f), Color.Transparent),
                startX = izquierda,
                endX = izquierda + lado,
            ),
            start = Offset(izquierda + 16.dp.toPx(), y),
            end = Offset(izquierda + lado - 16.dp.toPx(), y),
            strokeWidth = 4.dp.toPx(),
            cap = StrokeCap.Round,
        )

        val largo = lado * 0.20f
        val grosor = 7.dp.toPx()
        val trazo = Stroke(width = grosor, cap = StrokeCap.Round)
        fun esquina(x: Float, yy: Float, dx: Float, dy: Float) {
            val p = Path().apply {
                moveTo(x, yy + dy * largo)
                lineTo(x, yy + dy * radio)
                quadraticTo(x, yy, x + dx * radio, yy)
                lineTo(x + dx * largo, yy)
            }
            drawPath(p, color, style = trazo)
        }
        esquina(izquierda, arriba, 1f, 1f)
        esquina(izquierda + lado, arriba, -1f, 1f)
        esquina(izquierda, arriba + lado, 1f, -1f)
        esquina(izquierda + lado, arriba + lado, -1f, -1f)
    }
}

/**
 * Vista de la cámara trasera con lectura continua de QR (ML Kit, modelo dentro del APK). El análisis va a ~1280×720: con los
 * 640×480 de omisión un QR chico o lejano no se leía. El enfoque es continuo; un toque enfoca y mide la luz ahí, y `zoom` acerca.
 */
@Composable
private fun CamaraQr(
    linterna: Boolean,
    zoom: Float,
    enfoqueEn: PuntoDeEnfoque?,
    onLectura: (String) -> Unit,
    onVarios: () -> Unit,
    onLinternaDisponible: (Boolean) -> Unit,
    onZoomMaximo: (Float) -> Unit,
    onFalla: () -> Unit,
    modifier: Modifier = Modifier,
    /**
     * Con riel lateral (tableta, teléfono acostado) la vista de la cámara va como textura y recortada a su caja: con
     * la superficie «de rendimiento» la imagen se desbordaba bajo el riel y su fondo quedaba en blanco de cámara (PU-B1).
     */
    comoTextura: Boolean = false,
) {
    val ctx = LocalContext.current
    val dueno = LocalLifecycleOwner.current
    val alLeer by rememberUpdatedState(onLectura)
    val alVerVarios by rememberUpdatedState(onVarios)
    val alSaberLinterna by rememberUpdatedState(onLinternaDisponible)
    val alSaberZoom by rememberUpdatedState(onZoomMaximo)
    val alFallar by rememberUpdatedState(onFalla)
    val vista = remember(comoTextura) {
        PreviewView(ctx).apply {
            if (comoTextura) implementationMode = PreviewView.ImplementationMode.COMPATIBLE
            clipToOutline = true
            clipChildren = true
            scaleType = PreviewView.ScaleType.FILL_CENTER
            keepScreenOn = true // en la puerta la pantalla no se apaga mientras se escanea
        }
    }
    var camara by remember { mutableStateOf<Camera?>(null) }
    val ejecutor = remember { Executors.newSingleThreadExecutor() }
    val lector = remember {
        BarcodeScanning.getClient(
            BarcodeScannerOptions.Builder().setBarcodeFormats(Barcode.FORMAT_QR_CODE).build(),
        )
    }

    DisposableEffect(dueno) {
        val futuro = ProcessCameraProvider.getInstance(ctx)
        futuro.addListener(
            {
                val proveedor = runCatching { futuro.get() }.getOrNull()
                if (proveedor == null) {
                    alFallar()
                    return@addListener
                }
                val previa = Preview.Builder().build().also { it.surfaceProvider = vista.surfaceProvider }
                val resolucion = ResolutionSelector.Builder()
                    .setResolutionStrategy(ResolutionStrategy(Size(1280, 720), ResolutionStrategy.FALLBACK_RULE_CLOSEST_HIGHER_THEN_LOWER))
                    .build()
                val analisis = ImageAnalysis.Builder()
                    .setResolutionSelector(resolucion)
                    .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
                    .build()
                    .also { it.setAnalyzer(ejecutor, AnalizadorQr(lector, { texto -> alLeer(texto) }, { alVerVarios() })) }
                val arranco = runCatching {
                    proveedor.unbindAll()
                    val c = proveedor.bindToLifecycle(dueno, CameraSelector.DEFAULT_BACK_CAMERA, previa, analisis)
                    camara = c
                    alSaberLinterna(c.cameraInfo.hasFlashUnit())
                    // No se ofrece más zoom del que una lectura aguanta: arriba de 8× la imagen ya no mejora.
                    alSaberZoom((c.cameraInfo.zoomState.value?.maxZoomRatio ?: 1f).coerceAtMost(8f))
                }.isSuccess
                // Antes la falla se tragaba y quedaba una pantalla negra sin explicación en plena fila.
                if (!arranco) alFallar()
            },
            ContextCompat.getMainExecutor(ctx),
        )
        onDispose {
            runCatching { futuro.get().unbindAll() }
            camara = null
        }
    }
    DisposableEffect(Unit) {
        onDispose {
            ejecutor.shutdown()
            lector.close()
        }
    }
    LaunchedEffect(camara, linterna) {
        camara?.cameraControl?.enableTorch(linterna)
    }
    LaunchedEffect(camara, zoom) {
        val maximo = camara?.cameraInfo?.zoomState?.value?.maxZoomRatio ?: 1f
        camara?.cameraControl?.setZoomRatio(ReglasZoom.acotar(zoom, maximo))
    }
    LaunchedEffect(camara, enfoqueEn) {
        val punto = enfoqueEn ?: return@LaunchedEffect
        val control = camara?.cameraControl ?: return@LaunchedEffect
        runCatching {
            val medida = vista.meteringPointFactory.createPoint(punto.x, punto.y)
            val accion = FocusMeteringAction.Builder(medida, FocusMeteringAction.FLAG_AF or FocusMeteringAction.FLAG_AE)
                .setAutoCancelDuration(3, TimeUnit.SECONDS)
                .build()
            control.startFocusAndMetering(accion)
        }
    }

    AndroidView(factory = { vista }, modifier = modifier.clipToBounds())
}

/** Cada cuadro de la cámara pasa por ML Kit; la primera lectura con texto se manda a la puerta. */
private class AnalizadorQr(
    private val lector: BarcodeScanner,
    private val alLeer: (String) -> Unit,
    private val alVerVarios: () -> Unit,
) : ImageAnalysis.Analyzer {
    @androidx.annotation.OptIn(ExperimentalGetImage::class)
    override fun analyze(imageProxy: ImageProxy) {
        val media = imageProxy.image
        if (media == null) {
            imageProxy.close()
            return
        }
        val imagen = InputImage.fromMediaImage(media, imageProxy.imageInfo.rotationDegrees)
        lector.process(imagen)
            .addOnSuccessListener { lecturas ->
                when (val f = interpretarFotograma(lecturas.map { it.rawValue })) {
                    LecturaDeFotograma.Nada -> Unit
                    is LecturaDeFotograma.Uno -> alLeer(f.texto)
                    LecturaDeFotograma.Varios -> alVerVarios()
                }
            }
            .addOnCompleteListener { imageProxy.close() }
    }
}
