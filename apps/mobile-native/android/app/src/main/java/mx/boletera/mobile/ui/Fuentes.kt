package mx.boletera.mobile.ui

import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import mx.boletera.mobile.R

/**
 * Letra de la marca, igual que la web (apps/web/app/fonts.ts): títulos en Archivo condensado
 * (la web lo usa al 66–72 % de ancho) y texto en Roboto, que ya es la letra del sistema en Android.
 * Los .ttf de res/font salen de la fuente variable de la web con ancho 70 (licencia OFL de Google Fonts).
 * Todas las pantallas usan estos dos nombres; el origen de la fuente se cambia solo aquí.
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
    val Texto: FontFamily = FontFamily.Default
}
