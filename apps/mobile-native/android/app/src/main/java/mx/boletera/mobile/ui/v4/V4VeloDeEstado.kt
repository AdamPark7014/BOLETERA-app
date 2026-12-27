package mx.boletera.mobile.ui.v4

import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.dp

/**
 * Un velo del color del fondo bajo la barra de estado: las pantallas «a sangre» (Inicio, Boletos, Perfil) dejan pasar el contenido
 * por debajo de la hora y los íconos, y se encimaban («$558.00» sobre «12:32»). El velo aparece solo cuando la lista ya se
 * desplazó; con `oscuro` va en negro, para cuando debajo todavía está la foto (arriba no se ve: la pantalla conserva su lavado y sus cabeceras a sangre) y se desvanece hacia abajo.
 */
@Composable
fun Modifier.v4VeloDeBarraDeEstado(lista: LazyListState, oscuro: Boolean = false): Modifier {
    val fondo = LocalV4.current.bg
    val densidad = LocalDensity.current
    val barra = WindowInsets.statusBars.getTop(densidad).toFloat()
    val desplazada by remember(lista) { derivedStateOf { lista.canScrollBackward } }
    if (barra <= 0f) return this
    return this.drawWithContent {
        drawContent()
        if (desplazada && oscuro) {
            val alto = barra * 1.6f
            drawRect(
                Brush.verticalGradient(0f to V4Negro, 0.6f to V4Negro.copy(alpha = 0.9f), 1f to Color.Transparent, endY = alto),
                size = Size(size.width, alto),
            )
        } else if (desplazada) {
            val alto = barra + 20.dp.toPx()
            drawRect(
                brush = Brush.verticalGradient(
                    // Opaco detrás de la hora: con un poco de transparencia se leía el título de la sección debajo del reloj.
                    0f to fondo,
                    (barra / alto) to fondo,
                    1f to Color.Transparent,
                    endY = alto,
                ),
                size = Size(size.width, alto),
            )
        }
    }
}
