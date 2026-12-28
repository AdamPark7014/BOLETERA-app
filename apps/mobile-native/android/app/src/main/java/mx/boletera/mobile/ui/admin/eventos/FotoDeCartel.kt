package mx.boletera.mobile.ui.admin.eventos

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color as ColorDeAndroid
import android.net.Uri
import android.util.Base64
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.LocalContext
import java.io.ByteArrayOutputStream
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import mx.boletera.mobile.data.ImagenEnBase64
import mx.boletera.mobile.data.LADO_MAXIMO_DEL_CARTEL
import mx.boletera.mobile.data.PESO_MAXIMO_DEL_CARTEL
import mx.boletera.mobile.data.calidadSiguiente
import mx.boletera.mobile.data.tamanoReducido

private const val LADO_MAXIMO_DEL_LOGO = 1024

/** Un cartel o una foto ya reducidos para mandarlos al servidor, con una miniatura para enseñarlos. */
internal class FotoElegida(val imagen: ImagenEnBase64, val miniatura: ImageBitmap?)

/**
 * Lee la imagen que eligió la persona y la deja lista: lado mayor de 1,600 px como máximo y JPEG de menos de 600 KB
 * (el servidor rechaza cuerpos de más de 1 MB). Un PNG con transparencia se pinta sobre blanco para que no salga negro.
 * Con `conTransparencia` (un logo) se queda en PNG de hasta 1,024 px si cabe.
 * Devuelve `null` si no se pudo leer o ni bajando la calidad cabe.
 */
internal suspend fun prepararFoto(contexto: Context, uri: Uri, conTransparencia: Boolean = false): FotoElegida? = withContext(Dispatchers.IO) {
    try {
        val resolver = contexto.contentResolver
        val medidas = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        resolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, medidas) }
        if (medidas.outWidth <= 0 || medidas.outHeight <= 0) return@withContext null

        // Se prueba con 1,600, 1,200 y 900 px de lado: casi siempre cabe a la primera.
        for (lado in listOf(LADO_MAXIMO_DEL_CARTEL, 1200, 900)) {
            val (ancho, alto) = tamanoReducido(medidas.outWidth, medidas.outHeight, lado)
            var muestra = 1
            while (medidas.outWidth / (muestra * 2) >= ancho && medidas.outHeight / (muestra * 2) >= alto) muestra *= 2
            val leida = resolver.openInputStream(uri)?.use {
                BitmapFactory.decodeStream(it, null, BitmapFactory.Options().apply { inSampleSize = muestra })
            } ?: return@withContext null
            if (conTransparencia && leida.hasAlpha()) {
                val (w, h) = tamanoReducido(leida.width, leida.height, LADO_MAXIMO_DEL_LOGO)
                val png = ByteArrayOutputStream().also { Bitmap.createScaledBitmap(leida, w, h, true).compress(Bitmap.CompressFormat.PNG, 100, it) }.toByteArray()
                if (png.size <= PESO_MAXIMO_DEL_CARTEL) {
                    return@withContext FotoElegida(ImagenEnBase64(Base64.encodeToString(png, Base64.NO_WRAP), "image/png"), null)
                }
            }
            val sobreBlanco = Bitmap.createBitmap(ancho, alto, Bitmap.Config.ARGB_8888)
            Canvas(sobreBlanco).apply {
                drawColor(ColorDeAndroid.WHITE)
                drawBitmap(Bitmap.createScaledBitmap(leida, ancho, alto, true), 0f, 0f, null)
            }
            if (!leida.isRecycled) leida.recycle()

            var calidad: Int? = calidadSiguiente(null)
            var bytes = ByteArray(0)
            while (calidad != null) {
                val salida = ByteArrayOutputStream()
                sobreBlanco.compress(Bitmap.CompressFormat.JPEG, calidad, salida)
                bytes = salida.toByteArray()
                if (bytes.size <= PESO_MAXIMO_DEL_CARTEL) break
                calidad = calidadSiguiente(calidad)
            }
            sobreBlanco.recycle()
            if (bytes.isNotEmpty() && bytes.size <= PESO_MAXIMO_DEL_CARTEL) {
                val chica = BitmapFactory.decodeByteArray(bytes, 0, bytes.size, BitmapFactory.Options().apply { inSampleSize = 8 })
                return@withContext FotoElegida(
                    ImagenEnBase64(Base64.encodeToString(bytes, Base64.NO_WRAP), "image/jpeg"),
                    chica?.asImageBitmap(),
                )
            }
        }
        null
    } catch (e: kotlinx.coroutines.CancellationException) {
        throw e
    } catch (e: Exception) {
        null
    }
}

/**
 * El selector de fotos del teléfono (sin pedir permisos). Devuelve la función que se llama al tocar el botón.
 * `alElegir` recibe la foto lista o `null` si no se pudo leer; `alEmpezar` avisa que se está reduciendo.
 */
@Composable
internal fun rememberSelectorDeFoto(
    alEmpezar: () -> Unit,
    conTransparencia: Boolean = false,
    alElegir: (FotoElegida?) -> Unit,
): () -> Unit {
    val contexto = LocalContext.current
    val alcance = rememberCoroutineScope()
    val empezar by rememberUpdatedState(alEmpezar)
    val elegir by rememberUpdatedState(alElegir)
    val lanzador = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        if (uri != null) {
            empezar()
            alcance.launch { elegir(prepararFoto(contexto, uri, conTransparencia)) }
        }
    }
    return { lanzador.launch("image/*") }
}
