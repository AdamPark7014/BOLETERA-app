package mx.boletera.mobile.ui.taquilla

import android.Manifest
import android.content.pm.PackageManager
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.camera.core.CameraSelector
import androidx.camera.core.ExperimentalGetImage
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.ImageProxy
import androidx.camera.core.Preview
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.core.content.ContextCompat
import androidx.lifecycle.compose.LocalLifecycleOwner
import com.google.mlkit.vision.barcode.BarcodeScanner
import com.google.mlkit.vision.barcode.BarcodeScannerOptions
import com.google.mlkit.vision.barcode.BarcodeScanning
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.common.InputImage
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.comun.Ph
import java.util.concurrent.Executors

/**
 * T9: escanear el boleto (o el folio impreso) del cliente en «Entregar» en vez de teclearlo. Lee QR y códigos de barras
 * (Code 128), una sola vez: apenas hay una lectura se cierra y la búsqueda de la orden corre sola. Sin permiso de cámara
 * dice por qué y deja escribir el folio (nada queda bloqueado). No toca el escáner de la puerta: es otra pantalla, más chica.
 */
@Composable
internal fun HojaEscanearOrden(onLectura: (String) -> Unit, onCerrar: () -> Unit) {
    val piel = LocalPiel.current
    val ctx = LocalContext.current
    var permiso by remember { mutableStateOf(ContextCompat.checkSelfPermission(ctx, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) }
    var preguntado by remember { mutableStateOf(false) }
    val pedir = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { ok ->
        permiso = ok
        preguntado = true
    }
    LaunchedEffect(Unit) { if (!permiso) pedir.launch(Manifest.permission.CAMERA) }
    // Una sola lectura por apertura: la cámara sigue mandando cuadros mientras la hoja se cierra.
    var entregada by remember { mutableStateOf(false) }

    Dialog(onDismissRequest = onCerrar, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Box(Modifier.fillMaxSize().background(piel.fondo)) {
            if (permiso) {
                CamaraDeOrden(
                    modifier = Modifier.fillMaxSize(),
                    onLectura = { texto ->
                        if (!entregada) {
                            entregada = true
                            onLectura(texto)
                        }
                    },
                )
                // El marco dice dónde apuntar; no es un recorte: la cámara lee todo el cuadro.
                Box(
                    Modifier
                        .align(Alignment.Center)
                        .size(260.dp)
                        .border(4.dp, piel.acento, RoundedCornerShape(24.dp)),
                )
            } else {
                Column(
                    Modifier.align(Alignment.Center).padding(32.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    Icon(Ph.Camera, contentDescription = null, tint = piel.tintaSuave, modifier = Modifier.size(48.dp))
                    Texto(
                        if (preguntado) "Sin permiso de cámara" else "Pidiendo permiso de cámara…",
                        tamano = 22.sp,
                        peso = FontWeight.Bold,
                        alineacion = TextAlign.Center,
                    )
                    Texto(
                        "Escribe el folio, el correo o el nombre en la búsqueda. Para escanear, da permiso de cámara en Ajustes del teléfono.",
                        color = piel.tintaSuave,
                        alineacion = TextAlign.Center,
                    )
                }
            }
            // Arriba, una franja con la instrucción y una X de 56 dp: se cierra con un toque en cualquier momento.
            Row(
                Modifier
                    .align(Alignment.TopCenter)
                    .fillMaxWidth()
                    .background(piel.fondo.copy(alpha = 0.72f))
                    .statusBarsPadding()
                    .heightIn(min = 56.dp)
                    .padding(start = 20.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Texto("Apunta al código del boleto o al folio", peso = FontWeight.SemiBold, modifier = Modifier.weight(1f), maxLineas = 2)
                Box(
                    Modifier.size(56.dp).clickable(role = Role.Button, onClickLabel = "Cerrar la cámara", onClick = onCerrar),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(Ph.X, contentDescription = "Cerrar la cámara", tint = piel.tinta, modifier = Modifier.size(26.dp))
                }
            }
        }
    }
}

@Composable
private fun CamaraDeOrden(modifier: Modifier, onLectura: (String) -> Unit) {
    val ctx = LocalContext.current
    val dueno = LocalLifecycleOwner.current
    val alLeer by rememberUpdatedState(onLectura)
    val vista = remember {
        PreviewView(ctx).apply {
            clipToOutline = true
            scaleType = PreviewView.ScaleType.FILL_CENTER
            keepScreenOn = true
        }
    }
    val ejecutor = remember { Executors.newSingleThreadExecutor() }
    val lector = remember {
        BarcodeScanning.getClient(
            BarcodeScannerOptions.Builder().setBarcodeFormats(Barcode.FORMAT_QR_CODE, Barcode.FORMAT_CODE_128).build(),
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
                    .also { it.setAnalyzer(ejecutor, AnalizadorDeOrden(lector) { texto -> alLeer(texto) }) }
                runCatching {
                    proveedor.unbindAll()
                    proveedor.bindToLifecycle(dueno, CameraSelector.DEFAULT_BACK_CAMERA, previa, analisis)
                }
            },
            ContextCompat.getMainExecutor(ctx),
        )
        onDispose { runCatching { futuro.get().unbindAll() } }
    }
    DisposableEffect(Unit) {
        onDispose {
            ejecutor.shutdown()
            lector.close()
        }
    }
    AndroidView(factory = { vista }, modifier = modifier.clipToBounds())
}

private class AnalizadorDeOrden(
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
