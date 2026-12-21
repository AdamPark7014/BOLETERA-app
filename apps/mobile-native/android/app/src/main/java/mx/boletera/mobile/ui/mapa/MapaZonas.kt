package mx.boletera.mobile.ui.mapa

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toArgb
import mx.boletera.mobile.data.AsientosMapa
import mx.boletera.mobile.data.MapaRecinto
import mx.boletera.mobile.data.OfferCard
import mx.boletera.mobile.data.SeccionMapa
import mx.boletera.mobile.ui.BtMapa
import mx.boletera.mobile.ui.comprador.interpretarZona
import mx.boletera.mobile.ui.comprador.precio
import java.util.Locale
import kotlin.math.abs
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.roundToInt

/*
 * Zonas del mapa: la sección dibujada unida con su oferta (precio, disponibles), el color por precio, el
 * texto que lee el lector de pantalla y el «¿qué toqué?» con objetivo táctil de 48 dp.
 * La regla de negocio vive en el API: aquí no se calcula ningún precio ni ninguna disponibilidad, solo se
 * enseñan los de la oferta.
 */

/** Colores de la maqueta del mapa, de la zona más barata (azul) a la más cara (rosa), pensados para fondo negro. */
object PaletaMapa {
    /** SISTEMA-V2 §5.3: una rampa dorada de 5 niveles (BtMapa); cuanto más claro, más caro. El color solo ordena el precio. */
    val NIVELES: LongArray = BtMapa.Rampa.map { it.toArgb().toLong() and 0xFFFFFFFFL }.toLongArray()
    const val FONDO: Long = 0xFF050505
    /** Negro puro para oscurecer contornos en Marfil. */
    val NEGRO: Long = Color.Black.toArgb().toUInt().toLong()
    const val AGOTADA: Long = 0xFF1C1C1C
    const val AGOTADA_BORDE: Long = 0xFF3A3A3A
    const val SIN_VENTA: Long = 0xFF161616
    const val TINTA_CLARA: Long = 0xFFF5F2EB
    const val TINTA_OSCURA: Long = 0xFF0B0B0B
    /** El aro de lo elegido: crema (BtMapa.AroElegida). */
    val ELEGIDA: Long = BtMapa.AroElegida.toArgb().toLong() and 0xFFFFFFFFL
}

/** Un tramo de precio de la leyenda («$450» o «$780 – $1,150») y su color. */
class TramoPrecio(val indice: Int, val desde: Double, val hasta: Double, val color: Long) {
    val etiqueta: String
        get() = if (abs(hasta - desde) < 0.005) precio(desde) else "${precio(desde)} – ${precio(hasta)}"
}

class ZonaMapa(
    val seccion: SeccionMapa,
    val oferta: OfferCard?,
    /** Nombre completo, el de la oferta («Platea 103») o el de la sección si no hay oferta. */
    val nombre: String,
    /** Lo que distingue la zona dentro de su nivel («103»); igual al nombre si no hay nada más corto. */
    val nombreCorto: String,
    /** Tramo de precio al que pertenece (−1 si no se vende). */
    val tramo: Int,
    val agotada: Boolean,
    val sinVenta: Boolean,
    val visibilidadLimitada: Boolean,
    /** Relleno opaco ya mezclado con el fondo: sirve para calcular el contraste del letrero. */
    val relleno: Long,
    val borde: Long,
    val tinta: Long,
    /** El color de la zona en la capa que se ve (precio u ocupación), sin mezclar con el fondo: el de sus asientos y el de su chip. */
    val color: Long = borde,
) {
    /** Se puede elegir: tiene oferta y le quedan lugares. */
    val elegible: Boolean get() = oferta != null && !agotada

    val ofertaId: String? get() = oferta?.id

    val area: Float by lazy { abs(mx.boletera.mobile.data.areaConSigno(seccion.poligono)) }
}

class MapaZonas(val zonas: List<ZonaMapa>, val tramos: List<TramoPrecio>) {
    val hayAgotadas: Boolean = zonas.any { it.agotada }
    private val porOferta: Map<String, ZonaMapa> = zonas.mapNotNull { z -> z.ofertaId?.let { it to z } }.toMap()
    fun deOferta(ofertaId: String?): ZonaMapa? = ofertaId?.let { porOferta[it] }
}

