// =============================================================================
//  GENERADO · NO EDITAR A MANO
//  Fuente    : packages/ui/src/tokens/bt-mobile.tokens.json (v1.0.0, sha256 35ba196fa93b)
//  Generador : scripts/tokens/gen-mobile-tokens.mjs
//  Cambiar   : edita la fuente y corre `pnpm tokens:movil`.
//  Candado   : `pnpm tokens:movil:check` falla si este archivo no coincide con la fuente.
// =============================================================================
package mx.boletera.mobile.ui

import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.Easing
import androidx.compose.animation.core.SpringSpec
import androidx.compose.animation.core.spring
import androidx.compose.runtime.Immutable
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp

/** Versión de la fuente de tokens de la que salió este archivo. */
const val BT_TOKENS_VERSION = "1.0.0"

/**
 * Dos temas, mismas llaves. Noche (oscuro) es el de omisión; Marfil (claro). Una sola marca: ya no
 * hay pieles por perfil.
 */
@Immutable
class BtColores(
    val oscuro: Boolean,
    val canvas: Color,
    val surface1: Color,
    val surface2: Color,
    val surface3: Color,
    val surface4: Color,
    val line: Color,
    val hairline: Color,
    val controlLine: Color,
    val text1: Color,
    val text2: Color,
    val text3: Color,
    val textOff: Color,
    val gold: Color,
    val goldSoft: Color,
    val goldDeep: Color,
    val goldText: Color,
    val goldWash: Color,
    val goldFill: Brush,
    val onGold: Color,
    val primaryFill: Brush,
    val onPrimary: Color,
    val success: Color,
    val warn: Color,
    val danger: Color,
    val info: Color,
    val successWash: Color,
    val warnWash: Color,
    val dangerWash: Color,
    val infoWash: Color,
    val scrim: Color,
    val glass: Color,
    val heroFill: Brush,
    val heroEdge: Color,
)

object BtTemas {
    val Noche = BtColores(
        oscuro = true,
        canvas = Color(0xFF050506),
        surface1 = Color(0xFF0E0E11),
        surface2 = Color(0xFF17171C),
        surface3 = Color(0xFF212128),
        surface4 = Color(0xFF2D2D36),
        line = Color(0xFF2A2A32),
        hairline = Color(0x14FFFFFF),
        controlLine = Color(0xFF6C6C74),
        text1 = Color(0xFFF5F5F7),
        text2 = Color(0xFFA1A1A8),
        text3 = Color(0xFF94949C),
        textOff = Color(0xFF5A5A60),
        gold = Color(0xFFD6B27A),
        goldSoft = Color(0xFFE7C993),
        goldDeep = Color(0xFFB08A52),
        goldText = Color(0xFFE7C993),
        goldWash = Color(0x24D6B27A),
        goldFill = Brush.verticalGradient(0f to Color(0xFFECD09C), 0.55f to Color(0xFFD2AB6F), 1f to Color(0xFFC09757)),
        onGold = Color(0xFF120E08),
        primaryFill = Brush.verticalGradient(0f to Color(0xFFECD09C), 0.55f to Color(0xFFD2AB6F), 1f to Color(0xFFC09757)),
        onPrimary = Color(0xFF120E08),
        success = Color(0xFF4CC38A),
        warn = Color(0xFFF5A524),
        danger = Color(0xFFFF6B70),
        info = Color(0xFF6FA8DC),
        successWash = Color(0x244CC38A),
        warnWash = Color(0x24F5A524),
        dangerWash = Color(0x24FF6B70),
        infoWash = Color(0x246FA8DC),
        scrim = Color(0x8F000000),
        glass = Color(0xC20E0E11),
        heroFill = Brush.verticalGradient(0f to Color(0xFF1E1E25), 1f to Color(0xFF14141A)),
        heroEdge = Color(0x52D6B27A),
    )

