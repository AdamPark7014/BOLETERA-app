package mx.boletera.mobile.data

import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min

/*
 * Mapa del recinto del comprador (capataz §2o).
 *
 * Lo que el API ya manda en la ficha del evento (`GET discovery/events/{slug}` → `seatMap.snapshotData`):
 * escenario o cancha (`venue.stage`), niveles (`venue.levels`), secciones con su color y, si el recinto es de
 * asientos numerados, cada asiento con su `x`, `y`, fila y etiqueta. Las secciones de pista (sin asientos)
 * traen `shape.points`. Lo que NO manda es un polígono por sección con asientos: aquí se deriva de los
 * asientos (contorno por filas; casco convexo si las filas no sirven), igual que la web (`section-shapes.ts`).
 * La zona se une con la oferta por `section.slug == offer.zone`.
 *
 * Todo es matemática sin Android para probarla en la JVM. Los arreglos planos (FloatArray, Array<String>) evitan
 * un objeto por asiento: un recinto grande trae 17,600 asientos.
 */

/** `nombre` es lo que se escribe en el plano; `conArticulo`, lo que oye el lector de pantalla. */
enum class TipoEscenario(val nombre: String, val conArticulo: String) {
    ESCENARIO("Escenario", "El escenario"),
    CANCHA("Cancha", "La cancha"),

    /** Pista de tierra (`kind: field` con `surface: dirt`): rodeo, palenque o motocross. Sin líneas de cancha. */
    PISTA("Pista", "La pista"),
    ;

    /** Se ve desde todos los lados: no hay un frente que marcar. */
    val sinFrente: Boolean get() = this != ESCENARIO

    companion object {
        fun de(clase: String, superficie: String): TipoEscenario = when {
            !clase.equals("field", ignoreCase = true) -> ESCENARIO
            superficie.equals("dirt", ignoreCase = true) -> PISTA
            else -> CANCHA
        }
    }
}

class EscenarioMapa(val x: Float, val y: Float, val ancho: Float, val fondo: Float, val tipo: TipoEscenario) {
    val cx: Float get() = x + ancho / 2f
    val cy: Float get() = y + fondo / 2f
}

class NivelMapa(val id: String, val nombre: String, val orden: Int)

/**
 * Dónde va el letrero de una fila («A», «B»…): junto al primer asiento, hacia afuera. `x, y` es la posición de siempre (un paso
 * más allá del asiento); `ax, ay` es el primer asiento y `ux, uy` la dirección hacia afuera (unitaria), para que la pintura
 * pegue la letra a su fila a cualquier zoom, midiendo en pantalla (MAPA-A4-14).
 */
class FilaMapa(
    val etiqueta: String,
    val x: Float,
    val y: Float,
    val ax: Float = x,
    val ay: Float = y,
    val ux: Float = 0f,
    val uy: Float = 0f,
)

class AsientosMapa(
    val ids: Array<String>,
    val xs: FloatArray,
    val ys: FloatArray,
    val filas: Array<String>,
    val numeros: Array<String>,
    /** Número de palco (metadata.box) o 0 si no es palco. */
    val palcos: IntArray,
    val restringido: BooleanArray,
    val letrerosDeFila: List<FilaMapa>,
    /** Lugar marcado como accesible (`metadata.accessible`, o tier accessible/pmr/wheelchair): lo pide «Necesito un lugar accesible». */
    val accesible: BooleanArray = BooleanArray(0),
) {
    val cantidad: Int get() = ids.size

    fun esAccesible(i: Int): Boolean = i in accesible.indices && accesible[i]

    /** Los lugares accesibles que hoy están libres: los que se ofrecen en «Necesito un lugar accesible». Sin estados leídos, ninguno. */
    fun indicesAccesiblesLibres(estados: Map<String, EstadoAsiento>): List<Int> =
        ids.indices.filter { esAccesible(it) && estados[ids[it]] == EstadoAsiento.DISPONIBLE }
    /** «Fila A · Asiento 12» o «Palco 3 · Fila A · Asiento 2»: lo que se lee al tocar un asiento. */
    fun descripcion(i: Int): String = descripcionDeAsiento(palcos[i], filas[i], numeros[i])
}

