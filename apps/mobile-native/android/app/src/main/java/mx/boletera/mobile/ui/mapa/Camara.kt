package mx.boletera.mobile.ui.mapa

import mx.boletera.mobile.data.LimitesMapa
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow

/*
 * Cámara del mapa del recinto (capataz §2o: encuadre 70 a 90 %, límites, zoom).
 *
 * Funciones puras, sin Compose, para probarlas en la JVM y llevarlas igual a iOS.
 * La cámara se guarda como (escala, cx, cy): `escala` son píxeles por unidad del mapa y (cx, cy) es el punto
 * del mapa que cae en el centro del marco. Así un acercamiento «vuela» sin torcerse (se interpola el centro y
 * la escala, y la traslación sale sola).
 */

data class Camara(val escala: Float, val cx: Float, val cy: Float)

object ReglasCamara {
    /** El recinto ocupa 86 % del marco (la regla pide entre 70 y 90 %). */
    const val OCUPACION = 0.86f
    const val OCUPACION_MIN = 0.70f
    const val OCUPACION_MAX = 0.90f

    /** Margen (dp) que el borde del recinto puede entrar al marco al arrastrar: el mapa nunca se pierde. */
    const val MARGEN_DP = 28f

    /** Un asiento se dibuja desde esta separación en pantalla (dp). */
    const val ASIENTO_VISIBLE_DP = 5f

    /** Un asiento se puede elegir con el dedo desde esta separación (dp): menos que esto se confunden con el vecino. */
    const val ASIENTO_TOCABLE_DP = 14f

    /**
     * Separación (dp) a la que «Elegir asientos» y la «lupa» dejan el mapa: cada asiento tiene 40 dp de pantalla para
     * el dedo (MAPA-A4-04: antes 22 dp, la mitad del objetivo táctil mínimo).
     */
    const val ASIENTO_COMODO_DP = 40f

    /**
     * Desde esta separación (dp) un toque ELIGE el asiento (objetivo de 43 dp o más). Con menos, el toque acerca el mapa («lupa») hasta
     * `ASIENTO_COMODO_DP` y el siguiente toque elige: nadie elige un asiento con un objetivo de 16 dp.
     */
    const val ASIENTO_ELEGIR_DP = 36f

    /** Separación máxima de asientos (dp) que permite el pellizco: pasar de aquí no ayuda a nadie. */
    const val ASIENTO_TOPE_DP = 48f

    /**
     * Con la piel v4, hasta esta fracción del encuadre el mapa es la «vista general»: bloques de zona con su precio, sin asientos
     * (acercar con + o con los dedos los trae).
     */
    const val VISTA_GENERAL_HASTA = 1.3f

    /** Objetivo táctil mínimo (dp): la zona más chica responde dentro de un círculo de este diámetro. */
    const val TOQUE_MIN_DP = 48f

    /** Cuánto más que el encuadre se puede acercar un mapa solo de zonas. */
    const val ACERCAMIENTO_ZONAS = 8f

    /** Cuántas veces el encuadre se puede acercar como mínimo aunque no haya asientos. */
    const val ACERCAMIENTO_MIN = 4f

    /**
     * «Elegir asientos» acerca AL MENOS 1.6 veces el recinto completo (paridad con iOS 2845c6e, MAPA-R5-02): en una tableta
     * grande los asientos del recinto completo ya miden más de 40 dp, el destino salía igual al encuadre y el mapa no se movía.
     */
    const val ACERCAMIENTO_MIN_ELEGIR = 1.6f
}

/** Cámara que deja todo el recinto centrado y ocupando `fraccion` del marco (por el lado que más ocupa). */
fun encuadre(limites: LimitesMapa, ancho: Float, alto: Float, fraccion: Float = ReglasCamara.OCUPACION): Camara {
    val w = max(limites.ancho, 1f)
    val h = max(limites.alto, 1f)
    val escala = min(ancho * fraccion / w, alto * fraccion / h)
    return Camara(escala, limites.cx, limites.cy)
}

