package mx.boletera.mobile.ui.v4

import android.app.Activity
import android.content.Context
import android.content.ContextWrapper
import android.view.Window
import androidx.compose.foundation.background
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.widthIn
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.core.view.WindowCompat
import mx.boletera.mobile.ui.Bt
import mx.boletera.mobile.ui.LocalAutomaticoPorOmision
import mx.boletera.mobile.ui.comun.Apariencia

/*
 * Diseño v4 de Black Ticket (aprobado por Adam el 21-12-2026; maqueta en apps-2026-12-20/sistema-v4).
 *
 * ALCANCE: solo lo usan las pantallas que Adam ya vio y aprobó (Inicio, Evento, Elegir lugares, marco de «Desde tu asiento»,
 * Pago, Boleto, Administración · Hoy y Taquilla · cobro). El resto de la app sigue con `BtTokens.kt`/`Marca`/`LocalBt` hasta
 * que cada pantalla se apruebe: nada de esto cambia el tema global. Un sistema aparte, con prefijo V4.
 *
 * Los colores salen de `V4Paleta` (generado de `scripts/tokens-v4.json`); aquí no se escribe ningún color a mano.
 */

/** Todos los colores de una apariencia (Marfil o Noche), con las mismas llaves. Ver `scripts/tokens-v4.json`. */
@Immutable
class V4Colores(
    val oscuro: Boolean,
    /** Fondo de pantalla. */
    val bg: Color,
    /** Segmentados, campos, huecos. */
    val bg2: Color,
    /** Tarjeta: una sola capa. */
    val card: Color,
    /** Fila hundida dentro de una tarjeta (solo si hace falta). */
    val card2: Color,
    val line: Color,
    val line2: Color,
    val scrim: Color,
    /** Títulos y cifras. */
    val tx: Color,
    /** Cuerpo secundario. */
    val tx2: Color,
    /** Metadato. */
    val tx3: Color,
    val txInv: Color,
    /** Botón principal, boleto y barra activa (negro en Marfil, champaña en Noche). */
    val ink: Color,
    val ink2: Color,
    /** Letra sobre `ink`. */
    val onInk: Color,
    /** Texto champaña legible sobre el fondo de la apariencia. */
    val goldText: Color,
    val ok: Color,
    val okBg: Color,
    val warn: Color,
    val warnBg: Color,
    val bad: Color,
    val badBg: Color,
    val info: Color,
    val infoBg: Color,
    /** Asiento ocupado en el plano. */
    val seatOff: Color,
    val glass: Color,
    val glassLine: Color,
    /** Dentro de `V4SobreColor`: el degradado con que se pinta `V4Tarjeta`, su filo y lo que más resalta en sus gráficas. */
    val tarjeta: Brush? = null,
    val filoDeTarjeta: Color? = null,
    val brillo: Color? = null,
)

/**
 * El color del evento sale de su arte: un solo número (`matiz`, 0–360) retiñe lavado, anillos, chips, sombra del cartel,
 * franja del boleto y la rampa de zonas del plano. Mismas fórmulas que `--ev-*` de `tokens.css`.
 */
