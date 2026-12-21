package mx.boletera.mobile.ui.taquilla

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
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
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import mx.boletera.mobile.data.MomentoFuncion
import mx.boletera.mobile.data.PosFuncion
import mx.boletera.mobile.data.PosOferta
import mx.boletera.mobile.data.dinero
import mx.boletera.mobile.data.momentoDeFuncion
import mx.boletera.mobile.ui.admin.PosterDeEvento
import mx.boletera.mobile.ui.comun.ConLetraAcotada
import mx.boletera.mobile.ui.mapa.CapaPlano
import mx.boletera.mobile.ui.v4.LocalV4
import mx.boletera.mobile.ui.v4.LocalV4Tinte
import mx.boletera.mobile.ui.v4.V4Dim
import mx.boletera.mobile.ui.v4.V4Gl
import mx.boletera.mobile.ui.v4.V4Icono
import mx.boletera.mobile.ui.v4.V4Insignia
import mx.boletera.mobile.ui.v4.V4Letra
import mx.boletera.mobile.ui.v4.V4Oro
import mx.boletera.mobile.ui.v4.V4Tarjeta
import mx.boletera.mobile.ui.v4.V4Tono
import mx.boletera.mobile.ui.v4.colorDeZonaDeVenta
import mx.boletera.mobile.ui.v4.fraccionDisponible
import mx.boletera.mobile.ui.v4.quedanPocos
import mx.boletera.mobile.ui.v4.v4EstiloPlano

/*
 * Vender en el diseño v4 (21-12-2026): cada zona es una tarjeta con su color (el mismo que tiene en el plano de «Elegir lugar exacto»),
 * el precio grande y una barra de lo que queda; la función lleva la miniatura de su arte. Solo cambia cómo se ve: elegir zona, cambiar
 * la cantidad y todo lo demás lo sigue haciendo el mismo `TaquillaViewModel`.
 */

/** Una zona a la venta: color, nombre, precio grande, barra de disponibles y, a la derecha, «+» o «− N +». */
@Composable
internal fun TarjetaDeZonaV4(
    vm: TaquillaViewModel,
    oferta: PosOferta,
    titulo: String,
    todas: List<PosOferta>,
    modifier: Modifier = Modifier,
) {
    val c = LocalV4.current
    val tinte = LocalV4Tinte.current
    val estilo = remember(c, tinte) { v4EstiloPlano(c, tinte, CapaPlano.PRECIO) }
    val color = remember(todas, oferta, estilo) { Color(colorDeZonaDeVenta(todas, oferta, estilo)) }
    val elegida = oferta.id == vm.zonaId
    val agotada = oferta.agotada
    val libres = oferta.libres
    val pocos = quedanPocos(oferta)
    val fraccion = remember(oferta, todas) { fraccionDisponible(oferta, todas) }
    val forma = RoundedCornerShape(V4Dim.RLg)
    val filo = if (elegida) (if (c.oscuro) c.tx else c.ink) else c.line2
    val estado = when {
        agotada -> "Agotado"
        libres != null -> if (libres == 1) "1 disponible" else "$libres disponibles"
        else -> "Disponible"
    }
    val colorEstado = when {
        agotada -> c.bad
        pocos -> c.warn
        else -> c.tx2
    }
    val colorBarra = when {
        agotada -> c.bad
        pocos -> c.warn
        else -> color
    }
    BoxWithConstraints(modifier.fillMaxWidth()) {
        val angosta = maxWidth < 330.dp
        val controles: @Composable () -> Unit = {
            when {
                agotada -> BotonPaso(mas = true, descripcion = "Zona agotada", onClick = {}, habilitado = false)
                elegida -> ContadorPlano(
                    valor = vm.cantidad,
                    onMenos = { vm.cambiarCantidad(-1) },
                    onMas = { vm.cambiarCantidad(1) },
                    // Con lugar exacto la cantidad es la de asientos: para cambiarla se cambian los asientos.
                    puedeBajar = vm.asientos.isEmpty() && vm.cantidad > 1,
                    puedeSubir = vm.asientos.isEmpty() && vm.zonaActual() != null && vm.cantidad < vm.maximoDeBoletos(),
                )
                else -> BotonPaso(mas = true, descripcion = "Elegir $titulo", onClick = { vm.elegirZona(oferta.id) })
            }
        }
        Column(
            Modifier
                .fillMaxWidth()
                .clip(forma)
                .background(c.card)
                .border(if (elegida) 2.dp else 1.dp, filo, forma)
                .semantics { selected = elegida }
                .clickable(enabled = !agotada, role = Role.RadioButton) { if (elegida) vm.cambiarCantidad(1) else vm.elegirZona(oferta.id) }
                .padding(horizontal = 16.dp, vertical = 14.dp),
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Box(
                    Modifier
                        .size(width = 6.dp, height = 48.dp)
                        .clip(RoundedCornerShape(3.dp))
                        .background(if (agotada) color.copy(alpha = 0.45f) else color),
                )
                Spacer(Modifier.width(12.dp))
                Text(
                    titulo,
                    color = if (agotada) c.tx3 else c.tx,
                    style = V4Letra.Strong.copy(fontSize = 18.sp, lineHeight = 24.sp),
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f),
                )
                Spacer(Modifier.width(10.dp))
                // El precio con su propio espacio: nunca se aprieta contra lo de al lado.
                ConLetraAcotada(1.3f) {
                    Monto(dinero(oferta.precio), tamano = 28.sp, color = if (agotada) c.tx3 else c.tx, alineacion = TextAlign.End)
                }
            }
            Spacer(Modifier.height(12.dp))
            Box(Modifier.fillMaxWidth().height(8.dp).clip(RoundedCornerShape(50)).background(c.bg2)) {
                Box(
                    Modifier
                        .fillMaxWidth(if (agotada) 1f else fraccion)
                        .fillMaxHeight()
                        .clip(RoundedCornerShape(50))
                        .background(if (agotada) colorBarra.copy(alpha = 0.35f) else colorBarra),
                )
            }
            Spacer(Modifier.height(8.dp))
            if (angosta) {
                Text(
                    estado,
                    color = colorEstado,
                    style = V4Letra.Meta.copy(fontSize = 15.sp),
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                Spacer(Modifier.height(6.dp))
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) { controles() }
            } else {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(
                            estado,
                            color = colorEstado,
                            style = V4Letra.Strong.copy(fontSize = 15.sp),
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        oferta.total?.takeIf { it > 0 && libres != null }?.let {
                            Text("de $it", color = c.tx3, style = V4Letra.Meta.copy(fontSize = 14.sp), maxLines = 1)
                        }
                    }
                    Spacer(Modifier.width(8.dp))
                    controles()
                }
            }
        }
    }
}

