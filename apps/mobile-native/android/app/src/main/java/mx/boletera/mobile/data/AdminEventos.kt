package mx.boletera.mobile.data

import org.json.JSONArray
import org.json.JSONObject
import java.util.Calendar
import java.util.GregorianCalendar
import java.util.Locale
import java.util.TimeZone

/*
 * M-EVENTOS (Android) · crear eventos desde la app, a mano o con IA.
 *  - GET  admin/venues              los recintos de la organización (con su aforo, zona horaria y si ya tienen mapa)
 *  - POST events/ai/draft           {text?, image?{data, mediaType}} → el borrador del evento (no guarda nada)
 *  - POST events/ai/create          el borrador revisado → el evento en BORRADOR con todas sus zonas (nunca a la venta)
 *  - POST events/ai/:id/poster      {poster?, photo?} → rehace el arte (3:4 y portada) del evento
 * Las fechas del borrador son locales de ESE recinto, sin zona («2027-03-14T20:00»): el servidor las convierte con la zona
 * del recinto. Todo lo que es una regla, una cuenta o un cuerpo de petición sale de funciones puras de este archivo, con
 * sus pruebas; las pantallas solo dibujan.
 */

// ───────────────────────── Fechas locales («2027-03-14T20:00») ─────────────────────────

/** Un día y una hora sin zona, como los espera el API de eventos con IA. */
data class MomentoLocal(val anio: Int, val mes: Int, val dia: Int, val hora: Int, val minuto: Int) {
    val texto: String
        get() = String.format(Locale.US, "%04d-%02d-%02dT%02d:%02d", anio, mes, dia, hora, minuto)
}

/**
 * Las fechas de un evento se piensan en la hora DEL RECINTO (Tijuana o Cancún no son Ciudad de México): aquí se escriben
 * y se leen sin zona, y solo al hablar con las rutas que piden un instante se convierten con la zona del recinto.
 * Usa Calendar y no java.time porque la app llega a Android 7 (API 24).
 */
object FechaLocal {
    const val ZONA_POR_OMISION = "America/Mexico_City"
    private val FORMA = Regex("""^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$""")
    private val DIAS = listOf("dom", "lun", "mar", "mié", "jue", "vie", "sáb")
    private val MESES = listOf("ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic")

    fun diasDelMes(anio: Int, mes: Int): Int =
        GregorianCalendar(anio, (mes - 1).coerceIn(0, 11), 1).getActualMaximum(Calendar.DAY_OF_MONTH)

    /** El momento de un texto «AAAA-MM-DDTHH:mm»; null si no es una fecha y hora que existan. */
    fun partes(texto: String?): MomentoLocal? {
        val m = FORMA.matchEntire(texto?.trim().orEmpty()) ?: return null
        val n = m.groupValues.drop(1).map { it.toInt() }
        val (anio, mes, dia, hora, minuto) = n
        if (mes !in 1..12 || hora !in 0..23 || minuto !in 0..59) return null
        if (dia !in 1..diasDelMes(anio, mes)) return null
        return MomentoLocal(anio, mes, dia, hora, minuto)
    }

    fun esValida(texto: String?): Boolean = partes(texto) != null

    /** Un calendario en UTC para contar con el reloj de pared sin horario de verano: la zona del teléfono no entra en estas cuentas. */
    private fun relojDePared(m: MomentoLocal): GregorianCalendar =
        GregorianCalendar(TimeZone.getTimeZone("UTC")).also {
            it.clear()
            it.set(m.anio, m.mes - 1, m.dia, m.hora, m.minuto, 0)
        }

    /** 0 = domingo … 6 = sábado. */
    fun diaDeLaSemana(m: MomentoLocal): Int = relojDePared(m).get(Calendar.DAY_OF_WEEK) - 1

    /** «sáb 14 mar 2027 · 20:00» (24 h); vacío si el texto no es una fecha. */
    fun etiqueta(texto: String?): String {
        val m = partes(texto) ?: return ""
        return "${DIAS[diaDeLaSemana(m)]} ${m.dia} ${MESES[m.mes - 1]} ${m.anio} · ${hora24(m)}"
    }

    /** «sáb 14 mar»: el día sin año ni hora. */
    fun etiquetaDelDia(texto: String?): String {
        val m = partes(texto) ?: return ""
        return "${DIAS[diaDeLaSemana(m)]} ${m.dia} ${MESES[m.mes - 1]}"
    }

