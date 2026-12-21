package mx.boletera.mobile.ui.puerta

import android.app.Activity
import android.content.Context
import android.content.ContextWrapper
import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.view.WindowCompat
import kotlinx.coroutines.delay
import mx.boletera.mobile.data.DatosVeredicto
import mx.boletera.mobile.data.ReglasVeredicto
import mx.boletera.mobile.data.TipoVeredicto
import mx.boletera.mobile.data.datosDeVeredicto
import mx.boletera.mobile.data.luminanciaRelativa
import mx.boletera.mobile.ui.BtVeredicto
import mx.boletera.mobile.ui.BtVeredictoColor
import mx.boletera.mobile.ui.Fuentes
import mx.boletera.mobile.ui.comun.ConLetraAcotada
import mx.boletera.mobile.ui.comun.Ph

/*
 * Veredicto de la puerta a PANTALLA COMPLETA (SISTEMA-V2 §5.6 y 04-taquilla-puerta §4.1): sin esquinas ni cromo, la palabra
 * al 85–90 % del ancho, el nombre a 40 sp, el lugar y el tipo de boleto, y UN botón grande abajo, junto al pulgar.
 * El color manda por LUMINANCIA, no solo por matiz: claro = deja pasar (PASE, PIDE ID), oscuro = no pases (RECHAZO, REPITE);
 * así se distingue también en blanco y negro, con sol y con daltonismo. Los colores salen de `BtVeredicto` (tokens).
 */

/** Verde, ámbar, rojo y pizarra de los tokens. */
internal fun coloresDeVeredicto(tipo: TipoVeredicto): BtVeredictoColor = when (tipo) {
    TipoVeredicto.PASE -> BtVeredicto.Pase
    TipoVeredicto.PIDE_ID -> BtVeredicto.PideId
    TipoVeredicto.RECHAZO -> BtVeredicto.Rechazo
    TipoVeredicto.REPITE -> BtVeredicto.Repite
}

/**
 * El veredicto encima de todo (también de la barra de abajo). Un pase limpio se cierra solo a 1.5 s con un anillo que se vacía;
 * todo lo demás espera un toque en su botón. «Atrás» lo cierra igual que el botón.
 */
@Composable
internal fun VeredictoPuerta(
    visible: VeredictoVisible?,
    onCerrar: (Long) -> Unit,
    onLlamar: () -> Unit,
    onNoPasa: (Long) -> Unit,
    modifier: Modifier = Modifier,
) {
    // Se recuerda el último para que la pantalla se vea mientras se desvanece.
    var ultimo by remember { mutableStateOf<VeredictoVisible?>(null) }
    if (visible != null) ultimo = visible

    LaunchedEffect(visible?.id) {
        val v = visible ?: return@LaunchedEffect
        val ms = ReglasVeredicto.duracionMs(v.resultado) ?: return@LaunchedEffect
        delay(ms)
        onCerrar(v.id)
    }
    BackHandler(enabled = visible != null) { visible?.let { onCerrar(it.id) } }

    AnimatedVisibility(
        visible = visible != null,
        modifier = modifier,
        enter = fadeIn(tween(90)),
        exit = fadeOut(tween(160)),
    ) {
        val v = ultimo ?: return@AnimatedVisibility
        PantallaDeVeredicto(v, onCerrar, onLlamar, onNoPasa)
    }
}

