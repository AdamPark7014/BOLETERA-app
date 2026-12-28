package mx.boletera.mobile.ui.v4

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.coerceAtLeast
import androidx.compose.ui.unit.coerceIn
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.PuntoDeSerie
import mx.boletera.mobile.data.TableroHoy
import mx.boletera.mobile.data.acumulado
import mx.boletera.mobile.data.etiquetaDeDia

/*
 * Gráficas del admin v4. Se dibujan con Canvas (sin librerías) y siempre llevan su descripción para el lector de pantalla:
 * el dibujo solo no dice nada. Los números son los del API; aquí solo se pintan.
 */

/** Una curva suave y monótona (S entre cada par de puntos): no se pasa de los datos ni dibuja ondas que no existen. */
private fun trazoSuave(puntos: List<Offset>): Path = Path().apply {
    if (puntos.isEmpty()) return@apply
    moveTo(puntos[0].x, puntos[0].y)
    for (i in 1 until puntos.size) {
        val a = puntos[i - 1]
        val b = puntos[i]
        val medio = (a.x + b.x) / 2f
        cubicTo(medio, a.y, medio, b.y, b.x, b.y)
    }
}

/**
 * Lo vendido hora por hora, acumulado: hoy en línea sólida con un lavado champaña debajo y un punto en «ahora»; ayer punteado
 * todo el día (el paso que hay que alcanzar). El eje es fijo: 24 horas.
 */
@Composable
internal fun V4CurvaDeHoy(t: TableroHoy, modifier: Modifier = Modifier) {
    val c = LocalV4.current
    val hoy = remember(t) { acumulado(t.hoyPorHora.take(t.horaActual + 1)) }
    val ayer = remember(t) { t.ayerPorHora?.let { acumulado(it) } }
    val maximo = maxOf(hoy.lastOrNull() ?: 0.0, ayer?.lastOrNull() ?: 0.0, 1.0)
    val descripcion = "Ventas acumuladas de hoy: ${FormatoEquipo.pesos(hoy.lastOrNull() ?: 0.0, 2)}" +
        (t.ayerALaHora?.let { ". Ayer a esta hora: ${FormatoEquipo.pesos(it, 2)}" } ?: "")
    // Sobre la tarjeta negra de Hoy la línea va en champaña.
    val linea = if (c.brillo != null) V4Oro.C200 else c.tx
    val tenue = c.tx3.copy(alpha = 0.75f)
    val base = c.line2
    val lavado = V4Oro.C400
    val tarjeta = c.card
    Canvas(modifier.clearAndSetSemantics { contentDescription = descripcion }) {
        val margen = 8.dp.toPx()
        val ancho = size.width - 2 * margen
        val alto = size.height - 2 * margen
        fun x(i: Int) = margen + ancho * i / 23f
        fun y(v: Double) = margen + alto - (alto * (v / maximo)).toFloat()
        // Guías horizontales muy tenues.
        for (k in 0..2) {
            val yy = margen + alto * k / 2f
            drawLine(base, Offset(margen, yy), Offset(margen + ancho, yy), strokeWidth = 1.dp.toPx())
        }
        ayer?.let {
            drawPath(
                trazoSuave(it.mapIndexed { i, v -> Offset(x(i), y(v)) }),
                tenue,
                style = Stroke(
                    width = 2.dp.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round,
                    pathEffect = PathEffect.dashPathEffect(floatArrayOf(5.dp.toPx(), 6.dp.toPx())),
                ),
            )
        }
        val puntos = hoy.mapIndexed { i, v -> Offset(x(i), y(v)) }
        if (puntos.size > 1) {
            val curva = trazoSuave(puntos)
            val relleno = Path().apply {
                addPath(curva)
                lineTo(puntos.last().x, y(0.0))
                lineTo(puntos.first().x, y(0.0))
                close()
            }
            drawPath(relleno, Brush.verticalGradient(listOf(lavado.copy(alpha = 0.40f), lavado.copy(alpha = 0f)), startY = margen, endY = y(0.0)))
            drawPath(curva, linea, style = Stroke(width = 3.dp.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round))
        }
        val ahora = puntos.lastOrNull() ?: Offset(x(0), y(0.0))
        drawCircle(lavado.copy(alpha = 0.35f), radius = 10.dp.toPx(), center = ahora)
        drawCircle(tarjeta, radius = 6.dp.toPx(), center = ahora)
        drawCircle(linea, radius = 4.dp.toPx(), center = ahora)
    }
}

