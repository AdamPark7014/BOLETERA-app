package mx.boletera.mobile.ui

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import mx.boletera.mobile.data.Perfil

/**
 * Cada perfil tiene su propia piel, para que nadie confunda la app del público con
 * la del equipo (maqueta aprobada en el lienzo «un login, cuatro interfaces»):
 * comprador oscuro de cine, admin claro de datos, promotor verde, taquilla ámbar
 * con letra grande y puerta azul noche con la cámara al frente.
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
        tinta = Marca.Tinta, tintaSuave = Marca.TintaSuave, acento = Marca.Dorado, sobreAcento = Marca.Negro,
        destacado = Color(0xFF1A1A1A), sobreDestacado = Marca.Tinta,
        exito = Marca.Exito, aviso = Marca.Aviso, peligro = Marca.Peligro, oscura = true,
    )
    val Admin = Piel(
        fondo = Color(0xFFF6F3EE), superficie = Color.White, borde = Color(0xFFE8E2D8),
        tinta = Color(0xFF141414), tintaSuave = Color(0xFF5E564C), acento = Color(0xFF141414),
        sobreAcento = Marca.Dorado, destacado = Color(0xFF000000), sobreDestacado = Marca.Tinta,
        exito = Color(0xFF2F9E6B), aviso = Color(0xFFB86E0A), peligro = Color(0xFFC0392B), oscura = false,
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

    fun de(perfil: Perfil): Piel = when (perfil) {
        Perfil.COMPRADOR -> Comprador
        Perfil.ADMIN -> Admin
        Perfil.PROMOTOR -> Promotor
        Perfil.TAQUILLA -> Taquilla
        Perfil.PUERTA -> Puerta
    }
}

val LocalPiel = staticCompositionLocalOf { Pieles.Comprador }

/** Envuelve una interfaz de perfil con su piel y un esquema Material coherente. */
@Composable
fun TemaDePerfil(perfil: Perfil, content: @Composable () -> Unit) {
    val p = Pieles.de(perfil)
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
    CompositionLocalProvider(LocalPiel provides p) {
        MaterialTheme(colorScheme = esquema, typography = TipografiaMarca, content = content)
    }
}

/** Títulos de Material (display, headline y title grande) con la letra de la marca; el resto, Roboto. */
private val TipografiaMarca: androidx.compose.material3.Typography = androidx.compose.material3.Typography().let { t ->
    fun androidx.compose.ui.text.TextStyle.marca() = copy(fontFamily = Fuentes.Titulos)
    t.copy(
        displayLarge = t.displayLarge.marca(), displayMedium = t.displayMedium.marca(),
        displaySmall = t.displaySmall.marca(), headlineLarge = t.headlineLarge.marca(),
        headlineMedium = t.headlineMedium.marca(), headlineSmall = t.headlineSmall.marca(),
        titleLarge = t.titleLarge.marca(),
    )
}
