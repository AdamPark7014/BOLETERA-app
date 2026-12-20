package mx.boletera.mobile.data

import org.json.JSONObject
import kotlin.math.max
import kotlin.math.min

/*
 * Lo que el API devuelve en versión corta (commit ca77faee, 20-12-2026) y las reglas puras de recintos que dependen de ello:
 *  - `GET venues/:id/layout?view=summary`: sin butacas; por zona su aforo y su caja (para una miniatura). Pesa unos KB, no 7 MB.
 *  - `PUT venues/:id/layout?view=summary`: responde corto (sin el mapa de vuelta).
 *  - `from-template` y `suggest` con `dryRun:true`: devuelven `{dryRun, venue, mapData, summary}` SIN guardar.
 *  - `POST admin/venues`: crea el recinto.
 * Los parsers son funciones sueltas para probarlos en la JVM sin red.
 */

/** La caja que ocupan las butacas de una zona, en el espacio del mapa. */
class CajaMapa(val minX: Double, val minY: Double, val maxX: Double, val maxY: Double) {
    val ancho: Double get() = maxX - minX
    val alto: Double get() = maxY - minY

    /** Las cuatro esquinas, con un grosor mínimo: una sola fila de butacas tiene alto cero y no se vería. */
    fun esquinas(grosorMinimo: Double = GROSOR_MINIMO): List<Punto> {
        val dx = max(0.0, grosorMinimo - ancho) / 2
        val dy = max(0.0, grosorMinimo - alto) / 2
        return listOf(
            Punto(minX - dx, minY - dy), Punto(maxX + dx, minY - dy), Punto(maxX + dx, maxY + dy), Punto(minX - dx, maxY + dy),
        )
    }

    companion object {
        const val GROSOR_MINIMO = 10.0
    }
}

/**
 * Una zona del resumen: lo justo para una miniatura y para decir qué trae un mapa propuesto.
 * `forma` es su contorno (`shape.points`): el dibujado a mano o, si no hay, el casco convexo de sus butacas (a7946254).
 * `fuenteForma` dice cuál es: «authored», «hull» o `null` (sin contorno; entonces solo queda la `caja`, de respaldo).
 */
class ZonaDeResumen(
    val id: String,
    val nombre: String,
    val color: String,
    val aforo: Int,
    val conButacas: Boolean,
    val nivelPrecio: Int?,
    val caja: CajaMapa?,
    val forma: List<Punto>,
    val fuenteForma: String? = null,
) {
    /** El contorno con el que se dibuja: el `shape` cuando viene (3 puntos o más) y, solo de respaldo, la caja de las butacas. */
    val contorno: List<Punto>
        get() = when {
            forma.size >= 3 -> forma
            caja != null -> caja.esquinas()
            else -> emptyList()
        }
}

/** Área de un polígono (fórmula de la lazada), siempre positiva: para dibujar primero lo más grande. */
internal fun areaDePoligono(p: List<Punto>): Double {
    if (p.size < 3) return 0.0
    var suma = 0.0
    for (i in p.indices) {
        val a = p[i]
        val b = p[(i + 1) % p.size]
        suma += a.x * b.y - b.x * a.y
    }
    return kotlin.math.abs(suma) / 2.0
}

/** El mapa resumido (`summary`): zonas, escenario y totales. Sin butacas. */
class ResumenMapa(val zonas: List<ZonaDeResumen>, val escenario: List<Punto>, val capacidad: Int, val butacas: Int) {
    companion object {
        /** El mismo resumen sacado de un mapa ya en memoria (por si el servidor no mandó `summary`). */
        fun de(mapa: MapaEditable): ResumenMapa {
            val zonas = mapa.zonas.map { z ->
                ZonaDeResumen(z.id, z.nombre, z.color, z.capacidad, z.conButacas, z.nivelPrecio, caja = null, forma = z.forma)
            }
            return ResumenMapa(zonas, emptyList(), zonas.sumOf { it.aforo }, mapa.zonas.sumOf { it.asientos.size })
        }
    }
}

private fun rectanguloDeEscenario(s: JSONObject?): List<Punto> {
    if (s == null) return emptyList()
    val x = s.optDouble("x")
    val y = s.optDouble("y")
    val w = s.optDouble("width")
    val d = if (s.has("depth") && !s.isNull("depth")) s.optDouble("depth", 20.0) else 20.0
    if (!(w > 0) || x.isNaN() || y.isNaN()) return emptyList()
    return listOf(Punto(x, y), Punto(x + w, y), Punto(x + w, y + d), Punto(x, y + d))
}

private fun JSONObject.numeroONulo(clave: String): Double? =
    if (has(clave) && !isNull(clave)) optDouble(clave).takeIf { !it.isNaN() } else null