/** Las marcas del eje de la curva de hoy: de la medianoche a las 24 h, de seis en seis. */
@Composable
internal fun V4EjeDeHoras(modifier: Modifier = Modifier) {
    val c = LocalV4.current
    Row(modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
        // Con letra grande las cinco marcas se tocaban: quedan las tres que dan la escala.
        val marcas = if (androidx.compose.ui.platform.LocalDensity.current.fontScale >= 1.6f) listOf("00:00", "12:00", "24:00") else listOf("00:00", "06:00", "12:00", "18:00", "24:00")
        marcas.forEach {
            Text(it, color = c.tx3, style = V4Letra.Meta.copy(fontFeatureSettings = "tnum"), maxLines = 1)
        }
    }
}

/** La leyenda «Hoy» (línea sólida) y «Ayer» (punteada) de la curva. */
@Composable
internal fun V4LeyendaHoyAyer(conAyer: Boolean, modifier: Modifier = Modifier) {
    val c = LocalV4.current
    Row(modifier, verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.size(width = 18.dp, height = 3.dp).background(if (c.brillo != null) V4Oro.C200 else c.tx, RoundedCornerShape(50)))
        Spacer(Modifier.width(8.dp))
        Text("Hoy", color = c.tx2, style = V4Letra.Meta)
        if (conAyer) {
            Spacer(Modifier.width(18.dp))
            Canvas(Modifier.size(width = 18.dp, height = 3.dp)) {
                drawLine(
                    c.tx3, Offset(0f, size.height / 2f), Offset(size.width, size.height / 2f),
                    strokeWidth = 2.dp.toPx(), cap = StrokeCap.Round,
                    pathEffect = PathEffect.dashPathEffect(floatArrayOf(4.dp.toPx(), 4.dp.toPx())),
                )
            }
            Spacer(Modifier.width(8.dp))
            Text("Ayer", color = c.tx2, style = V4Letra.Meta)
        }
    }
}

/**
 * Ventas por día en barras: oscuras (en Noche, champaña) y la última, la de hoy, en champaña. El día más alto lleva su cifra
 * compacta arriba y debajo van los días (con 8 o menos, uno por barra; con más, solo el primero, el de en medio y «hoy»).
 */
@Composable
internal fun V4BarrasDeDias(puntos: List<PuntoDeSerie>, modifier: Modifier = Modifier, alto: Dp = 132.dp) {
    if (puntos.isEmpty()) return
    val c = LocalV4.current
    val n = puntos.size
    val maximo = (puntos.maxOfOrNull { it.valor } ?: 0.0).coerceAtLeast(1.0)
    val indiceMax = puntos.indices.maxByOrNull { puntos[it].valor } ?: 0
    val total = puntos.sumOf { it.valor }
    val resumen = "Ventas por día, de ${etiquetaDeDia(puntos.first().cubeta)} a ${etiquetaDeDia(puntos.last().cubeta)}. " +
        "Total ${FormatoEquipo.pesos(total, 2)}" +
        (puntos.getOrNull(indiceMax)?.takeIf { it.valor > 0.0 }?.let { ". Mejor día ${etiquetaDeDia(it.cubeta)}, ${FormatoEquipo.pesos(it.valor, 2)}" } ?: "")
    val oscuras = Brush.verticalGradient(listOf(c.ink2, c.ink))
    val champana = c.brillo ?: V4Oro.C400
    val pista = if (c.oscuro) Color.White.copy(alpha = 0.06f) else Color.Black.copy(alpha = 0.05f)
    Column(modifier.fillMaxWidth().semantics(mergeDescendants = true) { contentDescription = resumen }, verticalArrangement = Arrangement.spacedBy(8.dp)) {
        // El hueco de la cifra crece con la letra: a tamaño fijo, con letra grande la cifra se encimaba con la barra.
        val hueco = 22.dp * androidx.compose.ui.platform.LocalDensity.current.fontScale.coerceIn(1f, 2f)
        BoxWithConstraints(Modifier.fillMaxWidth().height(alto + hueco - 22.dp)) {
            val ranura = maxWidth / n
            Canvas(Modifier.fillMaxSize()) {
                val tope = hueco.toPx()
                val util = size.height - tope
                val slot = size.width / n
                val barra = (slot * 0.62f).coerceAtMost(34.dp.toPx())
                val radio = (barra / 2f).coerceAtMost(8.dp.toPx())
                puntos.forEachIndexed { i, p ->
                    val izq = slot * i + (slot - barra) / 2f
                    // Pista tenue de toda la altura útil y, encima, la barra del día (nunca un hueco: mínimo de 4 dp con ventas).
                    drawRoundRect(pista, Offset(izq, tope), Size(barra, util), CornerRadius(radio, radio))
                    val h = if (p.valor <= 0.0) 0f else (util * (p.valor / maximo).toFloat()).coerceAtLeast(4.dp.toPx())
                    if (h > 0f) {
                        val arriba = tope + util - h
                        if (i == n - 1 && n > 1) {
                            drawRoundRect(champana, Offset(izq, arriba), Size(barra, h), CornerRadius(radio, radio))
                        } else {
                            drawRoundRect(oscuras, Offset(izq, arriba), Size(barra, h), CornerRadius(radio, radio))
                        }
                    }
                }
            }
            if (puntos[indiceMax].valor > 0.0) {
                val centro = ranura * indiceMax + ranura / 2
                val ancho = 56.dp * androidx.compose.ui.platform.LocalDensity.current.fontScale.coerceIn(1f, 2f)
                val x = (centro - ancho / 2).coerceIn(0.dp, (maxWidth - ancho).coerceAtLeast(0.dp))
                Text(
                    v4DineroCompacto(puntos[indiceMax].valor),
                    color = c.tx,
                    style = V4Letra.MetaStrong.copy(fontFeatureSettings = "tnum"),
                    textAlign = TextAlign.Center,
                    maxLines = 1,
                    overflow = TextOverflow.Clip,
                    modifier = Modifier.offset(x = x).width(ancho),
                )
            }
        }
        // Siete días caben en el ancho del teléfono solo si la letra no pasa de 1.3 («dom» salía «do»).
        if (n <= 8) mx.boletera.mobile.ui.comun.ConLetraAcotada {
            Row(Modifier.fillMaxWidth()) {
                puntos.forEachIndexed { i, p ->
                    Text(
                        if (i == n - 1 && n > 1) "hoy" else FormatoEquipo.diaCorto(p.cubeta).substringBefore(' '),
                        color = if (i == n - 1) c.tx else c.tx3,
                        style = if (i == n - 1) V4Letra.MetaStrong else V4Letra.Meta,
                        textAlign = TextAlign.Center,
                        maxLines = 1,
                        modifier = Modifier.weight(1f),
                    )
                }
            }
        } else {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                Text(etiquetaDeDia(puntos.first().cubeta), color = c.tx3, style = V4Letra.Meta, maxLines = 1)
                Text(etiquetaDeDia(puntos[n / 2].cubeta), color = c.tx3, style = V4Letra.Meta, maxLines = 1)
                Text("hoy", color = c.tx, style = V4Letra.MetaStrong, maxLines = 1)
            }
        }
    }
}