fun descripcionDeAsiento(palco: Int, fila: String, numero: String): String =
    listOfNotNull(
        palco.takeIf { it > 0 }?.let { "Palco $it" },
        fila.takeIf { it.isNotBlank() }?.let { "Fila $it" },
        numero.takeIf { it.isNotBlank() }?.let { "Asiento $it" },
    ).joinToString(" · ")

class LimitesMapa(val minX: Float, val minY: Float, val maxX: Float, val maxY: Float) {
    val ancho: Float get() = maxX - minX
    val alto: Float get() = maxY - minY
    val cx: Float get() = (minX + maxX) / 2f
    val cy: Float get() = (minY + maxY) / 2f
}

class SeccionMapa(
    val id: String,
    /** Es la `zone` de la oferta: con ella se une la zona del mapa con su precio y su disponibilidad. */
    val slug: String,
    val nombre: String,
    val nivelId: String?,
    /** Orden del nivel (0 = el más bajo): los niveles altos se dibujan con más sombra. */
    val orden: Int,
    /** x0, y0, x1, y1… cerrado de forma implícita. */
    val poligono: FloatArray,
    val limites: LimitesMapa,
    val cx: Float,
    val cy: Float,
    /** Aforo de una zona de pista (sin asientos). */
    val capacidad: Int?,
    val asientos: AsientosMapa?,
    /** 1 = la zona más cara; null si el plano no lo dice. */
    val rangoDePrecio: Int? = null,
) {
    val tieneAsientos: Boolean get() = asientos != null && asientos.cantidad > 0
}

class MapaRecinto(
    val escenario: EscenarioMapa?,
    val secciones: List<SeccionMapa>,
    val niveles: List<NivelMapa>,
    /** Todo lo que se dibuja (secciones y escenario): de aquí sale el encuadre. */
    val limites: LimitesMapa,
    /** Separación entre asientos de una fila, en unidades del mapa. */
    val pasoAsiento: Float,
    /** Un cuadrito por lugar de cada sección (mismo orden que `secciones`); vacío si el plano trae butacas numeradas. */
    val lugares: List<LugaresDeZona?> = emptyList(),
) {
    /** ¿Hay asientos numerados? Si no, el mapa solo trabaja con zonas. */
    val tieneAsientos: Boolean = secciones.any { it.tieneAsientos }
    val totalAsientos: Int = secciones.sumOf { it.asientos?.cantidad ?: 0 }
}

/** Estado de un asiento tal como lo reporta el API (`Ticket.status`), ya traducido. */
enum class EstadoAsiento { DISPONIBLE, APARTADO, VENDIDO }

fun estadoDeAsiento(status: String?): EstadoAsiento = when (status?.uppercase()) {
    "AVAILABLE" -> EstadoAsiento.DISPONIBLE
    "HELD" -> EstadoAsiento.APARTADO
    // Todo lo demás (vendido, usado, bloqueado, reembolsado…) no se puede apartar: se pinta como ocupado.
    else -> EstadoAsiento.VENDIDO
}

/** Una página de `GET inventory/{id}/seats`: los estados por asiento y el cursor de la siguiente. */
class PaginaAsientos(val estados: Map<String, EstadoAsiento>, val siguiente: String?)

fun parsePaginaAsientos(raw: String): PaginaAsientos {
    val o = JSONObject(raw)
    val items = o.optJSONArray("items") ?: JSONArray()
    val mapa = HashMap<String, EstadoAsiento>(items.length() * 2)
    for (i in 0 until items.length()) {
        val it = items.optJSONObject(i) ?: continue
        val id = it.optString("seatId", "")
        if (id.isBlank()) continue
        mapa[id] = estadoDeAsiento(it.optString("status", ""))
    }
    val sig = if (o.isNull("nextCursor")) null else o.optString("nextCursor", "").ifBlank { null }
    return PaginaAsientos(mapa, sig)
}

/* ── Lectura del `snapshotData` ── */

private const val PASO_POR_OMISION = 22f

/**
 * Lee el mapa que el API manda en la ficha. Devuelve null si no hay mapa o no trae ninguna sección que se
 * pueda dibujar (sin polígono ni asientos): entonces la ficha dice «sin mapa» y la lista sigue sirviendo.
 * Con `conPistas` también se acomodan los lugares de las zonas de pie de un plano que además trae butacas (la página del recinto).
 */
