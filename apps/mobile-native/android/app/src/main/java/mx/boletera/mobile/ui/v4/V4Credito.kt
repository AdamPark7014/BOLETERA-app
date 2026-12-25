package mx.boletera.mobile.ui.v4

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import mx.boletera.mobile.data.ArteEvento

/**
 * El crédito de la foto (hay licencias que lo exigen). Al tocarlo abre una ficha en la app con el crédito completo y la dirección de la
 * fuente como texto que se puede copiar: no saca a la persona al navegador.
 */
@Composable
internal fun V4CreditoDeFoto(arte: ArteEvento, etiqueta: String, modifier: Modifier, relleno: Modifier = Modifier) {
    var abierto by rememberSaveable { mutableStateOf(false) }
    val c = LocalV4.current
    Text(
        "$etiqueta: ${arte.credito}",
        color = c.tx3,
        style = V4Letra.Meta,
        maxLines = 2,
        overflow = TextOverflow.Ellipsis,
        modifier = modifier
            .clickable(role = Role.Button, onClickLabel = "Ver el crédito completo") { abierto = true }
            .then(relleno),
    )
    if (abierto) {
        V4HojaModal(onCerrar = { abierto = false }) {
            Text("Crédito de la imagen", color = c.tx, style = V4Letra.Strong)
            Spacer(Modifier.height(12.dp))
            SelectionContainer {
                Text(listOfNotNull(arte.credito, arte.creditoUrl).joinToString("\n\n"), color = c.tx2, style = V4Letra.Meta)
            }
            Spacer(Modifier.height(20.dp))
            V4Boton("Listo", { abierto = false })
        }
    }
}
