package mx.boletera.mobile.ui.v4

import kotlin.math.roundToInt
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.layout.positionInParent
import androidx.compose.ui.layout.onPlaced
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.annotation.DrawableRes
import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.SheetValue
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.unit.dp
import mx.boletera.mobile.ui.comun.ConLetraAcotada
import mx.boletera.mobile.ui.comun.BarrasDeLaVentanaDeHoja

/** Una pestaña de la barra inferior: ruta, etiqueta, glifo en línea (inactiva) y glifo relleno (activa). `insignia` = cuántos boletos tocan pronto. */
@Immutable
class V4Pestana(
    val ruta: String,
    val etiqueta: String,
    @DrawableRes val glifo: Int,
    @DrawableRes val glifoActivo: Int,
    val insignia: Int = 0,
    /** Clave del módulo (`v4Degradado`) que pinta la cápsula activa; sin ella, la tinta de siempre. */
    val modulo: String? = null,
)

/** Las cuatro del comprador, con los mismos nombres y orden que en iPhone y en la web móvil: Inicio · Buscar · Boletos · Perfil. */
fun v4PestanasComprador(boletosProximos: Int): List<V4Pestana> = listOf(
    V4Pestana("inicio", "Inicio", V4Gl.House, V4Gl.HouseFill),
    V4Pestana("buscar", "Buscar", V4Gl.LupaRegular, V4Gl.LupaFill),
    V4Pestana("boletos", "Boletos", V4Gl.Ticket, V4Gl.TicketFill, boletosProximos),
    V4Pestana("perfil", "Perfil", V4Gl.UserCircle, V4Gl.UserCircleFill),
)

/**
 * El borde de abajo de lo que se desplaza se apaga hacia el fondo en vez de cortarse en seco contra la barra flotante. Va dentro de
 * la misma caja que el contenido; no recibe toques.
 */
@Composable
internal fun BoxScope.V4DesvanecidoAbajo(fondo: Color) {
    Box(
        Modifier
            .align(Alignment.BottomCenter)
            .fillMaxWidth()
            .height(28.dp)
            .background(Brush.verticalGradient(listOf(fondo.copy(alpha = 0f), fondo))),
    )
}

/**
 * Barra inferior flotante: 16 dp de margen, 68 de alto, esquinas de 34, vidrio y filo de 1 px. La cápsula activa es negra con
 * glifo y texto champaña (en Noche, champaña con texto negro). Con letra enorme la etiqueta no pasa de 1.3 y nunca se parte; si la
 * más larga no cabe en su cápsula, bajan todas igual.
 */