    /** «20:00» (24 h). */
    fun etiquetaDeLaHora(texto: String?): String {
        val m = partes(texto) ?: return ""
        return hora24(m)
    }

    private fun hora24(m: MomentoLocal): String = String.format(java.util.Locale.US, "%02d:%02d", m.hora, m.minuto)

    /**
     * Mueve el momento `minutos` (negativos hacia atrás) en el reloj de pared del recinto; null si el texto no es una fecha.
     * Se cuenta en UTC a propósito: con el calendario del teléfono, un horario de verano de ESA zona (Madrid, Tijuana) movía
     * la hora una hora o hacía que una hora inexistente de allá se corriera.
     */
    fun sumarMinutos(texto: String?, minutos: Int): String? {
        val m = partes(texto) ?: return null
        val c = relojDePared(m)
        c.add(Calendar.MINUTE, minutos)
        return MomentoLocal(c.get(Calendar.YEAR), c.get(Calendar.MONTH) + 1, c.get(Calendar.DAY_OF_MONTH), c.get(Calendar.HOUR_OF_DAY), c.get(Calendar.MINUTE)).texto
    }

    fun sumarDias(texto: String?, dias: Int): String? = sumarMinutos(texto, dias * 24 * 60)

    /** La zona pedida si existe; si no, la de Ciudad de México (nunca GMT por un nombre mal escrito). */
    fun zona(id: String?): TimeZone {
        val limpio = id?.trim().orEmpty()
        return if (limpio.isNotEmpty() && TimeZone.getAvailableIDs().contains(limpio)) TimeZone.getTimeZone(limpio) else TimeZone.getTimeZone(ZONA_POR_OMISION)
    }

    /** Qué hora local es `ms` en esa zona. */
    fun ahoraEn(ms: Long, zonaId: String?): String {
        val c = Calendar.getInstance(zona(zonaId), Locale.US)
        c.timeInMillis = ms
        return MomentoLocal(c.get(Calendar.YEAR), c.get(Calendar.MONTH) + 1, c.get(Calendar.DAY_OF_MONTH), c.get(Calendar.HOUR_OF_DAY), c.get(Calendar.MINUTE)).texto
    }

    /** El instante ISO («2027-03-15T02:00:00.000Z») pasado a la hora local del recinto. */
    fun deIsoUtc(iso: String?, zonaId: String?): String? {
        val ms = FormatoEquipo.parseInstante(iso) ?: return null
        return ahoraEn(ms, zonaId)
    }

    /** La hora local del recinto pasada a instante ISO en UTC, como lo piden las rutas de edición. */
    fun aIsoUtc(texto: String?, zonaId: String?): String? {
        val m = partes(texto) ?: return null
        val c = Calendar.getInstance(zona(zonaId), Locale.US)
        c.clear()
        c.set(m.anio, m.mes - 1, m.dia, m.hora, m.minuto, 0)
        return FormatoEquipo.isoUtc(c.timeInMillis)
    }

    /** Para un evento nuevo: dentro de 30 días a las 8:00 p. m., hora del recinto. */
    fun sugerida(ahoraMs: Long, zonaId: String?): String {
        val hoy = partes(ahoraEn(ahoraMs, zonaId)) ?: return ""
        return sumarDias(MomentoLocal(hoy.anio, hoy.mes, hoy.dia, 20, 0).texto, 30).orEmpty()
    }
}

// ───────────────────────── Lectores pequeños de JSON ─────────────────────────

private fun JSONObject.txt(k: String): String = if (isNull(k)) "" else optString(k, "").trim()
private fun JSONObject.numOrNull(k: String): Double? = if (isNull(k)) null else optDouble(k).takeIf { !it.isNaN() }
private fun JSONObject.entOrNull(k: String): Int? = numOrNull(k)?.toInt()
private fun JSONObject.siNo(k: String, siFalta: Boolean): Boolean = if (isNull(k)) siFalta else optBoolean(k, siFalta)
private fun JSONArray?.lista(): List<JSONObject> = if (this == null) emptyList() else (0 until length()).mapNotNull { optJSONObject(it) }
private fun JSONArray?.textos(): List<String> = if (this == null) emptyList() else (0 until length()).mapNotNull { i -> optString(i, "").trim().takeIf { it.isNotEmpty() } }

