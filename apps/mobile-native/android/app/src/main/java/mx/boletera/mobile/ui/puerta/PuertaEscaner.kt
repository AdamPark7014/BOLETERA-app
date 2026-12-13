package mx.boletera.mobile.ui.puerta

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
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
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.FlashOff
import androidx.compose.material.icons.outlined.FlashOn
import androidx.compose.material.icons.outlined.PhotoCamera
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
import mx.boletera.mobile.ui.taquilla.AlturaBoton
import mx.boletera.mobile.ui.taquilla.BotonContorno
import mx.boletera.mobile.ui.taquilla.BotonGrande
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
 * Pestaña Escanear: cámara a pantalla completa con marco de esquinas, linterna y contador.
 * `cabecera` es la franja de arriba (función, aforo, perfil) que se dibuja encima de la cámara.
 */
@Composable
internal fun EscanerScreen(vm: PuertaViewModel, cabecera: @Composable () -> Unit) {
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

    val color = when (val r = vm.veredicto?.resultado) {
        is ResultadoPuerta.Pase -> Color(0xFF4ADE80)
        is ResultadoPuerta.Rechazo -> Color(0xFFFF6B6B)
        is ResultadoPuerta.Aviso -> Color(0xFFFFB347)
        null -> Color.White
    }

    Box(Modifier.fillMaxSize().background(Color.Black)) {
        CamaraQr(
            linterna = linterna,
            onLectura = vm::leido,
            onLinternaDisponible = { tieneLinterna = it },
            modifier = Modifier.fillMaxSize(),
        )
        MarcoDeEsquinas(color = color, modifier = Modifier.fillMaxSize())

        // Franja de arriba sobre la cámara, con degradado para que se lea.
        Box(
            Modifier
                .fillMaxWidth()
                .background(androidx.compose.ui.graphics.Brush.verticalGradient(listOf(Color(0xCC000000), Color.Transparent))),
        ) { cabecera() }

        Column(
            Modifier.align(Alignment.BottomCenter).fillMaxWidth().padding(bottom = 24.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            if (vm.validando) {
                Pastilla("Validando…", Color.White, conPunto = true)
                Spacer(Modifier.height(12.dp))
            } else {
                Texto(
                    if (vm.modo == ModoPuerta.ENTRADA) "Apunta al QR del boleto" else "Apunta al QR para registrar la salida",
                    color = Color.White,
                    tamano = 18.sp,
                    alineacion = TextAlign.Center,
                    modifier = Modifier.padding(horizontal = 24.dp),
                )
                Spacer(Modifier.height(12.dp))
            }
            if (tieneLinterna) {
                Box(
                    Modifier
                        .size(AlturaBoton)
                        .background(if (linterna) Color(0xFFFFD58A) else Color(0x99000000), CircleShape)
                        .border(2.dp, Color.White.copy(alpha = 0.8f), CircleShape)
                        .clickable(role = Role.Switch, onClickLabel = if (linterna) "Apagar linterna" else "Encender linterna") { linterna = !linterna },
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        if (linterna) Icons.Outlined.FlashOn else Icons.Outlined.FlashOff,
                        contentDescription = "Linterna",
                        tint = if (linterna) Color(0xFF1A1205) else Color.White,
                        modifier = Modifier.size(32.dp),
                    )
                }
            }
        }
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

/** Marco con esquinas en un cuadrado centrado y el resto de la cámara oscurecido. */
@Composable
private fun MarcoDeEsquinas(color: Color, modifier: Modifier = Modifier) {
    Canvas(modifier) {
        val lado = minOf(size.width, size.height) * 0.68f
        val izquierda = (size.width - lado) / 2f
        val arriba = (size.height - lado) / 2f - size.height * 0.04f
        val radio = 28.dp.toPx()

        val hueco = Path().apply {
            addRoundRect(androidx.compose.ui.geometry.RoundRect(izquierda, arriba, izquierda + lado, arriba + lado, CornerRadius(radio)))
        }
        clipPath(hueco, clipOp = ClipOp.Difference) {
            drawRect(Color(0x66000000))
        }

        val largo = lado * 0.20f
        val grosor = 7.dp.toPx()
        val trazo = Stroke(width = grosor, cap = StrokeCap.Round)
        fun esquina(x: Float, y: Float, dx: Float, dy: Float) {
            val p = Path().apply {
                moveTo(x, y + dy * largo)
                lineTo(x, y + dy * radio)
                quadraticBezierTo(x, y, x + dx * radio, y)
                lineTo(x + dx * largo, y)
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
) {
    val ctx = LocalContext.current
    val dueno = LocalLifecycleOwner.current
    val alLeer by rememberUpdatedState(onLectura)
    val alSaberLinterna by rememberUpdatedState(onLinternaDisponible)
    val vista = remember {
        PreviewView(ctx).apply {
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

    AndroidView(factory = { vista }, modifier = modifier)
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

// ───────────────────────── Vibración ─────────────────────────

/** Pase = un toque corto; rechazo = tres largos; aviso = dos cortos. Se distinguen sin mirar. */
internal fun vibrarVeredicto(ctx: Context, r: ResultadoPuerta) {
    val vibrador = vibradorDe(ctx) ?: return
    val patron = when (r) {
        is ResultadoPuerta.Pase -> longArrayOf(0, 90)
        is ResultadoPuerta.Rechazo -> longArrayOf(0, 260, 120, 260, 120, 420)
        is ResultadoPuerta.Aviso -> longArrayOf(0, 120, 100, 120)
    }
    runCatching {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            vibrador.vibrate(VibrationEffect.createWaveform(patron, -1))
        } else {
            @Suppress("DEPRECATION")
            vibrador.vibrate(patron, -1)
        }
    }
}

private fun vibradorDe(ctx: Context): Vibrator? =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        (ctx.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? VibratorManager)?.defaultVibrator
    } else {
        @Suppress("DEPRECATION")
        ctx.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
    }
