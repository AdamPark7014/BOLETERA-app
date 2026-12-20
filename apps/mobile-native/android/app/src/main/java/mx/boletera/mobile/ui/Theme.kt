package mx.boletera.mobile.ui

import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.graphics.Color

/**
 * El tema vivo de la app (Noche o Marfil), como estado de Compose: lo escribe `TemaDePerfil` y lo lee `Marca`.
 * Así cualquier pantalla que todavía pinte con `Marca.*` cambia de Noche a Marfil sin tocarla. Las pantallas nuevas leen
 * `LocalBt.current` (misma fuente: `BtTokens.kt`, generado de `bt-mobile.tokens.json`).
 */
object Bt {
    var colores: BtColores by mutableStateOf(BtTemas.Noche)
}

/**
 * Black Ticket v2: UNA sola marca (negro profundo «Noche» y marfil «Marfil», con el oro champaña como único color de
 * acción). Los nombres de `Marca` son los de siempre; los valores salen del tema vivo. El oro de fondo y de filete es `Dorado`;
 * el oro como TEXTO es `DoradoSuave` (en Marfil se vuelve el «gold-ink» #7D5F33 para que se lea).
 */
object Marca {
    /** Tinta de lo que va sobre oro (y negro profundo, igual en los dos temas). */
    val Negro: Color get() = Bt.colores.onGold
    val Carbon: Color get() = Bt.colores.surface2
    val Dorado: Color get() = Bt.colores.gold
    val DoradoSuave: Color get() = Bt.colores.goldText
    val Tinta: Color get() = Bt.colores.text1
    val TintaSuave: Color get() = Bt.colores.text2
    val Papel: Color get() = Bt.colores.surface2
    val Fondo: Color get() = Bt.colores.canvas
    val Borde: Color get() = Bt.colores.line
    val Exito: Color get() = Bt.colores.success
    val Aviso: Color get() = Bt.colores.warn
    val Peligro: Color get() = Bt.colores.danger

    /** Alias para pantallas que aún usan el nombre viejo. */
    val Acento: Color get() = Dorado
    val AcentoOscuro: Color get() = DoradoSuave
}

@Composable
fun BoleteraTheme(content: @Composable () -> Unit) {
    MaterialTheme(colorScheme = esquemaMaterial(BtTemas.Noche), typography = TipografiaMarca, content = content)
}
