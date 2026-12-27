package mx.boletera.mobile.ui.promotor

import mx.boletera.mobile.data.Aparato
import android.content.ActivityNotFoundException
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import androidx.core.content.FileProvider
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File

/**
 * Dónde quedó el archivo. `uri` siempre sirve para compartir (FileProvider, vale en Android 7 en adelante);
 * `dondeQuedo` dice si además hay una copia en la carpeta Descargas del teléfono.
 */
internal data class ArchivoGuardado(val uri: Uri, val nombre: String, val dondeQuedo: String)

/** Autoridad del FileProvider del manifiesto. */
internal fun autoridadDeArchivos(contexto: Context): String = "${contexto.packageName}.archivos"

private const val CARPETA_EXPORTES = "exportes"
private const val UN_DIA_MS = 24 * 60 * 60 * 1000L

/**
 * Guarda el CSV en el caché de la app y lo deja listo para compartir con una URI de FileProvider
 * (así también funciona en Android 7 a 9, donde no hay Descargas sin permisos). En Android 10 o más
 * además deja una copia en Descargas con MediaStore. Los exportes del caché de más de un día se borran.
 */
internal suspend fun guardarCsv(
    contexto: Context,
    nombre: String,
    bytes: ByteArray,
): ArchivoGuardado = withContext(Dispatchers.IO) {
    val carpeta = File(contexto.cacheDir, CARPETA_EXPORTES).apply { mkdirs() }
    carpeta.listFiles()?.forEach {
        if (System.currentTimeMillis() - it.lastModified() > UN_DIA_MS) it.delete()
    }
    val archivo = File(carpeta, nombre)
    archivo.writeBytes(bytes)
    val uri = FileProvider.getUriForFile(contexto, autoridadDeArchivos(contexto), archivo)
    val enDescargas = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        runCatching { copiarADescargas(contexto, nombre, bytes) }.isSuccess
    } else {
        false
    }
    ArchivoGuardado(uri, nombre, if (enDescargas) "la carpeta Descargas" else "tu ${Aparato.nombre}")
}

/** Android 10 o más: Descargas con MediaStore, sin permisos. */
private fun copiarADescargas(contexto: Context, nombre: String, bytes: ByteArray) {
    val resolver = contexto.contentResolver
    val valores = ContentValues().apply {
        put(MediaStore.Downloads.DISPLAY_NAME, nombre)
        put(MediaStore.Downloads.MIME_TYPE, "text/csv")
        put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS)
        put(MediaStore.Downloads.IS_PENDING, 1)
    }
    val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, valores)
        ?: error("No se pudo crear el archivo en Descargas")
    try {
        resolver.openOutputStream(uri)?.use { it.write(bytes) }
            ?: error("No se pudo escribir el archivo en Descargas")
        resolver.update(uri, ContentValues().apply { put(MediaStore.Downloads.IS_PENDING, 0) }, null, null)
    } catch (e: Exception) {
        // Que no quede un archivo a medias en Descargas.
        runCatching { resolver.delete(uri, null, null) }
        throw e
    }
}

/** Abre la hoja de compartir con el CSV (WhatsApp, correo, Drive, Hojas de cálculo…). false = no hay a dónde mandarlo. */
internal fun compartirCsv(contexto: Context, archivo: ArchivoGuardado): Boolean = try {
    val enviar = Intent(Intent.ACTION_SEND)
        .setType("text/csv")
        .putExtra(Intent.EXTRA_STREAM, archivo.uri)
        .putExtra(Intent.EXTRA_SUBJECT, archivo.nombre)
        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
    // El ClipData es lo que le da permiso de lectura a la app elegida en la hoja de compartir.
    enviar.clipData = android.content.ClipData.newRawUri(archivo.nombre, archivo.uri)
    contexto.startActivity(Intent.createChooser(enviar, "Compartir ventas").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    true
} catch (_: ActivityNotFoundException) {
    false
}
