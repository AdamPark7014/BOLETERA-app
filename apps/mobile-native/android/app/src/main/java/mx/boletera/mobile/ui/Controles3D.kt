package mx.boletera.mobile.ui

import mx.boletera.mobile.ui.comprador.letraGrande
import androidx.annotation.DrawableRes
import mx.boletera.mobile.ui.v4.LocalV4
import mx.boletera.mobile.ui.v4.V4Boton
import mx.boletera.mobile.ui.v4.V4BotonIcono
import mx.boletera.mobile.ui.v4.V4EstiloBoton
import mx.boletera.mobile.ui.v4.V4Gl
import mx.boletera.mobile.ui.v4.V4Icono
import mx.boletera.mobile.ui.v4.V4Letra
import mx.boletera.mobile.ui.v4.V4Oro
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
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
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
import mx.boletera.mobile.ui.visor3d.irAlVecino
import mx.boletera.mobile.ui.visor3d.VecinosVisor3D
import mx.boletera.mobile.ui.mapa.ubicarAsiento
import mx.boletera.mobile.ui.mapa.nombreDeNegocio
import mx.boletera.mobile.ui.mapa.MapaZonas
import mx.boletera.mobile.ui.comprador.precio
import mx.boletera.mobile.ui.comun.Alto
import mx.boletera.mobile.data.CatalogEvent
import mx.boletera.mobile.data.descripcionDeAsiento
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
    /** Falso cuando «Plano | 3D» ya va en la cabecera de la pantalla: repetido se veía dos veces seguidas. */
    conSegmentado: Boolean = true,
) {
    val c = LocalV4.current
    val listo = control.fase is FaseVisor3D.Listo
    Column(modifier.fillMaxWidth().background(c.bg)) {
        if (conSegmentado) Row(
            Modifier.fillMaxWidth().heightIn(min = ALTO_BARRA_3D).padding(horizontal = 16.dp, vertical = Esp.S),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(Esp.S),
        ) {
            SegmentadoVista(en3D = true, alPlano = alPlano, al3D = {}, modifier = Modifier.weight(1f))
        }
        // En su propio renglón: al lado del segmentado «Mejor vista» se cortaba. Con letra grande se desplaza.
        if (listo && control.modo == ModoVisor3D.ORBIT) {
            Row(
                Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = 16.dp).padding(bottom = Esp.S),
                horizontalArrangement = Arrangement.spacedBy(Esp.S),
            ) {
                ChipCapa("Precio", control.capa == CapaVisor3D.PRECIO) { alternarCapa(control, CapaVisor3D.PRECIO) }
                ChipCapa("Ocupación", control.capa == CapaVisor3D.OCUPACION) { alternarCapa(control, CapaVisor3D.OCUPACION) }
                ChipCapa("Mejor vista", control.capa == CapaVisor3D.VISTA) { alternarCapa(control, CapaVisor3D.VISTA) }
            }
        }
        Box(Modifier.fillMaxWidth().height(1.dp).background(c.line))
    }
}

private fun alternarCapa(control: ControlVisor3D, capa: CapaVisor3D) {
    control.elegirCapa(if (control.capa == capa) CapaVisor3D.ZONAS else capa)
}