/** Une cada sección del mapa con su oferta (`slug == zone`) y reparte los colores por precio. */
fun construirZonas(mapa: MapaRecinto, ofertas: List<OfferCard>, estilo: EstiloPlano? = null): MapaZonas {
    val porZona = ofertas.filter { !it.zone.isNullOrBlank() }.associateBy { it.zone!! }
    val unidas = mapa.secciones.map { it to porZona[it.slug] }
    // Los colores salen de los precios de las zonas que se ven en el mapa y todavía se venden.
    val precios = unidas.mapNotNull { (_, o) -> o?.takeIf { !it.agotada }?.allInPrice }
    val tramos = tramosDePrecio(precios, estilo)

    val zonas = unidas.map { (sec, oferta) ->
        val agotada = oferta != null && oferta.agotada
        val sinVenta = oferta == null
        val tramo = if (oferta == null || agotada) -1 else tramoDe(tramos, oferta.allInPrice)
        // El color de la zona: el de su tramo de precio o, en la capa «Ocupación», el de cuánto se ha llenado.
        val colorZona = when {
            sinVenta || agotada -> 0L
            estilo != null && estilo.capa == CapaPlano.OCUPACION ->
                estilo.colorDeOcupacion(oferta?.remainingQuantity, sec.asientos?.cantidad?.takeIf { it > 0 } ?: sec.capacidad)
            else -> tramos[tramo].color
        }
        val base = when {
            sinVenta -> estilo?.sinVenta ?: PaletaMapa.SIN_VENTA
            agotada -> estilo?.agotada ?: PaletaMapa.AGOTADA
            else -> mezclar(colorZona, estilo?.mezcla ?: 0.86f, estilo?.fondo ?: PaletaMapa.FONDO)
        }
        val borde = when {
            sinVenta || agotada -> estilo?.agotadaBorde ?: PaletaMapa.AGOTADA_BORDE
            // En Marfil el contorno se oscurece (sobre un fondo claro, aclararlo lo borraría).
            estilo != null && !estilo.oscuro -> mezclar(PaletaMapa.NEGRO, 0.16f, colorZona)
            else -> aclarar(colorZona, 0.28f)
        }
        val nombre = oferta?.name?.takeIf { it.isNotBlank() } ?: sec.nombre
        val corto = oferta?.let { interpretarZona(it).detalle.takeIf { d -> d.isNotBlank() } } ?: nombre
        ZonaMapa(
            seccion = sec,
            oferta = oferta,
            nombre = nombre,
            nombreCorto = corto,
            tramo = tramo,
            agotada = agotada,
            sinVenta = sinVenta,
            visibilidadLimitada = oferta?.let { interpretarZona(it).visibilidadLimitada } ?: false,
            relleno = base,
            borde = borde,
            tinta = tintaSobre(base),
            color = if (sinVenta || agotada) borde else colorZona,
        )
    }
    return MapaZonas(zonas, tramos)
}

/**
 * Hasta seis tramos de precio. Con seis precios distintos o menos, cada uno es su tramo; con más, se reparten
 * parejo (misma cantidad de precios por tramo) del más barato al más caro. Sin zonas a la venta, ningún tramo.
 */
fun tramosDePrecio(precios: List<Double>, estilo: EstiloPlano? = null): List<TramoPrecio> {
    val distintos = precios.map { (it * 100).roundToInt() / 100.0 }.distinct().sorted()
    if (distintos.isEmpty()) return emptyList()
    val n = min(distintos.size, PaletaMapa.NIVELES.size)
    val grupos = (0 until n).map { i ->
        val desde = i * distintos.size / n
        val hasta = (i + 1) * distintos.size / n
        distintos.subList(desde, max(hasta, desde + 1))
    }
    return grupos.mapIndexed { i, g ->
        val color = if (estilo != null) estilo.colorDeTramo(i, n)
        else if (n == 1) PaletaMapa.NIVELES[3]
        else PaletaMapa.NIVELES[(i * (PaletaMapa.NIVELES.size - 1) / (n - 1).toDouble()).roundToInt()]
        TramoPrecio(i, g.first(), g.last(), color)
    }
}

