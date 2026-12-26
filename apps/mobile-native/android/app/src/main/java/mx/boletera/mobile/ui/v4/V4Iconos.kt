package mx.boletera.mobile.ui.v4

import android.content.res.Configuration
import android.graphics.drawable.BitmapDrawable
import androidx.annotation.DrawableRes
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.core.content.res.ResourcesCompat
import mx.boletera.mobile.R

/**
 * Un módulo del producto: un color y un glifo de línea (respaldo), el mismo en app, web y admin. El catálogo (`V4Catalogo`) lo
 * genera `scripts/gen-iconos-v4.mjs`. Los de firma (Boletos, Crear evento, Vender) son los negros con glifo champaña.
 */
@Immutable
class V4Modulo(
    val id: String,
    val nombre: String,
    val grupo: String,
    @DrawableRes val glifo: Int,
    val color: Color,
    val firma: Boolean,
)

object V4Mod {
    private val porId: Map<String, V4Modulo> by lazy { V4Catalogo.associateBy { it.id } }

    fun de(id: String): V4Modulo = porId[id] ?: porId.getValue("otros")

    /** La categoría del API (MUSIC, SPORTS…) a su módulo de color. Lo que no se conoce es «Otros». */
    fun categoria(clave: String?): V4Modulo = de(
        when (clave?.trim()?.uppercase()) {
            "MUSIC", "CONCERT" -> "musica"
            "SPORTS", "SPORT" -> "deportes"
            "THEATER", "THEATRE" -> "teatro"
            "COMEDY", "STANDUP" -> "comedia"
            "FESTIVAL" -> "festivales"
            "FAMILY", "KIDS" -> "familiar"
            "CONFERENCE", "WORKSHOP" -> "conferencias"
            "ART", "ARTS", "EXHIBITION" -> "arte"
            else -> "otros"
        },
    )

    /** Las 8 categorías que se enseñan en Inicio, en este orden (el noveno, «Otros», solo sale si hay eventos así). */
    val CATEGORIAS_INICIO: List<String> = listOf("musica", "deportes", "teatro", "comedia", "festivales", "familiar", "conferencias", "arte")

    /** Clave de categoría del API que corresponde a cada módulo de categoría de Inicio. */
    fun claveApi(modulo: V4Modulo): List<String> = when (modulo.id) {
        "musica" -> listOf("MUSIC", "CONCERT")
        "deportes" -> listOf("SPORTS", "SPORT")
        "teatro" -> listOf("THEATER", "THEATRE")
        "comedia" -> listOf("COMEDY", "STANDUP")
        "festivales" -> listOf("FESTIVAL")
        "familiar" -> listOf("FAMILY", "KIDS")
        "conferencias" -> listOf("CONFERENCE", "WORKSHOP")
        "arte" -> listOf("ART", "ARTS", "EXHIBITION")
        else -> listOf("OTHER")
    }
}

/**
 * Glifos sueltos de la interfaz (Phosphor 2.1.1, MIT): `v4_gl_<nombre>_<peso>.xml`, los genera `gen-iconos-v4.mjs`.
 * Son negros y se tiñen desde Compose con `V4Icono(…, tinte)`.
 */