@Composable
private fun ChipCapa(texto: String, activo: Boolean, alTocar: () -> Unit) {
    val c = LocalV4.current
    val forma = RoundedCornerShape(BtRadio.Pill)
    Box(
        Modifier
            .heightIn(min = 44.dp)
            .clip(forma)
            .background(if (activo) c.ink else c.card)
            .border(BorderStroke(1.dp, if (activo) c.ink else c.line2), forma)
            .semantics {
                role = Role.Switch
                selected = activo
            }
            .clickable(onClick = alTocar)
            .padding(horizontal = Esp.M),
        contentAlignment = Alignment.Center,
    ) {
        Text(texto, style = V4Letra.LabelStrong, color = if (activo) c.onInk else c.tx, maxLines = 1)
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
    /** Los asientos DISPONIBLES de al lado del que se mira (los calcula el visor); `null` = el visor no los manda y los botones se ocultan. */
    vecinos: VecinosVisor3D? = null,
    /** Para decir «Fila C · Asiento 28», la sección y el precio del asiento que se mira. */
    zonas: MapaZonas? = null,
    /** «Elegir este lugar»: el id del asiento que se mira pasa a ser el elegido (o, si ya lo era, se vuelve a la vista general). */
    alElegirEsteLugar: (String) -> Unit = {},
) {
    val c = LocalV4.current
    val enAsiento = control.modo == ModoVisor3D.SEAT
    val mirable = asientoParaMirar(control, asientos)
    Column(modifier.fillMaxWidth().background(c.bg)) {
        Box(Modifier.fillMaxWidth().height(1.dp).background(c.line))
        Column(
            Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = Esp.S),
            verticalArrangement = Arrangement.spacedBy(Esp.Mini),
        ) {
            if (enAsiento) {
                PanelDesdeTuAsiento(control, asientos, vecinos, zonas, alElegirEsteLugar)
            } else {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Esp.S)) {
                    if (mirable != null) {
                        // Todo el ancho que deja «Reiniciar» es suyo: repartido a medias, el letrero salía cortado («Desde tu»).
                        Box(Modifier.weight(1f)) {
                            PildoraBarra("Desde tu asiento", V4Gl.EyeFill) { control.verDesdeAsiento(mirable.id) }
                        }
                    } else {
                        Text(
                            "Toca un asiento para ver desde ahí",
                            style = V4Letra.Label,
                            color = c.tx2,
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.weight(1f),
                        )
                    }
                    // Con letra enorme «Reiniciar» va solo en ícono: así «Desde tu asiento» se lee completo.
                    if (letraGrande()) V4BotonIcono(V4Gl.ArrowClockwise, "Reiniciar la vista", { control.recentrar() })
                    else PildoraBarra("Reiniciar", V4Gl.ArrowClockwise) { control.recentrar() }
                }
            }
        }
    }
}

/** La cabecera de «Desde tu asiento» (maqueta 04): volver a la vista general, el título y de qué evento y recinto es. */
@Composable
internal fun CabeceraDeAsiento3D(evento: CatalogEvent, alVolver: () -> Unit, modifier: Modifier = Modifier) {
    val c = LocalV4.current
    Row(
        modifier.fillMaxWidth().background(c.bg).heightIn(min = ALTO_BARRA_3D).padding(horizontal = 16.dp, vertical = Esp.S),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        V4BotonIcono(V4Gl.CaretLeft, "Volver a la vista general", alVolver)
        Column(Modifier.weight(1f).padding(start = Esp.S + Esp.Mini)) {
            Text("Desde tu asiento", style = V4Letra.Strong, color = c.tx, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.semantics { heading() })
            val sub = listOfNotNull(evento.title.takeIf { it.isNotBlank() }, evento.venueName?.takeIf { it.isNotBlank() }).joinToString(" · ")
            if (sub.isNotEmpty()) Text(sub, style = V4Letra.Meta, color = c.tx2, maxLines = 2, overflow = TextOverflow.Ellipsis)
        }
    }
}

/** Lo que se sabe del asiento que se mira: «Fila C · Asiento 28», la zona y el precio final de un boleto en ella. */
private class AsientoVisto(val descripcion: String?, val zona: String?, val precio: Double?, val disponibles: Int?)

private fun asientoVisto(control: ControlVisor3D, asientos: List<AsientoElegido>, zonas: MapaZonas?): AsientoVisto {
    val id = control.asientoId
    val elegido = asientos.firstOrNull { it.id == id }
    val ubicado = if (id != null && zonas != null) ubicarAsiento(zonas, id, null) else null
    val zona = ubicado?.first
    val a = zona?.seccion?.asientos
    val i = ubicado?.second
    val descripcion = elegido?.descripcion
        ?: if (a != null && i != null) descripcionDeAsiento(a.palcos[i], a.filas[i], a.numeros[i]) else null
    val oferta = zona?.oferta
    return AsientoVisto(
        descripcion = descripcion,
        zona = zona?.let { nombreDeNegocio(it) } ?: elegido?.zona,
        precio = oferta?.let { it.desglose?.total ?: it.allInPrice },
        disponibles = oferta?.remainingQuantity,
    )
}