    val Marfil = BtColores(
        oscuro = false,
        canvas = Color(0xFFF3F3F5),
        surface1 = Color(0xEBFFFFFF),
        surface2 = Color(0xFFFFFFFF),
        surface3 = Color(0xFFE9E9EE),
        surface4 = Color(0xFFDEDEE5),
        line = Color(0xFFE0E0E3),
        hairline = Color(0x140A0A0C),
        controlLine = Color(0xFF8A8A92),
        text1 = Color(0xFF0A0A0C),
        text2 = Color(0xFF4A4A52),
        text3 = Color(0xFF6B6B73),
        textOff = Color(0xFFA9A9AF),
        gold = Color(0xFFD6B27A),
        goldSoft = Color(0xFFE7C993),
        goldDeep = Color(0xFFB08A52),
        goldText = Color(0xFF7D5F33),
        goldWash = Color(0x24D6B27A),
        goldFill = Brush.verticalGradient(0f to Color(0xFFECD09C), 0.55f to Color(0xFFD2AB6F), 1f to Color(0xFFC09757)),
        onGold = Color(0xFF120E08),
        primaryFill = Brush.verticalGradient(0f to Color(0xFF0A0A0C), 1f to Color(0xFF0A0A0C)),
        onPrimary = Color(0xFFE7C993),
        success = Color(0xFF17724A),
        warn = Color(0xFF8F5200),
        danger = Color(0xFFC42B31),
        info = Color(0xFF2B62A8),
        successWash = Color(0x1A17724A),
        warnWash = Color(0x1A8F5200),
        dangerWash = Color(0x17C42B31),
        infoWash = Color(0x1A2B62A8),
        scrim = Color(0x8F000000),
        glass = Color(0xD6FFFFFF),
        heroFill = Brush.verticalGradient(0f to Color(0xFF16161C), 1f to Color(0xFF0A0A0C)),
        heroEdge = Color(0x52D6B27A),
    )

    /** El tema según el modo oscuro del sistema o la preferencia del usuario (Noche es el de omisión). */
    fun de(oscuro: Boolean): BtColores = if (oscuro) Noche else Marfil
}

/**
 * Puerta: la LUMINANCIA manda, no solo el matiz. Claro = deja pasar (pase, pideId); oscuro = no
 * pases (rechazo, repite). El generador comprueba claros >= 0.30 y oscuros <= 0.15, y letra/fondo
 * >= 4.5:1.
 */
@Immutable
class BtVeredictoColor(val fondo: Color, val letra: Color)

object BtVeredicto {
    /** Luminancia 0.41 · letra 9.22:1. */
    val Pase = BtVeredictoColor(Color(0xFF22C55E), Color(0xFF000000))
    /** Luminancia 0.58 · letra 12.58:1. */
    val PideId = BtVeredictoColor(Color(0xFFFBBF24), Color(0xFF000000))
    /** Luminancia 0.08 · letra 8.31:1. */
    val Rechazo = BtVeredictoColor(Color(0xFF991B1B), Color(0xFFFFFFFF))
    /** Luminancia 0.05 · letra 10.35:1. */
    val Repite = BtVeredictoColor(Color(0xFF334155), Color(0xFFFFFFFF))
    /** Luminancia 0.00 · letra 12.58:1. */
    val Franja = BtVeredictoColor(Color(0xFF000000), Color(0xFFFBBF24))
}

/**
 * Rampa dorada: más claro = más caro (nivel1 Galería … nivel5 Platino). La zona elegida se levanta
 * y lleva aro crema; el resto se atenúa.
 */
