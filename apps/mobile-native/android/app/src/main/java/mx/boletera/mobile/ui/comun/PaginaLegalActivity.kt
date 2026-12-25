package mx.boletera.mobile.ui.comun

import android.annotation.SuppressLint
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.view.View
import android.view.ViewGroup
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import java.net.URI
import mx.boletera.mobile.BuildConfig
import mx.boletera.mobile.ui.v4.LocalV4
import mx.boletera.mobile.ui.v4.V4BotonIcono
import mx.boletera.mobile.ui.v4.V4Boton
import mx.boletera.mobile.ui.v4.V4Gl
import mx.boletera.mobile.ui.v4.V4Letra
import mx.boletera.mobile.ui.v4.V4Tema

/** Qué se deja abrir en la pantalla de avisos legales: solo términos y privacidad de nuestra tienda. */
internal object PaginaLegal {
    /** El título de la página, o null si esa dirección no es una de las dos (otro sitio, otro puerto u otra ruta). */
    fun titulo(url: String?, base: String): String? {
        val u = leer(url) ?: return null
        val b = leer(base) ?: return null
        if (u.userInfo != null || u.scheme != b.scheme || u.host != b.host || u.port != b.port) return null
        return when (u.path?.trimEnd('/')) {
            Legal.RUTA_TERMINOS -> "Términos de uso"
            Legal.RUTA_PRIVACIDAD -> "Aviso de privacidad"
            else -> null
        }
    }

    private fun leer(url: String?): URI? = try {
        url?.let(::URI)?.takeIf { it.host != null }
    } catch (_: Exception) {
        null
    }

    /** Deja solo el documento: sin el menú ni el pie de la tienda, y los enlaces a otras páginas quedan como texto. */
    const val SOLO_EL_DOCUMENTO =
        "(function(){if(document.getElementById('bt-app'))return;var s=document.createElement('style');s.id='bt-app';" +
            "s.textContent='.app-shell>:not(.app-shell__content),.app-shell__content>:not(main)," +
            "main>nav[aria-label=\"Ruta de navegación\"]{display:none!important}" +
            "main a:not([href^=\"#\"]):not([href^=\"/terminos\"]):not([href^=\"/privacidad\"]):not([href^=\"mailto:\"]):not([href^=\"tel:\"])" +
            "{pointer-events:none;color:inherit;text-decoration:none}';document.head.appendChild(s)})()"
}

/** Abre términos o privacidad en una pantalla de la app; «atrás» regresa a donde estaba la persona. */
fun abrirLegal(contexto: Context, ruta: String) {
    contexto.startActivity(
        Intent(contexto, PaginaLegalActivity::class.java).putExtra(PaginaLegalActivity.RUTA, ruta).apply {
            if (contexto !is android.app.Activity) addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        },
    )
}

/** Términos de uso y aviso de privacidad. El texto vive en la tienda (uno solo para web, Android e iPhone). */
class PaginaLegalActivity : ComponentActivity() {
    private var titulo by mutableStateOf("")
    private var cargando by mutableStateOf(true)
    private var fallo by mutableStateOf(false)
    private var puedeRegresar by mutableStateOf(false)
    private lateinit var vista: WebView

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        Apariencia.iniciar(this)
        val direccion = Legal.url(intent.getStringExtra(RUTA) ?: Legal.RUTA_TERMINOS)
        titulo = PaginaLegal.titulo(direccion, BuildConfig.WEB_BASE_URL) ?: return finish()
        vista = WebView(this).apply {
            layoutParams = ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
            settings.javaScriptEnabled = true
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            visibility = View.INVISIBLE
            webViewClient = Cliente()
            loadUrl(direccion)
        }
        setContent {
            V4Tema(columna = false) {
                BackHandler(enabled = puedeRegresar) { vista.goBack() }
                Column(Modifier.fillMaxSize().safeDrawingPadding()) {
                    Row(Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                        V4BotonIcono(V4Gl.CaretLeft, "Volver", { onBackPressedDispatcher.onBackPressed() }, tam = 48.dp)
                        Text(
                            titulo,
                            color = LocalV4.current.tx,
                            style = V4Letra.Strong,
                            modifier = Modifier.padding(start = 12.dp).semantics { heading() },
                        )
                    }
                    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                        AndroidView(factory = { vista }, modifier = Modifier.fillMaxSize())
                        if (fallo) {
                            Column(Modifier.padding(24.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                                Text("No pudimos abrir el documento. Revisa tu conexión.", color = LocalV4.current.tx, style = V4Letra.Strong)
                                V4Boton("Reintentar", ::reintentar, Modifier.padding(top = 16.dp))
                            }
                        } else if (cargando) {
                            CircularProgressIndicator(color = LocalV4.current.tx)
                        }
                    }
                }
            }
        }
    }

    override fun onDestroy() {
        if (::vista.isInitialized) {
            (vista.parent as? ViewGroup)?.removeView(vista)
            vista.destroy()
        }
        super.onDestroy()
    }

    private fun reintentar() {
        fallo = false
        cargando = true
        vista.reload()
    }

    private fun fallar() {
        fallo = true
        cargando = false
        vista.visibility = View.INVISIBLE
    }

    private inner class Cliente : WebViewClient() {
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            val uri: Uri = request.url
            if (uri.scheme == "mailto" || uri.scheme == "tel") {
                try {
                    startActivity(Intent(if (uri.scheme == "tel") Intent.ACTION_DIAL else Intent.ACTION_SENDTO, uri))
                } catch (_: ActivityNotFoundException) {
                    Toast.makeText(this@PaginaLegalActivity, uri.schemeSpecificPart, Toast.LENGTH_LONG).show()
                }
                return true
            }
            return PaginaLegal.titulo(uri.toString(), BuildConfig.WEB_BASE_URL) == null
        }

        override fun doUpdateVisitedHistory(view: WebView, url: String?, isReload: Boolean) {
            PaginaLegal.titulo(url, BuildConfig.WEB_BASE_URL)?.let { titulo = it }
            puedeRegresar = view.canGoBack()
        }

        override fun onPageFinished(view: WebView, url: String?) {
            if (fallo) return
            view.evaluateJavascript(PaginaLegal.SOLO_EL_DOCUMENTO) {
                if (!fallo) {
                    cargando = false
                    view.visibility = View.VISIBLE
                }
            }
        }

        override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
            if (request.isForMainFrame) fallar()
        }

        override fun onReceivedHttpError(view: WebView, request: WebResourceRequest, errorResponse: WebResourceResponse) {
            if (request.isForMainFrame) fallar()
        }
    }

    companion object {
        internal const val RUTA = "ruta"
    }
}