@Composable
private fun PantallaDeVeredicto(v: VeredictoVisible, onCerrar: (Long) -> Unit, onLlamar: () -> Unit, onNoPasa: (Long) -> Unit) {
    val datos = remember(v.id) { datosDeVeredicto(v.resultado) }
    val alNoPasar: (() -> Unit)? = if (ReglasVeredicto.puedeNoPasar(v.resultado)) ({ onNoPasa(v.id) }) else null
    val c = coloresDeVeredicto(datos.tipo)
    // Fondo claro (PASE, PIDE ID): los íconos de la barra de estado van oscuros para que se lean.
    IconosDeBarraOscuros(luminanciaRelativa(c.fondo.toArgb()) > 0.3)
    ConLetraAcotada(ReglasVeredicto.LETRA_TOPE) {
        Box(
            Modifier
                .fillMaxSize()
                .background(c.fondo)
                // Traga los toques: nada de lo que hay debajo (la cámara, la barra) se toca por error. Un pase limpio se cierra tocando.
                .pointerInput(v.id) { detectTapGestures(onTap = { if (datos.cierraSolo) onCerrar(v.id) }) },
        ) {
            if (datos.conRayas) Rayas(c.letra)
            BoxWithConstraints(Modifier.fillMaxSize().windowInsetsPadding(WindowInsets.safeDrawing)) {
                // Se copian aquí: dentro de Row/Column/Box el receptor de arriba ya no es accesible por nombre.
                val anchoTotal = maxWidth
                val altoTotal = maxHeight
                val alAncho = anchoTotal > altoTotal
                if (alAncho) {
                    Row(
                        Modifier.fillMaxSize().padding(horizontal = 20.dp, vertical = 8.dp),
                        horizontalArrangement = Arrangement.spacedBy(24.dp),
                    ) {
                        val ancho = (anchoTotal - 64.dp) / 2
                        // Izquierda: ícono, palabra y lo que dice debajo. Derecha: quién es, dónde va y el botón.
                        Box(Modifier.weight(1f).fillMaxHeight(), contentAlignment = Alignment.Center) {
                            Column(
                                Modifier.fillMaxWidth().verticalScroll(rememberScrollState()),
                                horizontalAlignment = Alignment.CenterHorizontally,
                            ) {
                                Encabezado(datos, c, v.id)
                                Palabra(datos, c, ancho, altoTotal * 0.62f)
                                Subtitulo(datos, c)
                            }
                        }
                        Column(Modifier.weight(1f).fillMaxHeight()) {
                            Box(Modifier.weight(1f).fillMaxWidth(), contentAlignment = Alignment.Center) {
                                Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()), horizontalAlignment = Alignment.CenterHorizontally) {
                                    Detalles(datos, c)
                                }
                            }
                            Spacer(Modifier.height(8.dp))
                            Pie(datos, c, onSiguiente = { onCerrar(v.id) }, onLlamar = onLlamar, onNoPasa = alNoPasar)
                        }
                    }
                } else {
                    Column(Modifier.fillMaxSize().padding(horizontal = 20.dp).padding(top = 12.dp, bottom = 12.dp)) {
                        Box(Modifier.weight(1f).fillMaxWidth(), contentAlignment = Alignment.Center) {
                            Column(
                                Modifier.fillMaxWidth().verticalScroll(rememberScrollState()),
                                horizontalAlignment = Alignment.CenterHorizontally,
                            ) {
                                Encabezado(datos, c, v.id)
                                Palabra(datos, c, anchoTotal - 40.dp, altoTotal * ReglasVeredicto.FRACCION_ALTO_PALABRA)
                                Subtitulo(datos, c)
                                Detalles(datos, c)
                            }
                        }
                        Spacer(Modifier.height(12.dp))
                        Pie(datos, c, onSiguiente = { onCerrar(v.id) }, onLlamar = onLlamar, onNoPasa = alNoPasar)
                    }
                }
            }
        }
    }
}

// ───────────────────────── Piezas ─────────────────────────

@Composable
private fun iconoDe(tipo: TipoVeredicto): ImageVector = when (tipo) {
    TipoVeredicto.PASE -> Ph.CheckCircleFill
    TipoVeredicto.PIDE_ID -> Ph.IdentificationCard
    TipoVeredicto.RECHAZO -> Ph.XCircleFill
    TipoVeredicto.REPITE -> Ph.ArrowClockwise
}

