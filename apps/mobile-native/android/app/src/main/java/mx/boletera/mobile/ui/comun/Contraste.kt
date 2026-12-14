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