/**
 * Embudo de venta: la primera etapa (visitas) como cifra y, debajo, una barra por etapa con su cifra y su proporción frente a la
 * anterior. Las barras van del champaña a la tinta.
 */
@Composable
internal fun V4EmbudoDeVenta(
    visitas: Int,
    etapas: List<Triple<String, Int, String?>>,
    modifier: Modifier = Modifier,
) {
    val c = LocalV4.current
    val tonos = listOf(V4Oro.C300, V4Oro.C500, c.tx)
    // Con más órdenes que visitas contadas (ventas de taquilla, visitas sin medir) la base es la etapa más grande.
    val base = maxOf(visitas, etapas.maxOfOrNull { it.second } ?: 0)
    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(14.dp)) {
        Column {
            Text("Visitas a la ficha", color = c.tx2, style = V4Letra.Label)
            Text(FormatoEquipo.entero(visitas), color = c.tx, style = V4Letra.FigL)
        }
        etapas.forEachIndexed { i, (nombre, valor, nota) ->
            val ancho = v4AnchoDeEmbudo(valor, base)
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    Text(nombre, color = c.tx, style = V4Letra.LabelStrong, modifier = Modifier.weight(1f), maxLines = 2)
                    Spacer(Modifier.width(8.dp))
                    Text(FormatoEquipo.entero(valor), color = c.tx, style = V4Letra.FigS.copy(fontSize = 16.sp, lineHeight = 20.sp), maxLines = 1)
                }
                Box(Modifier.fillMaxWidth().height(14.dp).background(if (c.oscuro) Color.White.copy(alpha = 0.08f) else Color.Black.copy(alpha = 0.06f), RoundedCornerShape(50))) {
                    if (ancho > 0f) {
                        Box(
                            Modifier
                                .fillMaxHeight()
                                .fillMaxWidth(ancho)
                                .background(tonos[i.coerceAtMost(tonos.lastIndex)], RoundedCornerShape(50)),
                        )
                    }
                }
                if (nota != null) Text(nota, color = c.tx3, style = V4Letra.Meta, maxLines = 2)
            }
        }
    }
}
