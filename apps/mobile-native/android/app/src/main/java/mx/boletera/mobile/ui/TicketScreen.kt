package mx.boletera.mobile.ui

import android.view.WindowManager
import androidx.activity.compose.LocalActivity
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.automirrored.outlined.ArrowForward
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material.icons.outlined.FileDownload
import androidx.compose.material.icons.outlined.Sell
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import mx.boletera.mobile.crypto.RotatingTicketCode
import mx.boletera.mobile.data.WalletEvent
import mx.boletera.mobile.data.WalletTicket
import mx.boletera.mobile.ui.comprador.CartelEvento
import mx.boletera.mobile.ui.comprador.MedidasComprador
import mx.boletera.mobile.ui.comprador.Tnum
import mx.boletera.mobile.ui.comprador.VisualEvento
import mx.boletera.mobile.ui.comprador.celdasBoleto
import mx.boletera.mobile.ui.comprador.diaYHora
import mx.boletera.mobile.ui.comprador.recintoCorto

private val Papel = Color(0xFFF5F2EB)
private val TintaPapel = Color(0xFF111111)
private val SuavePapel = Color(0xFF6B6359)
private val CortePapel = Color(0xFFD8CFC2)

/** La barra de cuenta atrás: dorado oscuro sobre papel claro, 4.3 a 1 contra la pista (pide al menos 3 a 1). */
val BarraCuentaAtras = Color(0xFF7A6247)
val PistaCuentaAtras = Color(0xFFE4DCCF)

/**
 * Mi boleto (maqueta «4 · Comprador: Mi boleto», ronda 2 del capataz n.º 54 a 58): los boletos de la
 * misma compra se pasan con el dedo (pager con puntos), el QR ocupa el alto que sobra para que quepa
 * sin desplazar, y las tres acciones —Transferir, Vender, PDF— quedan fijas abajo, siempre a la vista.
 * Con el teléfono horizontal: datos y acciones a la izquierda, QR a la derecha.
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
) {
    val activity = LocalActivity.current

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

    BoxWithConstraints(Modifier.fillMaxSize().background(Marca.Fondo)) {
        val horizontal = maxWidth > maxHeight
        if (horizontal) {
            Row(Modifier.fillMaxSize()) {
                Column(Modifier.weight(0.5f).fillMaxHeight()) {
                    BarraSuperior(pager.currentPage + 1, boletos.size, onVolver, onReenviar, resendBusy)
                    Column(Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(horizontal = 16.dp)) {
                        EncabezadoBoleto(evento, visual, actual, titularFallback, sincronizada, redondeoInferior = true)
                    }
                    Mensajes(aviso, error)
                    BarraAcciones(actual, pdfBusy, onTransferir, onVender, onDescargarPdf, Modifier.padding(horizontal = 16.dp, vertical = 8.dp))
                }
                HorizontalPager(state = pager, modifier = Modifier.weight(0.5f).fillMaxHeight(), key = { boletos[it].id }) { i ->
                    val b = boletos[i]
                    BoxWithConstraints(Modifier.fillMaxSize().padding(16.dp), contentAlignment = Alignment.Center) {
                        if (b.esUtilizable) {
                            val lado = minOf(maxWidth, maxHeight - 64.dp).coerceIn(140.dp, 300.dp)
                            Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                BloqueQr(evento, b, lado, tintaTexto = Marca.Tinta)
                                Text(b.code, fontSize = 12.sp, fontFamily = FontFamily.Monospace, color = Marca.TintaSuave)
                            }
                        } else {
                            EstadoNoUtilizable(b.status, b.ubicacion, Modifier.clip(RoundedCornerShape(22.dp)).background(Papel))
                        }
                    }
                }
            }
        } else {
            Column(Modifier.fillMaxSize()) {
                BarraSuperior(pager.currentPage + 1, boletos.size, onVolver, onReenviar, resendBusy)
                HorizontalPager(
                    state = pager,
                    modifier = Modifier.weight(1f).fillMaxWidth(),
                    pageSpacing = 12.dp,
                    key = { boletos[it].id },
                ) { i ->
                    PaginaRetrato(evento, boletos[i], visual, sincronizada, titularFallback)
                }
                Mensajes(aviso, error)
                BarraAcciones(actual, pdfBusy, onTransferir, onVender, onDescargarPdf, Modifier.padding(horizontal = MedidasComprador.MargenH, vertical = 10.dp))
            }
        }
    }
}

/* ── Barra superior: volver, «Boleto n de m» con sus puntos y el menú ── */

