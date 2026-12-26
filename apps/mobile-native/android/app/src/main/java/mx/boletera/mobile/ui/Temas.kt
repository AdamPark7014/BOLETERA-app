package mx.boletera.mobile.ui

import android.app.Activity
import android.content.Context
import android.content.ContextWrapper
import android.graphics.drawable.ColorDrawable
import android.os.Build
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.ColorScheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.text.font.FontWeight
import androidx.core.view.WindowCompat
import mx.boletera.mobile.data.Perfil
import mx.boletera.mobile.ui.comun.Apariencia
import mx.boletera.mobile.ui.comun.ConVentana

/**
 * Black Ticket v2: una sola marca. Ya no hay «pieles por perfil»: los cinco perfiles comparten Noche (por omisión) y
 * Marfil (SISTEMA-V2 §2). `Piel` queda como la vista de los colores del tema para las pantallas que ya la usaban;
 * sus valores salen de `BtTemas` (generado de `bt-mobile.tokens.json`), no de colores escritos a mano.
 *
 * Lo único que cambia de un perfil a otro es el matiz del anillo del avatar y de la serie 1 de las gráficas
 * (`BtPerfiles`). La Puerta es quiosco: siempre Noche. La Taquilla arranca en Marfil y admite elegir otra apariencia.
 */
data class Piel(
    val fondo: Color,
    val superficie: Color,
    val borde: Color,
    val tinta: Color,
    val tintaSuave: Color,
    val acento: Color,
    val sobreAcento: Color,
    val destacado: Color,
    val sobreDestacado: Color,
    val exito: Color,
    val aviso: Color,
    val peligro: Color,
    val oscura: Boolean,
)

object Pieles {
    private fun de(c: BtColores) = Piel(
        fondo = c.canvas,
        superficie = c.surface2,
        borde = c.line,
        tinta = c.text1,
        tintaSuave = c.text2,
        // Acento: oro como relleno o texto que se lea sobre el fondo del tema (en Marfil, el «gold-ink»).
        acento = if (c.oscuro) c.gold else c.goldText,
        sobreAcento = if (c.oscuro) c.onGold else c.surface2,
        // Tarjeta «héroe»: levantada en Noche, tinta profunda en Marfil.
        destacado = if (c.oscuro) c.surface3 else c.text1,
        sobreDestacado = if (c.oscuro) c.text1 else c.canvas,
        exito = c.success,
        aviso = c.warn,
        peligro = c.danger,
        oscura = c.oscuro,
    )

    val Noche = de(BtTemas.Noche)
    val Marfil = de(BtTemas.Marfil)

    // Nombres de antes: la misma marca para todos.
    val Comprador = Noche
    val Admin = Marfil
    val AdminOscuro = Noche
    val Promotor = Marfil
    val Taquilla = Marfil
    val Puerta = Noche

    /** Piel de reposo del perfil: Noche, la marca (la Taquilla, Marfil). */
    fun de(perfil: Perfil): Piel = if (perfil == Perfil.TAQUILLA) Marfil else de(perfil, oscuro = true)

    /** Piel del perfil con la variante pedida; la Puerta (quiosco) ignora `oscuro` y siempre es Noche. */
    fun de(perfil: Perfil, oscuro: Boolean): Piel =
        if (!tieneVariantes(perfil) || oscuro) Noche else Marfil

    /** ¿Este perfil admite Marfil? Todos menos la Puerta, que siempre va en Noche. */
    fun tieneVariantes(perfil: Perfil): Boolean = perfil != Perfil.PUERTA

    /**
     * Perfiles que arrancan en Marfil si la persona no eligió apariencia: la Taquilla (rediseño del 20-12-2026), el Admin
     * (diseño v4 del 21-12-2026: sus pantallas v4 ya son Marfil por omisión y el resto no debe verse en otro tema) y el Promotor
     * (diseño v4 del 21-12-2026; su fila «Apariencia» del Perfil dice «Clara» mientras no se elija otra cosa).
     */
    fun claroPorOmision(perfil: Perfil): Boolean = perfil == Perfil.TAQUILLA || perfil == Perfil.ADMIN || perfil == Perfil.PROMOTOR

