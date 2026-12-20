package mx.boletera.mobile.ui.comun

import android.provider.Settings
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.BlendMode
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalContext

/**
 * Destello: una franja de luz que cruza el elemento una vez (la placa del arranque, el QR de Mi boleto). Solo se pinta
 * sobre lo que ya tiene píxeles (`SrcAtop`): no se sale del logo ni de la tarjeta. `progreso` va de 0 a 1; fuera de ese
 * rango no dibuja nada.
 */
fun Modifier.destello(progreso: () -> Float, color: Color = Color.White, intensidad: Float = 0.30f): Modifier =
    this
        .graphicsLayer { compositingStrategy = CompositingStrategy.Offscreen }
        .drawWithContent {
            drawContent()
            val p = progreso()
            if (p > 0.001f && p < 0.999f) {
                val franja = size.width * 0.5f
                val x = -franja + (size.width + franja * 2f) * p
                drawRect(
                    brush = Brush.linearGradient(
                        colors = listOf(Color.Transparent, color.copy(alpha = intensidad), Color.Transparent),
                        start = Offset(x, 0f),
                        end = Offset(x + franja, size.height * 0.6f),
                    ),
                    blendMode = BlendMode.SrcAtop,
                )
            }
        }

/**
 * ¿La persona dejó las animaciones encendidas? Con «Quitar animaciones» (o escala 0 en opciones de desarrollador) el
 * destello, la entrada del logo y los giros se omiten: queda el resultado final sin movimiento.
 */
@Composable
fun animacionesActivas(): Boolean {
    val contexto = LocalContext.current
    return remember {
        runCatching {
            Settings.Global.getFloat(contexto.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) > 0f
        }.getOrDefault(true)
    }
}
