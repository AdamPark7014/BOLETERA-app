package mx.boletera.mobile.ui

import android.os.Build
import android.view.WindowManager
import androidx.activity.compose.LocalActivity
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.relocation.BringIntoViewRequester
import androidx.compose.foundation.relocation.bringIntoViewRequester
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.blur
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.RoundRect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.graphics.Outline
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.PathOperation
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import mx.boletera.mobile.crypto.RotatingTicketCode
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.WalletEvent
import mx.boletera.mobile.data.WalletTicket
import mx.boletera.mobile.ui.comprador.Adaptable
import mx.boletera.mobile.ui.comun.animacionesActivas
import mx.boletera.mobile.ui.comun.destello
import mx.boletera.mobile.ui.comprador.AvisoDeEvento
import mx.boletera.mobile.ui.comprador.avisoDeEvento
import mx.boletera.mobile.ui.comprador.CartelEvento
import mx.boletera.mobile.ui.comprador.AvisoDeCaptura
import mx.boletera.mobile.ui.comprador.CartelDeCaptura
import mx.boletera.mobile.ui.comprador.FranjaDelShow
import mx.boletera.mobile.ui.comprador.rememberAvisoDeCaptura
import mx.boletera.mobile.ui.comprador.ContenidoCentrado
import mx.boletera.mobile.ui.comprador.VisualEvento
import mx.boletera.mobile.ui.comprador.celdasBoleto
import mx.boletera.mobile.ui.comprador.diaLargo
import mx.boletera.mobile.ui.comprador.escalaDeLetra
import mx.boletera.mobile.ui.comprador.etiquetaBoleto
import mx.boletera.mobile.ui.comprador.horaDe
import mx.boletera.mobile.ui.comprador.recintoCorto
import mx.boletera.mobile.ui.comun.Alto
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.Ph
import mx.boletera.mobile.ui.comun.TextoQueSeEncoge
import mx.boletera.mobile.ui.comun.Tipo
import mx.boletera.mobile.ui.comun.seminegrita
import mx.boletera.mobile.ui.comun.tnum
import java.text.SimpleDateFormat
import java.util.Locale

/** La barra de la cuenta atrás: dorado oscuro sobre una pista clara, 4.3 a 1 (pide al menos 3 a 1). Va dentro de la placa blanca del QR. */
val BarraCuentaAtras = Color(0xFF7A6247)
val PistaCuentaAtras = Color(0xFFE4DCCF)