/** Un cuerpo de la API puede venir como arreglo o envuelto en `{data: [...]}`. */
private fun arregloDe(raw: String): JSONArray {
    val limpio = raw.trim()
    if (limpio.startsWith("[")) return JSONArray(limpio)
    val o = JSONObject(limpio)
    return o.optJSONArray("data") ?: o.optJSONArray("items") ?: JSONArray()
}

// ───────────────────────── Categorías ─────────────────────────

data class CategoriaDeEvento(val clave: String, val etiqueta: String)

/** Las mismas once que el panel web. */
val CATEGORIAS_DE_EVENTO: List<CategoriaDeEvento> = listOf(
    CategoriaDeEvento("MUSIC", "Música"),
    CategoriaDeEvento("SPORTS", "Deportes"),
    CategoriaDeEvento("THEATER", "Teatro"),
    CategoriaDeEvento("COMEDY", "Comedia"),
    CategoriaDeEvento("CONFERENCE", "Conferencia"),
    CategoriaDeEvento("WORKSHOP", "Taller"),
    CategoriaDeEvento("FESTIVAL", "Festival"),
    CategoriaDeEvento("FAMILY", "Familiar"),
    CategoriaDeEvento("STANDUP", "Stand-up"),
    CategoriaDeEvento("CINEMA", "Cine"),
    CategoriaDeEvento("OTHER", "Otro"),
)

fun etiquetaDeCategoria(clave: String?): String =
    CATEGORIAS_DE_EVENTO.firstOrNull { it.clave.equals(clave, ignoreCase = true) }?.etiqueta ?: (clave?.takeIf { it.isNotBlank() } ?: "Otro")

// ───────────────────────── Recintos ─────────────────────────

/** Un recinto de la organización, con lo que hace falta para elegirlo: aforo (tope del cupo), zona horaria y si ya tiene mapa. */
data class RecintoOpcion(
    val id: String,
    val nombre: String,
    val ciudad: String,
    val aforo: Int,
    val zonaHoraria: String,
    /** Secciones del mapa de butacas; 0 = el recinto no tiene mapa. */
    val secciones: Int,
    /** DRAFT, REVIEW, PUBLISHED… del primer mapa; null si no hay. */
    val estadoDelMapa: String?,
) {
    val tieneMapa: Boolean get() = secciones > 0

    /** «Monterrey · 8,000 lugares». */
    val subtitulo: String
        get() = listOf(ciudad, if (aforo > 0) "${FormatoEquipo.entero(aforo)} lugares" else "").filter { it.isNotBlank() }.joinToString(" · ")

    /** Lo que se dice del mapa: «Mapa de 12 secciones» o «Sin mapa». */
    val textoDelMapa: String
        get() = if (tieneMapa) "Mapa de ${cuantos(secciones, "sección", "secciones")}" else "Sin mapa"

    private fun cuantos(n: Int, uno: String, varios: String) = if (n == 1) "1 $uno" else "$n $varios"
}

fun parseRecintosParaElegir(raw: String): List<RecintoOpcion> = arregloDe(raw).lista().mapNotNull { o ->
    val id = o.txt("id").ifBlank { return@mapNotNull null }
    val capas = o.optJSONArray("layouts").lista()
    val secciones = capas.maxOfOrNull { it.optJSONObject("_count")?.optInt("sections", 0) ?: 0 } ?: 0
    RecintoOpcion(
        id = id,
        nombre = o.txt("name").ifBlank { "Recinto" },
        ciudad = o.txt("city"),
        aforo = o.entOrNull("totalCapacity") ?: 0,
        zonaHoraria = o.txt("timezone").ifBlank { FechaLocal.ZONA_POR_OMISION },
        secciones = secciones,
        estadoDelMapa = capas.firstOrNull()?.txt("publishStatus")?.ifBlank { null },
    )
}

// ───────────────────────── El borrador del evento ─────────────────────────

data class ZonaDeBorrador(
    val nombre: String,
    val precio: Double,
    val cupo: Int?,
    /** La sección del plano (su slug) si la zona salió del plano del recinto; null si se escribió a mano o la leyó la IA. */
    val seccion: String? = null,
)