@Immutable
class V4Tinte(
    val matiz: Float,
    /** Acento: anillos, enlaces, chips activos. */
    val ev: Color,
    /** Texto sobre el lavado. */
    val evInk: Color,
    /** Fondo de pantalla del evento. */
    val evWash: Color,
    /** Chips y rellenos suaves. */
    val evSoft: Color,
    /** Franja de arte, boleto. */
    val evDeep: Color,
    /** Sombra teñida de la tarjeta de arte. */
    val evGlow: Color,
    /** Rampa de zonas del plano, en ocho pasos: de lo más caro (oscuro en Marfil) a lo más barato. */
    val rampa: List<Color>,
) {
    /** Tres pasos separados de la rampa, para gráficas de pocas barras (el embudo de venta). */
    val zLuneta: Color get() = rampa[0]
    val zBaja: Color get() = rampa[2]
    val zAlta: Color get() = rampa[5]

    companion object {
        /** Saturación y luz de `--z-0` a `--z-7` de `packages/ui/src/sistema/sistema.scss` (mismos pasos en iPhone y web). */
        private val PASOS_CLAROS = listOf(
            0.64f to 0.22f, 0.62f to 0.30f, 0.61f to 0.38f, 0.59f to 0.46f, 0.55f to 0.58f, 0.53f to 0.64f, 0.49f to 0.72f, 0.46f to 0.80f,
        )
        private val PASOS_OSCUROS = listOf(
            0.86f to 0.74f, 0.80f to 0.68f, 0.72f to 0.60f, 0.66f to 0.54f, 0.58f to 0.44f, 0.52f to 0.39f, 0.46f to 0.33f, 0.40f to 0.28f,
        )

        /** Matiz de respaldo cuando el evento no trae uno ni se pudo leer de su arte: el champaña de la marca. */
        const val MATIZ_RESPALDO = 38f

        fun de(matiz: Float, oscuro: Boolean, saturacion: Float = 0.56f): V4Tinte {
            val pedido = ((matiz % 360f) + 360f) % 360f
            // Sin color del evento manda la marca: el champaña es un tono apagado. Con la saturación de un arte salía un dorado mostaza
            // que no está en la paleta (bordes, barras y chips de Crear evento, zonas sin arte).
            val marca = pedido == MATIZ_RESPALDO
            val h = if (marca) 34f else pedido
            val k = if (marca) 0.45f else 1f
            return if (oscuro) {
                V4Tinte(
                    matiz = pedido,
                    ev = Color.hsl(h, 0.78f * k, 0.66f),
                    evInk = Color.hsl(h, 0.80f * k, 0.84f),
                    evWash = Color.hsl(h, 0.42f * k, 0.075f),
                    evSoft = Color.hsl(h, 0.38f * k, 0.15f),
                    evDeep = Color.hsl(h, 0.55f * k, 0.11f),
                    evGlow = Color.hsl(h, 0.80f * k, 0.50f, 0.30f),
                    rampa = PASOS_OSCUROS.map { (s, l) -> Color.hsl(h, s * k, l) },
                )
            } else {
                V4Tinte(
                    matiz = pedido,
                    ev = Color.hsl(h, saturacion * k, 0.44f),
                    evInk = Color.hsl(h, 0.58f * k, 0.24f),
                    evWash = Color.hsl(h, 0.38f * k, 0.945f),
                    evSoft = Color.hsl(h, 0.42f * k, 0.89f),
                    evDeep = Color.hsl(h, 0.52f * k, 0.14f),
                    evGlow = Color.hsl(h, 0.70f * k, 0.46f, 0.38f),
                    rampa = PASOS_CLAROS.map { (s, l) -> Color.hsl(h, s * k, l) },
                )
            }
        }
    }
}

/** Medidas del sistema v4 (dp de un teléfono de 402 de ancho: rejilla de 4). */
object V4Dim {
    val RXs = 8.dp
    val RSm = 12.dp
    val RMd = 16.dp
    val RLg = 22.dp
    val RXl = 28.dp
    val R2xl = 36.dp

    /** Margen lateral de pantalla. */
    val Pad = 20.dp

    /** Entre secciones. */
    val GapSec = 28.dp

    /** Del título de una sección a su contenido. */
    val TituloAContenido = 12.dp

    /** Objetivo táctil (el mínimo es 44). */
    val Tap = 48.dp

    /** Alto del botón grande. */
    val Boton = 56.dp

    /** Ancho de lectura en tableta o teléfono acostado: la pantalla no se estira. */
    val AnchoLectura = 560.dp
}

/** Marfil o Noche, ya resueltos para la pantalla v4 en curso. */
val LocalV4 = staticCompositionLocalOf { V4Paleta.Marfil }

/** Tinte del evento de la pantalla en curso (champaña si no hay evento). */
val LocalV4Tinte = staticCompositionLocalOf { V4Tinte.de(V4Tinte.MATIZ_RESPALDO, false) }

object V4 {
    /**
     * Claro por omisión (Adam, 21-12-2026): si la persona no eligió la apariencia a mano, las pantallas v4 se ven en Marfil.
     * Si la eligió (Clara, Oscura o Automática), se respeta. Las pantallas que aún no son v4 siguen como estaban.
     */
    const val CLARO_POR_OMISION = true

    /** ¿Se ve oscuro ahora? Mismo criterio que el resto de la app, pero con Marfil por omisión. */
    @Composable
    fun oscuro(): Boolean {
        val automatico = LocalAutomaticoPorOmision.current
        // El Comprador sin elección sigue al teléfono (Automática); los demás perfiles v4, Marfil.
        return Apariencia.resolverOscuro(isSystemInDarkTheme(), claroPorOmision = CLARO_POR_OMISION && !automatico, automaticoPorOmision = automatico)
    }
}

/**
 * Raíz de una pantalla v4: resuelve Marfil o Noche, publica los colores y el tinte del evento, pinta el fondo de pantalla
 * y deja los íconos de las barras del sistema legibles. En tableta o teléfono acostado centra el contenido en una columna.
 *
 * `matiz`: el del arte del evento (`eventHue`); sin él, 38 (champaña). `barrasClaras`: la pantalla empieza con una foto
 * oscura a sangre (cabecera del Evento, vista desde el asiento): los íconos de estado van en claro aunque sea Marfil.
 * `fondo`: por omisión `bg`; las pantallas con lavado del evento pasan `evWash`.
 */
