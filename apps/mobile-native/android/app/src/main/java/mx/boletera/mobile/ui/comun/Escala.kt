package mx.boletera.mobile.ui.comun

import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import mx.boletera.mobile.ui.Fuentes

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
 * Escala de tipo: siete tamaños y nada más (48 · 28 · 24 · 20 · 16 · 14 · 12).
 * Los dos grandes van con la letra de títulos (Archivo condensado); el resto, con
 * Archivo a ancho normal (`Fuentes.Texto`). Las cifras llevan `tnum` para no bailar.
 */
object Tipo {
    /** 48: pantalla de bienvenida. */
    val Display = TextStyle(
        fontFamily = Fuentes.Titulos, fontWeight = FontWeight.Black, fontSize = 48.sp, lineHeight = 48.sp,
    )

    /** 28: título de pantalla (TopBarBT). */
    val Titulo = TextStyle(
        fontFamily = Fuentes.Titulos, fontWeight = FontWeight.Black, fontSize = 28.sp, lineHeight = 32.sp,
    )

    /** 24: nombre de persona, cifra grande. */
    val Grande = TextStyle(
        fontFamily = Fuentes.Texto, fontWeight = FontWeight.Bold, fontSize = 24.sp, lineHeight = 32.sp,
    )

    /** 20: encabezado de sección. */
    val Subtitulo = TextStyle(
        fontFamily = Fuentes.Texto, fontWeight = FontWeight.SemiBold, fontSize = 20.sp, lineHeight = 28.sp,
    )

    /** 16: texto corrido, botones, campos. */
    val Cuerpo = TextStyle(
        fontFamily = Fuentes.Texto, fontWeight = FontWeight.Normal, fontSize = 16.sp, lineHeight = 24.sp,
    )

    /** 14: texto secundario, ayudas, subtítulos. */
    val Secundario = TextStyle(
        fontFamily = Fuentes.Texto, fontWeight = FontWeight.Normal, fontSize = 14.sp, lineHeight = 20.sp,
    )

    /** 12: etiquetas y pies. Nada va más chico. */
    val Etiqueta = TextStyle(
        fontFamily = Fuentes.Texto, fontWeight = FontWeight.Medium, fontSize = 12.sp, lineHeight = 16.sp,
        letterSpacing = 0.4.sp,
    )
}

/** Cifras tabulares: los dígitos miden lo mismo y las columnas no bailan. */
fun TextStyle.tnum(): TextStyle = copy(fontFeatureSettings = "tnum")

fun TextStyle.negrita(): TextStyle = copy(fontWeight = FontWeight.Bold)
fun TextStyle.seminegrita(): TextStyle = copy(fontWeight = FontWeight.SemiBold)