/** Otra función del mismo evento (gira o doble función): se crea como evento hermano. */
data class FuncionDeBorrador(val inicio: String, val puertas: String, val recintoTexto: String, val ciudad: String, val recintoId: String)

/** Una fase de venta leída del cartel («Preventa Banamex 10 y 11 de febrero»). */
data class FaseDeBorrador(val nombre: String, val tipo: String, val abre: String, val cierra: String, val nota: String)

/** De dónde salió un dato: `cartel`, `texto`, `deducido` o `falta`, con la cita que lo respalda. */
data class DatoConOrigen(val origen: String, val cita: String)

data class BorradorDeEvento(
    val titulo: String = "",
    val descripcion: String = "",
    val resumen: String = "",
    val metaDescripcion: String = "",
    val categoria: String = "MUSIC",
    val genero: String = "",
    val etiquetas: List<String> = emptyList(),
    val artistas: List<String> = emptyList(),
    val inicio: String = "",
    val fin: String = "",
    val puertas: String = "",
    val abreVenta: String = "",
    val recintoTexto: String = "",
    val ciudad: String = "",
    val recintoId: String = "",
    val zonas: List<ZonaDeBorrador> = emptyList(),
    val edadMinima: Int? = null,
    val duracionMin: Int? = null,
    val color: String = "",
    val funciones: List<FuncionDeBorrador> = emptyList(),
    val fases: List<FaseDeBorrador> = emptyList(),
    val notaDePrecios: String = "",
    val evidencia: Map<String, DatoConOrigen> = emptyMap(),
    val avisos: List<String> = emptyList(),
    /** `ia` si la leyó Claude, `reglas` si el intérprete sencillo o la persona a mano. */
    val origen: String = "reglas",
    /** El arte (`artwork` del API) si el borrador ya lo trae; hoy el arte se arma al crear el evento y llega `null`. */
    val arte: ArteEvento? = null,
) {
    /** Cupo total de las zonas que ya traen cupo. */
    val cupoTotal: Int get() = zonas.sumOf { it.cupo ?: 0 }

    /** Precio más bajo de las zonas con precio; null si ninguna. */
    val precioDesde: Double? get() = zonas.map { it.precio }.filter { it > 0 }.minOrNull()
}

/** Un borrador en blanco para la ruta a mano: fecha sugerida y una zona «General» lista para llenar. */
fun borradorEnBlanco(ahoraMs: Long, zonaId: String? = null): BorradorDeEvento = BorradorDeEvento(
    inicio = FechaLocal.sugerida(ahoraMs, zonaId),
    zonas = listOf(ZonaDeBorrador("General", 0.0, null)),
)

/**
 * ¿La persona ya puso algo suyo en el borrador? Sirve para no tirar su trabajo al salir sin avisar. La fecha sugerida y la zona
 * «General» en cero vienen de [borradorEnBlanco], no cuentan: un borrador que solo tiene eso se puede cerrar sin preguntar.
 */
fun borradorTieneContenido(b: BorradorDeEvento): Boolean =
    b.titulo.isNotBlank() || b.descripcion.isNotBlank() || b.resumen.isNotBlank() || b.genero.isNotBlank() ||
        b.etiquetas.isNotEmpty() || b.artistas.isNotEmpty() || b.recintoId.isNotBlank() || b.recintoTexto.isNotBlank() ||
        b.ciudad.isNotBlank() || b.funciones.isNotEmpty() || b.fases.isNotEmpty() || b.notaDePrecios.isNotBlank() ||
        b.edadMinima != null || b.duracionMin != null ||
        b.zonas.any { it.precio > 0.0 || it.cupo != null || it.nombre.isNotBlank() && it.nombre != "General" } || b.zonas.size > 1

/** Salir de «Crear evento» perdería algo: lo dictado o escrito para la IA, el cartel subido o el borrador con datos. */
fun creacionTieneCambios(borrador: BorradorDeEvento, textoIa: String, hayCartel: Boolean): Boolean =
    textoIa.isNotBlank() || hayCartel || borradorTieneContenido(borrador)

