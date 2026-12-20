package mx.boletera.mobile.data

import org.json.JSONArray
import org.json.JSONObject
import java.text.Normalizer
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sqrt

/*
 * Editar el mapa del recinto en el teléfono (M-RECINTOS).
 *
 * Es el MISMO contrato del motor de la web (`packages/venue-engine/src/ai-edit.ts`): la IA solo elige operaciones de una lista
 * cerrada (`ai-edit` → {reply, ops}) y el motor las ejecuta sobre una COPIA del mapa; nada se guarda hasta «Guardar borrador».
 * Aquí está el motor en Kotlin, sobre el JSON del mapa (`SeatMapData`), sin Android para probarlo en la JVM.
 *
 * El JSON del mapa se conserva ENTERO (escenario, niveles, pasillos, escalones, bloques paramétricos…): solo cambian las zonas
 * tocadas y el resto se comparte por referencia, así que deshacer cuesta una lista de referencias, no una copia de 7 MB.
 *
 * Lo que NO hace aquí (igual que el motor de la web lo deja al servidor/plantillas): dibujar un mapa nuevo desde una plantilla
 * («rebuild»). Esa operación se devuelve en `reconstruir` y la pantalla la ejecuta con `from-template`.
 */

/* ── Construcción segura de JSON ── */

internal fun copiarJson(o: JSONObject): JSONObject {
    val nombres = o.names() ?: return JSONObject()
    return JSONObject(o, Array(nombres.length()) { nombres.getString(it) })
}

private fun puntoJson(x: Double, y: Double): JSONArray = JSONArray().put(x).put(y)

/* ── Modelo de trabajo ── */

/** Una butaca: su JSON original y los datos que el motor necesita. Nunca se modifica: se crea otra. */
class Asiento(val json: JSONObject) {
    val id: String get() = json.texto("id")
    val etiqueta: String get() = json.texto("label")
    val fila: String? get() = json.textoONulo("row")
    val x: Double get() = json.optDouble("x", 0.0)
    val y: Double get() = json.optDouble("y", 0.0)
    val elevacion: Double? get() = if (json.has("elevation") && !json.isNull("elevation")) json.optDouble("elevation") else null

    /** Plaza de silla de ruedas (`metadata.accessible` con clase «wheelchair» o sin clase). */
    val esSillaDeRuedas: Boolean
        get() {
            val m = json.optJSONObject("metadata") ?: return false
            if (!m.optBoolean("accessible", false)) return false
            val clase = m.opt("accessibleKind") as? String
            return clase == null || clase == "wheelchair"
        }

    val esAccesible: Boolean get() = json.optJSONObject("metadata")?.optBoolean("accessible", false) == true

    /** La misma butaca movida `dx, dy` en el plano (y `dz` de altura): mantiene coherentes `position` y `coord3d`. */
    fun desplazada(dx: Double, dy: Double, dz: Double = 0.0): Asiento {
        val n = copiarJson(json)
        n.put("x", x + dx)
        n.put("y", y + dy)
        if (json.has("elevation") && !json.isNull("elevation")) n.put("elevation", json.optDouble("elevation") + dz)
        json.optJSONObject("position")?.let { p ->
            n.put("position", JSONObject().put("x", p.optDouble("x") + dx).put("y", p.optDouble("y") + dz).put("z", p.optDouble("z") + dy))
        }
        json.optJSONObject("coord3d")?.let { c ->
            val k = copiarJson(c)
            k.put("x", c.optDouble("x") + dx)
            k.put("y", c.optDouble("y") + dz)
            k.put("z", c.optDouble("z") + dy)
            n.put("coord3d", k)
        }
        return Asiento(n)
    }

    fun conFila(fila: String, etiqueta: String, nuevoId: String? = null): Asiento {
        val n = copiarJson(json)
        n.put("row", fila)
        n.put("label", etiqueta)
        if (nuevoId != null) n.put("id", nuevoId)
        return Asiento(n)
    }

    fun conId(nuevoId: String): Asiento = Asiento(copiarJson(json).put("id", nuevoId))

    fun conMetadatos(cambios: JSONObject.() -> Unit): Asiento {
        val n = copiarJson(json)
        val m = n.optJSONObject("metadata")?.let { copiarJson(it) } ?: JSONObject()
        m.cambios()
        n.put("metadata", m)
        return Asiento(n)
    }
}

/**
 * Una zona (sección) del mapa: sus datos (`meta`, todo menos las butacas) y sus butacas. `original` es el JSON tal como llegó;
 * mientras la zona no cambie se reutiliza tal cual al guardar.
 */
class Zona(val meta: JSONObject, val asientos: List<Asiento>, private val original: JSONObject? = null) {
    val id: String get() = meta.texto("id")
    val nombre: String get() = meta.texto("name")
    val slug: String get() = meta.texto("slug")
    val color: String get() = meta.texto("color")
    val nivelId: String? get() = meta.textoONulo("levelId")
    val bloqueada: Boolean get() = meta.optBoolean("locked", false)

    /** Escalón de precio sugerido (`priceRank`): 1 es la zona más cara. `null` = sin nivel. */
    val nivelPrecio: Int? get() = if (meta.has("priceRank") && !meta.isNull("priceRank")) meta.optInt("priceRank", 0).takeIf { it > 0 } else null
    val capacidadDeclarada: Int get() = if (meta.has("capacity") && !meta.isNull("capacity")) meta.optInt("capacity", 0) else 0

    /** Lugares: las butacas dibujadas o, en una zona de pie, el aforo declarado. */
    val capacidad: Int get() = if (asientos.isNotEmpty()) asientos.size else capacidadDeclarada
    val conButacas: Boolean get() = asientos.isNotEmpty()

    /** Puntos del contorno de una zona de pie (`shape.points`). */
    val forma: List<Punto>
        get() {
            val pts = meta.optJSONObject("shape")?.optJSONArray("points") ?: return emptyList()
            return (0 until pts.length()).mapNotNull { i ->
                val p = pts.optJSONArray(i) ?: return@mapNotNull null
                if (p.length() < 2) null else Punto(p.optDouble(0), p.optDouble(1))
            }
        }

    fun conMeta(cambios: JSONObject.() -> Unit): Zona = Zona(copiarJson(meta).also(cambios), asientos)
    fun conAsientos(nuevos: List<Asiento>, cambios: JSONObject.() -> Unit = {}): Zona = Zona(copiarJson(meta).also(cambios), nuevos)

    fun aJson(): JSONObject {
        original?.let { return it }
        val o = copiarJson(meta)
        val arr = JSONArray()
        for (a in asientos) arr.put(a.json)
        o.put("seats", arr)
        return o
    }

    companion object {
        fun desdeJson(s: JSONObject): Zona {
            val meta = copiarJson(s)
            meta.remove("seats")
            val arr = s.optJSONArray("seats")
            val asientos = if (arr == null) emptyList() else (0 until arr.length()).mapNotNull { i -> arr.optJSONObject(i)?.let { Asiento(it) } }
            return Zona(meta, asientos, s)
        }
    }
}

data class Punto(val x: Double, val y: Double)

internal data class Caja(val minX: Double, val minY: Double, val maxX: Double, val maxY: Double) {
    val ancho: Double get() = maxX - minX
    val alto: Double get() = maxY - minY
}

/** El mapa completo, inmutable: cada edición devuelve otro `MapaEditable` que comparte lo que no tocó. */
class MapaEditable(val raiz: JSONObject, val zonas: List<Zona>) {
    val capacidad: Int get() = zonas.sumOf { it.capacidad }
    val vacio: Boolean get() = zonas.isEmpty()
    val escala: Double get() = raiz.optJSONObject("venue")?.let { v -> if (v.has("scale") && !v.isNull("scale")) v.optDouble("scale") else null } ?: ESCALA_POR_OMISION

