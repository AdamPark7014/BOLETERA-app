package mx.boletera.mobile.ui.v4

import android.graphics.Paint
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.withTransform
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.unit.dp
import mx.boletera.mobile.data.LugaresDeZona
import mx.boletera.mobile.data.PlanoDeRecinto
import mx.boletera.mobile.ui.BtMapa
import mx.boletera.mobile.ui.mapa.PaletaMapa
import kotlin.math.min

/** En qué va el plano de la página del recinto. */
internal sealed interface CargaDePlano {
    data object Cargando : CargaDePlano
    /** El recinto no lo publica: la sección no sale. */
    data object SinPlano : CargaDePlano
    data object Falla : CargaDePlano
    class Listo(val plano: PlanoDeRecinto, val json: String) : CargaDePlano
}

private fun tonoDeZona(tono: Int): Color = BtMapa.Zonas[tono % BtMapa.Zonas.size]

/** «Plano del recinto»: un cuadrito por lugar, del color de su zona. Solo se mira; un toque abre el 3D. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun V4PlanoRecinto(carga: CargaDePlano, onReintentar: () -> Unit, onVer3D: () -> Unit) {
    if (carga is CargaDePlano.SinPlano) return
    val c = LocalV4.current
    Column(verticalArrangement = Arrangement.spacedBy(V4Dim.TituloAContenido)) {
        V4Seccion("Plano del recinto")
        when (carga) {
            is CargaDePlano.Listo -> {
                Lienzo(carga.plano, onVer3D)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    carga.plano.zonas.forEach { z ->
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Box(Modifier.size(12.dp).clip(CircleShape).background(tonoDeZona(z.tono)))
                            Text(z.nombre, color = c.tx2, style = V4Letra.Meta)
                        }
                    }
                }
            }
            CargaDePlano.Falla -> V4Tarjeta(Modifier.fillMaxWidth()) {
                V4Estado(
                    V4Gl.MapTrifoldFill, "No pudimos cargar el plano", "Revisa tu conexión e inténtalo de nuevo.",
                    modulo = "recintos", boton = "Reintentar", onBoton = onReintentar,
                )
            }
            else -> V4Esqueleto(Modifier.fillMaxWidth().height(240.dp), radio = V4Dim.RXl)
        }
    }
}

@Composable
private fun Lienzo(plano: PlanoDeRecinto, onVer3D: () -> Unit) {
    val mapa = plano.mapa
    val rutas = remember(plano) {
        mapa.secciones.map { s ->
            Path().apply {
                for (i in 0 until s.poligono.size / 2) {
                    if (i == 0) moveTo(s.poligono[0], s.poligono[1]) else lineTo(s.poligono[i * 2], s.poligono[i * 2 + 1])
                }
                close()
            }
        }
    }
    val pincel = remember { Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE } }
    val medidor = rememberTextMeasurer()
    val rotulo = remember(plano) { mapa.escenario?.let { medidor.measure(it.tipo.nombre, V4Letra.Meta, maxLines = 1) } }
    val proporcion = (mapa.limites.ancho / mapa.limites.alto.coerceAtLeast(1f)).coerceIn(0.9f, 1.9f)
    val descripcion = "Plano del recinto. Zonas: " + plano.zonas.joinToString(", ") { it.nombre }
    Canvas(
        Modifier.fillMaxWidth().aspectRatio(proporcion).clip(RoundedCornerShape(V4Dim.RXl)).background(Color(PaletaMapa.FONDO))
            .clickable(role = Role.Button, onClickLabel = "Ver en 3D", onClick = onVer3D)
            .semantics { contentDescription = descripcion },
    ) {
        val margen = 16.dp.toPx()
        val l = mapa.limites
        val s = min((size.width - 2 * margen) / l.ancho.coerceAtLeast(1f), (size.height - 2 * margen) / l.alto.coerceAtLeast(1f))
        val visible = LugaresDeZona.PASO_VISIBLE_DP.dp.toPx()
        withTransform({
            translate(size.width / 2 - l.cx * s, size.height / 2 - l.cy * s)
            scale(s, s, Offset.Zero)
        }) {
            mapa.escenario?.let { e ->
                val radio = CornerRadius(min(e.ancho, e.fondo) * 0.08f)
                drawRoundRect(Color.White.copy(alpha = 0.14f), Offset(e.x, e.y), Size(e.ancho, e.fondo), radio)
                drawRoundRect(Color.White.copy(alpha = 0.4f), Offset(e.x, e.y), Size(e.ancho, e.fondo), radio, style = Stroke(1.dp.toPx() / s))
            }
            val lienzo = drawContext.canvas.nativeCanvas
            mapa.secciones.forEachIndexed { i, _ ->
                val color = tonoDeZona(plano.tonos[i])
                val butacas = plano.butacas[i]
                val lugares = mapa.lugares.getOrNull(i)
                val paso = if (butacas != null) plano.pasoDeButaca else lugares?.paso ?: 0f
                val seDistinguen = paso * s >= visible
                // Tan chicos que serían una mancha: la zona entera de su color.
                drawPath(rutas[i], color.copy(alpha = if (seDistinguen) 0.16f else 0.8f))
                drawPath(rutas[i], color.copy(alpha = 0.55f), style = Stroke(1.dp.toPx() / s))
                if (!seDistinguen) return@forEachIndexed
                pincel.color = color.toArgb()
                pincel.strokeWidth = paso * LugaresDeZona.LADO
                if (butacas != null) {
                    pincel.strokeCap = Paint.Cap.SQUARE
                    lienzo.drawPoints(butacas, pincel)
                } else if (lugares != null) {
                    pincel.strokeCap = Paint.Cap.BUTT
                    lienzo.drawLines(lugares.trazos, pincel)
                }
            }
        }
        val e = mapa.escenario
        if (e != null && rotulo != null && rotulo.size.width + 8.dp.toPx() <= e.ancho * s && rotulo.size.height <= e.fondo * s) {
            val centro = Offset(size.width / 2 + (e.cx - l.cx) * s, size.height / 2 + (e.cy - l.cy) * s)
            drawText(rotulo, Color.White, centro - Offset(rotulo.size.width / 2f, rotulo.size.height / 2f))
        }
    }
}
