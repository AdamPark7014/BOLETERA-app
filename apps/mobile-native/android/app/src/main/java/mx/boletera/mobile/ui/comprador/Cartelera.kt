package mx.boletera.mobile.ui.comprador

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import mx.boletera.mobile.BuildConfig
import mx.boletera.mobile.data.ApiClient
import mx.boletera.mobile.data.ArteEvento
import mx.boletera.mobile.data.CatalogEvent
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.Hora12
import mx.boletera.mobile.data.Wallet
import mx.boletera.mobile.data.ZonaDelEvento
import mx.boletera.mobile.data.parseArteEvento
import mx.boletera.mobile.ui.Fuentes
import mx.boletera.mobile.ui.comun.sinConectores
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone

/**
 * Lógica de la interfaz del comprador que no depende de la pantalla: filtros de Inicio,
 * respuesta del buscador inteligente, fechas en hora de México, insignia de la barra.
 * Vive aparte para poder probarla en la JVM, sin emulador.
 */

/**
 * Cifras con el mismo ancho (precios, cuentas atrás, fechas): no bailan al cambiar.
 * Lleva la familia Archivo: un `TextStyle` suelto pasado como `style =` reemplaza al heredado, y sin
 * `fontFamily` las cifras salían en Roboto con la línea base distinta a la de su etiqueta (capataz r2, G-03).
 */
val Tnum = TextStyle(fontFamily = Fuentes.Texto, fontFeatureSettings = "tnum")

/** Lo mínimo de un evento para pintar una tarjeta (de la cartelera o del buscador). */
data class EventoCard(
    val id: String,
    val slug: String,
    val titulo: String,
    val inicio: String?,
    val recinto: String?,
    val ciudad: String?,
    val imagen: String?,
    val categoria: String?,
    /** Precio final «desde»; null cuando el API no lo manda (el buscador manda solo el base). */
    val precioDesde: Double?,
    val agotado: Boolean = false,
    /** Cuándo abre la venta, si el API lo manda: con eso se pone la etiqueta del cartel. */
    val ventaAbre: String? = null,
    /** Evento con varias fechas: la tarjeta dice «4 fechas» en vez de un solo recinto. */
    val fechas: Int = 1,
    /** Arte del API (`artwork`): recortes por uso con punto focal y matiz; null = se pinta `imagen` como siempre. */
    val arte: ArteEvento? = null,
    /** Zona horaria del recinto, si el API la manda; null = Ciudad de México. */
    val zonaHoraria: String? = null,
    /** Género que puso el organizador («Rock», «Ballet»); null si no lo puso. Con él se arman «Mis gustos» y «Para ti». */
    val genero: String? = null,
)

fun CatalogEvent.aCard(): EventoCard = EventoCard(
    id = id,
    slug = slug,
    titulo = title,
    inicio = startsAt,
    recinto = venueName,
    ciudad = city,
    imagen = image,
    categoria = category,
    precioDesde = minPriceAllIn.takeIf { it > 0 },
    agotado = offers.isNotEmpty() && offers.all { it.agotada },
    ventaAbre = salesStartAt,
    fechas = fechasTotal,
    arte = arte,
    zonaHoraria = timezone,
    genero = genre,
)

/* ── Categorías ── */

object Categorias {
    /** Nombre en español de las categorías del API, como las dice la gente. */
    fun etiqueta(clave: String?): String = when (clave?.uppercase()) {
        "MUSIC" -> "Música"
        "SPORTS" -> "Deportes"
        "THEATER" -> "Teatro"
        "COMEDY" -> "Comedia"
        "STANDUP" -> "Stand-up"
        "CONFERENCE" -> "Conferencias"
        "WORKSHOP" -> "Talleres"
        "FESTIVAL" -> "Festivales"
        "FAMILY" -> "Familiar"
        "CINEMA" -> "Cine"
        "OTHER", null, "" -> "Otros"
        else -> clave.orEmpty().lowercase().replaceFirstChar { it.uppercase() }
    }

