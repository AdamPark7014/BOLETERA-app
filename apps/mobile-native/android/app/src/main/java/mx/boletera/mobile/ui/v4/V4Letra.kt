package mx.boletera.mobile.ui.v4

import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.LineBreak
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import mx.boletera.mobile.R

/**
 * Letra del diseño v4 (OFL; copias en `apps/mobile-native/licencias`):
 *  - Archivo ancho (variable de Google Fonts fijada en ancho 112 %, pesos 650 y 700) para títulos y cifras.
 *  - Geist (400, 500, 600, 700) para todo lo demás.
 *  - Geist Mono solo para folios, referencias de pago y códigos (BT-0227-48213).
 * Los .ttf de `res/font` son instancias estáticas de las fuentes variables de la maqueta, sin cambiar los diseños.
 */
object V4Fuentes {
    val Ancho: FontFamily = FontFamily(
        Font(R.font.archivo_ancho_650, FontWeight.Normal),
        Font(R.font.archivo_ancho_650, FontWeight.Medium),
        Font(R.font.archivo_ancho_650, FontWeight.SemiBold),
        Font(R.font.archivo_ancho_700, FontWeight.Bold),
        Font(R.font.archivo_ancho_700, FontWeight.ExtraBold),
        Font(R.font.archivo_ancho_700, FontWeight.Black),
    )

    val Texto: FontFamily = FontFamily(
        Font(R.font.geist_400, FontWeight.Normal),
        Font(R.font.geist_500, FontWeight.Medium),
        Font(R.font.geist_600, FontWeight.SemiBold),
        Font(R.font.geist_700, FontWeight.Bold),
        Font(R.font.geist_700, FontWeight.ExtraBold),
    )

    val Mono: FontFamily = FontFamily(
        Font(R.font.geist_mono_500, FontWeight.Normal),
        Font(R.font.geist_mono_500, FontWeight.Medium),
        Font(R.font.geist_mono_500, FontWeight.SemiBold),
    )
}

/** Renglones parejos para frases cortas y centradas: sin una palabra sola en el último renglón. */
internal fun TextStyle.equilibrada(): TextStyle = copy(lineBreak = LineBreak.Heading)

/**
 * Papeles de letra (`.t-*` de `tokens.css`). El mínimo en apps es 12 sp (solo la etiqueta de la barra); el cuerpo, 16.
 * Cifras tabulares siempre en los precios. Sin mayúsculas forzadas.
 */
object V4Letra {
    /** Título del evento. */
    val Display = TextStyle(
        fontFamily = V4Fuentes.Ancho, fontWeight = FontWeight.Bold, fontSize = 40.sp, lineHeight = 42.sp, letterSpacing = (-0.03).em,
    )

    /** Título de pantalla, saludo. */
    val Title = TextStyle(
        fontFamily = V4Fuentes.Ancho, fontWeight = FontWeight.Bold, fontSize = 32.sp, lineHeight = 36.sp, letterSpacing = (-0.028).em,
    )

    /** Título de sección. */
    val Section = TextStyle(
        fontFamily = V4Fuentes.Ancho, fontWeight = FontWeight.SemiBold, fontSize = 20.sp, lineHeight = 24.sp, letterSpacing = (-0.015).em,
    )

    val FigXl = TextStyle(
        fontFamily = V4Fuentes.Ancho, fontWeight = FontWeight.Bold, fontSize = 48.sp, lineHeight = 48.sp, letterSpacing = (-0.035).em,
        fontFeatureSettings = "tnum",
    )
    val FigL = TextStyle(
        fontFamily = V4Fuentes.Ancho, fontWeight = FontWeight.Bold, fontSize = 32.sp, lineHeight = 34.sp, letterSpacing = (-0.03).em,
        fontFeatureSettings = "tnum",
    )
    val FigM = TextStyle(
        fontFamily = V4Fuentes.Ancho, fontWeight = FontWeight.Bold, fontSize = 22.sp, lineHeight = 26.sp, letterSpacing = (-0.02).em,
        fontFeatureSettings = "tnum",
    )

    /** Cifra pequeña de tarjeta (precio de zona, total de fila). */
    val FigS = TextStyle(
        fontFamily = V4Fuentes.Ancho, fontWeight = FontWeight.Bold, fontSize = 18.sp, lineHeight = 22.sp, letterSpacing = (-0.015).em,
        fontFeatureSettings = "tnum",
    )

    val Body = TextStyle(fontFamily = V4Fuentes.Texto, fontWeight = FontWeight.Normal, fontSize = 16.sp, lineHeight = 23.sp)
    val Strong = TextStyle(fontFamily = V4Fuentes.Texto, fontWeight = FontWeight.SemiBold, fontSize = 16.sp, lineHeight = 22.sp)
    val Label = TextStyle(fontFamily = V4Fuentes.Texto, fontWeight = FontWeight.Medium, fontSize = 14.sp, lineHeight = 18.sp)
    val LabelStrong = TextStyle(fontFamily = V4Fuentes.Texto, fontWeight = FontWeight.SemiBold, fontSize = 14.sp, lineHeight = 18.sp)
    val Meta = TextStyle(fontFamily = V4Fuentes.Texto, fontWeight = FontWeight.Normal, fontSize = 13.sp, lineHeight = 18.sp)
    val MetaStrong = TextStyle(fontFamily = V4Fuentes.Texto, fontWeight = FontWeight.SemiBold, fontSize = 13.sp, lineHeight = 18.sp)

    /** Etiqueta de la barra inferior. */
    val Tab = TextStyle(fontFamily = V4Fuentes.Texto, fontWeight = FontWeight.SemiBold, fontSize = 12.sp, lineHeight = 14.sp)
    val Mono = TextStyle(
        fontFamily = V4Fuentes.Mono, fontWeight = FontWeight.Medium, fontSize = 13.sp, lineHeight = 18.sp, letterSpacing = 0.01.em,
    )

    /** Cifra con texto de Geist (cantidades dentro de filas). */
    val CifraTexto = TextStyle(
        fontFamily = V4Fuentes.Texto, fontWeight = FontWeight.SemiBold, fontSize = 16.sp, lineHeight = 22.sp, fontFeatureSettings = "tnum",
    )
}
