package mx.boletera.mobile.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.produceState
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.delay
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.Ph
import mx.boletera.mobile.ui.comun.Tipo
import mx.boletera.mobile.ui.comun.seminegrita
import mx.boletera.mobile.ui.mapa.AsientoElegido
import mx.boletera.mobile.ui.visor3d.CapaVisor3D
import mx.boletera.mobile.ui.visor3d.ControlVisor3D
import mx.boletera.mobile.ui.visor3d.FaseVisor3D
import mx.boletera.mobile.ui.visor3d.ModoVisor3D

/*
 * Controles del recinto en 3D, FUERA de la escena (Adam, 20-12-2026: «Plano · 3D», «Precio», «Ocupación», «Desde tu asiento»,
 * «Vista general» y los botones redondos flotaban encima del recinto, tapaban secciones y el texto no se leía sobre las
 * butacas). El visor se pide con `mostrarControles = false` y estas barras, sólidas, van arriba y abajo de la escena (o en un
 * riel a la izquierda con el teléfono acostado): la escena queda limpia y cada control se lee sobre un fondo liso.
 */

/** Alto de una barra de controles de una sola fila. */
internal val ALTO_BARRA_3D = 56.dp

/** El asiento desde el que se puede mirar: el que ya se está viendo, o el último elegido. */
internal fun asientoParaMirar(control: ControlVisor3D, asientos: List<AsientoElegido>): AsientoElegido? =
    asientos.firstOrNull { it.id == control.asientoId } ?: asientos.lastOrNull()

/** Pasa al asiento anterior (`-1`) o al siguiente (`+1`) de los elegidos y mira desde ahí, dando la vuelta al llegar al final. */
internal fun irAlAsiento(control: ControlVisor3D, asientos: List<AsientoElegido>, paso: Int) {
    if (asientos.isEmpty()) return
    val actual = asientos.indexOfFirst { it.id == control.asientoId }.takeIf { it >= 0 } ?: asientos.lastIndex
    val destino = asientos[((actual + paso) % asientos.size + asientos.size) % asientos.size]
    control.verDesdeAsiento(destino.id)
}

// ───────────────────────── barra de arriba ─────────────────────────

/** «Plano · 3D» y las capas de color (precio, ocupación, vista). Sólida y fuera de la escena. */
@Composable
internal fun BarraSuperior3D(
    control: ControlVisor3D,
    alPlano: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val bt = LocalBt.current
    val listo = control.fase is FaseVisor3D.Listo
    Column(modifier.fillMaxWidth().background(bt.surface1)) {
        Row(
            Modifier.fillMaxWidth().heightIn(min = ALTO_BARRA_3D).padding(horizontal = Esp.S + Esp.Mini, vertical = Esp.S),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(Esp.S),
        ) {
            SegmentadoVista(en3D = true, alPlano = alPlano, al3D = {})
            if (listo && control.modo == ModoVisor3D.ORBIT) {
                Row(
                    Modifier.weight(1f).horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(Esp.S),
                ) {
                    ChipCapa("Precio", control.capa == CapaVisor3D.PRECIO) { alternarCapa(control, CapaVisor3D.PRECIO) }
                    ChipCapa("Ocupación", control.capa == CapaVisor3D.OCUPACION) { alternarCapa(control, CapaVisor3D.OCUPACION) }
                    ChipCapa("Mejor vista", control.capa == CapaVisor3D.VISTA) { alternarCapa(control, CapaVisor3D.VISTA) }
                }
            }
        }
        Box(Modifier.fillMaxWidth().height(1.dp).background(bt.hairline))
    }
}

private fun alternarCapa(control: ControlVisor3D, capa: CapaVisor3D) {
    control.elegirCapa(if (control.capa == capa) CapaVisor3D.ZONAS else capa)
}

@Composable
private fun ChipCapa(texto: String, activo: Boolean, alTocar: () -> Unit) {
    val bt = LocalBt.current
    val forma = RoundedCornerShape(BtRadio.Pill)
    Box(
        Modifier
            .heightIn(min = BtTamano.Chip)
            .clip(forma)
            .background(if (activo) bt.goldWash else bt.surface3)
            .border(BorderStroke(1.dp, if (activo) bt.goldDeep else bt.line), forma)
            .semantics {
                role = Role.Switch
                selected = activo
            }
            .clickable(onClick = alTocar)
            .padding(horizontal = Esp.M),
        contentAlignment = Alignment.Center,
    ) {
        Text(texto, style = Tipo.Secundario.seminegrita(), color = if (activo) bt.goldText else bt.text1, maxLines = 1)
    }
}