    internal val escenario: JSONObject? get() = raiz.optJSONObject("venue")?.optJSONObject("stage")

    fun conZonas(nuevas: List<Zona>): MapaEditable = MapaEditable(raiz, nuevas)

    fun aJson(): JSONObject {
        val o = copiarJson(raiz)
        val arr = JSONArray()
        for (z in zonas) arr.put(z.aJson())
        o.put("sections", arr)
        return o
    }

    companion object {
        const val ESCALA_POR_OMISION = 40.0

        fun desdeJson(mapa: JSONObject): MapaEditable {
            val raiz = copiarJson(mapa)
            raiz.remove("sections")
            val arr = mapa.optJSONArray("sections") ?: JSONArray()
            val zonas = (0 until arr.length()).mapNotNull { i -> arr.optJSONObject(i)?.let { Zona.desdeJson(it) } }
            return MapaEditable(raiz, zonas)
        }

        fun vacioNuevo(): MapaEditable = MapaEditable(JSONObject().put("version", 3).put("viewport", JSONObject().put("width", 800).put("height", 500)), emptyList())
    }
}

/* ── Operaciones que la IA puede pedir ── */

enum class LadoFila { FRENTE, ATRAS }
enum class LadoNueva { FRENTE, ATRAS, IZQUIERDA, DERECHA }
enum class LadoMover { HACIA_ESCENARIO, LEJOS_DEL_ESCENARIO, IZQUIERDA, DERECHA }

sealed class OpEdicion {
    data class Renombrar(val zona: String, val nombre: String) : OpEdicion()
    data class Quitar(val zona: String) : OpEdicion()
    data class Capacidad(val zona: String, val lugares: Int) : OpEdicion()
    data class MasFilas(val zona: String, val filas: Int, val lado: LadoFila) : OpEdicion()
    data class MenosFilas(val zona: String, val filas: Int, val lado: LadoFila) : OpEdicion()
    data class Mover(val zona: String, val lado: LadoMover, val metros: Double) : OpEdicion()
    data class Convertir(val zona: String, val conButacas: Boolean, val lugares: Int?) : OpEdicion()
    data class Unir(val zonas: List<String>, val nombre: String) : OpEdicion()
    data class Recolorear(val zona: String, val color: String) : OpEdicion()
    data class Accesibles(val zona: String?, val plazas: Int?) : OpEdicion()
    data class NuevaZona(val nombre: String, val conButacas: Boolean, val lugares: Int, val cerca: String?, val lado: LadoNueva, val color: String?) : OpEdicion()
    data class Reconstruir(val plantilla: PlantillaMapa, val lugares: Int, val zonas: Int?, val nombres: List<String>) : OpEdicion()
}

private const val MAX_LUGARES_MAPA = 120_000
private const val PASO_ASIENTO_M = 0.55
private const val PASO_FILA_M = 0.9
private val PALETA = listOf("#d4af37", "#5b8def", "#e0627a", "#3fb58f", "#a678f0", "#f08c3c", "#8fa3b8")

/**
 * Lee las operaciones que manda `ai-edit` (ya limpiadas por el servidor, pero aquí no se confía en nada): lo que no cuadra con el
 * mapa o sale de rango se descarta. `zonas` = cuántas zonas tenía el mapa que se resumió (`z1…zN`).
 */
fun leerOperaciones(crudo: JSONArray?, zonas: Int): List<OpEdicion> {
    if (crudo == null) return emptyList()
    fun esRef(v: Any?): String? {
        val s = v as? String ?: return null
        val m = Regex("^z(\\d+)$").matchEntire(s) ?: return null
        val n = m.groupValues[1].toIntOrNull() ?: return null
        return s.takeIf { n in 1..zonas }
    }
    fun texto(o: JSONObject, k: String): String = (o.opt(k) as? String)?.trim()?.take(60).orEmpty()
    fun entero(o: JSONObject, k: String, min: Int, max: Int): Int? {
        if (!o.has(k) || o.isNull(k)) return null
        val n = o.optDouble(k, Double.NaN)
        if (n.isNaN()) return null
        val r = floor(n + 0.5).toInt()
        return r.takeIf { it in min..max }
    }
    val salida = ArrayList<OpEdicion>()
    for (i in 0 until min(crudo.length(), 40)) {
        val o = crudo.optJSONObject(i) ?: continue
        val nombre = texto(o, "name")
        val color = (o.opt("color") as? String)?.takeIf { Regex("^#[0-9a-fA-F]{6}$").matches(it) }
        val cuenta = entero(o, "count", 1, 60_000)
        val op: OpEdicion? = when (o.optString("op")) {
            "add_zone" -> {
                val lado = when (o.optString("side")) { "front" -> LadoNueva.FRENTE; "left" -> LadoNueva.IZQUIERDA; "right" -> LadoNueva.DERECHA; else -> LadoNueva.ATRAS }
                if (nombre.isEmpty() || cuenta == null || o.opt("seated") !is Boolean) null
                else OpEdicion.NuevaZona(nombre, o.optBoolean("seated"), cuenta, esRef(o.opt("near") ?: o.opt("zone")), lado, color)
            }
            "rebuild" -> {
                val pl = PlantillaMapa.entries.firstOrNull { it.clave == o.optString("template") }
                val nombres = o.optJSONArray("names")?.let { a -> (0 until min(a.length(), 24)).map { k -> a.optString(k).trim().take(60) }.filter { it.isNotEmpty() } } ?: emptyList()
                val n = entero(o, "sectionCount", 2, 24) ?: entero(o, "section_count", 2, 24)
                if (pl == null || cuenta == null || cuenta < 20) null else OpEdicion.Reconstruir(pl, cuenta, n, nombres)
            }
            "accessible" -> OpEdicion.Accesibles(esRef(o.opt("zone")), cuenta)
            "merge" -> {
                val zs = o.optJSONArray("zones")?.let { a -> (0 until a.length()).mapNotNull { k -> esRef(a.opt(k)) }.distinct() } ?: emptyList()
                if (zs.size > 1 && nombre.isNotEmpty()) OpEdicion.Unir(zs, nombre) else null
            }
            else -> {
                val zona = esRef(o.opt("zone"))
                if (zona == null) null else when (o.optString("op")) {
                    "rename" -> if (nombre.isNotEmpty()) OpEdicion.Renombrar(zona, nombre) else null
                    "remove" -> OpEdicion.Quitar(zona)
                    "recolor" -> if (color != null) OpEdicion.Recolorear(zona, color) else null
                    "set_capacity" -> if (cuenta != null) OpEdicion.Capacidad(zona, cuenta) else null
                    "add_rows" -> if (cuenta != null && cuenta <= 100) OpEdicion.MasFilas(zona, cuenta, if (o.optString("side") == "front") LadoFila.FRENTE else LadoFila.ATRAS) else null
                    "remove_rows" -> if (cuenta != null && cuenta <= 100) OpEdicion.MenosFilas(zona, cuenta, if (o.optString("side") == "front") LadoFila.FRENTE else LadoFila.ATRAS) else null
                    "move" -> {
                        val lado = when (o.optString("side")) { "to_stage" -> LadoMover.HACIA_ESCENARIO; "from_stage" -> LadoMover.LEJOS_DEL_ESCENARIO; "left" -> LadoMover.IZQUIERDA; "right" -> LadoMover.DERECHA; else -> null }
                        val m = o.optDouble("meters", Double.NaN)
                        if (lado != null && !m.isNaN() && m > 0 && m <= 200) OpEdicion.Mover(zona, lado, m) else null
                    }
                    "convert" -> if (o.opt("seated") is Boolean) OpEdicion.Convertir(zona, o.optBoolean("seated"), cuenta) else null
                    else -> null
                }
            }
        }
        if (op != null) salida += op
    }
    return salida
}

