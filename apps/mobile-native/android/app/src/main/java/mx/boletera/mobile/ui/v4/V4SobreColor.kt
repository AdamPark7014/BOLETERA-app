package mx.boletera.mobile.ui.v4

import androidx.compose.ui.unit.dp
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.layout.positionInWindow
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.graphics.compositeOver
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.Modifier
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.getValue
import androidx.compose.runtime.Stable
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.remember
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color

/** Módulos que comparten color con otro (los mismos pares que `V4Degradado` en iPhone). */
private val MISMO_COLOR = mapOf(
    "inicio" to "hoy", "boletos" to "hoy", "vender" to "hoy",
    "musica" to "eventos",
    "puerta" to "ordenes", "soporte" to "ordenes",
    "taquilla" to "calendario",
    "promotor" to "arte",
    "mas" to "equipo",
)

private fun parDe(clave: String): Pair<Color, Color> =
    V4_DEGRADADOS[MISMO_COLOR[clave] ?: clave] ?: V4_DEGRADADOS.getValue("equipo")

/** ¿Es el negro cálido con dorado de la marca (Hoy, boletos)? Lleva los colores de Noche, no los de una tarjeta de color. */
internal fun v4EsFirma(clave: String): Boolean = (MISMO_COLOR[clave] ?: clave) == "hoy"

/** El degradado de un módulo, de la esquina de arriba a la izquierda a la de abajo a la derecha. */
internal fun v4Degradado(clave: String): Brush = parDe(clave).let { (a, b) -> Brush.linearGradient(listOf(a, b)) }

/**
 * El color de un módulo sobre el fondo de la pantalla (el baño de arriba, el subrayado): la marca va en champaña y de noche los
 * oscuros se aclaran para que se lean sobre negro.
 */
internal fun v4Acento(clave: String, oscuro: Boolean): Color = when {
    v4EsFirma(clave) -> if (oscuro) V4Oro.C400 else V4Oro.C500
    oscuro -> lerp(parDe(clave).first, Color.White, 0.42f)
    else -> parDe(clave).first
}

/** El módulo del administrador en el que se está: su color baña el fondo de arriba y pinta lo elegido (filtros, selector, subrayado). */
internal val LocalV4Modulo = staticCompositionLocalOf<String?> { null }

@Composable
internal fun V4EnModulo(clave: String?, contenido: @Composable () -> Unit) =
    CompositionLocalProvider(LocalV4Modulo provides clave, content = contenido)

/** El color del módulo en el que se está, para barras, anillos y curvas; fuera de uno, el champaña de la marca. */
@Composable
internal fun v4AcentoDelModulo(): Color = v4Acento(LocalV4Modulo.current ?: "hoy", LocalV4.current.oscuro)

/** El módulo que pinta lo elegido; `null` fuera de uno o en los de la marca, que siguen en negro con champaña. */
@Composable
internal fun v4ModuloQuePinta(): String? = LocalV4Modulo.current?.takeIf { !v4EsFirma(it) }

/**
 * El fondo de la pantalla con el baño de su módulo. Se mide desde la orilla de la ventana: el encabezado fijo, la lista y la franja de la
 * barra de estado pintan lo mismo y no hay costura.
 */
@Stable
internal class V4Bano(private val fondo: Color, private val tono: Color?, private val alto: Float) {
    var arriba by mutableFloatStateOf(0f)
    val siSeMueve = if (tono == null) Modifier else Modifier.onGloballyPositioned { arriba = it.positionInWindow().y }

    /** El color del fondo a esta distancia de la orilla de arriba de quien pinta. */
    fun en(y: Float): Color =
        if (tono == null) fondo else tono.copy(alpha = tono.alpha * (1f - (arriba + y) / alto).coerceIn(0f, 1f)).compositeOver(fondo)

    fun pintar(d: DrawScope) {
        if (tono == null) d.drawRect(fondo)
        else d.drawRect(Brush.verticalGradient(listOf(tono.compositeOver(fondo), fondo), startY = -arriba, endY = alto - arriba))
    }
}

@Composable
internal fun rememberV4Bano(fondo: Color): V4Bano {
    val modulo = LocalV4Modulo.current
    val c = LocalV4.current
    val alto = with(LocalDensity.current) { 340.dp.toPx() }
    // Una hoja o una tarjeta traen su propio fondo: el baño es solo de la pantalla.
    val conBano = modulo != null && fondo == c.bg
    return remember(modulo, fondo, c.oscuro, alto, conBano) {
        V4Bano(fondo, if (conBano) v4Acento(modulo!!, c.oscuro).copy(alpha = if (c.oscuro) 0.26f else 0.20f) else null, alto)
    }
}

@Composable
internal fun Modifier.v4FondoDeModulo(fondo: Color): Modifier {
    val bano = rememberV4Bano(fondo)
    return then(bano.siSeMueve).drawBehind { bano.pintar(this) }
}

/** Los colores de lo que va dentro de una tarjeta pintada: textos en blanco y huecos en negro translúcido. */
private fun coloresSobre(clave: String): V4Colores {
    val n = V4Paleta.Noche
    val firma = v4EsFirma(clave)
    fun de(noche: Color, color: Color) = if (firma) noche else color
    val blanco = Color.White
    val hueco = Color.Black.copy(alpha = 0.26f)
    val apoyo = blanco.copy(alpha = 0.94f)
    return V4Colores(
        oscuro = true,
        bg = n.bg,
        bg2 = de(n.bg2, hueco),
        card = de(n.card, Color.Black.copy(alpha = 0.18f)),
        card2 = de(n.card2, Color.Black.copy(alpha = 0.18f)),
        line = de(n.line, blanco.copy(alpha = 0.22f)),
        line2 = de(n.line2, blanco.copy(alpha = 0.30f)),
        scrim = n.scrim,
        tx = de(n.tx, blanco),
        tx2 = de(n.tx2, apoyo),
        tx3 = de(n.tx3, apoyo),
        txInv = n.txInv,
        ink = de(n.ink, blanco),
        ink2 = de(n.ink2, blanco.copy(alpha = 0.80f)),
        onInk = n.onInk,
        goldText = de(n.goldText, blanco),
        ok = de(n.ok, blanco),
        okBg = de(n.okBg, hueco),
        warn = de(n.warn, blanco),
        warnBg = de(n.warnBg, hueco),
        bad = de(n.bad, blanco),
        badBg = de(n.badBg, hueco),
        info = de(n.info, blanco),
        infoBg = de(n.infoBg, hueco),
        seatOff = n.seatOff,
        glass = n.glass,
        glassLine = n.glassLine,
        tarjeta = v4Degradado(clave),
        filoDeTarjeta = if (firma) V4Oro.C500.copy(alpha = 0.55f) else blanco.copy(alpha = 0.16f),
        brillo = if (firma) V4Oro.C400 else V4Brillo,
    )
}

/** Pone lo de adentro sobre el color de un módulo: las `V4Tarjeta` se pintan con su degradado y los textos pasan a blanco. */
@Composable
internal fun V4SobreColor(clave: String, contenido: @Composable () -> Unit) {
    val colores = remember(clave) { coloresSobre(clave) }
    CompositionLocalProvider(LocalV4 provides colores, content = contenido)
}