// ───────────────────────── barra de abajo ─────────────────────────

/**
 * «Desde tu asiento», «Vista general», asiento anterior y siguiente, mirar atrás y reiniciar la cámara. Va debajo de la escena;
 * la hoja de compra queda debajo de ella, así que ninguna de las dos tapa el recinto.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun BarraInferior3D(
    control: ControlVisor3D,
    asientos: List<AsientoElegido>,
    modifier: Modifier = Modifier,
) {
    val bt = LocalBt.current
    val enAsiento = control.modo == ModoVisor3D.SEAT
    val mirable = asientoParaMirar(control, asientos)
    Column(modifier.fillMaxWidth().background(bt.surface1)) {
        Box(Modifier.fillMaxWidth().height(1.dp).background(bt.hairline))
        Column(
            Modifier.fillMaxWidth().padding(horizontal = Esp.S + Esp.Mini, vertical = Esp.S),
            verticalArrangement = Arrangement.spacedBy(Esp.Mini),
        ) {
            if (enAsiento) {
                FilaDeAsiento(control, asientos)
                FlowRow(
                    Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(Esp.S),
                    verticalArrangement = Arrangement.spacedBy(Esp.S),
                ) {
                    PildoraBarra("Vista general", Ph.MapTrifold, activa = true) { control.verRecinto() }
                    PildoraBarra("Mirar atrás", Ph.ArrowUUpLeft) { control.mirarAtras() }
                    PildoraBarra("Reiniciar", Ph.ArrowsClockwise) { control.recentrar() }
                }
            } else {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Esp.S)) {
                    if (mirable != null) {
                        PildoraBarra("Desde tu asiento", Ph.Eye, modifier = Modifier.weight(1f, fill = false)) { control.verDesdeAsiento(mirable.id) }
                        Box(Modifier.weight(1f))
                    } else {
                        Text(
                            "Toca un asiento para elegirlo y ver desde ahí. Arrastra para girar.",
                            style = Tipo.Secundario,
                            color = bt.text2,
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.weight(1f),
                        )
                    }
                    PildoraBarra("Reiniciar", Ph.ArrowsClockwise) { control.recentrar() }
                }
            }
        }
    }
}

/** «Asiento 2 de 3 · Fila C · Asiento 28» con las flechas para pasar al anterior y al siguiente. */
@Composable
private fun FilaDeAsiento(control: ControlVisor3D, asientos: List<AsientoElegido>) {
    val bt = LocalBt.current
    val actual = asientos.firstOrNull { it.id == control.asientoId }
    val indice = asientos.indexOfFirst { it.id == control.asientoId }
    val varios = asientos.size > 1
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        if (varios) BotonRedondoBarra(Ph.CaretLeft, "Asiento anterior") { irAlAsiento(control, asientos, -1) }
        Column(Modifier.weight(1f).padding(horizontal = Esp.S), horizontalAlignment = Alignment.CenterHorizontally) {
            Text(
                actual?.descripcion ?: "Vista desde tu asiento",
                style = Tipo.Secundario.seminegrita(),
                color = bt.text1,
                textAlign = TextAlign.Center,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
            )
            if (varios && indice >= 0) {
                Text("Asiento ${indice + 1} de ${asientos.size}", style = Tipo.Etiqueta, color = bt.text2, textAlign = TextAlign.Center)
            }
        }
        if (varios) BotonRedondoBarra(Ph.CaretRight, "Asiento siguiente") { irAlAsiento(control, asientos, +1) }
    }
}