/** Lo que dejó aplicar una tanda de operaciones. `reconstruir` ≠ null = hay que rehacer el mapa con la plantilla (pide confirmar). */
class ResultadoEdicion(
    val mapa: MapaEditable,
    val hecho: List<String>,
    val omitido: List<String>,
    val reconstruir: OpEdicion.Reconstruir? = null,
)

/** Resumen de una zona para la IA: una línea por zona con su clave `z1…` (el orden del mapa). */
class ResumenZona(val nombre: String, val conButacas: Boolean, val capacidad: Int, val filas: Int, val lugar: String, val bloqueada: Boolean) {
    fun aJson(): JSONObject = JSONObject()
        .put("name", nombre).put("seated", conButacas).put("capacity", capacidad).put("rows", filas).put("place", lugar)
        .also { if (bloqueada) it.put("locked", true) }
}

object MotorDeMapa {

    /* ── utilidades ── */

    private fun redondear(v: Double): Int = floor(v + 0.5).toInt()

    /** «1,234» como en la web (`toLocaleString('es-MX')`). */
    private fun miles(v: Int): String = FormatoEquipo.entero(v)

    fun slugDe(texto: String): String {
        val limpio = Normalizer.normalize(texto, Normalizer.Form.NFD).replace(Regex("\\p{M}+"), "").lowercase()
            .replace(Regex("[^a-z0-9]+"), "-").trim('-')
        return limpio.ifEmpty { "zona" }
    }

    private fun centroide(p: List<Punto>): Punto = Punto(p.sumOf { it.x } / p.size, p.sumOf { it.y } / p.size)

    private fun puntosDe(z: Zona): List<Punto> =
        if (z.conButacas) z.asientos.map { Punto(it.x, it.y) } else z.forma

    private fun caja(p: List<Punto>): Caja {
        var minX = Double.POSITIVE_INFINITY; var minY = Double.POSITIVE_INFINITY
        var maxX = Double.NEGATIVE_INFINITY; var maxY = Double.NEGATIVE_INFINITY
        for (q in p) { minX = min(minX, q.x); minY = min(minY, q.y); maxX = max(maxX, q.x); maxY = max(maxY, q.y) }
        return Caja(minX, minY, maxX, maxY)
    }

    private fun rectangulo(b: Caja): JSONArray = JSONArray()
        .put(puntoJson(b.minX, b.minY)).put(puntoJson(b.maxX, b.minY)).put(puntoJson(b.maxX, b.maxY)).put(puntoJson(b.minX, b.maxY))

    /** `computeMapBounds` de la web: butacas, contornos, pasillos, obstáculos, escaleras y escenario, con `relleno` de margen. */
    internal fun limitesDelMapa(m: MapaEditable, relleno: Double): Caja {
        val xs = ArrayList<Punto>()
        for (z in m.zonas) { for (a in z.asientos) xs += Punto(a.x, a.y); xs += z.forma }
        val venue = m.raiz.optJSONObject("venue")
        val extras = ArrayList<Punto>()
        for (clave in listOf("aisles", "obstacles", "stairs")) {
            val arr = venue?.optJSONArray(clave) ?: continue
            for (i in 0 until arr.length()) {
                val pts = arr.optJSONObject(i)?.optJSONArray("points") ?: continue
                for (k in 0 until pts.length()) { val p = pts.optJSONArray(k) ?: continue; if (p.length() >= 2) extras += Punto(p.optDouble(0), p.optDouble(1)) }
            }
        }
        if (xs.isEmpty() && extras.isEmpty()) return Caja(0.0, 0.0, 400.0, 300.0)
        var b = caja(xs + extras)
        m.escenario?.let { st ->
            val sx = st.optDouble("x", 0.0); val sy = st.optDouble("y", 0.0)
            b = Caja(min(b.minX, sx), min(b.minY, sy), max(b.maxX, sx + st.optDouble("width", 0.0)), max(b.maxY, sy + (if (st.has("depth")) st.optDouble("depth", 40.0) else 40.0)))
        }
        val c = Caja(b.minX - relleno, b.minY - relleno, b.maxX + relleno, b.maxY + relleno)
        // El ancho y el alto mínimos de 80 solo cuentan para el viewport; aquí se devuelve la caja.
        return c
    }

    private fun centroEscenario(m: MapaEditable): Punto {
        val st = m.escenario
        if (st != null) {
            val depth = if (st.has("depth") && !st.isNull("depth")) st.optDouble("depth", 20.0) else 20.0
            return Punto(st.optDouble("x", 0.0) + st.optDouble("width", 0.0) / 2, st.optDouble("y", 0.0) + depth / 2)
        }
        val b = limitesDelMapa(m, 0.0)
        return Punto((b.minX + b.maxX) / 2, b.minY)
    }

    private fun signo(v: Double): Double = if (v > 0) 1.0 else if (v < 0) -1.0 else 0.0

    /** Dirección que se aleja del escenario, alineada a un eje del plano. */
    private fun alejarse(escenario: Punto, en: Punto): Punto {
        val dx = en.x - escenario.x
        val dy = en.y - escenario.y
        if (abs(dx) > abs(dy)) return Punto(signo(dx), 0.0)
        val s = signo(dy)
        return Punto(0.0, if (s == 0.0) 1.0 else s)
    }

    /** Derecha del público cuando mira al escenario (y crece hacia abajo en el plano). */
    private fun derechaDe(alejar: Punto): Punto = Punto(if (alejar.y == 0.0) 0.0 else alejar.y, if (alejar.x == 0.0) 0.0 else -alejar.x)

    private class Fila(val etiqueta: String, val asientos: List<Asiento>, val centro: Punto)

    /** Filas de una zona, de la más cercana al escenario a la más lejana. */
    private fun filasDe(z: Zona, escenario: Punto): List<Fila> {
        val porEtiqueta = LinkedHashMap<String, MutableList<Asiento>>()
        for (a in z.asientos) porEtiqueta.getOrPut(a.fila ?: "A") { ArrayList() } += a
        return porEtiqueta.map { (e, l) -> Fila(e, l, centroide(l.map { Punto(it.x, it.y) })) }
            .sortedBy { hypot(it.centro.x - escenario.x, it.centro.y - escenario.y) }
    }

    private fun letras(indice: Int): String {
        var salida = ""
        var i = indice + 1
        while (i > 0) {
            salida = (65 + (i - 1) % 26).toChar() + salida
            i = (i - 1) / 26
        }
        return salida
    }

    /** Siguientes etiquetas de fila libres, con el estilo de la zona (números o letras). */
    private fun fabricaDeFilas(asientos: List<Asiento>): () -> String {
        val usadas = HashSet<String>(asientos.map { it.fila ?: "A" })
        val numerica = usadas.isNotEmpty() && usadas.all { Regex("^\\d+$").matches(it) }
        var i = if (numerica) usadas.maxOf { it.toLong() }.toInt() else 0
        return {
            var etiqueta: String
            do {
                etiqueta = if (numerica) { i += 1; i.toString() } else { val l = letras(i); i += 1; l }
            } while (etiqueta in usadas)
            usadas += etiqueta
            etiqueta
        }
    }