@Composable
private fun BarraSuperior(indice: Int, total: Int, onVolver: () -> Unit, onReenviar: (() -> Unit)?, resendBusy: Boolean) {
    var menu by remember { mutableStateOf(false) }
    Row(Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        IconButton(onClick = onVolver, modifier = Modifier.size(48.dp)) {
            Icon(Icons.AutoMirrored.Outlined.ArrowBack, contentDescription = "Volver", tint = Marca.Tinta)
        }
        Column(Modifier.weight(1f), horizontalAlignment = Alignment.CenterHorizontally) {
            Text(
                if (total > 1) "Boleto $indice de $total" else "Tu boleto",
                style = Tnum,
                fontSize = 15.sp,
                fontWeight = FontWeight.SemiBold,
                color = Marca.Tinta,
                modifier = Modifier.semantics { heading() },
            )
            if (total > 1) {
                Row(Modifier.padding(top = 4.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    repeat(total) { i ->
                        Box(
                            Modifier
                                .size(7.dp)
                                .background(if (i + 1 == indice) Marca.DoradoSuave else Marca.Borde, CircleShape),
                        )
                    }
                }
            }
        }
        Box(Modifier.size(48.dp)) {
            if (onReenviar != null) {
                IconButton(onClick = { menu = true }, modifier = Modifier.size(48.dp)) {
                    Icon(Icons.Filled.MoreVert, contentDescription = "Más opciones", tint = Marca.Tinta)
                }
                DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                    DropdownMenuItem(
                        text = { Text(if (resendBusy) "Enviando…" else "Reenviar a mi correo") },
                        enabled = !resendBusy,
                        onClick = { menu = false; onReenviar() },
                    )
                }
            }
        }
    }
}

/* ── Página en vertical: la tarjeta de papel con el QR que ocupa el alto que sobra ── */

