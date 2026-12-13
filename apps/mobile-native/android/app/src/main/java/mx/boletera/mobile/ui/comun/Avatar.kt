package mx.boletera.mobile.ui.comun

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/**
 * Iniciales de una persona: primera letra de las dos primeras palabras del NOMBRE.
 * El correo solo se usa si no hay nombre (y entonces es una sola letra, la de antes de la @),
 * para no dar «CD» a «comprador@demo…» como pasaba antes.
 */
fun inicialesDe(nombre: String?, correo: String? = null): String {
    val palabras = nombre.orEmpty().trim().split(Regex("\\s+")).filter { it.isNotBlank() }
    if (palabras.isNotEmpty()) {
        return palabras.take(2).joinToString("") { it.first().uppercase() }
    }
    val c = correo.orEmpty().trim().firstOrNull { it.isLetterOrDigit() }
    return c?.uppercase() ?: "?"
}

/** Círculo con las iniciales. `color` es el del perfil; el texto va en blanco. */
@Composable
fun AvatarBT(
    iniciales: String,
    color: Color,
    modifier: Modifier = Modifier,
    tamano: Dp = 80.dp,
    tamanoLetra: TextUnit = 28.sp,
) {
    Box(
        modifier.size(tamano).background(color, CircleShape).clearAndSetSemantics { },
        contentAlignment = Alignment.Center,
    ) {
        Text(
            iniciales,
            style = Tipo.Grande.copy(fontSize = tamanoLetra, lineHeight = tamanoLetra),
            color = Color.White,
            textAlign = TextAlign.Center,
        )
    }
}