    private class Ids(prefijo: String) {
        private val p = prefijo
        private var n = 0
        fun siguiente(): String { n += 1; return "$p-$n" }
    }

    /** `count` filas nuevas, copiando la forma de la fila de la orilla (las curvas siguen curvas). */
    private fun filasNuevas(z: Zona, cuantas: Int, lado: LadoFila, escenario: Punto, escala: Double, ids: Ids): List<Asiento> {
        val filas = filasDe(z, escenario)
        val orilla = if (lado == LadoFila.ATRAS) filas.last() else filas.first()
        val interior = if (lado == LadoFila.ATRAS) filas.getOrNull(filas.size - 2) else filas.getOrNull(1)
        val alejar = alejarse(escenario, orilla.centro)
        val sentido = if (lado == LadoFila.ATRAS) 1.0 else -1.0
        val paso = PASO_FILA_M * escala * sentido
        var avance = Punto(alejar.x * paso, alejar.y * paso)
        var alza = 0.0
        if (interior != null) {
            val entre = Punto(orilla.centro.x - interior.centro.x, orilla.centro.y - interior.centro.y)
            val tam = hypot(entre.x, entre.y)
            // Un pasillo ancho o dos bloques con la misma letra dan pasos absurdos: ahí manda el paso normal.
            if (tam > 0.5 * escala && tam < 2 * escala) {
                avance = entre
                alza = (orilla.asientos[0].elevacion ?: 0.0) - (interior.asientos[0].elevacion ?: 0.0)
            }
        }
        val siguiente = fabricaDeFilas(z.asientos)
        val salida = ArrayList<Asiento>()
        for (i in 1..cuantas) {
            val fila = siguiente()
            orilla.asientos.forEachIndexed { j, a ->
                val numero = if (a.etiqueta.contains('-')) a.etiqueta.substringAfterLast('-') else (j + 1).toString()
                salida += a.desplazada(avance.x * i, avance.y * i, alza * i).conFila(fila, "$fila-$numero", ids.siguiente())
            }
        }
        return salida
    }

    private fun ajustarAforo(z: Zona, cuantos: Int, escenario: Punto, escala: Double, ids: Ids): Zona {
        if (!z.conButacas) return z.conMeta { put("capacity", cuantos) }
        val filas = filasDe(z, escenario)
        if (cuantos <= z.asientos.size) {
            val quedan = filas.flatMap { it.asientos }.take(cuantos).map { it.id }.toHashSet()
            return z.conAsientos(z.asientos.filter { it.id in quedan }) { remove("blocks") }
        }
        val faltan = cuantos - z.asientos.size
        val porFila = filas.last().asientos.size
        val nuevas = filasNuevas(z, ceil(faltan.toDouble() / porFila).toInt(), LadoFila.ATRAS, escenario, escala, ids)
        return z.conAsientos(z.asientos + nuevas.take(faltan)) { remove("blocks") }
    }

    /** Retícula de butacas centrada en `centro`, con la fila A del lado del escenario. */
    private fun retícula(centro: Punto, alejar: Punto, columnas: Int, cuantas: Int, escala: Double, elevacion: Double, ids: Ids): List<Asiento> {
        val derecha = derechaDe(alejar)
        val pasoAsiento = PASO_ASIENTO_M * escala
        val pasoFila = PASO_FILA_M * escala
        val ancho = (columnas - 1) * pasoAsiento
        val fondo = (ceil(cuantas.toDouble() / columnas).toInt() - 1) * pasoFila
        val salida = ArrayList<Asiento>(cuantas)
        for (i in 0 until cuantas) {
            val r = i / columnas
            val a = (i % columnas) * pasoAsiento - ancho / 2
            val atras = r * pasoFila - fondo / 2
            val x = centro.x + derecha.x * a + alejar.x * atras
            val y = centro.y + derecha.y * a + alejar.y * atras
            val fila = letras(r)
            salida += Asiento(
                JSONObject().put("id", ids.siguiente()).put("label", "$fila-${(i % columnas) + 1}").put("row", fila)
                    .put("x", x).put("y", y).put("elevation", elevacion)
                    .put("position", JSONObject().put("x", x).put("y", elevacion).put("z", y)),
            )
        }
        return salida
    }

    private fun desplazarZona(z: Zona, dx: Double, dy: Double): Zona {
        val nuevos = z.asientos.map { it.desplazada(dx, dy) }
        return z.conAsientos(nuevos) {
            remove("blocks")
            val forma = optJSONObject("shape")?.optJSONArray("points")
            if (forma != null) {
                val pts = JSONArray()
                for (i in 0 until forma.length()) { val p = forma.optJSONArray(i) ?: continue; pts.put(puntoJson(p.optDouble(0) + dx, p.optDouble(1) + dy)) }
                put("shape", JSONObject().put("points", pts))
            }
        }
    }

    private fun seTraslapan(a: Caja, b: Caja): Boolean = a.minX < b.maxX && b.minX < a.maxX && a.minY < b.maxY && b.minY < a.maxY

    /** ¿Alguna butaca queda encima de otra zona? Las de pie se comparan por su caja. */
    private fun chocan(a: Zona, b: Zona, escala: Double): Boolean {
        val pa = puntosDe(a)
        val pb = puntosDe(b)
        if (pa.isEmpty() || pb.isEmpty()) return false
        val ba = caja(pa)
        val bb = caja(pb)
        val alcance = 0.4 * escala
        val bbCrecida = Caja(bb.minX - alcance, bb.minY - alcance, bb.maxX + alcance, bb.maxY + alcance)
        if (!seTraslapan(ba, bbCrecida)) return false
        fun dentro(p: Punto, r: Caja) = p.x > r.minX && p.x < r.maxX && p.y > r.minY && p.y < r.maxY
        if (!a.conButacas && !b.conButacas) return seTraslapan(ba, bb)
        if (!a.conButacas) return pb.any { dentro(it, ba) }
        if (!b.conButacas) return pa.any { dentro(it, bb) }
        val celdas = HashMap<Long, MutableList<Punto>>()
        fun celda(v: Double): Long = floor(v / alcance).toLong()
        fun clave(i: Long, j: Long): Long = i * 4_000_003L + j
        for (p in pb) celdas.getOrPut(clave(celda(p.x), celda(p.y))) { ArrayList() } += p
        return pa.any { p ->
            val ci = celda(p.x); val cj = celda(p.y)
            var hay = false
            loop@ for (i in -1..1) for (j in -1..1) {
                val cerca = celdas[clave(ci + i, cj + j)] ?: continue
                if (cerca.any { q -> hypot(q.x - p.x, q.y - p.y) < alcance }) { hay = true; break@loop }
            }
            hay
        }
    }

    private fun choques(m: MapaEditable, escala: Double): Map<String, String> {
        val salida = LinkedHashMap<String, String>()
        m.zonas.forEachIndexed { i, a ->
            for (b in m.zonas.drop(i + 1)) if (chocan(a, b, escala)) salida["${a.id}|${b.id}"] = "«${a.nombre}» y «${b.nombre}»"
        }
        return salida
    }