@Composable
private fun PaginaRetrato(
    evento: WalletEvent,
    boleto: WalletTicket,
    visual: VisualEvento,
    sincronizada: Boolean,
    titularFallback: String?,
) {
    // Con letra grande las partes de texto crecen y el QR cede: nunca baja de 160 dp (se lee en la puerta).
    val escala = maxOf(1f, LocalDensity.current.fontScale)
    BoxWithConstraints(Modifier.fillMaxSize()) {
        val reservado = (RESERVADO_RETRATO * escala).dp
        val lado = minOf(maxWidth - 80.dp, maxHeight - reservado).coerceIn(160.dp, 300.dp)
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = MedidasComprador.MargenH)) {
            Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(22.dp)).background(Papel)) {
                EncabezadoCartel(evento, visual, tamano = 26)
                if (boleto.esUtilizable) {
                    CeldasBoleto(boleto)
                    CortePunteado()
                    Column(
                        Modifier.fillMaxWidth().padding(start = MedidasComprador.MargenH, end = MedidasComprador.MargenH, top = 6.dp, bottom = 12.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        BloqueQr(evento, boleto, lado)
                        LineaTitular(boleto, titularFallback, sincronizada)
                        Text(boleto.code, fontSize = 12.sp, fontFamily = FontFamily.Monospace, color = SuavePapel)
                    }
                } else {
                    EstadoNoUtilizable(boleto.status, boleto.ubicacion)
                }
            }
            Text(
                "Una captura no sirve: el código cambia cada ${RotatingTicketCode.ROTATION_SECONDS} s.",
                modifier = Modifier.fillMaxWidth().padding(vertical = 10.dp),
                fontSize = 12.sp,
                color = Color(0xFF9A9388),
                textAlign = TextAlign.Center,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

/** Alto, en dp, de todo lo que rodea al QR en la tarjeta (cartel, celdas, corte, cuenta atrás, titular, código, pie). */
private const val RESERVADO_RETRATO = 330f

/* ── Piezas de la tarjeta ── */

@Composable
private fun EncabezadoCartel(evento: WalletEvent, visual: VisualEvento, tamano: Int) {
    Box(Modifier.fillMaxWidth()) {
        CartelEvento(visual.imagen, visual.tinta, Modifier.matchParentSize(), anchoPx = 900)
        Box(
            Modifier.matchParentSize().background(
                Brush.verticalGradient(listOf(Color.Black.copy(alpha = 0.40f), Color.Black.copy(alpha = 0.72f))),
            ),
        )
        Column(Modifier.padding(horizontal = MedidasComprador.MargenH, vertical = 12.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(
                evento.title,
                fontFamily = Fuentes.Titulos,
                fontWeight = FontWeight.Bold,
                fontSize = tamano.sp,
                lineHeight = (tamano + 2).sp,
                color = Color(0xFFF5F2EB),
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
            )
            Text(
                listOfNotNull(diaYHora(evento.startsAt).takeIf { it.isNotEmpty() }, recintoCorto(evento.venue)).joinToString(" · "),
                style = Tnum,
                fontSize = 13.sp,
                color = Color(0xFFEDE3D3),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

/** Zona, fila y asiento (los que existan) en grande. */
@Composable
private fun CeldasBoleto(boleto: WalletTicket) {
    val celdas = celdasBoleto(boleto.section, boleto.row, boleto.seatNumber, boleto.gate, boleto.buyerType)
    Row(Modifier.fillMaxWidth().padding(horizontal = MedidasComprador.MargenH, vertical = 10.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        celdas.forEach { (etiqueta, valor) ->
            Column(Modifier.weight(1f)) {
                Text(etiqueta, fontSize = 12.sp, color = SuavePapel)
                Text(
                    valor,
                    modifier = Modifier.padding(top = 2.dp),
                    style = Tnum,
                    fontSize = 18.sp,
                    fontWeight = FontWeight.Bold,
                    color = TintaPapel,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
    }
}

/** «Comprador Demo · funciona sin señal» en una línea; lo que no cupo (tipo de boleto, puerta) se le suma. */
@Composable
private fun LineaTitular(boleto: WalletTicket, titularFallback: String?, sincronizada: Boolean) {
    val titular = boleto.holderName?.takeIf { it.isNotBlank() } ?: titularFallback
    val celdas = celdasBoleto(boleto.section, boleto.row, boleto.seatNumber, boleto.gate, boleto.buyerType)
    val extras = listOfNotNull(
        boleto.gate?.takeIf { g -> g.isNotBlank() && celdas.none { it.first == "Puerta" } }?.let { "Puerta $it" },
        boleto.ticketType?.takeIf { it.isNotBlank() },
        boleto.buyerType?.takeIf { b -> b.isNotBlank() && celdas.none { it.first == "Tipo" } },
    )
    Text(
        (listOfNotNull(titular) + extras + (if (sincronizada) "funciona sin señal" else "sin conexión, copia guardada")).joinToString(" · "),
        fontSize = 13.sp,
        color = if (sincronizada) SuavePapel else Color(0xFF8A5A00),
        textAlign = TextAlign.Center,
        maxLines = 2,
        overflow = TextOverflow.Ellipsis,
    )
}

/** Cartel, celdas y titular en un solo bloque: lo que va a la izquierda con el teléfono horizontal. */
@Composable
private fun EncabezadoBoleto(
    evento: WalletEvent,
    visual: VisualEvento,
    boleto: WalletTicket,
    titularFallback: String?,
    sincronizada: Boolean,
    redondeoInferior: Boolean,
) {
    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(if (redondeoInferior) 22.dp else 0.dp)).background(Papel)) {
        EncabezadoCartel(evento, visual, tamano = 22)
        if (boleto.esUtilizable) {
            CeldasBoleto(boleto)
            Box(Modifier.fillMaxWidth().padding(horizontal = MedidasComprador.MargenH).padding(bottom = 12.dp)) {
                LineaTitular(boleto, titularFallback, sincronizada)
            }
        } else {
            EstadoNoUtilizable(boleto.status, boleto.ubicacion)
        }
    }
}

/**
 * El QR blanco con su cuenta atrás. Lleva su propio reloj (cada 200 ms): solo se redibuja este bloque,
 * no la pantalla entera.
 */
@Composable
private fun BloqueQr(evento: WalletEvent, boleto: WalletTicket, lado: Dp, tintaTexto: Color = Color(0xFF3D362D)) {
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
    val restanteMs = RotatingTicketCode.millisUntilNextWindow(ahora)
    val progreso by animateFloatAsState(
        targetValue = restanteMs / (RotatingTicketCode.ROTATION_SECONDS * 1000f),
        label = "cuenta-atras",
    )
    Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Box(Modifier.size(lado).background(Color.White, RoundedCornerShape(8.dp)).padding(8.dp)) {
            Image(
                bitmap = bitmap.asImageBitmap(),
                filterQuality = FilterQuality.None,
                contentDescription =
                    "Código de acceso del boleto ${boleto.code}. Cambia cada " +
                        "${RotatingTicketCode.ROTATION_SECONDS} segundos.",
                modifier = Modifier.fillMaxSize(),
            )
        }
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            LinearProgressIndicator(
                progress = { progreso },
                modifier = Modifier.width(120.dp).height(4.dp).clip(RoundedCornerShape(2.dp)),
                color = BarraCuentaAtras,
                trackColor = PistaCuentaAtras,
                gapSize = 0.dp,
                drawStopIndicator = {},
            )
            Text(
                "Cambia en ${(restanteMs / 1000) + 1} s",
                style = Tnum,
                fontSize = 14.sp,
                color = tintaTexto,
            )
        }
    }
}

/** Línea punteada con las dos muescas del corte, del color del fondo. */
@Composable
private fun CortePunteado() {
    Canvas(Modifier.fillMaxWidth().height(22.dp)) {
        val y = size.height / 2
        drawLine(
            color = CortePapel,
            start = Offset(16.dp.toPx(), y),
            end = Offset(size.width - 16.dp.toPx(), y),
            strokeWidth = 2.dp.toPx(),
            pathEffect = PathEffect.dashPathEffect(floatArrayOf(7.dp.toPx(), 6.dp.toPx())),
        )
        drawCircle(Marca.Fondo, radius = 11.dp.toPx(), center = Offset(0f, y))
        drawCircle(Marca.Fondo, radius = 11.dp.toPx(), center = Offset(size.width, y))
    }
}

@Composable
private fun Mensajes(aviso: String?, error: String?) {
    aviso?.let {
        Text(it, color = Marca.Exito, fontSize = 13.sp, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth().padding(horizontal = MedidasComprador.MargenH, vertical = 4.dp), maxLines = 2)
    }
    error?.let {
        Text(it, color = Marca.Peligro, fontSize = 13.sp, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth().padding(horizontal = MedidasComprador.MargenH, vertical = 4.dp), maxLines = 2)
    }
}

/* ── Acciones fijas: Transferir, Vender y PDF ── */

/**
 * Sin Google Wallet todavía (la app no tiene esa integración): el tercer botón es «PDF».
 * Las acciones son del boleto que se está viendo.
 */
@Composable
private fun BarraAcciones(
    boleto: WalletTicket,
    pdfBusy: Boolean,
    onTransferir: (WalletTicket) -> Unit,
    onVender: (WalletTicket) -> Unit,
    onDescargarPdf: ((WalletTicket) -> Unit)?,
    modifier: Modifier = Modifier,
) {
    Row(modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        Accion("Transferir", Icons.AutoMirrored.Outlined.ArrowForward, boleto.esUtilizable, Modifier.weight(1f)) { onTransferir(boleto) }
        Accion("Vender", Icons.Outlined.Sell, boleto.esUtilizable, Modifier.weight(1f)) { onVender(boleto) }
        Accion(
            if (pdfBusy) "…" else "PDF",
            Icons.Outlined.FileDownload,
            onDescargarPdf != null && !pdfBusy,
            Modifier.weight(1f),
            descripcion = "Descargar PDF",
        ) { onDescargarPdf?.invoke(boleto) }
    }
}

@Composable
private fun Accion(
    texto: String,
    icono: ImageVector,
    habilitada: Boolean,
    modifier: Modifier,
    descripcion: String = texto,
    onClick: () -> Unit,
) {
    Row(
        modifier
            .height(MedidasComprador.AltoBoton)
            .alpha(if (habilitada) 1f else 0.4f)
            .clip(RoundedCornerShape(MedidasComprador.RadioBoton))
            .background(Color(0xFF111111))
            .border(1.dp, Marca.Dorado.copy(alpha = 0.6f), RoundedCornerShape(MedidasComprador.RadioBoton))
            .semantics(mergeDescendants = true) { contentDescription = descripcion }
            .clickable(enabled = habilitada, role = Role.Button, onClick = onClick)
            .padding(horizontal = 6.dp),
        horizontalArrangement = Arrangement.Center,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(icono, contentDescription = null, tint = Marca.DoradoSuave, modifier = Modifier.size(20.dp))
        Spacer(Modifier.width(6.dp))
        Text(texto, fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = Marca.Tinta, maxLines = 1)
    }
}

@Composable
private fun EstadoNoUtilizable(status: String, ubicacion: String, modifier: Modifier = Modifier) {
    val (titulo, detalle) = when (status.uppercase()) {
        "USED" -> "Ya se usó" to "Este boleto se escaneó en la puerta."
        "REFUNDED" -> "Reembolsado" to "Se devolvió el importe; ya no da acceso."
        "CANCELLED" -> "Cancelado" to "Este boleto quedó cancelado."
        "TRANSFERRED" -> "Transferido" to "El código lo tiene ahora otra cuenta."
        else -> "No disponible" to "Este boleto no está activo ($status)."
    }
    Column(
        modifier.fillMaxWidth().padding(24.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Text(titulo, fontSize = 22.sp, fontWeight = FontWeight.Bold, color = TintaPapel)
        Text(detalle, fontSize = 14.sp, color = SuavePapel, textAlign = TextAlign.Center)
        Text(ubicacion, fontSize = 14.sp, color = SuavePapel)
    }
}
