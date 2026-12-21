package mx.boletera.mobile.data

import org.json.JSONArray
import org.json.JSONObject

/*
 * Arte del evento: contrato `artwork` v1 del API (apps-2026-12-20/CONTRATO-ARTWORK.md, docs/ARTE-DEL-EVENTO.md del repo).
 *
 * El API entrega siete recortes ya hechos (uno por tipo de pantalla), con el punto focal de CADA imagen, el matiz del tema
 * (`eventHue`) y el crédito que exige la licencia. La app no recorta ni recalcula: pide la variante correcta. Con `artwork`
 * ausente o `null` (eventos viejos o todavía generándose), cada pantalla usa su respaldo con la imagen de siempre.
 *
 * Vive en `data` y sin Compose para poder probarlo en la JVM.
 */

/** Los siete tamaños y qué pantalla usa cuál (sección 4 del contrato). */
enum class UsoArte(val clave: String) {
    /** 1:1 · avatares, listas, órdenes, miniaturas. */
    ICONO("icon"),

    /** 4:5 · tarjetas de Inicio, Buscar, favoritos y «Esta semana». */
    TARJETA("card"),

    /** 3:4 · cartel de la ficha, boleto, cartera. */
    CARTEL("poster"),

    /** 9:19.5 · héroe a pantalla completa de la ficha en la app. */
    TELEFONO("phone"),

    /** 4:3 · ficha en tableta. */
    TABLETA("tablet"),

    /** 16:9 · escritorio y vista previa al compartir. */
    WEB("web"),

    /** 12:5 · franjas. */
    BANNER("banner"),
}

/** Un archivo de un recorte: tamaño grande, dónde cayó el punto focal dentro de él (0 a 1) y los anchos menores que se pueden pedir. */
data class ArteArchivo(
    val nombre: String,
    val ancho: Int,
    val alto: Int,
    val focalX: Float,
    val focalY: Float,
    val webp: String?,
    val jpg: String?,
    val anchos: List<Int>,
)

/** `clean` = solo la imagen; `titled` = con título, fecha y recinto ya compuestos (si la pantalla no los escribe sola). */
data class ArteVariante(val limpia: ArteArchivo?, val titulada: ArteArchivo?)

data class ArteEvento(
    /** Cambia en cada regeneración: la URL nunca sirve una imagen vieja. */
    val id: String,
    /** Matiz del tema del evento, 0 a 359; 38 = dorado de la marca. */
    val matiz: Int,
    /** `promotor`, `commons`, `deezer`, `itunes`, `recinto` o `tipografia`. */
    val tipo: String,
    /** Texto listo para mostrar en la ficha; vacío si la licencia no lo exige. */
    val credito: String,
    /** A dónde lleva el crédito (página de la foto), si existe. */
    val creditoUrl: String?,
    val focalX: Float,
    val focalY: Float,
    val variantes: Map<String, ArteVariante>,
    /** La imagen trae texto horneado (un cartel): no se desvanece ni se le pone texto encima. */
    val conTexto: Boolean = false,
) {
    /** El archivo de ese uso: el titulado si se pidió y existe; si no, el limpio. */
    fun archivo(uso: UsoArte, titulado: Boolean = false): ArteArchivo? {
        val v = variantes[uso.clave] ?: return null
        return (if (titulado) v.titulada ?: v.limpia else v.limpia ?: v.titulada)
    }

    /**
     * Ruta lista para pedir (WebP, que Android decodifica siempre) con el menor ancho que cubra `anchoPx`; si ninguno lo cubre,
     * el grande sin `?w=`. `apiBase` ya incluye `/api/v1`. Null si el evento no trae ese recorte.
     */
    fun url(uso: UsoArte, anchoPx: Int, apiBase: String, titulado: Boolean = false): String? {
        val a = archivo(uso, titulado) ?: return null
        val ruta = a.webp ?: a.jpg ?: return null
        val ancho = (a.anchos + a.ancho).filter { it > 0 }.distinct().sorted().firstOrNull { it >= anchoPx } ?: a.ancho
        val base = if (ruta.startsWith("http://") || ruta.startsWith("https://")) ruta else apiBase.trimEnd('/') + "/" + ruta.trimStart('/')
        return if (ancho == a.ancho || a.anchos.isEmpty()) base else "$base?w=$ancho"
    }

    /** Hay crédito que mostrar (licencias CC BY y CC BY-SA lo exigen). */
    val tieneCredito: Boolean get() = credito.isNotBlank()
}

/**
 * Lee `artwork` (forma corta o completa). Devuelve null si falta, es `null` o no trae ningún recorte: la pantalla usa entonces su
 * respaldo. Nunca lanza por un campo ausente.
 */
fun parseArteEvento(o: JSONObject?): ArteEvento? {
    if (o == null) return null
    val variantes = o.optJSONObject("variants") ?: return null
    val mapa = LinkedHashMap<String, ArteVariante>()
    for (uso in UsoArte.entries) {
        val v = variantes.optJSONObject(uso.clave) ?: continue
        val limpia = parseArteArchivo(v.optJSONObject("clean"))
        val titulada = parseArteArchivo(v.optJSONObject("titled"))
        if (limpia != null || titulada != null) mapa[uso.clave] = ArteVariante(limpia, titulada)
    }
    if (mapa.isEmpty()) return null
    val fuente = o.optJSONObject("source")
    val credito = (fuente?.optString("credit") ?: o.optString("credit", "")).trim()
    val focal = o.optJSONObject("focal")
    return ArteEvento(
        id = o.optString("id", ""),
        matiz = o.optInt("eventHue", 38).coerceIn(0, 359),
        tipo = fuente?.optString("kind")?.takeIf { it.isNotBlank() } ?: o.optString("kind", ""),
        credito = if (credito == "null") "" else credito,
        creditoUrl = fuente?.optString("pageUrl")?.takeIf { it.isNotBlank() && it != "null" },
        focalX = (focal?.optDouble("x", 0.5) ?: 0.5).toFloat().coerceIn(0f, 1f),
        focalY = (focal?.optDouble("y", 0.5) ?: 0.5).toFloat().coerceIn(0f, 1f),
        variantes = mapa,
        conTexto = o.optBoolean("hasText", o.optJSONObject("analysis")?.optBoolean("hasText", false) ?: false),
    )
}

private fun parseArteArchivo(o: JSONObject?): ArteArchivo? {
    if (o == null) return null
    val webp = o.optString("webp", "").takeIf { it.isNotBlank() && it != "null" }
    val jpg = o.optString("jpg", "").takeIf { it.isNotBlank() && it != "null" }
    if (webp == null && jpg == null) return null
    val focal = o.optJSONObject("focal")
    val anchos: JSONArray? = o.optJSONArray("widths")
    return ArteArchivo(
        nombre = o.optString("name", ""),
        ancho = o.optInt("width", 0),
        alto = o.optInt("height", 0),
        focalX = (focal?.optDouble("x", 0.5) ?: 0.5).toFloat().coerceIn(0f, 1f),
        focalY = (focal?.optDouble("y", 0.5) ?: 0.5).toFloat().coerceIn(0f, 1f),
        webp = webp,
        jpg = jpg,
        anchos = if (anchos == null) emptyList() else (0 until anchos.length()).map { anchos.optInt(it, 0) }.filter { it > 0 },
    )
}