fun parseMapaRecinto(snapshot: JSONObject?, conPistas: Boolean = false): MapaRecinto? {
    if (snapshot == null) return null
    val secArr = snapshot.optJSONArray("sections") ?: return null
    val venue = snapshot.optJSONObject("venue")

    val niveles = ArrayList<NivelMapa>()
    /** Niveles sobre el piso: sus zonas son gradas. */
    val enAlto = HashSet<String>()
    val levelsArr = venue?.optJSONArray("levels")
    if (levelsArr != null) {
        for (i in 0 until levelsArr.length()) {
            val l = levelsArr.optJSONObject(i) ?: continue
            val id = l.optString("id", "")
            if (id.isBlank()) continue
            niveles += NivelMapa(id, l.optString("name", id), l.optInt("zIndex", i))
            if (l.optDouble("elevation", 0.0) > 0) enAlto += id
        }
    }
    val ordenDe = niveles.associate { it.id to it.orden }

    var paso = 0f
    val secciones = ArrayList<SeccionMapa>(secArr.length())
    for (i in 0 until secArr.length()) {
        val s = secArr.optJSONObject(i) ?: continue
        val slug = s.optString("slug", "")
        if (slug.isBlank()) continue
        if (paso == 0f) paso = s.optDouble("seatPitch", 0.0).toFloat()
        val seccion = parseSeccion(s, slug, ordenDe, paso.takeIf { it > 0f } ?: PASO_POR_OMISION) ?: continue
        secciones += seccion
    }
    if (secciones.isEmpty()) return null
    if (paso <= 0f) paso = PASO_POR_OMISION

    val escenario = venue?.optJSONObject("stage")?.let { st ->
        val ancho = st.optDouble("width", 0.0).toFloat()
        val fondo = st.optDouble("depth", 0.0).toFloat()
        if (ancho <= 0f || fondo <= 0f) null
        else EscenarioMapa(
            x = st.optDouble("x", 0.0).toFloat(),
            y = st.optDouble("y", 0.0).toFloat(),
            ancho = ancho,
            fondo = fondo,
            tipo = TipoEscenario.de(st.optString("kind", "stage"), st.optString("surface")),
        )
    }

    var minX = Float.POSITIVE_INFINITY
    var minY = Float.POSITIVE_INFINITY
    var maxX = Float.NEGATIVE_INFINITY
    var maxY = Float.NEGATIVE_INFINITY
    for (s in secciones) {
        minX = min(minX, s.limites.minX); minY = min(minY, s.limites.minY)
        maxX = max(maxX, s.limites.maxX); maxY = max(maxY, s.limites.maxY)
    }
    if (escenario != null) {
        minX = min(minX, escenario.x); minY = min(minY, escenario.y)
        maxX = max(maxX, escenario.x + escenario.ancho); maxY = max(maxY, escenario.y + escenario.fondo)
    }
    val lugares = if (escenario == null || (!conPistas && secciones.any { it.tieneAsientos })) emptyList() else {
        val giro = venue?.optJSONObject("stage")?.optDouble("rotation", 0.0)?.takeIf { it.isFinite() } ?: 0.0
        val foco = FocoDeLugares(escenario.x.toDouble(), escenario.y.toDouble(), escenario.ancho.toDouble(), escenario.fondo.toDouble(), giro)
        secciones.map { s -> s.capacidad?.takeIf { !s.tieneAsientos }?.let { lugaresDeZona(ZonaConCupo(s.poligono, it, grada = s.nivelId in enAlto), foco) } }
    }
    return MapaRecinto(escenario, secciones, niveles, LimitesMapa(minX, minY, maxX, maxY), paso, lugares)
}

/** Mismo criterio que la web (`readAccessible` de SeatMapViewer): `metadata.accessible` o un tier de accesibilidad. */
internal fun asientoAccesibleDeJson(a: JSONObject): Boolean {
    val m = a.optJSONObject("metadata")
    if (m != null && m.has("accessible") && m.optBoolean("accessible", false)) return true
    return a.optString("tier", "").lowercase() in setOf("accessible", "pmr", "wheelchair")
}