object BtMapa {
    val Nivel1 = Color(0xFF3A3326)
    val Nivel2 = Color(0xFF5C4D31)
    val Nivel3 = Color(0xFF8E7344)
    val Nivel4 = Color(0xFFC6A56D)
    val Nivel5 = Color(0xFFE9D3A3)
    val Rampa: List<Color> = listOf(Nivel1, Nivel2, Nivel3, Nivel4, Nivel5)
    /** Un tono por zona, de la más cara a la más barata: el plano del recinto (`SOBRIOS` de la web). */
    val Zonas: List<Color> = listOf(
        Color(0xFFA8DCCB),
        Color(0xFFB79CC9),
        Color(0xFF8FA9D6),
        Color(0xFFC68C94),
        Color(0xFF9DAA7C),
        Color(0xFF8A86BF),
        Color(0xFFA98F86),
        Color(0xFF6FAFC4),
    )
    val PrecioSobreOscuro = Color(0xFFF5F5F7)
    val PrecioSobreClaro = Color(0xFF0B0B0C)
    val ZonaElegida = Color(0xFFD9B97E)
    val AroElegida = Color(0xFFF5F2EB)
    val AroAncho = 2.5.dp
    const val ElegidaEscala = 1.09f
    const val ZonaReposoAlfa = 0.42f
    val Escenario = Brush.verticalGradient(0f to Color(0xFFF0DDB0), 1f to Color(0xFF9A7B49))
    val EscenarioTexto = Color(0xFF1A1205)
    val PistaArriba = Color(0xFF7A5536)
    val PistaAbajo = Color(0xFF4A3220)
}

/**
 * El color vive SOLO en los mosaicos de módulo (fondo = matiz al 'lavado', glifo = matiz al 100
 * %). Nunca en la barra de pestañas ni en el comprador. Cada matiz: [noche, marfil].
 */
@Immutable
class BtMatiz(val noche: Color, val marfil: Color) {
    fun de(oscuro: Boolean): Color = if (oscuro) noche else marfil
}

object BtModulos {
    /** Opacidad del fondo del mosaico. */
    const val Lavado = 0.14f
    val Oro = BtMatiz(Color(0xFFD6B27A), Color(0xFF8A6A3A))
    val Azul = BtMatiz(Color(0xFF7AA7FF), Color(0xFF2B62A8))
    val Verde = BtMatiz(Color(0xFF4CC38A), Color(0xFF17724A))
    val Violeta = BtMatiz(Color(0xFFA78BFA), Color(0xFF6D4FD1))
    val Coral = BtMatiz(Color(0xFFFF7A70), Color(0xFFC2402F))
    val Turquesa = BtMatiz(Color(0xFF3FC8B4), Color(0xFF0E7C6F))
}

/**
 * Matiz de cada perfil: SOLO el anillo del avatar, el mosaico del cambiador y la serie 1 de las
 * gráficas. Es una llave de 'modulos'.
 */
object BtPerfiles {
    val Comprador: BtMatiz = BtModulos.Oro
    val Admin: BtMatiz = BtModulos.Azul
    val Promotor: BtMatiz = BtModulos.Turquesa
    val Taquilla: BtMatiz = BtModulos.Coral
    val Puerta: BtMatiz = BtModulos.Violeta
}

/**
 * Boleto: Noche con talón gold-fill; el QR siempre sobre placa blanca.
 */
object BtPase {
    val Fondo = Color(0xFF14141A)
    val PlacaQr = Color(0xFFFFFFFF)
    val RenovacionPista = Color(0xFFE8E3DA)
    val RenovacionBarra = Color(0xFFB08A52)
    val EnVivo = Color(0xFF3DDC84)
}

/**
 * Roles de letra (sp en Android = pt en iOS = px en web). familia: 'condensada' = Archivo
 * Condensed (títulos), 'texto' = Archivo (texto y cifras). peso: 400 Regular, 500 Medium, 600
 * SemiBold, 700 Bold, 800 ExtraBold. interlinea en puntos (o interlineaRazon para el veredicto).
 * tracking en em. Mayúsculas solo en veredicto, display, hero y overline; el código las aplica con
 * uppercase(), no se escriben así. Cifras tabulares siempre. Archivos de fuente: Android res/font,
 * iOS Resources/Fonts (ver licencias/).
 */
@Immutable
class BtRolLetra(
    val nombre: String,
    val estilo: TextStyle,
    val mayusculas: Boolean,
    /** Solo el veredicto: la letra crece de `estilo.fontSize` a este tamaño según el ancho disponible. */
    val tamanoMax: TextUnit = TextUnit.Unspecified,
)

object BtLetra {
    val Veredicto = BtRolLetra(
        nombre = "veredicto",
        estilo = TextStyle(
            fontFamily = Fuentes.Titulos,
            fontWeight = FontWeight.ExtraBold,
            fontSize = 88.sp,
            lineHeight = 0.88.em,
            letterSpacing = (-0.005).em,
        ),
        mayusculas = true,
        tamanoMax = 160.sp,
    )

