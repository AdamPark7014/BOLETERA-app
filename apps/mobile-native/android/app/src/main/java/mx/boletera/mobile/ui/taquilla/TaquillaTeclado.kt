package mx.boletera.mobile.ui.taquilla

import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.SubcomposeLayout
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import mx.boletera.mobile.ui.comun.ReglasTeclado

/**
 * Encabezado + teclado numérico que NUNCA se corta (B1).
 *
 * Mide primero el encabezado con su alto real. Con lo que sobra decide:
 *  - si caben las 4 filas con teclas de al menos 56 dp, dibuja encabezado y teclado, el teclado con el alto exacto que le
 *    toca (sin pasar de [ReglasTeclado.altoMaximoDp]) y todo el bloque centrado en vertical;
 *  - si no caben (letra 2.0, teléfono chico, teléfono acostado sin panel aparte), dibuja `alternativa`: el mismo
 *    encabezado con un campo para teclear el monto con el teclado del teléfono, dentro de un desplazamiento.
 * Se decide en una sola pasada de medida, sin parpadeo y sin estimar alturas a ojo.
 */
@Composable
internal fun TecladoOCampo(
    modifier: Modifier = Modifier,
    encabezado: @Composable () -> Unit,
    teclado: @Composable (alto: Dp) -> Unit,
    alternativa: @Composable () -> Unit,
) {
    SubcomposeLayout(modifier) { constraints ->
        val ancho = constraints.maxWidth
        val alto = constraints.maxHeight
        val sueltas = Constraints(minWidth = ancho, maxWidth = ancho, minHeight = 0, maxHeight = Constraints.Infinity)
        val cabeza = subcompose("cabeza", encabezado).map { it.measure(sueltas) }
        val altoCabeza = cabeza.sumOf { it.height }
        val separacion = 12.dp.roundToPx()
        // Aire bajo la última fila (0 · ⌫): nunca queda pegada a la barra de «Abrir turno» (TQ-A4-24).
        val aireAbajo = 12.dp.roundToPx()
        val libre = alto - altoCabeza - separacion - aireAbajo
        if (libre > 0 && ReglasTeclado.cabe(libre.toDp().value)) {
            val altoTeclado = minOf(libre, ReglasTeclado.altoMaximoDp.dp.roundToPx())
            val teclas = subcompose("teclado") { teclado(altoTeclado.toDp()) }
                .map { it.measure(Constraints.fixed(ancho, altoTeclado)) }
            val bloque = altoCabeza + separacion + altoTeclado
            layout(ancho, alto) {
                var y = ((alto - aireAbajo - bloque) / 2).coerceAtLeast(0)
                cabeza.forEach { it.placeRelative(0, y); y += it.height }
                y += separacion
                teclas.forEach { it.placeRelative(0, y) }
            }
        } else {
            val otra = subcompose("alternativa", alternativa)
                .map { it.measure(Constraints(minWidth = ancho, maxWidth = ancho, minHeight = alto, maxHeight = alto)) }
            layout(ancho, alto) { otra.forEach { it.placeRelative(0, 0) } }
        }
    }
}