fun tramoDe(tramos: List<TramoPrecio>, precio: Double): Int {
    if (tramos.isEmpty()) return -1
    val p = (precio * 100).roundToInt() / 100.0
    val i = tramos.indexOfFirst { p >= it.desde - 0.005 && p <= it.hasta + 0.005 }
    return if (i >= 0) i else tramos.indices.minBy { abs(tramos[it].desde - p) }
}

/* ── Color y contraste ── */

private fun canal(c: Long, desplazamiento: Int): Int = ((c shr desplazamiento) and 0xFF).toInt()

fun argb(r: Int, g: Int, b: Int): Long = 0xFF000000L or (r.toLong() shl 16) or (g.toLong() shl 8) or b.toLong()

/** `fraccion` del color `a` sobre `fondo`, opaco. */
fun mezclar(a: Long, fraccion: Float, fondo: Long): Long {
    fun m(d: Int) = (canal(a, d) * fraccion + canal(fondo, d) * (1f - fraccion)).roundToInt().coerceIn(0, 255)
    return argb(m(16), m(8), m(0))
}

fun aclarar(a: Long, fraccion: Float): Long = mezclar(0xFFFFFFFF, fraccion, a)

/** Luminancia relativa de WCAG (0 negro, 1 blanco). */
fun luminancia(c: Long): Double {
    fun lin(d: Int): Double {
        val v = canal(c, d) / 255.0
        return if (v <= 0.03928) v / 12.92 else ((v + 0.055) / 1.055).pow(2.4)
    }
    return 0.2126 * lin(16) + 0.7152 * lin(8) + 0.0722 * lin(0)
}

/** Razón de contraste de WCAG entre dos colores (1 a 21). */
fun contraste(a: Long, b: Long): Double {
    val la = luminancia(a)
    val lb = luminancia(b)
    return (max(la, lb) + 0.05) / (min(la, lb) + 0.05)
}

/** La tinta (clara u oscura) que mejor se lee sobre `fondo`. */
fun tintaSobre(fondo: Long): Long =
    if (contraste(PaletaMapa.TINTA_CLARA, fondo) >= contraste(PaletaMapa.TINTA_OSCURA, fondo)) PaletaMapa.TINTA_CLARA else PaletaMapa.TINTA_OSCURA

/* ── Texto para el lector de pantalla ── */

/** «1,800 pesos», «982.80 pesos»: como se dice en voz alta. */
fun pesosHablados(valor: Double): String {
    val centavos = (valor * 100).roundToInt()
    return if (centavos % 100 == 0) String.format(Locale.US, "%,d pesos", centavos / 100)
    else String.format(Locale.US, "%,.2f pesos", centavos / 100.0)
}

/** «Zona VIP, 1,800 pesos, 12 disponibles»: lo que dice el lector de pantalla de cada zona del mapa. */
fun textoAccesibleZona(z: ZonaMapa, elegida: Boolean = false): String {
    val nombre = if (z.nombre.startsWith("zona", ignoreCase = true)) z.nombre else "Zona ${z.nombre}"
    val o = z.oferta
    return buildString {
        append(nombre)
        when {
            o == null -> append(", sin boletos a la venta")
            z.agotada -> append(", agotada")
            else -> {
                append(", ").append(pesosHablados(o.allInPrice))
                o.remainingQuantity?.let { append(", ").append(if (it == 1) "1 disponible" else "$it disponibles") }
                if (z.visibilidadLimitada) append(", visibilidad limitada")
                if (elegida) append(", elegida")
            }
        }
    }
}

/**
 * El nombre que lee una persona: «Nivel 300 · Sección 301», «Pista General». Nunca la clave interna de la zona ni
 * «Visibilidad limitada» pegado al nombre (ese aviso tiene su propia línea).
 */
fun nombreDeNegocio(z: ZonaMapa): String {
    val o = z.oferta ?: return z.nombre
    val v = interpretarZona(o)
    return if (v.detalle.isBlank()) v.nivel else "${v.nivel} · ${v.rotulo}"
}

