package mx.boletera.mobile.ui.puerta

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.camera.core.Camera
import androidx.camera.core.CameraSelector
import androidx.camera.core.ExperimentalGetImage
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.ImageProxy
import androidx.camera.core.Preview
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
import androidx.compose.foundation.layout.*
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.FlashOff
import androidx.compose.material.icons.outlined.FlashOn
import androidx.compose.material.icons.outlined.History
import androidx.compose.material.icons.outlined.PhotoCamera
import androidx.compose.material.icons.outlined.VolumeOff
import androidx.compose.material.icons.outlined.VolumeUp
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.ClipOp
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.clipPath
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.boundsInWindow
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.layout.positionInWindow
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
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
import mx.boletera.mobile.data.*
import mx.boletera.mobile.ui.Fuentes
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.comun.ConLetraAcotada
import mx.boletera.mobile.ui.comun.MedidasEquipo
import mx.boletera.mobile.BuildConfig
import mx.boletera.mobile.ui.taquilla.AjustesDeEquipo
import mx.boletera.mobile.ui.taquilla.AlturaBoton
import mx.boletera.mobile.ui.taquilla.BotonContorno
import mx.boletera.mobile.ui.taquilla.BotonGrande
import mx.boletera.mobile.ui.comun.usaRielEquipo
import mx.boletera.mobile.ui.taquilla.Disposicion
import mx.boletera.mobile.ui.taquilla.Monto
import mx.boletera.mobile.ui.taquilla.Pastilla
import mx.boletera.mobile.ui.taquilla.Texto
import java.util.concurrent.Executors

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

/**
 * Pestaña Escanear: cámara a pantalla completa. El marco de lectura va CENTRADO en el espacio libre entre la franja de
 * arriba y los controles de abajo (no en la pantalla entera), con una línea que sube y baja para mostrar que está
 * leyendo, y el resto de la cámara oscurecido. Los controles (Entrada/Salida, linterna, historial, sonido) quedan junto
 * al pulgar. En teléfono acostado pasan a una columna a la derecha.
 */
