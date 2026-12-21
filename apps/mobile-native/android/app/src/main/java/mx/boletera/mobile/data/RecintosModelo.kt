package mx.boletera.mobile.data

import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone

/*
 * Recintos y mapas desde la app (M-RECINTOS, 20-12-2026). Todo lo que aquí hay es lectura de las respuestas del API y reglas
 * puras (sin Android) para probarlas en la JVM; iOS lleva los mismos nombres y textos.
 *
 * Formas leídas del servicio real:
 *  - GET venues/:id/layout/workflow → venue-layout.service.ts `getWorkflow()`
 *  - GET admin/venues                → admin.service.ts `listVenues()` (recinto + `layouts[0]` activo + `_count`)
 */

/** Estado de publicación del mapa (`LayoutPublishStatus`): Borrador → Revisión → Publicado → Archivo. */
enum class EstadoMapa(val clave: String, val etiqueta: String) {
    BORRADOR("DRAFT", "Borrador"),
    REVISION("IN_REVIEW", "En revisión"),
    PUBLICADO("PUBLISHED", "Publicado"),
    ARCHIVO("ARCHIVED", "Archivo");

    companion object {
        fun de(clave: String?): EstadoMapa? = entries.firstOrNull { it.clave.equals(clave?.trim(), ignoreCase = true) }
    }
}

/** Un recinto de la lista del admin. `zonas == 0` es un recinto sin mapa todavía. */
data class Recinto(
    val id: String,
    val nombre: String,
    val slug: String,
    val ciudad: String,
    /** Aforo declarado del recinto (`totalCapacity`); el del mapa se lee al abrirlo. */
    val aforo: Int,
    val eventos: Int,
    val zonas: Int,
    val estadoMapa: EstadoMapa?,
    val version: Int?,
    /** Instante ISO de la última edición del mapa activo; sirve para saber si la miniatura guardada sigue vigente. */
    val actualizado: String?,
) {
    val tieneMapa: Boolean get() = zonas > 0

    /** Clave de la miniatura guardada: cambia cuando el mapa cambia. */
    val claveMiniatura: String get() = "$id|${version ?: 0}|${actualizado.orEmpty()}|$zonas"
}

/** Lee `GET admin/venues`: ordenado por nombre, tal como llega. Un renglón sin id se descarta. */
fun parseRecintos(raw: String): List<Recinto> {
    val arr = runCatching { JSONArray(raw) }.getOrNull() ?: return emptyList()
    val out = ArrayList<Recinto>(arr.length())
    for (i in 0 until arr.length()) {
        val o = arr.optJSONObject(i) ?: continue
        val id = o.texto("id")
        if (id.isBlank()) continue
        val layout = o.optJSONArray("layouts")?.optJSONObject(0)
        val aforo = when {
            o.has("totalCapacity") && !o.isNull("totalCapacity") -> o.optInt("totalCapacity", 0)
            else -> o.optInt("capacity", 0)
        }
        out += Recinto(
            id = id,
            nombre = o.texto("name").ifBlank { "Recinto sin nombre" },
            slug = o.texto("slug"),
            ciudad = o.texto("city").trim(),
            aforo = aforo.coerceAtLeast(0),
            eventos = o.optJSONObject("_count")?.optInt("events", 0) ?: 0,
            zonas = layout?.optJSONObject("_count")?.optInt("sections", 0) ?: 0,
            estadoMapa = EstadoMapa.de(layout?.textoONulo("publishStatus")),
            version = layout?.takeIf { it.has("version") && !it.isNull("version") }?.optInt("version"),
            actualizado = layout?.textoONulo("updatedAt"),
        )
    }
    return out
}

/** Filtra por nombre o ciudad, sin acentos ni mayúsculas. Vacío = todos. */
fun filtrarRecintos(todos: List<Recinto>, consulta: String): List<Recinto> {
    val q = sinAcentosRecintos(consulta).trim()
    if (q.isEmpty()) return todos
    return todos.filter { sinAcentosRecintos(it.nombre).contains(q) || sinAcentosRecintos(it.ciudad).contains(q) }
}

/** Texto de un campo del JSON, o null si falta, es `null` o está en blanco (`optString` devolvería «null»). */
internal fun JSONObject.texto(clave: String): String = textoONulo(clave).orEmpty()

internal fun JSONObject.textoONulo(clave: String): String? = if (isNull(clave)) null else optString(clave, "").trim().ifBlank { null }

private fun sinAcentosRecintos(texto: String): String =
    java.text.Normalizer.normalize(texto, java.text.Normalizer.Form.NFD).replace(Regex("\\p{M}+"), "").lowercase(Locale.ROOT)

/* ── Flujo de publicación ── */

class VersionMapa(
    val id: String,
    val version: Int,
    val estado: EstadoMapa?,
    val etiqueta: String?,
    val creada: String?,
)