    val MoneyXL = BtRolLetra(
        nombre = "moneyXL",
        estilo = TextStyle(
            fontFamily = Fuentes.Texto,
            fontWeight = FontWeight.Bold,
            fontSize = 56.sp,
            lineHeight = 60.sp,
            letterSpacing = (-0.015).em,
            fontFeatureSettings = "tnum",
        ),
        mayusculas = false,
    )

    val Display = BtRolLetra(
        nombre = "display",
        estilo = TextStyle(
            fontFamily = Fuentes.Titulos,
            fontWeight = FontWeight.ExtraBold,
            fontSize = 48.sp,
            lineHeight = 48.sp,
            letterSpacing = (-0.01).em,
        ),
        mayusculas = true,
    )

    val Hero = BtRolLetra(
        nombre = "hero",
        estilo = TextStyle(
            fontFamily = Fuentes.Titulos,
            fontWeight = FontWeight.ExtraBold,
            fontSize = 40.sp,
            lineHeight = 42.sp,
        ),
        mayusculas = true,
    )

    val Money = BtRolLetra(
        nombre = "money",
        estilo = TextStyle(
            fontFamily = Fuentes.Texto,
            fontWeight = FontWeight.Bold,
            fontSize = 40.sp,
            lineHeight = 44.sp,
            letterSpacing = (-0.01).em,
            fontFeatureSettings = "tnum",
        ),
        mayusculas = false,
    )

    val Title = BtRolLetra(
        nombre = "title",
        estilo = TextStyle(
            fontFamily = Fuentes.Titulos,
            fontWeight = FontWeight.ExtraBold,
            fontSize = 32.sp,
            lineHeight = 36.sp,
        ),
        mayusculas = false,
    )

    val Figure = BtRolLetra(
        nombre = "figure",
        estilo = TextStyle(
            fontFamily = Fuentes.Texto,
            fontWeight = FontWeight.Bold,
            fontSize = 28.sp,
            lineHeight = 32.sp,
            fontFeatureSettings = "tnum",
        ),
        mayusculas = false,
    )

    val Headline = BtRolLetra(
        nombre = "headline",
        estilo = TextStyle(
            fontFamily = Fuentes.Titulos,
            fontWeight = FontWeight.Bold,
            fontSize = 22.sp,
            lineHeight = 28.sp,
        ),
        mayusculas = false,
    )

    val Subhead = BtRolLetra(
        nombre = "subhead",
        estilo = TextStyle(
            fontFamily = Fuentes.Texto,
            fontWeight = FontWeight.SemiBold,
            fontSize = 20.sp,
            lineHeight = 24.sp,
        ),
        mayusculas = false,
    )

    val Body = BtRolLetra(
        nombre = "body",
        estilo = TextStyle(
            fontFamily = Fuentes.Texto,
            fontWeight = FontWeight.Normal,
            fontSize = 16.sp,
            lineHeight = 24.sp,
        ),
        mayusculas = false,
    )

    val BodyStrong = BtRolLetra(
        nombre = "bodyStrong",
        estilo = TextStyle(
            fontFamily = Fuentes.Texto,
            fontWeight = FontWeight.SemiBold,
            fontSize = 16.sp,
            lineHeight = 22.sp,
        ),
        mayusculas = false,
    )

    val Callout = BtRolLetra(
        nombre = "callout",
        estilo = TextStyle(
            fontFamily = Fuentes.Texto,
            fontWeight = FontWeight.Normal,
            fontSize = 14.sp,
            lineHeight = 20.sp,
        ),
        mayusculas = false,
    )

    val Caption = BtRolLetra(
        nombre = "caption",
        estilo = TextStyle(
            fontFamily = Fuentes.Texto,
            fontWeight = FontWeight.Medium,
            fontSize = 12.sp,
            lineHeight = 16.sp,
            letterSpacing = (0.02).em,
        ),
        mayusculas = false,
    )