@Composable
fun V4Tema(
    modifier: Modifier = Modifier,
    matiz: Float? = null,
    barrasClaras: Boolean = false,
    conLavado: Boolean = false,
    columna: Boolean = true,
    /** Ancho máximo de la columna (con `columna`); en tableta las pantallas del comprador piden 704 dp (`v4AnchoDeLectura()`). */
    ancho: Dp = V4Dim.AnchoLectura,
    content: @Composable () -> Unit,
) {
    val oscuro = V4.oscuro()
    val colores = if (oscuro) V4Paleta.Noche else V4Paleta.Marfil
    val tinte = remember(matiz, oscuro) { V4Tinte.de(matiz ?: V4Tinte.MATIZ_RESPALDO, oscuro) }
    V4BarrasDelSistema(oscuro = oscuro, iconosClaros = barrasClaras)
    CompositionLocalProvider(LocalV4 provides colores, LocalV4Tinte provides tinte) {
        // Con el tinte de un evento manda el evento; si no, el baño del módulo en el que se está.
        val fondo = if (conLavado) Modifier.background(tinte.evWash)
        else if (matiz != null) Modifier.background(colores.bg)
        else Modifier.v4FondoDeModulo(colores.bg)
        Box(
            modifier.fillMaxSize().then(fondo),
            contentAlignment = Alignment.TopCenter,
        ) {
            if (columna) {
                Box(Modifier.widthIn(max = ancho).fillMaxSize()) { content() }
            } else {
                content()
            }
        }
    }
}

/**
 * Solo la piel (colores y tinte), sin fondo ni columna: para piezas que viven fuera de una pantalla v4, como la barra inferior del
 * shell del comprador. `V4Tema` hace lo mismo y además pinta el fondo de la pantalla.
 */
@Composable
fun V4Piel(matiz: Float? = null, content: @Composable () -> Unit) {
    val oscuro = V4.oscuro()
    val colores = if (oscuro) V4Paleta.Noche else V4Paleta.Marfil
    val tinte = remember(matiz, oscuro) { V4Tinte.de(matiz ?: V4Tinte.MATIZ_RESPALDO, oscuro) }
    CompositionLocalProvider(LocalV4 provides colores, LocalV4Tinte provides tinte, content = content)
}

/**
 * Íconos de la barra de estado y de navegación según la apariencia v4 (oscuros sobre Marfil, claros sobre Noche), o claros si
 * la pantalla abre con una foto oscura. Al salir de la pantalla v4 se devuelven los de la apariencia general de la app.
 */
@Composable
fun V4BarrasDelSistema(oscuro: Boolean, iconosClaros: Boolean = false) {
    val vista = LocalView.current
    if (vista.isInEditMode) return
    val appOscura by rememberUpdatedState(Bt.colores.oscuro)
    val mia = remember { BarrasPedidas() }
    fun aplicar() {
        val ventana = vista.context.actividad()?.window ?: return
        val control = WindowCompat.getInsetsController(ventana, vista)
        // Manda la última pantalla que entró; sin ninguna, la apariencia general.
        val manda = barrasPedidas.lastOrNull { it.ventana === ventana }
        control.isAppearanceLightStatusBars = manda?.estadoOscuro ?: !appOscura
        control.isAppearanceLightNavigationBars = manda?.navegacionOscura ?: !appOscura
    }
    DisposableEffect(vista) {
        mia.ventana = vista.context.actividad()?.window
        barrasPedidas += mia
        onDispose {
            barrasPedidas -= mia
            aplicar()
            mia.ventana = null
        }
    }
    SideEffect {
        mia.estadoOscuro = !(oscuro || iconosClaros)
        mia.navegacionOscura = !oscuro
        aplicar()
    }
}

/**
 * Lo que pide cada pantalla v4 a la vista, en el orden en que entraron. En un cambio de pantalla la que sale se quita después de que
 * la nueva ya fijó sus íconos: si restaurara los generales, la hora quedaría negra sobre la foto de Inicio. Solo se toca en el hilo
 * principal.
 */
private class BarrasPedidas {
    var ventana: Window? = null
    var estadoOscuro: Boolean = true
    var navegacionOscura: Boolean = true
}

private val barrasPedidas = mutableListOf<BarrasPedidas>()

private fun Context.actividad(): Activity? {
    var c: Context? = this
    while (c is ContextWrapper) {
        if (c is Activity) return c
        c = c.baseContext
    }
    return null
}

/**
 * Sombra de tarjeta: tres niveles (1 reposo, 2 tarjeta de arte o barra flotante, 3 hoja). En Noche no hay sombra, solo el filo
 * de 1 px que ya lleva cada pieza.
 */
@Composable
fun Modifier.v4Sombra(nivel: Int, forma: Shape): Modifier {
    if (LocalV4.current.oscuro) return this
    val elevacion = when (nivel) {
        1 -> 3.dp
        2 -> 10.dp
        else -> 18.dp
    }
    return this.shadow(
        elevation = elevacion,
        shape = forma,
        clip = false,
        ambientColor = Color.Black.copy(alpha = 0.08f),
        spotColor = Color.Black.copy(alpha = 0.16f),
    )
}