fun parseBorrador(raw: String): BorradorDeEvento {
    val o = JSONObject(raw)
    val evidencia = o.optJSONObject("evidence")?.let { e ->
        e.keys().asSequence().mapNotNull { k ->
            val d = e.optJSONObject(k) ?: return@mapNotNull null
            k to DatoConOrigen(d.txt("from"), d.txt("quote"))
        }.toMap()
    }.orEmpty()
    return BorradorDeEvento(
        titulo = o.txt("title"),
        descripcion = if (o.isNull("description")) "" else o.optString("description", "").trim(),
        resumen = o.txt("summary"),
        metaDescripcion = o.txt("metaDescription"),
        categoria = o.txt("category").ifBlank { "MUSIC" },
        genero = o.txt("genre"),
        etiquetas = o.optJSONArray("tags").textos(),
        artistas = o.optJSONArray("artists").textos(),
        inicio = o.txt("startDate"),
        fin = o.txt("endDate"),
        puertas = o.txt("doorsAt"),
        abreVenta = o.txt("salesStartAt"),
        recintoTexto = o.txt("venueText"),
        ciudad = o.txt("city"),
        recintoId = o.txt("venueId"),
        zonas = o.optJSONArray("zones").lista().map { z ->
            ZonaDeBorrador(z.txt("name"), z.numOrNull("price") ?: 0.0, z.entOrNull("capacity")?.takeIf { it > 0 }, z.txt("zone").ifEmpty { null })
        },
        edadMinima = o.entOrNull("minAge")?.takeIf { it in 1..99 },
        duracionMin = o.entOrNull("durationMinutes")?.takeIf { it > 0 },
        color = o.txt("color"),
        funciones = o.optJSONArray("extraDates").lista().map { f ->
            FuncionDeBorrador(f.txt("startDate"), f.txt("doorsAt"), f.txt("venueText"), f.txt("city"), f.txt("venueId"))
        },
        fases = o.optJSONArray("salesPhases").lista().map { f ->
            FaseDeBorrador(f.txt("name"), f.txt("kind").ifBlank { "PRESALE" }, f.txt("startsAt"), f.txt("endsAt"), f.txt("note"))
        },
        notaDePrecios = o.txt("priceNote"),
        evidencia = evidencia,
        avisos = o.optJSONArray("warnings").textos(),
        origen = if (o.txt("source") == "ia") "ia" else "reglas",
        arte = parseArteEvento(o.optJSONObject("artwork")),
    )
}

/** El cartel (o la foto) que se manda a la IA o al póster: JPG, PNG o WebP ya reducido y en base64. */
data class ImagenEnBase64(val datos: String, val tipo: String) {
    fun aJson(): JSONObject = JSONObject().put("data", datos).put("mediaType", tipo)
}

/** `events/ai/draft`: el texto de la persona y, si lo hay, el cartel. */
fun cuerpoDeBorradorIa(texto: String, cartel: ImagenEnBase64?): JSONObject {
    val o = JSONObject()
    val limpio = texto.trim()
    if (limpio.isNotEmpty()) o.put("text", limpio.take(6000))
    if (cartel != null) o.put("image", cartel.aJson())
    return o
}

/** ¿Hay con qué pedirle el borrador a la IA? Texto o cartel; con menos el servidor contesta 400. */
fun sePuedePedirBorrador(texto: String, hayCartel: Boolean): Boolean = texto.isNotBlank() || hayCartel