/** La función que se vende: miniatura de su arte (o su inicial), el nombre, cuándo y dónde, y el vaivén si hay más que elegir. */
@Composable
internal fun SelectorDeFuncionV4(funcion: PosFuncion, puedeCambiar: Boolean, compacta: Boolean, onClick: () -> Unit) {
    val c = LocalV4.current
    V4Tarjeta(
        Modifier.fillMaxWidth(),
        radio = V4Dim.RLg,
        onClick = if (puedeCambiar) onClick else null,
        etiquetaDeToque = "Cambiar de función",
        relleno = PaddingValues(horizontal = 12.dp, vertical = if (compacta) 8.dp else 12.dp),
    ) {
        Row(Modifier.heightIn(min = if (compacta) 48.dp else 64.dp), verticalAlignment = Alignment.CenterVertically) {
            PosterDeEvento(funcion.imagen, funcion.titulo, funcion.inicio, ancho = if (compacta) 40.dp else 52.dp, color = V4Oro.C400, conFecha = false)
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f)) {
                Text(
                    funcion.titulo,
                    color = c.tx,
                    style = V4Letra.Strong.copy(fontSize = if (compacta) 17.sp else 19.sp, lineHeight = 24.sp),
                    maxLines = if (compacta && puedeCambiar) 1 else 2,
                    overflow = TextOverflow.Ellipsis,
                )
                val detalle = detalleDeFuncion(funcion)
                if (detalle.isNotBlank()) {
                    Text(detalle, color = c.tx2, style = V4Letra.Meta.copy(fontSize = 15.sp), maxLines = if (compacta) 1 else 2, overflow = TextOverflow.Ellipsis)
                }
            }
            if (puedeCambiar) {
                Spacer(Modifier.width(8.dp))
                V4Icono(V4Gl.CaretDown, c.tx2, tam = 22.dp, descripcion = "Cambiar de función")
            }
        }
    }
}

/** Una función de la lista «¿Qué función vendes?»: miniatura del arte, momento, nombre, fecha y, si es la actual, la marca. */
@Composable
internal fun FilaDeFuncionV4(funcion: PosFuncion, activa: Boolean, onClick: () -> Unit) {
    val c = LocalV4.current
    val momento = momentoDeFuncion(funcion.inicio)
    val detalle = detalleDeFuncion(funcion)
    Row(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(V4Dim.RMd))
            .clickable(role = Role.Button, onClick = onClick)
            .heightIn(min = 72.dp)
            .padding(vertical = 8.dp, horizontal = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        PosterDeEvento(funcion.imagen, funcion.titulo, funcion.inicio, ancho = 52.dp, color = V4Oro.C400, conFecha = false)
        Spacer(Modifier.width(14.dp))
        Column(Modifier.weight(1f)) {
            momento.etiqueta?.let {
                V4Insignia(it, if (momento == MomentoFuncion.EN_CURSO) V4Tono.Ok else V4Tono.Atencion)
                Spacer(Modifier.height(4.dp))
            }
            Text(funcion.titulo, color = c.tx, style = V4Letra.Strong.copy(fontSize = 18.sp, lineHeight = 24.sp), maxLines = 2, overflow = TextOverflow.Ellipsis)
            if (detalle.isNotBlank()) Text(detalle, color = c.tx2, style = V4Letra.Meta.copy(fontSize = 15.sp), maxLines = 2, overflow = TextOverflow.Ellipsis)
        }
        Spacer(Modifier.width(8.dp))
        if (activa) V4Icono(V4Gl.CheckCircleFill, c.ok, tam = 28.dp, descripcion = "Función elegida")
    }
}