/**
 * Mi boleto como pase de Wallet (SISTEMA-V2 §5.4). Arriba el cuerpo del pase —cartel, nombre, fecha, zona/fila/asiento— y,
 * separado por una perforación con muescas, el talón dorado con la placa blanca del QR (264 dp), «EN VIVO» con el reloj, la
 * barra que se vacía antes de cada cambio de código y el código bajo el QR. Los boletos de la misma compra se pasan con el
 * dedo (el vecino asoma a los lados). La pantalla se pone al brillo máximo mientras se enseña. Dos acciones tonales y el PDF.
 * Con el teléfono horizontal: cuerpo y acciones a la izquierda, talón a la derecha, sin cortes.
 * El QR sigue firmándose en el teléfono (`RotatingTicketCode`): aquí solo cambia cómo se ve.
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
fun TicketScreen(
    evento: WalletEvent,
    boletos: List<WalletTicket>,
    indiceInicial: Int,
    sincronizada: Boolean,
    titularFallback: String?,
    visual: VisualEvento,
    pdfBusy: Boolean = false,
    resendBusy: Boolean = false,
    aviso: String? = null,
    error: String? = null,
    onVolver: () -> Unit,
    onTransferir: (WalletTicket) -> Unit = {},
    onVender: (WalletTicket) -> Unit = {},
    onDescargarPdf: ((WalletTicket) -> Unit)? = null,
    onReenviar: (() -> Unit)? = null,
    /** «Poner nombre» al boleto (el que ve la puerta); null = no se ofrece. */
    onTitular: ((WalletTicket) -> Unit)? = null,
) {
    val activity = LocalActivity.current
    val bt = LocalBt.current
    // Si alguien graba o captura la pantalla con el QR a la vista, se dice (Android 14 y 15).
    val captura = rememberAvisoDeCaptura()

    // Brillo al máximo mientras el QR está en pantalla; al salir se devuelve el que tenía.
    DisposableEffect(Unit) {
        val ventana = activity?.window
        val anterior = ventana?.attributes?.screenBrightness
        ventana?.attributes = ventana?.attributes?.apply {
            screenBrightness = WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_FULL
        }
        onDispose {
            ventana?.attributes = ventana?.attributes?.apply {
                screenBrightness = anterior ?: WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE
            }
        }
    }

    val pager = rememberPagerState(initialPage = indiceInicial.coerceIn(0, (boletos.size - 1).coerceAtLeast(0))) { boletos.size }
    val actual = boletos.getOrNull(pager.currentPage) ?: boletos.firstOrNull() ?: return
    val escala = escalaDeLetra()
    // Lo que sale de la vista queda en «···» (maqueta 07): reenviar al correo y el PDF. Transferir y Reventa son lo de cada día.
    val opciones = buildList {
        if (onReenviar != null) add(OpcionDeBoleto(if (resendBusy) "Enviando a tu correo…" else "Reenviar a mi correo", Ph.EnvelopeSimple, !resendBusy) { onReenviar() })
        if (onDescargarPdf != null) add(OpcionDeBoleto(if (pdfBusy) "Preparando el PDF…" else "Descargar PDF", Ph.DownloadSimple, !pdfBusy) { onDescargarPdf(actual) })
    }
    // Con letra ampliada las acciones van dentro de la página, tras el pase: nada fijo le quita lugar al código.
    val accionesEnPagina = Adaptable.accionesEnPagina(escala)

    BoxWithConstraints(Modifier.fillMaxSize().background(bt.canvas)) {
        FondoDelPase(visual)
        val horizontal = maxWidth > maxHeight
        if (horizontal) {
            ContenidoCentrado {
                Row(Modifier.fillMaxSize().statusBarsPadding()) {
                    Column(Modifier.weight(0.5f).fillMaxHeight()) {
                        BarraSuperior(pager.currentPage + 1, boletos.size, onVolver, opciones)
                        Column(Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(horizontal = Adaptable.Margen)) {
                            CuerpoPase(evento, visual, actual, titularFallback, sincronizada, conMuescas = false, modifier = Modifier.fillMaxWidth(), altoCartel = 56.dp, onTitular = onTitular?.let { f -> { f(actual) } })
                            if (accionesEnPagina) {
                                Spacer(Modifier.height(Esp.S + Esp.Mini))
                                BarraAcciones(actual, pdfBusy, onTransferir, onVender, onDescargarPdf, Modifier, activo = !evento.cancelado)
                                Mensajes(aviso, error, captura)
                                Spacer(Modifier.height(Esp.S + Esp.Mini))
                            }
                        }
                        if (!accionesEnPagina) {
                            Mensajes(aviso, error, captura)
                            BarraAcciones(actual, pdfBusy, onTransferir, onVender, onDescargarPdf, Modifier.padding(horizontal = Adaptable.Margen, vertical = Esp.S), activo = !evento.cancelado)
                        }
                    }
                    HorizontalPager(state = pager, modifier = Modifier.weight(0.5f).fillMaxHeight(), key = { boletos[it].id }) { i ->
                        val b = boletos[i]
                        BoxWithConstraints(Modifier.fillMaxSize()) {
                            val alto = maxHeight
                            val ancho = maxWidth
                            Column(
                                Modifier.fillMaxWidth().heightIn(min = alto).verticalScroll(rememberScrollState()).padding(Esp.M),
                                horizontalAlignment = Alignment.CenterHorizontally,
                                verticalArrangement = Arrangement.Center,
                            ) {
                                // El QR nunca baja de 140 dp; el código y la cuenta atrás van debajo y, si no caben, se desplaza.
                                val lado = minOf(ancho - Esp.XXL, alto - (150f * escala.coerceAtLeast(1f)).dp).coerceIn(140.dp, 264.dp)
                                TalonPase(evento, b, lado, conMuescas = false, modifier = Modifier.fillMaxWidth())
                            }
                        }
                    }
                }
            }
        } else {
            // En tableta vertical la página se centra con tope de ancho (640 dp) y las acciones van pegadas al pase.
            val accionesEnPagina = accionesEnPagina || maxWidth.value >= Adaptable.CORTE_MEDIA
            ContenidoCentrado(maximo = Adaptable.AnchoForma) {
                Column(Modifier.fillMaxSize().statusBarsPadding()) {
                    BarraSuperior(pager.currentPage + 1, boletos.size, onVolver, opciones)
                    HorizontalPager(
                        state = pager,
                        modifier = Modifier.weight(1f).fillMaxWidth(),
                        // El pase vecino asoma a los lados: se nota que hay más boletos sin decirlo.
                        contentPadding = PaddingValues(horizontal = if (boletos.size > 1) Adaptable.Margen + Esp.M else Adaptable.Margen),
                        pageSpacing = Esp.S + Esp.Mini,
                        key = { boletos[it].id },
                    ) { i ->
                        PaginaRetrato(
                            evento, boletos[i], visual, sincronizada, titularFallback,
                            onTitular = onTitular?.let { f -> { f(boletos[i]) } },
                            esActual = pager.currentPage == i,
                            enPagina = if (accionesEnPagina) {
                                {
                                    BarraAcciones(boletos[i], pdfBusy, onTransferir, onVender, onDescargarPdf, Modifier, activo = !evento.cancelado)
                                    Mensajes(aviso, error, captura)
                                }
                            } else null,
                        )
                    }
                    if (!accionesEnPagina) {
                        Mensajes(aviso, error, captura)
                        BarraAcciones(actual, pdfBusy, onTransferir, onVender, onDescargarPdf, Modifier.padding(horizontal = Adaptable.Margen, vertical = Esp.S + 2.dp), activo = !evento.cancelado)
                    }
                }
            }
        }
    }
}

