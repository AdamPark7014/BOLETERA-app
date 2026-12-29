package mx.boletera.mobile.data

import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.cos
import kotlin.math.floor
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sin
import kotlin.math.sqrt

/*
 * Un cuadrito por lugar en las zonas sin butaca numerada: el plano trae el contorno y el cupo, y aquí se acomodan en filas tantos
 * lugares como dice el cupo. Es dibujo: no tienen número ni se eligen uno por uno. Las cuentas son las de la web y el 3D
 * (`packages/venue-engine/src/geometry/lugares-zona.ts`); si cambian allá, cambian aquí y en `LugaresDeZona.swift`.
 */

/** Una zona sin butacas: `poligono` es x0, y0, x1, y1…; `grada` = está sobre el piso y lleva pasillos. */
class ZonaConCupo(val poligono: FloatArray, val cupo: Int, val grada: Boolean)

/** El escenario o la pista hacia donde miran los lugares. `giro` en grados. */
class FocoDeLugares(val x: Double, val y: Double, val ancho: Double, val fondo: Double, val giro: Double = 0.0)

/** Lugares seguidos de una fila, de pasillo a pasillo: del trazo `desde`, `cuantos`. Los límites sirven para no pintar lo que no se ve. */
class TramoDeLugares(val desde: Int, val cuantos: Int, val limites: LimitesMapa)

class LugaresDeZona(
    /** Cuatro números por lugar: un trazo corto de `lado` de largo que, pintado con `lado` de grueso, es su cuadrito. */
    val trazos: FloatArray,
    val tramos: List<TramoDeLugares>,
    /** Distancia entre dos lugares de una fila, en unidades del plano. */
    val paso: Float,
    /** Dónde va el nombre de una zona que rodea al escenario: su centro cae en el escenario y no en ella. */
    val rotulo: Pair<Float, Float>?,
) {
    val total: Int get() = trazos.size / 4
    val lado: Float get() = paso * LADO

    companion object {
        /** Lado del cuadrito, en proporción al paso. */
        const val LADO = 0.68f

        /** Desde este paso en pantalla (dp) se distinguen los cuadritos; antes se vería una mancha. */
        const val PASO_VISIBLE_DP = 1.7f
    }
}

private const val FONDO_POR_PASO = 1.5
private const val ENTRE_PASILLOS = 26
private const val TAU = PI * 2

private class Tramo(val a: Double, val b: Double)
private class TramoConCupo(val a: Double, val b: Double, var n: Int)
private class Fila(val a: Double, val b: Double, val tramos: List<TramoConCupo>, val piso: List<Tramo>)
private class PuntoDeFila(val x: Double, val y: Double)

/** Coordenadas de fila: `s` a lo ancho (o ángulo) y `d` alejándose del escenario (o radio). */
private class Marco(
    val anillo: Boolean,
    val d0: Double,
    val d1: Double,
    val s0: Double,
    val s1: Double,
    val tramos: (Double, Double) -> List<Tramo>,
    val punto: (Double, Double) -> PuntoDeFila,
    val frente: (Double) -> PuntoDeFila,
)

private fun areaDe(p: List<PuntoDeFila>): Double {
    var a = 0.0
    var j = p.size - 1
    for (i in p.indices) { a += p[j].x * p[i].y - p[i].x * p[j].y; j = i }
    return abs(a / 2)
}

private fun dentro(x: Double, y: Double, p: List<PuntoDeFila>): Boolean {
    var si = false
    var j = p.size - 1
    for (i in p.indices) {
        if ((p[i].y > y) != (p[j].y > y) && x < (p[j].x - p[i].x) * (y - p[i].y) / (p[j].y - p[i].y) + p[i].x) si = !si
        j = i
    }
    return si
}

private fun cortes(p: List<PuntoDeFila>, k: Double): List<Tramo> {
    val xs = ArrayList<Double>()
    var j = p.size - 1
    for (i in p.indices) {
        if ((p[i].y > k) != (p[j].y > k)) xs += p[i].x + (p[j].x - p[i].x) * (k - p[i].y) / (p[j].y - p[i].y)
        j = i
    }
    xs.sort()
    return (0 until xs.size - 1 step 2).map { Tramo(xs[it], xs[it + 1]) }
}

private fun cruce(a: List<Tramo>, b: List<Tramo>): List<Tramo> = a.flatMap { p ->
    b.mapNotNull { q -> Tramo(max(p.a, q.a), min(p.b, q.b)).takeIf { it.b > it.a } }
}