    /**
     * Perfiles que, sin apariencia elegida a mano, siguen la del teléfono («Automática»): el Comprador, como dice la fila «Apariencia»
     * de la maqueta del Perfil (21-12-2026). Toda su ruta (ficha, Elegir lugares, Boletos…) lee esta misma regla: una sola piel.
     */
    fun automaticoPorOmision(perfil: Perfil): Boolean = perfil == Perfil.COMPRADOR
}

val LocalPiel = staticCompositionLocalOf { Pieles.Comprador }

/** ¿El perfil en pantalla sigue la apariencia del teléfono mientras la persona no elija otra? (el Comprador). Lo lee `V4.oscuro()`. */
val LocalAutomaticoPorOmision = staticCompositionLocalOf { false }

/**
 * Envuelve una interfaz de perfil con su piel, un esquema Material coherente y la letra de la marca.
 * Además deja la ventana lista para dibujar de borde a borde: fondo del color de la piel, y los
 * íconos de la barra de estado y de navegación claros u oscuros según el fondo de la piel.
 */
@Composable
fun TemaDePerfil(perfil: Perfil, content: @Composable () -> Unit) {
    val automatico = Pieles.automaticoPorOmision(perfil)
    val oscuro = !Pieles.tieneVariantes(perfil) ||
        Apariencia.resolverOscuro(isSystemInDarkTheme(), claroPorOmision = Pieles.claroPorOmision(perfil), automaticoPorOmision = automatico)
    val colores = BtTemas.de(oscuro)
    val p = Pieles.de(perfil, oscuro)
    // El tema vivo para `Marca.*` (estado de Compose: al cambiar, las pantallas se recomponen).
    if (Bt.colores !== colores) Bt.colores = colores
    val vista = LocalView.current
    if (!vista.isInEditMode) {
        SideEffect {
            val ventana = vista.context.buscarActividad()?.window ?: return@SideEffect
            ventana.setBackgroundDrawable(ColorDrawable(p.fondo.toArgb()))
            if (Build.VERSION.SDK_INT >= 29) ventana.isNavigationBarContrastEnforced = false
        }
        // Los íconos de las barras, solo al entrar o al cambiar el tema. En cada recomposición le quitaba el blanco a la pantalla que
        // abre con una foto oscura (la portada de Inicio): la hora salía negra sobre la foto.
        androidx.compose.runtime.DisposableEffect(vista, p.oscura) {
            vista.context.buscarActividad()?.window?.let { ventana ->
                val control = WindowCompat.getInsetsController(ventana, vista)
                control.isAppearanceLightStatusBars = !p.oscura
                control.isAppearanceLightNavigationBars = !p.oscura
            }
            onDispose { }
        }
    }
    CompositionLocalProvider(LocalPiel provides p, LocalBt provides colores, LocalAutomaticoPorOmision provides automatico) {
        MaterialTheme(colorScheme = esquemaMaterial(colores), typography = TipografiaMarca) {
            // Regla única de tamaño de ventana: en tableta agranda letra y objetivos (ver `comun/Ventana.kt`).
            ConVentana {
                Surface(modifier = Modifier.fillMaxSize(), color = p.fondo, contentColor = p.tinta, content = content)
            }
        }
    }
}

/** Los colores del tema vivo para las pantallas nuevas (`LocalBt.current.text1`, `.gold`…). */
val LocalBt = staticCompositionLocalOf { BtTemas.Noche }