/** `GET venues/:id/layout/workflow`: dónde va el mapa en Borrador → Revisión → Publicado → Archivo y su historial. */
class FlujoMapa(
    val layoutId: String,
    val version: Int,
    val estado: EstadoMapa,
    val publicado: String?,
    val enRevisionDesde: String?,
    /** Hay boletos vendidos de eventos que usan este mapa: no se archiva ni se restaura una versión. */
    val ventasBloqueadas: Boolean,
    val boletosVendidos: Int,
    val eventosVinculados: Int,
    val versiones: List<VersionMapa>,
)

fun parseFlujo(raw: String): FlujoMapa {
    val o = JSONObject(raw)
    val snaps = o.optJSONArray("snapshots") ?: JSONArray()
    val versiones = (0 until snaps.length()).mapNotNull { i ->
        val s = snaps.optJSONObject(i) ?: return@mapNotNull null
        val id = s.texto("id").ifBlank { return@mapNotNull null }
        VersionMapa(
            id = id,
            version = s.optInt("version", 0),
            estado = EstadoMapa.de(s.optString("publishStatus")),
            etiqueta = s.textoONulo("label"),
            creada = s.textoONulo("createdAt"),
        )
    }
    return FlujoMapa(
        layoutId = o.texto("layoutId"),
        version = o.optInt("version", 1),
        estado = EstadoMapa.de(o.optString("publishStatus")) ?: EstadoMapa.BORRADOR,
        publicado = o.textoONulo("publishedAt"),
        enRevisionDesde = o.textoONulo("reviewSubmittedAt"),
        ventasBloqueadas = o.optBoolean("salesLocked", false),
        boletosVendidos = o.optInt("soldTicketCount", 0),
        eventosVinculados = o.optInt("linkedEventCount", 0),
        versiones = versiones,
    )
}

/** Los cuatro pasos del flujo. «Restaurar una versión» va aparte (`ReglasFlujo.puedeRestaurar`). */
enum class PasoFlujo(val ruta: String) {
    ENVIAR_A_REVISION("submit-review"),
    PUBLICAR("publish-map"),
    VOLVER_A_BORRADOR("revert-draft"),
    ARCHIVAR("archive"),
}

/** Lo que la hoja de confirmación dice antes de un paso. `irreversible` pide el botón rojo. */
class ConfirmacionFlujo(val titulo: String, val mensaje: String, val textoAccion: String, val irreversible: Boolean)

object ReglasFlujo {
    /**
     * Pasos que el API deja dar desde cada estado (iguales a los de la web, `LayoutPublishPanel`):
     * Borrador → enviar a revisión · Revisión → publicar o volver a borrador · Publicado → archivar (sin ventas vinculadas).
     */
    fun pasos(f: FlujoMapa): List<PasoFlujo> = when (f.estado) {
        EstadoMapa.BORRADOR -> listOf(PasoFlujo.ENVIAR_A_REVISION)
        EstadoMapa.REVISION -> listOf(PasoFlujo.PUBLICAR, PasoFlujo.VOLVER_A_BORRADOR)
        EstadoMapa.PUBLICADO -> if (f.ventasBloqueadas) emptyList() else listOf(PasoFlujo.ARCHIVAR)
        EstadoMapa.ARCHIVO -> emptyList()
    }

    fun textoDelBoton(p: PasoFlujo): String = when (p) {
        PasoFlujo.ENVIAR_A_REVISION -> "Enviar a revisión"
        PasoFlujo.PUBLICAR -> "Publicar mapa"
        PasoFlujo.VOLVER_A_BORRADOR -> "Volver a borrador"
        PasoFlujo.ARCHIVAR -> "Archivar"
    }

    /** Restaurar una versión reemplaza el mapa: no con boletos vendidos de eventos que lo usan (el API responde 403). */
    fun puedeRestaurar(f: FlujoMapa): Boolean = !f.ventasBloqueadas && f.versiones.isNotEmpty()

    /** Una línea que explica por qué no hay más botones, o null si no falta explicar nada. */
    fun explicacion(f: FlujoMapa): String? = when {
        f.estado == EstadoMapa.PUBLICADO && f.ventasBloqueadas ->
            "No se puede archivar ni restaurar: hay ${FormatoEquipo.boletos(f.boletosVendidos)} vendidos en ${eventosTexto(f.eventosVinculados)} que usan este mapa."
        f.estado == EstadoMapa.ARCHIVO -> "Este mapa está archivado. Restaura una versión del historial o crea uno nuevo."
        f.estado == EstadoMapa.REVISION -> "Está esperando revisión. Publícalo cuando esté listo o vuelve a borrador para seguir editando."
        else -> null
    }

    /** `v3 · Borrador`, y con ventas `v3 · Publicado · Ventas activas`. */
    fun resumen(f: FlujoMapa): String =
        listOfNotNull("v${f.version}", f.estado.etiqueta, if (f.ventasBloqueadas) "Ventas activas" else null).joinToString(" · ")