private fun marcoDe(p: List<PuntoDeFila>, foco: FocoDeLugares): Marco {
    val cx = foco.x + foco.ancho / 2
    val cy = foco.y + foco.fondo / 2
    // La zona rodea al escenario si por los cuatro lados hay contorno y el centro queda fuera de ella.
    val lados = p.map { (if (it.x >= cx) 1 else 0) + (if (it.y >= cy) 2 else 0) }.toSet().size
    if (p.size >= 24 && lados == 4 && !dentro(cx, cy, p)) {
        val radios = p.map { hypot(it.x - cx, it.y - cy) }
        val d0 = radios.min()
        val d1 = radios.max()
        val punto = { a: Double, r: Double -> PuntoDeFila(cx + cos(a) * r, cy + sin(a) * r) }
        val n = 720
        val lleno = BooleanArray(n) { val q = punto(it.toDouble() / n * TAU, (d0 + d1) / 2); dentro(q.x, q.y, p) }
        val inicio = lleno.indices.firstOrNull { lleno[it] && !lleno[(it + n - 1) % n] }
        val arcos = ArrayList<Tramo>()
        if (inicio == null) arcos += Tramo(0.0, TAU)
        else {
            var desde = -1
            for (k in 0..n) {
                val v = k < n && lleno[(inicio + k) % n]
                if (v && desde < 0) desde = k
                if (!v && desde >= 0) {
                    arcos += Tramo((inicio + desde).toDouble() / n * TAU, (inicio + k - 1).toDouble() / n * TAU)
                    desde = -1
                }
            }
        }
        return Marco(true, d0, d1, 0.0, TAU, { _, _ -> arcos }, punto, { a -> PuntoDeFila(-cos(a), -sin(a)) })
    }
    // Filas rectas, paralelas al lado del escenario que le queda a la zona.
    val giro = foco.giro * PI / 180
    val ux = cos(giro)
    val uy = sin(giro)
    val local = p.map { PuntoDeFila((it.x - cx) * ux + (it.y - cy) * uy, -(it.x - cx) * uy + (it.y - cy) * ux) }
    val mx = (local.minOf { it.x } + local.maxOf { it.x }) / 2
    val my = (local.minOf { it.y } + local.maxOf { it.y }) / 2
    val aLosLados = max(0.0, abs(mx) - foco.ancho / 2) > max(0.0, abs(my) - foco.fondo / 2)
    val sentido = if ((if (aLosLados) mx else my) < 0) -1.0 else 1.0
    val enMarco = local.map { if (aLosLados) PuntoDeFila(it.y, it.x * sentido) else PuntoDeFila(it.x, it.y * sentido) }
    val alPlano = { a: Double, b: Double -> PuntoDeFila(a * ux - b * uy, a * uy + b * ux) }
    val frente = if (aLosLados) alPlano(-sentido, 0.0) else alPlano(0.0, -sentido)
    return Marco(
        anillo = false,
        d0 = enMarco.minOf { it.y },
        d1 = enMarco.maxOf { it.y },
        s0 = enMarco.minOf { it.x },
        s1 = enMarco.maxOf { it.x },
        tramos = { a, b -> val e = (b - a) * 0.02; cruce(cortes(enMarco, a + e), cortes(enMarco, b - e)) },
        punto = { s, d ->
            val q = if (aLosLados) alPlano(d * sentido, s) else alPlano(s, d * sentido)
            PuntoDeFila(cx + q.x, cy + q.y)
        },
        frente = { frente },
    )
}

/** Las filas que caben con ese paso. En las gradas deja pasillos alineados hacia el escenario, como en un recinto. */
private fun filasCon(m: Marco, paso: Double, grada: Boolean): List<Fila> {
    val hondo = m.d1 - m.d0
    val n = max(1, floor(hondo / (paso * FONDO_POR_PASO)).toInt())
    val fondo = hondo / n
    val pasillo = if (grada) paso * 2.2 else if (m.anillo) paso * 2 else 0.0
    val gajos = when {
        m.anillo -> if (grada) 16 else 4
        grada -> max(1, ((m.s1 - m.s0) / (paso * ENTRE_PASILLOS)).roundToInt())
        else -> 1
    }
    val w = (m.s1 - m.s0) / gajos
    return List(n) { i ->
        val a = m.d0 + i * fondo
        val b = a + fondo
        val escala = if (m.anillo) (a + b) / 2 else 1.0
        val media = pasillo / 2 / escala
        val piso = m.tramos(a, b)
        val tramos = ArrayList<TramoConCupo>()
        for (t in piso) {
            val base = if (m.anillo) floor(t.a / w) * w else m.s0
            for (g in 0 until gajos + (if (m.anillo) 1 else 0)) {
                val s0 = max(t.a, base + g * w + (if (g > 0 || m.anillo) media else 0.0))
                val s1 = min(t.b, base + (g + 1) * w - (if (g < gajos - 1 || m.anillo) media else 0.0))
                val caben = floor((s1 - s0) * escala / paso + 1e-6).toInt()
                if (caben > 0) tramos += TramoConCupo(s0, s1, caben)
            }
        }
        Fila(a, b, tramos, piso)
    }
}