/** El cartel del evento, muy desenfocado y bajo un velo casi opaco: el fondo del pase huele a su evento sin competir con el QR. */
@Composable
private fun FondoDelPase(visual: VisualEvento) {
    val bt = LocalBt.current
    Box(Modifier.fillMaxSize()) {
        CartelEvento(
            visual.imagen,
            visual.tinta,
            Modifier.fillMaxSize().then(if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) Modifier.blur(28.dp) else Modifier),
            anchoPx = 400,
        )
        Box(Modifier.fillMaxSize().background(bt.canvas.copy(alpha = 0.90f)))
    }
}

/* ── Barra superior: volver, «Boleto n de m» con sus puntos y reenviar ── */

private class OpcionDeBoleto(val texto: String, val icono: ImageVector, val activa: Boolean, val onClick: () -> Unit)

@Composable
private fun BarraSuperior(indice: Int, total: Int, onVolver: () -> Unit, opciones: List<OpcionDeBoleto>) {
    val bt = LocalBt.current
    var menuAbierto by remember { mutableStateOf(false) }
    Row(
        Modifier.fillMaxWidth().padding(horizontal = Esp.S, vertical = Esp.S),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(
            Modifier
                .size(Alto.Toque)
                .clip(CircleShape)
                .background(bt.glass)
                .border(1.dp, bt.hairline, CircleShape)
                .clickable(role = Role.Button, onClickLabel = "Volver", onClick = onVolver),
            contentAlignment = Alignment.Center,
        ) { Icon(Ph.ArrowLeft, contentDescription = "Volver", tint = bt.text1, modifier = Modifier.size(22.dp)) }
        Column(Modifier.weight(1f), horizontalAlignment = Alignment.CenterHorizontally) {
            Text(
                etiquetaBoleto(indice, total),
                style = BtLetra.BodyStrong.estilo,
                color = bt.text1,
                textAlign = TextAlign.Center,
                modifier = Modifier.semantics { heading() },
            )
            if (total > 1) {
                Row(Modifier.padding(top = Esp.Mini), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    repeat(total) { i ->
                        Box(Modifier.size(7.dp).background(if (i + 1 == indice) bt.gold else bt.controlLine, CircleShape))
                    }
                }
            }
        }
        Box(Modifier.size(Alto.Toque)) {
            if (opciones.isNotEmpty()) {
                Box(
                    Modifier
                        .size(Alto.Toque)
                        .clip(CircleShape)
                        .background(bt.glass)
                        .border(1.dp, bt.hairline, CircleShape)
                        .clickable(role = Role.Button, onClickLabel = "Más opciones del boleto") { menuAbierto = true },
                    contentAlignment = Alignment.Center,
                ) { Icon(Ph.DotsThree, contentDescription = "Más opciones del boleto", tint = bt.text1, modifier = Modifier.size(24.dp)) }
                DropdownMenu(expanded = menuAbierto, onDismissRequest = { menuAbierto = false }) {
                    opciones.forEach { o ->
                        DropdownMenuItem(
                            text = { Text(o.texto) },
                            leadingIcon = { Icon(o.icono, contentDescription = null, modifier = Modifier.size(20.dp)) },
                            enabled = o.activa,
                            onClick = { menuAbierto = false; o.onClick() },
                        )
                    }
                }
            }
        }
    }
}

