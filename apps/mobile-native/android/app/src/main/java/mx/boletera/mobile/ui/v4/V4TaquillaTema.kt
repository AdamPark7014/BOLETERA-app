package mx.boletera.mobile.ui.v4

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.Piel

/*
 * Puente de Taquilla y Promotor al diseño v4 (21-12-2026). Las pantallas del equipo ya se escribieron contra `Piel` (fondo,
 * superficie, tinta…). En vez de reescribir cada una, se publica una `Piel` hecha con los colores de `V4Paleta`: lo que aún no
 * tiene diseño v4 propio (hojas, formularios, Vender) queda en Marfil o Noche del sistema nuevo y no en la piel vieja.
 */

/** La piel de siempre, pero con los colores v4: Marfil por omisión y Noche si la persona eligió oscuro. */
fun pielDeV4(c: V4Colores): Piel = Piel(
    fondo = c.bg,
    superficie = c.card,
    borde = c.line2,
    tinta = c.tx,
    tintaSuave = c.tx2,
    // Acento: el champaña de la marca en Noche y su tinta bronce en Marfil (lo que se lee sobre el fondo del tema).
    acento = if (c.oscuro) c.ink else c.goldText,
    sobreAcento = if (c.oscuro) c.onInk else c.card,
    // Tarjeta «héroe»: negra con letra champaña en Marfil; levantada en Noche.
    destacado = if (c.oscuro) c.card2 else c.ink,
    sobreDestacado = if (c.oscuro) c.tx else c.onInk,
    exito = c.ok,
    aviso = c.warn,
    peligro = c.bad,
    oscura = c.oscuro,
)

/**
 * Raíz de Taquilla y Promotor: resuelve Marfil o Noche con el criterio de v4 (claro por omisión, respeta la apariencia elegida),
 * publica `LocalV4` y la `Piel` equivalente, y pinta el fondo de pantalla. Los íconos de las barras del sistema siguen al tema.
 */
@Composable
fun V4EquipoTema(content: @Composable () -> Unit) {
    V4Piel {
        val c = LocalV4.current
        V4BarrasDelSistema(oscuro = c.oscuro)
        CompositionLocalProvider(LocalPiel provides pielDeV4(c)) {
            Box(Modifier.fillMaxSize().background(c.bg)) { content() }
        }
    }
}