/** Qué parte del marco ocupa el recinto por su lado mayor (0 a 1). */
fun ocupacion(c: Camara, limites: LimitesMapa, ancho: Float, alto: Float): Float =
    max(limites.ancho * c.escala / ancho, limites.alto * c.escala / alto)

/** La escala más lejos que deja ver el recinto: la del encuadre. Nadie lo aleja más y lo pierde. */
fun escalaMinima(encuadre: Camara): Float = encuadre.escala

/**
 * La escala más cerca: con asientos, la que deja `ASIENTO_TOPE_DP` entre asientos; sin asientos, ocho veces el
 * encuadre. Nunca menos de cuatro veces el encuadre.
 */
fun escalaMaxima(encuadre: Camara, pasoAsiento: Float, densidad: Float, conAsientos: Boolean): Float {
    val base = encuadre.escala * ReglasCamara.ACERCAMIENTO_MIN
    val tope = if (conAsientos && pasoAsiento > 0f) {
        ReglasCamara.ASIENTO_TOPE_DP * densidad / pasoAsiento
    } else {
        encuadre.escala * ReglasCamara.ACERCAMIENTO_ZONAS
    }
    return max(base, tope)
}

/** Escala a la que los asientos quedan a `dp` de separación. */
fun escalaParaAsientos(dp: Float, pasoAsiento: Float, densidad: Float): Float =
    if (pasoAsiento > 0f) dp * densidad / pasoAsiento else 0f

/**
 * Escala a la que «Elegir asientos» deja el mapa: la del paso cómodo para el dedo, pero NUNCA menos de 1.6 veces la del
 * recinto completo (así el mapa siempre se mueve y se nota que se acercó).
 */
fun escalaParaElegirAsientos(pasoAsiento: Float, densidad: Float, escalaEncuadre: Float): Float =
    max(
        escalaParaAsientos(ReglasCamara.ASIENTO_COMODO_DP, pasoAsiento, densidad),
        escalaEncuadre * ReglasCamara.ACERCAMIENTO_MIN_ELEGIR,
    )

fun mundoAPantallaX(c: Camara, x: Float, ancho: Float): Float = ancho / 2f + (x - c.cx) * c.escala
fun mundoAPantallaY(c: Camara, y: Float, alto: Float): Float = alto / 2f + (y - c.cy) * c.escala
fun pantallaAMundoX(c: Camara, px: Float, ancho: Float): Float = c.cx + (px - ancho / 2f) / c.escala
fun pantallaAMundoY(c: Camara, py: Float, alto: Float): Float = c.cy + (py - alto / 2f) / c.escala

/**
 * Deja la cámara dentro de lo permitido: escala entre mínima y máxima y el recinto siempre a la vista.
 * Si el recinto cabe en el marco se centra; si no, su borde no puede entrar al marco más de
 * `margenPx`. Así no hay forma de dejar el mapa «perdido en blanco».
 */
fun limitar(
    c: Camara,
    limites: LimitesMapa,
    ancho: Float,
    alto: Float,
    escalaMin: Float,
    escalaMax: Float,
    margenPx: Float,
): Camara {
    val s = c.escala.coerceIn(escalaMin, max(escalaMin, escalaMax))
    return Camara(s, limitarEje(c.cx, limites.minX, limites.maxX, ancho, s, margenPx), limitarEje(c.cy, limites.minY, limites.maxY, alto, s, margenPx))
}

private fun limitarEje(centro: Float, minimo: Float, maximo: Float, marco: Float, escala: Float, margenPx: Float): Float {
    // Si el recinto cabe entero en el marco no hay nada que arrastrar: se queda centrado.
    if ((maximo - minimo) * escala <= marco) return (minimo + maximo) / 2f
    val mitad = (marco / 2f - margenPx) / escala
    val inferior = minimo + mitad
    val superior = maximo - mitad
    return if (inferior > superior) (minimo + maximo) / 2f else centro.coerceIn(inferior, superior)
}