/* ── Página en vertical: el pase (cuerpo + talón) y debajo las acciones ── */

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun PaginaRetrato(
    evento: WalletEvent,
    boleto: WalletTicket,
    visual: VisualEvento,
    sincronizada: Boolean,
    titularFallback: String?,
    /** Con letra ampliada: las acciones y los avisos entran a la página, después del pase. */
    enPagina: (@Composable ColumnScope.() -> Unit)? = null,
    onTitular: (() -> Unit)? = null,
    /** Solo la página a la vista sube el QR: si la vecina lo pidiera, el pager se movería solo. */
    esActual: Boolean = true,
) {
    val bt = LocalBt.current
    // Al abrir el boleto el QR queda COMPLETO a la vista (el cartel y los datos suben); quien quiera ver el cartel, desliza hacia arriba.
    val verElQr = remember { BringIntoViewRequester() }
    LaunchedEffect(boleto.id, esActual) {
        if (esActual) {
            delay(450)
            verElQr.bringIntoView()
        }
    }
    BoxWithConstraints(Modifier.fillMaxSize()) {
        // La placa del QR es de 264 dp; en teléfonos angostos cede (nunca baja de 160 dp: se lee en la puerta).
        val lado = (maxWidth - Esp.XL - Esp.XL).coerceIn(160.dp, 264.dp)
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()), horizontalAlignment = Alignment.CenterHorizontally) {
            Column(Modifier.fillMaxWidth().widthIn(max = 380.dp)) {
                val vigente = boleto.esUtilizable && !evento.cancelado
                CuerpoPase(evento, visual, boleto, titularFallback, sincronizada, conMuescas = vigente, modifier = Modifier.fillMaxWidth(), onTitular = onTitular)
                if (vigente) TalonPase(evento, boleto, lado, conMuescas = true, modifier = Modifier.fillMaxWidth().bringIntoViewRequester(verElQr))
            }
            if (enPagina != null) {
                Spacer(Modifier.height(Esp.M))
                Column(Modifier.fillMaxWidth().widthIn(max = 380.dp)) { enPagina() }
            }
            // Sin QR (evento cancelado) no hay código que se renueve: la nota de seguridad sobra.
            if (!evento.cancelado) Text(
                "El código se renueva solo cada ${RotatingTicketCode.ROTATION_SECONDS} s. No lo compartas ni lo captures.",
                modifier = Modifier.fillMaxWidth().widthIn(max = 380.dp).padding(vertical = Esp.M, horizontal = Esp.S),
                style = BtLetra.Caption.estilo,
                color = bt.text2,
                textAlign = TextAlign.Center,
            )
        }
    }
}

/* ── El pase: cuerpo oscuro con muescas + talón dorado ── */

/**
 * Forma de un trozo del pase: esquinas de 28 dp en el lado exterior y, si `conMuescas`, medio círculo recortado en las dos
 * esquinas del lado donde se une con el otro trozo (la perforación). `esCuerpo` = trozo de arriba; si no, el talón de abajo.
 */
private class FormaPase(private val esCuerpo: Boolean, private val conMuescas: Boolean) : Shape {
    override fun createOutline(size: Size, layoutDirection: LayoutDirection, density: Density): Outline {
        val r = with(density) { BtRadio.Xl.toPx() }
        val m = with(density) { 12.dp.toPx() }
        val cero = CornerRadius.Zero
        val redondo = CornerRadius(r)
        val base = Path().apply {
            addRoundRect(
                RoundRect(
                    0f, 0f, size.width, size.height,
                    topLeftCornerRadius = if (esCuerpo || !conMuescas) redondo else cero,
                    topRightCornerRadius = if (esCuerpo || !conMuescas) redondo else cero,
                    bottomRightCornerRadius = if (!esCuerpo || !conMuescas) redondo else cero,
                    bottomLeftCornerRadius = if (!esCuerpo || !conMuescas) redondo else cero,
                ),
            )
        }
        if (!conMuescas) return Outline.Generic(base)
        val y = if (esCuerpo) size.height else 0f
        val corte = Path().apply {
            addOval(Rect(Offset(-m, y - m), Size(2 * m, 2 * m)))
            addOval(Rect(Offset(size.width - m, y - m), Size(2 * m, 2 * m)))
        }
        return Outline.Generic(Path.combine(PathOperation.Difference, base, corte))
    }
}

