package mx.boletera.mobile.ui.comun

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import mx.boletera.mobile.ui.LocalPiel

/*
 * Regla ÚNICA de tamaño de ventana para los cinco perfiles (ronda 6 del capataz: «tabletas que no sean un teléfono
 * estirado», COMP-A4-06, ADM-A4-09, PR-A4-09, PU-A4-16, TQ-A4-*).
 *
 * Es el WindowSizeClass de Material hecho a mano (sin otra dependencia, para probarlo en la JVM) más tres decisiones que
 * antes se tomaban pantalla por pantalla:
 *
 *  1. ¿Es tableta? El lado MENOR mide 600 dp o más. Un teléfono acostado (844 × 390) no lo es aunque pase los 600 de ancho.
 *  2. En tableta la LETRA crece 15 % de un golpe (`ESCALA_LETRA_TABLETA`): la misma letra de 12–14 sp que se lee bien a
 *     30 cm se pierde a 60 cm. Solo la letra, no la densidad: así todas las decisiones por dp (riel desde 600, dos paneles
 *     desde 700, columnas) siguen midiendo la pantalla real. Quien ya subió la letra del sistema (1.3 o más) conserva la
 *     suya. Se aplica una vez, en `ConVentana` (raíz del tema).
 *  3. ¿Dos paneles o una columna centrada? Dos paneles solo si es tableta ACOSTADA con ancho de sobra; en tableta vertical,
 *     una columna centrada de lectura (`COLUMNA_LECTURA_DP`) y no una pantalla de teléfono estirada.
 */

enum class ClaseVentana { Compacta, Media, Expandida }

/** Medidas de la ventana en dp de la pantalla y la letra del sistema (la que eligió la persona, sin la de tableta). */
data class Ventana(
    val anchoDp: Int,
    val altoDp: Int,
    val menorLadoDp: Int,
    val fontScale: Float,
    /** ¿Ya se publicó esta ventana? Evita aplicar la letra de tableta dos veces. */
    val publicada: Boolean = false,
) {
    val clase: ClaseVentana get() = ReglasVentana.clase(anchoDp)
    val esTableta: Boolean get() = ReglasVentana.esTableta(menorLadoDp)
    val apaisado: Boolean get() = anchoDp > altoDp

    /** Teléfono acostado: ancho de sobra y poco alto (844 × 390). */
    val telefonoApaisado: Boolean get() = !esTableta && apaisado
    val altoBajo: Boolean get() = altoDp < ReglasVentana.ALTO_BAJO_DP
    val letraGrande: Boolean get() = fontScale >= ReglasVentana.LETRA_GRANDE
    val dosPaneles: Boolean get() = ReglasVentana.dosPaneles(anchoDp, altoDp, menorLadoDp)

    /** La letra que de verdad se dibuja: la del sistema, con el agrandado de tableta si toca. */
    val letraEfectiva: Float get() = ReglasVentana.letraEfectiva(menorLadoDp, fontScale)
}

object ReglasVentana {
    /** Lado menor desde el cual la pantalla es de tableta (corte de Material entre Compact y Medium). */
    const val CORTE_TABLETA_DP = 600

    /** Ancho desde el cual una tableta acostada se reparte en dos paneles (Expanded de Material). */
    const val ANCHO_DOS_PANELES_DP = 840

    /** Alto bajo el cual se considera «poco alto» (teléfono acostado). */
    const val ALTO_BAJO_DP = 480

    /** Letra del sistema desde la cual los renglones se reacomodan (igual que `Adaptable.LETRA_GRANDE`). */
    const val LETRA_GRANDE = 1.3f

    /** Agrandado de la letra en tableta: 12 sp → 13.8, 14 → 16.1, 15 → 17.3. */
    const val ESCALA_LETRA_TABLETA = 1.15f

    /** Tope del agrandado de tableta: más que esto ya es una letra «grande» y los renglones se reacomodan. */
    const val LETRA_TOPE_TABLETA = 1.3f

    /** Columna de lectura de una tableta vertical: listas y formularios no se estiran a todo el ancho. */
    const val COLUMNA_LECTURA_DP = 560

    /** Ancho del panel maestro (lista) cuando hay dos paneles. */
    const val ANCHO_MAESTRO_DP = 380

    fun esTableta(menorLadoDp: Int): Boolean = menorLadoDp >= CORTE_TABLETA_DP