/** «sin señal» y el ícono (≤ 72 dp) con su anillo: en un pase limpio el anillo se vacía en lo que tarda en cerrarse. */
@Composable
private fun Encabezado(datos: DatosVeredicto, c: BtVeredictoColor, idVeredicto: Long) {
    datos.pastilla?.let { texto ->
        Text(
            texto.uppercase(),
            color = c.letra,
            fontSize = 16.sp,
            fontWeight = FontWeight.Bold,
            fontFamily = Fuentes.Texto,
            modifier = Modifier
                .border(2.dp, c.letra, RoundedCornerShape(50))
                .padding(horizontal = 14.dp, vertical = 6.dp),
        )
        Spacer(Modifier.height(10.dp))
    }
    val progreso = remember(idVeredicto) { Animatable(1f) }
    LaunchedEffect(idVeredicto) {
        if (datos.cierraSolo) progreso.animateTo(0f, tween(ReglasVeredicto.CIERRE_PASE_LIMPIO_MS.toInt(), easing = LinearEasing))
    }
    Box(Modifier.size(80.dp), contentAlignment = Alignment.Center) {
        if (datos.cierraSolo) {
            Canvas(Modifier.fillMaxSize()) {
                val grosor = 3.dp.toPx()
                drawArc(
                    color = c.letra,
                    startAngle = -90f,
                    sweepAngle = 360f * progreso.value,
                    useCenter = false,
                    topLeft = Offset(grosor / 2, grosor / 2),
                    size = Size(size.width - grosor, size.height - grosor),
                    style = Stroke(width = grosor, cap = StrokeCap.Round),
                )
            }
        }
        Icon(iconoDe(datos.tipo), contentDescription = null, tint = c.letra, modifier = Modifier.size(64.dp))
    }
    Spacer(Modifier.height(8.dp))
}

/**
 * La palabra grande: ocupa entre el 85 y el 90 % del ancho disponible (la fuente real se mide con `TextMeasurer`), en una
 * línea si es corta o en renglones balanceados («YA / ENTRÓ»), y nunca más alto que `altoMaximo`. Con la letra del teléfono
 * grande no crece: ya es enorme.
 */
@Composable
private fun Palabra(datos: DatosVeredicto, c: BtVeredictoColor, anchoDisponible: Dp, altoMaximo: Dp) {
    val medidor = rememberTextMeasurer()
    val densidad = LocalDensity.current
    // Sin la letra del teléfono: así lo medido son dp reales y el cálculo no depende de la configuración de cada quien.
    val d1 = remember(densidad.density) { Density(densidad.density, 1f) }
    val lineas = remember(datos.palabra) { ReglasVeredicto.lineasDePalabra(datos.palabra) }
    val estilo = remember { TextStyle(fontFamily = Fuentes.Titulos, fontWeight = FontWeight.Bold, fontSize = 100.sp) }
    val anchos = remember(lineas, d1) {
        lineas.map { medidor.measure(it, style = estilo, softWrap = false, maxLines = 1, density = d1).size.width / d1.density }
    }
    val tamanoDp = ReglasVeredicto.tamanoDePalabraDp(anchos, anchoDisponible.value, altoMaximo.value)
    val tamano = (tamanoDp / densidad.fontScale).sp
    Column(
        Modifier
            .fillMaxWidth()
            .semantics(mergeDescendants = true) {
                liveRegion = LiveRegionMode.Assertive
                contentDescription = descripcionHablada(datos)
            },
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        lineas.forEach { linea ->
            Text(
                linea,
                color = c.letra,
                fontSize = tamano,
                lineHeight = tamano * ReglasVeredicto.INTERLINEADO_PALABRA,
                fontFamily = Fuentes.Titulos,
                fontWeight = FontWeight.Bold,
                textAlign = TextAlign.Center,
                maxLines = 1,
                softWrap = false,
            )
        }
    }
}