/** Acerca o aleja manteniendo fijo el punto del mapa que está bajo el dedo (`fx`, `fy`). */
fun zoomAlrededor(c: Camara, factor: Float, fx: Float, fy: Float, ancho: Float, alto: Float, escalaMin: Float, escalaMax: Float): Camara {
    val nueva = (c.escala * factor).coerceIn(escalaMin, max(escalaMin, escalaMax))
    if (nueva == c.escala) return c
    val wx = pantallaAMundoX(c, fx, ancho)
    val wy = pantallaAMundoY(c, fy, alto)
    return Camara(nueva, wx - (fx - ancho / 2f) / nueva, wy - (fy - alto / 2f) / nueva)
}

/** Arrastra el mapa `dx`, `dy` píxeles: el contenido sigue al dedo. */
fun moverPantalla(c: Camara, dx: Float, dy: Float): Camara = Camara(c.escala, c.cx - dx / c.escala, c.cy - dy / c.escala)

/** Cámara intermedia: escala geométrica (el zoom se siente parejo) y centro lineal. `t` puede pasarse de 0..1 (resorte). */
fun interpolar(a: Camara, b: Camara, t: Float): Camara {
    val razon = (b.escala / a.escala).toDouble()
    return Camara(
        escala = (a.escala * razon.pow(t.toDouble())).toFloat(),
        cx = a.cx + (b.cx - a.cx) * t,
        cy = a.cy + (b.cy - a.cy) * t,
    )
}

/** Cámara que encuadra un rectángulo del mapa ocupando `fraccion` del marco (para «centrar la zona»). */
fun camaraParaRect(
    r: LimitesMapa,
    ancho: Float,
    alto: Float,
    fraccion: Float,
    escalaMin: Float,
    escalaMax: Float,
): Camara {
    val w = max(r.ancho, 1f)
    val h = max(r.alto, 1f)
    val escala = min(ancho * fraccion / w, alto * fraccion / h).coerceIn(escalaMin, max(escalaMin, escalaMax))
    return Camara(escala, r.cx, r.cy)
}

/** ¿Está la cámara en el encuadre completo («Ver todo»)? Con un margen de 2 % por redondeos. */
fun estaEnEncuadre(c: Camara, encuadre: Camara): Boolean = c.escala <= encuadre.escala * 1.02f

/** Rectángulo del mapa visible en el marco. */
fun rectVisible(c: Camara, ancho: Float, alto: Float): LimitesMapa =
    LimitesMapa(
        pantallaAMundoX(c, 0f, ancho), pantallaAMundoY(c, 0f, alto),
        pantallaAMundoX(c, ancho, ancho), pantallaAMundoY(c, alto, alto),
    )

/** Dos rectángulos del mapa se tocan. */
fun seCruzan(a: LimitesMapa, b: LimitesMapa): Boolean =
    a.minX <= b.maxX && a.maxX >= b.minX && a.minY <= b.maxY && a.maxY >= b.minY

/** ¿El toque sobre un asiento debe acercar el mapa en vez de elegirlo? (la separación en pantalla es menor a 40 dp) */
fun debeAcercarAntesDeElegir(pasoPx: Float, densidad: Float): Boolean = pasoPx < ReglasCamara.ASIENTO_ELEGIR_DP * densidad

/**
 * Con la piel v4, el mapa casi sin acercar (hasta `VISTA_GENERAL_HASTA` veces el encuadre) es la «vista general»: bloques de zona
 * con su precio y sin asientos.
 */
fun esVistaGeneral(c: Camara, encuadre: Camara): Boolean = c.escala <= encuadre.escala * ReglasCamara.VISTA_GENERAL_HASTA

/** ¿Un punto de la pantalla ya está en la parte de en medio del marco (28 % hacia cada lado)? Si sí, elegir un asiento no mueve el mapa. */
fun estaEnElCentro(px: Float, py: Float, ancho: Float, alto: Float): Boolean =
    kotlin.math.abs(px - ancho / 2f) <= ancho * 0.28f && kotlin.math.abs(py - alto / 2f) <= alto * 0.28f