    val Overline = BtRolLetra(
        nombre = "overline",
        estilo = TextStyle(
            fontFamily = Fuentes.Texto,
            fontWeight = FontWeight.SemiBold,
            fontSize = 12.sp,
            lineHeight = 16.sp,
            letterSpacing = (0.08).em,
        ),
        mayusculas = true,
    )

    /**
     * Taquilla y Puerta: +2 a estos roles y nada menor de 14. La excepción única de cifra: el cambio
     * de la pantalla de éxito va a 72.
     */
    const val QuioscoDelta = 2
    const val QuioscoMinimo = 14
    const val QuioscoCambioExito = 72
    val QuioscoRoles: Set<String> = setOf("body", "bodyStrong", "callout", "caption")

    /**
     * Las pantallas se prueban a estas escalas del tamaño de letra del sistema (hasta 200 %).
     */
    val EscalasDeSistema: List<Float> = listOf(1f, 1.3f, 2f)
}

/**
 * Rejilla de 4. Ritmo vertical: sección 32 > grupo 24 > elemento 12 > en línea 8. Margen lateral
 * 16 (formularios 24).
 */
object BtEspacio {
    val S0 = 0.dp
    val S1 = 4.dp
    val S2 = 8.dp
    val S3 = 12.dp
    val S4 = 16.dp
    val S5 = 20.dp
    val S6 = 24.dp
    val S7 = 32.dp
    val S8 = 40.dp
    val S9 = 48.dp
    val S10 = 64.dp
    val Margen = 16.dp
    val MargenForma = 24.dp
    val Seccion = 32.dp
    val Grupo = 24.dp
    val Elemento = 12.dp
    val EnLinea = 8.dp
}

/**
 * 8 insignia · 12 miniatura y campo · 16 tarjeta y cartel · 24 héroe y KPI · 28 hoja inferior y
 * pase del boleto · pill (999) botones, chips, buscador. Los cinco primeros son los acordados; xl
 * = 28 sale de SISTEMA-V2 §3.3.
 */
object BtRadio {
    val Xs = 8.dp
    val Sm = 12.dp
    val Md = 16.dp
    val Lg = 24.dp
    val Xl = 28.dp
    val Pill = 999.dp
}

/**
 * Alturas y zonas táctiles. Nada tocable de menos de 48. Quiosco = Taquilla y Puerta.
 */
object BtTamano {
    val TactilMinimo = 48.dp
    val Boton = 52.dp
    val BotonQuiosco = 64.dp
    val Chip = 40.dp
    val Campo = 56.dp
    val Fila = 56.dp
    val Buscador = 48.dp
    val BarraPestanas = 56.dp
    val PildoraPestanaAncho = 56.dp
    val PildoraPestanaAlto = 32.dp
    val AsaHojaAncho = 36.dp
    val AsaHojaAlto = 4.dp
    val IconoMeta = 16.dp
    val IconoFila = 20.dp
    val IconoAccion = 24.dp
    val IconoVacio = 48.dp
}

/**
 * Duraciones en ms; curvas cúbicas [x1, y1, x2, y2]; resorte para hojas y pulgares. Presionar =
 * escala 0.97. 'Reducir movimiento' lo vuelve un fundido de 100 ms.
 */
object BtMov {
    /** Duraciones en milisegundos. */
    const val Press = 80
    const val Fast = 150
    const val Base = 240
    const val Slow = 360
    const val Reducido = 100

    val CurvaStandard: Easing = CubicBezierEasing(0.2f, 0f, 0f, 1f)
    val CurvaEnter: Easing = CubicBezierEasing(0f, 0f, 0f, 1f)
    val CurvaExit: Easing = CubicBezierEasing(0.3f, 0f, 1f, 1f)

    const val PresionEscala = 0.97f
    const val ResorteAmortiguamiento = 0.82f
    const val ResorteRigidez = 380f

    /** El resorte de hojas, pulgares de segmentado y selección. */
    fun <T> resorteUi(): SpringSpec<T> = spring(dampingRatio = ResorteAmortiguamiento, stiffness = ResorteRigidez)
}