object V4Gl {
    val ArrowClockwise: Int get() = R.drawable.v4_gl_arrow_clockwise_bold
    val ArrowCounterClockwise: Int get() = R.drawable.v4_gl_arrow_counter_clockwise_bold
    val ArrowsOut: Int get() = R.drawable.v4_gl_arrows_out_bold
    val ArrowRight: Int get() = R.drawable.v4_gl_arrow_right_bold
    val ArrowUpRight: Int get() = R.drawable.v4_gl_arrow_up_right_bold
    val ArrowUpLeft: Int get() = R.drawable.v4_gl_arrow_up_left_regular
    val Bell: Int get() = R.drawable.v4_gl_bell_regular
    val CalendarFill: Int get() = R.drawable.v4_gl_calendar_blank_fill
    val CalendarPlus: Int get() = R.drawable.v4_gl_calendar_plus_bold
    val CalendarPlusFill: Int get() = R.drawable.v4_gl_calendar_plus_fill
    val CaretDown: Int get() = R.drawable.v4_gl_caret_down_bold
    val CaretLeft: Int get() = R.drawable.v4_gl_caret_left_bold
    val CaretRight: Int get() = R.drawable.v4_gl_caret_right_bold
    val CaretUp: Int get() = R.drawable.v4_gl_caret_up_bold
    val Check: Int get() = R.drawable.v4_gl_check_bold
    val CheckCircleFill: Int get() = R.drawable.v4_gl_check_circle_fill
    val Clock: Int get() = R.drawable.v4_gl_clock_regular
    val ClockCounterClockwise: Int get() = R.drawable.v4_gl_clock_counter_clockwise_regular
    val CubeFill: Int get() = R.drawable.v4_gl_cube_fill
    val DotsThree: Int get() = R.drawable.v4_gl_dots_three_bold
    val FireFill: Int get() = R.drawable.v4_gl_fire_fill
    val Export: Int get() = R.drawable.v4_gl_export_bold
    val EyeFill: Int get() = R.drawable.v4_gl_eye_fill
    val Heart: Int get() = R.drawable.v4_gl_heart_bold
    val HeartFill: Int get() = R.drawable.v4_gl_heart_fill
    val HouseFill: Int get() = R.drawable.v4_gl_house_fill
    val House: Int get() = R.drawable.v4_gl_house_regular
    val Lupa: Int get() = R.drawable.v4_gl_magnifying_glass_bold
    /** La lupa activa va en trazo grueso: rellena, el cristal queda sólido y parece un ojo. */
    val LupaFill: Int get() = R.drawable.v4_gl_magnifying_glass_bold
    val LupaRegular: Int get() = R.drawable.v4_gl_magnifying_glass_regular
    val MapPinFill: Int get() = R.drawable.v4_gl_map_pin_fill
    val MapTrifold: Int get() = R.drawable.v4_gl_map_trifold_bold
    val MapTrifoldFill: Int get() = R.drawable.v4_gl_map_trifold_fill
    val Minus: Int get() = R.drawable.v4_gl_minus_bold
    val NavigationFill: Int get() = R.drawable.v4_gl_navigation_arrow_fill
    val PaperPlaneTiltFill: Int get() = R.drawable.v4_gl_paper_plane_tilt_fill
    val Pencil: Int get() = R.drawable.v4_gl_pencil_simple_bold
    val Plus: Int get() = R.drawable.v4_gl_plus_bold
    val QrCode: Int get() = R.drawable.v4_gl_qr_code_bold
    val QrCodeFill: Int get() = R.drawable.v4_gl_qr_code_fill
    val SlidersHorizontalFill: Int get() = R.drawable.v4_gl_sliders_horizontal_fill
    val Tag: Int get() = R.drawable.v4_gl_tag_regular
    val Receipt: Int get() = R.drawable.v4_gl_receipt_regular
    val SparkleFill: Int get() = R.drawable.v4_gl_sparkle_fill
    val TicketFill: Int get() = R.drawable.v4_gl_ticket_fill
    val Ticket: Int get() = R.drawable.v4_gl_ticket_regular
    val TrendUp: Int get() = R.drawable.v4_gl_trend_up_bold
    val UserCircleFill: Int get() = R.drawable.v4_gl_user_circle_fill
    val UserCircle: Int get() = R.drawable.v4_gl_user_circle_regular

    /** Silla de ruedas (símbolo de accesibilidad), dibujada con el trazo bold del catálogo; ver el comentario del drawable. */
    val Wheelchair: Int get() = R.drawable.v4_gl_wheelchair_bold
    val WarningCircleFill: Int get() = R.drawable.v4_gl_warning_circle_fill
    val WifiSlash: Int get() = R.drawable.v4_gl_wifi_slash_bold
    val X: Int get() = R.drawable.v4_gl_x_bold
    // Pago y Compra terminada
    val LockSimpleFill: Int get() = R.drawable.v4_gl_lock_simple_fill
    val CopyFill: Int get() = R.drawable.v4_gl_copy_fill
    val ArmchairFill: Int get() = R.drawable.v4_gl_armchair_fill
    val ClockCountdownFill: Int get() = R.drawable.v4_gl_clock_countdown_fill
    val InfoFill: Int get() = R.drawable.v4_gl_info_fill
    val WarningFill: Int get() = R.drawable.v4_gl_warning_fill
    val WarningOctagonFill: Int get() = R.drawable.v4_gl_warning_octagon_fill
    val BankFill: Int get() = R.drawable.v4_gl_bank_fill
    val ArrowUUpLeft: Int get() = R.drawable.v4_gl_arrow_u_up_left_regular
    val SealCheckFill: Int get() = R.drawable.v4_gl_seal_check_fill
    val EnvelopeSimpleFill: Int get() = R.drawable.v4_gl_envelope_simple_fill
    val SignOut: Int get() = R.drawable.v4_gl_sign_out_regular
    val GoogleLogoFill: Int get() = R.drawable.v4_gl_google_logo_fill
    val AppleLogoFill: Int get() = R.drawable.v4_gl_apple_logo_fill
    val Eye: Int get() = R.drawable.v4_gl_eye_regular
    val EyeSlash: Int get() = R.drawable.v4_gl_eye_slash_regular
    val ShieldCheckFill: Int get() = R.drawable.v4_gl_shield_check_fill
    val CreditCardFill: Int get() = R.drawable.v4_gl_credit_card_fill
    val XCircleFill: Int get() = R.drawable.v4_gl_x_circle_fill
    val CurrencyCircleDollarFill: Int get() = R.drawable.v4_gl_currency_circle_dollar_fill
    val KeyFill: Int get() = R.drawable.v4_gl_key_fill
    val TrayFill: Int get() = R.drawable.v4_gl_tray_fill
    val TagFill: Int get() = R.drawable.v4_gl_tag_fill
    val CalendarDots: Int get() = R.drawable.v4_gl_calendar_dots_regular
    val MapPin: Int get() = R.drawable.v4_gl_map_pin_regular
    val HourglassHighFill: Int get() = R.drawable.v4_gl_hourglass_high_fill
    val UsersThreeFill: Int get() = R.drawable.v4_gl_users_three_fill
    val BellFill: Int get() = R.drawable.v4_gl_bell_fill
}

