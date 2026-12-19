package mx.boletera.mobile.ui.comun

import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.style.TextOverflow

/** Hasta cuánto se encoge un título que no cabe (60 %, igual que en iOS 9891a43). */
const val ESCALA_MINIMA_TITULO = 0.6f

/** Cuánto se achica en cada paso mientras no quepa. */
private const val PASO_DE_ENCOGER = 0.92f

/** Siguiente escala a probar: un paso menos, sin pasar del mínimo. `null` = ya no se puede encoger más. */
fun siguienteEscalaDeTitulo(actual: Float): Float? {
    if (actual <= ESCALA_MINIMA_TITULO + 0.0001f) return null
    return (actual * PASO_DE_ENCOGER).coerceAtLeast(ESCALA_MINIMA_TITULO)
}

/**
 * Un título de UNA línea que, si no cabe, se encoge hasta 60 % en lugar de cortarse con «…» (iOS 9891a43: el paso 2 del
 * registro acostado decía «PROTEGE TU CU…»). Solo si ni al 60 % cabe, termina con elipsis.
 */
@Composable
fun TextoQueSeEncoge(
    texto: String,
    style: TextStyle,
    color: Color,
    modifier: Modifier = Modifier,
) {
    var escala by remember(texto, style) { mutableFloatStateOf(1f) }
    Text(
        texto,
        style = style.copy(fontSize = style.fontSize * escala),
        color = color,
        maxLines = 1,
        overflow = TextOverflow.Ellipsis,
        modifier = modifier,
        onTextLayout = { r ->
            if (r.didOverflowWidth || r.hasVisualOverflow) {
                siguienteEscalaDeTitulo(escala)?.let { escala = it }
            }
        },
    )
}