/** El cuerpo de `events/ai/create`: el mismo borrador, ya revisado, con las llaves del servidor. */
fun cuerpoParaCrear(b: BorradorDeEvento, cartel: ImagenEnBase64? = null): JSONObject {
    val o = JSONObject()
        .put("title", b.titulo.trim())
        .put("description", b.descripcion.trim())
        .put("summary", b.resumen.trim())
        .put("metaDescription", b.metaDescripcion.trim())
        .put("category", b.categoria)
        .put("genre", b.genero.trim())
        .put("tags", JSONArray(b.etiquetas))
        .put("artists", JSONArray(b.artistas.map { it.trim() }.filter { it.isNotEmpty() }))
        .put("startDate", b.inicio)
        .put("endDate", b.fin)
        .put("doorsAt", b.puertas)
        .put("salesStartAt", b.abreVenta)
        .put("venueText", b.recintoTexto)
        .put("city", b.ciudad)
        .put("venueId", b.recintoId)
        .put(
            "zones",
            JSONArray(
                b.zonas.map { z ->
                    JSONObject().put("name", z.nombre.trim()).put("price", z.precio).put("capacity", z.cupo ?: JSONObject.NULL)
                        .also { if (!z.seccion.isNullOrEmpty()) it.put("zone", z.seccion) }
                },
            ),
        )
        .put("minAge", b.edadMinima ?: JSONObject.NULL)
        .put("durationMinutes", b.duracionMin ?: JSONObject.NULL)
        .put("color", b.color)
        .put(
            "extraDates",
            JSONArray(
                b.funciones.map { f ->
                    JSONObject().put("startDate", f.inicio).put("doorsAt", f.puertas).put("venueText", f.recintoTexto).put("city", f.ciudad).put("venueId", f.recintoId)
                },
            ),
        )
        .put(
            "salesPhases",
            JSONArray(
                b.fases.map { f ->
                    JSONObject().put("name", f.nombre).put("kind", f.tipo).put("startsAt", f.abre).put("endsAt", f.cierra).put("note", f.nota)
                },
            ),
        )
        .put("priceNote", b.notaDePrecios)
        .put("source", if (b.origen == "ia") "ia" else "reglas")
    if (cartel != null) o.put("poster", cartel.aJson())
    return o
}

// ───────────────────────── Revisar el borrador antes de crear ─────────────────────────

enum class CampoDelBorrador { TITULO, INICIO, FIN, PUERTAS, ABRE_VENTA, RECINTO, ZONAS, FUNCIONES }

/** Algo que falta o está mal. `indice` dice cuál zona o cuál función (desde 0) cuando son varias. */
data class FaltaDelBorrador(val campo: CampoDelBorrador, val mensaje: String, val indice: Int? = null)

const val MAXIMO_DE_ZONAS = 20
const val MAXIMO_DE_FUNCIONES = 30

/**
 * Las mismas reglas que aplica el servidor al crear (así la falta se dice antes de mandar, junto al campo):
 * título de 3 letras, fecha que no haya pasado, fin después del inicio, puertas antes del inicio, venta que abre antes del evento,
 * recinto de la organización, cada zona con nombre, precio y cupo, sin repetir, y el cupo de todas sin pasar el aforo del recinto.
 * `ahoraLocal` es la hora de AHORA en el recinto (ver [FechaLocal.ahoraEn]).
 */
