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
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlin.math.roundToInt

/**
 * Iniciales de una persona: primera letra de las dos primeras palabras del NOMBRE.
 * El correo solo se usa si no hay nombre (y entonces es una sola letra, la de antes de la @),
 * para no dar «CD» a «comprador@demo…» como pasaba antes.
 */
fun inicialesDe(nombre: String?, correo: String? = null): String {
    val palabras = nombre.orEmpty().trim().split(Regex("\\s+")).filter { it.isNotBlank() }
    if (palabras.isNotEmpty()) {
        // «Ana de la Cruz» es AC, no AD. Si el nombre es solo conectores, se usan tal cual.
        return sinConectores(palabras).take(2).joinToString("") { it.first().uppercase() }
    }
    val c = correo.orEmpty().trim().firstOrNull { it.isLetterOrDigit() }
    return c?.uppercase() ?: "?"
}

private val CONECTORES_DE_NOMBRE = setOf("de", "del", "la", "las", "los", "el", "y")

internal fun sinConectores(palabras: List<String>): List<String> =
    palabras.filter { it.lowercase() !in CONECTORES_DE_NOMBRE }.ifEmpty { palabras }

/** Tinta oscura de las iniciales sobre colores claros (la misma de `sobreAcento` de la taquilla). */
private val TintaOscuraAvatar = Color(0xFF1A1205)

/** Luminancia relativa WCAG de un color sRGB de 8 bits por canal. */
internal fun luminanciaRelativa(r: Int, g: Int, b: Int): Double {
    fun canal(v: Int): Double {
        val c = v.coerceIn(0, 255) / 255.0
        return if (c <= 0.03928) c / 12.92 else Math.pow((c + 0.055) / 1.055, 2.4)
    }
    return 0.2126 * canal(r) + 0.7152 * canal(g) + 0.0722 * canal(b)
}

/** Contraste WCAG entre dos luminancias. */
internal fun contrasteWcag(a: Double, b: Double): Double = (maxOf(a, b) + 0.05) / (minOf(a, b) + 0.05)

/**
 * ¿Las iniciales llevan tinta oscura sobre este fondo? Sí cuando el blanco no llega a 3:1 (el mínimo de letra grande) y
 * la oscura da más: sobre el ámbar de la taquilla el blanco apenas llegaba a 2.6:1 (G7) y la tinta oscura da 7:1.
 * Los fondos donde el blanco ya pasa (verde, tinta del Admin, cobre del comprador) no cambian.
 */
internal fun avatarUsaTintaOscura(r: Int, g: Int, b: Int): Boolean {
    val fondo = luminanciaRelativa(r, g, b)
    val oscura = luminanciaRelativa(0x1A, 0x12, 0x05)
    val conBlanco = contrasteWcag(fondo, 1.0)
    return conBlanco < 3.0 && contrasteWcag(fondo, oscura) > conBlanco
}

/**
 * Círculo con las iniciales. `color` es el del perfil; las letras van en blanco u oscuras, la que dé más contraste
 * (ámbar de la taquilla = oscuras). Es EL avatar de toda la app: el encabezado y el Perfil usan este mismo.
 * La letra no crece con la letra grande del teléfono: el círculo es de tamaño fijo y «MA» no se sale de él.
 */
@Composable
fun AvatarBT(
    iniciales: String,
    color: Color,
    modifier: Modifier = Modifier,
    tamano: Dp = 80.dp,
    tamanoLetra: TextUnit = 28.sp,
) {
    val tinta = if (avatarUsaTintaOscura((color.red * 255).roundToInt(), (color.green * 255).roundToInt(), (color.blue * 255).roundToInt())) {
        TintaOscuraAvatar
    } else {
        Color.White
    }
    // Se compensa la escala de letra: el tamaño en pantalla es el pedido, no el pedido por 2.0.
    val letra = (tamanoLetra.value / LocalDensity.current.fontScale).sp
    Box(
        modifier.size(tamano).background(color, CircleShape).clearAndSetSemantics { },
        contentAlignment = Alignment.Center,
    ) {
        Text(
            iniciales,
            style = Tipo.Grande.copy(fontSize = letra, lineHeight = letra),
            color = tinta,
            textAlign = TextAlign.Center,
            maxLines = 1,
        )
    }
}