/** Lo que lee el lector de pantalla al aparecer: la palabra y quién es. */
private fun descripcionHablada(d: DatosVeredicto): String =
    listOfNotNull(d.palabra, d.nombre, d.seccion, d.filaAsiento, d.subtitulo, d.franja, d.primerEscaneo, d.detalle).joinToString(". ")

@Composable
private fun Subtitulo(datos: DatosVeredicto, c: BtVeredictoColor) {
    datos.subtitulo?.let {
        Spacer(Modifier.height(8.dp))
        Text(
            it,
            color = c.letra,
            fontSize = 22.sp,
            fontWeight = FontWeight.SemiBold,
            fontFamily = Fuentes.Texto,
            textAlign = TextAlign.Center,
            modifier = Modifier.fillMaxWidth(),
        )
    }
}

/** Debajo de la palabra: quién es y dónde va (pase), o por qué no pasa y qué hacer (rechazo y sistema). */
@Composable
private fun Detalles(datos: DatosVeredicto, c: BtVeredictoColor) {
    // La franja de «revisa» va primero: es lo que cambia lo que hace la persona de la puerta.
    datos.franja?.let { franja ->
        Spacer(Modifier.height(12.dp))
        Text(
            franja,
            color = BtVeredicto.Franja.letra,
            fontSize = 24.sp,
            fontWeight = FontWeight.Bold,
            fontFamily = Fuentes.Texto,
            textAlign = TextAlign.Center,
            modifier = Modifier
                .fillMaxWidth()
                .background(BtVeredicto.Franja.fondo, RoundedCornerShape(14.dp))
                .padding(horizontal = 16.dp, vertical = 12.dp),
        )
    }
    datos.primerEscaneo?.let {
        Spacer(Modifier.height(14.dp))
        Linea(it, c, 28.sp, FontWeight.Bold)
    }
    datos.nombre?.let {
        Spacer(Modifier.height(14.dp))
        Linea(it, c, 40.sp, FontWeight.SemiBold, interlineado = 44.sp)
    }
    datos.seccion?.let {
        Spacer(Modifier.height(4.dp))
        Linea(it, c, 32.sp, FontWeight.Bold)
    }
    datos.filaAsiento?.let { Linea(it, c, 24.sp, FontWeight.Medium) }
    datos.tipoDeBoleto?.let {
        Spacer(Modifier.height(10.dp))
        Text(
            it,
            color = c.letra,
            fontSize = 20.sp,
            fontWeight = FontWeight.SemiBold,
            fontFamily = Fuentes.Texto,
            textAlign = TextAlign.Center,
            modifier = Modifier
                .border(2.dp, c.letra.copy(alpha = 0.7f), RoundedCornerShape(50))
                .padding(horizontal = 16.dp, vertical = 6.dp),
        )
    }
    // Rechazo y sistema: el motivo con las palabras de la puerta y qué hacer.
    datos.detalle?.let {
        Spacer(Modifier.height(14.dp))
        Linea(it, c, 26.sp, FontWeight.Bold)
    }
    datos.consejo?.let {
        Spacer(Modifier.height(10.dp))
        Linea(it, c, 22.sp, FontWeight.Medium)
    }
    datos.codigo?.let {
        Spacer(Modifier.height(10.dp))
        Linea("Boleto $it", c, 20.sp, FontWeight.Medium)
    }
}

@Composable
private fun Linea(texto: String, c: BtVeredictoColor, tamano: androidx.compose.ui.unit.TextUnit, peso: FontWeight, interlineado: androidx.compose.ui.unit.TextUnit = androidx.compose.ui.unit.TextUnit.Unspecified) {
    Text(
        texto,
        color = c.letra,
        fontSize = tamano,
        lineHeight = interlineado,
        fontWeight = peso,
        fontFamily = Fuentes.Texto,
        textAlign = TextAlign.Center,
        modifier = Modifier.fillMaxWidth(),
    )
}