/** «Asiento 27» para el botón del vecino; sin dato, «Asiento anterior» o «Asiento siguiente». */
private fun etiquetaDeVecino(zonas: MapaZonas?, id: String?, anterior: Boolean): String {
    val generico = if (anterior) "Asiento anterior" else "Asiento siguiente"
    if (id == null || zonas == null) return generico
    val (zona, i) = ubicarAsiento(zonas, id, null) ?: return generico
    val numero = zona.seccion.asientos?.numeros?.getOrNull(i)?.takeIf { it.isNotBlank() } ?: return generico
    return "Asiento $numero"
}

/**
 * «Desde tu asiento» (maqueta 04): los dos botones de al lado (el vecino DISPONIBLE, que calcula el visor), qué asiento es y
 * cuánto cuesta, y UN botón dorado «Elegir este lugar». «Mirar atrás» y «Reiniciar» siguen a un toque, en texto.
 */
@Composable
private fun PanelDesdeTuAsiento(
    control: ControlVisor3D,
    asientos: List<AsientoElegido>,
    vecinos: VecinosVisor3D?,
    zonas: MapaZonas?,
    alElegirEsteLugar: (String) -> Unit,
) {
    val c = LocalV4.current
    val visto = asientoVisto(control, asientos, zonas)
    val idVisto = control.asientoId
    val yaEsSuyo = idVisto != null && asientos.any { it.id == idVisto }
    // Letra enorme: el panel se comía la vista. Queda un renglón de controles; asiento, precio y compra ya están en la hoja de abajo.
    val apretado = letraGrande()
    if (vecinos != null) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Esp.S)) {
            BotonDeVecino(etiquetaDeVecino(zonas, vecinos.anterior, anterior = true), V4Gl.CaretLeft, enIzquierda = true, activo = vecinos.anterior != null, modifier = Modifier.weight(1f)) {
                control.irAlVecino(-1)
            }
            BotonDeVecino(etiquetaDeVecino(zonas, vecinos.siguiente, anterior = false), V4Gl.CaretRight, enIzquierda = false, activo = vecinos.siguiente != null, modifier = Modifier.weight(1f)) {
                control.irAlVecino(1)
            }
            if (apretado) {
                V4BotonIcono(V4Gl.ArrowUUpLeft, "Mirar atrás", { control.mirarAtras() })
                V4BotonIcono(V4Gl.ArrowClockwise, "Reiniciar la vista", { control.recentrar() })
            }
        }
    } else if (asientos.size > 1) {
        // Sin los vecinos del visor, al menos se puede pasar entre los asientos ya elegidos.
        FilaDeAsiento(control, asientos)
    }
    if (apretado && yaEsSuyo && vecinos != null) return
    Row(Modifier.fillMaxWidth().padding(top = Esp.Mini), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Text(
                listOfNotNull(visto.zona, visto.descripcion).joinToString(" · ").ifEmpty { "Vista desde tu asiento" },
                style = V4Letra.LabelStrong,
                color = c.tx,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
            )
            visto.disponibles?.let { Text(if (it == 1) "1 disponible en la zona" else "$it disponibles en la zona", style = V4Letra.Meta, color = c.tx2) }
        }
        visto.precio?.let { precioFinal ->
            Column(horizontalAlignment = Alignment.End, modifier = Modifier.padding(start = Esp.S)) {
                Text(precio(precioFinal), style = V4Letra.FigM, color = c.tx, maxLines = 1)
                Text("con cargos e IVA", style = V4Letra.Meta, color = c.tx2, maxLines = 1)
            }
        }
    }
    // El asiento que se mira ya es el suyo: el botón principal es «Comprar», en la hoja de abajo; aquí solo se regresa al recinto.
    V4Boton(
        if (yaEsSuyo) "Volver al mapa" else "Elegir este lugar",
        onClick = { idVisto?.let(alElegirEsteLugar) },
        habilitado = idVisto != null,
        estilo = if (yaEsSuyo) V4EstiloBoton.Secundario else V4EstiloBoton.Primario,
        modifier = Modifier.padding(top = Esp.Mini),
    )
    if (!apretado || vecinos == null) Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.Center) {
        V4Boton("Mirar atrás", onClick = { control.mirarAtras() }, estilo = V4EstiloBoton.Texto, anchoCompleto = false)
        V4Boton("Reiniciar la vista", onClick = { control.recentrar() }, estilo = V4EstiloBoton.Texto, anchoCompleto = false)
    }
}