    /** Zona nueva junto a otra (o al borde del mapa), buscando un hueco libre. */
    private fun construirZona(m: MapaEditable, op: OpEdicion.NuevaZona, cerca: Zona?, ids: Ids): Zona {
        val escala = m.escala
        val escenario = centroEscenario(m)
        val puntosCerca = if (cerca != null) puntosDe(cerca) else emptyList()
        val ref = if (puntosCerca.isNotEmpty()) caja(puntosCerca) else limitesDelMapa(m, 0.0)
        val centro = Punto((ref.minX + ref.maxX) / 2, (ref.minY + ref.maxY) / 2)
        val alejar = alejarse(escenario, centro)
        val derecha = derechaDe(alejar)
        val dir = when (op.lado) {
            LadoNueva.ATRAS -> alejar
            LadoNueva.FRENTE -> Punto(-alejar.x, -alejar.y)
            LadoNueva.DERECHA -> derecha
            LadoNueva.IZQUIERDA -> Punto(-derecha.x, -derecha.y)
        }
        val atravesadoX = derecha.x != 0.0
        val tramo = if (atravesadoX) ref.maxX - ref.minX else ref.maxY - ref.minY
        val natural = max(1, ceil(sqrt(op.lugares * 1.8)).toInt())
        val lateral = op.lado == LadoNueva.IZQUIERDA || op.lado == LadoNueva.DERECHA
        val cabe = if (lateral) natural else max(8, floor(tramo / (PASO_ASIENTO_M * escala)).toInt() + 1)
        val columnas = min(min(op.lugares, cabe), min(natural * 2, 60))
        // De pie: dos personas por metro cuadrado, en un rectángulo más ancho que hondo.
        val area = (op.lugares / 2.0) * escala * escala
        val ancho = if (op.conButacas) (columnas - 1) * PASO_ASIENTO_M * escala else sqrt(area * 1.8)
        val fondo = if (op.conButacas) (ceil(op.lugares.toDouble() / columnas).toInt() - 1) * PASO_FILA_M * escala else area / ancho
        val mitad = if (atravesadoX) Punto(ancho / 2, fondo / 2) else Punto(fondo / 2, ancho / 2)

        val holgura = 1.4 * escala
        var en = Punto(
            centro.x + dir.x * ((ref.maxX - ref.minX) / 2 + mitad.x + holgura),
            centro.y + dir.y * ((ref.maxY - ref.minY) / 2 + mitad.y + holgura),
        )
        val ocupadas = ArrayList<Caja>()
        for (z in m.zonas) { val p = puntosDe(z); if (p.isNotEmpty()) ocupadas += caja(p) }
        m.escenario?.let { s -> ocupadas += Caja(s.optDouble("x"), s.optDouble("y"), s.optDouble("x") + s.optDouble("width"), s.optDouble("y") + (if (s.has("depth")) s.optDouble("depth", 20.0) else 20.0)) }
        fun alrededor(p: Punto, pad: Double) = Caja(p.x - mitad.x - pad, p.y - mitad.y - pad, p.x + mitad.x + pad, p.y + mitad.y + pad)
        // Hacia el escenario no siempre cabe: si choca, se busca lugar hacia atrás.
        val empuje = if (op.lado == LadoNueva.FRENTE) alejar else dir
        for (i in 0 until 1000) {
            val propia = alrededor(en, 0.5 * escala)
            if (ocupadas.none { seTraslapan(propia, it) }) break
            en = Punto(en.x + empuje.x * escala, en.y + empuje.y * escala)
        }
        val elevacion = if (cerca != null && cerca.conButacas) cerca.asientos.sumOf { it.elevacion ?: 0.0 } / cerca.asientos.size else 0.0
        val usados = m.zonas.map { it.color }.toHashSet()
        val color = op.color ?: PALETA.firstOrNull { it !in usados } ?: PALETA[0]
        val nivel = cerca?.nivelId ?: m.raiz.optJSONObject("venue")?.optJSONArray("levels")?.optJSONObject(0)?.textoONulo("id")
        val meta = JSONObject().put("id", ids.siguiente()).put("name", op.nombre).put("slug", slugDe(op.nombre)).put("color", color)
        if (nivel != null) meta.put("levelId", nivel)
        return if (op.conButacas) {
            Zona(meta, retícula(en, alejar, columnas, op.lugares, escala, elevacion, ids))
        } else {
            meta.put("capacity", op.lugares).put("shape", JSONObject().put("points", rectangulo(alrededor(en, 0.0))))
            Zona(meta, emptyList())
        }
    }

    /**
     * Pone la zona que creció y recorre hacia atrás las que estorban, en cadena y todas lo mismo, para que el plano conserve
     * sus separaciones. Las que ya estaban encimadas antes no se tocan.
     */
    private fun ponerConEspacio(m: MapaEditable, crecida: Zona, lado: LadoFila, escenario: Punto, escala: Double): Pair<MapaEditable, List<String>> {
        val antes = m.zonas.first { it.id == crecida.id }
        val viejos = antes.asientos.map { it.id }.toHashSet()
        val nuevos = crecida.asientos.filter { it.id !in viejos }
        val alejar = alejarse(escenario, centroide(antes.asientos.map { Punto(it.x, it.y) }))
        fun a_lo_largo(p: Punto) = p.x * alejar.x + p.y * alejar.y
        fun alcance(pts: List<Punto>, maximo: Boolean): Double =
            pts.fold(if (maximo) Double.NEGATIVE_INFINITY else Double.POSITIVE_INFINITY) { mejor, p -> if (maximo) max(mejor, a_lo_largo(p)) else min(mejor, a_lo_largo(p)) }
        val ptsAntes = antes.asientos.map { Punto(it.x, it.y) }
        val ptsNuevos = nuevos.map { Punto(it.x, it.y) }
        val paso = if (lado == LadoFila.ATRAS) alcance(ptsNuevos, true) - alcance(ptsAntes, true) else alcance(ptsAntes, false) - alcance(ptsNuevos, false)
        val dx = alejar.x * paso
        val dy = alejar.y * paso
        val otras = m.zonas.filter { it.id != crecida.id }
        val st = m.escenario
        fun choca(z: Zona, lista: List<Zona>) = lista.filter { o -> chocan(z, o, escala) && !chocan(antes, o, escala) }
        val extra = Zona(crecida.meta, nuevos)
        val sobreEscenario = st != null && nuevos.any { p ->
            val sx = st.optDouble("x"); val sy = st.optDouble("y")
            p.x > sx && p.x < sx + st.optDouble("width") && p.y > sy && p.y < sy + (if (st.has("depth")) st.optDouble("depth", 20.0) else 20.0)
        }
        val colocadas = LinkedHashMap<String, Zona>()
        var inicio = extra
        // Hacia el escenario no se empuja a nadie: si no hay hueco, la zona entera se recorre hacia atrás.
        if (lado == LadoFila.FRENTE && paso > 0 && (sobreEscenario || choca(extra, otras).isNotEmpty())) {
            inicio = desplazarZona(crecida, dx, dy)
            colocadas[crecida.id] = inicio
        } else {
            colocadas[crecida.id] = crecida
        }
        val cola = ArrayDeque<Zona>()
        if (paso > 0) cola.add(inicio)
        while (cola.isNotEmpty()) {
            val actual = cola.removeFirst()
            for (otra in otras) {
                if (otra.bloqueada || colocadas.containsKey(otra.id)) continue
                if (!chocan(actual, otra, escala) || chocan(antes, otra, escala)) continue
                val original = m.zonas.first { it.id == actual.id }
                if (chocan(original, otra, escala)) continue
                val movida = desplazarZona(otra, dx, dy)
                colocadas[otra.id] = movida
                cola.add(movida)
            }
        }
        val movidas = colocadas.values.filter { it.id != crecida.id }.map { it.nombre }
        return m.conZonas(m.zonas.map { colocadas[it.id] ?: it }) to movidas
    }

