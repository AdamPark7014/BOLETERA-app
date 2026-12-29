package mx.boletera.mobile.ui.mapa

import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.RoundRect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.clipPath
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.graphics.drawscope.withTransform
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.TextMeasurer
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.sp
import mx.boletera.mobile.ui.BtMapa
import mx.boletera.mobile.data.EscenarioMapa
import mx.boletera.mobile.data.EstadoAsiento
import mx.boletera.mobile.data.MapaRecinto
import mx.boletera.mobile.data.LugaresDeZona
import mx.boletera.mobile.data.TipoEscenario
import mx.boletera.mobile.ui.Fuentes
import mx.boletera.mobile.ui.comprador.precio
import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min

/*
 * Todo lo que se dibuja del mapa. El cuadro de dibujo no crea objetos por zona: los trazos (Path), los
 * pinceles y las medidas de texto se calculan una vez por mapa y se reutilizan en cada cuadro; la cámara se
 * lee solo al dibujar, así que arrastrar o pellizcar no recompone nada (60 cuadros por segundo).
 */

internal class VarianteMedida(val capas: List<TextLayoutResult>, val medida: VarianteLetrero)

/** Con la piel v4, desde esta separación (dp) los asientos se dibujan como teclas con volumen; antes, como puntos chicos. */
private const val TECLA_DESDE_DP = 14f

/** Lo que cambia entre cuadros y no es la cámara. */
internal class DatosDeCuadro(
    val zonaElegida: Int,
    val zonaPastilla: Int,
    val elegidos: List<AsientoElegido>,
    val idsElegidos: Set<String>,
    val estados: Map<String, EstadoAsiento>,
    val asientosListos: Boolean,
)

/** Resultado de colocar letreros en un cuadro (se reutiliza para el letrero del escenario). */
internal class LetreroEscenarioColocado(val x: Float, val y: Float, val ancho: Float, val alto: Float)

