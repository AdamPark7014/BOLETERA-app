package mx.boletera.mobile.ui.v4

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.annotation.DrawableRes

/**
 * Botón en píldora de DOS en una fila (Compartir evento · Ventas en CSV): igual que [V4Boton] pero con menos margen a los lados para
 * que cada texto quepa en un solo renglón a 392 dp (el de V4Boton lleva 24 dp por lado y partía «Compartir evento» en dos). Con
 * letra grande el texto sí baja de renglón en lugar de cortarse. `principal` = negro con champaña; si no, gris tonal.
 */
@Composable
fun V4BotonDeFila(
    texto: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    principal: Boolean = false,
    @DrawableRes icono: Int? = null,
    cargando: Boolean = false,
) {
    val c = LocalV4.current
    val forma = RoundedCornerShape(50)
    val fondo = if (principal) c.ink else c.bg2
    val letra = if (principal) c.onInk else c.tx2
    val filo = if (principal && !c.oscuro) V4Oro.C500.copy(alpha = 0.45f) else androidx.compose.ui.graphics.Color.Transparent
    Row(
        modifier
            .heightIn(min = V4Dim.Boton)
            .then(if (principal) Modifier.v4Sombra(2, forma) else Modifier)
            .clip(forma)
            .background(fondo)
            .then(if (filo != androidx.compose.ui.graphics.Color.Transparent) Modifier.border(1.dp, filo, forma) else Modifier)
            .clickable(enabled = !cargando, role = Role.Button, onClick = onClick)
            .padding(horizontal = 12.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.Center,
    ) {
        if (cargando) {
            CircularProgressIndicator(Modifier.size(18.dp), color = letra, strokeWidth = 2.dp)
            Spacer(Modifier.width(8.dp))
        } else if (icono != null) {
            V4Icono(icono, letra, tam = 18.dp)
            Spacer(Modifier.width(6.dp))
        }
        Text(texto, color = letra, style = V4Letra.Strong, maxLines = 2, overflow = TextOverflow.Ellipsis, textAlign = TextAlign.Center)
    }
}