    fun clase(anchoDp: Int): ClaseVentana = when {
        anchoDp >= ANCHO_DOS_PANELES_DP -> ClaseVentana.Expandida
        anchoDp >= CORTE_TABLETA_DP -> ClaseVentana.Media
        else -> ClaseVentana.Compacta
    }

    /** Dos paneles: tableta acostada con ancho de sobra. Un teléfono acostado nunca (le falta alto, no ancho). */
    fun dosPaneles(anchoDp: Int, altoDp: Int, menorLadoDp: Int): Boolean =
        esTableta(menorLadoDp) && anchoDp > altoDp && anchoDp >= ANCHO_DOS_PANELES_DP

    /**
     * La letra que se dibuja. En teléfono, la del sistema. En tableta, 15 % más (sin pasar de 1.3); si la persona ya subió
     * la letra a 1.3 o más, se respeta tal cual (no se le suma otro 15 %).
     */
    fun letraEfectiva(menorLadoDp: Int, fontScale: Float): Float = when {
        !esTableta(menorLadoDp) -> fontScale
        fontScale >= LETRA_TOPE_TABLETA -> fontScale
        else -> minOf(fontScale * ESCALA_LETRA_TABLETA, LETRA_TOPE_TABLETA)
    }

    /**
     * Ancho máximo de una columna de lectura. En teléfono no limita (devuelve el ancho entero); en tableta vertical
     * se queda en `COLUMNA_LECTURA_DP`.
     */
    fun columnaDeLectura(anchoDp: Float, esTableta: Boolean): Float =
        if (esTableta) minOf(anchoDp, COLUMNA_LECTURA_DP.toFloat()) else anchoDp
}

val LocalVentana = compositionLocalOf { Ventana(360, 800, 360, 1f) }

/** La ventana actual (dp reales, letra del sistema). */
@Composable
fun ventana(): Ventana = LocalVentana.current

/**
 * Raíz del tema: publica la `Ventana` y, en tableta, agranda la letra `ESCALA_LETRA_TABLETA` veces. Se puede llamar más
 * de una vez: el agrandado se aplica solo la primera.
 */
@Composable
fun ConVentana(content: @Composable () -> Unit) {
    val cfg = LocalConfiguration.current
    val densidad = LocalDensity.current
    if (LocalVentana.current.publicada) {
        content()
        return
    }
    val menor = minOf(cfg.screenWidthDp, cfg.screenHeightDp)
    val v = Ventana(cfg.screenWidthDp, cfg.screenHeightDp, menor, densidad.fontScale, publicada = true)
    val letra = v.letraEfectiva
    val d = if (letra == densidad.fontScale) densidad else Density(densidad.density, letra)
    CompositionLocalProvider(LocalVentana provides v, LocalDensity provides d) { content() }
}

/**
 * Contenido de una pantalla de lectura: en teléfono ocupa todo; en tableta se centra en una columna de
 * `COLUMNA_LECTURA_DP` (o el tope que se pida). Sustituye a los `widthIn(max)` sueltos.
 */
@Composable
fun ColumnaDeLectura(
    modifier: Modifier = Modifier,
    maximo: Dp = ReglasVentana.COLUMNA_LECTURA_DP.dp,
    alineacion: Alignment = Alignment.TopCenter,
    content: @Composable () -> Unit,
) {
    val tableta = ventana().esTableta
    Box(modifier.fillMaxSize(), contentAlignment = alineacion) {
        Box(if (tableta) Modifier.widthIn(max = maximo).fillMaxSize() else Modifier.fillMaxSize()) { content() }
    }
}

/**
 * Maestro y detalle lado a lado (tableta acostada). El maestro mide `anchoMaestro`; el detalle toma el resto y se
 * centra con tope. Una línea fina los separa. Solo se usa cuando `ventana().dosPaneles`.
 */
@Composable
fun DosPaneles(
    modifier: Modifier = Modifier,
    anchoMaestro: Dp = ReglasVentana.ANCHO_MAESTRO_DP.dp,
    maestro: @Composable () -> Unit,
    detalle: @Composable () -> Unit,
) {
    val piel = LocalPiel.current
    Row(modifier.fillMaxSize()) {
        Box(Modifier.width(anchoMaestro).fillMaxHeight()) { maestro() }
        Box(Modifier.width(1.dp).fillMaxHeight().background(piel.borde))
        Box(Modifier.weight(1f).fillMaxHeight()) { detalle() }
    }
}