    /** Claves que de verdad hay en la cartelera, de la que más eventos tiene a la que menos. */
    fun presentes(eventos: List<EventoCard>): List<String> =
        eventos.mapNotNull { it.categoria?.uppercase()?.takeIf { c -> c.isNotBlank() } }
            .groupingBy { it }.eachCount()
            .entries.sortedWith(compareByDescending<Map.Entry<String, Int>> { it.value }.thenBy { it.key })
            .map { it.key }
}

/* ── Filtros de Inicio ── */

data class FiltroInicio(
    val ciudad: String? = null,
    val estaSemana: Boolean = false,
    val categoria: String? = null,
)

private const val SIETE_DIAS_MS = 7L * 24 * 60 * 60 * 1000

fun esDeEstaSemana(inicio: String?, ahora: Long): Boolean {
    val ms = FormatoEquipo.parseInstante(inicio) ?: return false
    return ms in ahora..(ahora + SIETE_DIAS_MS)
}

fun mismaCiudad(a: String?, b: String?): Boolean =
    a != null && b != null && a.trim().equals(b.trim(), ignoreCase = true)

/** Eventos que pasan los filtros, en el orden en que vienen (el API ya los ordena por fecha). */
fun filtrar(eventos: List<EventoCard>, f: FiltroInicio, ahora: Long): List<EventoCard> =
    eventos.filter { e ->
        (f.ciudad == null || mismaCiudad(e.ciudad, f.ciudad)) &&
            (!f.estaSemana || esDeEstaSemana(e.inicio, ahora)) &&
            (f.categoria == null || e.categoria.equals(f.categoria, ignoreCase = true))
    }

/** Ciudades que hay en la cartelera, de la que más eventos tiene a la que menos. */
fun ciudadesPresentes(eventos: List<EventoCard>): List<String> =
    eventos.mapNotNull { it.ciudad?.trim()?.takeIf { c -> c.isNotBlank() } }
        .groupingBy { it }.eachCount()
        .entries.sortedWith(compareByDescending<Map.Entry<String, Int>> { it.value }.thenBy { it.key })
        .map { it.key }

/** El que va grande arriba: el próximo con cartel y boletos; si no hay con cartel, el próximo. */
fun elegirDestacado(eventos: List<EventoCard>): EventoCard? =
    eventos.firstOrNull { !it.agotado && !it.imagen.isNullOrBlank() }
        ?: eventos.firstOrNull { !it.agotado }
        ?: eventos.firstOrNull()

/** Título del carrusel según lo que filtró la persona. */
fun tituloCarrusel(f: FiltroInicio): String = when {
    f.categoria != null -> Categorias.etiqueta(f.categoria)
    f.estaSemana -> "Esta semana"
    f.ciudad != null -> "Cerca de ti"
    else -> "Próximos eventos"
}

/* ── Fechas (hora de México, igual que el resto de la app) ── */

private val LOCALE_MX: Locale = Locale.forLanguageTag("es-MX")
private val ZONA_MX: TimeZone = TimeZone.getTimeZone("America/Mexico_City")

private fun fmt(patron: String, ms: Long, zona: TimeZone = ZONA_MX): String =
    SimpleDateFormat(patron, LOCALE_MX).also { it.timeZone = zona }.format(ms).replace(".", "")

private fun mayuscula(s: String) = s.replaceFirstChar { it.uppercase(LOCALE_MX) }

/*
 * Todas llevan `zona` (la `timezone` del recinto; null = Ciudad de México): el día y la hora de un evento son los de SU recinto,
 * no los del teléfono. «hora de Cancún» solo se escribe cuando esa hora no es la de Ciudad de México ([ZonaDelEvento]).
 */

/** «Vie 19». */
fun diaCorto(iso: String?, zona: String? = null): String =
    FormatoEquipo.parseInstante(iso)?.let { mayuscula(fmt("EEE d", it, ZonaDelEvento.zona(zona))) }.orEmpty()

/** «Sáb 20 dic». */
fun diaLargo(iso: String?, zona: String? = null): String =
    FormatoEquipo.parseInstante(iso)?.let { mayuscula(fmt("EEE d MMM", it, ZonaDelEvento.zona(zona))) }.orEmpty()

/** «20:30», en la hora del recinto. */
fun horaDe(iso: String?, zona: String? = null): String =
    FormatoEquipo.parseInstante(iso)?.let { Hora12.formato(it, ZonaDelEvento.zona(zona)) }.orEmpty()