private fun parseSeccion(s: JSONObject, slug: String, ordenDe: Map<String, Int>, paso: Float): SeccionMapa? {
    val seatsArr = s.optJSONArray("seats")
    val n = seatsArr?.length() ?: 0
    var asientos: AsientosMapa? = null
    if (n > 0) {
        val ids = ArrayList<String>(n)
        val xs = FloatArray(n)
        val ys = FloatArray(n)
        val filas = ArrayList<String>(n)
        val numeros = ArrayList<String>(n)
        val palcos = IntArray(n)
        val restringido = BooleanArray(n)
        val accesible = BooleanArray(n)
        var k = 0
        for (i in 0 until n) {
            val a = seatsArr!!.optJSONObject(i) ?: continue
            val id = a.optString("id", "")
            if (id.isBlank()) continue
            val x = a.optDouble("x", Double.NaN)
            val y = a.optDouble("y", Double.NaN)
            if (x.isNaN() || y.isNaN()) continue
            ids += id
            xs[k] = x.toFloat()
            ys[k] = y.toFloat()
            val fila = a.optString("row", "")
            filas += fila
            val etiqueta = a.optString("label", "")
            numeros += numeroDeEtiqueta(etiqueta, fila)
            palcos[k] = a.optJSONObject("metadata")?.optInt("box", 0) ?: 0
            restringido[k] = a.optJSONObject("visibility")?.optBoolean("restrictedView", false) ?: false
            accesible[k] = asientoAccesibleDeJson(a)
            k++
        }
        if (k > 0) {
            val xsK = xs.copyOf(k)
            val ysK = ys.copyOf(k)
            val filasA = filas.toTypedArray()
            asientos = AsientosMapa(
                ids = ids.toTypedArray(),
                xs = xsK,
                ys = ysK,
                filas = filasA,
                numeros = numeros.toTypedArray(),
                palcos = palcos.copyOf(k),
                restringido = restringido.copyOf(k),
                letrerosDeFila = letrerosDeFila(filasA, xsK, ysK, paso),
                accesible = accesible.copyOf(k),
            )
        }
    }

    val dibujado = s.optJSONObject("shape")?.optJSONArray("points")?.let { puntosDeJson(it) }
    val poligono = when {
        dibujado != null && dibujado.size >= 6 -> dibujado
        asientos != null -> poligonoDeAsientos(asientos, paso)
        else -> null
    } ?: return null

    var minX = Float.POSITIVE_INFINITY
    var minY = Float.POSITIVE_INFINITY
    var maxX = Float.NEGATIVE_INFINITY
    var maxY = Float.NEGATIVE_INFINITY
    var i = 0
    while (i < poligono.size) {
        minX = min(minX, poligono[i]); maxX = max(maxX, poligono[i])
        minY = min(minY, poligono[i + 1]); maxY = max(maxY, poligono[i + 1])
        i += 2
    }
    val (cx, cy) = centroideDeAsientos(asientos) ?: ((minX + maxX) / 2f to (minY + maxY) / 2f)
    val nivelId = s.optString("levelId", "").ifBlank { null }
    return SeccionMapa(
        id = s.optString("id", slug).ifBlank { slug },
        slug = slug,
        nombre = s.optString("name", slug).ifBlank { slug },
        nivelId = nivelId,
        orden = nivelId?.let { ordenDe[it] } ?: 0,
        poligono = poligono,
        limites = LimitesMapa(minX, minY, maxX, maxY),
        cx = cx,
        cy = cy,
        capacidad = if (s.has("capacity") && !s.isNull("capacity")) s.optInt("capacity").takeIf { it > 0 } else null,
        asientos = asientos,
        rangoDePrecio = if (s.has("priceRank") && !s.isNull("priceRank")) s.optInt("priceRank").takeIf { it > 0 } else null,
    )
}

private fun puntosDeJson(arr: JSONArray): FloatArray? {
    val out = FloatArray(arr.length() * 2)
    var k = 0
    for (i in 0 until arr.length()) {
        val p = arr.optJSONArray(i) ?: continue
        if (p.length() < 2) continue
        out[k++] = p.optDouble(0).toFloat()
        out[k++] = p.optDouble(1).toFloat()
    }
    return if (k >= 6) out.copyOf(k) else null
}

private fun centroideDeAsientos(a: AsientosMapa?): Pair<Float, Float>? {
    if (a == null || a.cantidad == 0) return null
    var sx = 0.0
    var sy = 0.0
    for (i in 0 until a.cantidad) { sx += a.xs[i]; sy += a.ys[i] }
    return (sx / a.cantidad).toFloat() to (sy / a.cantidad).toFloat()
}