@Composable
private fun PildoraBarra(
    texto: String,
    icono: ImageVector,
    modifier: Modifier = Modifier,
    activa: Boolean = false,
    alTocar: () -> Unit,
) {
    val bt = LocalBt.current
    val forma = RoundedCornerShape(BtRadio.Pill)
    Row(
        modifier
            .heightIn(min = BtTamano.TactilMinimo)
            .clip(forma)
            .background(if (activa) bt.goldWash else bt.surface3)
            .border(BorderStroke(1.dp, if (activa) bt.goldDeep else bt.line), forma)
            .clickable(role = Role.Button, onClick = alTocar)
            .padding(horizontal = Esp.M),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(Esp.S),
    ) {
        Icon(icono, contentDescription = null, tint = if (activa) bt.goldText else bt.text1, modifier = Modifier.size(BtTamano.IconoFila))
        Text(texto, style = Tipo.Secundario.seminegrita(), color = if (activa) bt.goldText else bt.text1, maxLines = 1)
    }
}

@Composable
private fun BotonRedondoBarra(icono: ImageVector, descripcion: String, alTocar: () -> Unit) {
    val bt = LocalBt.current
    Box(
        Modifier
            .size(BtTamano.TactilMinimo)
            .clip(CircleShape)
            .background(bt.surface3)
            .border(BorderStroke(1.dp, bt.line), CircleShape)
            .semantics { contentDescription = descripcion }
            .clickable(role = Role.Button, onClick = alTocar),
        contentAlignment = Alignment.Center,
    ) { Icon(icono, contentDescription = null, tint = bt.text1, modifier = Modifier.size(BtTamano.IconoAccion)) }
}

// ───────────────────────── riel (teléfono acostado) ─────────────────────────

/** Con el teléfono acostado no sobra alto para dos barras: los mismos controles, en una columna a la izquierda. */
@Composable
internal fun RielLateral3D(
    control: ControlVisor3D,
    asientos: List<AsientoElegido>,
    alPlano: () -> Unit,
    modifier: Modifier = Modifier,
    botonVolver: (@Composable () -> Unit)? = null,
) {
    val bt = LocalBt.current
    val listo = control.fase is FaseVisor3D.Listo
    val enAsiento = control.modo == ModoVisor3D.SEAT
    val mirable = asientoParaMirar(control, asientos)
    Row(modifier.fillMaxHeight()) {
        Column(
            Modifier
                .width(64.dp)
                .fillMaxHeight()
                .background(bt.surface1)
                .verticalScroll(rememberScrollState())
                .padding(vertical = Esp.S),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(Esp.S),
        ) {
            botonVolver?.invoke()
            ItemRiel(Ph.MapTrifold, "Ver el plano", false, alPlano)
            if (listo) {
                if (!enAsiento) {
                    ItemRiel(Ph.Tag, "Ver por precio", control.capa == CapaVisor3D.PRECIO) { alternarCapa(control, CapaVisor3D.PRECIO) }
                    ItemRiel(Ph.UsersThree, "Ver ocupación", control.capa == CapaVisor3D.OCUPACION) { alternarCapa(control, CapaVisor3D.OCUPACION) }
                    ItemRiel(Ph.Sparkle, "Ver la mejor vista", control.capa == CapaVisor3D.VISTA) { alternarCapa(control, CapaVisor3D.VISTA) }
                    if (mirable != null) ItemRiel(Ph.Eye, "Desde tu asiento", false) { control.verDesdeAsiento(mirable.id) }
                } else {
                    ItemRiel(Ph.MapTrifold, "Vista general", true) { control.verRecinto() }
                    if (asientos.size > 1) {
                        ItemRiel(Ph.CaretLeft, "Asiento anterior", false) { irAlAsiento(control, asientos, -1) }
                        ItemRiel(Ph.CaretRight, "Asiento siguiente", false) { irAlAsiento(control, asientos, +1) }
                    }
                    ItemRiel(Ph.ArrowUUpLeft, "Mirar atrás", false) { control.mirarAtras() }
                }
                ItemRiel(Ph.ArrowsClockwise, "Reiniciar la vista", false) { control.recentrar() }
            }
        }
        Box(Modifier.width(1.dp).fillMaxHeight().background(bt.hairline))
    }
}

@Composable
private fun ItemRiel(icono: ImageVector, descripcion: String, activo: Boolean, alTocar: () -> Unit) {
    val bt = LocalBt.current
    Box(
        Modifier
            .size(BtTamano.TactilMinimo)
            .clip(CircleShape)
            .background(if (activo) bt.goldWash else bt.surface3)
            .border(BorderStroke(1.dp, if (activo) bt.goldDeep else bt.line), CircleShape)
            .semantics {
                contentDescription = descripcion
                selected = activo
            }
            .clickable(role = Role.Button, onClick = alTocar),
        contentAlignment = Alignment.Center,
    ) { Icon(icono, contentDescription = null, tint = if (activo) bt.goldText else bt.text1, modifier = Modifier.size(BtTamano.IconoAccion)) }
}