/** «hora de Cancún», o null cuando el recinto está en la hora de Ciudad de México (o el evento no trae fecha). */
fun etiquetaDeZona(iso: String?, zona: String? = null): String? =
    FormatoEquipo.parseInstante(iso)?.let { ZonaDelEvento.etiqueta(zona, it) }

/** «20:30 · hora de Cancún»; igual que [horaDe] cuando el recinto está en la hora de Ciudad de México. */
fun horaConZona(iso: String?, zona: String? = null): String {
    val hora = horaDe(iso, zona)
    return if (hora.isEmpty()) hora else listOfNotNull(hora, etiquetaDeZona(iso, zona)).joinToString(" · ")
}

/** «Sáb 20 dic · 20:30» y, si el recinto no está en la hora de Ciudad de México, « · hora de Cancún». */
fun diaYHora(iso: String?, zona: String? = null): String {
    val d = diaLargo(iso, zona)
    return if (d.isEmpty()) "" else "$d · ${horaConZona(iso, zona)}"
}

/** Día y mes para el cuadro de fecha del boleto: «20» y «DIC». */
fun diaYMes(iso: String?, zona: String? = null): Pair<String, String>? = FormatoEquipo.diaYMes(iso, zona)

/** «Sáb 20 dic · Auditorio Metropolitano · desde $650», saltando lo que falte. */
fun lineaDestacado(e: EventoCard): String = listOfNotNull(
    diaLargo(e.inicio, e.zonaHoraria).takeIf { it.isNotEmpty() },
    e.recinto?.takeIf { it.isNotBlank() },
    e.precioDesde?.let { "desde ${FormatoEquipo.pesos(it)}" },
).joinToString(" · ")

/** «Vie 19 · Arena Puebla». */
fun lineaTarjeta(e: EventoCard): String = listOfNotNull(
    diaCorto(e.inicio, e.zonaHoraria).takeIf { it.isNotEmpty() },
    e.recinto?.takeIf { it.isNotBlank() },
).joinToString(" · ")

/**
 * Etiqueta del cartel mientras la venta aún no abre: «Venta abre hoy 11:00».
 * El API no manda las fases de preventa en lo público; esto sale de `salesStartAt` de la ficha.
 */
fun etiquetaVenta(salesStartAt: String?, ahora: Long, zona: String? = null): String? {
    val ms = FormatoEquipo.parseInstante(salesStartAt) ?: return null
    if (ms <= ahora) return null
    val z = ZonaDelEvento.zona(zona)
    val hoy = fmt("yyyy-MM-dd", ahora, z)
    val manana = fmt("yyyy-MM-dd", ahora + 24L * 60 * 60 * 1000, z)
    val dia = fmt("yyyy-MM-dd", ms, z)
    val hora = Hora12.formato(ms, z)
    return when (dia) {
        hoy -> "Venta abre hoy $hora"
        manana -> "Venta abre mañana $hora"
        else -> "Venta abre ${diaCorto(salesStartAt, zona).lowercase(LOCALE_MX)} · $hora"
    }
}

/* ── Nombre ── */

fun primerNombre(nombre: String?, correo: String?): String {
    val n = nombre?.trim()?.split(' ')?.firstOrNull { it.isNotBlank() }
    if (n != null) return n
    val c = correo?.substringBefore('@')?.trim().orEmpty()
    return if (c.isEmpty()) "" else mayuscula(c)
}

fun iniciales(nombre: String?, correo: String?): String {
    val base = nombre?.takeIf { it.isNotBlank() } ?: correo ?: "?"
    return sinConectores(base.split(' ', '@', '.').filter { it.isNotBlank() }).take(2)
        .joinToString("") { it.first().uppercase() }.ifEmpty { "?" }
}

/* ── Boletos ── */

/** Un evento ya terminó cuando pasaron 6 h de su inicio (los conciertos largos no cuentan como pasados). */
private const val HORAS_DE_EVENTO_MS = 6L * 60 * 60 * 1000

fun eventoYaPaso(inicio: String?, ahora: Long): Boolean {
    val ms = FormatoEquipo.parseInstante(inicio) ?: return false
    return ms + HORAS_DE_EVENTO_MS < ahora
}

