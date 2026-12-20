package mx.boletera.mobile.data

import org.json.JSONArray
import org.json.JSONObject

/*
 * Llamadas del API de recintos y mapas (M-RECINTOS). Los parsers son funciones sueltas (`parse…`) para probarlos en la JVM sin red.
 * Rutas y cuerpos tomados de `venue-layout.controller.ts` y `layout-management.controller.ts`; ver INTEGRAR-RECINTOS-ANDROID.md.
 */

/** El mapa guardado de un recinto con su estado de publicación y el candado de ventas. */
class MapaCargado(
    val recintoId: String,
    val recintoNombre: String,
    val layoutId: String,
    val version: Int,
    val estado: EstadoMapa,
    val ventasBloqueadas: Boolean,
    val boletosVendidos: Int,
    val eventosVinculados: Int,
    val actualizado: String?,
    val mapa: MapaEditable,
)

/** `GET venues/:id/layout` (y el PUT, `from-template` y `suggest`, que devuelven la misma forma). Pesa hasta ~7 MB. */
fun parseMapaCargado(raw: String, recintoId: String): MapaCargado {
    val j = JSONObject(raw)
    val layout = j.optJSONObject("layout") ?: j
    val mapData = layout.optJSONObject("mapData")
    // El servidor manda las zonas dos veces (`layout.sections` y `layout.mapData.sections`): la copia suelta no se necesita.
    layout.remove("sections")
    return MapaCargado(
        recintoId = recintoId,
        recintoNombre = j.optJSONObject("venue")?.texto("name").orEmpty(),
        layoutId = layout.texto("id"),
        version = layout.optInt("version", 1),
        estado = EstadoMapa.de(layout.textoONulo("publishStatus")) ?: EstadoMapa.BORRADOR,
        ventasBloqueadas = layout.optBoolean("salesLocked", false),
        boletosVendidos = layout.optInt("soldTicketCount", 0),
        eventosVinculados = layout.optInt("linkedEventCount", 0),
        actualizado = layout.textoONulo("updatedAt"),
        mapa = if (mapData != null) MapaEditable.desdeJson(mapData) else MapaEditable.vacioNuevo(),
    )
}

/** Lo que devuelve «Leer un plano con IA»: el mapa propuesto (sin guardar) y una línea por zona que la IA entendió. */
class PropuestaPlano(val mapa: MapaEditable, val zonasLeidas: List<String>)

fun parsePropuestaPlano(raw: String): PropuestaPlano {
    val j = JSONObject(raw)
    val mapData = j.optJSONObject("mapData")
    val mapa = if (mapData != null) MapaEditable.desdeJson(mapData) else null
    if (mapa == null || mapa.vacio) {
        throw ApiException(422, "No pudimos leer las zonas del plano. Prueba con una foto más clara o cuéntanos cómo es la sala.")
    }
    val zonas = j.optJSONObject("brief")?.optJSONArray("zones") ?: JSONArray()
    val lineas = (0 until zonas.length()).mapNotNull { i ->
        val z = zonas.optJSONObject(i) ?: return@mapNotNull null
        val nombre = z.texto("name").trim().ifEmpty { return@mapNotNull null }
        val tipo = if (z.optBoolean("seated", true)) "con butacas" else "de pie"
        val aforo = if (z.has("capacity") && !z.isNull("capacity")) z.optInt("capacity", 0) else 0
        if (aforo > 0) "$nombre · $tipo · ${FormatoEquipo.entero(aforo)} lugares" else "$nombre · $tipo"
    }
    return PropuestaPlano(mapa, lineas)
}

/** Lo que contesta `ai-edit`: el texto de la IA y las operaciones que propone (sin aplicar). */
class RespuestaIA(val texto: String, val ops: List<OpEdicion>, val sinCambios: Boolean)

fun parseRespuestaIA(raw: String, zonasEnviadas: Int): RespuestaIA {
    val j = JSONObject(raw)
    val ops = leerOperaciones(j.optJSONArray("ops"), zonasEnviadas)
    return RespuestaIA(j.texto("reply").trim(), ops, ops.isEmpty())
}

/** Un evento del recinto, para elegir en cuál se bloquean lugares. */
class EventoDelRecinto(val id: String, val titulo: String, val empieza: String?, val estado: String)

fun parseEventosDelRecinto(raw: String, recintoId: String): List<EventoDelRecinto> {
    val arr = runCatching { JSONArray(raw) }.getOrNull() ?: return emptyList()
    val salida = ArrayList<EventoDelRecinto>()
    for (i in 0 until arr.length()) {
        val e = arr.optJSONObject(i) ?: continue
        if (e.texto("venueId") != recintoId) continue
        val estado = e.texto("status").uppercase()
        if (estado == "CANCELLED" || estado == "COMPLETED" || estado == "ENDED") continue
        val id = e.texto("id")
        if (id.isBlank()) continue
        salida += EventoDelRecinto(id, e.texto("title").ifBlank { "Evento sin nombre" }, e.textoONulo("startsAt"), estado)
    }
    return salida.sortedBy { it.empieza.orEmpty() }
}

