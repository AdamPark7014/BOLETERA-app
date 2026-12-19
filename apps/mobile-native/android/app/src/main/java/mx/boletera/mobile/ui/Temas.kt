package mx.boletera.mobile.ui

import android.app.Activity
import android.content.Context
import android.content.ContextWrapper
import android.graphics.drawable.ColorDrawable
import android.os.Build
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.fillMaxSize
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
import androidx.compose.ui.unit.sp
import androidx.core.view.WindowCompat
import mx.boletera.mobile.data.Perfil
import mx.boletera.mobile.ui.comun.Apariencia
import mx.boletera.mobile.ui.comun.ConVentana
import mx.boletera.mobile.ui.comun.Tipo

/**
 * Cada perfil tiene su propia piel, para que nadie confunda la app del público con
 * la del equipo (maqueta aprobada en el lienzo «un login, cuatro interfaces»):
 * comprador oscuro de cine, admin claro de datos, promotor verde, taquilla ámbar
 * con letra grande y puerta azul noche con la cámara al frente.
 *
 * Solo el Admin trae las dos variantes (claro y oscuro); las demás son fijas por diseño.
 * El usuario escoge Automática / Clara / Oscura en Perfil (`Apariencia`); ver `Pieles.tieneVariantes`.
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
    val Comprador = Piel(
        fondo = Marca.Fondo, superficie = Color(0xFF141414), borde = Marca.Borde,
        // Acento en dorado vivo (el de la maqueta): con el dorado apagado los botones parecían deshabilitados (r2 A-m1).
        tinta = Marca.Tinta, tintaSuave = Marca.TintaSuave, acento = Marca.DoradoSuave, sobreAcento = Marca.Negro,
        destacado = Color(0xFF1A1A1A), sobreDestacado = Marca.Tinta,
        exito = Marca.Exito, aviso = Marca.Aviso, peligro = Marca.Peligro, oscura = true,
    )
    val Admin = Piel(
        fondo = Color(0xFFF6F3EE), superficie = Color.White, borde = Color(0xFFE8E2D8),
        tinta = Color(0xFF141414), tintaSuave = Color(0xFF5E564C), acento = Color(0xFF141414),
        sobreAcento = Marca.Dorado, destacado = Color(0xFF000000), sobreDestacado = Marca.Tinta,
        exito = Color(0xFF2F9E6B), aviso = Color(0xFFB86E0A), peligro = Color(0xFFC0392B), oscura = false,
    )
    /**
     * Admin de noche: fondo #121210 y tinta clara. El dorado pasa a ser el acento (en claro es
     * negro con letra dorada) para que botones y enlaces sigan leyéndose; las tarjetas «destacadas»
     * se levantan un poco sobre el fondo en vez de hundirse en negro puro.
     */
    val AdminOscuro = Piel(
        fondo = Color(0xFF121210), superficie = Color(0xFF1C1B18), borde = Color(0xFF2E2C27),
        tinta = Color(0xFFF2EEE6), tintaSuave = Color(0xFFB3AB9D), acento = Color(0xFFC4A882),
        sobreAcento = Color(0xFF141414), destacado = Color(0xFF2A2721), sobreDestacado = Color(0xFFF5F2EB),
        exito = Color(0xFF5FD39B), aviso = Color(0xFFE6A94A), peligro = Color(0xFFF28B82), oscura = true,
    )
    val Promotor = Piel(
        fondo = Color(0xFFF3F6F2), superficie = Color.White, borde = Color(0xFFDDE6DF),
        tinta = Color(0xFF14201A), tintaSuave = Color(0xFF4F5D55), acento = Color(0xFF1E7A55),
        sobreAcento = Color.White, destacado = Color(0xFF0F3D2B), sobreDestacado = Color(0xFFEAF5EE),
        exito = Color(0xFF1E7A55), aviso = Color(0xFFB4791A), peligro = Color(0xFFC0392B), oscura = false,
    )
    val Taquilla = Piel(
        fondo = Color(0xFF16130F), superficie = Color(0xFF221D16), borde = Color(0xFF3A3226),
        tinta = Color(0xFFFBF6EE), tintaSuave = Color(0xFFD9CDBB), acento = Color(0xFFF2B54A),
        sobreAcento = Color(0xFF1A1205), destacado = Color(0xFF3A2C14), sobreDestacado = Color(0xFFFBF6EE),
        exito = Color(0xFF8EE3B5), aviso = Color(0xFFFFD58A), peligro = Color(0xFFFF8A80), oscura = true,
    )
    val Puerta = Piel(
        fondo = Color(0xFF0B0F14), superficie = Color(0xFF151C24), borde = Color(0xFF1C242E),
        tinta = Color.White, tintaSuave = Color(0xFFC8D2DE), acento = Color(0xFF4ADE80),
        sobreAcento = Color(0xFF0B0F14), destacado = Color(0xFF15803D), sobreDestacado = Color.White,
        exito = Color(0xFF15803D), aviso = Color(0xFFB45309), peligro = Color(0xFFB91C1C), oscura = true,
    )

    /** Piel de reposo del perfil (la clara, para el Admin). */
    fun de(perfil: Perfil): Piel = de(perfil, oscuro = false)

    /** Piel del perfil con la variante pedida; los perfiles de una sola piel ignoran `oscuro`. */
    fun de(perfil: Perfil, oscuro: Boolean): Piel = when (perfil) {
        Perfil.COMPRADOR -> Comprador
        Perfil.ADMIN -> if (oscuro) AdminOscuro else Admin
        Perfil.PROMOTOR -> Promotor
        Perfil.TAQUILLA -> Taquilla
        Perfil.PUERTA -> Puerta
    }

    /** ¿Este perfil tiene piel clara y oscura? Solo entonces el selector de Apariencia cambia algo. */
    fun tieneVariantes(perfil: Perfil): Boolean = perfil == Perfil.ADMIN
}