@Composable
internal fun EscanerScreen(
    vm: PuertaViewModel,
    disp: Disposicion,
    onHistorial: () -> Unit,
    cabecera: @Composable () -> Unit,
) {
    val ctx = LocalContext.current
    val permiso by rememberPermisoCamara()
    var pidioPermiso by rememberSaveable { mutableStateOf(false) }
    var linterna by rememberSaveable { mutableStateOf(false) }
    var tieneLinterna by remember { mutableStateOf(false) }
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
            cabecera = cabecera,
        )
        return
    }

    // El marco usa el mismo tono que la hoja: un pase sin señal que no se pudo comprobar se ve ámbar, no verde.
    val color = when (vm.veredicto?.resultado?.let(::tonoDeResultado)) {
        TonoVeredicto.VERDE -> Color(0xFF4ADE80)
        TonoVeredicto.ROJO -> Color(0xFFFF6B6B)
        TonoVeredicto.AMBAR -> Color(0xFFFFB347)
        null -> Color.White
    }
    // Con riel (tableta, teléfono acostado) no hay barra de abajo que reparta los insets: la pila de controles y el aviso
    // los respetan ellos mismos, o la barra de tareas de una tableta los tapa (PU-B1) y la de gestos choca con el aviso.
    val conRiel = usaRielEquipo(disp.anchoDp, disp.altoDp) || disp.apaisado
    // Solo en la versión de pruebas: una pulsación larga sobre la ayuda muestra el campo de códigos de demostración.
    var demo by rememberSaveable { mutableStateOf(false) }
    var libre by remember { mutableStateOf(Rect.Zero) }
    // Alto real del aviso de abajo («Apunta al QR…», con letra 2.0 son dos renglones): el marco deja sitio a ESE alto y no a 56 dp
    // fijos, así el aviso nunca se monta sobre la esquina del marco (A6-PUERTA-07).
    var altoDelAviso by remember { mutableStateOf(0) }
    var origen by remember { mutableStateOf(androidx.compose.ui.geometry.Offset.Zero) }

    Box(
        Modifier
            .fillMaxSize()
            .background(Color.Black)
            .onGloballyPositioned { origen = it.positionInWindow() },
    ) {
        CamaraQr(
            linterna = linterna,
            onLectura = vm::leido,
            onLinternaDisponible = { tieneLinterna = it },
            modifier = Modifier.fillMaxSize(),
            comoTextura = conRiel,
        )
        MarcoDeLectura(color = color, libre = libre.translate(-origen.x, -origen.y), reservaAbajoPx = altoDelAviso, modifier = Modifier.fillMaxSize())

        val centro: @Composable BoxScope.() -> Unit = {
            if (vm.validando) {
                Box(Modifier.align(Alignment.TopCenter).padding(top = 8.dp)) { Pastilla("Validando…", Color.White, conPunto = true) }
            }
            Texto(
                if (vm.modo == ModoPuerta.ENTRADA) "Apunta al QR del boleto" else "Apunta al QR para registrar la salida",
                color = Color.White,
                tamano = 18.sp,
                alineacion = TextAlign.Center,
                modifier = Modifier
                    .align(Alignment.BottomCenter)
                    .onSizeChanged { altoDelAviso = it.height }
                    // Aire bajo el aviso: acostado quedaba a ~12 px de la barra de gestos (PU-A4-15).
                    .padding(start = 16.dp, end = 16.dp, top = 4.dp, bottom = 20.dp)
                    // Con fondo oscuro: sobre una cámara clara el texto blanco no se perdía.
                    .background(Color(0x99000000), RoundedCornerShape(12.dp))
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

        if (disp.apaisado) {
            Row(Modifier.fillMaxSize()) {
                Column(Modifier.weight(1f).fillMaxHeight()) {
                    Box(Modifier.fillMaxWidth().background(Brush.verticalGradient(listOf(Color(0xCC000000), Color.Transparent)))) { cabecera() }
                    Box(
                        Modifier.weight(1f).fillMaxWidth().navigationBarsPadding().onGloballyPositioned { libre = it.boundsInWindow() },
                        content = centro,
                    )
                }
                Column(
                    Modifier
                        .width(264.dp)
                        .fillMaxHeight()
                        .background(Color(0x99000000))
                        .statusBarsPadding()
                        .navigationBarsPadding()
                        .padding(12.dp)
                        .verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(10.dp, Alignment.CenterVertically),
                ) {
                    ControlesDeEscaner(vm, disp, linterna, tieneLinterna, { linterna = !linterna }, onHistorial, lateral = true, demo = demo)
                }
            }
        } else {
            Column(Modifier.fillMaxSize()) {
                Box(Modifier.fillMaxWidth().background(Brush.verticalGradient(listOf(Color(0xCC000000), Color.Transparent)))) { cabecera() }
                Box(
                    Modifier.weight(1f).fillMaxWidth().onGloballyPositioned { libre = it.boundsInWindow() },
                    content = centro,
                )
                Column(
                    Modifier
                        .fillMaxWidth()
                        .background(Brush.verticalGradient(listOf(Color.Transparent, Color(0xCC000000))))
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
                        ControlesDeEscaner(vm, disp, linterna, tieneLinterna, { linterna = !linterna }, onHistorial, lateral = false, demo = demo)
                    }
                }
            }
        }
    }
}

/**
 * Entrada/Salida, linterna, historial y sonido: lo que se toca con el pulgar, abajo (o a la derecha si el teléfono
 * está acostado). En la versión de pruebas añade un campo para teclear códigos de demostración (nunca en release).
 */