/** Una butaca bloqueada de un evento (`InventoryBlock`). */
class BloqueoButaca(val id: String, val asientoId: String, val etiqueta: String, val motivo: String, val categoria: String)

fun parseBloqueos(raw: String): List<BloqueoButaca> {
    val arr = runCatching { JSONObject(raw).optJSONArray("blocks") }.getOrNull() ?: return emptyList()
    return (0 until arr.length()).mapNotNull { i ->
        val b = arr.optJSONObject(i) ?: return@mapNotNull null
        if (!b.isNull("releasedAt") && b.texto("releasedAt").isNotBlank()) return@mapNotNull null
        val id = b.texto("id").ifBlank { return@mapNotNull null }
        BloqueoButaca(
            id = id,
            asientoId = b.texto("seatId"),
            etiqueta = b.optJSONObject("seat")?.texto("label").orEmpty(),
            motivo = b.texto("reason"),
            categoria = b.texto("category"),
        )
    }
}

/** Categorías que acepta el API al bloquear («FRAUDE» no se ofrece en el teléfono: es de auditoría). */
enum class CategoriaBloqueo(val clave: String, val etiqueta: String) {
    CORTESIA("CORTESIA", "Cortesía"),
    PRODUCCION("PRODUCCION", "Producción"),
    INCIDENCIA("INCIDENCIA", "Incidencia"),
    TECNICO("TECNICO", "Técnico"),
    OTRO("OTRO", "Otro"),
}

/** El motivo del bloqueo pide 8 caracteres como mínimo (`assertReason`). */
object ReglasBloqueo {
    const val MOTIVO_MINIMO = 8
    fun motivoValido(texto: String): Boolean = texto.trim().length >= MOTIVO_MINIMO
}

/**
 * Datos del recinto nuevo (`POST admin/venues`, la misma forma que la web).
 * `aforo` solo es el aforo declarado; el del mapa sale del dibujo.
 */
class RecintoNuevo(val nombre: String, val ciudad: String, val estado: String, val direccion: String, val aforo: Int?) {
    fun aJson(): JSONObject = JSONObject().put("name", nombre.trim()).also {
        if (ciudad.isNotBlank()) it.put("city", ciudad.trim())
        if (estado.isNotBlank()) it.put("state", estado.trim())
        if (direccion.isNotBlank()) it.put("address", direccion.trim())
        if (aforo != null) it.put("totalCapacity", aforo)
    }
}

class RecintosApi(private val http: RecintosHttp) {

    suspend fun recintos(): List<Recinto> = parseRecintos(http.solicitar("GET", "admin/venues", reintentar503 = true))

    /**
     * `POST admin/venues`. El API de hoy NO trae esta ruta (la web también falla): un 404 o 405 se dice con claridad
     * en vez de «Cannot POST». Devuelve el id del recinto creado.
     */
    suspend fun crearRecinto(nuevo: RecintoNuevo): String {
        try {
            val raw = http.solicitar("POST", "admin/venues", nuevo.aJson())
            val j = JSONObject(raw)
            return j.texto("id").ifBlank { j.optJSONObject("venue")?.texto("id").orEmpty() }
                .ifBlank { throw ApiException(500, "El servidor creó el recinto pero no dijo cuál es. Actualiza la lista.") }
        } catch (e: ApiException) {
            if (e.code == 404 || e.code == 405) {
                throw ApiException(e.code, MENSAJE_CREAR_NO_DISPONIBLE, reason = "CREAR_RECINTO_NO_DISPONIBLE", body = e.body)
            }
            throw e
        }
    }

    /** El mapa guardado. Un recinto que todavía no tiene mapa vuelve como mapa vacío (el API crea el borrador al leerlo). */
    suspend fun cargarMapa(recintoId: String, progreso: RecintosHttp.Progreso? = null): MapaCargado =
        parseMapaCargado(http.solicitar("GET", "venues/$recintoId/layout", progreso = progreso, reintentar503 = true), recintoId)

    /** Guarda el mapa (`PUT venues/:id/layout`). No lee la respuesta (es el mapa completo otra vez); el flujo se pide aparte. */
    suspend fun guardarMapa(recintoId: String, mapa: MapaEditable, progreso: RecintosHttp.Progreso? = null) {
        http.solicitar("PUT", "venues/$recintoId/layout", JSONObject().put("mapData", mapa.aJson()), progreso = progreso, leerCuerpo = false)
    }

