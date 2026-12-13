package mx.boletera.mobile.ui.promotor

import android.content.ActivityNotFoundException
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File

/** Dónde quedó el archivo: `uri` solo existe cuando quedó en la carpeta Descargas del teléfono. */
internal data class ArchivoGuardado(val uri: Uri?, val nombre: String, val dondeQuedo: String)

/**
 * Guarda el CSV en Descargas con MediaStore (sin permisos, Android 10 o más). En Android 7 a 9
 * lo deja en la carpeta de descargas de la propia app, que tampoco pide permisos.
 * No se comparte con FileProvider porque la app todavía no tiene uno en el manifiesto.
 */
internal suspend fun guardarCsvEnDescargas(
    contexto: Context,
    nombre: String,
    bytes: ByteArray,
): ArchivoGuardado = withContext(Dispatchers.IO) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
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
            val listo = ContentValues().apply { put(MediaStore.Downloads.IS_PENDING, 0) }
            resolver.update(uri, listo, null, null)
        } catch (e: Exception) {
            // Que no quede un archivo a medias en Descargas.
            runCatching { resolver.delete(uri, null, null) }
            throw e
        }
        ArchivoGuardado(uri, nombre, "la carpeta Descargas")
    } else {
        val carpeta = contexto.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS) ?: contexto.filesDir
        val archivo = File(carpeta, nombre)
        archivo.writeBytes(bytes)
        ArchivoGuardado(null, nombre, "Descargas de la app")
    }
}

/** Abre el CSV con la app de hojas de cálculo que haya. false = no hay ninguna. */
internal fun abrirCsv(contexto: Context, uri: Uri): Boolean = try {
    val ver = Intent(Intent.ACTION_VIEW)
        .setDataAndType(uri, "text/csv")
        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
    contexto.startActivity(ver)
    true
} catch (_: ActivityNotFoundException) {
    false
}