@Composable
private fun BotonDeVecino(texto: String, @DrawableRes icono: Int, enIzquierda: Boolean, activo: Boolean, modifier: Modifier, alTocar: () -> Unit) {
    val c = LocalV4.current
    val forma = RoundedCornerShape(BtRadio.Pill)
    val color = if (activo) c.tx else c.tx3.copy(alpha = 0.5f)
    Row(
        modifier
            .heightIn(min = Alto.Boton)
            .clip(forma)
            .background(c.bg2)
            .clickable(enabled = activo, role = Role.Button, onClick = alTocar)
            .semantics { contentDescription = texto }
            .padding(horizontal = if (letraGrande()) Esp.S else Esp.M),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.Center,
    ) {
        if (enIzquierda) V4Icono(icono, color, tam = 18.dp)
        // Con letra enorme basta el número junto a la flecha; TalkBack sigue diciendo «Asiento 6».
        Text(if (letraGrande()) texto.removePrefix("Asiento ") else texto, style = V4Letra.Strong, color = color, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false).padding(horizontal = Esp.S))
        if (!enIzquierda) V4Icono(icono, color, tam = 18.dp)
    }
}

/** «Asiento 2 de 3 · Fila C · Asiento 28» con las flechas para pasar al anterior y al siguiente. */
@Composable
private fun FilaDeAsiento(control: ControlVisor3D, asientos: List<AsientoElegido>) {
    val c = LocalV4.current
    val actual = asientos.firstOrNull { it.id == control.asientoId }
    val indice = asientos.indexOfFirst { it.id == control.asientoId }
    val varios = asientos.size > 1
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        if (varios) V4BotonIcono(V4Gl.CaretLeft, "Asiento anterior", { irAlAsiento(control, asientos, -1) })
        Column(Modifier.weight(1f).padding(horizontal = Esp.S), horizontalAlignment = Alignment.CenterHorizontally) {
            Text(
                actual?.descripcion ?: "Vista desde tu asiento",
                style = V4Letra.LabelStrong,
                color = c.tx,
                textAlign = TextAlign.Center,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
            )
            if (varios && indice >= 0) {
                Text("Asiento ${indice + 1} de ${asientos.size}", style = V4Letra.Meta, color = c.tx2, textAlign = TextAlign.Center)
            }
        }
        if (varios) V4BotonIcono(V4Gl.CaretRight, "Asiento siguiente", { irAlAsiento(control, asientos, +1) })
    }
}

