package mx.boletera.mobile.ui.v4

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.unit.dp
import mx.boletera.mobile.R

/*
 * Piezas compartidas de Puerta, Taquilla y Promotor en el diseño v4 (21-12-2026). Usan el paquete `ui/v4` tal cual: este archivo
 * solo suma lo que esos tres perfiles necesitan y que no está en `V4Iconos.kt` ni `V4Tema.kt` (de otros dueños).
 */

/**
 * Glifos de Taquilla, Puerta y Promotor (Phosphor 2.1.1, MIT): `v4e_gl_<nombre>_<peso>.xml`, los genera
 * `android/scripts/gen-glifos-equipo-v4.mjs`. Son negros y se tiñen desde Compose con `V4Icono(…, tinte)`.
 */
object V4GlEquipo {
    val DoorRegular: Int get() = R.drawable.v4e_gl_door_regular
    val DoorBold: Int get() = R.drawable.v4e_gl_door_bold
    val IdentificationCardBold: Int get() = R.drawable.v4e_gl_identification_card_bold
    val ArrowClockwiseBold: Int get() = R.drawable.v4e_gl_arrow_clockwise_bold
    val PhoneCallBold: Int get() = R.drawable.v4e_gl_phone_call_bold
    val Flashlight: Int get() = R.drawable.v4e_gl_flashlight_regular
    val Keyboard: Int get() = R.drawable.v4e_gl_keyboard_regular
    val Historial: Int get() = R.drawable.v4e_gl_clock_counter_clockwise_regular
    val SpeakerHigh: Int get() = R.drawable.v4e_gl_speaker_high_regular
    val QrCodeRegular: Int get() = R.drawable.v4e_gl_qr_code_regular
    val QrCodeFill: Int get() = R.drawable.v4e_gl_qr_code_fill
    val PulseRegular: Int get() = R.drawable.v4e_gl_pulse_regular
    val PulseBold: Int get() = R.drawable.v4e_gl_pulse_bold
    val CloudSlashBold: Int get() = R.drawable.v4e_gl_cloud_slash_bold
    val ArrowsClockwiseBold: Int get() = R.drawable.v4e_gl_arrows_clockwise_bold
    val WarningFill: Int get() = R.drawable.v4e_gl_warning_fill
    val InfoBold: Int get() = R.drawable.v4e_gl_info_bold
    val XCircleFill: Int get() = R.drawable.v4e_gl_x_circle_fill
    val PackageRegular: Int get() = R.drawable.v4e_gl_package_regular
    val PackageFill: Int get() = R.drawable.v4e_gl_package_fill
    val CalculatorRegular: Int get() = R.drawable.v4e_gl_calculator_regular
    val CalculatorFill: Int get() = R.drawable.v4e_gl_calculator_fill
    val HandCoinsRegular: Int get() = R.drawable.v4e_gl_hand_coins_regular
    val HandCoinsBold: Int get() = R.drawable.v4e_gl_hand_coins_bold
    val ScanBold: Int get() = R.drawable.v4e_gl_scan_bold
    val CheckCircleBold: Int get() = R.drawable.v4e_gl_check_circle_bold
    val ReceiptRegular: Int get() = R.drawable.v4e_gl_receipt_regular
    val UserBold: Int get() = R.drawable.v4e_gl_user_bold
    val ChartLineUpRegular: Int get() = R.drawable.v4e_gl_chart_line_up_regular
    val ChartLineUpFill: Int get() = R.drawable.v4e_gl_chart_line_up_fill
    val ChartLineUpBold: Int get() = R.drawable.v4e_gl_chart_line_up_bold
    val ShareNetworkBold: Int get() = R.drawable.v4e_gl_share_network_bold
    val DownloadSimpleBold: Int get() = R.drawable.v4e_gl_download_simple_bold
}

/**
 * La Puerta es un quiosco: siempre Noche (con el champaña de la marca), sin importar la apariencia del teléfono. Publica los
 * mismos locales que `V4Tema`, sin pintar fondo: el fondo lo pone quien la use (cámara negra, veredicto de color).
 */
@Composable
fun V4NocheSiempre(content: @Composable () -> Unit) {
    val tinte = remember { V4Tinte.de(V4Tinte.MATIZ_RESPALDO, true) }
    // La `Piel` de siempre con los colores de Noche v4: lo que aún se escribe contra `Piel` (hojas, En vivo, Buscar) combina.
    val piel = remember { pielDeV4(V4Paleta.Noche) }
    CompositionLocalProvider(
        LocalV4 provides V4Paleta.Noche,
        LocalV4Tinte provides tinte,
        mx.boletera.mobile.ui.LocalPiel provides piel,
        content = content,
    )
}

/**
 * Cristal oscuro sobre la cámara o el negro: relleno translúcido y filo de 1 dp. Es el mismo lenguaje que la barra inferior
 * (`V4BarraInferior`), un poco más cerrado para que se lea encima de una imagen en movimiento.
 */
@Composable
fun Modifier.v4Cristal(forma: Shape, relleno: Color = Color.Black.copy(alpha = 0.55f)): Modifier {
    val c = LocalV4.current
    return this
        .clip(forma)
        .background(relleno)
        .border(1.dp, c.line2, forma)
}