    private fun plazasPedidas(aforo: Int): Int = when {
        aforo <= 0 -> 0
        aforo <= 25 -> 1
        aforo <= 50 -> 2
        aforo <= 100 -> 4
        aforo <= 300 -> 5 + ceil((aforo - 100) / 100.0).toInt()
        aforo <= 500 -> 7 + ceil((aforo - 300) / 100.0).toInt()
        else -> ceil(aforo * 0.01).toInt()
    }

    private fun sillasDeRuedas(m: MapaEditable): Int = m.zonas.sumOf { z -> z.asientos.count { it.esSillaDeRuedas } }

    /** Convierte butacas de una zona en plazas de silla de ruedas con su acompañante (las de la última fila, de la orilla). */
    private fun plazasAccesibles(z: Zona, cuantas: Int): Zona {
        if (cuantas <= 0 || z.asientos.isEmpty()) return z
        val porFila = LinkedHashMap<String, MutableList<Asiento>>()
        for (a in z.asientos) porFila.getOrPut(a.fila ?: "") { ArrayList() } += a
        val claves = porFila.keys.toList()
        val parchadas = HashMap<String, Asiento>()
        val cursor = claves.size - 1
        for (hechas in 0 until cuantas) {
            var colocada = false
            var intento = 0
            while (intento < claves.size && !colocada) {
                val clave = claves[((cursor - intento) % claves.size + claves.size) % claves.size]
                val libres = porFila[clave].orEmpty().filter { it.id !in parchadas && !it.esAccesible }
                if (libres.size >= 2) {
                    val grupo = libres.takeLast(2).reversed()
                    val silla = grupo[0]
                    val acompanante = grupo[1]
                    parchadas[silla.id] = silla.conMetadatos { put("accessible", true); put("accessibleKind", "wheelchair"); put("companionSeatIds", JSONArray().put(acompanante.id)) }
                    parchadas[acompanante.id] = acompanante.conMetadatos { put("accessible", true); put("accessibleKind", "companion"); put("companionOf", silla.id) }
                    colocada = true
                }
                intento += 1
            }
            if (!colocada) break
        }
        return z.conAsientos(z.asientos.map { parchadas[it.id] ?: it })
    }

    private fun agregarAccesibles(m: MapaEditable, zonaId: String?, cuantas: Int): MapaEditable {
        val zonas = m.zonas.filter { it.asientos.size > 1 && !it.bloqueada && (zonaId == null || it.id == zonaId) }
        val total = zonas.sumOf { it.asientos.size }
        val reparto = HashMap<String, Int>()
        var quedan = cuantas
        for (z in zonas.sortedByDescending { it.asientos.size }) {
            val propias = min(quedan, ceil(z.asientos.size.toDouble() / total * cuantas).toInt())
            reparto[z.id] = propias
            quedan -= propias
        }
        return m.conZonas(m.zonas.map { z -> if ((reparto[z.id] ?: 0) > 0) plazasAccesibles(z, reparto.getValue(z.id)) else z })
    }

    private fun conSlugsUnicos(m: MapaEditable): MapaEditable {
        val usados = HashSet<String>()
        return m.conZonas(
            m.zonas.map { z ->
                val base = z.slug.ifEmpty { slugDe(z.nombre) }
                var slug = base
                var i = 2
                while (slug in usados) { slug = "$base-$i"; i += 1 }
                usados += slug
                if (slug == z.slug) z else z.conMeta { put("slug", slug) }
            },
        )
    }