    /** Reemplaza el mapa guardado por una plantilla. GUARDA en el servidor. */
    suspend fun aplicarPlantilla(recintoId: String, plantilla: PlantillaMapa, aforo: Int, zonas: Int? = null, progreso: RecintosHttp.Progreso? = null): MapaCargado {
        val cuerpo = JSONObject().put("template", plantilla.clave).put("capacity", aforo)
        if (zonas != null) cuerpo.put("sectionCount", zonas)
        return parseMapaCargado(http.solicitar("POST", "venues/$recintoId/layout/from-template", cuerpo, progreso = progreso), recintoId)
    }

    /** «Describe la sala»: la IA entiende el texto y el motor dibuja. GUARDA en el servidor. */
    suspend fun describirSala(recintoId: String, texto: String, progreso: RecintosHttp.Progreso? = null): MapaCargado =
        parseMapaCargado(
            http.solicitar("POST", "venues/$recintoId/layout/suggest", JSONObject().put("prompt", texto.trim().take(1500)), progreso = progreso),
            recintoId,
        )

    /** «Desde un plano»: la IA lee la foto o el PDF y propone el mapa. NO guarda nada. Tarda de 15 a 40 s. */
    suspend fun leerPlano(recintoId: String, archivo: String, aforo: Int, notas: String): PropuestaPlano {
        val cuerpo = JSONObject().put("file", archivo).put("capacity", aforo)
        if (notas.isNotBlank()) cuerpo.put("notes", notas.trim().take(1500))
        return parsePropuestaPlano(http.solicitar("POST", "venues/$recintoId/layout/from-plan", cuerpo))
    }

    /** Chat con la IA (`ai-edit`): el pedido y el resumen del mapa en pantalla; devuelve operaciones sin aplicar. */
    suspend fun editarConIA(recintoId: String, mensaje: String, mapa: MapaEditable, historial: List<TurnoChat>): RespuestaIA {
        val turnos = JSONArray()
        historial.takeLast(8).forEach { turnos.put(JSONObject().put("role", if (it.delUsuario) "user" else "assistant").put("text", it.texto.take(800))) }
        val cuerpo = JSONObject().put("message", mensaje.trim().take(1500)).put("zones", MotorDeMapa.resumenJson(mapa)).put("history", turnos)
        return parseRespuestaIA(http.solicitar("POST", "venues/$recintoId/layout/ai-edit", cuerpo), mapa.zonas.size)
    }

    /* ── Flujo ── */

    suspend fun flujo(recintoId: String): FlujoMapa = parseFlujo(http.solicitar("GET", "venues/$recintoId/layout/workflow", reintentar503 = true))

    /** Enviar a revisión, publicar, volver a borrador o archivar. Devuelve el flujo ya actualizado. */
    suspend fun hacer(recintoId: String, paso: PasoFlujo): FlujoMapa {
        http.solicitar("POST", "venues/$recintoId/layout/${paso.ruta}", JSONObject(), leerCuerpo = false)
        return flujo(recintoId)
    }

    suspend fun restaurar(recintoId: String, version: VersionMapa): FlujoMapa {
        http.solicitar("POST", "venues/$recintoId/layout/rollback/${version.id}", JSONObject(), leerCuerpo = false)
        return flujo(recintoId)
    }

    /* ── Bloquear lugares de un evento ── */

    suspend fun eventosDelRecinto(recintoId: String): List<EventoDelRecinto> =
        parseEventosDelRecinto(http.solicitar("GET", "admin/events", reintentar503 = true), recintoId)

    suspend fun bloqueos(eventoId: String): List<BloqueoButaca> =
        parseBloqueos(http.solicitar("GET", "layouts/events/$eventoId/blocks", reintentar503 = true))

    suspend fun bloquear(layoutId: String, eventoId: String, asientos: List<String>, motivo: String, categoria: CategoriaBloqueo, etiqueta: String) {
        val cuerpo = JSONObject().put("eventId", eventoId).put("seatIds", JSONArray(asientos)).put("reason", motivo.trim()).put("category", categoria.clave)
        if (etiqueta.isNotBlank()) cuerpo.put("label", etiqueta.trim())
        http.solicitar("POST", "layouts/$layoutId/seats/block", cuerpo)
    }

    suspend fun liberar(layoutId: String, eventoId: String, bloqueos: List<String>, motivo: String, categoria: CategoriaBloqueo) {
        val cuerpo = JSONObject().put("eventId", eventoId).put("blockIds", JSONArray(bloqueos)).put("reason", motivo.trim()).put("category", categoria.clave)
        http.solicitar("POST", "layouts/$layoutId/seats/unblock", cuerpo)
    }

    companion object {
        const val MENSAJE_CREAR_NO_DISPONIBLE =
            "Crear recintos nuevos todavía no está disponible en el servidor. Pídele a quien administra el sistema que lo active."
    }
}

/** Un turno del chat con la IA. */
class TurnoChat(val delUsuario: Boolean, val texto: String)