/** El botón de abajo (64 dp, ancho completo) y, cuando no pasa, «Llamar a supervisión» (56 dp) a un toque. */
@Composable
private fun Pie(datos: DatosVeredicto, c: BtVeredictoColor, onSiguiente: () -> Unit, onLlamar: () -> Unit, onNoPasa: (() -> Unit)? = null) {
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        BotonDeVeredicto(datos.accion, c, principal = true, onClick = onSiguiente)
        // PIDE ID: si la persona revisa y no pasa, la entrada ya contada se deshace desde aquí, sin ir al historial.
        if (onNoPasa != null) BotonDeVeredicto("No pasa · deshacer entrada", c, principal = false, onClick = onNoPasa, icono = { Ph.ArrowUUpLeft })
        if (datos.puedeLlamar) BotonDeVeredicto("Llamar a supervisión", c, principal = false, onClick = onLlamar, icono = { Ph.Phone })
    }
}

@Composable
private fun BotonDeVeredicto(
    texto: String,
    c: BtVeredictoColor,
    principal: Boolean,
    onClick: () -> Unit,
    icono: (@Composable () -> ImageVector)? = null,
) {
    val forma = RoundedCornerShape(20.dp)
    Row(
        Modifier
            .fillMaxWidth()
            .heightIn(min = if (principal) 64.dp else 56.dp)
            .clip(forma)
            .then(if (principal) Modifier.background(c.letra) else Modifier.border(2.dp, c.letra, forma))
            .clickable(role = Role.Button, onClickLabel = texto, onClick = onClick)
            .padding(horizontal = 20.dp, vertical = 8.dp),
        horizontalArrangement = Arrangement.Center,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        val tinta = if (principal) c.fondo else c.letra
        if (icono != null) {
            Icon(icono(), contentDescription = null, tint = tinta, modifier = Modifier.size(24.dp))
            Spacer(Modifier.width(10.dp))
        }
        Text(
            texto,
            color = tinta,
            fontSize = if (principal) 22.sp else 18.sp,
            fontWeight = FontWeight.Bold,
            fontFamily = Fuentes.Texto,
            textAlign = TextAlign.Center,
        )
    }
}

/** Rayas diagonales suaves: PIDE ID sin señal («sin comprobar») no se confunde con un PASE de un vistazo. */
@Composable
private fun Rayas(color: Color) {
    Canvas(Modifier.fillMaxSize()) {
        val paso = 30.dp.toPx()
        val grosor = 10.dp.toPx()
        var x = -size.height
        while (x < size.width) {
            drawLine(color.copy(alpha = 0.10f), Offset(x, size.height), Offset(x + size.height, 0f), strokeWidth = grosor)
            x += paso
        }
    }
}

// ───────────────────────── Barras del sistema ─────────────────────────

private fun Context.actividad(): Activity? {
    var c: Context? = this
    while (c is ContextWrapper) {
        if (c is Activity) return c
        c = c.baseContext
    }
    return null
}

/** Mientras el veredicto es claro, los íconos de la barra de estado y de navegación van oscuros; al cerrarse vuelven a como estaban. */
@Composable
private fun IconosDeBarraOscuros(oscuros: Boolean) {
    val vista = LocalView.current
    if (vista.isInEditMode) return
    DisposableEffect(oscuros) {
        val ventana = vista.context.actividad()?.window
        val control = ventana?.let { WindowCompat.getInsetsController(it, vista) }
        val estadoAntes = control?.isAppearanceLightStatusBars
        val navegacionAntes = control?.isAppearanceLightNavigationBars
        control?.isAppearanceLightStatusBars = oscuros
        control?.isAppearanceLightNavigationBars = oscuros
        onDispose {
            if (control != null && estadoAntes != null) control.isAppearanceLightStatusBars = estadoAntes
            if (control != null && navegacionAntes != null) control.isAppearanceLightNavigationBars = navegacionAntes
        }
    }
}