// ───────────────────────── carga con avance ─────────────────────────

/**
 * Mientras llegan los lugares ocupados y se arma la escena: dice en qué paso va y cuánto lleva, y a los 8 segundos ofrece el
 * plano para no dejar a nadie mirando una pantalla negra.
 */
@Composable
internal fun AvanceDeCarga3D(
    paso: Int,
    alVerPlano: (() -> Unit)?,
    modifier: Modifier = Modifier,
) {
    val bt = LocalBt.current
    val segundos by produceState(0) {
        while (true) {
            delay(1_000)
            value += 1
        }
    }
    val texto = when (paso) {
        1 -> "Revisando qué lugares siguen libres…"
        else -> "Armando el recinto en 3D…"
    }
    val lento = segundos >= 8
    Column(
        modifier
            .widthIn(max = 320.dp)
            .clip(RoundedCornerShape(BtRadio.Lg))
            .background(bt.surface2)
            .border(BorderStroke(1.dp, bt.line), RoundedCornerShape(BtRadio.Lg))
            .padding(Esp.M)
            .semantics {
                contentDescription = "Preparando el recinto en 3D. $texto"
                liveRegion = LiveRegionMode.Polite
            },
        verticalArrangement = Arrangement.spacedBy(Esp.S),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text("Paso $paso de 2", style = Tipo.Etiqueta, color = bt.text2)
        Text(texto, style = Tipo.Secundario.seminegrita(), color = bt.text1, textAlign = TextAlign.Center)
        LinearProgressIndicator(
            modifier = Modifier.fillMaxWidth().height(4.dp).clip(CircleShape),
            color = bt.gold,
            trackColor = bt.surface4,
        )
        if (lento) {
            Text(
                "En este teléfono tarda un poco más. Puedes esperar o elegir tu lugar en el plano.",
                style = Tipo.Etiqueta,
                color = bt.text2,
                textAlign = TextAlign.Center,
            )
            if (alVerPlano != null) {
                Box(
                    Modifier
                        .heightIn(min = BtTamano.TactilMinimo)
                        .clip(RoundedCornerShape(BtRadio.Pill))
                        .clickable(role = Role.Button, onClick = alVerPlano)
                        .padding(horizontal = Esp.M),
                    contentAlignment = Alignment.Center,
                ) { Text("Ver el plano", style = Tipo.Secundario.seminegrita(), color = bt.goldText) }
            }
        }
    }
}

// ───────────────────────── entrada de la ficha ─────────────────────────

/** Un cubo de líneas (el ícono de «3D»): hexágono con las tres aristas que se juntan al frente. */
@Composable
internal fun IconoCubo(tinta: Color, modifier: Modifier = Modifier, tamano: Dp = 40.dp) {
    Canvas(modifier.size(tamano)) {
        val w = size.width
        val h = size.height
        val trazo = Stroke(width = w * 0.06f, cap = StrokeCap.Round, join = StrokeJoin.Round)
        fun p(x: Float, y: Float) = Offset(w * x, h * y)
        val contorno = androidx.compose.ui.graphics.Path().apply {
            moveTo(w * 0.5f, h * 0.08f)
            lineTo(w * 0.9f, h * 0.30f)
            lineTo(w * 0.9f, h * 0.70f)
            lineTo(w * 0.5f, h * 0.92f)
            lineTo(w * 0.1f, h * 0.70f)
            lineTo(w * 0.1f, h * 0.30f)
            close()
        }
        drawPath(contorno, tinta, style = trazo)
        drawLine(tinta, p(0.1f, 0.30f), p(0.5f, 0.52f), strokeWidth = trazo.width, cap = StrokeCap.Round)
        drawLine(tinta, p(0.9f, 0.30f), p(0.5f, 0.52f), strokeWidth = trazo.width, cap = StrokeCap.Round)
        drawLine(tinta, p(0.5f, 0.52f), p(0.5f, 0.92f), strokeWidth = trazo.width, cap = StrokeCap.Round)
    }
}