/** Cartel, nombre, fecha, lugar y zona/fila/asiento. Su letra es siempre la de Noche: el pase es un objeto, no cambia con el tema. */
@Composable
private fun CuerpoPase(
    evento: WalletEvent,
    visual: VisualEvento,
    boleto: WalletTicket,
    titularFallback: String?,
    sincronizada: Boolean,
    conMuescas: Boolean,
    modifier: Modifier = Modifier,
    /** 148 dp en vertical; con el teléfono acostado baja para que zona, fila y asiento se vean sin desplazar. */
    altoCartel: Dp = 148.dp,
    onTitular: (() -> Unit)? = null,
) {
    val n = BtTemas.Noche
    val hoy = remember(evento.startsAt, evento.cancelado) { esHoy(evento.startsAt) && !evento.cancelado }
    Column(
        modifier
            .clip(FormaPase(esCuerpo = true, conMuescas = conMuescas))
            .background(BtPase.Fondo)
            .drawBehind {
                // La perforación: línea punteada por el borde de abajo, entre las dos muescas.
                if (conMuescas) {
                    val y = size.height - 1.dp.toPx()
                    drawLine(
                        color = n.controlLine,
                        start = Offset(24.dp.toPx(), y),
                        end = Offset(size.width - 24.dp.toPx(), y),
                        strokeWidth = 2.dp.toPx(),
                        pathEffect = PathEffect.dashPathEffect(floatArrayOf(6.dp.toPx(), 6.dp.toPx())),
                    )
                }
            },
    ) {
        Box(Modifier.fillMaxWidth().height(altoCartel)) {
            CartelEvento(visual.imagen, visual.tinta, Modifier.matchParentSize(), anchoPx = 900, titulo = evento.title)
            Box(
                Modifier.matchParentSize().background(
                    Brush.verticalGradient(0.45f to Color.Transparent, 1f to BtPase.Fondo),
                ),
            )
            if (hoy) {
                Box(
                    Modifier
                        .align(Alignment.TopEnd)
                        .padding(Esp.S + Esp.Mini)
                        .clip(RoundedCornerShape(BtRadio.Pill))
                        .background(n.goldFill)
                        .padding(horizontal = Esp.S + Esp.Mini, vertical = 4.dp),
                ) { Text("Hoy", color = n.onGold, style = BtLetra.Caption.estilo.seminegrita()) }
            }
        }
        Column(
            // Aire arriba: con el cartel degradado debajo, el nombre del evento no debe quedar pegado ni recortado al borde.
            Modifier.fillMaxWidth().padding(horizontal = Esp.M).padding(top = Esp.S + Esp.Mini, bottom = Esp.M + Esp.Mini),
            verticalArrangement = Arrangement.spacedBy(2.dp),
        ) {
            Text(evento.title, color = n.text1, style = BtLetra.Title.estilo, maxLines = 3, overflow = TextOverflow.Ellipsis, modifier = Modifier.semantics { heading() })
            val fecha = listOfNotNull(diaLargo(evento.startsAt).takeIf { it.isNotEmpty() }, horaDe(evento.startsAt).takeIf { it.isNotEmpty() }).joinToString(" · ")
            if (fecha.isNotEmpty()) Text(fecha, color = n.gold, style = BtLetra.BodyStrong.estilo.tnum(), maxLines = 2, overflow = TextOverflow.Ellipsis)
            recintoCorto(evento.venue)?.takeIf { it.isNotBlank() }?.let {
                Text(it, color = n.text2, style = BtLetra.Callout.estilo, maxLines = 2, overflow = TextOverflow.Ellipsis)
            }
            // Cuenta regresiva en vivo, puertas y «Cómo llegar» (modo día del show), solo con boleto vigente.
            if (boleto.esUtilizable && !evento.cancelado) FranjaDelShow(evento, boleto, onTitular = onTitular)
            val aviso = avisoDeEvento(evento)
            if (aviso != null) AvisoDelEvento(aviso, Modifier.padding(top = Esp.S))
            if (boleto.esUtilizable && !evento.cancelado) {
                CeldasBoleto(boleto)
                LineaTitular(boleto, titularFallback, sincronizada)
            } else if (!evento.cancelado) {
                EstadoNoUtilizable(boleto.status, boleto.ubicacion)
            } else {
                // Cancelado: solo dónde era; el aviso de arriba ya explica por qué no hay QR.
                Text(boleto.ubicacion, style = BtLetra.Callout.estilo, color = n.text2, modifier = Modifier.padding(top = Esp.S))
            }
        }
    }
}