@Composable
fun V4BarraInferior(
    pestanas: List<V4Pestana>,
    actual: String,
    onIr: (String) -> Unit,
    modifier: Modifier = Modifier,
) {
    val c = LocalV4.current
    val forma = RoundedCornerShape(34.dp)
    ConLetraAcotada {
        val medidor = rememberTextMeasurer()
        val densidad = LocalDensity.current
        BoxWithConstraints(modifier.fillMaxWidth().navigationBarsPadding().padding(start = 16.dp, end = 16.dp, top = 6.dp, bottom = 10.dp)) {
            val aire = if (densidad.fontScale > 1f) 7.dp else 4.dp
            val hueco = maxWidth
            val escala = remember(pestanas.map { it.etiqueta }, hueco, densidad) {
                val n = pestanas.size.coerceAtLeast(1)
                val libre = with(densidad) { ((hueco - 12.dp - 4.dp * (n - 1)) / n - aire * 2).toPx() }
                val larga = pestanas.maxOfOrNull { medidor.measure(it.etiqueta, V4Letra.Tab, maxLines = 1, density = densidad).size.width } ?: 0
                if (larga > libre) (libre / larga).coerceIn(0.7f, 1f) else 1f
            }
            Row(
                Modifier
                    .fillMaxWidth()
                    .v4Sombra(2, forma)
                    .clip(forma)
                    .background(c.glass)
                    .border(1.dp, if (c.oscuro) c.line2 else c.glassLine, forma)
                    .padding(6.dp)
                    .selectableGroup(),
                horizontalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                pestanas.forEach { p ->
                    val activa = p.ruta == actual
                    val letra = if (!activa) c.tx3 else if (p.modulo != null) Color.White else c.onInk
                    Column(
                        Modifier
                            .weight(1f)
                            .heightIn(min = 56.dp)
                            .clip(RoundedCornerShape(28.dp))
                            .then(if (activa && p.modulo != null) Modifier.background(v4Degradado(p.modulo)) else Modifier.background(if (activa) c.ink else Color.Transparent))
                            .selectable(selected = activa, role = Role.Tab, onClick = { onIr(p.ruta) })
                            .semantics {
                                contentDescription = if (p.insignia > 0) "${p.etiqueta}, tienes ${p.insignia} boletos pronto" else p.etiqueta
                            }
                            .padding(vertical = 6.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.Center,
                    ) {
                        Box(contentAlignment = Alignment.Center) {
                            V4Icono(if (activa) p.glifoActivo else p.glifo, letra, tam = 24.dp)
                            if (p.insignia > 0) {
                                Box(
                                    Modifier
                                        .align(Alignment.TopEnd)
                                        .offset(x = 12.dp, y = (-6).dp)
                                        .defaultMinSize(minWidth = 18.dp, minHeight = 18.dp)
                                        .clip(CircleShape)
                                        .background(c.bad)
                                        .border(2.dp, if (activa) c.ink else c.card, CircleShape)
                                        .padding(horizontal = 4.dp),
                                    contentAlignment = Alignment.Center,
                                ) {
                                    Text(
                                        if (p.insignia > 9) "9+" else p.insignia.toString(),
                                        color = Color.White,
                                        style = V4Letra.Tab,
                                        textAlign = TextAlign.Center,
                                        maxLines = 1,
                                    )
                                }
                            }
                        }
                        Spacer(Modifier.height(3.dp))
                        mx.boletera.mobile.ui.comun.TextoQueSeEncoge(p.etiqueta, V4Letra.Tab.copy(fontSize = V4Letra.Tab.fontSize * escala), letra)
                    }
                }
            }
        }
    }
}

/** Lo mismo que [v4Desplazable] para una lista: se apaga arriba si ya se movió y abajo si falta por ver. */
@Composable
internal fun Modifier.v4OrillasDeLista(estado: androidx.compose.foundation.lazy.LazyListState): Modifier {
    val bano = rememberV4Bano(LocalV4.current.bg)
    return then(bano.siSeMueve).drawWithContent {
        drawContent()
        val alto = 24.dp.toPx().coerceAtMost(size.height / 2f)
        if (estado.canScrollBackward) {
            val fondo = bano.en(0f)
            drawRect(Brush.verticalGradient(listOf(fondo, fondo.copy(alpha = 0f)), startY = 0f, endY = alto), size = Size(size.width, alto))
        }
        if (estado.canScrollForward) {
            val fondo = bano.en(size.height)
            drawRect(
                Brush.verticalGradient(listOf(fondo.copy(alpha = 0f), fondo), startY = size.height - alto, endY = size.height),
                topLeft = Offset(0f, size.height - alto),
                size = Size(size.width, alto),
            )
        }
    }
}

/** La orilla de una fila que corre de lado: se apaga hacia donde falta por ver, sin cortar una ficha en seco. */
@Composable
internal fun Modifier.v4OrillasDeFila(estado: androidx.compose.foundation.gestures.ScrollableState): Modifier {
    val bano = rememberV4Bano(LocalV4.current.bg)
    return then(bano.siSeMueve).drawWithContent {
        drawContent()
        val fondo = bano.en(size.height / 2f)
        val ancho = 32.dp.toPx().coerceAtMost(size.width / 2f)
        if (estado.canScrollBackward) {
            drawRect(Brush.horizontalGradient(listOf(fondo, fondo.copy(alpha = 0f)), startX = 0f, endX = ancho), size = Size(ancho, size.height))
        }
        if (estado.canScrollForward) {
            drawRect(
                Brush.horizontalGradient(listOf(fondo.copy(alpha = 0f), fondo), startX = size.width - ancho, endX = size.width),
                topLeft = Offset(size.width - ancho, 0f),
                size = Size(ancho, size.height),
            )
        }
    }
}

/** Solo la orilla de abajo de una lista, para las que ya traen su velo bajo la barra de estado. */
@Composable
internal fun Modifier.v4OrillaDeAbajo(estado: androidx.compose.foundation.lazy.LazyListState): Modifier {
    val fondo = LocalV4.current.bg
    return drawWithContent {
        drawContent()
        if (estado.canScrollForward) {
            val alto = 24.dp.toPx().coerceAtMost(size.height / 2f)
            drawRect(
                Brush.verticalGradient(listOf(fondo.copy(alpha = 0f), fondo), startY = size.height - alto, endY = size.height),
                topLeft = Offset(0f, size.height - alto),
                size = Size(size.width, alto),
            )
        }
    }
}

/**
 * Columna que se desplaza sin cortes en seco: lo que sube bajo el título se desvanece (solo cuando ya se movió) y lo que falta por
 * ver se apaga en la orilla de abajo (solo cuando hay más).
 */
@Composable
internal fun Modifier.v4Desplazable(
    estado: ScrollState = rememberScrollState(),
    /** El color de detrás: en una hoja es el de la hoja (`c.card`), no el de la pantalla. */
    fondo: Color = LocalV4.current.bg,
): Modifier {
    val bano = rememberV4Bano(fondo)
    return then(bano.siSeMueve).drawWithContent {
        drawContent()
        val alto = 24.dp.toPx().coerceAtMost(size.height / 2f)
        val arriba = (estado.value / alto).coerceIn(0f, 1f)
        if (arriba > 0f) {
            val fondo = bano.en(0f)
            drawRect(
                Brush.verticalGradient(listOf(fondo.copy(alpha = arriba), fondo.copy(alpha = 0f)), startY = 0f, endY = alto),
                size = Size(size.width, alto),
            )
        }
        val abajo = ((estado.maxValue - estado.value) / alto).coerceIn(0f, 1f)
        if (abajo > 0f) {
            drawRect(
                Brush.verticalGradient(listOf(fondo.copy(alpha = 0f), fondo.copy(alpha = abajo)), startY = size.height - alto, endY = size.height),
                topLeft = Offset(0f, size.height - alto),
                size = Size(size.width, alto),
            )
        }
    }.verticalScroll(estado)
}

/**
 * En dos columnas de distinto largo, la corta se queda a la vista mientras la larga sigue: sin esto, media tableta quedaba vacía al
 * bajar. Si la columna es más alta que la pantalla, primero se recorre completa. Solo mueve el dibujo; no cambia medidas.
 */
@Composable
internal fun Modifier.v4SeQueda(estado: ScrollState): Modifier {
    var propio by remember { mutableIntStateOf(0) }
    var renglon by remember { mutableIntStateOf(0) }
    var arriba by remember { mutableIntStateOf(0) }
    return onPlaced { yo ->
        propio = yo.size.height
        yo.parentLayoutCoordinates?.let {
            renglon = it.size.height
            arriba = it.positionInParent().y.roundToInt()
        }
    }.offset {
        val sobra = (propio - estado.viewportSize).coerceAtLeast(0)
        IntOffset(0, (estado.value - arriba - sobra).coerceIn(0, (renglon - propio).coerceAtLeast(0)))
    }
}

/** Lo que pasa por debajo se desvanece antes de llegar a la barra, en vez de cortarse en línea recta. No recibe toques. */
internal fun Modifier.v4DesvanecerArriba(fondo: Color): Modifier = drawBehind {
    val alto = 36.dp.toPx()
    drawRect(
        Brush.verticalGradient(listOf(fondo.copy(alpha = 0f), fondo), startY = -alto, endY = 0f),
        topLeft = Offset(0f, -alto),
        size = Size(size.width, alto),
    )
}

/**
 * La barra inferior del shell del comprador: la barra flotante sobre el fondo de la pantalla v4, para que la franja que queda
 * alrededor no muestre el fondo del Scaffold. Se usa solo en las pestañas que ya son v4; las demás conservan la barra de siempre.
 */
@Composable
fun V4BarraDelShell(pestanas: List<V4Pestana>, actual: String, onIr: (String) -> Unit) {
    V4Piel {
        val fondo = LocalV4.current.bg
        Box(Modifier.fillMaxWidth().v4DesvanecerArriba(fondo).background(fondo)) {
            V4BarraInferior(pestanas, actual, onIr)
        }
    }
}

/**
 * Panel que sube desde abajo sin tapar el resto (Elegir lugares, Desde tu asiento): esquinas de 36, asa, sombra de hoja y el
 * margen de la barra de navegación. No es modal: la pantalla de arriba sigue viva.
 */
@Composable
fun V4PanelInferior(
    modifier: Modifier = Modifier,
    contenido: @Composable ColumnScope.() -> Unit,
) {
    val c = LocalV4.current
    val forma = RoundedCornerShape(topStart = V4Dim.R2xl, topEnd = V4Dim.R2xl)
    Column(
        modifier
            .fillMaxWidth()
            .v4Sombra(3, forma)
            .clip(forma)
            .background(c.card)
            .then(if (c.oscuro) Modifier.border(1.dp, c.line2, forma) else Modifier)
            .navigationBarsPadding()
            .padding(horizontal = V4Dim.Pad)
            .padding(top = 10.dp, bottom = 14.dp),
    ) {
        Box(
            Modifier
                .align(Alignment.CenterHorizontally)
                .size(width = 56.dp, height = 4.dp)
                .clip(CircleShape)
                .background(c.line2),
        )
        Spacer(Modifier.height(14.dp))
        contenido()
    }
}

/**
 * Hoja modal (elegir ciudad, más opciones): la misma forma del panel, con el fondo atenuado y las barras del sistema legibles.
 * Con `cerrable = false` (mientras se empieza un pago) la hoja no se deja bajar con el dedo ni con atrás.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun V4HojaModal(
    onCerrar: () -> Unit,
    modifier: Modifier = Modifier,
    cerrable: Boolean = true,
    contenido: @Composable ColumnScope.() -> Unit,
) {
    val c = LocalV4.current
    val sePuedeCerrar by rememberUpdatedState(cerrable)
    val estado = rememberModalBottomSheetState(
        skipPartiallyExpanded = true,
        confirmValueChange = { nuevo -> sePuedeCerrar || nuevo != SheetValue.Hidden },
    )
    ModalBottomSheet(
        onDismissRequest = { if (sePuedeCerrar) onCerrar() },
        sheetState = estado,
        modifier = modifier,
        containerColor = c.card,
        contentColor = c.tx,
        scrimColor = c.scrim,
        shape = RoundedCornerShape(topStart = V4Dim.R2xl, topEnd = V4Dim.R2xl),
        dragHandle = {
            Box(Modifier.padding(top = 10.dp, bottom = 18.dp).size(width = 56.dp, height = 4.dp).clip(CircleShape).background(c.line2))
        },
        contentWindowInsets = { WindowInsets(0, 0, 0, 0) },
    ) {
        BarrasDeLaVentanaDeHoja(oscura = c.oscuro)
        // Tope de altura: la hoja llega como mucho hasta debajo de la barra de estado (con letra grande el contenido sube hasta ahí
        // y el reloj se encimaba con el título). Lo que no cabe se desplaza dentro de la hoja; el botón de abajo se queda.
        val tope = (LocalConfiguration.current.screenHeightDp.dp - WindowInsets.statusBars.asPaddingValues().calculateTopPadding() - 40.dp)
            .coerceAtLeast(240.dp)
        Column(
            Modifier.fillMaxWidth().heightIn(max = tope).navigationBarsPadding().padding(horizontal = V4Dim.Pad).padding(bottom = 16.dp),
            content = contenido,
        )
    }
}
