package mx.boletera.mobile.ui.comprador

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.displayCutout
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import mx.boletera.mobile.ui.comun.Esp

/*
 * Diseño que se adapta al ancho de la pantalla (ronda 2 del capataz, G-07 y G-10).
 *
 * La decisión se toma por el ANCHO en dp, no por la orientación: un teléfono vertical (menos de 600 dp)
 * lleva una columna y barra abajo; una tableta vertical (600 dp o más) lleva riel a la izquierda,
 * rejilla de 2 o 3 columnas y contenido centrado con tope; un teléfono horizontal ya pasa los 600 dp y
 * se comporta igual que una tableta chica. Los cortes son los de `WindowSizeClass` de Material
 * (Compact menos de 600, Medium de 600 a 839, Expanded de 840 en adelante); aquí se calculan a mano
 * para no sumar otra dependencia, y así se pueden probar en la JVM sin emulador.
 */

enum class ClaseAncho { Compacta, Media, Expandida }

object Adaptable {
    /** Desde aquí hay riel y rejilla (corte de Material entre Compact y Medium). */
    const val CORTE_MEDIA = 600f

    /** Desde aquí es «Expanded» de Material. */
    const val CORTE_EXPANDIDA = 840f

    /** El teléfono horizontal más chico que todavía se reparte en dos paneles. */
    const val ANCHO_MIN_DOS_PANELES = 560f

    /** Tope del contenido de pantallas con listas: con más ancho se centra y los lados quedan vacíos. */
    val AnchoContenido: Dp = 1040.dp

    /** Tope de los formularios (Entrar, Crear cuenta, Pago): un campo de 1000 dp no se lee. */
    val AnchoForma: Dp = 640.dp

    /** Tope de Entrar y Crear cuenta en tableta vertical: un panel centrado con el botón pegado a los campos. */
    val AnchoFormaTableta: Dp = 520.dp

    /** Tope de la columna de un formulario cuando va al lado de la marca (dos paneles). */
    val AnchoFormaPanel: Dp = 480.dp

    /** Un solo margen lateral para todas las pantallas del comprador. */
    val Margen: Dp = Esp.Margen

    /** Letra de este tamaño o más: los botones y filas se reacomodan en vez de cortar el texto. */
    const val LETRA_GRANDE = 1.3f

    fun claseAncho(anchoDp: Float): ClaseAncho = when {
        anchoDp >= CORTE_EXPANDIDA -> ClaseAncho.Expandida
        anchoDp >= CORTE_MEDIA -> ClaseAncho.Media
        else -> ClaseAncho.Compacta
    }

    /** Columnas de una lista o rejilla según el ancho que tiene el panel donde va: 1, 2 o 3. */
    fun columnasLista(anchoDp: Float): Int = when {
        anchoDp >= 900f -> 3
        anchoDp >= CORTE_MEDIA -> 2
        else -> 1
    }

    /** Dos paneles (hero a un lado, listas al otro): solo apaisado y con ancho de sobra. */
    fun dosPaneles(anchoDp: Float, altoDp: Float): Boolean = anchoDp > altoDp && anchoDp >= ANCHO_MIN_DOS_PANELES

    /**
     * Navegación en riel (a la izquierda) o barra (abajo). Riel con 600 dp o más en cualquier
     * orientación, y también en teléfono apaisado aunque no llegue a 600.
     */
    fun usaRiel(anchoDp: Float, altoDp: Float): Boolean = anchoDp >= CORTE_MEDIA || anchoDp > altoDp