/** «A-12» con fila «A» → «12». Si la etiqueta no trae la fila, se queda tal cual. */
fun numeroDeEtiqueta(etiqueta: String, fila: String): String {
    if (etiqueta.isBlank()) return ""
    if (fila.isNotBlank() && etiqueta.startsWith("$fila-")) return etiqueta.substring(fila.length + 1)
    return etiqueta.substringAfterLast('-')
}

/* ── Letreros de fila ── */

private fun letrerosDeFila(filas: Array<String>, xs: FloatArray, ys: FloatArray, paso: Float): List<FilaMapa> {
    val out = ArrayList<FilaMapa>()
    var i = 0
    while (i < filas.size) {
        var j = i
        while (j + 1 < filas.size && filas[j + 1] == filas[i]) j++
        if (j > i && filas[i].isNotBlank()) {
            // Hacia afuera de la fila: la dirección del segundo al primer asiento.
            val dx = xs[i] - xs[i + 1]
            val dy = ys[i] - ys[i + 1]
            val d = hypot(dx, dy).takeIf { it > 0.0001f } ?: 1f
            out += FilaMapa(filas[i], xs[i] + dx / d * paso * 1.05f, ys[i] + dy / d * paso * 1.05f, xs[i], ys[i], dx / d, dy / d)
        }
        i = j + 1
    }
    return out
}

/* ── Polígono de una sección con asientos ── */

/**
 * Contorno de la sección: fila de arriba de izquierda a derecha, borde derecho, fila de abajo de derecha a
 * izquierda y borde izquierdo. Sigue las curvas de las gradas. Si las filas no dan un contorno razonable
 * (una sola fila, filas desordenadas), se usa el casco convexo. Siempre se infla `0.7 × paso` para que la
 * mancha cubra la mitad de cada asiento del borde.
 */
fun poligonoDeAsientos(a: AsientosMapa, paso: Float): FloatArray? {
    if (a.cantidad == 0) return null
    val pad = paso * 0.7f
    val puntos = FloatArray(a.cantidad * 2)
    for (i in 0 until a.cantidad) { puntos[2 * i] = a.xs[i]; puntos[2 * i + 1] = a.ys[i] }

    val casco = cascoConvexo(puntos)
    val areaCasco = abs(areaConSigno(casco))
    // Una sola fila o filas alineadas: el casco no tiene área. Se le da grosor con un rectángulo orientado.
    if (casco.size < 6 || areaCasco < paso * paso * 0.5f) return rectanguloDeFila(puntos, pad)

    val porFilas = contornoPorFilas(a)
    val elegido = if (porFilas != null && abs(areaConSigno(porFilas)) >= areaCasco * 0.45f) porFilas else casco
    return inflar(elegido, pad)
}

private fun contornoPorFilas(a: AsientosMapa): FloatArray? {
    // Filas en orden de aparición; cada una con los índices de sus asientos en orden.
    val filas = ArrayList<IntArray>()
    var i = 0
    while (i < a.cantidad) {
        var j = i
        while (j + 1 < a.cantidad && a.filas[j + 1] == a.filas[i]) j++
        filas += IntArray(j - i + 1) { i + it }
        i = j + 1
    }
    if (filas.size < 2) return null
    val pts = ArrayList<Float>()
    fun add(idx: Int) { pts += a.xs[idx]; pts += a.ys[idx] }
    filas.first().forEach { add(it) }
    for (k in 1 until filas.size - 1) add(filas[k].last())
    filas.last().reversed().forEach { add(it) }
    for (k in filas.size - 2 downTo 1) add(filas[k].first())
    return if (pts.size >= 6) pts.toFloatArray() else null
}