@Composable
private fun PildoraBarra(
    texto: String,
    @DrawableRes icono: Int,
    modifier: Modifier = Modifier,
    alTocar: () -> Unit,
) {
    val c = LocalV4.current
    val forma = RoundedCornerShape(BtRadio.Pill)
    Row(
        modifier
            .heightIn(min = BtTamano.TactilMinimo)
            .clip(forma)
            .background(c.card)
            .border(BorderStroke(1.dp, c.line2), forma)
            .clickable(role = Role.Button, onClick = alTocar)
            .padding(horizontal = Esp.M),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(Esp.S),
    ) {
        V4Icono(icono, c.goldText, tam = 18.dp)
        Text(texto, style = V4Letra.LabelStrong, color = c.tx, maxLines = 1)
    }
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
    val c = LocalV4.current
    val listo = control.fase is FaseVisor3D.Listo
    val enAsiento = control.modo == ModoVisor3D.SEAT
    val mirable = asientoParaMirar(control, asientos)
    Row(modifier.fillMaxHeight()) {
        Column(
            Modifier
                .width(64.dp)
                .fillMaxHeight()
                .background(c.bg)
                .verticalScroll(rememberScrollState())
                .padding(vertical = Esp.S),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(Esp.S),
        ) {
            botonVolver?.invoke()
            ItemRiel(V4Gl.MapTrifold, "Ver el plano", false, alPlano)
            if (listo) {
                if (!enAsiento) {
                    ItemRiel(V4Gl.Tag, "Ver por precio", control.capa == CapaVisor3D.PRECIO) { alternarCapa(control, CapaVisor3D.PRECIO) }
                    ItemRiel(V4Gl.ArmchairFill, "Ver ocupación", control.capa == CapaVisor3D.OCUPACION) { alternarCapa(control, CapaVisor3D.OCUPACION) }
                    ItemRiel(V4Gl.SparkleFill, "Ver la mejor vista", control.capa == CapaVisor3D.VISTA) { alternarCapa(control, CapaVisor3D.VISTA) }
                    if (mirable != null) ItemRiel(V4Gl.EyeFill, "Desde tu asiento", false) { control.verDesdeAsiento(mirable.id) }
                } else {
                    ItemRiel(V4Gl.MapTrifold, "Vista general", true) { control.verRecinto() }
                    if (asientos.size > 1) {
                        ItemRiel(V4Gl.CaretLeft, "Asiento anterior", false) { irAlAsiento(control, asientos, -1) }
                        ItemRiel(V4Gl.CaretRight, "Asiento siguiente", false) { irAlAsiento(control, asientos, +1) }
                    }
                    ItemRiel(V4Gl.ArrowUUpLeft, "Mirar atrás", false) { control.mirarAtras() }
                }
                ItemRiel(V4Gl.ArrowClockwise, "Reiniciar la vista", false) { control.recentrar() }
            }
        }
        Box(Modifier.width(1.dp).fillMaxHeight().background(c.line))
    }
}

@Composable
private fun ItemRiel(@DrawableRes icono: Int, descripcion: String, activo: Boolean, alTocar: () -> Unit) {
    val c = LocalV4.current
    Box(
        Modifier
            .size(BtTamano.TactilMinimo)
            .clip(CircleShape)
            .background(if (activo) c.ink else c.card)
            .border(BorderStroke(1.dp, if (activo) c.ink else c.line2), CircleShape)
            .semantics {
                contentDescription = descripcion
                selected = activo
            }
            .clickable(role = Role.Button, onClick = alTocar),
        contentAlignment = Alignment.Center,
    ) { V4Icono(icono, if (activo) c.onInk else c.tx, tam = 22.dp) }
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
    val c = LocalV4.current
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
            .background(c.card)
            .border(BorderStroke(1.dp, c.line2), RoundedCornerShape(BtRadio.Lg))
            .padding(Esp.M)
            .semantics {
                contentDescription = "Preparando el recinto en 3D. $texto"
                liveRegion = LiveRegionMode.Polite
            },
        verticalArrangement = Arrangement.spacedBy(Esp.S),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text("Paso $paso de 2", style = V4Letra.Meta, color = c.tx2)
        Text(texto, style = V4Letra.LabelStrong, color = c.tx, textAlign = TextAlign.Center)
        LinearProgressIndicator(
            modifier = Modifier.fillMaxWidth().height(4.dp).clip(CircleShape),
            color = V4Oro.C500,
            trackColor = c.bg2,
        )
        if (lento) {
            Text(
                "En este teléfono tarda un poco más. Puedes esperar o elegir tu lugar en el plano.",
                style = V4Letra.Meta,
                color = c.tx2,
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
                ) { Text("Ver el plano", style = V4Letra.LabelStrong, color = c.goldText) }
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