internal class PinturaMapa(
    val mapa: MapaRecinto,
    val zonas: MapaZonas,
    private val medidor: TextMeasurer,
    private val densidad: Density,
    escalaLetra: Float,
    /** Piel v4 del plano (fondo de la pantalla, rampa del evento, asientos con volumen); null = el plano de siempre. */
    private val estilo: EstiloPlano? = null,
) {
    private val d = densidad.density
    val rutas: List<Path> = mapa.secciones.map { s ->
        Path().apply {
            val p = s.poligono
            moveTo(p[0], p[1])
            var i = 2
            while (i < p.size) { lineTo(p[i], p[i + 1]); i += 2 }
            close()
        }
    }

    /** Estilo de los letreros: 12 sp (nunca menos de 11) y la letra crece con el sistema hasta 1.3 veces. */
    private val estiloNombre = TextStyle(
        fontFamily = Fuentes.Texto,
        fontWeight = FontWeight.SemiBold,
        fontSize = (13f * escalaLetra / densidad.fontScale).sp,
        lineHeight = (15f * escalaLetra / densidad.fontScale).sp,
    )
    private val estiloPrecio = estiloNombre.copy(fontWeight = FontWeight.Medium, fontFeatureSettings = "tnum")
    private val estiloEscenario = estiloNombre.copy(fontWeight = FontWeight.Bold, letterSpacing = 1.2.sp)
    private val estiloNumero = estiloNombre.copy(fontWeight = FontWeight.Bold, fontSize = (12f * escalaLetra / densidad.fontScale).sp, lineHeight = (13f * escalaLetra / densidad.fontScale).sp, fontFeatureSettings = "tnum")
    private val estiloFila = estiloNombre.copy(fontWeight = FontWeight.Bold, fontSize = (12f * escalaLetra / densidad.fontScale).sp, lineHeight = (13f * escalaLetra / densidad.fontScale).sp)

    private fun medir(texto: String, estilo: TextStyle): TextLayoutResult =
        medidor.measure(texto, estilo, maxLines = 1, constraints = Constraints(), density = densidad)

    /**
     * Las formas del letrero de cada zona, de la más completa a la más corta. El precio ya NO va en el plano (capataz r3,
     * M-03): vive en la leyenda de colores, en la hoja de la zona y en la lista; así el rótulo es corto y cabe.
     * Una zona agotada lo dice con la palabra «Agotado» (un estado no puede depender del color) y en UNA sola línea: en dos
     * («Balcón» y «Agotada» una bajo la otra) se salía de la píldora.
     */
    val variantes: List<List<VarianteMedida>> = zonas.zonas.map { z ->
        val relleno = 10f * d
        val estado = if (z.agotada) "Agotado" else null
        // SISTEMA-V2 §5.3: la píldora de cada zona dice su precio («$1,380»); el nombre completo vive en la hoja de abajo.
        val precioCorto = z.oferta?.takeIf { !z.agotada }?.let { "$" + mx.boletera.mobile.data.miles(Math.round(it.allInPrice).toInt()) }
        fun forma(nombre: String, @Suppress("UNUSED_PARAMETER") conEstado: Boolean): VarianteMedida {
            val capas = listOf(medir(nombre, estiloNombre))
            val ancho = capas.maxOf { it.size.width.toFloat() } + relleno
            val alto = capas.sumOf { it.size.height } + relleno * 0.5f
            return VarianteMedida(capas, VarianteLetrero(capas.map { it.layoutInput.text.text }, ancho, alto))
        }
        val corto = z.nombreCorto
        buildList {
            if (precioCorto != null) add(forma(precioCorto, false))
            if (estado != null) {
                add(forma("${z.nombre} · $estado", false))
                if (corto != z.nombre) add(forma("$corto · $estado", false))
                add(forma(estado, false))
            } else {
                add(forma(z.nombre, false))
                if (corto != z.nombre) add(forma(corto, false))
            }
        }
    }

    private val medidas: List<List<VarianteLetrero>> = variantes.map { v -> v.map { it.medida } }

    private val etiquetaEscenario: TextLayoutResult? = mapa.escenario?.let {
        medir(it.tipo.nombre.uppercase(), estiloEscenario)
    }
    private val etiquetaFlecha: TextLayoutResult? = mapa.escenario?.let {
        medir(it.tipo.nombre, estiloNombre)
    }

    // ── Escenario o cancha ──
    private val escenario: EscenarioMapa? = mapa.escenario
    private val rutaEscenario: Path? = escenario?.let { e ->
        Path().apply {
            addRoundRect(RoundRect(Rect(e.x, e.y, e.x + e.ancho, e.y + e.fondo), CornerRadius(min(e.ancho, e.fondo) * 0.08f)))
        }
    }
    private val brushEscenario: Brush? = escenario?.let { e ->
        val colores = when (e.tipo) {
            TipoEscenario.CANCHA -> listOf(Color(0xFF2A5B45), Color(0xFF173B2C))
            TipoEscenario.PISTA -> listOf(mx.boletera.mobile.ui.BtMapa.PistaArriba, mx.boletera.mobile.ui.BtMapa.PistaAbajo)
            TipoEscenario.ESCENARIO -> listOf(Color(0xFFD8C09A), Color(0xFF8C7554))
        }
        Brush.verticalGradient(colores, startY = e.y, endY = e.y + e.fondo)
    }

    /** Cono de luz del escenario hacia la grada: dice de qué lado está el frente sin escribir una palabra. */
    private val cono: Path? = escenario?.let { e ->
        val conAsientos = mapa.secciones.filter { it.tieneAsientos }.ifEmpty { mapa.secciones }
        val cx = conAsientos.map { it.cx }.average().toFloat()
        val cy = conAsientos.map { it.cy }.average().toFloat()
        val dx = cx - e.cx
        val dy = cy - e.cy
        val largo = max(mapa.limites.ancho, mapa.limites.alto)
        // Escenario en medio de la grada (en redondo): no hay frente que marcar.
        if (hypot(dx, dy) < largo * 0.12f || e.tipo.sinFrente) null
        else Path().apply {
            val alcance = largo * 0.42f
            if (abs(dy) >= abs(dx)) {
                val y0 = if (dy > 0) e.y + e.fondo else e.y
                val y1 = y0 + (if (dy > 0) alcance else -alcance)
                moveTo(e.x, y0); lineTo(e.x + e.ancho, y0)
                lineTo(e.x + e.ancho * 1.55f, y1); lineTo(e.x - e.ancho * 0.55f, y1)
            } else {
                val x0 = if (dx > 0) e.x + e.ancho else e.x
                val x1 = x0 + (if (dx > 0) alcance else -alcance)
                moveTo(x0, e.y); lineTo(x0, e.y + e.fondo)
                lineTo(x1, e.y + e.fondo * 1.55f); lineTo(x1, e.y - e.fondo * 0.55f)
            }
            close()
        }
    }
    private val brushCono: Brush? = escenario?.let { e ->
        val conAsientos = mapa.secciones.filter { it.tieneAsientos }.ifEmpty { mapa.secciones }
        val cx = conAsientos.map { it.cx }.average().toFloat()
        val cy = conAsientos.map { it.cy }.average().toFloat()
        val dx = cx - e.cx
        val dy = cy - e.cy
        val alcance = max(mapa.limites.ancho, mapa.limites.alto) * 0.42f
        val colores = listOf(Color(0xFFC4A882).copy(alpha = 0.26f), Color(0xFFC4A882).copy(alpha = 0f))
        if (abs(dy) >= abs(dx)) {
            val y0 = if (dy > 0) e.y + e.fondo else e.y
            Brush.verticalGradient(colores, startY = y0, endY = y0 + (if (dy > 0) alcance else -alcance))
        } else {
            val x0 = if (dx > 0) e.x + e.ancho else e.x
            Brush.horizontalGradient(colores, startX = x0, endX = x0 + (if (dx > 0) alcance else -alcance))
        }
    }

    private val mayorCantidad = mapa.secciones.maxOfOrNull { it.asientos?.cantidad ?: 0 } ?: 0
    private val bufLibres = FloatArray(mayorCantidad * 2)
    private val bufOcupados = FloatArray(mayorCantidad * 2)
    private val bufApartados = FloatArray(mayorCantidad * 2)
    private val bufDesconocidos = FloatArray(mayorCantidad * 2)
    private val bufElegidos = FloatArray(16 * 2)

    private val pincelPuntos = android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG).apply {
        style = android.graphics.Paint.Style.STROKE
        strokeCap = android.graphics.Paint.Cap.ROUND
    }

    private val fondo = Color(estilo?.fondo ?: PaletaMapa.FONDO)
    private val alfaSombra = estilo?.sombra ?: 0.55f
    private val colorAgotadaBorde = Color(estilo?.agotadaBorde ?: PaletaMapa.AGOTADA_BORDE)
    private val colorAro = Color(estilo?.aro ?: PaletaMapa.ELEGIDA)
    private val colorFila = estilo?.let { Color(it.fila) } ?: Color(0xFFB8B0A4)
    private val pildoraFondo = estilo?.let { Color(it.pildora) } ?: Color(0xE6101010)
    private val pildoraTinta = estilo?.let { Color(it.pildoraTinta) } ?: BtMapa.PrecioSobreOscuro
    private val pildoraElegidaFondo = estilo?.let { Color(it.pildoraElegida) } ?: BtMapa.AroElegida
    private val pildoraElegidaTinta = estilo?.let { Color(it.pildoraElegidaTinta) } ?: BtMapa.PrecioSobreClaro

    /** Posición en pantalla de un punto del mapa. */
    private fun sx(c: Camara, x: Float, w: Float) = mundoAPantallaX(c, x, w)
    private fun sy(c: Camara, y: Float, h: Float) = mundoAPantallaY(c, y, h)

    /**
     * `vistaGeneral` (solo con la piel v4): el mapa sin acercar se ve por bloques de zona con su precio y los asientos no se dibujan
     * ni se tocan hasta que la persona se acerca; es lo mismo que ya se ve en la miniatura de la ficha.
     */
    fun pintar(scope: DrawScope, cam: Camara, w: Float, h: Float, datos: DatosDeCuadro, vistaGeneral: Boolean = false) {
        with(scope) { pintarInterno(cam, w, h, datos, vistaGeneral) }
    }

    private fun suavizar(t: Float): Float {
        val x = t.coerceIn(0f, 1f)
        return x * x * (3f - 2f * x)
    }

    private fun DrawScope.pintarInterno(cam: Camara, w: Float, h: Float, datos: DatosDeCuadro, vistaGeneral: Boolean) {
        val s = cam.escala
        val visible = rectVisible(cam, w, h)
        val margenMundo = 4f * d / s
        val ventana = Rect(visible.minX - margenMundo, visible.minY - margenMundo, visible.maxX + margenMundo, visible.maxY + margenMundo)
        val pasoPx = mapa.pasoAsiento * s
        val general = vistaGeneral && estilo != null
        val t = if (mapa.tieneAsientos && !general) suavizar((pasoPx - ReglasCamara.ASIENTO_VISIBLE_DP * d) / (9f * d)) else 0f
        val hayElegida = datos.zonaElegida >= 0 || datos.zonaPastilla >= 0

        // Fondo: un resplandor suave en el centro para que el recinto «flote» y no se pierda en el negro.
        drawRect(
            Brush.radialGradient(
                if (estilo != null) listOf(Color(estilo.fondoSuave), fondo) else listOf(Color(0xFF151413), Color(0xFF080808), fondo),
                center = Offset(w / 2f, h / 2f),
                radius = max(w, h) * 0.75f,
            ),
        )

        withTransform({
            translate(w / 2f - s * cam.cx, h / 2f - s * cam.cy)
            scale(s, s, Offset.Zero)
        }) {
            // Cono de luz y escenario.
            val rutaCono = cono
            if (rutaCono != null && brushCono != null) drawPath(rutaCono, brushCono)
            val e = escenario
            if (e != null && rutaEscenario != null && brushEscenario != null) {
                translate(0f, 3f * d / s) { drawPath(rutaEscenario, Color.Black.copy(alpha = min(1f, alfaSombra * 1.1f))) }
                drawPath(rutaEscenario, brushEscenario)
                drawPath(rutaEscenario, Color.White.copy(alpha = 0.35f), style = Stroke(width = 1.2f * d / s))
                if (e.tipo == TipoEscenario.CANCHA) lineasDeCancha(e, s)
            }

            // Sombras por nivel: los niveles altos «flotan» más sobre el fondo.
            zonas.zonas.forEachIndexed { i, z ->
                if (!enVentana(z, ventana)) return@forEachIndexed
                val profundidad = (1.6f + z.seccion.orden * 1.1f).coerceAtMost(6f) * d
                translate(0f, profundidad / s) {
                    drawPath(rutas[i], Color.Black.copy(alpha = alfaSombra))
                }
            }

            // Relleno de cada zona. Con los asientos a la vista el relleno baja para que ellos se lean.
            zonas.zonas.forEachIndexed { i, z ->
                if (!enVentana(z, ventana) || i == datos.zonaElegida) return@forEachIndexed
                // Con una zona elegida, las demás bajan al 42 % (SISTEMA-V2 §5.3): la elegida manda y el resto queda de contexto.
                val atenuar = if (hayElegida && z.elegible) BtMapa.ZonaReposoAlfa else 1f
                val conAsientos = if (z.seccion.tieneAsientos) 1f - 0.74f * t else 1f
                // Relleno SÓLIDO: se atenúa mezclando con el fondo, no con transparencia, para que dos zonas que se tocan
                // no se mezclen en un color turbio (capataz r3, M-03).
                drawPath(rutas[i], lerp(fondo, Color(z.relleno), atenuar * conAsientos))
            }
            zonas.zonas.forEachIndexed { i, z ->
                if (!enVentana(z, ventana) || i == datos.zonaElegida) return@forEachIndexed
                cuadritos(i, z, ventana, s, if (hayElegida || !z.elegible) 0.12f else 0.36f)
            }
            // Trama de las agotadas: rayas diagonales, para que no dependa solo del color.
            zonas.zonas.forEachIndexed { i, z ->
                if (!enVentana(z, ventana) || !z.agotada) return@forEachIndexed
                trama(rutas[i], z, ventana, s)
            }
            // Contornos.
            zonas.zonas.forEachIndexed { i, z ->
                if (!enVentana(z, ventana) || i == datos.zonaElegida) return@forEachIndexed
                val alfa = if (z.elegible) 0.95f else 0.8f
                drawPath(
                    rutas[i], Color(z.borde).copy(alpha = alfa * (if (z.seccion.tieneAsientos) 1f - 0.35f * t else 1f)),
                    style = Stroke(width = 1.1f * d / s, join = StrokeJoin.Round),
                )
            }
            // La zona elegida, encima de todo: relleno entero, halo y contorno dorado.
            if (datos.zonaElegida in zonas.zonas.indices) {
                val z = zonas.zonas[datos.zonaElegida]
                val ruta = rutas[datos.zonaElegida]
                // Crece un 9 % sobre su centro (BtMapa.ElegidaEscala); con los asientos a la vista vuelve a su tamaño para no desalinearlos.
                val k = 1f + (BtMapa.ElegidaEscala - 1f) * (1f - t)
                withTransform({ scale(k, k, Offset(z.seccion.cx, z.seccion.cy)) }) {
                    drawPath(ruta, lerp(fondo, Color(z.relleno), 1f - 0.72f * t * (if (z.seccion.tieneAsientos) 1f else 0f)))
                    cuadritos(datos.zonaElegida, z, ventana, s, 0.36f)
                    drawPath(ruta, colorAro.copy(alpha = 0.22f), style = Stroke(width = 9f * d / s, join = StrokeJoin.Round))
                    drawPath(ruta, colorAro, style = Stroke(width = BtMapa.AroAncho.value * d / s, join = StrokeJoin.Round))
                }
            }
        }

        // ── Asientos (en pantalla, para que midan lo mismo con cualquier zoom) ──
        val enTecla = estilo != null && pasoPx >= TECLA_DESDE_DP * d
        if (mapa.tieneAsientos && !general && pasoPx >= ReglasCamara.ASIENTO_VISIBLE_DP * d) {
            if (enTecla) asientosEnTecla(cam, w, h, pasoPx, ventana, datos) else asientos(cam, w, h, pasoPx, ventana, datos)
        }
        // Los asientos elegidos se ven siempre, aunque el mapa esté alejado.
        if (enTecla) asientosElegidosEnTecla(cam, w, h, pasoPx, datos) else asientosElegidos(cam, w, h, pasoPx, datos)

        // ── Letreros ──
        letreros(cam, w, h, t, datos)
    }

    private fun enVentana(z: ZonaMapa, v: Rect): Boolean {
        val l = z.seccion.limites
        return l.maxX >= v.left && l.minX <= v.right && l.maxY >= v.top && l.minY <= v.bottom
    }

    private val pincelLugares = android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG).apply {
        style = android.graphics.Paint.Style.STROKE
        strokeCap = android.graphics.Paint.Cap.BUTT
    }

    /** Un cuadrito por lugar en una zona sin butaca numerada, en cuanto se alcanzan a distinguir. Son dibujo: se compra por cantidad. */
    private fun DrawScope.cuadritos(i: Int, z: ZonaMapa, ventana: Rect, s: Float, alfa: Float) {
        val lugares = mapa.lugares.getOrNull(i) ?: return
        if (lugares.paso * s < LugaresDeZona.PASO_VISIBLE_DP * d) return
        pincelLugares.strokeWidth = lugares.lado
        // Sobre una zona oscura el cuadrito negro no se vería.
        pincelLugares.color = (if (Color(z.relleno).luminance() < 0.05f) Color.White else Color.Black).copy(alpha = alfa).toArgb()
        val lienzo = drawContext.canvas.nativeCanvas
        for (t in lugares.tramos) {
            val l = t.limites
            if (l.maxX < ventana.left || l.minX > ventana.right || l.maxY < ventana.top || l.minY > ventana.bottom) continue
            lienzo.drawLines(lugares.trazos, t.desde * 4, t.cuantos * 4, pincelLugares)
        }
    }

    /** Centro del nombre de una zona, en el plano. En un anillo, arriba de él: su centro cae en el escenario. */
    private fun centroDeZona(i: Int): Offset {
        mapa.lugares.getOrNull(i)?.rotulo?.let { return Offset(it.first, it.second) }
        val s = zonas.zonas[i].seccion
        return Offset(s.cx, s.cy)
    }

    private fun DrawScope.lineasDeCancha(e: EscenarioMapa, s: Float) {
        val linea = Color.White.copy(alpha = 0.55f)
        val trazo = Stroke(width = 1.4f * d / s)
        val m = min(e.ancho, e.fondo) * 0.05f
        drawRect(linea, Offset(e.x + m, e.y + m), Size(e.ancho - 2 * m, e.fondo - 2 * m), style = trazo)
        if (e.fondo >= e.ancho) {
            drawLine(linea, Offset(e.x + m, e.cy), Offset(e.x + e.ancho - m, e.cy), strokeWidth = 1.4f * d / s)
        } else {
            drawLine(linea, Offset(e.cx, e.y + m), Offset(e.cx, e.y + e.fondo - m), strokeWidth = 1.4f * d / s)
        }
        drawCircle(linea, radius = min(e.ancho, e.fondo) * 0.17f, center = Offset(e.cx, e.cy), style = trazo)
    }

    private fun DrawScope.trama(ruta: Path, z: ZonaMapa, ventana: Rect, s: Float) {
        val l = z.seccion.limites
        val x0 = max(l.minX, ventana.left)
        val x1 = min(l.maxX, ventana.right)
        val y0 = max(l.minY, ventana.top)
        val y1 = min(l.maxY, ventana.bottom)
        if (x1 <= x0 || y1 <= y0) return
        val paso = 7f * d / s
        val alto = y1 - y0
        val color = colorAgotadaBorde
        val grosor = 1.2f * d / s
        val total = ((x1 - x0 + alto) / paso).toInt()
        if (total > 400) return
        clipPath(ruta) {
            var k = 0
            while (k <= total) {
                val x = x0 - alto + k * paso
                drawLine(color, Offset(x, y1), Offset(x + alto, y0), strokeWidth = grosor)
                k++
            }
        }
    }

    private fun DrawScope.asientos(cam: Camara, w: Float, h: Float, pasoPx: Float, ventana: Rect, datos: DatosDeCuadro) {
        val diametro = (pasoPx * 0.74f).coerceAtLeast(2.4f * d)
        val margen = diametro
        val nativo = drawContext.canvas.nativeCanvas
        val ocupado = (estilo?.let { Color(it.ocupado) } ?: Color(0xFF2E2E2E)).toArgb()
        val apartado = (estilo?.let { Color(it.apartado) } ?: Color(0xFFE6C07B).copy(alpha = 0.5f)).toArgb()
        val hayZonaElegida = datos.zonaElegida >= 0
        pincelPuntos.strokeWidth = diametro
        val verNumeros = pasoPx >= 26f * d
        val verFilas = pasoPx >= ReglasCamara.ASIENTO_TOCABLE_DP * d
        zonas.zonas.forEachIndexed { i, z ->
            val a = z.seccion.asientos ?: return@forEachIndexed
            if (!enVentana(z, ventana)) return@forEachIndexed
            var nl = 0; var no = 0; var na = 0; var nd = 0
            for (k in 0 until a.cantidad) {
                val px = sx(cam, a.xs[k], w)
                if (px < -margen || px > w + margen) continue
                val py = sy(cam, a.ys[k], h)
                if (py < -margen || py > h + margen) continue
                if (a.ids[k] in datos.idsElegidos) continue // se dibujan aparte, encima
                if (!z.elegible) {
                    bufOcupados[no++] = px; bufOcupados[no++] = py
                    continue
                }
                when (if (datos.asientosListos) datos.estados[a.ids[k]] else null) {
                    EstadoAsiento.DISPONIBLE -> { bufLibres[nl++] = px; bufLibres[nl++] = py }
                    EstadoAsiento.APARTADO -> { bufApartados[na++] = px; bufApartados[na++] = py }
                    EstadoAsiento.VENDIDO -> { bufOcupados[no++] = px; bufOcupados[no++] = py }
                    null -> {
                        if (datos.asientosListos) { bufOcupados[no++] = px; bufOcupados[no++] = py }
                        else { bufDesconocidos[nd++] = px; bufDesconocidos[nd++] = py }
                    }
                }
            }
            if (no > 0) {
                pincelPuntos.color = ocupado; nativo.drawPoints(bufOcupados, 0, no, pincelPuntos)
                // El estado no depende solo del color (MAPA-A4-03): con asientos de buen tamaño, el ocupado lleva ⊘.
                // Con la piel v4 el ocupado es solo un punto apagado: la marca repetida pesaba más que los libres.
                if (estilo == null && diametro >= 9f * d && no <= 1200) marcarOcupados(bufOcupados, no, diametro)
            }
            if (na > 0) {
                pincelPuntos.color = apartado; nativo.drawPoints(bufApartados, 0, na, pincelPuntos)
                // El apartado lleva un aro punteado dorado: se distingue del ocupado y del libre sin mirar el tono.
                if (diametro >= 7f * d && na <= 1200) marcarApartados(bufApartados, na, diametro)
            }
            if (nd > 0) {
                pincelPuntos.color = Color(z.borde).copy(alpha = 0.45f).toArgb()
                nativo.drawPoints(bufDesconocidos, 0, nd, pincelPuntos)
            }
            if (nl > 0) {
                // Con la piel, el punto lleva el color de su zona (atenuado si hay otra zona elegida); sin ella, el contorno de siempre.
                pincelPuntos.color = if (estilo == null) Color(z.borde).toArgb()
                else Color(z.color).copy(alpha = if (hayZonaElegida && i != datos.zonaElegida) 0.38f else 1f).toArgb()
                nativo.drawPoints(bufLibres, 0, nl, pincelPuntos)
            }

            if (verNumeros && z.elegible) numerosDeSeccion(z, a, cam, w, h, margen, datos)
            if (verFilas) {
                // La letra va pegada al borde del primer asiento: su radio más lo que mide ella, no un paso entero (MAPA-A4-14).
                val separacion = diametro * 0.5f + 11f * d
                for (f in a.letrerosDeFila) {
                    val enPantalla = f.ux != 0f || f.uy != 0f
                    val px = if (enPantalla) sx(cam, f.ax, w) + f.ux * separacion else sx(cam, f.x, w)
                    val py = if (enPantalla) sy(cam, f.ay, h) + f.uy * separacion else sy(cam, f.y, h)
                    if (px < 0f || px > w || py < 0f || py > h) continue
                    val capa = medirCacheado(f.etiqueta, estiloFila)
                    drawText(capa, colorFila, Offset(px - capa.size.width / 2f, py - capa.size.height / 2f))
                }
            }
        }
    }

    /** Una tecla: un cuadrado de esquinas redondeadas con labio abajo (volumen) y un brillo arriba. */
    private fun DrawScope.tecla(cx: Float, cy: Float, lado: Float, cara: Color, brillo: Boolean = true) {
        val prof = max(1.5f * d, lado * 0.13f)
        val x = cx - lado / 2f
        val y = cy - lado / 2f - prof / 2f
        val esquina = CornerRadius(lado * 0.27f)
        drawRoundRect(lerp(cara, Color.Black, 0.32f), Offset(x, y + prof), Size(lado, lado), esquina)
        drawRoundRect(cara, Offset(x, y), Size(lado, lado), esquina)
        if (brillo && lado >= 16f * d) {
            drawRoundRect(
                Color.White.copy(alpha = 0.20f),
                Offset(x + lado * 0.12f, y + lado * 0.07f),
                Size(lado * 0.76f, lado * 0.26f),
                CornerRadius(lado * 0.13f),
            )
        }
    }

    /** El asiento ocupado: una pieza plana y suave, sin labio ni brillo ni marca; que se note menos que los libres. */
    private fun DrawScope.teclaPlana(cx: Float, cy: Float, lado: Float, cara: Color) {
        val prof = max(1.5f * d, lado * 0.13f)
        drawRoundRect(
            cara,
            Offset(cx - lado / 2f, cy - lado / 2f - prof / 2f + prof * 0.5f),
            Size(lado, lado),
            CornerRadius(lado * 0.27f),
        )
    }

    private val estiloNumeroTecla = estiloNumero.copy(fontSize = estiloNumero.fontSize * 1.12f)

    /** Los asientos como teclas (con la piel v4): del color de su zona, apagados si hay otra zona elegida, grises si están ocupados. */
    private fun DrawScope.asientosEnTecla(cam: Camara, w: Float, h: Float, pasoPx: Float, ventana: Rect, datos: DatosDeCuadro) {
        val e = estilo ?: return
        val lado = pasoPx * 0.80f
        val margen = lado * 1.2f
        val verNumeros = lado >= 22f * d
        val verFilas = pasoPx >= ReglasCamara.ASIENTO_TOCABLE_DP * d
        val hayZonaElegida = datos.zonaElegida >= 0
        val caraOcupado = Color(e.ocupado)
        val caraApartado = Color(e.apartado)
        zonas.zonas.forEachIndexed { i, z ->
            val a = z.seccion.asientos ?: return@forEachIndexed
            if (!enVentana(z, ventana)) return@forEachIndexed
            val atenuada = hayZonaElegida && i != datos.zonaElegida
            val colorZona = Color(z.color)
            val caraLibre = if (atenuada) lerp(fondo, colorZona, 0.30f) else colorZona
            val tinta = Color(tintaSobre(z.color))
            for (k in 0 until a.cantidad) {
                val px = sx(cam, a.xs[k], w)
                if (px < -margen || px > w + margen) continue
                val py = sy(cam, a.ys[k], h)
                if (py < -margen || py > h + margen) continue
                val id = a.ids[k]
                if (id in datos.idsElegidos) continue // se dibujan aparte, encima
                val estado: EstadoAsiento? = when {
                    !z.elegible -> EstadoAsiento.VENDIDO
                    datos.asientosListos -> datos.estados[id] ?: EstadoAsiento.VENDIDO
                    else -> null
                }
                when (estado) {
                    EstadoAsiento.DISPONIBLE -> {
                        tecla(px, py, lado, caraLibre)
                        if (verNumeros && !atenuada) {
                            val capa = medirCacheado(a.numeros[k], estiloNumeroTecla)
                            drawText(capa, tinta, Offset(px - capa.size.width / 2f, py - capa.size.height / 2f - lado * 0.04f))
                        }
                    }
                    EstadoAsiento.APARTADO -> {
                        tecla(px, py, lado, caraApartado, brillo = false)
                        if (lado >= 14f * d) {
                            val punteado = androidx.compose.ui.graphics.PathEffect.dashPathEffect(floatArrayOf(3f * d, 2f * d))
                            drawRoundRect(
                                colorAro, Offset(px - lado * 0.36f, py - lado * 0.36f - lado * 0.055f), Size(lado * 0.72f, lado * 0.72f),
                                CornerRadius(lado * 0.2f), style = Stroke(width = max(1.2f * d, lado * 0.05f), pathEffect = punteado),
                            )
                        }
                    }
                    EstadoAsiento.VENDIDO -> {
                        // Sin ⊘: repetida en cada asiento pesaba más que los libres. El ocupado se distingue porque es plano, apagado y sin número.
                        teclaPlana(px, py, lado, caraOcupado)
                    }
                    null -> tecla(px, py, lado, colorZona.copy(alpha = 0.55f), brillo = false)
                }
            }
            if (verFilas) {
                val separacion = lado * 0.5f + 11f * d
                for (f in a.letrerosDeFila) {
                    val enPantalla = f.ux != 0f || f.uy != 0f
                    val px = if (enPantalla) sx(cam, f.ax, w) + f.ux * separacion else sx(cam, f.x, w)
                    val py = if (enPantalla) sy(cam, f.ay, h) + f.uy * separacion else sy(cam, f.y, h)
                    if (px < 0f || px > w || py < 0f || py > h) continue
                    val capa = medirCacheado(f.etiqueta, estiloFila)
                    drawText(capa, colorFila, Offset(px - capa.size.width / 2f, py - capa.size.height / 2f))
                }
            }
        }
    }

    /**
     * Los asientos elegidos como teclas negras con halo champaña. Cada uno lleva su nombre («F 11») dentro de la tecla, así no hay un
     * letrero encima que tape las filas de arriba; si la tecla es muy chica para la fila y el número, lleva solo el número.
     */
    private fun DrawScope.asientosElegidosEnTecla(cam: Camara, w: Float, h: Float, pasoPx: Float, datos: DatosDeCuadro) {
        val e = estilo ?: return
        if (datos.elegidos.isEmpty()) return
        val lado = (pasoPx * 0.80f).coerceAtLeast(14f * d)
        val cara = Color(e.elegidoCara)
        val tinta = Color(e.elegidoTinta)
        for (el in datos.elegidos) {
            val px = sx(cam, el.x, w)
            val py = sy(cam, el.y, h)
            if (px < -lado * 2 || px > w + lado * 2 || py < -lado * 2 || py > h + lado * 2) continue
            val halo = lado * 0.17f
            val prof = max(1.5f * d, lado * 0.13f)
            drawRoundRect(
                colorAro.copy(alpha = 0.34f),
                Offset(px - lado / 2f - halo, py - lado / 2f - prof / 2f - halo),
                Size(lado + halo * 2f, lado + prof + halo * 2f),
                CornerRadius(lado * 0.27f + halo),
            )
            tecla(px, py, lado, cara)
            if (lado >= 22f * d) {
                val completo = medirCacheado((el.fila + " " + el.numero).trim(), estiloEtiquetaAsiento)
                val capa = if (el.fila.isNotBlank() && completo.size.width <= lado * 0.9f) completo else medirCacheado(el.numero, estiloNumeroTecla)
                drawText(capa, tinta, Offset(px - capa.size.width / 2f, py - capa.size.height / 2f - lado * 0.04f))
            }
        }
    }

    private val estiloEtiquetaAsiento = estiloNumero.copy(fontSize = estiloNumero.fontSize * 0.95f)

    /** Ocupado: ⊘ (aro con una raya), la misma forma que en iOS y en la leyenda: no depende solo del tono. */
    private fun DrawScope.marcarOcupados(buf: FloatArray, n: Int, diametro: Float) {
        val color = estilo?.let { Color(it.ocupadoMarca) } ?: Color(0xFFA8A8A8)
        val trazo = max(1.2f * d, diametro * 0.07f)
        val r = diametro * 0.5f
        val k = r * 0.62f
        val aro = Stroke(width = trazo)
        var i = 0
        while (i < n) {
            val x = buf[i]; val y = buf[i + 1]
            drawCircle(color, r - trazo * 0.5f, Offset(x, y), style = aro)
            drawLine(color, Offset(x - k, y + k), Offset(x + k, y - k), strokeWidth = trazo, cap = StrokeCap.Round)
            i += 2
        }
    }

    private fun DrawScope.marcarApartados(buf: FloatArray, n: Int, diametro: Float) {
        val color = Color(0xFFE6C07B)
        val punteado = androidx.compose.ui.graphics.PathEffect.dashPathEffect(floatArrayOf(3f * d, 2f * d))
        val estilo = Stroke(width = max(1.2f * d, diametro * 0.07f), pathEffect = punteado)
        var i = 0
        while (i < n) {
            drawCircle(color, diametro * 0.5f, Offset(buf[i], buf[i + 1]), style = estilo)
            i += 2
        }
    }

    private fun DrawScope.numerosDeSeccion(z: ZonaMapa, a: mx.boletera.mobile.data.AsientosMapa, cam: Camara, w: Float, h: Float, margen: Float, datos: DatosDeCuadro) {
        val tinta = Color(tintaSobre(z.borde))
        for (k in 0 until a.cantidad) {
            if (a.ids[k] in datos.idsElegidos) continue
            if (datos.asientosListos && datos.estados[a.ids[k]] != EstadoAsiento.DISPONIBLE) continue
            val px = sx(cam, a.xs[k], w)
            if (px < -margen || px > w + margen) continue
            val py = sy(cam, a.ys[k], h)
            if (py < -margen || py > h + margen) continue
            val capa = medirCacheado(a.numeros[k], estiloNumero)
            drawText(capa, tinta, Offset(px - capa.size.width / 2f, py - capa.size.height / 2f))
        }
    }

    private val cache = HashMap<String, TextLayoutResult>()
    private fun medirCacheado(texto: String, estilo: TextStyle): TextLayoutResult =
        cache.getOrPut("${estilo.fontSize.value}|$texto") { medir(texto, estilo) }

    private fun DrawScope.asientosElegidos(cam: Camara, w: Float, h: Float, pasoPx: Float, datos: DatosDeCuadro) {
        if (datos.elegidos.isEmpty()) return
        // El marcador nunca es más grande que la separación entre asientos: tres asientos juntos ya no se ven como
        // anillos encimados (MAPA-A4-05). Con asientos grandes lleva sombra; con chicos, solo el aro fino.
        val aro = 1.6f * d
        val radio = max(pasoPx * 0.5f - aro, 4.5f * d)
        val oro = colorAro
        val conSombra = pasoPx >= 30f * d
        for (e in datos.elegidos) {
            val px = sx(cam, e.x, w)
            val py = sy(cam, e.y, h)
            if (px < -radio * 2 || px > w + radio * 2 || py < -radio * 2 || py > h + radio * 2) continue
            if (conSombra) drawCircle(Color.Black.copy(alpha = 0.5f), radio + aro + 1.5f * d, Offset(px, py + 1.5f * d))
            drawCircle(Color(0xFFC4A882), radio, Offset(px, py))
            drawCircle(oro, radio + aro / 2f, Offset(px, py), style = Stroke(width = aro))
            if (radio >= 7.5f * d) {
                val capa = medirCacheado(e.numero, estiloNumero)
                drawText(capa, Color(PaletaMapa.TINTA_OSCURA), Offset(px - capa.size.width / 2f, py - capa.size.height / 2f))
            }
            // Insignia ✓ en la esquina: «elegido» se distingue de «apartado» por la forma, no solo por el tono (A6-MAPA-07).
            if (radio >= 9f * d) {
                val rb = radio * 0.42f
                val c = Offset(px + radio * 0.78f, py - radio * 0.78f)
                drawCircle(oro, rb, c)
                palomita(c, rb * 0.55f, Color(PaletaMapa.TINTA_OSCURA), 1.5f * d)
            }
        }
    }

    /** Una palomita ✓ centrada en [c], de media anchura [k]. */
    private fun DrawScope.palomita(c: Offset, k: Float, color: Color, grosor: Float) {
        val p = Path().apply {
            moveTo(c.x - k, c.y + k * 0.05f)
            lineTo(c.x - k * 0.25f, c.y + k * 0.75f)
            lineTo(c.x + k, c.y - k * 0.6f)
        }
        drawPath(p, color, style = Stroke(width = grosor, cap = StrokeCap.Round, join = StrokeJoin.Round))
    }

    /** Letreros de zona y del escenario, más la flecha hacia el escenario cuando se salió del marco. */
    private val indicesDeForma = HashMap<String, List<Int>>()

    private fun DrawScope.letreros(cam: Camara, w: Float, h: Float, t: Float, datos: DatosDeCuadro) {
        val reservas = ArrayList<ReservaLetrero>(2)
        indicesDeForma.clear()

        // Escenario: su nombre va encima del escenario, con una placa oscura para leerse sobre cualquier cosa.
        val e = escenario
        if (e != null && etiquetaEscenario != null && etiquetaFlecha != null) {
            val x0 = sx(cam, e.x, w); val x1 = sx(cam, e.x + e.ancho, w)
            val y0 = sy(cam, e.y, h); val y1 = sy(cam, e.y + e.fondo, h)
            val dentro = x1 >= 0f && x0 <= w && y1 >= 0f && y0 <= h
            if (dentro) {
                val cx = ((x0 + x1) / 2f).coerceIn(0f, w)
                val cy = ((y0 + y1) / 2f).coerceIn(0f, h)
                val tw = etiquetaEscenario.size.width.toFloat()
                val th = etiquetaEscenario.size.height.toFloat()
                val ancho = tw + 12f * d
                val alto = th + 6f * d
                val px = (cx - ancho / 2f).coerceIn(2f * d, max(2f * d, w - ancho - 2f * d))
                val py = (cy - alto / 2f).coerceIn(2f * d, max(2f * d, h - alto - 2f * d))
                drawRoundRect(Color.Black.copy(alpha = 0.72f), Offset(px, py), Size(ancho, alto), CornerRadius(alto / 2f))
                drawRoundRect(Color(0xFFC4A882).copy(alpha = 0.7f), Offset(px, py), Size(ancho, alto), CornerRadius(alto / 2f), style = Stroke(1f * d))
                drawText(etiquetaEscenario, Color(0xFFF1E2C6), Offset(px + 6f * d, py + 3f * d))
                reservas += ReservaLetrero(px + ancho / 2f, py + alto / 2f, ancho, alto)
            } else {
                // Con los asientos a la vista la pastilla se vuelve tenue: ya no tapa la primera fila (MAPA-A4-14).
                flechaAlEscenario(cam, w, h, e, alfa = 1f - 0.55f * t)
            }
        }

        if (t >= 0.55f) return // con los asientos a la vista, los nombres de zona estorban: los dice la pastilla.

        val frame = Rect(0f, 0f, w, h)
        val candidatos = ArrayList<CandidatoLetrero>(zonas.zonas.size)
        zonas.zonas.forEachIndexed { i, z ->
            val l = z.seccion.limites
            val x0 = sx(cam, l.minX, w); val x1 = sx(cam, l.maxX, w)
            val y0 = sy(cam, l.minY, h); val y1 = sy(cam, l.maxY, h)
            val vx0 = max(x0, 0f); val vx1 = min(x1, w)
            val vy0 = max(y0, 0f); val vy1 = min(y1, h)
            if (vx1 - vx0 < 14f * d || vy1 - vy0 < 12f * d) return@forEachIndexed
            val centro = centroDeZona(i)
            var cx = sx(cam, centro.x, w)
            var cy = sy(cam, centro.y, h)
            if (cx < vx0 || cx > vx1 || cy < vy0 || cy > vy1 || !frame.contains(Offset(cx, cy))) {
                cx = (vx0 + vx1) / 2f; cy = (vy0 + vy1) / 2f
            }
            val wx = pantallaAMundoX(cam, cx, w)
            val wy = pantallaAMundoY(cam, cy, h)
            if (!puntoEnPoligono(wx, wy, z.seccion.poligono)) return@forEachIndexed
            // Solo las formas que caben enteras dentro del contorno de su zona (M-03).
            val cabenIdx = medidas[i].indices.filter { k ->
                val v = medidas[i][k]
                rectanguloDentro(cx, cy, v.ancho, v.alto) { px, py ->
                    puntoEnPoligono(pantallaAMundoX(cam, px, w), pantallaAMundoY(cam, py, h), z.seccion.poligono)
                }
            }
            if (cabenIdx.isEmpty()) return@forEachIndexed
            indicesDeForma[i.toString()] = cabenIdx
            val areaPx = (vx1 - vx0) * (vy1 - vy0)
            val prioridad = (if (i == datos.zonaElegida) 1000f else 0f) +
                (if (i == datos.zonaPastilla) 500f else 0f) +
                (if (z.elegible) 200f else 0f) +
                min(areaPx / (d * d) / 40f, 150f)
            candidatos += CandidatoLetrero(i.toString(), cx, cy, prioridad, vx1 - vx0, vy1 - vy0, cabenIdx.map { medidas[i][it] })
        }
        // tolerancia 1.0: el letrero solo se pone si cabe completo en lo que se ve de su zona.
        val puestos = colocarLetreros(candidatos, w, h, reservas, separacion = 3f * d, margenMarco = 2f * d, tolerancia = 1.0f)
        for (p in puestos) {
            val i = p.clave.toInt()
            val v = variantes[i][indicesDeForma.getValue(p.clave)[p.variante]]
            // Píldora: oscura opaca con letra clara (contraste de sobra sobre cualquier zona); la de la zona elegida es crema con letra oscura.
            val elegida = i == datos.zonaElegida
            drawRoundRect(
                if (elegida) pildoraElegidaFondo else pildoraFondo,
                Offset(p.x - p.ancho / 2f, p.y - p.alto / 2f),
                Size(p.ancho, p.alto),
                CornerRadius(p.alto / 2f),
            )
            var y = p.y - v.medida.alto / 2f + 2.5f * d
            val color = if (elegida) pildoraElegidaTinta
            else pildoraTinta.copy(alpha = if (zonas.zonas[i].elegible) 1f else 0.78f)
            for (capa in v.capas) {
                drawText(capa, color, Offset(p.x - capa.size.width / 2f, y))
                y += capa.size.height
            }
        }
    }

    /** Una flecha en el borde del marco que apunta al escenario cuando no se ve («Escenario»). */
    private fun DrawScope.flechaAlEscenario(cam: Camara, w: Float, h: Float, e: EscenarioMapa, alfa: Float = 1f) {
        val capa = etiquetaFlecha ?: return
        val dorado = Color(0xFFC4A882)
        val ex = sx(cam, e.cx, w)
        val ey = sy(cam, e.cy, h)
        val cx = w / 2f
        val cy = h / 2f
        val ang = atan2(ey - cy, ex - cx)
        val ancho = capa.size.width + 28f * d
        val alto = capa.size.height + 10f * d
        // Punto del borde del marco en esa dirección, con el rótulo adentro.
        val mx = w / 2f - ancho / 2f - 6f * d
        val my = h / 2f - alto / 2f - 6f * d
        val dx = kotlin.math.cos(ang)
        val dy = kotlin.math.sin(ang)
        val k = min(if (abs(dx) < 1e-4f) Float.MAX_VALUE else mx / abs(dx), if (abs(dy) < 1e-4f) Float.MAX_VALUE else my / abs(dy))
        val px = cx + dx * k
        val py = cy + dy * k
        // Encima de una zona el letrero tapaba sus asientos: ahí queda solo la flecha, chica y pegada al borde.
        val sobreZona = zonas.zonas.any { z ->
            val l = z.seccion.limites
            sx(cam, l.minX, w) < px + ancho / 2f && sx(cam, l.maxX, w) > px - ancho / 2f &&
                sy(cam, l.minY, h) < py + alto / 2f && sy(cam, l.maxY, h) > py - alto / 2f
        }
        if (sobreZona) {
            val radio = 11f * d
            val c = Offset(
                (cx + dx * w).coerceIn(radio + 4f * d, max(radio + 4f * d, w - radio - 4f * d)).let { if (abs(dx) < abs(dy)) px else it },
                (cy + dy * h).coerceIn(radio + 4f * d, max(radio + 4f * d, h - radio - 4f * d)).let { if (abs(dx) < abs(dy)) it else py },
            )
            drawCircle(Color.Black.copy(alpha = 0.78f), radio, c)
            drawCircle(dorado.copy(alpha = 0.8f), radio, c, style = Stroke(1f * d))
            drawPath(puntaDeFlecha(c.x, c.y, dx, dy), dorado)
            return
        }
        drawRoundRect(Color.Black.copy(alpha = 0.78f * alfa), Offset(px - ancho / 2f, py - alto / 2f), Size(ancho, alto), CornerRadius(alto / 2f))
        drawRoundRect(dorado.copy(alpha = 0.8f * alfa), Offset(px - ancho / 2f, py - alto / 2f), Size(ancho, alto), CornerRadius(alto / 2f), style = Stroke(1f * d))
        drawText(capa, Color(0xFFF1E2C6).copy(alpha = alfa), Offset(px - ancho / 2f + 20f * d, py - capa.size.height / 2f))
        // Triángulo que apunta hacia el escenario.
        val tx = px - ancho / 2f + 11f * d
        drawPath(puntaDeFlecha(tx, py, dx, dy), dorado.copy(alpha = alfa))
    }

    /** Triángulo centrado en ([x], [y]) que apunta hacia ([dx], [dy]). */
    private fun puntaDeFlecha(x: Float, y: Float, dx: Float, dy: Float): Path = Path().apply {
        val r = 5f * d
        moveTo(x + dx * r, y + dy * r)
        lineTo(x - dy * r * 0.8f - dx * r * 0.5f, y + dx * r * 0.8f - dy * r * 0.5f)
        lineTo(x + dy * r * 0.8f - dx * r * 0.5f, y - dx * r * 0.8f - dy * r * 0.5f)
        close()
    }

    /** Punto de la pantalla donde se ancla la pastilla de una zona: su centro, o el centro de lo que se ve de ella. */
    fun anclaDeZona(i: Int, cam: Camara, w: Float, h: Float): Offset {
        val z = zonas.zonas[i]
        val l = z.seccion.limites
        val x0 = max(sx(cam, l.minX, w), 0f); val x1 = min(sx(cam, l.maxX, w), w)
        val y0 = max(sy(cam, l.minY, h), 0f); val y1 = min(sy(cam, l.maxY, h), h)
        val centro = centroDeZona(i)
        var cx = sx(cam, centro.x, w)
        var cy = sy(cam, centro.y, h)
        if (cx < x0 || cx > x1 || cy < y0 || cy > y1) { cx = (x0 + x1) / 2f; cy = (y0 + y1) / 2f }
        return Offset(cx.coerceIn(0f, w), cy.coerceIn(0f, h))
    }
}
