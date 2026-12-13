package mx.boletera.mobile.ui.comun

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.widthIn
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

/*
 * Reglas de tableta, horizontal y letra grande para las interfaces del equipo (Promotor, Taquilla, Puerta).
 * Siguen el patrón de `ui/comprador/Adaptable.kt` y de `ui/admin` (riel desde 600 dp, contenido con tope y centrado).
 * Las reglas son funciones puras: se prueban en la JVM (AdaptativoTest) y se llevan igual a iOS.
 */

/** Medidas que se repiten en las interfaces del equipo. */
object MedidasEquipo {
    /** Desde aquí hay riel lateral en vez de barra de abajo (igual que el Admin y el comprador). */
    const val CORTE_RIEL_DP = 600

    /** El teclado numérico de la caja nunca pasa de este ancho: una tecla de 465 px de ancho no se usa con un dedo. */
    const val TECLADO_MAX_DP = 480

    /** Tope de las pantallas de lista o de formulario (Promotor, Perfil, Buscar, En vivo). */
    const val COLUMNA_MAX_DP = 600

    /** El marco de lectura del escáner nunca pasa de este lado. */
    const val ESCANER_MAX_DP = 480

    /** Con más letra que esto los textos de navegación y de teclas se acotan para no salirse. */
    const val LETRA_TOPE = 1.3f
}

/**
 * Riel o barra de abajo. Riel con 600 dp o más (tableta) y también con el teléfono acostado (más ancho que alto): ahí la
 * barra de abajo se come demasiado del alto y tapa lo que importa (Promotor G2).
 */
fun usaRielEquipo(anchoDp: Int, altoDp: Int): Boolean = anchoDp >= MedidasEquipo.CORTE_RIEL_DP || anchoDp > altoDp

/** Ancho del contenido: el disponible menos los márgenes, sin pasar del tope. Nunca negativo. */
fun anchoDeColumna(anchoDisponibleDp: Float, maximoDp: Int, margenDp: Float = 0f): Float =
    (anchoDisponibleDp - 2 * margenDp).coerceAtLeast(0f).coerceAtMost(maximoDp.toFloat())

/** Reglas del teclado numérico de Abrir turno (B1, G3): cuándo cabe entero, qué tan altas son las teclas. */
object ReglasTeclado {
    const val FILAS = 4
    const val TECLA_MIN_DP = 56f
    const val TECLA_MAX_DP = 96f
    const val SEPARACION_DP = 8f

    /** Alto mínimo para dibujar las 4 filas con teclas de 56 dp y sus separaciones. */
    val altoMinimoDp: Float = FILAS * TECLA_MIN_DP + (FILAS - 1) * SEPARACION_DP

    /** Alto máximo del teclado (teclas de 96 dp): en tableta no se estira a media pantalla. */
    val altoMaximoDp: Float = FILAS * TECLA_MAX_DP + (FILAS - 1) * SEPARACION_DP

    /** ¿Cabe el teclado propio con teclas de al menos 56 dp? Si no, se usa un campo con el teclado del teléfono. */
    fun cabe(altoLibreDp: Float): Boolean = altoLibreDp >= altoMinimoDp

    /** Alto de cada tecla para llenar el espacio, entre 56 y 76 dp. */
    fun alturaDeTecla(altoLibreDp: Float): Float =
        ((altoLibreDp - (FILAS - 1) * SEPARACION_DP) / FILAS).coerceIn(TECLA_MIN_DP, TECLA_MAX_DP)
}

/** Corre `content` con la letra acotada a `tope`: la navegación y las teclas no se salen del recuadro con letra enorme. */
@Composable
fun ConLetraAcotada(tope: Float = MedidasEquipo.LETRA_TOPE, content: @Composable () -> Unit) {
    val d = LocalDensity.current
    if (d.fontScale <= tope) {
        content()
    } else {
        CompositionLocalProvider(LocalDensity provides Density(d.density, tope)) { content() }
    }
}

/** Centra el contenido arriba con un ancho máximo; con menos ancho no cambia nada. */
@Composable
fun ColumnaCentrada(
    modifier: Modifier = Modifier,
    maximo: Dp = MedidasEquipo.COLUMNA_MAX_DP.dp,
    alineacion: Alignment = Alignment.TopCenter,
    content: @Composable BoxScope.() -> Unit,
) {
    Box(modifier.fillMaxSize(), contentAlignment = alineacion) {
        Box(Modifier.widthIn(max = maximo).fillMaxSize(), content = content)
    }
}