/** Una línea para la pastilla: «$2,457 · 168 disponibles» (el precio ya trae cargos e impuestos). */
fun resumenDePastilla(z: ZonaMapa): String {
    val o = z.oferta ?: return "Sin boletos a la venta"
    if (z.agotada) return "Agotada"
    val disp = o.remainingQuantity?.let { if (it == 1) "1 disponible" else "$it disponibles" }
    return listOfNotNull(precio(o.allInPrice), disp).joinToString(" · ")
}

/* ── ¿Qué tocó el dedo? ── */

fun puntoEnPoligono(x: Float, y: Float, p: FloatArray): Boolean {
    var dentro = false
    val n = p.size / 2
    var j = n - 1
    for (i in 0 until n) {
        val xi = p[2 * i]; val yi = p[2 * i + 1]
        val xj = p[2 * j]; val yj = p[2 * j + 1]
        if ((yi > y) != (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) dentro = !dentro
        j = i
    }
    return dentro
}

/** Distancia del punto al contorno del polígono; 0 si está adentro. */
fun distanciaAPoligono(x: Float, y: Float, p: FloatArray): Float {
    if (puntoEnPoligono(x, y, p)) return 0f
    var mejor = Float.MAX_VALUE
    val n = p.size / 2
    var j = n - 1
    for (i in 0 until n) {
        mejor = min(mejor, distanciaASegmento(x, y, p[2 * j], p[2 * j + 1], p[2 * i], p[2 * i + 1]))
        j = i
    }
    return mejor
}

private fun distanciaASegmento(px: Float, py: Float, ax: Float, ay: Float, bx: Float, by: Float): Float {
    val dx = bx - ax
    val dy = by - ay
    val l2 = dx * dx + dy * dy
    val t = if (l2 == 0f) 0f else (((px - ax) * dx + (py - ay) * dy) / l2).coerceIn(0f, 1f)
    return hypot(px - (ax + t * dx), py - (ay + t * dy))
}

/**
 * La zona que se tocó. Una zona chica no se pierde: responde dentro de un círculo de `radioPx` (24 dp = objetivo de
 * 48 dp) alrededor del dedo. Gana la que tiene el dedo adentro; si hay varias, la más chica (la más específica);
 * si ninguna, la más cercana dentro del radio. Null si el dedo cayó en el vacío.
 */
fun zonaEnPunto(zonas: List<ZonaMapa>, c: Camara, ancho: Float, alto: Float, px: Float, py: Float, radioPx: Float): ZonaMapa? {
    val wx = pantallaAMundoX(c, px, ancho)
    val wy = pantallaAMundoY(c, py, alto)
    val radio = radioPx / c.escala
    var mejor: ZonaMapa? = null
    var mejorDist = Float.MAX_VALUE
    for (z in zonas) {
        val l = z.seccion.limites
        if (wx < l.minX - radio || wx > l.maxX + radio || wy < l.minY - radio || wy > l.maxY + radio) continue
        val d = distanciaAPoligono(wx, wy, z.seccion.poligono)
        if (d > radio) continue
        val gana = when {
            mejor == null -> true
            d == 0f && mejorDist == 0f -> z.area < mejor.area
            d < mejorDist -> true
            else -> false
        }
        if (gana) { mejor = z; mejorDist = d }
    }
    return mejor
}

class AsientoTocado(val zona: ZonaMapa, val indice: Int)

/**
 * El asiento más cercano al dedo, dentro de `radioPx`. Solo mira las secciones con asientos cuyo rectángulo
 * (más el radio) contiene el punto, así que no recorre los 17,600 asientos.
 */
fun asientoEnPunto(zonas: List<ZonaMapa>, c: Camara, ancho: Float, alto: Float, px: Float, py: Float, radioPx: Float): AsientoTocado? {
    val wx = pantallaAMundoX(c, px, ancho)
    val wy = pantallaAMundoY(c, py, alto)
    val radio = radioPx / c.escala
    var mejor: AsientoTocado? = null
    var mejorD = Float.MAX_VALUE
    for (z in zonas) {
        val a: AsientosMapa = z.seccion.asientos ?: continue
        val l = z.seccion.limites
        if (wx < l.minX - radio || wx > l.maxX + radio || wy < l.minY - radio || wy > l.maxY + radio) continue
        for (i in 0 until a.cantidad) {
            val dx = a.xs[i] - wx
            if (dx > radio || dx < -radio) continue
            val dy = a.ys[i] - wy
            if (dy > radio || dy < -radio) continue
            val d = hypot(dx, dy)
            if (d <= radio && d < mejorD) { mejorD = d; mejor = AsientoTocado(z, i) }
        }
    }
    return mejor
}

/** Un asiento dentro del cuadro, con su centro en píxeles del plano, para el nodo del lector de pantalla. */
class AsientoALaVista(val zona: ZonaMapa, val indice: Int, val x: Float, val y: Float)

/**
 * Los asientos que caben en el cuadro, de los más cercanos al centro a los más lejanos y como máximo [tope]. Con un lector de pantalla
 * encendido y el mapa acercado, cada uno es un nodo («Fila K · Asiento 8, libre»): sin esto el lector solo conocía las zonas y quien no ve
 * no podía elegir un asiento (A6-MAPA-02).
 */
fun asientosALaVista(zonas: List<ZonaMapa>, c: Camara, ancho: Float, alto: Float, tope: Int = 48): List<AsientoALaVista> {
    val vistos = ArrayList<AsientoALaVista>()
    for (z in zonas) {
        val a = z.seccion.asientos ?: continue
        for (i in 0 until a.cantidad) {
            val x = mundoAPantallaX(c, a.xs[i], ancho)
            val y = mundoAPantallaY(c, a.ys[i], alto)
            if (x < 0f || x > ancho || y < 0f || y > alto) continue
            vistos += AsientoALaVista(z, i, x, y)
        }
    }
    val cx = ancho / 2f
    val cy = alto / 2f
    return vistos.sortedBy { (it.x - cx) * (it.x - cx) + (it.y - cy) * (it.y - cy) }.take(tope)
}

/** Radio de toque (px) para un asiento: 24 dp cuando están lejos, 60 % de la separación cuando están juntos. */
fun radioDeToqueAsiento(pasoPx: Float, densidad: Float): Float =
    min(24f * densidad, max(pasoPx * 0.6f, 10f * densidad))

/**
 * Dónde está el escenario (o la cancha) respecto a la grada, en palabras: «arriba», «abajo», «a la izquierda»,
 * «a la derecha» o «en el centro». Lo usa el lector de pantalla y el texto del mapa; null si no hay escenario.
 */
fun ubicacionDelEscenario(mapa: mx.boletera.mobile.data.MapaRecinto): String? {
    val e = mapa.escenario ?: return null
    val con = mapa.secciones.filter { it.tieneAsientos }.ifEmpty { mapa.secciones }
    if (con.isEmpty()) return null
    val cx = con.map { it.cx }.average().toFloat()
    val cy = con.map { it.cy }.average().toFloat()
    val mayor = max(mapa.limites.ancho, mapa.limites.alto)
    if (hypot(e.cx - cx, e.cy - cy) < mayor * 0.12f) return "en el centro"
    val g = mx.boletera.mobile.data.direccionDelEscenario(mapa) ?: return null
    return when {
        g >= 225f && g < 315f -> "arriba"
        g >= 45f && g < 135f -> "abajo"
        g >= 135f && g < 225f -> "a la izquierda"
        else -> "a la derecha"
    }
}

/**
 * Para la leyenda: los niveles de las zonas de cada tramo de precio («Galería», «Luneta · Oro»), sin repetir y como
 * mucho tres (el resto se resume en «+2»). Un tramo sin zonas a la venta queda vacío (solo se enseña su precio).
 */
fun nombresDeTramos(zonas: MapaZonas): List<String> = zonas.tramos.map { t ->
    val niveles = zonas.zonas
        .filter { it.tramo == t.indice && it.oferta != null }
        .map { interpretarZona(it.oferta!!).nivel }
        .filter { it.isNotBlank() }
        .distinct()
    when {
        niveles.isEmpty() -> ""
        niveles.size <= 3 -> niveles.joinToString(" · ")
        else -> niveles.take(2).joinToString(" · ") + " +${niveles.size - 2}"
    }
}