/** Un glifo de la interfaz teñido. `descripcion` null = decorativo. */
@Composable
fun V4Icono(@DrawableRes glifo: Int, tinte: Color, modifier: Modifier = Modifier, tam: Dp = 24.dp, descripcion: String? = null) {
    Icon(painter = painterResource(glifo), contentDescription = descripcion, tint = tinte, modifier = modifier.size(tam))
}

/**
 * Ícono de módulo (Música, Boletos, Tarjeta, Reembolsos…). El set definitivo son IMÁGENES con alfa (WebP) en
 * `res/drawable/v5_mod_<clave>.webp` (llegan aparte y se integran cuando Adam las apruebe: «NO integres los iconos de módulo
 * actuales»). `V4IconoModulo` las busca por nombre en los recursos: si la imagen existe la pinta entera (nunca recortada ni
 * estirada); si no, deja un tile neutro con el glifo de línea del módulo, para que ninguna pantalla se vea vacía mientras tanto.
 */
@Composable
fun V4IconoModulo(clave: String, modifier: Modifier = Modifier, tam: Dp = 56.dp) {
    val contexto = LocalContext.current
    val imagen = remember(clave) { contexto.resources.getIdentifier("v5_mod_$clave", "drawable", contexto.packageName) }
    // La variante clara u oscura de la imagen la manda la APP (la apariencia que eligió la persona), no el modo del teléfono:
    // con el teléfono en oscuro y la app en claro, `drawable-night` pintaba íconos de marco negro sobre fondo claro.
    val bitmap = if (imagen != 0) rememberImagenDeModulo(imagen, LocalV4.current.oscuro) else null
    if (bitmap != null) {
        Image(
            bitmap = bitmap,
            contentDescription = null,
            contentScale = ContentScale.Fit,
            modifier = modifier.size(tam),
        )
    } else {
        V4IconoModuloDeRespaldo(V4Mod.de(clave), modifier, tam)
    }
}

/**
 * Qué variante de `v5_mod_*` se busca: el bit «noche» de la configuración se fija con la apariencia de la APP y el resto (densidad,
 * idioma, tamaño de letra…) se deja como está. Lógica pura para probarla en la JVM.
 */
object V4IconoTema {
    /** El `uiMode` del teléfono con el bit de noche cambiado a «oscuro» o «claro» de la app; los demás bits no se tocan. */
    fun uiModeDeLaApp(uiModeDelTelefono: Int, oscuro: Boolean): Int =
        (uiModeDelTelefono and Configuration.UI_MODE_NIGHT_MASK.inv()) or
            (if (oscuro) Configuration.UI_MODE_NIGHT_YES else Configuration.UI_MODE_NIGHT_NO)

    /** ¿Este `uiMode` busca los recursos `-night`? */
    fun esNoche(uiMode: Int): Boolean = (uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES
}

/**
 * La imagen del módulo en su variante clara u oscura según la APP. Se lee desde un contexto con la configuración forzada
 * (`createConfigurationContext` con el bit de noche de la app), que se recuerda mientras no cambie el contexto, la configuración ni
 * la apariencia: no se crea en cada recomposición. `null` si el recurso no es una imagen (entonces se usa el tile de respaldo).
 */
@Composable
private fun rememberImagenDeModulo(@DrawableRes id: Int, oscuro: Boolean): ImageBitmap? {
    val contexto = LocalContext.current
    val configuracion = LocalConfiguration.current
    val delTema = remember(contexto, configuracion, oscuro) {
        val forzada = Configuration(configuracion)
        forzada.uiMode = V4IconoTema.uiModeDeLaApp(forzada.uiMode, oscuro)
        runCatching { contexto.createConfigurationContext(forzada) }.getOrDefault(contexto)
    }
    return remember(delTema, id) {
        runCatching { (ResourcesCompat.getDrawable(delTema.resources, id, null) as? BitmapDrawable)?.bitmap?.asImageBitmap() }.getOrNull()
    }
}

/** Respaldo: tile neutro (24 % de radio) con el glifo de línea del módulo al 56 % del lado. */
@Composable
private fun V4IconoModuloDeRespaldo(modulo: V4Modulo, modifier: Modifier, tam: Dp) {
    val c = LocalV4.current
    val forma = RoundedCornerShape(tam * 0.24f)
    Box(
        modifier
            .size(tam)
            .clip(forma)
            .background(c.bg2)
            .border(1.dp, c.line, forma),
        contentAlignment = Alignment.Center,
    ) {
        Icon(
            painter = painterResource(modulo.glifo),
            contentDescription = null,
            tint = c.tx2,
            modifier = Modifier.size(tam * 0.56f),
        )
    }
}

/** El ícono de una categoría del API (MUSIC, SPORTS…). */
@Composable
fun V4IconoCategoria(clave: String?, modifier: Modifier = Modifier, tam: Dp = 56.dp) {
    V4IconoModulo(V4Mod.categoria(clave).id, modifier, tam)
}