/** Zona, fila y asiento (los que existan): etiqueta pequeña y valor a 20 en SemiBold. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun CeldasBoleto(boleto: WalletTicket) {
    val n = BtTemas.Noche
    val celdas = celdasBoleto(boleto.section, boleto.row, boleto.seatNumber, boleto.gate, boleto.buyerType)
    // Con letra grande las celdas bajan a otro renglón en vez de apretarse y cortarse.
    FlowRow(
        Modifier.fillMaxWidth().padding(top = Esp.S + Esp.Mini),
        horizontalArrangement = Arrangement.spacedBy(Esp.L),
        verticalArrangement = Arrangement.spacedBy(Esp.S),
    ) {
        celdas.forEach { (etiqueta, valor) ->
            Column {
                Text(etiqueta, style = BtLetra.Caption.estilo, color = n.text2)
                Text(valor, modifier = Modifier.padding(top = 2.dp), style = BtLetra.Subhead.estilo.tnum(), color = n.text1)
            }
        }
    }
}

/** «Titular · Ana López · Funciona sin internet» en una línea; lo que no cupo (tipo de boleto, puerta) se le suma. */
@Composable
private fun LineaTitular(boleto: WalletTicket, titularFallback: String?, sincronizada: Boolean) {
    val n = BtTemas.Noche
    val titular = boleto.holderName?.takeIf { it.isNotBlank() } ?: titularFallback
    val celdas = celdasBoleto(boleto.section, boleto.row, boleto.seatNumber, boleto.gate, boleto.buyerType)
    val extras = listOfNotNull(
        boleto.gate?.takeIf { g -> g.isNotBlank() && celdas.none { it.first == "Puerta" } }?.let { "Puerta $it" },
        boleto.ticketType?.takeIf { it.isNotBlank() },
        boleto.buyerType?.takeIf { b -> b.isNotBlank() && celdas.none { it.first == "Tipo" } },
    )
    Text(
        (listOfNotNull(titular?.let { "Titular · $it" }) + extras + (if (sincronizada) "Funciona sin internet" else "Sin conexión, copia guardada")).joinToString(" · "),
        modifier = Modifier.padding(top = Esp.S + Esp.Mini),
        style = BtLetra.Caption.estilo,
        color = if (sincronizada) n.text2 else n.warn,
    )
}

/** El talón dorado: «EN VIVO» con el reloj, la placa blanca del QR, la cuenta atrás y el código. */
@Composable
private fun TalonPase(evento: WalletEvent, boleto: WalletTicket, lado: Dp, conMuescas: Boolean, modifier: Modifier = Modifier) {
    val n = BtTemas.Noche
    if (!boleto.esUtilizable || evento.cancelado) return
    Column(
        modifier
            .clip(FormaPase(esCuerpo = false, conMuescas = conMuescas))
            .background(n.goldFill)
            .padding(horizontal = Esp.M, vertical = Esp.M),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(Esp.S),
    ) {
        QrEnVivo(evento, boleto, lado)
        Text(
            boleto.code,
            style = BtLetra.Callout.estilo.tnum().seminegrita().copy(letterSpacing = 0.8.sp),
            color = n.onGold,
            textAlign = TextAlign.Center,
        )
    }
}