/** Lee el objeto `summary` (el de `layout.summary` o el de la vista previa). */
fun parseResumenMapa(summary: JSONObject): ResumenMapa {
    val arr = summary.optJSONArray("sections")
    val zonas = ArrayList<ZonaDeResumen>()
    if (arr != null) {
        for (i in 0 until arr.length()) {
            val s = arr.optJSONObject(i) ?: continue
            val b = s.optJSONObject("box")
            val caja = if (b != null) {
                val x0 = b.numeroONulo("minX"); val y0 = b.numeroONulo("minY"); val x1 = b.numeroONulo("maxX"); val y1 = b.numeroONulo("maxY")
                if (x0 != null && y0 != null && x1 != null && y1 != null) CajaMapa(min(x0, x1), min(y0, y1), max(x0, x1), max(y0, y1)) else null
            } else {
                null
            }
            val pts = s.optJSONObject("shape")?.optJSONArray("points")
            val forma = if (pts == null) {
                emptyList()
            } else {
                (0 until pts.length()).mapNotNull { k ->
                    val p = pts.optJSONArray(k) ?: return@mapNotNull null
                    if (p.length() < 2) null else Punto(p.optDouble(0), p.optDouble(1))
                }
            }
            val rango = s.numeroONulo("priceRank")?.toInt()?.takeIf { it > 0 }
            zonas += ZonaDeResumen(
                id = s.texto("id"),
                nombre = s.texto("name"),
                color = s.texto("color"),
                aforo = s.optInt("capacity", 0),
                conButacas = !s.optBoolean("generalAdmission", false) && s.optInt("seatCount", 0) > 0,
                nivelPrecio = rango,
                caja = caja,
                forma = forma,
                fuenteForma = s.textoONulo("shapeSource"),
            )
        }
    }
    val capacidad = if (summary.has("capacity") && !summary.isNull("capacity")) summary.optInt("capacity", 0) else zonas.sumOf { it.aforo }
    val butacas = if (summary.has("seatCount") && !summary.isNull("seatCount")) summary.optInt("seatCount", 0) else 0
    return ResumenMapa(zonas, rectanguloDeEscenario(summary.optJSONObject("stage")), capacidad, butacas)
}

/** Una línea por zona, para decir qué trae un mapa propuesto: «Platea · con butacas · 400 lugares · nivel 2». */
fun lineaDeZona(nombre: String, conButacas: Boolean, aforo: Int, nivelPrecio: Int? = null): String {
    val tipo = if (conButacas) "con butacas" else "de pie"
    val base = when {
        aforo <= 0 -> "$nombre · $tipo"
        aforo == 1 -> "$nombre · $tipo · 1 lugar"
        else -> "$nombre · $tipo · ${FormatoEquipo.entero(aforo)} lugares"
    }
    return if (nivelPrecio != null) "$base · nivel $nivelPrecio" else base
}

fun ResumenMapa.lineas(): List<String> = zonas.filter { it.nombre.isNotBlank() }.map { lineaDeZona(it.nombre, it.conButacas, it.aforo, it.nivelPrecio) }

/* ── Miniatura desde el resumen ── */

/**
 * La silueta de un resumen: el contorno de cada zona (`shape`: el dibujado o el casco de sus butacas) y, solo si el servidor no lo
 * trae (anterior a a7946254, o una zona de menos de 3 butacas), la caja de sus butacas. Se dibujan primero las zonas de más área
 * para que las chicas queden encima y se vean.
 */
fun Silueta.Companion.deResumen(resumen: ResumenMapa): Silueta {
    val zonas = resumen.zonas
        .mapNotNull { z ->
            val contorno = z.contorno
            if (contorno.isEmpty()) return@mapNotNull null
            areaDePoligono(contorno) to ZonaSilueta(z.color, contorno)
        }
        .sortedByDescending { it.first }
        .map { it.second }
    val todos = zonas.flatMap { it.contorno } + resumen.escenario
    if (todos.isEmpty()) return Silueta(emptyList(), emptyList(), 0.0, 0.0, 400.0, 300.0)
    val minX = todos.minOf { it.x }
    val minY = todos.minOf { it.y }
    return Silueta(zonas, resumen.escenario, minX, minY, max(todos.maxOf { it.x } - minX, 1.0), max(todos.maxOf { it.y } - minY, 1.0))
}

/** La respuesta de `GET layout?view=summary`: lo ligero, o (servidor viejo, sin `summary`) la capa completa. */
sealed interface CapaResumen {
    class Ligera(val resumen: ResumenMapa) : CapaResumen
    class Completa(val capa: MapaCargado) : CapaResumen
}

fun parseCapaResumen(raw: String, recintoId: String): CapaResumen {
    val j = JSONObject(raw)
    val resumen = (j.optJSONObject("layout") ?: j).optJSONObject("summary")
    return if (resumen != null) CapaResumen.Ligera(parseResumenMapa(resumen)) else CapaResumen.Completa(parseMapaCargado(j, recintoId))
}

