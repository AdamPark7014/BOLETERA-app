package mx.boletera.mobile.ui.comun

import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.lerp
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.comprador.contrasteRelativo

/**
 * El color de TEXTO e ícono de una acción destructiva («Eliminar», «Cerrar sesión» de verdad), único para toda la app
 * (capataz r3, PU-G6): el rojo de la piel si ya llega a `minimo`:1 sobre `fondo`, y si no, se aclara (fondo oscuro) u
 * oscurece (fondo claro) en pasos hasta llegar. El rojo #B91C1C de la Puerta daba 2.65:1 sobre su tarjeta.
 *
 * Función pura: se prueba en la JVM y se lleva igual a iOS.
 */
fun peligroLegible(peligro: Color, fondo: Color, minimo: Double = 4.5): Color {
    if (contrasteRelativo(peligro, fondo) >= minimo) return peligro
    val haciaBlanco = contrasteRelativo(Color.White, fondo) >= contrasteRelativo(Color.Black, fondo)
    val destino = if (haciaBlanco) Color.White else Color.Black
    var paso = 1
    while (paso <= 20) {
        val candidato = lerp(peligro, destino, paso * 0.05f)
        if (contrasteRelativo(candidato, fondo) >= minimo) return candidato
        paso++
    }
    return destino
}

/** Lo mismo con la piel de la pantalla: contra su superficie (tarjetas y filas) por omisión. */
@Composable
fun peligroLegible(fondo: Color = LocalPiel.current.superficie): Color =
    peligroLegible(LocalPiel.current.peligro, fondo)

/**
 * El borde de un botón o campo debe verse como borde: al menos 3:1 contra lo que tiene detrás (WCAG 1.4.11). El gris suave
 * al 50 % de «Cerrar sesión» daba 2.19:1 y parecía un renglón (PR-A4-12). Se prueba contra los dos fondos de la piel.
 */
fun bordeLegible(base: Color, fondos: List<Color>): Color =
    fondos.fold(base.copy(alpha = 1f)) { color, fondo -> peligroLegible(color, fondo, 3.0) }

fun bordeLegible(base: Color, fondo: Color): Color = bordeLegible(base, listOf(fondo))
