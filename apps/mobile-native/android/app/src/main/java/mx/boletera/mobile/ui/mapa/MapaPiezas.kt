package mx.boletera.mobile.ui.mapa

import android.content.Context
import android.provider.Settings
import android.view.accessibility.AccessibilityManager
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.clipRect
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import mx.boletera.mobile.ui.Marca
import mx.boletera.mobile.ui.comprador.MedidasComprador
import mx.boletera.mobile.ui.comun.Alto
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.Radio
import mx.boletera.mobile.ui.comun.Tipo
import mx.boletera.mobile.ui.comun.seminegrita
import mx.boletera.mobile.ui.comun.tnum
import mx.boletera.mobile.ui.comun.Ph

/** Con las animaciones del sistema apagadas («Quitar animaciones»), el mapa se mueve sin resortes ni brillos. */
@Composable
fun rememberMovimientoReducido(): Boolean {
    val ctx = LocalContext.current
    return remember {
        runCatching { Settings.Global.getFloat(ctx.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f }.getOrDefault(false)
    }
}

/** ¿Hay un lector de pantalla (o cualquier servicio de accesibilidad) encendido? Solo entonces se crean los nodos por zona. */
@Composable
internal fun rememberLectorActivo(): Boolean {
    val ctx = LocalContext.current
    val gestor = remember { ctx.getSystemService(Context.ACCESSIBILITY_SERVICE) as? AccessibilityManager }
    var activo by remember { mutableStateOf(gestor?.isEnabled == true) }
    DisposableEffect(gestor) {
        val oyente = AccessibilityManager.AccessibilityStateChangeListener { activo = it }
        gestor?.addAccessibilityStateChangeListener(oyente)
        onDispose { gestor?.removeAccessibilityStateChangeListener(oyente) }
    }
    return activo
}

/** Botón redondo del mapa: 48 dp táctiles y 48 dp visibles (capataz r3, M-04: antes medía 40 dp). */
@Composable
internal fun BotonMapa(icono: ImageVector, descripcion: String, onClick: () -> Unit, modifier: Modifier = Modifier, estilo: EstiloPlano? = null) {
    Box(
        modifier
            .size(Alto.Toque)
            .clickable(role = Role.Button, onClickLabel = descripcion, onClick = onClick)
            .semantics { contentDescription = descripcion },
        contentAlignment = Alignment.Center,
    ) {
        Box(
            Modifier.size(Alto.Toque)
                .background(estilo?.let { Color(it.vidrio) } ?: Color(0xFF141414), CircleShape)
                .border(1.dp, estilo?.let { Color(it.vidrioLinea) } ?: MedidasComprador.BordeChip, CircleShape),
            contentAlignment = Alignment.Center,
        ) { Icon(icono, contentDescription = null, tint = estilo?.let { Color(it.tintaControl) } ?: Marca.DoradoSuave, modifier = Modifier.size(22.dp)) }
    }
}

/** «Ver todo»: vuelve al encuadre completo. */
@Composable
internal fun ChipVerTodo(icono: ImageVector, onClick: () -> Unit, modifier: Modifier = Modifier, estilo: EstiloPlano? = null) {
    Box(
        modifier
            .heightIn(min = Alto.Toque)
            .clickable(role = Role.Button, onClickLabel = "Ver todo el recinto", onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        Row(
            Modifier
                .heightIn(min = Alto.Toque)
                .background(estilo?.let { Color(it.vidrio) } ?: Color(0xFF141414), RoundedCornerShape(Radio.Chip))
                .border(1.dp, estilo?.let { Color(it.vidrioLinea) } ?: MedidasComprador.BordeChip, RoundedCornerShape(Radio.Chip))
                .padding(horizontal = Esp.S + Esp.Mini),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            val tinta = estilo?.let { Color(it.tintaControl) }
            Icon(icono, contentDescription = null, tint = tinta ?: Marca.DoradoSuave, modifier = Modifier.size(18.dp))
            Spacer(Modifier.width(Esp.Mini + 2.dp))
            Text("Ver todo", color = tinta ?: Marca.Tinta, style = Tipo.Secundario.seminegrita(), maxLines = 1)
        }
    }
}

/**
 * La leyenda: un cuadro por tramo de precio con el NOMBRE de las zonas y su precio («Galería · $424»), la trama de
 * «Agotada» y, con asientos, qué significa cada marca de un asiento: libre, ocupado, apartado y elegido. El color nunca
 * va solo: cada estado lleva su forma (círculo, ⊘, anillo punteado, círculo con aro) y su palabra (MAPA-A4-02 y 03).
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun LeyendaMapa(
    tramos: List<TramoPrecio>,
    hayAgotadas: Boolean,
    conAsientos: Boolean,
    modifier: Modifier = Modifier,
    /** Nombre de las zonas de cada tramo (mismo orden que `tramos`); vacío = solo el precio. */
    nombresPorTramo: List<String> = emptyList(),
    /** La pista de acercar solo sirve mientras no se ha elegido ningún asiento (MAPA-A4-09). */
    mostrarPista: Boolean = true,
) {
    Column(modifier.fillMaxWidth().padding(horizontal = Esp.S + Esp.Mini, vertical = Esp.S)) {
        FlowRow(horizontalArrangement = Arrangement.spacedBy(Esp.M), verticalArrangement = Arrangement.spacedBy(Esp.Mini)) {
            tramos.forEachIndexed { i, t ->
                val nombres = nombresPorTramo.getOrNull(i).orEmpty()
                val texto = if (nombres.isBlank()) t.etiqueta else "$nombres · ${t.etiqueta}"
                Row(
                    Modifier.semantics(mergeDescendants = true) { contentDescription = "Color de $texto" },
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Box(Modifier.size(14.dp).background(Color(t.color), RoundedCornerShape(3.dp)))
                    Spacer(Modifier.width(6.dp))
                    Text(texto, color = Marca.TintaSuave, style = Tipo.Etiqueta.tnum(), maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.widthIn(max = 220.dp))
                }
            }
            if (hayAgotadas) {
                Row(Modifier.semantics(mergeDescendants = true) { contentDescription = "Rayado: agotada" }, verticalAlignment = Alignment.CenterVertically) {
                    Canvas(Modifier.size(14.dp)) {
                        drawRoundRect(Color(PaletaMapa.AGOTADA), cornerRadius = CornerRadius(3.dp.toPx()))
                        clipRect {
                            var x = -size.height
                            while (x < size.width) {
                                drawLine(Color(0xFF6A6A6A), Offset(x, size.height), Offset(x + size.height, 0f), strokeWidth = 1.2.dp.toPx())
                                x += 4.dp.toPx()
                            }
                        }
                    }
                    Spacer(Modifier.width(6.dp))
                    Text("Agotada", color = Marca.TintaSuave, style = Tipo.Etiqueta, maxLines = 1)
                }
            }
        }
        if (conAsientos) {
            Spacer(Modifier.height(Esp.S))
            FlowRow(horizontalArrangement = Arrangement.spacedBy(Esp.M), verticalArrangement = Arrangement.spacedBy(Esp.Mini)) {
                MarcaDeAsiento(EstadoDeMarca.LIBRE, "Libre")
                MarcaDeAsiento(EstadoDeMarca.OCUPADO, "Ocupado")
                MarcaDeAsiento(EstadoDeMarca.APARTADO, "Apartado")
                MarcaDeAsiento(EstadoDeMarca.ELEGIDO, "Tu elección")
            }
            if (mostrarPista) {
                Text(
                    "Acerca el mapa para ver y elegir tus asientos.",
                    color = Marca.TintaSuave,
                    style = Tipo.Etiqueta,
                    modifier = Modifier.padding(top = Esp.Mini),
                )
            }
        }
    }
}

internal enum class EstadoDeMarca { LIBRE, OCUPADO, APARTADO, ELEGIDO }

/** Un asiento de muestra con su palabra: las mismas formas que dibuja el plano. */
@Composable
private fun MarcaDeAsiento(estado: EstadoDeMarca, palabra: String) {
    Row(
        Modifier.semantics(mergeDescendants = true) { contentDescription = "Asiento: $palabra" },
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Canvas(Modifier.size(16.dp)) {
            val c = Offset(size.width / 2f, size.height / 2f)
            val r = size.minDimension * 0.38f
            when (estado) {
                EstadoDeMarca.LIBRE -> drawCircle(Color(0xFFD9C9A8), r, c)
                EstadoDeMarca.OCUPADO -> {
                    // ⊘: círculo con una raya (la forma del ocupado, igual que en iOS).
                    drawCircle(Color(0xFF2E2E2E), r, c)
                    drawCircle(Color(0xFFA8A8A8), r - 0.6.dp.toPx(), c, style = Stroke(width = 1.2.dp.toPx()))
                    val k = r * 0.7f
                    drawLine(Color(0xFFA8A8A8), Offset(c.x - k, c.y + k), Offset(c.x + k, c.y - k), strokeWidth = 1.4.dp.toPx(), cap = StrokeCap.Round)
                }
                EstadoDeMarca.APARTADO -> drawCircle(
                    Color(0xFFE6C07B), r, c,
                    style = Stroke(width = 1.8.dp.toPx(), pathEffect = androidx.compose.ui.graphics.PathEffect.dashPathEffect(floatArrayOf(3.dp.toPx(), 2.dp.toPx()))),
                )
                EstadoDeMarca.ELEGIDO -> {
                    drawCircle(Color(PaletaMapa.ELEGIDA), r + 1.dp.toPx(), c, style = Stroke(width = 1.5.dp.toPx()))
                    drawCircle(Color(0xFFC4A882), r - 0.5.dp.toPx(), c)
                    // ✓ dentro: el elegido se reconoce por la forma, no solo por el tono (A6-MAPA-07).
                    val k = r * 0.5f
                    val palomita = androidx.compose.ui.graphics.Path().apply {
                        moveTo(c.x - k, c.y + k * 0.05f)
                        lineTo(c.x - k * 0.25f, c.y + k * 0.7f)
                        lineTo(c.x + k, c.y - k * 0.55f)
                    }
                    drawPath(palomita, Color(PaletaMapa.TINTA_OSCURA), style = Stroke(width = 1.3.dp.toPx(), cap = StrokeCap.Round, join = androidx.compose.ui.graphics.StrokeJoin.Round))
                }
            }
        }
        Spacer(Modifier.width(6.dp))
        Text(palabra, color = Marca.TintaSuave, style = Tipo.Etiqueta, maxLines = 1)
    }
}

/** El recinto sin mapa: se dice con claridad y la lista de zonas sigue siendo el camino. */
@Composable
internal fun SinMapaAviso(modifier: Modifier = Modifier) {
    Row(
        modifier
            .fillMaxWidth()
            .background(MedidasComprador.FondoTarjeta, RoundedCornerShape(Radio.Tarjeta))
            .border(1.dp, MedidasComprador.BordeTarjeta, RoundedCornerShape(Radio.Tarjeta))
            .padding(Esp.M)
            .semantics(mergeDescendants = true) { contentDescription = "Este evento no tiene mapa. Elige tu zona en la lista." },
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(Ph.MapTrifold, contentDescription = null, tint = Marca.DoradoSuave, modifier = Modifier.size(28.dp))
        Spacer(Modifier.width(Esp.S + Esp.Mini))
        Column(Modifier.weight(1f)) {
            Text("Este evento no tiene mapa", color = Marca.Tinta, style = Tipo.Cuerpo.seminegrita())
            Text("Elige tu zona en la lista.", color = Marca.TintaSuave, style = Tipo.Secundario)
        }
    }
}

/** Mientras llegan los asientos: lo dice con palabras y un indicador, en vez de dejar el plano atenuado sin explicación (M-06). */
@Composable
internal fun AvisoCargandoAsientos(modifier: Modifier = Modifier) {
    Row(
        modifier
            .background(Color(0xFF141414), RoundedCornerShape(Radio.Chip))
            .border(1.dp, MedidasComprador.BordeChip, RoundedCornerShape(Radio.Chip))
            .padding(horizontal = Esp.M, vertical = Esp.S)
            .semantics(mergeDescendants = true) { contentDescription = "Cargando los asientos" },
        verticalAlignment = Alignment.CenterVertically,
    ) {
        androidx.compose.material3.CircularProgressIndicator(color = Marca.DoradoSuave, strokeWidth = 2.dp, modifier = Modifier.size(16.dp))
        Spacer(Modifier.width(Esp.S))
        Text("Cargando asientos…", color = Marca.Tinta, style = Tipo.Secundario)
    }
}

/**
 * Aviso de que no se pudieron leer los asientos: el mapa de zonas sigue funcionando. El texto va a todo el ancho del plano
 * y «Reintentar» debajo (MAPA-A4-06: con letra 2.0 el aviso quedaba en una palabra por línea).
 */
@Composable
internal fun AvisoSinSenalAsientos(onReintentar: () -> Unit, modifier: Modifier = Modifier) {
    Column(
        modifier
            .background(Color(0xF0141414), RoundedCornerShape(Radio.Tarjeta))
            .border(1.dp, MedidasComprador.BordeChip, RoundedCornerShape(Radio.Tarjeta))
            .padding(start = Esp.M, end = Esp.Mini, top = Esp.S),
    ) {
        Row(verticalAlignment = Alignment.Top) {
            Icon(Ph.WifiSlash, contentDescription = null, tint = Marca.Aviso, modifier = Modifier.padding(top = 2.dp).size(20.dp))
            Spacer(Modifier.width(Esp.S))
            Text("Sin señal. No vimos los asientos.", color = Marca.Tinta, style = Tipo.Secundario, modifier = Modifier.weight(1f))
        }
        TextButton(onClick = onReintentar, modifier = Modifier.heightIn(min = Alto.Toque)) {
            Text("Reintentar", color = Marca.DoradoSuave, style = Tipo.Secundario.seminegrita())
        }
    }
}

/**
 * Esqueleto con la silueta del recinto mientras se lee el mapa: escenario arriba y tres gradas en herradura,
 * con un brillo que cruza (quieto si las animaciones están apagadas).
 */
@Composable
fun EsqueletoMapa(modifier: Modifier = Modifier) {
    val reducido = rememberMovimientoReducido()
    val brillo = if (reducido) 0.35f else {
        val t = rememberInfiniteTransition(label = "esqueleto-mapa")
        val v by t.animateFloat(-0.3f, 1.3f, infiniteRepeatable(tween(1500, easing = LinearEasing), RepeatMode.Restart), label = "brillo")
        v
    }
    Box(
        modifier
            .background(Color(0xFF080808), RoundedCornerShape(Radio.Tarjeta))
            .border(1.dp, MedidasComprador.BordeTarjeta, RoundedCornerShape(Radio.Tarjeta))
            .semantics { contentDescription = "Cargando el mapa del recinto" },
    ) {
        Canvas(Modifier.fillMaxSize()) {
            val w = size.width
            val h = size.height
            val base = Color(0xFF1B1B1B)
            // Escenario.
            drawRoundRect(base, Offset(w * 0.33f, h * 0.07f), Size(w * 0.34f, h * 0.09f), CornerRadius(8.dp.toPx()))
            // Tres gradas en herradura.
            val cx = w / 2f
            val cy = h * 0.52f
            for (k in 0..2) {
                val r = minOf(w, h) * (0.24f + k * 0.12f)
                drawArc(
                    base, startAngle = -20f, sweepAngle = 220f, useCenter = false,
                    topLeft = Offset(cx - r, cy - r), size = Size(r * 2, r * 2),
                    style = Stroke(width = minOf(w, h) * 0.07f, cap = StrokeCap.Butt),
                )
            }
            // Brillo.
            val x = w * brillo
            drawRect(
                Brush.linearGradient(
                    listOf(Color.Transparent, Color.White.copy(alpha = 0.07f), Color.Transparent),
                    start = Offset(x - w * 0.25f, 0f), end = Offset(x + w * 0.25f, h * 0.4f),
                ),
            )
        }
    }
}

/** Texto del recorte del texto del nombre en la pastilla. */
internal val TopeNombrePastilla = TextOverflow.Ellipsis


/**
 * La ficha del evento mientras llega: el cartel bajo, el esqueleto del mapa con la silueta del recinto y filas de
 * zonas en gris. Reemplaza al círculo giratorio sobre fondo negro (capataz r3, M-06). El botón de volver funciona.
 */
@Composable
fun EsqueletoFicha(onVolver: () -> Unit) {
    val base = Color(0xFF1B1B1B)
    Column(
        Modifier
            .fillMaxSize()
            .background(Marca.Fondo)
            .semantics { contentDescription = "Cargando el evento" },
    ) {
        Box(Modifier.fillMaxWidth().height(150.dp).background(Color(0xFF141414))) {
            androidx.compose.material3.IconButton(
                onClick = onVolver,
                modifier = Modifier
                    .align(Alignment.TopStart)
                    .windowInsetsPadding(WindowInsets.statusBars.only(WindowInsetsSides.Top))
                    .padding(Esp.S)
                    .size(Alto.Toque),
            ) {
                Icon(Ph.ArrowLeft, contentDescription = "Volver", tint = Marca.Tinta)
            }
            Box(Modifier.align(Alignment.BottomStart).padding(Esp.M).fillMaxWidth(0.55f).height(24.dp).background(base, RoundedCornerShape(6.dp)))
        }
        Column(Modifier.padding(horizontal = Esp.M).padding(top = Esp.M), verticalArrangement = Arrangement.spacedBy(Esp.S + Esp.Mini)) {
            Box(Modifier.fillMaxWidth(0.4f).height(18.dp).background(base, RoundedCornerShape(6.dp)))
            EsqueletoMapa(Modifier.fillMaxWidth().height(280.dp))
            repeat(3) { Box(Modifier.fillMaxWidth().height(64.dp).background(base, RoundedCornerShape(12.dp))) }
        }
    }
}
