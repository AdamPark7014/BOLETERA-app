package mx.boletera.mobile.ui.v4

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.OfferCard
import mx.boletera.mobile.data.resumenPreciosPorTipo
import mx.boletera.mobile.ui.comprador.NivelZonas
import mx.boletera.mobile.ui.comprador.ZonaVista
import mx.boletera.mobile.ui.comprador.etiquetaDisponibilidad
import mx.boletera.mobile.ui.comprador.letraGrande
import mx.boletera.mobile.ui.comprador.precio
import mx.boletera.mobile.ui.comprador.textoDisponibles

/*
 * Evento SIN mapa del recinto (maquetas 83 y 84): las zonas son tarjetas con franja de color, círculo de elección, nombre, cuántos
 * quedan y el precio con todo incluido; elegida una, «Tus boletos» (cantidad), «¿Dónde te sientas?» y el código de preventa. La
 * barra de abajo («Elige una zona» → «Comprar · N boletos · $…») y su desglose son las de la ficha (V4Evento.kt). Con letra grande
 * (1,3× o más) el precio baja debajo del nombre y nada se parte ni se corta.
 */

/** Las zonas del evento, una tarjeta por zona. La franja de la izquierda va de claro a oscuro con el color del evento. */
@Composable
internal fun V4ZonasSinMapa(
    niveles: List<NivelZonas>,
    seleccionada: OfferCard?,
    edadEvento: Int,
    onElegir: (OfferCard) -> Unit,
) {
    val tinte = LocalV4Tinte.current
    val zonas = remember(niveles) { niveles.flatMap { n -> n.zonas.map { z -> (if (n.esUnaZona) z.nivel else z.rotulo) to z } } }
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        zonas.forEachIndexed { i, (titulo, z) ->
            val avance = if (zonas.size <= 1) 0.35f else i.toFloat() / (zonas.size - 1)
            val franja = Color.hsl(tinte.matiz, 0.60f, 0.68f - 0.40f * avance)
            V4FilaDeZona(titulo, z, edadEvento, seleccionada?.id == z.oferta.id, franja) { onElegir(z.oferta) }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun V4FilaDeZona(titulo: String, z: ZonaVista, edadEvento: Int, elegida: Boolean, franja: Color, onClick: () -> Unit) {
    val c = LocalV4.current
    val o = z.oferta
    val agotada = o.agotada
    val forma = RoundedCornerShape(V4Dim.RXl)
    val apilada = letraGrande()
    val disponibilidad = etiquetaDisponibilidad(o)
    val extras = buildList {
        if (z.visibilidadLimitada) add("Visibilidad limitada")
        if (o.minAge != null && o.minAge > edadEvento) add("Mayores de ${o.minAge} años")
    }
    val voz = buildString {
        append(titulo)
        textoDisponibles(o)?.let { append(", $it") }
        append(", ${precio(o.allInPrice)}")
        if (agotada) append(", agotada")
        if (elegida) append(", elegida")
    }
    Box(
        Modifier
            .fillMaxWidth()
            .heightIn(min = 84.dp)
            .alpha(if (agotada) 0.6f else 1f)
            .clip(forma)
            .background(if (elegida) V4Oro.C500.copy(alpha = 0.16f) else c.card)
            .border(if (elegida) 2.dp else 1.dp, if (elegida) V4Oro.C500 else if (c.oscuro) c.line2 else c.line, forma)
            .selectable(selected = elegida, enabled = !agotada, role = Role.RadioButton, onClick = onClick)
            .semantics(mergeDescendants = true) { contentDescription = voz },
        contentAlignment = Alignment.CenterStart,
    ) {
        // La franja mide el 62 % de la tarjeta: se mide contra el tamaño que ya tiene la tarjeta (matchParentSize), no contra el espacio libre.
        Box(Modifier.matchParentSize()) {
            Box(
                Modifier
                    .align(Alignment.CenterStart)
                    .fillMaxHeight(0.62f)
                    .width(6.dp)
                    .clip(RoundedCornerShape(topEnd = 3.dp, bottomEnd = 3.dp))
                    .background(franja),
            )
        }
        Row(
            Modifier.fillMaxWidth().padding(start = 20.dp, end = 18.dp, top = 14.dp, bottom = 14.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(
                Modifier
                    .size(28.dp)
                    .clip(CircleShape)
                    .then(if (elegida) Modifier.background(c.ink) else Modifier.border(2.dp, c.line2, CircleShape)),
                contentAlignment = Alignment.Center,
            ) {
                if (elegida) V4Icono(V4Gl.Check, c.onInk, tam = 16.dp)
            }
            Spacer(Modifier.width(14.dp))
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text(
                        titulo,
                        color = c.tx,
                        style = V4Letra.Section,
                        maxLines = 3,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.align(Alignment.CenterVertically),
                    )
                    if (disponibilidad != null) {
                        Box(
                            Modifier
                                .align(Alignment.CenterVertically)
                                .clip(RoundedCornerShape(50))
                                .background(if (agotada) c.badBg else c.warnBg)
                                .padding(horizontal = 10.dp, vertical = 3.dp),
                        ) {
                            Text(disponibilidad, color = if (agotada) c.bad else c.warn, style = V4Letra.LabelStrong, maxLines = 1)
                        }
                    }
                }
                if (apilada) Text(precio(o.allInPrice), color = c.tx, style = V4Letra.FigM, maxLines = 1, softWrap = false)
                // Con «Últimos 17» a la vista, «17 disponibles» debajo era el mismo dato dos veces.
                if (disponibilidad == null) textoDisponibles(o)?.let { Text(it, color = c.tx2, style = V4Letra.Body) }
                if (extras.isNotEmpty()) Text(extras.joinToString(" · "), color = c.warn, style = V4Letra.LabelStrong)
                if (!agotada && o.buyerTypePrices.isNotEmpty()) {
                    Text(
                        resumenPreciosPorTipo(o.buyerTypePrices) { precio(it) },
                        color = c.goldText,
                        style = V4Letra.Label,
                        maxLines = 4,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
            if (!apilada) {
                Spacer(Modifier.width(10.dp))
                // El precio no lleva maxLines ni elipsis y no se parte: nunca se corta.
                Text(precio(o.allInPrice), color = c.tx, style = V4Letra.FigM, maxLines = 1, softWrap = false)
            }
        }
    }
}

/**
 * «Tus boletos» (cantidad), «¿Dónde te sientas?» y el código de preventa, ya con una zona elegida. Las mismas reglas de siempre:
 * hasta `tope` por compra; «Mejor lugar» o «Lugar libre en la zona»; el código solo se pide si la zona lo exige o la persona lo abre.
 */
@Composable
internal fun V4TusBoletos(
    oferta: OfferCard?,
    cantidad: Int,
    tope: Int,
    onCantidad: (Int) -> Unit,
    mejorLugar: Boolean,
    onModo: (Boolean) -> Unit,
    codigo: String,
    onCodigo: (String) -> Unit,
    pideCodigo: Boolean,
) {
    val c = LocalV4.current
    var verCodigo by remember { mutableStateOf(false) }
    Column {
        V4Seccion("Tus boletos")
        Spacer(Modifier.height(V4Dim.TituloAContenido))
        V4Tarjeta(modifier = Modifier.fillMaxWidth(), radio = V4Dim.RXl, relleno = PaddingValues(20.dp)) {
            val textos: @Composable (Modifier) -> Unit = { m ->
                Column(m) {
                    Text("Cantidad", color = c.tx, style = V4Letra.Section)
                    Text(
                        if (cantidad >= tope) "Máximo $tope por compra" else "Hasta $tope por compra",
                        color = c.tx2,
                        style = V4Letra.Body,
                    )
                }
            }
            val pasos: @Composable () -> Unit = {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    V4Paso(V4Gl.Minus, "Quitar un boleto", cantidad > 1) { onCantidad(cantidad - 1) }
                    Text(
                        "$cantidad",
                        color = c.tx,
                        style = V4Letra.FigM,
                        textAlign = TextAlign.Center,
                        modifier = Modifier
                            .widthIn(min = 48.dp)
                            .padding(horizontal = 4.dp)
                            .semantics { contentDescription = FormatoEquipo.boletos(cantidad) },
                    )
                    V4Paso(V4Gl.Plus, "Agregar un boleto", cantidad < tope) { onCantidad(cantidad + 1) }
                }
            }
            if (letraGrande()) {
                Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    textos(Modifier.fillMaxWidth())
                    pasos()
                }
            } else {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    textos(Modifier.weight(1f))
                    pasos()
                }
            }
            if (oferta != null && oferta.buyerTypePrices.isNotEmpty()) {
                Spacer(Modifier.height(14.dp))
                Box(Modifier.fillMaxWidth().height(1.dp).background(if (c.oscuro) c.line2 else c.line))
                Spacer(Modifier.height(14.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.Top) {
                    V4Icono(V4Gl.InfoFill, c.goldText, modifier = Modifier.padding(top = 2.dp), tam = 22.dp)
                    Text(
                        "Hay precio con descuento para algunos boletos. Eliges cuántos al pagar.",
                        color = c.tx2,
                        style = V4Letra.Body,
                        modifier = Modifier.weight(1f),
                    )
                }
            }
        }
        Spacer(Modifier.height(28.dp))
        V4Seccion("¿Dónde te sientas?")
        Spacer(Modifier.height(V4Dim.TituloAContenido))
        V4Tarjeta(modifier = Modifier.fillMaxWidth(), radio = V4Dim.RXl, relleno = PaddingValues(16.dp)) {
            V4Segmentado(
                listOf("Mejor lugar", "Lugar libre en la zona"),
                if (mejorLugar) 0 else 1,
                { onModo(it == 0) },
                Modifier.fillMaxWidth(),
                alto = 52.dp,
            )
            Spacer(Modifier.height(12.dp))
            Text(
                if (mejorLugar) "Te damos los mejores asientos que queden en la zona." else "Entras a la zona y te sientas donde haya lugar.",
                color = c.tx2,
                style = V4Letra.Body,
                modifier = Modifier.padding(horizontal = 4.dp),
            )
        }
        Spacer(Modifier.height(12.dp))
        if (verCodigo || codigo.isNotBlank() || pideCodigo) {
            V4Campo(valor = codigo, onCambio = onCodigo, etiqueta = "Código de preventa", modifier = Modifier.fillMaxWidth())
        } else {
            Row(
                Modifier
                    .fillMaxWidth()
                    .heightIn(min = 52.dp)
                    .clip(RoundedCornerShape(16.dp))
                    .clickable(role = Role.Button, onClickLabel = "Escribir el código de preventa") { verCodigo = true }
                    .padding(horizontal = 4.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                V4Icono(V4Gl.Tag, c.goldText, tam = 22.dp)
                Text("¿Tienes un código de preventa?", color = c.goldText, style = V4Letra.Strong, modifier = Modifier.weight(1f))
                V4Icono(V4Gl.CaretDown, c.goldText, tam = 18.dp)
            }
        }
    }
}

/** − o +: 48 dp, gris suave; apagado (y sin respuesta) cuando ya no hay a dónde ir. */
@Composable
private fun V4Paso(@androidx.annotation.DrawableRes glifo: Int, descripcion: String, habilitado: Boolean, onClick: () -> Unit) {
    val c = LocalV4.current
    Box(
        Modifier
            .size(48.dp)
            .alpha(if (habilitado) 1f else 0.4f)
            .clip(CircleShape)
            .background(c.bg2)
            .clickable(enabled = habilitado, role = Role.Button, onClickLabel = descripcion, onClick = onClick)
            .semantics { contentDescription = descripcion },
        contentAlignment = Alignment.Center,
    ) {
        V4Icono(glifo, c.tx, tam = 20.dp)
    }
}
