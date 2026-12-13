package mx.boletera.mobile.ui

import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import mx.boletera.mobile.R

/**
 * Letra de la marca, igual que la web (apps/web/app/fonts.ts): Archivo en las dos formas.
 *  - Títulos: Archivo condensado (la web lo usa al 62–72 % de ancho).
 *  - Texto: Archivo a ancho normal (wdth 100) en pesos 400, 500, 600 y 700.
 * Los .ttf de res/font salen de la fuente variable de la web con `fontTools.varLib.instancer`
 * (licencia OFL de Google Fonts); nada se descarga. Todas las pantallas usan estos dos
 * nombres; el origen de la fuente se cambia solo aquí.
 */
object Fuentes {
    val Titulos: FontFamily = FontFamily(
        Font(R.font.archivo_condensado_semibold, FontWeight.Normal),
        Font(R.font.archivo_condensado_semibold, FontWeight.Medium),
        Font(R.font.archivo_condensado_semibold, FontWeight.SemiBold),
        Font(R.font.archivo_condensado_bold, FontWeight.Bold),
        Font(R.font.archivo_condensado_extrabold, FontWeight.ExtraBold),
        Font(R.font.archivo_condensado_extrabold, FontWeight.Black),
    )

    val Texto: FontFamily = FontFamily(
        Font(R.font.archivo_regular, FontWeight.Normal),
        Font(R.font.archivo_medium, FontWeight.Medium),
        Font(R.font.archivo_semibold, FontWeight.SemiBold),
        Font(R.font.archivo_bold, FontWeight.Bold),
        Font(R.font.archivo_bold, FontWeight.ExtraBold),
        Font(R.font.archivo_bold, FontWeight.Black),
    )
}
