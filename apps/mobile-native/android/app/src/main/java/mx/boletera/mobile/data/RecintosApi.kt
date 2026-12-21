package mx.boletera.mobile.data

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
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

/**
 * `GET venues/:id/layout?view=light` (el mapa en `layout.mapData`, sin las filas duplicadas). Sin `view`, la misma forma pero con las
 * filas `layout.sections` (hasta ~7 MB): se descartan igual, así un servidor viejo también sirve.
 */
fun parseMapaCargado(raw: String, recintoId: String): MapaCargado = parseMapaCargado(JSONObject(raw), recintoId)

fun parseMapaCargado(j: JSONObject, recintoId: String): MapaCargado {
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
        val aforo = if (z.has("capacity") && !z.isNull("capacity")) z.optInt("capacity", 0) else 0
        lineaDeZona(nombre, z.optBoolean("seated", true), aforo)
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
class EventoDelRecinto(val id: String, val titulo: String, val empieza: String?, val estado: String, val zona: String? = null)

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
        // Su hora se dice en la zona del evento (la de su recinto si falta), no en la del teléfono.
        val zona = AdminFechaZona.idDelEvento(e.textoONulo("timezone"), e.optJSONObject("venue")?.textoONulo("timezone"))
        salida += EventoDelRecinto(id, e.texto("title").ifBlank { "Evento sin nombre" }, e.textoONulo("startsAt"), estado, zona)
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
 * Datos del recinto nuevo (`POST admin/venues {name, address, city, state, totalCapacity}`): el API pide los cinco
 * (`AdminService.createVenue`); país y zona horaria toman México por omisión. `aforo` solo es el aforo declarado (0 si no se sabe);
 * el de verdad sale del mapa.
 */
class RecintoNuevo(val nombre: String, val ciudad: String, val estado: String, val direccion: String, val aforo: Int = 0) {
    fun aJson(): JSONObject = JSONObject()
        .put("name", nombre.trim())
        .put("address", direccion.trim())
        .put("city", ciudad.trim())
        .put("state", estado.trim())
        .put("totalCapacity", aforo)
}

class RecintosApi(private val http: RecintosHttp) {

    /** Leer un JSON de varios MB no debe pasar en el hilo principal: congelaría la pantalla. */
    private suspend fun <T> analizar(bloque: () -> T): T = withContext(Dispatchers.Default) { bloque() }

    suspend fun recintos(): List<Recinto> = parseRecintos(http.solicitar("GET", "admin/venues", reintentar503 = true))

    /**
     * `POST admin/venues` (existe desde ca77faee, 20-12-2026). Un servidor anterior contesta 404 o 405: se dice con claridad
     * en vez de «Cannot POST». Devuelve el id del recinto creado.
     */
    suspend fun crearRecinto(nuevo: RecintoNuevo): String {
        try {
            return parseRecintoCreado(http.solicitar("POST", "admin/venues", nuevo.aJson()))
        } catch (e: ApiException) {
            if (e.code == 404 || e.code == 405) {
                throw ApiException(e.code, MENSAJE_CREAR_NO_DISPONIBLE, reason = "CREAR_RECINTO_NO_DISPONIBLE", body = e.body)
            }
            throw e
        }
    }

    /**
     * El mapa guardado, para editarlo (`?view=light`: sin las filas duplicadas, la mitad de peso). Un recinto que todavía no tiene
     * mapa vuelve como mapa vacío (el API crea el borrador al leerlo).
     */
    suspend fun cargarMapa(recintoId: String, progreso: RecintosHttp.Progreso? = null): MapaCargado =
        http.solicitar("GET", "venues/$recintoId/layout?view=light", progreso = progreso, reintentar503 = true).let { raw -> analizar { parseMapaCargado(raw, recintoId) } }

    /**
     * Solo para la miniatura (`?view=summary`): sin butacas, unos KB. Un servidor viejo que ignora `view` manda todo el mapa:
     * entonces vuelve la capa completa y quien llama lo sabe.
     */
    suspend fun cargarResumen(recintoId: String): CapaResumen =
        http.solicitar("GET", "venues/$recintoId/layout?view=summary", reintentar503 = true).let { raw -> analizar { parseCapaResumen(raw, recintoId) } }

    /**
     * Guarda el mapa (`PUT venues/:id/layout?view=summary`: responde corto, sin el mapa de vuelta). Devuelve la capa guardada
     * (id del layout, versión, estado) o `null` si el servidor no la dijo; el flujo se pide aparte.
     */
    suspend fun guardarMapa(recintoId: String, mapa: MapaEditable, progreso: RecintosHttp.Progreso? = null): MapaCargado? {
        val raw = http.solicitar("PUT", "venues/$recintoId/layout?view=summary", JSONObject().put("mapData", mapa.aJson()), progreso = progreso)
        return analizar { parseCapaGuardada(raw, recintoId, mapa) }
    }

    /**
     * Una plantilla en VISTA PREVIA (`dryRun`): el mapa propuesto sin guardar; se guarda al confirmar con [guardarMapa].
     * Un servidor sin `dryRun` la guarda de una vez y lo dice con [ResultadoMapaNuevo.Guardado].
     */
    suspend fun aplicarPlantilla(recintoId: String, plantilla: PlantillaMapa, aforo: Int, zonas: Int? = null, progreso: RecintosHttp.Progreso? = null): ResultadoMapaNuevo {
        val cuerpo = JSONObject().put("template", plantilla.clave).put("capacity", aforo).put("dryRun", true)
        if (zonas != null) cuerpo.put("sectionCount", zonas)
        val raw = http.solicitar("POST", "venues/$recintoId/layout/from-template", cuerpo, progreso = progreso)
        return analizar { parseMapaNuevo(raw, recintoId) }
    }

    /** «Describe la sala»: la IA entiende el texto y el motor dibuja, en VISTA PREVIA (`dryRun`, como [aplicarPlantilla]). */
    suspend fun describirSala(recintoId: String, texto: String, progreso: RecintosHttp.Progreso? = null): ResultadoMapaNuevo {
        val cuerpo = JSONObject().put("prompt", texto.trim().take(1500)).put("dryRun", true)
        val raw = http.solicitar("POST", "venues/$recintoId/layout/suggest", cuerpo, progreso = progreso)
        return analizar { parseMapaNuevo(raw, recintoId) }
    }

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