    /**
     * ¿El botón principal de un formulario (Entrar, Continuar) va FIJO abajo o fluye con los campos?
     * Fijo si, descontadas las barras del sistema y la barra de acción (que crece con la letra), todavía caben unos
     * 240 dp de campos (más con letra grande): casi dos campos con su ayuda. Si no, fluye con el contenido y se desplaza con él, para que nada
     * quede escondido tras una barra (capataz r3, C-01 y C-04). Se decide por el alto de la PANTALLA y no por el espacio
     * que deja el teclado: así el botón no salta al abrirlo.
     */
    fun botonDeFormularioFijo(altoPantallaDp: Float, fontScale: Float, conEnlace: Boolean): Boolean {
        // Con letra mayor de 1.3 (a 2.0 la barra mide unos 250 dp) la barra fija tapaba la ayuda y el último campo, y «Entrar»
        // quedaba a medias bajo el teclado o el aviso (A6-COMUN-03): el botón va con los campos y se desplaza con ellos.
        if (fontScale > LETRA_GRANDE) return false
        val escala = fontScale.coerceIn(1f, 2f)
        val barra = (56f + (if (conEnlace) 48f else 0f) + 24f) * escala
        // Los campos también crecen con la letra: con 2.0 piden mucho más que con 1.0.
        val campos = CAMPOS_MINIMOS_DP + 120f * (escala - 1f)
        return altoPantallaDp - BARRAS_SISTEMA_DP - barra >= campos
    }

    private const val BARRAS_SISTEMA_DP = 72f
    private const val CAMPOS_MINIMOS_DP = 240f

    fun esLetraGrande(fontScale: Float): Boolean = fontScale >= LETRA_GRANDE

    /** Desde esta letra las acciones de Mi boleto ya no caben en un renglón y pasan a la página (no fijas abajo). */
    const val LETRA_ACCIONES_EN_PAGINA = 1.15f

    /** Con la letra ampliada Transferir, Vender y PDF no se fijan abajo: van dentro de la página, tras el QR. */
    fun accionesEnPagina(fontScale: Float): Boolean = fontScale >= LETRA_ACCIONES_EN_PAGINA

    /**
     * En cuántos renglones se acomodan Transferir, Vender y PDF: 1 con letra normal; 2 con letra ampliada
     * (dos arriba y PDF a lo ancho); 3 con letra muy grande (uno por renglón). Así «Transferir» nunca se parte.
     */
    fun renglonesDeAcciones(fontScale: Float): Int = when {
        fontScale >= 1.6f -> 3
        fontScale >= LETRA_ACCIONES_EN_PAGINA -> 2
        else -> 1
    }

    /**
     * Lo mismo, pero mirando también el ancho que hay de verdad (capataz r3, B-04): en una columna angosta (teléfono
     * horizontal: media pantalla) «Transferir» se partía en «Transferi / r» aunque la letra fuera normal. Cada botón
     * necesita unos 40 dp de ícono y márgenes más 62 dp por cada punto de escala de letra.
     */
    fun renglonesDeAcciones(fontScale: Float, anchoDp: Float): Int {
        val porLetra = renglonesDeAcciones(fontScale)
        val necesario = 40f + 62f * fontScale
        val enUnRenglon = (anchoDp - 20f) / 3f
        val enDos = (anchoDp - 10f) / 2f
        return when {
            porLetra >= 3 -> 3
            porLetra == 2 -> if (enDos < necesario) 3 else 2
            enUnRenglon >= necesario -> 1
            enDos >= necesario -> 2
            else -> 3
        }
    }

    /**
     * Ancho de una tarjeta de carril: 160 dp en teléfono y 200 dp con 600 dp o más (tableta), y crece con
     * la letra para que «desde $982.80» quepa entero.
     */
    fun anchoTarjeta(fontScale: Float, anchoPantallaDp: Float = 0f): Dp {
        val base = if (anchoPantallaDp >= CORTE_MEDIA) 200f else 160f
        return (base * fontScale.coerceIn(1f, 1.6f)).dp
    }