val LocalPiel = staticCompositionLocalOf { Pieles.Comprador }

/**
 * Envuelve una interfaz de perfil con su piel, un esquema Material coherente y la letra de la marca.
 * Además deja la ventana lista para dibujar de borde a borde: fondo del color de la piel, y los
 * íconos de la barra de estado y de navegación claros u oscuros según el fondo de la piel.
 */
@Composable
fun TemaDePerfil(perfil: Perfil, content: @Composable () -> Unit) {
    val oscuro = Apariencia.resolverOscuro(isSystemInDarkTheme())
    val p = Pieles.de(perfil, oscuro)
    val esquema = if (p.oscura) {
        darkColorScheme(
            primary = p.acento, onPrimary = p.sobreAcento, background = p.fondo, surface = p.superficie,
            onBackground = p.tinta, onSurface = p.tinta, outline = p.borde, error = p.peligro,
            surfaceVariant = p.superficie, onSurfaceVariant = p.tintaSuave,
        )
    } else {
        lightColorScheme(
            primary = p.acento, onPrimary = p.sobreAcento, background = p.fondo, surface = p.superficie,
            onBackground = p.tinta, onSurface = p.tinta, outline = p.borde, error = p.peligro,
            surfaceVariant = p.fondo, onSurfaceVariant = p.tintaSuave,
        )
    }
    val vista = LocalView.current
    if (!vista.isInEditMode) {
        SideEffect {
            val ventana = vista.context.buscarActividad()?.window ?: return@SideEffect
            ventana.setBackgroundDrawable(ColorDrawable(p.fondo.toArgb()))
            val control = WindowCompat.getInsetsController(ventana, vista)
            control.isAppearanceLightStatusBars = !p.oscura
            control.isAppearanceLightNavigationBars = !p.oscura
            if (Build.VERSION.SDK_INT >= 29) ventana.isNavigationBarContrastEnforced = false
        }
    }
    CompositionLocalProvider(LocalPiel provides p) {
        MaterialTheme(colorScheme = esquema, typography = TipografiaMarca) {
            // Regla única de tamaño de ventana: en tableta agranda letra y objetivos (ver `comun/Ventana.kt`).
            ConVentana {
                Surface(modifier = Modifier.fillMaxSize(), color = p.fondo, contentColor = p.tinta, content = content)
            }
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
 * Tipografía de Material con la escala de siete tamaños de la app (ver `ui/comun/Escala.kt`):
 * display, headline y title grande con la letra de títulos (Archivo condensado); body, label y
 * title medio y chico con Archivo a ancho normal.
 */
val TipografiaMarca: Typography = Typography(
    displayLarge = Tipo.Display,
    displayMedium = Tipo.Titulo,
    displaySmall = Tipo.Titulo,
    headlineLarge = Tipo.Titulo,
    headlineMedium = Tipo.Titulo,
    headlineSmall = Tipo.Titulo.copy(fontSize = 24.sp, lineHeight = 28.sp),
    titleLarge = Tipo.Titulo.copy(fontSize = 20.sp, lineHeight = 24.sp),
    titleMedium = Tipo.Cuerpo.copy(fontWeight = androidx.compose.ui.text.font.FontWeight.SemiBold),
    titleSmall = Tipo.Secundario.copy(fontWeight = androidx.compose.ui.text.font.FontWeight.Medium),
    bodyLarge = Tipo.Cuerpo,
    bodyMedium = Tipo.Secundario,
    bodySmall = Tipo.Etiqueta.copy(fontWeight = androidx.compose.ui.text.font.FontWeight.Normal),
    labelLarge = Tipo.Secundario.copy(fontWeight = androidx.compose.ui.text.font.FontWeight.Medium),
    labelMedium = Tipo.Etiqueta,
    labelSmall = Tipo.Etiqueta,
)
