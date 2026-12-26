package mx.boletera.mobile.ui

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.browser.customtabs.CustomTabsIntent
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue

/**
 * Nombre, correo y teléfono que la persona escribe en el Pago (`V4PagoScreen`). Vive solo en memoria mientras el Pago está abierto, para
 * que girar el teléfono no borre lo escrito; no lleva datos de tarjeta.
 */
@Stable
class ContactoDelPago(nombre: String, correo: String, celular: String) {
    var nombre by mutableStateOf(nombre)
    var correo by mutableStateOf(correo)
    var celular by mutableStateOf(celular)

    /** Tocó «Cambiar»: los campos están abiertos. */
    var editando by mutableStateOf(false)
}

fun openCustomTab(context: Context, url: String) {
    runCatching {
        CustomTabsIntent.Builder().build().launchUrl(context, Uri.parse(url))
    }.onFailure {
        context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
    }
}

fun copiar(context: Context, text: String) {
    val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
    cm.setPrimaryClip(ClipData.newPlainText("boletera", text))
}
