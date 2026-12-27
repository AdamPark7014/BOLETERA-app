package mx.boletera.mobile.ui.v4

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import mx.boletera.mobile.R

/*
 * Buscar de la Puerta en el diseño v4 (Noche): el campo lleva su lupa y su botón adentro (ya no hay un icono ámbar suelto al lado)
 * y el estado vacío se centra en el espacio que queda. Solo presentación: la búsqueda, el modo y la admisión no se tocan.
 */

private val LUPA: Int get() = R.drawable.v4_gl_magnifying_glass_bold

/**
 * Campo de búsqueda de una sola pieza: lupa, texto, «borrar» y el botón «Buscar» redondo en champaña (apagado hasta que hay al menos
 * dos letras). El teclado también busca (acción «Buscar»). `placeholder` conserva el texto de siempre para quien lo lee en voz alta.
 */
@Composable
fun V4CampoDeBusqueda(
    valor: String,
    onCambio: (String) -> Unit,
    puedeBuscar: Boolean,
    onBuscar: () -> Unit,
    placeholder: String,
    modifier: Modifier = Modifier,
) {
    val c = LocalV4.current
    val forma = RoundedCornerShape(20.dp)
    val fuente = remember { MutableInteractionSource() }
    val enFoco = fuente.collectIsFocusedAsState().value
    Row(
        modifier
            .heightIn(min = 60.dp)
            .clip(forma)
            .background(c.card)
            .border(if (enFoco) 2.dp else 1.dp, if (enFoco) c.ink else c.line2, forma)
            .padding(start = 16.dp, end = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        V4Icono(LUPA, if (enFoco) c.tx else c.tx3, tam = 24.dp)
        Spacer(Modifier.width(12.dp))
        Box(Modifier.weight(1f), contentAlignment = Alignment.CenterStart) {
            if (valor.isEmpty()) {
                Text(placeholder, color = c.tx3, style = V4Letra.Body.copy(fontSize = 18.sp), maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            BasicTextField(
                value = valor,
                onValueChange = onCambio,
                singleLine = true,
                interactionSource = fuente,
                textStyle = V4Letra.Body.copy(fontSize = 18.sp, color = c.tx),
                cursorBrush = SolidColor(c.ink),
                keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.None, imeAction = ImeAction.Search),
                keyboardActions = KeyboardActions(onSearch = { if (puedeBuscar) onBuscar() }),
                modifier = Modifier.fillMaxWidth().semantics { contentDescription = placeholder },
            )
        }
        if (valor.isNotEmpty()) {
            Box(
                Modifier.size(44.dp).clip(CircleShape).clickable(role = Role.Button, onClickLabel = "Borrar la búsqueda") { onCambio("") },
                contentAlignment = Alignment.Center,
            ) {
                V4Icono(V4Gl.X, c.tx2, tam = 20.dp, descripcion = "Borrar la búsqueda")
            }
        }
        Spacer(Modifier.width(4.dp))
        Box(
            Modifier
                .size(44.dp)
                .clip(CircleShape)
                .background(if (puedeBuscar) c.ink else c.bg2)
                .clickable(enabled = puedeBuscar, role = Role.Button, onClickLabel = "Buscar", onClick = onBuscar),
            contentAlignment = Alignment.Center,
        ) {
            V4Icono(V4Gl.ArrowRight, if (puedeBuscar) c.onInk else c.tx3, tam = 22.dp, descripcion = "Buscar")
        }
    }
}

/**
 * Estado vacío de Buscar centrado en lo que sobra de la pantalla: un tile con la lupa, el título y una línea. Sin colores de
 * énfasis (el ámbar suelto se fue); el tile es de la misma piel que las tarjetas.
 */
@Composable
fun V4EstadoVacioCentrado(titulo: String, texto: String, modifier: Modifier = Modifier) {
    val c = LocalV4.current
    Box(modifier.fillMaxSize().padding(horizontal = 32.dp), contentAlignment = Alignment.Center) {
        Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Box(
                Modifier.size(72.dp).clip(RoundedCornerShape(24.dp)).background(c.card2).border(1.dp, c.line, RoundedCornerShape(24.dp)),
                contentAlignment = Alignment.Center,
            ) { V4Icono(LUPA, c.tx2, tam = 30.dp) }
            Spacer(Modifier.size(10.dp))
            Text(titulo, color = c.tx, style = V4Letra.Section.equilibrada(), textAlign = TextAlign.Center)
            Text(texto, color = c.tx2, style = V4Letra.Body.equilibrada(), textAlign = TextAlign.Center)
        }
    }
}
