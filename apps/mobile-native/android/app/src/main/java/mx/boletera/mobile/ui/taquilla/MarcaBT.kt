package mx.boletera.mobile.ui.taquilla

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import mx.boletera.mobile.ui.Fuentes

/**
 * Marca de Black Ticket para el encabezado de taquilla y puerta: la «B» dorada de la plataforma
 * sobre fondo negro, la misma del arranque. Las pantallas del equipo van con la marca de la
 * plataforma (no con la del cliente): así se sabe de quién es la caja sin leer nada.
 */
@Composable
fun MarcaBT(modifier: Modifier = Modifier, tamano: Dp = 36.dp) {
    Box(
        modifier
            .size(tamano)
            .background(Color(0xFF0A0A0A), RoundedCornerShape(tamano * 0.28f))
            .border(1.dp, Color(0xFFC4A882).copy(alpha = 0.55f), RoundedCornerShape(tamano * 0.28f))
            .semantics { contentDescription = "Black Ticket" },
        contentAlignment = Alignment.Center,
    ) {
        Text(
            "B",
            color = Color(0xFFC4A882),
            fontSize = with(LocalDensity.current) { (tamano * 0.62f).toSp() }, // no crece con la letra grande: es un logo
            fontWeight = FontWeight.Black,
            fontFamily = Fuentes.Titulos,
        )
    }
}