    fun confirmacion(p: PasoFlujo, f: FlujoMapa, hayCambiosSinGuardar: Boolean): ConfirmacionFlujo = when (p) {
        PasoFlujo.ENVIAR_A_REVISION -> ConfirmacionFlujo(
            "¿Enviar el mapa a revisión?",
            "Se revisa la geometría del mapa y queda en revisión. Podrás volver a borrador si necesitas cambiarlo." +
                if (hayCambiosSinGuardar) " Antes se guardan tus cambios." else "",
            "Enviar a revisión",
            irreversible = false,
        )
        PasoFlujo.PUBLICAR -> ConfirmacionFlujo(
            "¿Publicar este mapa?",
            "Los eventos podrán usar este mapa y se guarda una versión que se puede restaurar" +
                (if (f.ventasBloqueadas) "" else " mientras no haya ventas") + ". Si el mapa tiene errores de geometría, el servidor no lo publica.",
            "Publicar mapa",
            irreversible = true,
        )
        PasoFlujo.VOLVER_A_BORRADOR -> ConfirmacionFlujo(
            "¿Volver a borrador?",
            "El mapa deja de estar en revisión y se puede editar de nuevo.",
            "Volver a borrador",
            irreversible = false,
        )
        PasoFlujo.ARCHIVAR -> ConfirmacionFlujo(
            "¿Archivar este mapa?",
            "Deja de usarse para eventos nuevos. Solo puedes archivarlo si no hay boletos vendidos con él; para recuperarlo restauras una versión del historial.",
            "Archivar",
            irreversible = true,
        )
    }

    fun confirmacionRestaurar(v: VersionMapa): ConfirmacionFlujo = ConfirmacionFlujo(
        "¿Restaurar la versión ${v.version}?",
        "El mapa de hoy se guarda en el historial («Antes de rollback») y el recinto queda con esta versión como borrador.",
        "Restaurar versión ${v.version}",
        irreversible = true,
    )

    private fun eventosTexto(n: Int): String = if (n == 1) "1 evento" else "$n eventos"
}

/** «20 dic 2026 · 15:40» (24 h) en hora de México; null si no hay fecha. */
fun fechaDeVersion(iso: String?): String? {
    val ms = FormatoEquipo.parseInstante(iso) ?: return null
    val zona = TimeZone.getTimeZone("America/Mexico_City")
    val f = SimpleDateFormat("d MMM yyyy", Locale.forLanguageTag("es-MX")).also { it.timeZone = zona }
    return f.format(ms).replace(".", "") + " · " + FormatoEquipo.horaMx24(ms)
}

/** «14 mar 2027 · 21:00 · Hora de Cancún»: la hora de un evento en la zona del evento; la nota solo si no es la de Ciudad de México. */
fun fechaDeEventoDelRecinto(iso: String?, zonaDelEvento: String?): String? {
    val ms = FormatoEquipo.parseInstante(iso) ?: return null
    val id = AdminFechaZona.idDelEvento(zonaDelEvento, null)
    val f = SimpleDateFormat("d MMM yyyy", Locale.forLanguageTag("es-MX")).also { it.timeZone = TimeZone.getTimeZone(id) }
    val base = f.format(ms).replace(".", "") + " · " + ZonaDelEvento.hora24(ms, id)
    return AdminFechaZona.nota(id, ms)?.let { "$base · $it" } ?: base
}

/* ── Plantillas del motor (from-template) ── */

/** Las cuatro plantillas que el API sabe armar. La clave es la que espera `from-template`. */
enum class PlantillaMapa(
    val clave: String,
    val nombre: String,
    val detalle: String,
    val aforoSugerido: Int,
) {
    ARENA("arena", "Arena", "Grada alrededor de una pista", 5_000),
    TEATRO("theater", "Teatro", "Platea, balcones y palcos", 800),
    ESTADIO("stadium", "Estadio", "Cancha al centro y gradas", 20_000),
    FESTIVAL("festival", "Festival", "Pista de pie y zonas VIP", 3_000),
}

/** Aforo que el API acepta para una plantilla (`proposeFromPlan` pide 20 a 120,000; las plantillas, lo mismo). */
object LimitesAforo {
    const val MINIMO = 20
    const val MAXIMO = 120_000

    /** Lee lo escrito («1,500», «1500», «1 500») y devuelve el aforo válido o null. */
    fun leer(texto: String): Int? {
        val n = texto.filter { it.isDigit() }.toIntOrNull() ?: return null
        return n.takeIf { it in MINIMO..MAXIMO }
    }

    fun mensaje(): String = "Escribe un aforo de ${FormatoEquipo.entero(MINIMO)} a ${FormatoEquipo.entero(MAXIMO)} lugares."
}
