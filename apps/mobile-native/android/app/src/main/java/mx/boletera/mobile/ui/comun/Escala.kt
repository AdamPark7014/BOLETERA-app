package mx.boletera.mobile.ui.comun

import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import mx.boletera.mobile.ui.BtLetra

/**
 * Espaciado: solo múltiplos de 8 (y la mitad, 4, para pegar una ayuda a su campo).
 * Todas las pantallas del equipo y del comprador usan estos nombres, no números sueltos.
 */
object Esp {
    val Mini = 4.dp
    val S = 8.dp
    val M = 16.dp
    val L = 24.dp
    val XL = 32.dp
    val XXL = 48.dp

    /** Margen lateral de toda pantalla de contenido. Igual en los cinco perfiles. */
    val Margen = M

    /** Margen de Entrar y Crear cuenta: formularios a pantalla completa, con más aire. */
    val MargenForma = L
}

/** Esquinas: un solo valor por tipo de pieza. */
object Radio {
    val Campo = 14.dp
    val Boton = 14.dp
    val Chip = 20.dp
    val Tarjeta = 20.dp
    val Hoja = 28.dp
}

/** Alturas fijas. El área táctil mínima es 48 dp en todo. */
object Alto {
    val Campo = 56.dp
    val Boton = 56.dp
    val Fila = 56.dp
    val Toque = 48.dp
}

/**
 * Escala de tipo: los nombres de siempre, ahora con los roles de `BtLetra` (SISTEMA-V2 §3.1, generados de
 * `bt-mobile.tokens.json`): títulos en Archivo condensado, texto y cifras en Archivo. Las pantallas nuevas usan
 * `BtLetra.*.estilo` directo; estos nombres quedan para las que aún no migran.
 */
object Tipo {
    /** display 48/48: «Entrar», «¡Listo!», vacíos con voz. */
    val Display = BtLetra.Display.estilo

    /** title 32/36: título grande de pantalla (TopBarBT). */
    val Titulo = BtLetra.Title.estilo

    /** figure 28/32, Bold tabular: cifra grande y nombre de persona. */
    val Grande = BtLetra.Figure.estilo

    /** subhead 20/24: título de hoja, zona, tarjeta grande. */
    val Subtitulo = BtLetra.Subhead.estilo

    /** body 16/24: texto corrido, botones, campos. */
    val Cuerpo = BtLetra.Body.estilo

    /** callout 14/20: texto secundario, ayudas, subtítulos. */
    val Secundario = BtLetra.Callout.estilo

    /** caption 12/16: etiquetas y pies. Nada va más chico. */
    val Etiqueta = BtLetra.Caption.estilo
}

/** Cifras tabulares: los dígitos miden lo mismo y las columnas no bailan. */
fun TextStyle.tnum(): TextStyle = copy(fontFeatureSettings = "tnum")

fun TextStyle.negrita(): TextStyle = copy(fontWeight = FontWeight.Bold)
fun TextStyle.seminegrita(): TextStyle = copy(fontWeight = FontWeight.SemiBold)
