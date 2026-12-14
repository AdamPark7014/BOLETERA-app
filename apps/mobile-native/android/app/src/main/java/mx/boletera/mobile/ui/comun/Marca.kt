package mx.boletera.mobile.ui.comun

import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.requiredSize
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.unit.Dp
import mx.boletera.mobile.R

/**
 * LA marca de Black Ticket: la placa 3D del ícono (negra con filo dorado y la «B» en script), el mismo activo del arranque.
 * Entrar, Crear cuenta y el resto de pantallas de acceso la usan igual: un solo logo (capataz r3, C-02).
 *
 * El recurso es un cuadro con la placa al centro ocupando casi la mitad; aquí se recorta a la placa para que `ancho` sea
 * el ancho real de lo que se ve, no el del lienzo.
 */
@Composable
fun PlacaMarca(ancho: Dp, modifier: Modifier = Modifier) {
    val lienzo = ancho / PROPORCION_ANCHO
    Box(
        modifier.width(ancho).height(lienzo * PROPORCION_ALTO).clipToBounds(),
        contentAlignment = Alignment.Center,
    ) {
        Image(
            painterResource(R.drawable.ic_splash_placa),
            contentDescription = "Black Ticket",
            modifier = Modifier.requiredSize(lienzo),
            contentScale = ContentScale.Fit,
        )
    }
}

/** Lo que mide la placa dentro del lienzo cuadrado del recurso (con un poco de aire para su sombra). */
private const val PROPORCION_ANCHO = 0.50f
private const val PROPORCION_ALTO = 0.40f