private fun rectanguloDeFila(p: FloatArray, pad: Float): FloatArray {
    // Extremos más lejanos entre sí (en una fila son el primero y el último).
    var ia = 0
    var ib = 0
    var mejor = -1f
    val n = p.size / 2
    val paso = max(1, n / 64)
    var a = 0
    while (a < n) {
        var b = a + 1
        while (b < n) {
            val d = hypot(p[2 * a] - p[2 * b], p[2 * a + 1] - p[2 * b + 1])
            if (d > mejor) { mejor = d; ia = a; ib = b }
            b += paso
        }
        a += paso
    }
    val ax = p[2 * ia]; val ay = p[2 * ia + 1]
    val bx = p[2 * ib]; val by = p[2 * ib + 1]
    val dx = bx - ax
    val dy = by - ay
    val d = hypot(dx, dy)
    if (d < 0.0001f) {
        return floatArrayOf(ax - pad, ay - pad, ax + pad, ay - pad, ax + pad, ay + pad, ax - pad, ay + pad)
    }
    val ux = dx / d; val uy = dy / d
    val nx = -uy * pad; val ny = ux * pad
    val ex = ux * pad; val ey = uy * pad
    return floatArrayOf(
        ax - ex + nx, ay - ey + ny,
        bx + ex + nx, by + ey + ny,
        bx + ex - nx, by + ey - ny,
        ax - ex - nx, ay - ey - ny,
    )
}

/** Casco convexo (cadena monótona). Devuelve x, y, x, y… */
fun cascoConvexo(p: FloatArray): FloatArray {
    val n = p.size / 2
    if (n < 3) return p.copyOf()
    val idx = (0 until n).sortedWith(compareBy<Int>({ p[2 * it] }, { p[2 * it + 1] }))
    fun cruz(o: Int, a: Int, b: Int): Float =
        (p[2 * a] - p[2 * o]) * (p[2 * b + 1] - p[2 * o + 1]) - (p[2 * a + 1] - p[2 * o + 1]) * (p[2 * b] - p[2 * o])
    val bajo = ArrayList<Int>()
    for (k in idx) {
        while (bajo.size >= 2 && cruz(bajo[bajo.size - 2], bajo[bajo.size - 1], k) <= 0f) bajo.removeAt(bajo.size - 1)
        bajo += k
    }
    val alto = ArrayList<Int>()
    for (k in idx.asReversed()) {
        while (alto.size >= 2 && cruz(alto[alto.size - 2], alto[alto.size - 1], k) <= 0f) alto.removeAt(alto.size - 1)
        alto += k
    }
    bajo.removeAt(bajo.size - 1)
    alto.removeAt(alto.size - 1)
    val todos = bajo + alto
    val out = FloatArray(todos.size * 2)
    todos.forEachIndexed { i, k -> out[2 * i] = p[2 * k]; out[2 * i + 1] = p[2 * k + 1] }
    return out
}

/** Área con signo (fórmula del zapatero). */
fun areaConSigno(p: FloatArray): Float {
    var s = 0.0
    val n = p.size / 2
    for (i in 0 until n) {
        val j = (i + 1) % n
        s += p[2 * i].toDouble() * p[2 * j + 1] - p[2 * j].toDouble() * p[2 * i + 1]
    }
    return (s / 2.0).toFloat()
}

/** Aleja cada vértice del centro del polígono `pad` unidades. */
private fun inflar(p: FloatArray, pad: Float): FloatArray {
    val n = p.size / 2
    var cx = 0f
    var cy = 0f
    for (i in 0 until n) { cx += p[2 * i]; cy += p[2 * i + 1] }
    cx /= n; cy /= n
    val out = FloatArray(p.size)
    for (i in 0 until n) {
        val dx = p[2 * i] - cx
        val dy = p[2 * i + 1] - cy
        val d = hypot(dx, dy).takeIf { it > 0.0001f } ?: 1f
        out[2 * i] = p[2 * i] + dx / d * pad
        out[2 * i + 1] = p[2 * i + 1] + dy / d * pad
    }
    return out
}

/** Ángulo (en grados) del escenario visto desde el centro de los asientos: arriba = 270, abajo = 90. Sirve para orientar el letrero. */
fun direccionDelEscenario(mapa: MapaRecinto): Float? {
    val e = mapa.escenario ?: return null
    val c = mapa.secciones.filter { it.tieneAsientos }.ifEmpty { mapa.secciones }
    if (c.isEmpty()) return null
    val cx = c.map { it.cx }.average().toFloat()
    val cy = c.map { it.cy }.average().toFloat()
    var g = Math.toDegrees(atan2((e.cy - cy).toDouble(), (e.cx - cx).toDouble())).toFloat()
    if (g < 0f) g += 360f
    return g
}