@Composable
private fun ControlesDeEscaner(
    vm: PuertaViewModel,
    disp: Disposicion,
    linterna: Boolean,
    tieneLinterna: Boolean,
    onLinterna: () -> Unit,
    onHistorial: () -> Unit,
    lateral: Boolean,
    demo: Boolean,
) {
    val ctx = LocalContext.current
    val sonido = AjustesDeEquipo.sonido
    LaunchedEffect(Unit) { AjustesDeEquipo.cargar(ctx) }

    val botones: @Composable RowScope.() -> Unit = {
        if (tieneLinterna) {
            BotonCircular(
                icono = if (linterna) Icons.Outlined.FlashOn else Icons.Outlined.FlashOff,
                descripcion = if (linterna) "Apagar linterna" else "Encender linterna",
                activo = linterna,
                onClick = onLinterna,
            )
        }
        BotonCircular(Icons.Outlined.History, "Ver los últimos escaneos", activo = false, onClick = onHistorial)
        BotonCircular(
            icono = if (sonido) Icons.Outlined.VolumeUp else Icons.Outlined.VolumeOff,
            descripcion = if (sonido) "Silenciar los sonidos" else "Activar los sonidos",
            activo = false,
            onClick = { AjustesDeEquipo.cambiarSonido(ctx, !sonido) },
        )
    }

    ConLetraAcotada {
        if (lateral || disp.letraGrande) {
            InterruptorDeModo(vm, Modifier.fillMaxWidth())
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp, Alignment.CenterHorizontally), content = botones)
        } else {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                InterruptorDeModo(vm, Modifier.weight(1f))
                botones()
            }
        }
        if (BuildConfig.DEBUG && demo) CampoDeDemostracion(vm)
    }
}