/* ── Mapa nuevo en vista previa (dryRun) ── */

/**
 * Lo que contesta `from-template` / `suggest`: con `dryRun` el mapa propuesto SIN guardar; un servidor viejo ignora `dryRun` y guarda
 * (entonces llega la capa completa y no hay nada que confirmar).
 */
sealed interface ResultadoMapaNuevo {
    class Vista(val mapa: MapaEditable, val resumen: ResumenMapa) : ResultadoMapaNuevo
    class Guardado(val capa: MapaCargado) : ResultadoMapaNuevo
}

fun parseMapaNuevo(raw: String, recintoId: String): ResultadoMapaNuevo {
    val j = JSONObject(raw)
    if (!j.optBoolean("dryRun", false)) return ResultadoMapaNuevo.Guardado(parseMapaCargado(j, recintoId))
    val mapData = j.optJSONObject("mapData")
    val mapa = if (mapData != null) MapaEditable.desdeJson(mapData) else null
    if (mapa == null || mapa.vacio) {
        throw ApiException(422, "No pudimos armar un mapa con eso. Cuéntanos un poco más de la sala o prueba con una plantilla.")
    }
    val resumen = j.optJSONObject("summary")?.let { parseResumenMapa(it) } ?: ResumenMapa.de(mapa)
    return ResultadoMapaNuevo.Vista(mapa, resumen)
}

/* ── Guardar ── */

/**
 * La capa que contesta `PUT layout?view=summary` (sin mapa): el id del layout, la versión y el estado, con el mapa que se mandó.
 * `null` si la respuesta no trae lo necesario: guardar ya salió bien y eso no debe verse como falla.
 */
fun parseCapaGuardada(raw: String, recintoId: String, mapa: MapaEditable): MapaCargado? = runCatching {
    if (raw.isBlank()) return null
    val j = JSONObject(raw)
    val layout = j.optJSONObject("layout") ?: return null
    val id = layout.texto("id")
    if (id.isBlank()) return null
    MapaCargado(
        recintoId = recintoId,
        recintoNombre = j.optJSONObject("venue")?.texto("name").orEmpty(),
        layoutId = id,
        version = layout.optInt("version", 1),
        estado = EstadoMapa.de(layout.textoONulo("publishStatus")) ?: EstadoMapa.BORRADOR,
        ventasBloqueadas = layout.optBoolean("salesLocked", false),
        boletosVendidos = layout.optInt("soldTicketCount", 0),
        eventosVinculados = layout.optInt("linkedEventCount", 0),
        actualizado = layout.textoONulo("updatedAt"),
        mapa = mapa,
    )
}.getOrNull()

/* ── Alta de recinto ── */

/** El id del recinto recién creado (`POST admin/venues` devuelve el recinto; por si viniera envuelto, también `venue.id`). */
fun parseRecintoCreado(raw: String): String {
    val j = runCatching { JSONObject(raw) }.getOrNull()
    val id = j?.texto("id").orEmpty().ifBlank { j?.optJSONObject("venue")?.texto("id").orEmpty() }
    if (id.isBlank()) throw ApiException(500, "El servidor creó el recinto pero no dijo cuál es. Actualiza la lista.")
    return id
}

/** Lo que falta o está mal en el formulario de «Nuevo recinto». Cada campo trae su frase o `null` si está bien. */
class ErroresRecinto(val nombre: String?, val direccion: String?, val ciudad: String?, val estado: String?, val aforo: String?) {
    val hayErrores: Boolean get() = nombre != null || direccion != null || ciudad != null || estado != null || aforo != null
}

/** Las mismas reglas que iOS y el API (`createVenue`): nombre, dirección, ciudad y estado son obligatorios; el aforo es opcional (0). */
object ReglasRecinto {
    fun validar(nombre: String, direccion: String, ciudad: String, estado: String, aforo: String): ErroresRecinto = ErroresRecinto(
        nombre = if (nombre.trim().length < 2) "Escribe el nombre del recinto." else null,
        direccion = if (direccion.isBlank()) "Escribe la dirección: calle y número." else null,
        ciudad = if (ciudad.isBlank()) "Escribe la ciudad." else null,
        estado = if (estado.isBlank()) "Escribe el estado." else null,
        aforo = if (leerAforo(aforo) == null) "El aforo va de 0 a ${FormatoEquipo.entero(LimitesAforo.MAXIMO)}." else null,
    )

    /** El aforo escrito: vacío es 0; si no es un número entre 0 y el máximo, `null`. */
    fun leerAforo(texto: String): Int? {
        val digitos = texto.filter { it.isDigit() }
        if (digitos.isEmpty()) return if (texto.isBlank()) 0 else null
        return digitos.toIntOrNull()?.takeIf { it in 0..LimitesAforo.MAXIMO }
    }
}
