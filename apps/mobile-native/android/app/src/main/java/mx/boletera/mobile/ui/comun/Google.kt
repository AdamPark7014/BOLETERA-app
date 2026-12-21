package mx.boletera.mobile.ui.comun

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import mx.boletera.mobile.R
import mx.boletera.mobile.ui.LocalPiel

/*
 * «Continuar con Google»: botón y separador. Siguen las reglas de marca de Google para el botón personalizado
 * (https://developers.google.com/identity/branding-guidelines):
 *  - el logo «G» a cuatro colores, sin recolorear ni estirar, a la izquierda del texto;
 *  - texto «Continuar con Google» en Roboto Medium (aquí `FontFamily.SansSerif`, que en Android es Roboto);
 *  - claro: relleno blanco, contorno #747775, texto #1F1F1F; oscuro: relleno #131314, contorno #8E918F, texto #E3E3E3;
 *  - esquina del sistema de la app (el botón de Google no obliga a un radio).
 * El botón no usa los colores de la piel: el de Google se reconoce por ser el de Google.
 */

private val FondoClaro = Color.White
private val BordeClaro = Color(0xFF747775)
private val TextoClaro = Color(0xFF1F1F1F)
private val FondoOscuro = Color(0xFF131314)
private val BordeOscuro = Color(0xFF8E918F)
private val TextoOscuro = Color(0xFFE3E3E3)

/** Los tres colores del botón de Google (fondo, contorno, texto), para el botón del sistema v4: sus mismos valores, sin copiarlos. */
internal fun coloresDelBotonDeGoogle(oscuro: Boolean): Triple<Color, Color, Color> =
    if (oscuro) Triple(FondoOscuro, BordeOscuro, TextoOscuro) else Triple(FondoClaro, BordeClaro, TextoClaro)

const val TEXTO_CONTINUAR_CON_GOOGLE = "Continuar con Google"

@Composable
fun BotonGoogle(
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    ocupado: Boolean = false,
    habilitado: Boolean = true,
) {
    val oscuro = LocalPiel.current.oscura
    val fondo = if (oscuro) FondoOscuro else FondoClaro
    val borde = if (oscuro) BordeOscuro else BordeClaro
    val texto = if (oscuro) TextoOscuro else TextoClaro
    Surface(
        onClick = { if (!ocupado) onClick() },
        enabled = habilitado,
        shape = RoundedCornerShape(Radio.Boton),
        color = fondo,
        contentColor = texto,
        border = BorderStroke(1.dp, borde),
        modifier = modifier
            .fillMaxWidth()
            .heightIn(min = Alto.Boton)
            .semantics(mergeDescendants = true) {
                role = Role.Button
                if (ocupado) contentDescription = "Abriendo Google"
            },
    ) {
        Box(Modifier.padding(horizontal = Esp.M, vertical = Esp.S), contentAlignment = Alignment.Center) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(Esp.S + Esp.Mini),
            ) {
                if (ocupado) {
                    CircularProgressIndicator(Modifier.size(20.dp), color = texto, strokeWidth = 2.dp)
                } else {
                    // El logo es decorativo: el texto ya dice «Google».
                    Image(painterResource(R.drawable.ic_google_g), contentDescription = null, modifier = Modifier.size(20.dp))
                }
                Text(
                    TEXTO_CONTINUAR_CON_GOOGLE,
                    color = texto,
                    fontFamily = FontFamily.SansSerif,
                    fontWeight = FontWeight.Medium,
                    fontSize = 16.sp,
                    lineHeight = 24.sp,
                    textAlign = TextAlign.Center,
                    maxLines = 2,
                )
            }
        }
    }
}

/** La raya con «o» en medio que separa «Continuar con Google» de los campos de correo y contraseña. */
@Composable
fun SeparadorO(modifier: Modifier = Modifier, texto: String = "o") {
    val piel = LocalPiel.current
    Row(
        modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(Esp.M),
    ) {
        HorizontalDivider(Modifier.weight(1f), color = piel.borde)
        Text(texto, style = Tipo.Secundario, color = piel.tintaSuave)
        HorizontalDivider(Modifier.weight(1f), color = piel.borde)
    }
}