    /** Alto del héroe de Inicio: crece con la letra porque el título, la fecha y el precio también. */
    /**
     * Ancho del cartel 3:4 de un carril (SISTEMA-V2 §5.1): en teléfono, el que deja ver dos y asomar el tercero (≈ 147 dp
     * en 411 dp); en tableta, 176. La letra grande no lo agranda: el texto baja a otros renglones, el cartel no crece.
     */
    fun anchoCartel(anchoPantallaDp: Float = 0f): Dp =
        if (anchoPantallaDp >= CORTE_MEDIA) 176.dp else ((anchoPantallaDp - 44f) / 2.5f).coerceIn(120f, 168f).dp

    fun altoHeroe(fontScale: Float): Dp = (330f + 220f * (fontScale.coerceIn(1f, 2f) - 1f)).dp

    /** Ancho de cada página del héroe: toda la fila en teléfono; en tableta, páginas de ~560 dp con la siguiente asomada. */
    fun anchoPaginaHeroe(anchoPanelDp: Float): Dp =
        if (anchoPanelDp >= CORTE_MEDIA) minOf(560f, anchoPanelDp - 2 * Margen.value - 48f).dp
        else (anchoPanelDp - 2 * Margen.value).dp
}

/** `true` con letra grande (ajustes de accesibilidad del teléfono). */
@Composable
fun letraGrande(): Boolean = Adaptable.esLetraGrande(LocalDensity.current.fontScale)

@Composable
fun escalaDeLetra(): Float = LocalDensity.current.fontScale

/** Ancho de la pantalla en dp (no del panel): con él se decide teléfono o tableta. */
@Composable
fun anchoDePantallaDp(): Float = LocalConfiguration.current.screenWidthDp.toFloat()

/**
 * Centra el contenido y le pone tope de ancho. Con menos ancho que el tope no cambia nada; con más
 * (tableta, teléfono horizontal) los lados quedan libres y todas las pantallas comparten el mismo margen.
 *
 * También deja libre la muesca de la cámara cuando el teléfono está horizontal: `Scaffold` ya respeta las barras del sistema,
 * pero no el recorte de pantalla, y el texto de la orilla quedaba bajo la cámara. Lo que el `Scaffold` ya consumió no se
 * duplica, y sin muesca el relleno es cero.
 */
@Composable
fun ContenidoCentrado(
    modifier: Modifier = Modifier,
    maximo: Dp = Adaptable.AnchoContenido,
    content: @Composable () -> Unit,
) {
    Box(
        modifier.fillMaxSize().windowInsetsPadding(WindowInsets.displayCutout.only(WindowInsetsSides.Horizontal)),
        contentAlignment = Alignment.TopCenter,
    ) {
        Box(Modifier.widthIn(max = maximo).fillMaxSize()) { content() }
    }
}

/**
 * Parte una lista en filas de `columnas` celdas iguales, dentro de un `LazyColumn`. Con una columna
 * es la lista de siempre. El margen lateral es el único de la pantalla (`Adaptable.Margen`).
 */
fun <T> LazyListScope.filasEnColumnas(
    elementos: List<T>,
    columnas: Int,
    clave: (T) -> Any,
    prefijo: String = "fila",
    separacion: Dp = Esp.S + Esp.Mini,
    margen: Dp = Adaptable.Margen,
    /** Aire arriba y abajo de cada fila; cero si el `LazyColumn` ya separa con `spacedBy`. */
    aireVertical: Dp = separacion / 2,
    celda: @Composable (T) -> Unit,
) {
    val n = columnas.coerceAtLeast(1)
    val filas = elementos.chunked(n)
    filas.forEach { fila ->
        item(key = prefijo + "-" + clave(fila.first())) {
            Row(
                Modifier.fillMaxWidth().padding(horizontal = margen, vertical = aireVertical),
                horizontalArrangement = Arrangement.spacedBy(separacion),
            ) {
                fila.forEach { e -> Box(Modifier.weight(1f)) { celda(e) } }
                repeat(n - fila.size) { Box(Modifier.weight(1f)) }
            }
        }
    }
}
