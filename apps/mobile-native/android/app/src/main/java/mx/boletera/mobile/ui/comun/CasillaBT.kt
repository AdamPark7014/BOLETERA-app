package mx.boletera.mobile.ui.comun

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.outlined.ErrorOutline
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.unit.dp
import mx.boletera.mobile.ui.LocalPiel

/**
 * Casilla de verificación con la fila completa como zona táctil (48 dp de alto como mínimo).
 * La caja de 22 dp queda pegada al margen, alineada con los campos; el texto va a su lado.
 * `contenido` permite poner enlaces dentro del texto (términos, privacidad).
 */
@Composable
fun CasillaBT(
    marcada: Boolean,
    onCambio: (Boolean) -> Unit,
    modifier: Modifier = Modifier,
    error: String? = null,
    contenido: @Composable () -> Unit,
) {
    val piel = LocalPiel.current
    val forma = RoundedCornerShape(6.dp)
    Column(modifier.fillMaxWidth()) {
        Row(
            Modifier
                .fillMaxWidth()
                .heightIn(min = Alto.Toque)
                .toggleable(value = marcada, role = Role.Checkbox, onValueChange = onCambio),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(Esp.M - Esp.Mini),
        ) {
            Box(
                Modifier
                    .size(22.dp)
                    .background(if (marcada) piel.acento else androidx.compose.ui.graphics.Color.Transparent, forma)
                    .border(
                        2.dp,
                        when {
                            marcada -> piel.acento
                            error != null -> piel.peligro
                            else -> piel.tintaSuave
                        },
                        forma,
                    ),
                contentAlignment = Alignment.Center,
            ) {
                if (marcada) {
                    Icon(Icons.Filled.Check, contentDescription = null, tint = piel.sobreAcento, modifier = Modifier.size(16.dp))
                }
            }
            Box(Modifier.weight(1f).padding(vertical = Esp.S)) { contenido() }
        }
        if (error != null) {
            // Igual que el error de un campo: con ícono, para que todos los errores se lean parecidos.
            Row(
                Modifier.padding(start = 22.dp + Esp.M - Esp.Mini),
                verticalAlignment = Alignment.Top,
            ) {
                Icon(
                    Icons.Outlined.ErrorOutline,
                    contentDescription = null,
                    tint = piel.peligro,
                    modifier = Modifier.padding(top = 2.dp).size(16.dp),
                )
                Spacer(Modifier.width(Esp.Mini))
                Text(error, style = Tipo.Secundario, color = piel.peligro)
            }
        }
    }
}

/** Texto simple para una casilla sin enlaces. */
@Composable
fun CasillaBT(
    marcada: Boolean,
    onCambio: (Boolean) -> Unit,
    texto: String,
    modifier: Modifier = Modifier,
    error: String? = null,
) {
    val piel = LocalPiel.current
    CasillaBT(marcada, onCambio, modifier, error) {
        Text(texto, style = Tipo.Secundario, color = piel.tintaSuave)
    }
}

/** Para casillas con enlaces: recibe el texto ya armado con `buildAnnotatedString`. */
@Composable
fun CasillaBT(
    marcada: Boolean,
    onCambio: (Boolean) -> Unit,
    texto: AnnotatedString,
    modifier: Modifier = Modifier,
    error: String? = null,
) {
    val piel = LocalPiel.current
    CasillaBT(marcada, onCambio, modifier, error) {
        Text(texto, style = Tipo.Secundario, color = piel.tintaSuave)
    }
}
