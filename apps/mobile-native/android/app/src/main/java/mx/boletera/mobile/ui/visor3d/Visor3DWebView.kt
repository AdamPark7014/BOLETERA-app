package mx.boletera.mobile.ui.visor3d

import android.annotation.SuppressLint
import android.content.Context
import android.content.res.AssetManager
import android.graphics.Color
import android.os.Handler
import android.os.Looper
import android.view.MotionEvent
import android.webkit.JavascriptInterface
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import java.io.ByteArrayInputStream
import java.io.IOException

/*
 * El WebView del visor 3D: carga la página empaquetada en `assets/visor3d/` (la generó `pnpm visor3d:movil`) y nada más.
 *
 *  - Sin red: la página vive en un origen propio (`https://appassets.visor3d.local/`) que la app contesta desde sus
 *    assets (lo mismo que hace `WebViewAssetLoader` de androidx.webkit, sin sumar esa dependencia); cualquier otra
 *    dirección, y cualquier archivo fuera de la lista, se responde 403 sin salir a la red.
 *  - Sin archivos del teléfono: `allowFileAccess` y `allowContentAccess` apagados; no hay `file://`.
 *  - Un solo puente, `window.BtNativo`, con dos métodos: `evento(texto)` y `datos()`.
 */
object ServidorAssetsVisor3D {
    const val HOST = "appassets.visor3d.local"
    private const val RAIZ = "https://$HOST/"
    const val URL_INICIAL = "https://$HOST/visor3d/index.html"
    private const val CARPETA = "visor3d/"

    /** Los únicos archivos que la página puede pedir. */
    private val PERMITIDOS = setOf("index.html", "visor3d.js", "visor3d.css")

    /** Ruta del asset para una URL del origen propio, o `null` si no es nuestra o intenta salirse de la carpeta. */
    fun rutaDeAsset(url: String): String? {
        if (!url.startsWith(RAIZ)) return null
        val ruta = url.removePrefix(RAIZ).substringBefore('?').substringBefore('#')
        if (!ruta.startsWith(CARPETA)) return null
        val archivo = ruta.removePrefix(CARPETA)
        return if (archivo in PERMITIDOS) ruta else null
    }

    fun tipoMime(ruta: String): String = when (ruta.substringAfterLast('.', "")) {
        "html" -> "text/html"
        "js" -> "text/javascript"
        "css" -> "text/css"
        else -> "application/octet-stream"
    }
}

/**
 * Lo que la página ve como `window.BtNativo`. Los métodos corren en un hilo del WebView: los eventos se pasan al hilo
 * principal; `datos()` devuelve (una vez por pedido) el JSON que la app dejó listo, porque un recinto grande son varios MB
 * y no cabe cómodo en un script.
 */
class PuenteNativoVisor3D(
    private val alTexto: (String) -> Unit,
    private val origenDatos: () -> String?,
) {
    private val principal = Handler(Looper.getMainLooper())

    @JavascriptInterface
    fun evento(texto: String?) {
        if (texto.isNullOrBlank() || texto.length > 20_000) return
        principal.post { alTexto(texto) }
    }

    @JavascriptInterface
    fun datos(): String = origenDatos() ?: "{}"
}

/** WebView que, mientras `capturarGestos`, no deja que el padre (una lista con scroll) le robe el arrastre. */
class WebViewVisor3D(contexto: Context) : WebView(contexto) {
    var capturarGestos: Boolean = true

    @SuppressLint("ClickableViewAccessibility")
    override fun onTouchEvent(event: MotionEvent): Boolean {
        when (event.actionMasked) {
            MotionEvent.ACTION_DOWN, MotionEvent.ACTION_POINTER_DOWN ->
                if (capturarGestos) parent?.requestDisallowInterceptTouchEvent(true)
            MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> parent?.requestDisallowInterceptTouchEvent(false)
        }
        return super.onTouchEvent(event)
    }
}

internal fun respuestaBloqueada(): WebResourceResponse =
    WebResourceResponse("text/plain", "utf-8", 403, "Bloqueado", emptyMap(), ByteArrayInputStream(ByteArray(0)))

@SuppressLint("SetJavaScriptEnabled")
internal fun crearWebViewVisor3D(
    contexto: Context,
    assets: AssetManager,
    puente: PuenteNativoVisor3D,
    alProcesoPerdido: () -> Unit,
    depurable: Boolean,
): WebViewVisor3D {
    val vista = WebViewVisor3D(contexto)
    vista.setBackgroundColor(Color.TRANSPARENT)
    vista.overScrollMode = WebView.OVER_SCROLL_NEVER
    vista.isVerticalScrollBarEnabled = false
    vista.isHorizontalScrollBarEnabled = false
    vista.isLongClickable = false
    vista.setOnLongClickListener { true }
    vista.isHapticFeedbackEnabled = false
    vista.settings.apply {
        javaScriptEnabled = true // el visor es una página de JavaScript (three.js)
        allowFileAccess = false
        allowContentAccess = false
        domStorageEnabled = false
        setGeolocationEnabled(false)
        mediaPlaybackRequiresUserGesture = true
        cacheMode = WebSettings.LOAD_NO_CACHE
        setSupportZoom(false)
        builtInZoomControls = false
        displayZoomControls = false
        useWideViewPort = true
        loadWithOverviewMode = false
        textZoom = 100 // la letra del sistema no debe agrandar la página: los controles son nativos
        mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
    }
    WebView.setWebContentsDebuggingEnabled(depurable)
    vista.addJavascriptInterface(puente, PuenteVisor3D.NOMBRE_NATIVO)
    vista.webViewClient = object : WebViewClient() {
        override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
            val ruta = ServidorAssetsVisor3D.rutaDeAsset(request.url.toString()) ?: return respuestaBloqueada()
            return try {
                WebResourceResponse(
                    ServidorAssetsVisor3D.tipoMime(ruta),
                    "utf-8",
                    200,
                    "OK",
                    mapOf("Cache-Control" to "no-store"),
                    assets.open(ruta),
                )
            } catch (_: IOException) {
                WebResourceResponse("text/plain", "utf-8", 404, "No encontrado", emptyMap(), ByteArrayInputStream(ByteArray(0)))
            }
        }

        // La página no navega a ningún lado: cualquier salto se descarta.
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean = true

        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
            alProcesoPerdido()
            return true
        }
    }
    return vista
}