    private fun convertir(z: Zona, conButacas: Boolean, cuantos: Int, escenario: Punto, escala: Double, ids: Ids): Zona {
        val b = caja(puntosDe(z))
        if (!conButacas) {
            val pad = 0.3 * escala
            return z.conAsientos(emptyList()) {
                remove("blocks")
                put("capacity", cuantos)
                put("shape", JSONObject().put("points", rectangulo(Caja(b.minX - pad, b.minY - pad, b.maxX + pad, b.maxY + pad))))
            }
        }
        val centro = Punto((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2)
        val alejar = alejarse(escenario, centro)
        val atravesadoX = alejar.y != 0.0
        val ancho = if (atravesadoX) b.maxX - b.minX else b.maxY - b.minY
        val fondo = if (atravesadoX) b.maxY - b.minY else b.maxX - b.minX
        val porFila = max(1, floor(ancho / (PASO_ASIENTO_M * escala)).toInt())
        val lugar = porFila * max(1, floor(fondo / (PASO_FILA_M * escala)).toInt())
        // Si no caben a paso normal, crece parejo en ancho y fondo en vez de alargarse.
        val columnas = if (lugar < cuantos) ceil(porFila * sqrt(cuantos.toDouble() / lugar)).toInt() else porFila
        val asientos = retícula(centro, alejar, min(columnas, cuantos), cuantos, escala, 0.0, ids)
        return z.conAsientos(asientos) { remove("blocks"); remove("capacity"); remove("shape") }
    }

    private fun unirAsientos(zonas: List<Zona>): List<Asiento> {
        // Dos zonas pueden tener fila A: la segunda recibe otra etiqueta para que no haya butacas repetidas.
        val siguiente = fabricaDeFilas(zonas.flatMap { it.asientos })
        val usadas = HashSet<String>()
        val salida = ArrayList<Asiento>()
        for (z in zonas) {
            val propias = LinkedHashMap<String, String>()
            for (a in z.asientos) {
                val fila = a.fila ?: "A"
                val nueva = propias.getOrPut(fila) { if (fila in usadas) siguiente() else fila }
                salida += if (nueva == fila) a else a.conFila(nueva, "$nueva-${a.etiqueta.substringAfterLast('-')}")
            }
            usadas += propias.values
        }
        return salida
    }

    /* ── resumen para la IA ── */

    /** Lo que la IA ve del mapa: una línea por zona. Las claves `z1…` siguen el orden de `zonas`. */
    fun resumir(m: MapaEditable): List<ResumenZona> {
        val escenario = centroEscenario(m)
        val centros = m.zonas.map { z -> puntosDe(z).takeIf { it.isNotEmpty() }?.let { centroide(it) } ?: escenario }
        val distancias = centros.map { hypot(it.x - escenario.x, it.y - escenario.y) }
        val ordenadas = distancias.sorted()
        val b = limitesDelMapa(m, 0.0)
        val medio = Punto((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2)
        val derecha = derechaDe(alejarse(escenario, medio))
        val ancho = if (derecha.x != 0.0) b.ancho else b.alto
        return m.zonas.mapIndexed { i, z ->
            val c = centros[i]
            val rango = if (ordenadas.size > 1) ordenadas.indexOf(distancias[i]).toDouble() / (ordenadas.size - 1) else 0.0
            val hondo = if (rango < 0.34) "cerca del escenario" else if (rango < 0.67) "en medio" else "al fondo"
            val desvio = (c.x - escenario.x) * derecha.x + (c.y - escenario.y) * derecha.y
            val lado = if (abs(desvio) <= ancho * 0.15) "centro" else if (desvio > 0) "derecha" else "izquierda"
            ResumenZona(
                nombre = z.nombre,
                conButacas = z.conButacas,
                capacidad = z.capacidad,
                filas = z.asientos.map { it.fila ?: "A" }.toSet().size,
                lugar = "$hondo, $lado",
                bloqueada = z.bloqueada,
            )
        }
    }

    fun resumenJson(m: MapaEditable): JSONArray = JSONArray().also { a -> resumir(m).forEach { a.put(it.aJson()) } }

    /* ── aplicar ── */

    /** Aplica las operaciones sobre una copia. Las claves `z1…` siempre hablan del mapa original. */
    fun aplicar(origen: MapaEditable, ops: List<OpEdicion>, prefijo: String = "ia" + java.util.UUID.randomUUID().toString().take(8)): ResultadoEdicion {
        val ids = Ids(prefijo)
        val refs: Map<String, String> = origen.zonas.mapIndexed { i, z -> "z${i + 1}" to z.id }.toMap()
        val hecho = ArrayList<String>()
        val omitido = ArrayList<String>()
        val recorridas = LinkedHashSet<String>()
        var m = origen

        ops.firstOrNull { it is OpEdicion.Reconstruir }?.let { op ->
            val r = op as OpEdicion.Reconstruir
            if (origen.zonas.any { it.bloqueada }) return ResultadoEdicion(origen, emptyList(), listOf("El mapa tiene zonas bloqueadas: no se puede rehacer completo."))
            return ResultadoEdicion(origen, emptyList(), emptyList(), reconstruir = r)
        }

        fun buscar(ref: String?): Zona? = ref?.let { r -> m.zonas.firstOrNull { it.id == refs[r] } }
        fun poner(z: Zona) { m = m.conZonas(m.zonas.map { if (it.id == z.id) z else it }) }

        for (op in ops) {
            when (op) {
                is OpEdicion.Reconstruir -> Unit
                is OpEdicion.NuevaZona -> {
                    m = m.conZonas(m.zonas + construirZona(m, op, buscar(op.cerca), ids))
                    hecho += "Zona nueva «${op.nombre}» con ${miles(op.lugares)} lugares"
                }
                is OpEdicion.Accesibles -> {
                    val faltan = op.plazas ?: (plazasPedidas(m.zonas.sumOf { it.asientos.size }) - sillasDeRuedas(m))
                    val antes = sillasDeRuedas(m)
                    val siguiente = if (faltan > 0) agregarAccesibles(m, buscar(op.zona)?.id, faltan) else m
                    val agregadas = sillasDeRuedas(siguiente) - antes
                    if (agregadas > 0) {
                        m = siguiente
                        hecho += "$agregadas ${if (agregadas == 1) "plaza" else "plazas"} de silla de ruedas con acompañante"
                    } else {
                        omitido += if (faltan > 0) "No hay butacas libres para plazas de silla de ruedas." else "El mapa ya tiene las plazas de silla de ruedas que pide su aforo."
                    }
                }
                is OpEdicion.Unir -> {
                    val zonas = op.zonas.mapNotNull { buscar(it) }
                    val nombres = zonas.joinToString(" y ") { "«${it.nombre}»" }
                    when {
                        zonas.size < 2 -> omitido += "No se pudo formar «${op.nombre}»: falta una zona."
                        zonas.any { it.bloqueada } -> omitido += "$nombres: hay una zona bloqueada."
                        zonas.any { !it.conButacas } -> omitido += "$nombres: solo se unen zonas con butacas."
                        else -> {
                            val sobran = zonas.drop(1).map { it.id }.toHashSet()
                            poner(zonas[0].conAsientos(unirAsientos(zonas)) { put("name", op.nombre); put("slug", slugDe(op.nombre)); remove("blocks") })
                            m = m.conZonas(m.zonas.filter { it.id !in sobran })
                            hecho += "$nombres ahora son «${op.nombre}»"
                        }
                    }
                }
                else -> {
                    val ref = when (op) {
                        is OpEdicion.Renombrar -> op.zona; is OpEdicion.Quitar -> op.zona; is OpEdicion.Capacidad -> op.zona
                        is OpEdicion.MasFilas -> op.zona; is OpEdicion.MenosFilas -> op.zona; is OpEdicion.Mover -> op.zona
                        is OpEdicion.Convertir -> op.zona; is OpEdicion.Recolorear -> op.zona
                        else -> null
                    }
                    val zona = buscar(ref)
                    if (zona == null) { omitido += "Una de las zonas ya no está en el mapa."; continue }
                    if (zona.bloqueada && op !is OpEdicion.Recolorear) { omitido += "«${zona.nombre}» está bloqueada."; continue }
                    val escala = m.escala
                    val escenario = centroEscenario(m)
                    val antes = zona.capacidad
                    fun crecer(de: Zona, a: Zona, lado: LadoFila) {
                        if (a.asientos.size <= de.asientos.size) { poner(a); return }
                        val (nuevo, movidas) = ponerConEspacio(m, a, lado, escenario, escala)
                        m = nuevo
                        recorridas += movidas
                    }
                    when (op) {
                        is OpEdicion.Renombrar -> { poner(zona.conMeta { put("name", op.nombre); put("slug", slugDe(op.nombre)) }); hecho += "«${zona.nombre}» ahora se llama «${op.nombre}»" }
                        is OpEdicion.Recolorear -> { poner(zona.conMeta { put("color", op.color) }); hecho += "Color nuevo en «${zona.nombre}»" }
                        is OpEdicion.Quitar -> { m = m.conZonas(m.zonas.filter { it.id != zona.id }); hecho += "Se quitó «${zona.nombre}» (${miles(antes)} lugares)" }
                        is OpEdicion.Capacidad -> { crecer(zona, ajustarAforo(zona, op.lugares, escenario, escala, ids), LadoFila.ATRAS); hecho += "«${zona.nombre}»: de ${miles(antes)} a ${miles(op.lugares)} lugares" }
                        is OpEdicion.MasFilas -> {
                            if (!zona.conButacas) { omitido += "«${zona.nombre}» es de pie: no tiene filas."; continue }
                            val nuevas = filasNuevas(zona, op.filas, op.lado, escenario, escala, ids)
                            crecer(zona, zona.conAsientos(zona.asientos + nuevas) { remove("blocks") }, op.lado)
                            hecho += "«${zona.nombre}»: ${op.filas} ${if (op.filas == 1) "fila" else "filas"} más (${miles(antes + nuevas.size)} lugares)"
                        }
                        is OpEdicion.MenosFilas -> {
                            val filas = filasDe(zona, escenario)
                            if (filas.size <= op.filas) { omitido += "«${zona.nombre}» tiene ${filas.size} filas: no se quitaron ${op.filas}."; continue }
                            val corte = if (op.lado == LadoFila.ATRAS) filas.takeLast(op.filas) else filas.take(op.filas)
                            val fuera = corte.flatMap { it.asientos }.map { it.id }.toHashSet()
                            val quedan = zona.asientos.filter { it.id !in fuera }
                            poner(zona.conAsientos(quedan) { remove("blocks") })
                            hecho += "«${zona.nombre}»: ${op.filas} ${if (op.filas == 1) "fila" else "filas"} menos (${miles(quedan.size)} lugares)"
                        }
                        is OpEdicion.Mover -> {
                            val pts = puntosDe(zona)
                            if (pts.isEmpty()) { omitido += "«${zona.nombre}» no tiene dibujo que mover."; continue }
                            val alejar = alejarse(escenario, centroide(pts))
                            val derecha = derechaDe(alejar)
                            val dir = when (op.lado) {
                                LadoMover.LEJOS_DEL_ESCENARIO -> alejar
                                LadoMover.HACIA_ESCENARIO -> Punto(-alejar.x, -alejar.y)
                                LadoMover.DERECHA -> derecha
                                LadoMover.IZQUIERDA -> Punto(-derecha.x, -derecha.y)
                            }
                            poner(desplazarZona(zona, dir.x * op.metros * escala, dir.y * op.metros * escala))
                            hecho += "«${zona.nombre}» se movió ${trimM(op.metros)} m"
                        }
                        is OpEdicion.Convertir -> {
                            if (zona.conButacas == op.conButacas) { omitido += "«${zona.nombre}» ya es ${if (op.conButacas) "con butacas" else "de pie"}."; continue }
                            val cuantos = op.lugares ?: antes
                            if (puntosDe(zona).isEmpty() || cuantos == 0) { omitido += "«${zona.nombre}» no tiene dibujo."; continue }
                            poner(convertir(zona, op.conButacas, cuantos, escenario, escala, ids))
                            hecho += "«${zona.nombre}» ahora es ${if (op.conButacas) "con butacas" else "de pie"} (${miles(cuantos)} lugares)"
                        }
                        else -> Unit
                    }
                }
            }
        }

        val total = m.zonas.sumOf { it.capacidad }
        if (total > MAX_LUGARES_MAPA) return ResultadoEdicion(origen, emptyList(), listOf("El mapa pasaría de ${miles(MAX_LUGARES_MAPA)} lugares."))
        if (hecho.isEmpty()) return ResultadoEdicion(origen, hecho, omitido)
        if (recorridas.isNotEmpty()) {
            val nombres = recorridas.joinToString(", ") { "«$it»" }
            hecho += "Se ${if (recorridas.size == 1) "recorrió" else "recorrieron"} $nombres para hacer lugar"
        }
        val escala = m.escala
        val antesChoques = choques(origen, escala)
        for ((clave, nombres) in choques(m, escala)) if (clave !in antesChoques) omitido += "Revisa $nombres: quedaron encimadas."
        m = conSlugsUnicos(m)
        if (m.zonas.isNotEmpty()) {
            val b = limitesDelMapa(m, 40.0)
            val raiz = copiarJson(m.raiz)
            raiz.put("viewport", JSONObject().put("minX", b.minX).put("minY", b.minY).put("width", max(b.ancho, 80.0)).put("height", max(b.alto, 80.0)))
            m = MapaEditable(raiz, m.zonas)
        }
        return ResultadoEdicion(m, hecho, omitido)
    }

    private fun trimM(v: Double): String = if (v == floor(v)) v.toLong().toString() else v.toString()

    /** Renombra zonas por orden (`names[i]` → zona i), para el mapa nuevo de una plantilla («rebuild» con nombres). */
    fun nombrarZonas(m: MapaEditable, nombres: List<String>): MapaEditable =
        m.conZonas(m.zonas.mapIndexed { i, z -> nombres.getOrNull(i)?.takeIf { it.isNotBlank() }?.let { n -> z.conMeta { put("name", n); put("slug", slugDe(n)) } } ?: z })

    /** Cambio directo de nombre de una zona (sin IA). */
    fun renombrar(m: MapaEditable, zonaId: String, nombre: String): MapaEditable {
        val limpio = nombre.trim().take(60)
        if (limpio.isEmpty()) return m
        return conSlugsUnicos(m.conZonas(m.zonas.map { z -> if (z.id == zonaId) z.conMeta { put("name", limpio); put("slug", slugDe(limpio)) } else z }))
    }

    /** Cambio directo de color de una zona (hexadecimal `#rrggbb`); un color que no cuadra no cambia nada. */
    fun recolorear(m: MapaEditable, zonaId: String, color: String): MapaEditable {
        if (!Regex("^#[0-9a-fA-F]{6}$").matches(color)) return m
        return m.conZonas(m.zonas.map { z -> if (z.id == zonaId) z.conMeta { put("color", color) } else z })
    }

    /** Niveles de precio que ofrece la pantalla (igual que iOS): del 1 (el más caro) al 5. */
    val NIVELES_PRECIO: IntRange = 1..5

    /**
     * Fija el nivel de precio de una zona (`priceRank`); `null` lo quita. Un nivel fuera de 1 a 5, una zona que no existe
     * o un nivel que ya estaba no cambian nada (devuelve el mismo mapa, para que no quede un paso falso en el historial).
     */
    fun nivelDePrecio(m: MapaEditable, zonaId: String, nivel: Int?): MapaEditable {
        if (nivel != null && nivel !in NIVELES_PRECIO) return m
        val zona = m.zonas.firstOrNull { it.id == zonaId } ?: return m
        if (zona.nivelPrecio == nivel) return m
        return m.conZonas(m.zonas.map { z ->
            if (z.id != zonaId) z else z.conMeta { if (nivel == null) remove("priceRank") else put("priceRank", nivel) }
        })
    }

    /**
     * Protege una zona de la IA (`locked`): la IA solo puede cambiarle el color. Al quitarla se borra la marca, no se guarda `false`
     * (así el mapa no cambia de forma para quien no la usa). Sin cambio real devuelve el mismo mapa.
     */
    fun proteger(m: MapaEditable, zonaId: String, protegida: Boolean): MapaEditable {
        val zona = m.zonas.firstOrNull { it.id == zonaId } ?: return m
        if (zona.bloqueada == protegida) return m
        return m.conZonas(m.zonas.map { z ->
            if (z.id != zonaId) z else z.conMeta { if (protegida) put("locked", true) else remove("locked") }
        })
    }
}

/* ── Deshacer y rehacer ── */

/** Un cambio hecho: cómo estaba el mapa antes y cómo se llama el cambio («Quitar fila», «Cambio de color»…). */
class PasoHistorial(val mapa: MapaEditable, val etiqueta: String)

/**
 * La historia de un mapa en edición. Inmutable: cada cambio devuelve otra historia (sirve directo como estado de Compose).
 * Cada paso guarda el mapa entero, pero comparte por referencia todas las zonas que no cambiaron, así que 50 pasos cuestan poco.
 * `guardado` es el mapa tal como está en el servidor: `sinGuardar` dice si hay algo que guardar.
 */
class HistorialMapa private constructor(
    val actual: MapaEditable,
    private val pasado: List<PasoHistorial>,
    private val futuro: List<PasoHistorial>,
    val guardado: MapaEditable?,
) {
    constructor(inicial: MapaEditable) : this(inicial, emptyList(), emptyList(), inicial)

    val sinGuardar: Boolean get() = actual !== guardado
    val puedeDeshacer: Boolean get() = pasado.isNotEmpty()
    val puedeRehacer: Boolean get() = futuro.isNotEmpty()
    val etiquetaDeshacer: String? get() = pasado.lastOrNull()?.etiqueta
    val etiquetaRehacer: String? get() = futuro.lastOrNull()?.etiqueta

    fun registrar(nuevo: MapaEditable, etiqueta: String): HistorialMapa {
        if (nuevo === actual) return this
        val p = (pasado + PasoHistorial(actual, etiqueta)).takeLast(MAXIMO)
        return HistorialMapa(nuevo, p, emptyList(), guardado)
    }

    fun deshacer(): HistorialMapa {
        val ultimo = pasado.lastOrNull() ?: return this
        return HistorialMapa(ultimo.mapa, pasado.dropLast(1), futuro + PasoHistorial(actual, ultimo.etiqueta), guardado)
    }

    fun rehacer(): HistorialMapa {
        val siguiente = futuro.lastOrNull() ?: return this
        return HistorialMapa(siguiente.mapa, pasado + PasoHistorial(actual, siguiente.etiqueta), futuro.dropLast(1), guardado)
    }

    /** El servidor ya tiene `mapa` (guardado, o traído de una plantilla): queda como punto de partida y se puede deshacer hasta lo anterior. */
    fun guardadoComo(mapa: MapaEditable, etiqueta: String? = null): HistorialMapa =
        if (etiqueta == null) HistorialMapa(mapa, pasado, emptyList(), mapa)
        else HistorialMapa(mapa, (pasado + PasoHistorial(actual, etiqueta)).takeLast(MAXIMO), emptyList(), mapa)

    companion object { const val MAXIMO = 50 }
}
