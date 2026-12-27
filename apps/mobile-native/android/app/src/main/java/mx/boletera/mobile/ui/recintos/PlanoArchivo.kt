package mx.boletera.mobile.ui.recintos

import mx.boletera.mobile.data.Aparato
import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.graphics.pdf.PdfRenderer
import android.media.ExifInterface
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.provider.OpenableColumns
import android.util.Base64
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.Composable
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.platform.LocalContext
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import mx.boletera.mobile.data.ReglasPlano
import mx.boletera.mobile.data.TipoPlano
import java.io.ByteArrayOutputStream
import java.io.File
import kotlin.math.max

/*
 * El plano que se manda a leer: una foto de la cámara, una de la galería o un PDF. Sin permisos de más:
 *  - galería = Photo Picker del sistema (la app nunca ve el resto de las fotos);
 *  - PDF o imagen suelta = selector de documentos del sistema;
 *  - cámara = la app de cámara del teléfono, que escribe en `cache/exportes/` (FileProvider `.archivos`). El Manifest ya declara
 *    CAMERA (la usa el escáner de la puerta), y con CAMERA declarada Android exige pedirla antes de abrir la cámara del sistema:
 *    se pide con su porqué y, si se niega, la galería y el PDF siguen funcionando.
 */

class PlanoElegido(
    val tipo: TipoPlano,
    val bytes: ByteArray,
    val nombre: String,
    /** Vista previa chica (para mostrar al elegir); null si no se pudo hacer. */
    val vistaPrevia: Bitmap?,
) {
    val peso: Long get() = bytes.size.toLong()

    /** `data:…;base64,…` listo para `from-plan`. */
    fun urlDeDatos(): String = ReglasPlano.urlDeDatos(tipo, Base64.encodeToString(bytes, Base64.NO_WRAP))
}

class PlanoInvalido(mensaje: String) : Exception(mensaje)

object PlanoArchivo {

    /** Lee y prepara lo que eligió la persona. Lanza [PlanoInvalido] con una frase lista para mostrar. */
    suspend fun desdeUri(ctx: Context, uri: Uri): PlanoElegido = withContext(Dispatchers.IO) {
        val cr = ctx.contentResolver
        val mime = cr.getType(uri)
        val nombre = nombreDe(ctx, uri)
        val cabecera = ByteArray(16)
        val leidos = cr.openInputStream(uri)?.use { it.read(cabecera) } ?: throw PlanoInvalido(ReglasPlano.MENSAJE_ILEGIBLE)
        val porCabecera = ReglasPlano.tipoPorCabecera(cabecera.copyOf(max(leidos, 0)))
        if (porCabecera == TipoPlano.PDF || (porCabecera == null && ReglasPlano.esPdf(mime))) {
            val bytes = leerHasta(ctx, uri, ReglasPlano.MAX_BYTES)
            PlanoElegido(TipoPlano.PDF, bytes, nombre, vistaPreviaDePdf(ctx, uri))
        } else {
            imagen(ctx, uri, nombre)
        }
    }

    private fun leerHasta(ctx: Context, uri: Uri, tope: Int): ByteArray {
        ctx.contentResolver.openInputStream(uri)?.use { entrada ->
            val salida = ByteArrayOutputStream()
            val buf = ByteArray(32 * 1024)
            while (true) {
                val n = entrada.read(buf)
                if (n < 0) break
                salida.write(buf, 0, n)
                if (salida.size() > tope) throw PlanoInvalido(ReglasPlano.MENSAJE_PESADO)
            }
            return salida.toByteArray()
        }
        throw PlanoInvalido(ReglasPlano.MENSAJE_ILEGIBLE)
    }