/** Boletos vigentes de eventos que no han pasado: el número que lleva la insignia de la barra. */
fun boletosProximos(carteras: List<Wallet>, ahora: Long): Int =
    carteras.filter { !eventoYaPaso(it.event.startsAt, ahora) && !it.event.cancelado }
        .flatMap { it.tickets }
        .filter { it.esUtilizable }
        .distinctBy { it.id }
        .size

/**
 * Boletos vigentes de un evento que empieza dentro de las próximas `horas` (y que aún no termina). La barra de pestañas
 * enseña un punto en Boletos con 24 h; la app abre directo en Boletos con 48 h (SISTEMA-V2 §3.4).
 */
fun boletosEnHoras(carteras: List<Wallet>, ahora: Long, horas: Int): Int =
    carteras.filter { w ->
        val inicio = FormatoEquipo.parseInstante(w.event.startsAt)
        !w.event.cancelado && !eventoYaPaso(w.event.startsAt, ahora) && inicio != null && inicio - ahora <= horas * 60L * 60 * 1000
    }
        .flatMap { it.tickets }
        .filter { it.esUtilizable }
        .distinctBy { it.id }
        .size

/* ── Imágenes ── */

/**
 * URL lista para descargar. El API manda carteles absolutos (https://…) y también
 * rutas de la web («/demo/portadas/x.jpg»), que viven en el origen de la web.
 * El arte del evento («/media/…») lo guarda y lo sirve el API: pedirlo a la web fallaba con la tienda
 * cerrada con contraseña y ningún cartel cargaba (Daniel Boaventura, 20-12-2026).
 * Con `anchoPx`, los de Unsplash piden una versión del tamaño que se va a pintar.
 */
fun urlImagen(
    cruda: String?,
    webBase: String,
    anchoPx: Int? = null,
    apiBase: String = BuildConfig.API_BASE_URL,
): String? {
    val limpia = cruda?.trim()?.takeIf { it.isNotEmpty() } ?: return null
    val absoluta = when {
        limpia.startsWith("http://") || limpia.startsWith("https://") -> limpia
        limpia.startsWith("//") -> "https:$limpia"
        limpia.startsWith("/media/") -> apiBase.trimEnd('/') + limpia
        limpia.startsWith("/") -> webBase.trimEnd('/') + limpia
        else -> webBase.trimEnd('/') + "/" + limpia
    }
    if (anchoPx != null && absoluta.contains("images.unsplash.com")) {
        return if (Regex("([?&])w=\\d+").containsMatchIn(absoluta))
            absoluta.replace(Regex("([?&])w=\\d+"), "$1w=$anchoPx")
        else absoluta + (if (absoluta.contains('?')) "&" else "?") + "w=$anchoPx"
    }
    return absoluta
}

/** Dos colores por evento (cartel que no carga, cabecera del boleto): por categoría, o por el id. */
fun tintaDeEvento(categoria: String?, id: String): Pair<Color, Color> {
    val paleta = listOf(
        Color(0xFFB8864E) to Color(0xFF140C05),
        Color(0xFF1F3A52) to Color(0xFF0B1622),
        Color(0xFF4A1F2B) to Color(0xFF160A0E),
        Color(0xFF2F5D50) to Color(0xFF0A1714),
        Color(0xFF4B3B73) to Color(0xFF120E1E),
        Color(0xFF8A5A1B) to Color(0xFF1A1006),
    )
    return when (categoria?.uppercase()) {
        "MUSIC" -> paleta[0]
        "SPORTS" -> paleta[1]
        "THEATER" -> paleta[2]
        "FESTIVAL" -> paleta[3]
        "FAMILY", "CINEMA" -> paleta[4]
        "COMEDY", "STANDUP" -> paleta[5]
        else -> paleta[(id.hashCode() and Int.MAX_VALUE) % paleta.size]
    }
}

/* ── Buscador inteligente ── */

data class RespuestaInteligente(
    /** «hasta $800 · sábado 12 · Rock»: lo que entendió, en palabras. */
    val entendido: String,
    val chips: List<String>,
    val resultados: List<EventoCard>,
    /** Parecidos, cuando no hay nada exacto. */
    val parecidos: List<EventoCard>,
)