fun revisarBorrador(
    b: BorradorDeEvento,
    recintos: List<RecintoOpcion>,
    ahoraLocal: String,
    plano: LecturaDelPlano = LecturaDelPlano.SIN_PLANO,
): List<FaltaDelBorrador> {
    val faltas = mutableListOf<FaltaDelBorrador>()
    fun falta(campo: CampoDelBorrador, mensaje: String, indice: Int? = null) {
        faltas += FaltaDelBorrador(campo, mensaje, indice)
    }

    if (b.titulo.trim().length < 3) falta(CampoDelBorrador.TITULO, "El título necesita al menos 3 letras.")

    if (!FechaLocal.esValida(b.inicio)) {
        falta(CampoDelBorrador.INICIO, "Indica el día y la hora de inicio.")
    } else {
        if (b.inicio < ahoraLocal) falta(CampoDelBorrador.INICIO, "El inicio ya pasó. Elige una fecha que no haya pasado.")
        if (b.fin.isNotBlank()) {
            if (!FechaLocal.esValida(b.fin)) falta(CampoDelBorrador.FIN, "El fin no es una fecha válida.")
            else if (b.fin <= b.inicio) falta(CampoDelBorrador.FIN, "El fin tiene que ser después del inicio.")
        }
        if (b.puertas.isNotBlank()) {
            if (!FechaLocal.esValida(b.puertas)) falta(CampoDelBorrador.PUERTAS, "La hora de puertas no es válida.")
            else if (b.puertas > b.inicio) falta(CampoDelBorrador.PUERTAS, "Las puertas abren antes de que empiece, no después.")
        }
        if (b.abreVenta.isNotBlank()) {
            if (!FechaLocal.esValida(b.abreVenta)) falta(CampoDelBorrador.ABRE_VENTA, "La apertura de la venta no es válida.")
            else if (b.abreVenta >= b.inicio) falta(CampoDelBorrador.ABRE_VENTA, "La venta tiene que abrir antes de que empiece el evento.")
        }
    }

    val recinto = recintos.firstOrNull { it.id == b.recintoId }
    if (recinto == null) falta(CampoDelBorrador.RECINTO, "Elige uno de tus recintos.")

    if (plano == LecturaDelPlano.LEYENDO) {
        falta(CampoDelBorrador.ZONAS, "Espera a que termine de leerse el plano del recinto.")
    } else if (plano == LecturaDelPlano.FALLO) {
        falta(CampoDelBorrador.ZONAS, "No se pudo leer el plano del recinto. Toca «Reintentar».")
    } else if (b.preciosPorPlano) {
        faltas += faltasDePrecios(b)
    } else if (b.zonas.isEmpty()) {
        falta(CampoDelBorrador.ZONAS, "Agrega al menos una zona con precio y cupo.")
    } else {
        val vistos = mutableSetOf<String>()
        b.zonas.forEachIndexed { i, z ->
            val nombre = z.nombre.trim()
            when {
                nombre.isEmpty() -> falta(CampoDelBorrador.ZONAS, "Ponle nombre a la zona ${i + 1}.", i)
                z.precio <= 0.0 -> falta(CampoDelBorrador.ZONAS, "La zona «$nombre» no tiene precio.", i)
                (z.cupo ?: 0) <= 0 -> falta(CampoDelBorrador.ZONAS, "La zona «$nombre» no tiene cupo.", i)
                !vistos.add(nombre.lowercase(Locale.ROOT)) -> falta(CampoDelBorrador.ZONAS, "La zona «$nombre» está repetida.", i)
            }
        }
        if (recinto != null && recinto.aforo > 0 && b.cupoTotal > recinto.aforo) {
            falta(
                CampoDelBorrador.ZONAS,
                "El cupo de las zonas (${FormatoEquipo.entero(b.cupoTotal)}) supera el aforo de ${recinto.nombre} (${FormatoEquipo.entero(recinto.aforo)}).",
            )
        }
    }

    b.funciones.forEachIndexed { i, f ->
        val n = i + 2
        val dueno = recintos.firstOrNull { it.id == f.recintoId }
        when {
            !FechaLocal.esValida(f.inicio) -> falta(CampoDelBorrador.FUNCIONES, "La función $n no tiene día y hora.", i)
            f.inicio < ahoraLocal -> falta(CampoDelBorrador.FUNCIONES, "La función $n ya pasó.", i)
            f.puertas.isNotBlank() && (!FechaLocal.esValida(f.puertas) || f.puertas > f.inicio) ->
                falta(CampoDelBorrador.FUNCIONES, "Las puertas de la función $n abren antes de que empiece.", i)
            dueno == null -> falta(CampoDelBorrador.FUNCIONES, "Elige el recinto de la función $n.", i)
            b.preciosPorPlano && f.recintoId != b.recintoId ->
                falta(CampoDelBorrador.FUNCIONES, "La función $n es en otro recinto, con otras zonas. Créala como un evento aparte.", i)
        }
    }
    return faltas
}

/**
 * Quién ve «Crear» y las acciones de editar, publicar, duplicar y cancelar eventos: lo mismo que autoriza el API
 * (`events/ai`, `events/manage`). Finanzas, mercadotecnia, soporte y auditoría entran al Admin pero no ven estos botones.
 */
fun puedeAdministrarEventos(rol: String?): Boolean = rol?.uppercase() in setOf("ADMIN", "SUPER_ADMIN")

/** Quién ve la fila «Recintos y mapas» del Perfil: quien administra y el gerente de recinto. El promotor no (usa solo las rutas de promotor). */
fun puedeVerRecintos(rol: String?): Boolean = "admin.recintos" in modulosDe(rol)

/**
 * Reparte el aforo del recinto entre las zonas que no traen cupo, a partes iguales (la última se lleva el resto).
 * La IA casi nunca sabe el cupo de cada zona; así la persona parte de una cifra que cabe y la ajusta. No toca las zonas que ya tienen cupo
 * y no reparte nada si no sobra al menos un lugar por zona.
 */
