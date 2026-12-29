package mx.boletera.mobile.ui.v4

import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.layout.Measurable
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.text
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.constrainHeight
import androidx.compose.ui.unit.constrainWidth

private val HORA_SOLA = Regex("""^\d{1,2}:\d{2}( h)?$""")

/** Parte un renglón por « · » y deja la hora pegada a lo que lleva antes («Mar 29 dic · 05:24», «Arena Ciudad»). */
internal fun v4GruposDeRenglon(linea: String): List<String> {
    val salida = mutableListOf<String>()
    // Algunos textos ya traen un espacio duro antes del punto medio (`textoLugar`): se parten igual.
    linea.replace("\u00A0· ", " · ").split(" · ").filter { it.isNotEmpty() }.forEach { pieza ->
        if (HORA_SOLA.matches(pieza) && salida.isNotEmpty()) salida[salida.lastIndex] = salida.last() + " · " + pieza else salida += pieza
    }
    return salida
}

/** Un correo que no cabe se parte antes de la arroba («ana.perez» / «@correo.com»), nunca en un punto. Solo para pintar. */
internal fun String.v4CorreoAlPintar(): String = replace(".", "\u2060.\u2060").replace("@", "\u200B@\u2060")

/** Un código largo se parte después de un guion («CI-FUNCION-» / «GENERAL-009»), no a media palabra. Solo para pintar. */
internal fun String.v4CodigoAlPintar(): String = replace("-", "-\u200B")

/**
 * Datos cortos separados por «·»: en un renglón si caben; si no, uno debajo del otro, con la hora junto a su día y sin dejar el punto
 * colgando. [maxLines] es el tope de cada dato cuando van apilados.
 */
@Composable
internal fun V4Renglones(linea: String, color: Color, style: TextStyle, modifier: Modifier = Modifier, maxLines: Int = 2) {
    val grupos = remember(linea) { v4GruposDeRenglon(linea).map { it to it.split(" · ") } }
    Layout(
        content = {
            Text(linea, color = color, style = style, maxLines = 1, overflow = TextOverflow.Ellipsis)
            grupos.forEach { (grupo, piezas) ->
                Text(grupo, color = color, style = style, maxLines = maxLines, overflow = TextOverflow.Ellipsis)
                if (piezas.size > 1) piezas.forEach { Text(it, color = color, style = style, maxLines = maxLines, overflow = TextOverflow.Ellipsis) }
            }
        },
        modifier = modifier.clearAndSetSemantics { text = AnnotatedString(linea) },
    ) { hijos, limites ->
        fun cabe(m: Measurable) = !limites.hasBoundedWidth || m.maxIntrinsicWidth(Constraints.Infinity) <= limites.maxWidth
        val visibles = mutableListOf<Measurable>()
        if (grupos.isEmpty() || cabe(hijos[0])) {
            visibles += hijos[0]
        } else {
            var i = 1
            grupos.forEach { (_, piezas) ->
                val propias = if (piezas.size > 1) piezas.size else 0
                if (propias == 0 || cabe(hijos[i])) visibles += hijos[i] else visibles += hijos.subList(i + 1, i + 1 + propias)
                i += 1 + propias
            }
        }
        val sueltos = limites.copy(minWidth = 0, minHeight = 0, maxHeight = Constraints.Infinity)
        val puestos = visibles.map { it.measure(sueltos) }
        val ancho = limites.constrainWidth(puestos.maxOfOrNull { it.width } ?: 0)
        val alto = limites.constrainHeight(puestos.sumOf { it.height })
        layout(ancho, alto) {
            var y = 0
            puestos.forEach { p ->
                p.placeRelative(0, y)
                y += p.height
            }
        }
    }
}