/**
 * «EN VIVO» con el reloj, la placa blanca con el QR y su barra de renovación, y «Se renueva en N s». Lleva su propio reloj (cada
 * 200 ms): solo se redibuja este bloque, no la pantalla entera.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun QrEnVivo(evento: WalletEvent, boleto: WalletTicket, lado: Dp) {
    val n = BtTemas.Noche
    var ahora by remember { mutableLongStateOf(System.currentTimeMillis()) }
    LaunchedEffect(Unit) {
        while (true) {
            delay(200)
            ahora = System.currentTimeMillis()
        }
    }
    val payload = remember(boleto.id, RotatingTicketCode.windowAt(ahora)) {
        RotatingTicketCode.payload(boleto.signingKey, boleto.id, evento.id, ahora)
    }
    val bitmap = remember(payload) { QrRenderer.generar(payload, 512) }
    // Un barrido de 900 ms cada vez que el código cambia (y al abrir); con «Quitar animaciones» no se mueve nada.
    val animar = animacionesActivas()
    val barrido = remember { androidx.compose.animation.core.Animatable(0f) }
    LaunchedEffect(RotatingTicketCode.windowAt(ahora), animar) {
        if (animar) {
            barrido.snapTo(0f)
            barrido.animateTo(1f, androidx.compose.animation.core.tween(900, easing = androidx.compose.animation.core.LinearEasing))
        }
    }
    val restanteMs = RotatingTicketCode.millisUntilNextWindow(ahora)
    val progreso by animateFloatAsState(
        targetValue = restanteMs / (RotatingTicketCode.ROTATION_SECONDS * 1000f),
        label = "cuenta-atras",
    )
    val hora = remember { SimpleDateFormat("HH:mm:ss", Locale.US) }
    Column(Modifier.width(lado), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(Esp.S)) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(8.dp).background(BtPase.EnVivo, CircleShape))
            Spacer(Modifier.width(6.dp))
            Text("EN VIVO", color = n.onGold, style = BtLetra.Overline.estilo, modifier = Modifier.weight(1f))
            Text(hora.format(ahora), color = n.onGold, style = BtLetra.Callout.estilo.tnum())
        }
        Column(
            Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(20.dp))
                // Destello al cambiar de código (cada 15 s): dice «esto está vivo» sin tapar nada. Intensidad baja a propósito:
                // sobre los módulos negros del QR deja ≥ 8:1 de contraste (probado en `DestelloDelQrTest`), lo que cualquier lector resuelve.
                .destello({ barrido.value }, color = Marca.Dorado, intensidad = INTENSIDAD_DESTELLO_QR)
                .background(BtPase.PlacaQr)
                .padding(lado / 16.5f),
            verticalArrangement = Arrangement.spacedBy(lado / 33f),
        ) {
            Image(
                bitmap = bitmap.asImageBitmap(),
                filterQuality = FilterQuality.None,
                contentDescription =
                    "Código de acceso del boleto ${boleto.code}. Cambia cada " +
                        "${RotatingTicketCode.ROTATION_SECONDS} segundos.",
                modifier = Modifier.fillMaxWidth().aspectRatio(1f),
            )
            LinearProgressIndicator(
                progress = { progreso },
                modifier = Modifier.fillMaxWidth().height(4.dp).clip(RoundedCornerShape(2.dp)),
                color = BarraCuentaAtras,
                trackColor = PistaCuentaAtras,
                gapSize = 0.dp,
                drawStopIndicator = {},
            )
        }
        Text("Se renueva en ${(restanteMs / 1000) + 1} s", color = n.onGold, style = BtLetra.Caption.estilo.tnum())
    }
}

/**
 * Fuerza del destello dorado sobre la placa del QR (blanca: un destello blanco no se vería). Más alto tiñe los módulos negros
 * y le resta contraste al lector; con este valor siguen a más de 8:1 (`DestelloDelQrTest`).
 */
internal const val INTENSIDAD_DESTELLO_QR = 0.30f

/** ¿El evento es hoy (día de la Ciudad de México)? Pone la pastilla «Hoy» en el cartel del pase. */
private fun esHoy(iso: String?): Boolean {
    val ms = FormatoEquipo.parseInstante(iso) ?: return false
    return FormatoEquipo.fechaIsoDelDiaMx(ms) == FormatoEquipo.fechaIsoDelDiaMx(System.currentTimeMillis())
}

@Composable
private fun Mensajes(aviso: String?, error: String?, captura: AvisoDeCaptura = AvisoDeCaptura.Ninguno) {
    val bt = LocalBt.current
    CartelDeCaptura(captura)
    aviso?.let {
        Text(it, color = bt.success, style = BtLetra.Callout.estilo, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth().padding(horizontal = Adaptable.Margen, vertical = Esp.Mini))
    }
    error?.let {
        Text(it, color = bt.danger, style = BtLetra.Callout.estilo, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth().padding(horizontal = Adaptable.Margen, vertical = Esp.Mini))
    }
}

/* ── Acciones: Transferir y Reventa (tonales: la acción dorada del boleto es el QR mismo; PDF y reenviar van en «···») ── */

@Composable
private fun BarraAcciones(
    boleto: WalletTicket,
    pdfBusy: Boolean,
    onTransferir: (WalletTicket) -> Unit,
    onVender: (WalletTicket) -> Unit,
    onDescargarPdf: ((WalletTicket) -> Unit)?,
    modifier: Modifier = Modifier,
    /** Falso si el evento se canceló: ya no se transfiere ni se vende. */
    activo: Boolean = true,
) {
    BoxWithConstraints(modifier) {
        BarraAccionesInterna(boleto, pdfBusy, onTransferir, onVender, onDescargarPdf, Adaptable.renglonesDeAcciones(escalaDeLetra(), maxWidth.value), activo)
    }
}