fun repartirAforo(zonas: List<ZonaDeBorrador>, aforo: Int): List<ZonaDeBorrador> {
    val sinCupo = zonas.count { (it.cupo ?: 0) <= 0 }
    if (sinCupo == 0 || aforo <= 0) return zonas
    val ocupado = zonas.sumOf { it.cupo?.takeIf { c -> c > 0 } ?: 0 }
    val libre = aforo - ocupado
    if (libre < sinCupo) return zonas
    val base = libre / sinCupo
    val resto = libre % sinCupo
    var vistas = 0
    return zonas.map { z ->
        if ((z.cupo ?: 0) > 0) {
            z
        } else {
            vistas++
            z.copy(cupo = base + if (vistas == sinCupo) resto else 0)
        }
    }
}

/** En qué paso del flujo a mano se arregla cada falta (0 datos · 1 fecha y recinto · 2 zonas y precios). */
fun pasoDeLaFalta(campo: CampoDelBorrador): Int = when (campo) {
    CampoDelBorrador.TITULO -> 0
    CampoDelBorrador.INICIO, CampoDelBorrador.FIN, CampoDelBorrador.PUERTAS, CampoDelBorrador.ABRE_VENTA, CampoDelBorrador.RECINTO, CampoDelBorrador.FUNCIONES -> 1
    CampoDelBorrador.ZONAS -> 2
}

// ───────────────────────── Lo que contesta la creación ─────────────────────────

data class EventoCreado(
    val id: String,
    val titulo: String,
    /** Todos los eventos creados: el primero y las demás funciones. */
    val ids: List<String>,
    val serieId: String?,
    /** Lo que el servidor avisa sin tumbar el alta («No se pudo generar el arte…»). */
    val avisos: List<String>,
) {
    val funciones: Int get() = ids.size.coerceAtLeast(1)
}

fun parseCreacion(raw: String): EventoCreado {
    val o = JSONObject(raw)
    val id = o.txt("id")
    val ids = o.optJSONArray("ids").textos().ifEmpty { listOf(id).filter { it.isNotBlank() } }
    return EventoCreado(
        id = id.ifBlank { ids.firstOrNull().orEmpty() },
        titulo = o.txt("title"),
        ids = ids,
        serieId = o.txt("seriesId").ifBlank { null },
        avisos = o.optJSONArray("notes").textos(),
    )
}

/** El resultado de rehacer el arte: `ok` es que no hubo nada que avisar. */
data class ResultadoDePoster(val bien: Boolean, val avisos: List<String>)

fun parseResultadoDePoster(raw: String): ResultadoDePoster {
    val o = JSONObject(raw)
    return ResultadoDePoster(bien = o.siNo("ok", false), avisos = o.optJSONArray("notes").textos())
}

/** `events/ai/:id/poster`: con `cartel` el arte lleva ese cartel; con `foto` se arma sobre esa foto; sin nada, con la tipografía de la marca. */
fun cuerpoDePoster(cartel: ImagenEnBase64? = null, foto: ImagenEnBase64? = null): JSONObject {
    val o = JSONObject()
    if (cartel != null) o.put("poster", cartel.aJson())
    if (foto != null) o.put("photo", foto.aJson())
    return o
}

// ───────────────────────── Reducir una foto para mandarla ─────────────────────────

/** El servidor recibe cuerpos de 1 MB: el cartel se reduce a esta cantidad de bytes (antes de pasarlo a base64). */
const val PESO_MAXIMO_DEL_CARTEL = 600_000

/** El lado más largo al que se reduce una foto de cartel. */
const val LADO_MAXIMO_DEL_CARTEL = 1600

/** De qué tamaño sale una foto de `ancho` × `alto` al reducirla al lado máximo, sin agrandar nunca. */
fun tamanoReducido(ancho: Int, alto: Int, ladoMaximo: Int = LADO_MAXIMO_DEL_CARTEL): Pair<Int, Int> {
    if (ancho <= 0 || alto <= 0) return 0 to 0
    val mayor = maxOf(ancho, alto)
    if (mayor <= ladoMaximo) return ancho to alto
    val factor = ladoMaximo.toDouble() / mayor
    return maxOf(1, (ancho * factor).toInt()) to maxOf(1, (alto * factor).toInt())
}

/** La calidad JPEG con la que probar: de 88 bajando de 8 en 8 hasta 40; null cuando ya no se puede bajar más. */
fun calidadSiguiente(actual: Int?): Int? = when {
    actual == null -> 88
    actual - 8 >= 40 -> actual - 8
    else -> null
}