    private fun imagen(ctx: Context, uri: Uri, nombre: String): PlanoElegido {
        val cr = ctx.contentResolver
        val medidas = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        cr.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, medidas) }
        if (medidas.outWidth <= 0 || medidas.outHeight <= 0) throw PlanoInvalido(ReglasPlano.MENSAJE_TIPO)
        val opciones = BitmapFactory.Options().apply { inSampleSize = ReglasPlano.muestreo(medidas.outWidth, medidas.outHeight) }
        var bmp = cr.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, opciones) } ?: throw PlanoInvalido(ReglasPlano.MENSAJE_ILEGIBLE)
        bmp = giradaSegunExif(ctx, uri, bmp)
        val escala = ReglasPlano.escalaParaReducir(bmp.width, bmp.height)
        if (escala < 1f) {
            val reducida = Bitmap.createScaledBitmap(bmp, (bmp.width * escala).toInt().coerceAtLeast(1), (bmp.height * escala).toInt().coerceAtLeast(1), true)
            if (reducida !== bmp) bmp.recycle()
            bmp = reducida
        }
        // Un plano lleva líneas finas y texto: JPEG alto y, si aun así pesa de más, se baja la calidad y luego el tamaño.
        var actual = bmp
        var calidad = ReglasPlano.CALIDAD_JPEG
        var bytes = comprimir(actual, calidad)
        while (!ReglasPlano.cabeEnElApi(bytes.size) && calidad > 50) { calidad -= 10; bytes = comprimir(actual, calidad) }
        while (!ReglasPlano.cabeEnElApi(bytes.size) && actual.width > 800) {
            val menor = Bitmap.createScaledBitmap(actual, (actual.width * 0.8f).toInt(), (actual.height * 0.8f).toInt(), true)
            if (menor !== actual) actual.recycle()
            actual = menor
            bytes = comprimir(actual, calidad)
        }
        if (!ReglasPlano.cabeEnElApi(bytes.size)) throw PlanoInvalido(ReglasPlano.MENSAJE_PESADO)
        val previa = Bitmap.createScaledBitmap(actual, 480, (actual.height * 480f / actual.width).toInt().coerceAtLeast(1), true)
        return PlanoElegido(TipoPlano.JPEG, bytes, nombre, previa)
    }

    private fun comprimir(b: Bitmap, calidad: Int): ByteArray {
        val s = ByteArrayOutputStream()
        b.compress(Bitmap.CompressFormat.JPEG, calidad, s)
        return s.toByteArray()
    }

    /** Las fotos de la cámara traen la orientación en EXIF: sin esto un plano en vertical llega acostado. */
    private fun giradaSegunExif(ctx: Context, uri: Uri, b: Bitmap): Bitmap {
        val grados = runCatching {
            ctx.contentResolver.openInputStream(uri)?.use { s ->
                when (ExifInterface(s).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)) {
                    ExifInterface.ORIENTATION_ROTATE_90 -> 90f
                    ExifInterface.ORIENTATION_ROTATE_180 -> 180f
                    ExifInterface.ORIENTATION_ROTATE_270 -> 270f
                    else -> 0f
                }
            } ?: 0f
        }.getOrDefault(0f)
        if (grados == 0f) return b
        val m = Matrix().apply { postRotate(grados) }
        val girada = Bitmap.createBitmap(b, 0, 0, b.width, b.height, m, true)
        if (girada !== b) b.recycle()
        return girada
    }

    private fun vistaPreviaDePdf(ctx: Context, uri: Uri): Bitmap? = runCatching {
        var fd: ParcelFileDescriptor? = null
        try {
            fd = ctx.contentResolver.openFileDescriptor(uri, "r") ?: return@runCatching null
            PdfRenderer(fd).use { r ->
                if (r.pageCount == 0) return@runCatching null
                r.openPage(0).use { p ->
                    val ancho = 480
                    val alto = (p.height * ancho.toFloat() / p.width).toInt().coerceAtLeast(1)
                    val bmp = Bitmap.createBitmap(ancho, alto, Bitmap.Config.ARGB_8888)
                    bmp.eraseColor(android.graphics.Color.WHITE)
                    p.render(bmp, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
                    bmp
                }
            }
        } finally {
            runCatching { fd?.close() }
        }
    }.getOrNull()

    private fun nombreDe(ctx: Context, uri: Uri): String = runCatching {
        ctx.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
            if (c.moveToFirst()) c.getString(0) else null
        }
    }.getOrNull()?.takeIf { it.isNotBlank() } ?: "plano"

    /** Dónde escribe la cámara; `exportes/` ya está en `file_paths.xml` (nada nuevo en el Manifest). */
    fun archivoDeCamara(ctx: Context): File = File(File(ctx.cacheDir, "exportes").also { it.mkdirs() }, "plano-camara.jpg")
}

/** Las tres maneras de elegir un plano. Cada una avisa por `alElegir` (ya preparado) o `alFallar` (una frase). */
class SelectoresDePlano(val tomarFoto: () -> Unit, val galeria: () -> Unit, val archivo: () -> Unit)

@Composable
fun rememberSelectoresDePlano(
    alElegir: (PlanoElegido) -> Unit,
    alFallar: (String) -> Unit,
    alPreparar: (Boolean) -> Unit = {},
): SelectoresDePlano {
    val ctx = LocalContext.current
    val alcance = rememberCoroutineScope()
    val elegir = rememberUpdatedState(alElegir)
    val fallar = rememberUpdatedState(alFallar)
    val preparar = rememberUpdatedState(alPreparar)

    fun procesar(uri: Uri?) {
        if (uri == null) return
        alcance.launch {
            preparar.value(true)
            try {
                elegir.value(PlanoArchivo.desdeUri(ctx, uri))
            } catch (e: PlanoInvalido) {
                fallar.value(e.message ?: ReglasPlano.MENSAJE_ILEGIBLE)
            } catch (e: OutOfMemoryError) {
                fallar.value("La foto es demasiado grande para este ${Aparato.nombre}. Prueba con una más chica o un PDF.")
            } catch (e: Exception) {
                fallar.value(ReglasPlano.MENSAJE_ILEGIBLE)
            } finally {
                preparar.value(false)
            }
        }
    }

    val galeria = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { procesar(it) }
    val documento = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { procesar(it) }
    val foto = rememberLauncherForActivityResult(ActivityResultContracts.TakePicture()) { ok ->
        if (ok) procesar(FileProvider.getUriForFile(ctx, "${ctx.packageName}.archivos", PlanoArchivo.archivoDeCamara(ctx)))
    }
    fun abrirCamara() {
        runCatching {
            val archivo = PlanoArchivo.archivoDeCamara(ctx)
            archivo.delete()
            foto.launch(FileProvider.getUriForFile(ctx, "${ctx.packageName}.archivos", archivo))
        }.onFailure { fallar.value("No se pudo abrir la cámara. Elige una foto de tu galería o un PDF.") }
    }
    val permiso = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { concedido ->
        if (concedido) abrirCamara() else fallar.value("Sin permiso para la cámara. Puedes elegir una foto de tu galería o un PDF.")
    }
    return SelectoresDePlano(
        tomarFoto = {
            if (ContextCompat.checkSelfPermission(ctx, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) abrirCamara()
            else permiso.launch(Manifest.permission.CAMERA)
        },
        galeria = { galeria.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)) },
        archivo = { documento.launch(arrayOf("application/pdf", "image/*")) },
    )
}