@Composable
private fun BotonCircular(icono: androidx.compose.ui.graphics.vector.ImageVector, descripcion: String, activo: Boolean, onClick: () -> Unit) {
    Box(
        Modifier
            .size(AlturaBoton)
            .background(if (activo) Color(0xFFFFD58A) else Color(0x99000000), CircleShape)
            .border(2.dp, Color.White.copy(alpha = 0.8f), CircleShape)
            .clickable(role = Role.Button, onClickLabel = descripcion, onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        Icon(icono, contentDescription = descripcion, tint = if (activo) Color(0xFF1A1205) else Color.White, modifier = Modifier.size(30.dp))
    }
}

/**
 * SOLO EN DEBUG (una pulsación larga sobre «Apunta al QR…» lo muestra): teclear «demo:pase», «demo:rechazo», «demo:aviso» o «demo:sinred» enseña ese veredicto sin cámara;
 * cualquier otro texto entra por el mismo camino que un QR leído (el código escrito del boleto). En release este
 * composable no se compila al flujo: `BuildConfig.DEBUG` es falso y no se llama.
 */
@Composable
private fun CampoDeDemostracion(vm: PuertaViewModel) {
    var texto by rememberSaveable { mutableStateOf("") }
    Row(
        Modifier
            .fillMaxWidth()
            .background(Color(0xCC000000), RoundedCornerShape(14.dp))
            .padding(horizontal = 10.dp, vertical = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        androidx.compose.foundation.text.BasicTextField(
            value = texto,
            onValueChange = { texto = it.take(60) },
            singleLine = true,
            textStyle = androidx.compose.ui.text.TextStyle(color = Color.White, fontSize = 16.sp),
            cursorBrush = androidx.compose.ui.graphics.SolidColor(Color.White),
            modifier = Modifier.weight(1f).heightIn(min = 48.dp).wrapContentHeight(Alignment.CenterVertically),
            decorationBox = { campo ->
                if (texto.isEmpty()) Text("DEBUG · demo:pase / demo:rechazo / código", color = Color(0xFFD0D0D0), fontSize = 16.sp, maxLines = 1)
                campo()
            },
        )
        Box(
            Modifier
                .heightIn(min = 48.dp)
                .background(Color(0xFF4ADE80), RoundedCornerShape(10.dp))
                .clickable(role = Role.Button, onClickLabel = "Probar el código de demostración") {
                    if (!vm.leidoDeDemostracion(texto)) vm.leido(texto)
                }
                .padding(horizontal = 14.dp),
            contentAlignment = Alignment.Center,
        ) { Text("Probar", color = Color(0xFF052E16), fontSize = 16.sp, fontWeight = FontWeight.Bold) }
    }
}

@Composable
private fun SinPermisoDeCamara(onPermitir: () -> Unit, onAjustes: () -> Unit, cabecera: @Composable () -> Unit) {
    val piel = LocalPiel.current
    Column(Modifier.fillMaxSize().background(piel.fondo)) {
        cabecera()
        Column(
            Modifier.weight(1f).fillMaxWidth().padding(24.dp),
            verticalArrangement = Arrangement.Center,
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Icon(Icons.Outlined.PhotoCamera, contentDescription = null, tint = piel.acento, modifier = Modifier.size(72.dp))
            Spacer(Modifier.height(16.dp))
            Texto("Necesitamos la cámara", tamano = 24.sp, peso = FontWeight.Bold, alineacion = TextAlign.Center)
            Spacer(Modifier.height(8.dp))
            Texto(
                "Sin la cámara no se pueden leer los boletos. Solo se usa para escanear el QR: no se guarda ninguna foto.",
                color = piel.tintaSuave,
                tamano = 18.sp,
                alineacion = TextAlign.Center,
            )
            Spacer(Modifier.height(24.dp))
            BotonGrande("Permitir la cámara", onPermitir)
            Spacer(Modifier.height(12.dp))
            BotonContorno("Abrir ajustes", onAjustes)
            Spacer(Modifier.height(8.dp))
            Texto(
                "Si el permiso ya no se puede pedir, actívalo en Ajustes › Permisos › Cámara.",
                color = piel.tintaSuave,
                alineacion = TextAlign.Center,
            )
        }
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
private fun MarcoDeLectura(color: Color, libre: Rect, reservaAbajoPx: Int = 0, modifier: Modifier = Modifier) {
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
        val reserva = maxOf(56.dp.toPx(), reservaAbajoPx + 8.dp.toPx())
        val lado = (minOf(zona.width, zona.height - reserva) * 0.82f)
            .coerceAtMost(MedidasEquipo.ESCANER_MAX_DP.dp.toPx())
            .coerceAtLeast(0f)
        val izquierda = zona.left + (zona.width - lado) / 2f
        val arriba = zona.top + (zona.height - reserva - lado) / 2f + 4.dp.toPx()
        val radio = 28.dp.toPx()

        val hueco = Path().apply {
            addRoundRect(androidx.compose.ui.geometry.RoundRect(izquierda, arriba, izquierda + lado, arriba + lado, CornerRadius(radio)))
        }
        clipPath(hueco, clipOp = ClipOp.Difference) {
            drawRect(Color(0x99000000))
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
                quadraticBezierTo(x, yy, x + dx * radio, yy)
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

/** Vista de la cámara trasera con lectura de QR (ML Kit, modelo dentro del APK). */
@Composable
private fun CamaraQr(
    linterna: Boolean,
    onLectura: (String) -> Unit,
    onLinternaDisponible: (Boolean) -> Unit,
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
    val alSaberLinterna by rememberUpdatedState(onLinternaDisponible)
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
                val proveedor = runCatching { futuro.get() }.getOrNull() ?: return@addListener
                val previa = Preview.Builder().build().also { it.surfaceProvider = vista.surfaceProvider }
                val analisis = ImageAnalysis.Builder()
                    .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
                    .build()
                    .also { it.setAnalyzer(ejecutor, AnalizadorQr(lector) { texto -> alLeer(texto) }) }
                runCatching {
                    proveedor.unbindAll()
                    val c = proveedor.bindToLifecycle(dueno, CameraSelector.DEFAULT_BACK_CAMERA, previa, analisis)
                    camara = c
                    alSaberLinterna(c.cameraInfo.hasFlashUnit())
                }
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

    AndroidView(factory = { vista }, modifier = modifier.clipToBounds())
}

/** Cada cuadro de la cámara pasa por ML Kit; la primera lectura con texto se manda a la puerta. */
private class AnalizadorQr(
    private val lector: BarcodeScanner,
    private val alLeer: (String) -> Unit,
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
                lecturas.firstNotNullOfOrNull { it.rawValue?.takeIf { v -> v.isNotBlank() } }?.let(alLeer)
            }
            .addOnCompleteListener { imageProxy.close() }
    }
}