/** Esquema Material 3 armado solo con tokens: el botón principal, los campos y las hojas heredan Noche o Marfil. */
fun esquemaMaterial(c: BtColores): ColorScheme {
    val primario = if (c.oscuro) c.gold else c.text1
    val sobrePrimario = if (c.oscuro) c.onGold else c.goldSoft
    return if (c.oscuro) {
        darkColorScheme(
            primary = primario, onPrimary = sobrePrimario, secondary = c.goldSoft, onSecondary = c.onGold,
            background = c.canvas, onBackground = c.text1, surface = c.surface2, onSurface = c.text1,
            surfaceVariant = c.surface3, onSurfaceVariant = c.text2, outline = c.controlLine, outlineVariant = c.line,
            error = c.danger, onError = c.canvas, scrim = c.scrim,
            surfaceContainerLowest = c.canvas, surfaceContainerLow = c.surface1, surfaceContainer = c.surface2,
            surfaceContainerHigh = c.surface3, surfaceContainerHighest = c.surface4,
        )
    } else {
        lightColorScheme(
            primary = primario, onPrimary = sobrePrimario, secondary = c.goldText, onSecondary = c.surface2,
            background = c.canvas, onBackground = c.text1, surface = c.surface2, onSurface = c.text1,
            surfaceVariant = c.surface3, onSurfaceVariant = c.text2, outline = c.controlLine, outlineVariant = c.line,
            error = c.danger, onError = c.surface2, scrim = c.scrim,
            surfaceContainerLowest = c.surface2, surfaceContainerLow = c.canvas, surfaceContainer = c.surface2,
            surfaceContainerHigh = c.surface3, surfaceContainerHighest = c.surface4,
        )
    }
}

/**
 * Íconos de la barra de estado en claro mientras `activo`: sirve cuando debajo hay una foto oscura a sangre (héroe, cartel) aunque
 * el tema sea Marfil, que de por sí los pone oscuros. Al dejar de estar activo, o al salir, vuelven a los del tema.
 */
@Composable
fun IconosDeEstadoClaros(activo: Boolean) {
    val vista = LocalView.current
    if (vista.isInEditMode) return
    val oscuro = Bt.colores.oscuro
    SideEffect {
        val ventana = vista.context.buscarActividad()?.window ?: return@SideEffect
        WindowCompat.getInsetsController(ventana, vista).isAppearanceLightStatusBars = if (activo) false else !oscuro
    }
    androidx.compose.runtime.DisposableEffect(oscuro) {
        onDispose {
            val ventana = vista.context.buscarActividad()?.window ?: return@onDispose
            WindowCompat.getInsetsController(ventana, vista).isAppearanceLightStatusBars = !oscuro
        }
    }
}

private fun Context.buscarActividad(): Activity? {
    var c: Context? = this
    while (c is ContextWrapper) {
        if (c is Activity) return c
        c = c.baseContext
    }
    return null
}

/**
 * Tipografía de Material con los roles de `BtLetra` (SISTEMA-V2 §3.1): títulos en Archivo condensado, texto y cifras en
 * Archivo. Regular y SemiBold para el texto; Bold solo en cifras.
 */
val TipografiaMarca: Typography = Typography(
    displayLarge = BtLetra.Display.estilo,
    displayMedium = BtLetra.Hero.estilo,
    displaySmall = BtLetra.Title.estilo,
    headlineLarge = BtLetra.Title.estilo,
    headlineMedium = BtLetra.Headline.estilo,
    headlineSmall = BtLetra.Headline.estilo,
    titleLarge = BtLetra.Headline.estilo,
    titleMedium = BtLetra.BodyStrong.estilo,
    titleSmall = BtLetra.Callout.estilo.copy(fontWeight = FontWeight.SemiBold),
    bodyLarge = BtLetra.Body.estilo,
    bodyMedium = BtLetra.Callout.estilo,
    bodySmall = BtLetra.Caption.estilo.copy(fontWeight = FontWeight.Normal),
    labelLarge = BtLetra.Callout.estilo.copy(fontWeight = FontWeight.SemiBold),
    labelMedium = BtLetra.Caption.estilo,
    labelSmall = BtLetra.Caption.estilo,
)