private fun cuenta(filas: List<Fila>): Int = filas.sumOf { f -> f.tramos.sumOf { it.n } }

/** Acomoda el cupo de una zona; null si no hay cupo o el contorno no encierra nada. */
fun lugaresDeZona(z: ZonaConCupo, foco: FocoDeLugares): LugaresDeZona? {
    val p = List(z.poligono.size / 2) { PuntoDeFila(z.poligono[it * 2].toDouble(), z.poligono[it * 2 + 1].toDouble()) }
    if (z.cupo <= 0 || p.size < 3 || p.any { !it.x.isFinite() || !it.y.isFinite() }) return null
    val area = areaDe(p)
    if (area <= 0) return null
    val m = marcoDe(p, foco)
    // El paso más amplio con el que cabe el cupo completo.
    var paso = sqrt(area / z.cupo) * 0.2
    var alto = sqrt(area / z.cupo) * 1.2
    repeat(26) {
        val medio = (paso + alto) / 2
        if (cuenta(filasCon(m, medio, z.grada)) >= z.cupo) paso = medio else alto = medio
    }
    val filas = filasCon(m, paso, z.grada)
    // Lo que sobra se quita parejo, para no dejar una fila a medias.
    var sobra = cuenta(filas) - z.cupo
    var vuelta = 0
    while (sobra > 0 && vuelta < 400) {
        for (f in filas.asReversed()) {
            if (sobra <= 0) break
            val t = f.tramos.getOrNull(vuelta % max(1, f.tramos.size)) ?: continue
            if (t.n > 1) { t.n--; sobra-- }
        }
        vuelta++
    }

    val trazos = FloatArray(cuenta(filas) * 4)
    val tramos = ArrayList<TramoDeLugares>()
    val media = paso * LugaresDeZona.LADO / 2
    var k = 0
    for (f in filas) {
        val medio = (f.a + f.b) / 2
        val escala = if (m.anillo) medio else 1.0
        for (t in f.tramos) {
            val desde = k / 4
            var minX = Double.POSITIVE_INFINITY; var minY = Double.POSITIVE_INFINITY
            var maxX = Double.NEGATIVE_INFINITY; var maxY = Double.NEGATIVE_INFINITY
            for (i in 0 until t.n) {
                val s = (t.a + t.b) / 2 + (i - (t.n - 1) / 2.0) * paso / escala
                val q = m.punto(s, medio)
                val v = m.frente(s)
                trazos[k++] = (q.x + v.y * media).toFloat(); trazos[k++] = (q.y - v.x * media).toFloat()
                trazos[k++] = (q.x - v.y * media).toFloat(); trazos[k++] = (q.y + v.x * media).toFloat()
                minX = min(minX, q.x); maxX = max(maxX, q.x); minY = min(minY, q.y); maxY = max(maxY, q.y)
            }
            tramos += TramoDeLugares(
                desde, t.n,
                LimitesMapa((minX - paso).toFloat(), (minY - paso).toFloat(), (maxX + paso).toFloat(), (maxY + paso).toFloat()),
            )
        }
    }
    return LugaresDeZona(trazos, tramos, paso.toFloat(), if (m.anillo) rotuloDeAnillo(m, filas) else null)
}

/** Arriba del anillo, a media zona. */
private fun rotuloDeAnillo(m: Marco, filas: List<Fila>): Pair<Float, Float>? {
    val f = filas[(filas.size - 1) / 2]
    val arco = f.piso.firstOrNull() ?: return null
    val n = max(1, ceil((arco.b - arco.a) / 0.065).toInt())
    val angulo = (0..n).map { arco.a + (arco.b - arco.a) * it / n }.minBy { m.punto(it, f.a).y }
    val q = m.punto(angulo, if (filas.size % 2 == 1) (f.a + f.b) / 2 else f.b)
    return q.x.toFloat() to q.y.toFloat()
}
