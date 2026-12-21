package mx.boletera.mobile.ui.recintos

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import mx.boletera.mobile.ui.v4.LocalV4
import mx.boletera.mobile.ui.v4.V4Dim
import mx.boletera.mobile.ui.v4.V4EstiloBoton
import mx.boletera.mobile.ui.v4.V4IconoVector
import mx.boletera.mobile.ui.v4.V4Letra
import mx.boletera.mobile.ui.v4.V4Negro
import mx.boletera.mobile.ui.v4.V4Oro
import mx.boletera.mobile.ui.v4.v4Sombra

/*
 * Piezas del sistema v4 que solo usan las pantallas de Recintos y mapas (maquetas 122 a 138): el botón con un glifo de línea,
 * el botón redondo de la barra del plano, las fichas de cifras y el tono champaña de lo que está elegido.
 */

/**
 * Botón de píldora de 56 dp con un glifo de línea (Phosphor) a la izquierda: el mismo trazo que `V4Boton`, que solo admite los
 * glifos de relleno de v4. `Primario` = negro con letra champaña; `Secundario` = blanco con filo; `Suave` = gris.
 */
@Composable
internal fun BotonRec(
    texto: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    estilo: V4EstiloBoton = V4EstiloBoton.Primario,
    icono: ImageVector? = null,
    habilitado: Boolean = true,
    anchoCompleto: Boolean = true,
    alto: Dp = V4Dim.Boton,
) {
    val c = LocalV4.current
    val forma = RoundedCornerShape(50)
    val fondo: Color
    val letra: Color
    val filo: Color
    if (!habilitado) {
        fondo = c.bg2; letra = c.tx3; filo = Color.Transparent
    } else {
        when (estilo) {
            V4EstiloBoton.Primario -> { fondo = c.ink; letra = c.onInk; filo = if (c.oscuro) Color.Transparent else V4Oro.C500.copy(alpha = 0.45f) }
            V4EstiloBoton.Champana -> { fondo = if (c.oscuro) V4Oro.C300 else V4Oro.C200; letra = V4Negro; filo = Color.Transparent }
            V4EstiloBoton.Secundario -> { fondo = c.card; letra = c.tx; filo = c.line2 }
            V4EstiloBoton.Suave -> { fondo = c.bg2; letra = c.tx2; filo = Color.Transparent }
            V4EstiloBoton.Peligro -> { fondo = c.badBg; letra = c.bad; filo = Color.Transparent }
            V4EstiloBoton.Texto -> { fondo = Color.Transparent; letra = c.tx2; filo = Color.Transparent }
        }
    }
    val conSombra = habilitado && (estilo == V4EstiloBoton.Primario || estilo == V4EstiloBoton.Champana)
    Row(
        modifier
            .then(if (anchoCompleto) Modifier.fillMaxWidth() else Modifier.widthIn(min = 120.dp))
            .heightIn(min = alto)
            .then(if (conSombra) Modifier.v4Sombra(2, forma) else Modifier)
            .clip(forma)
            .background(fondo)
            .then(if (filo != Color.Transparent) Modifier.border(1.dp, filo, forma) else Modifier)
            .clickable(enabled = habilitado, role = Role.Button, onClick = onClick)
            .padding(horizontal = 22.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.Center,
    ) {
        if (icono != null) {
            V4IconoVector(icono, letra, tam = 20.dp)
            Spacer(Modifier.size(8.dp))
        }
        Text(texto, color = letra, style = V4Letra.Strong, maxLines = 2, overflow = TextOverflow.Ellipsis, textAlign = TextAlign.Center)
    }
}

/** Botón redondo de la barra del plano (atrás, deshacer, rehacer, 3D): círculo blanco de 44 dp con zona táctil de 48. */
@Composable
internal fun BotonRedondoRec(
    icono: ImageVector,
    descripcion: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    habilitado: Boolean = true,
    tam: Dp = 44.dp,
    plano: Boolean = false,
    tonal: Boolean = false,
) {
    val c = LocalV4.current
    val fuente = remember { MutableInteractionSource() }
    Box(
        modifier
            .size(maxOf(tam, V4Dim.Tap))
            .clip(CircleShape)
            .clickable(interactionSource = fuente, indication = null, enabled = habilitado, role = Role.Button, onClickLabel = descripcion, onClick = onClick)
            .semantics { contentDescription = descripcion },
        contentAlignment = Alignment.Center,
    ) {
        Box(
            Modifier
                .size(tam)
                .then(if (plano || tonal) Modifier else Modifier.v4Sombra(1, CircleShape))
                .clip(CircleShape)
                .background(if (plano) Color.Transparent else if (tonal) c.bg2 else c.card)
                .border(1.dp, if (plano) Color.Transparent else if (c.oscuro) c.line2 else Color.Transparent, CircleShape),
            contentAlignment = Alignment.Center,
        ) { V4IconoVector(icono, if (habilitado) c.tx else c.tx3, tam = 22.dp) }
    }
}

/** Una cifra con su rótulo en una ficha tonal: «450 · Zonas». Nada de cajas dentro de cajas: la ficha es gris sobre la tarjeta blanca. */
@Composable
internal fun FichaDeCifra(cifra: String, rotulo: String, modifier: Modifier = Modifier) {
    val c = LocalV4.current
    Column(
        modifier.clip(RoundedCornerShape(V4Dim.RMd)).background(c.bg2).padding(horizontal = 14.dp, vertical = 12.dp),
        verticalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        Text(cifra, style = V4Letra.FigM, color = c.tx, maxLines = 1, overflow = TextOverflow.Ellipsis)
        Text(rotulo, style = V4Letra.Meta, color = c.tx2, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

/** El fondo y el filo champaña de lo que está elegido (una zona, un recinto en la lista de la tableta). */
internal fun Modifier.elegidoRec(elegido: Boolean, oscuro: Boolean, forma: androidx.compose.ui.graphics.Shape): Modifier =
    if (!elegido) this
    else this
        .background(if (oscuro) V4Oro.C300.copy(alpha = 0.12f) else V4Oro.C50, forma)
        .border(2.dp, if (oscuro) V4Oro.C300 else V4Oro.C500, forma)

/** Un cuadrito de ícono con fondo tonal: el glifo de cada opción de «Crear el mapa» y de las filas de datos. */
@Composable
internal fun CuadroDeIcono(icono: ImageVector, tinte: Color, fondo: Color, modifier: Modifier = Modifier, tam: Dp = 52.dp) {
    Box(modifier.size(tam).clip(RoundedCornerShape(V4Dim.RMd)).background(fondo), contentAlignment = Alignment.Center) {
        V4IconoVector(icono, tinte, tam = tam * 0.5f)
    }
}

/**
 * Lo de abajo del plano. Teléfono de pie: una hoja que sube desde el pie, con su manija (maquetas 131 y 133). Pantalla ancha o teléfono
 * acostado: la columna de la derecha, sin caja, porque el plano ya ocupa el otro lado (maqueta 138).
 */
@Composable
internal fun PanelDeAbajo(contenido: @Composable androidx.compose.foundation.layout.ColumnScope.() -> Unit) {
    val c = LocalV4.current
    val v = mx.boletera.mobile.ui.comun.ventana()
    val enHoja = !(v.dosPaneles || v.altoBajo)
    val forma = RoundedCornerShape(topStart = V4Dim.RXl, topEnd = V4Dim.RXl)
    val base = if (enHoja) {
        Modifier.fillMaxWidth().padding(top = 10.dp).clip(forma).background(c.card).border(1.dp, c.line, forma).padding(horizontal = V4Dim.Pad)
    } else {
        Modifier.fillMaxWidth().padding(start = V4Dim.Pad, end = V4Dim.Pad, top = 12.dp)
    }
    Column(base.padding(top = if (enHoja) 10.dp else 0.dp, bottom = 16.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
        if (enHoja) Box(Modifier.align(Alignment.CenterHorizontally).size(width = 44.dp, height = 4.dp).clip(CircleShape).background(c.line2))
        contenido()
    }
}