/**
 * `POST /smart-search` → `{ understood, chips, results[], alternatives[] }`.
 * Cada hit trae `minPrice` SIN cargos; no se enseña como «desde» (el precio final sale de la
 * cartelera, que sí lo calcula): `precios` es id → precio final de lo que ya se descargó.
 */
fun parseBusquedaInteligente(raw: String, precios: Map<String, Double> = emptyMap()): RespuestaInteligente {
    val o = JSONObject(raw)
    fun hits(arr: JSONArray?): List<EventoCard> =
        if (arr == null) emptyList()
        else (0 until arr.length()).mapNotNull { i ->
            val h = arr.optJSONObject(i) ?: return@mapNotNull null
            val id = h.optString("id").takeIf { it.isNotBlank() } ?: return@mapNotNull null
            val venue = h.optJSONObject("venue")
            EventoCard(
                id = id,
                slug = h.optString("slug").ifBlank { id },
                titulo = h.optString("title"),
                inicio = h.optString("startsAt").takeIf { it.isNotBlank() },
                recinto = venue?.optString("name")?.takeIf { it.isNotBlank() },
                ciudad = venue?.optString("city")?.takeIf { it.isNotBlank() },
                imagen = h.optString("image").takeIf { it.isNotBlank() && it != "null" },
                categoria = h.optString("category").takeIf { it.isNotBlank() },
                precioDesde = precios[id],
                agotado = h.has("available") && !h.optBoolean("available", true),
                arte = parseArteEvento(h.optJSONObject("artwork")),
            )
        }
    val chips = o.optJSONArray("chips")?.let { a -> (0 until a.length()).map { a.optString(it) } }.orEmpty()
    return RespuestaInteligente(
        entendido = o.optString("understood"),
        chips = chips.filter { it.isNotBlank() },
        resultados = hits(o.optJSONArray("results")),
        parecidos = hits(o.optJSONArray("alternatives")),
    )
}

/** Frases de ejemplo para la pantalla de Buscar antes de escribir. */
val SUGERENCIAS_BUSQUEDA = listOf(
    "Conciertos este fin de semana",
    "Stand-up en Guadalajara",
    "Teatro en familia",
    "Algo por menos de \$800",
)

/** Texto de ejemplo del buscador: enseña que se puede escribir como se habla (maqueta «Buscar», C-m13). */
const val EJEMPLO_BUSQUEDA = "rock este sábado, menos de \$800"

/* ── Boleto: celdas grandes de la tarjeta («Zona · Fila · Asiento») ── */

/**
 * Hasta tres datos grandes del boleto, sin inventar los que no aplican: un boleto de piso
 * (sin fila ni asiento) enseña zona y, si el API los manda, puerta y tipo de comprador.
 */
fun celdasBoleto(
    zona: String?,
    fila: String?,
    asiento: String?,
    puerta: String?,
    tipoComprador: String?,
): List<Pair<String, String>> {
    val celdas = mutableListOf<Pair<String, String>>()
    celdas += "Zona" to (zona?.takeIf { it.isNotBlank() } ?: "General")
    fila?.takeIf { it.isNotBlank() }?.let { celdas += "Fila" to it }
    asiento?.takeIf { it.isNotBlank() }?.let { celdas += "Asiento" to it }
    if (celdas.size < 3) puerta?.takeIf { it.isNotBlank() }?.let { celdas += "Puerta" to it }
    if (celdas.size < 3) tipoComprador?.takeIf { it.isNotBlank() }?.let { celdas += "Tipo" to it }
    return celdas
}

/**
 * `POST smart-search` entiende frases («rock este sábado, menos de $800»). Tiene tope de uso
 * por IP y por sesión, así que solo se llama al mandar la búsqueda, no en cada letra.
 */
suspend fun ApiClient.busquedaInteligente(
    q: String,
    sessionId: String?,
    precios: Map<String, Double>,
): RespuestaInteligente {
    val cuerpo = JSONObject().put("q", q)
    if (!sessionId.isNullOrBlank()) cuerpo.put("sessionId", sessionId)
    return parseBusquedaInteligente(post("smart-search", cuerpo, auth = false), precios)
}
