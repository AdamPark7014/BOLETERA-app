package mx.boletera.mobile.ui.comun

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.widget.Toast
import androidx.browser.customtabs.CustomTabsIntent
import mx.boletera.mobile.BuildConfig

/** Páginas legales de la web pública; la app las abre en el navegador, nunca las copia. */
object Legal {
    const val RUTA_TERMINOS = "/terminos"
    const val RUTA_PRIVACIDAD = "/privacidad"

    fun url(ruta: String): String = BuildConfig.WEB_BASE_URL.trimEnd('/') + ruta
}

/** Abre una dirección web en una pestaña del navegador (Custom Tab) o, si no hay, en el navegador. */
fun abrirEnNavegador(contexto: Context, url: String) {
    val uri = Uri.parse(url)
    try {
        CustomTabsIntent.Builder().setShowTitle(true).build().apply {
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }.launchUrl(contexto, uri)
    } catch (_: ActivityNotFoundException) {
        try {
            contexto.startActivity(Intent(Intent.ACTION_VIEW, uri).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        } catch (_: ActivityNotFoundException) {
            Toast.makeText(contexto, "No hay un navegador para abrir esta página.", Toast.LENGTH_LONG).show()
        }
    }
}

/** Abre el correo con destinatario, asunto y texto ya escritos. Sin app de correo, avisa la dirección. */
fun escribirCorreo(contexto: Context, para: String, asunto: String, cuerpo: String) {
    val intent = Intent(Intent.ACTION_SENDTO).apply {
        data = Uri.parse("mailto:")
        putExtra(Intent.EXTRA_EMAIL, arrayOf(para))
        putExtra(Intent.EXTRA_SUBJECT, asunto)
        putExtra(Intent.EXTRA_TEXT, cuerpo)
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    }
    try {
        contexto.startActivity(intent)
    } catch (_: ActivityNotFoundException) {
        Toast.makeText(contexto, "No hay app de correo. Escríbenos a $para", Toast.LENGTH_LONG).show()
    }
}

/** WhatsApp con el mensaje ya escrito. `digitos` va con lada de país, sin + ni espacios. */
fun abrirWhatsApp(contexto: Context, digitos: String, mensaje: String) {
    val url = "https://wa.me/${digitos.filter { it.isDigit() }}?text=${Uri.encode(mensaje)}"
    try {
        contexto.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    } catch (_: ActivityNotFoundException) {
        abrirEnNavegador(contexto, url)
    }
}
