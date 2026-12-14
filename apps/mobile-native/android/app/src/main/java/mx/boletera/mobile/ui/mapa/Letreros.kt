package mx.boletera.mobile.ui.mapa

import kotlin.math.abs

/*
 * Letreros del mapa (capataz §2o: «legibles a cualquier zoom, sin encimarse, nombres de zona completos»).
 *
 * Cada zona ofrece varias formas de su letrero, de la más completa a la más corta («Platea 103 · $2,457»,
 * «Platea 103», «103 · $2,457», «103»). Se colocan por prioridad: primero la elegida, luego las que se venden y
 * las más grandes. Un letrero entra solo si cabe dentro de su zona, dentro del marco y sin tocar a otro ya
 * puesto; si ninguna forma cabe, la zona se queda sin letrero (el lector de pantalla y la pastilla siguen
 * diciendo todo). El tamaño de la letra no cambia con el zoom: nunca baja de 11 sp.
 * Funciones puras: se prueban en la JVM y se llevan igual a iOS.
 */

/** Una forma del letrero, ya medida en píxeles. */
class VarianteLetrero(val lineas: List<String>, val ancho: Float, val alto: Float)

class CandidatoLetrero(
    val clave: String,
    /** Centro donde se quiere el letrero, en píxeles del marco. */
    val x: Float,
    val y: Float,
    val prioridad: Float,
    /** Lo que mide la zona en pantalla (la parte visible), para que el letrero quepa dentro. */
    val cajaAncho: Float,
    val cajaAlto: Float,
    val variantes: List<VarianteLetrero>,
)

class LetreroColocado(val clave: String, val variante: Int, val x: Float, val y: Float, val ancho: Float, val alto: Float)

/**
 * ¿El rectángulo centrado en (cx, cy) cabe entero dentro de la figura? Se prueban las cuatro esquinas y los cuatro
 * puntos medios de los lados: un letrero que cruza la frontera de su zona (capataz r3, M-03) no se pone.
 */
fun rectanguloDentro(cx: Float, cy: Float, ancho: Float, alto: Float, dentro: (Float, Float) -> Boolean): Boolean {
    val mx = ancho / 2f
    val my = alto / 2f
    val xs = floatArrayOf(cx - mx, cx, cx + mx)
    val ys = floatArrayOf(cy - my, cy, cy + my)
    for (x in xs) for (y in ys) if (!dentro(x, y)) return false
    return true
}

/** Un rectángulo ocupado por algo que no se debe tapar (por ejemplo el letrero del escenario). */
class ReservaLetrero(val x: Float, val y: Float, val ancho: Float, val alto: Float)

fun colocarLetreros(
    candidatos: List<CandidatoLetrero>,
    marcoAncho: Float,
    marcoAlto: Float,
    reservas: List<ReservaLetrero> = emptyList(),
    separacion: Float = 4f,
    margenMarco: Float = 4f,
    tolerancia: Float = 1.1f,
): List<LetreroColocado> {
    val puestos = ArrayList<LetreroColocado>()
    val ocupados = ArrayList<ReservaLetrero>(reservas)
    for (c in candidatos.sortedByDescending { it.prioridad }) {
        c.variantes.forEachIndexed { i, v ->
            if (puestos.any { it.clave == c.clave }) return@forEachIndexed
            if (v.ancho > c.cajaAncho * tolerancia || v.alto > c.cajaAlto * tolerancia) return@forEachIndexed
            val izq = c.x - v.ancho / 2f
            val der = c.x + v.ancho / 2f
            val arr = c.y - v.alto / 2f
            val aba = c.y + v.alto / 2f
            if (izq < margenMarco || der > marcoAncho - margenMarco || arr < margenMarco || aba > marcoAlto - margenMarco) return@forEachIndexed
            val choca = ocupados.any { o ->
                abs(c.x - o.x) < (v.ancho + o.ancho) / 2f + separacion && abs(c.y - o.y) < (v.alto + o.alto) / 2f + separacion
            }
            if (choca) return@forEachIndexed
            puestos += LetreroColocado(c.clave, i, c.x, c.y, v.ancho, v.alto)
            ocupados += ReservaLetrero(c.x, c.y, v.ancho, v.alto)
        }
    }
    return puestos
}