@Composable
private fun BarraAccionesInterna(
    boleto: WalletTicket,
    pdfBusy: Boolean,
    onTransferir: (WalletTicket) -> Unit,
    onVender: (WalletTicket) -> Unit,
    onDescargarPdf: ((WalletTicket) -> Unit)?,
    renglones: Int,
    activo: Boolean = true,
) {
    val modifier = Modifier
    val transferir: @Composable (Modifier) -> Unit = { m ->
        Accion("Transferir", Ph.PaperPlaneTilt, boleto.esUtilizable && activo, m) { onTransferir(boleto) }
    }
    val vender: @Composable (Modifier) -> Unit = { m ->
        Accion("Reventa", Ph.Tag, boleto.esUtilizable && activo, m, descripcion = "Vender este boleto en reventa") { onVender(boleto) }
    }
    when {
        // Letra normal o ampliada: las dos en un renglón, de partes iguales. El PDF y el reenvío viven en «···».
        renglones <= 2 -> Row(modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(Esp.S + 2.dp)) {
            transferir(Modifier.weight(1f)); vender(Modifier.weight(1f))
        }
        // Letra muy grande: una por renglón, a lo ancho.
        else -> Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(Esp.S)) {
            transferir(Modifier.fillMaxWidth()); vender(Modifier.fillMaxWidth())
        }
    }
}

/** Botón tonal de Mi boleto: pastilla de 52 dp como mínimo (crece con la letra), ícono y texto que nunca se parte. */
@Composable
private fun Accion(
    texto: String,
    icono: ImageVector,
    habilitada: Boolean,
    modifier: Modifier,
    descripcion: String = texto,
    onClick: () -> Unit,
) {
    val bt = LocalBt.current
    val forma = RoundedCornerShape(BtRadio.Pill)
    Row(
        modifier
            .heightIn(min = Alto.Boton)
            .alpha(if (habilitada) 1f else 0.4f)
            .clip(forma)
            // En Marfil el tonal es blanco con borde firme: sobre el fondo claro un gris casi igual al fondo no se vería.
            .background(if (bt.oscuro) bt.surface4 else bt.surface2)
            .border(1.dp, if (bt.oscuro) bt.line else bt.controlLine, forma)
            .semantics(mergeDescendants = true) { contentDescription = descripcion }
            .clickable(enabled = habilitada, role = Role.Button, onClick = onClick)
            .padding(horizontal = Esp.S + 2.dp, vertical = Esp.S),
        horizontalArrangement = Arrangement.Center,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(icono, contentDescription = null, tint = bt.text1, modifier = Modifier.size(20.dp))
        Spacer(Modifier.width(6.dp))
        // Una sola palabra que nunca se parte a media palabra («Transferi / r»): si no cabe, se encoge.
        TextoQueSeEncoge(texto, style = Tipo.Secundario.seminegrita(), color = bt.text1, modifier = Modifier.weight(1f, fill = false))
    }
}

@Composable
private fun EstadoNoUtilizable(status: String, ubicacion: String, modifier: Modifier = Modifier) {
    val n = BtTemas.Noche
    val (titulo, detalle) = when (status.uppercase()) {
        "USED" -> "Ya se usó" to "Este boleto se escaneó en la puerta."
        "REFUNDED" -> "Reembolsado" to "Se devolvió el importe; ya no da acceso."
        "CANCELLED" -> "Cancelado" to "Este boleto quedó cancelado."
        "TRANSFERRED" -> "Transferido" to "El código lo tiene ahora otra cuenta."
        else -> "No disponible" to "Este boleto no está activo ($status)."
    }
    Column(
        modifier.fillMaxWidth().padding(top = Esp.M),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Text(titulo, style = BtLetra.Headline.estilo, color = n.text1)
        Text(detalle, style = BtLetra.Callout.estilo, color = n.text2)
        Text(ubicacion, style = BtLetra.Callout.estilo, color = n.text2)
    }
}


/** Tarjeta del aviso del evento (cancelado en rojo, nueva fecha en dorado): título corto y qué hacer, sin ocupar más que lo necesario. */
@Composable
private fun AvisoDelEvento(aviso: AvisoDeEvento, modifier: Modifier = Modifier) {
    val n = BtTemas.Noche
    val color = if (aviso.cancelado) Color(0xFFE5746B) else n.gold
    Column(
        modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(color.copy(alpha = 0.14f))
            .border(1.dp, color.copy(alpha = 0.45f), RoundedCornerShape(16.dp))
            .padding(Esp.S + Esp.Mini),
        verticalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Esp.S)) {
            Icon(if (aviso.cancelado) Ph.CalendarX else Ph.CalendarBlank, null, tint = color, modifier = Modifier.size(20.dp))
            Text(aviso.titulo, style = BtLetra.BodyStrong.estilo, color = color)
        }
        Text(aviso.detalle, style = BtLetra.Callout.estilo, color = n.text1)
    }
}
