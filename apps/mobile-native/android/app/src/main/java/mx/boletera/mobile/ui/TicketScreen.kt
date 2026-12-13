package mx.boletera.mobile.ui

import android.view.WindowManager
import androidx.activity.compose.LocalActivity
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.automirrored.outlined.ArrowForward
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowLeft
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowRight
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
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import mx.boletera.mobile.crypto.RotatingTicketCode
import mx.boletera.mobile.data.WalletEvent
import mx.boletera.mobile.data.WalletTicket
import mx.boletera.mobile.ui.comprador.CartelEvento
import mx.boletera.mobile.ui.comprador.Tnum
import mx.boletera.mobile.ui.comprador.VisualEvento
import mx.boletera.mobile.ui.comprador.celdasBoleto
import mx.boletera.mobile.ui.comprador.diaYHora

private val Papel = Color(0xFFF5F2EB)
private val TintaPapel = Color(0xFF111111)
private val SuavePapel = Color(0xFF6B6359)
private val CortePapel = Color(0xFFD8CFC2)

/**
 * Mi boleto (maqueta «4 · Comprador: Mi boleto»): tarjeta con la tinta del evento, zona/fila/asiento
 * en grande, el QR rotativo en blanco con su cuenta atrás, y tres acciones: transferir, vender y PDF.
 * El QR sigue firmándose en el teléfono (`RotatingTicketCode`): aquí solo cambia cómo se ve.
 */
@Composable
fun TicketScreen(
    evento: WalletEvent,
    boleto: WalletTicket,
    sincronizada: Boolean,
    titularFallback: String?,
    visual: VisualEvento,
    indice: Int = 1,
    total: Int = 1,
    onAnterior: (() -> Unit)? = null,
    onSiguiente: (() -> Unit)? = null,
    pdfBusy: Boolean = false,
    resendBusy: Boolean = false,
    aviso: String? = null,
    error: String? = null,
    onVolver: () -> Unit,
    onTransferir: () -> Unit = {},
    onVender: () -> Unit = {},
    onDescargarPdf: (() -> Unit)? = null,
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
    val titular = boleto.holderName?.takeIf { it.isNotBlank() } ?: titularFallback
    val celdas = celdasBoleto(boleto.section, boleto.row, boleto.seatNumber, boleto.gate, boleto.buyerType)
    // Lo que no cupo en las tres celdas grandes (puerta, tipo de boleto) va en una línea chica.
    val extras = listOfNotNull(
        boleto.gate?.takeIf { g -> g.isNotBlank() && celdas.none { it.first == "Puerta" } }?.let { "Puerta $it" },
        boleto.ticketType?.takeIf { it.isNotBlank() },
        boleto.buyerType?.takeIf { b -> b.isNotBlank() && celdas.none { it.first == "Tipo" } },
    )

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(Marca.Fondo)
            .verticalScroll(rememberScrollState()),
    ) {
        // Barra superior: volver, «Boleto 1 de 2» y, si hay varios, pasar al otro.
        Row(
            Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            IconButton(onClick = onVolver, modifier = Modifier.size(48.dp)) {
                Icon(Icons.AutoMirrored.Outlined.ArrowBack, contentDescription = "Volver a Boletos", tint = Marca.Tinta)
            }
            Spacer(Modifier.weight(1f))
            if (total > 1) {
                IconButton(onClick = { onAnterior?.invoke() }, enabled = onAnterior != null, modifier = Modifier.size(48.dp)) {
                    Icon(
                        Icons.AutoMirrored.Outlined.KeyboardArrowLeft,
                        contentDescription = "Boleto anterior",
                        tint = if (onAnterior != null) Marca.Tinta else Marca.Borde,
                    )
                }
            }
            Text(
                "Boleto $indice de $total",
                style = Tnum,
                fontSize = 14.sp,
                color = Marca.TintaSuave,
                modifier = Modifier.semantics { heading() },
            )
            if (total > 1) {
                IconButton(onClick = { onSiguiente?.invoke() }, enabled = onSiguiente != null, modifier = Modifier.size(48.dp)) {
                    Icon(
                        Icons.AutoMirrored.Outlined.KeyboardArrowRight,
                        contentDescription = "Boleto siguiente",
                        tint = if (onSiguiente != null) Marca.Tinta else Marca.Borde,
                    )
                }
            }
            Spacer(Modifier.weight(1f))
            Spacer(Modifier.size(48.dp))
        }

        // La tarjeta del boleto.
        Column(
            Modifier
                .padding(horizontal = 20.dp, vertical = 8.dp)
                .fillMaxWidth()
                .clip(RoundedCornerShape(22.dp))
                .background(Papel),
        ) {
            Box(Modifier.fillMaxWidth()) {
                CartelEvento(visual.imagen, visual.tinta, Modifier.matchParentSize(), anchoPx = 900)
                Box(
                    Modifier.matchParentSize().background(
                        Brush.verticalGradient(listOf(Color.Black.copy(alpha = 0.30f), Color.Black.copy(alpha = 0.62f))),
                    ),
                )
                Column(Modifier.padding(horizontal = 20.dp, vertical = 14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text(
                        evento.title,
                        fontFamily = Fuentes.Titulos,
                        fontWeight = FontWeight.Bold,
                        fontSize = 28.sp,
                        lineHeight = 30.sp,
                        color = Color(0xFFF5F2EB),
                        maxLines = 3,
                        overflow = TextOverflow.Ellipsis,
                    )
                    Text(
                        listOfNotNull(diaYHora(evento.startsAt).takeIf { it.isNotEmpty() }, evento.venue).joinToString(" · "),
                        style = Tnum,
                        fontSize = 14.sp,
                        color = Color(0xFFEDE3D3),
                    )
                }
            }

            if (boleto.esUtilizable) {
                Row(
                    Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 14.dp),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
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
                CortePunteado()
                Column(
                    Modifier.fillMaxWidth().padding(start = 20.dp, end = 20.dp, top = 10.dp, bottom = 14.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    Box(
                        Modifier
                            .fillMaxWidth(0.72f)
                            .widthIn(max = 248.dp)
                            .aspectRatio(1f)
                            .background(Color.White, RoundedCornerShape(8.dp))
                            .padding(10.dp),
                    ) {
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
                            color = Marca.Dorado,
                            trackColor = Color(0xFFE4DCCF),
                            gapSize = 0.dp,
                            drawStopIndicator = {},
                        )
                        Text(
                            "Cambia en ${(restanteMs / 1000) + 1} s",
                            style = Tnum,
                            fontSize = 14.sp,
                            color = Color(0xFF3D362D),
                        )
                    }
                    Text(
                        buildString {
                            titular?.let { append(it).append(" · ") }
                            append(if (sincronizada) "funciona sin señal" else "sin conexión, copia guardada")
                        },
                        fontSize = 13.sp,
                        color = if (sincronizada) SuavePapel else Color(0xFF8A5A00),
                        textAlign = TextAlign.Center,
                    )
                    if (extras.isNotEmpty()) {
                        Text(extras.joinToString(" · "), fontSize = 13.sp, color = SuavePapel, textAlign = TextAlign.Center)
                    }
                    Text(
                        boleto.code,
                        fontSize = 12.sp,
                        fontFamily = FontFamily.Monospace,
                        color = SuavePapel,
                    )
                }
            } else {
                EstadoNoUtilizable(boleto.status, ubicacion = boleto.ubicacion)
            }
        }

        // Acciones cuadradas.
        Row(
            Modifier.padding(horizontal = 20.dp).padding(top = 10.dp).fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            AccionCuadrada("Transferir", Icons.AutoMirrored.Outlined.ArrowForward, boleto.esUtilizable, Modifier.weight(1f), onTransferir)
            AccionCuadrada("Vender", Icons.Outlined.Sell, boleto.esUtilizable, Modifier.weight(1f), onVender)
            // Sin Google Wallet en la app todavía: en su lugar, el PDF.
            AccionCuadrada(
                if (pdfBusy) "Descargando…" else "Descargar PDF",
                Icons.Outlined.FileDownload,
                onDescargarPdf != null && !pdfBusy,
                Modifier.weight(1f),
                onDescargarPdf ?: {},
            )
        }

        aviso?.let {
            Text(it, color = Marca.Exito, fontSize = 13.sp, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 8.dp))
        }
        error?.let {
            Text(it, color = Marca.Peligro, fontSize = 13.sp, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 8.dp))
        }
        if (onReenviar != null) {
            TextButton(
                onClick = onReenviar,
                enabled = !resendBusy,
                modifier = Modifier.align(Alignment.CenterHorizontally).heightIn(min = 48.dp),
            ) {
                Text(if (resendBusy) "Enviando…" else "Reenviar los boletos a mi correo", color = Marca.DoradoSuave, fontSize = 14.sp)
            }
        }
        Text(
            "El brillo sube solo para que la puerta lo lea. Una captura de pantalla no sirve para entrar: el código caduca en ${RotatingTicketCode.ROTATION_SECONDS} segundos.",
            modifier = Modifier.padding(horizontal = 28.dp, vertical = 12.dp).padding(bottom = 16.dp),
            fontSize = 13.sp,
            lineHeight = 18.sp,
            color = Color(0xFF9A9388),
            textAlign = TextAlign.Center,
        )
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
private fun AccionCuadrada(
    texto: String,
    icono: ImageVector,
    habilitada: Boolean,
    modifier: Modifier,
    onClick: () -> Unit,
) {
    Column(
        modifier
            .heightIn(min = 76.dp)
            .alpha(if (habilitada) 1f else 0.4f)
            .clip(RoundedCornerShape(16.dp))
            .background(Color(0xFF111111))
            .border(1.dp, Color(0xFF2A2A2A), RoundedCornerShape(16.dp))
            .clickable(enabled = habilitada, role = Role.Button, onClick = onClick)
            .padding(horizontal = 6.dp, vertical = 10.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(6.dp, Alignment.CenterVertically),
    ) {
        Icon(icono, contentDescription = null, tint = Marca.DoradoSuave, modifier = Modifier.size(22.dp))
        Text(
            texto,
            fontSize = 13.sp,
            fontWeight = FontWeight.SemiBold,
            color = Marca.Tinta,
            textAlign = TextAlign.Center,
            maxLines = 2,
        )
    }
}

@Composable
private fun EstadoNoUtilizable(status: String, ubicacion: String) {
    val (titulo, detalle) = when (status.uppercase()) {
        "USED" -> "Ya se usó" to "Este boleto se escaneó en la puerta."
        "REFUNDED" -> "Reembolsado" to "Se devolvió el importe; ya no da acceso."
        "CANCELLED" -> "Cancelado" to "Este boleto quedó cancelado."
        "TRANSFERRED" -> "Transferido" to "El código lo tiene ahora otra cuenta."
        else -> "No disponible" to "Este boleto no está activo ($status)."
    }
    Column(
        Modifier.fillMaxWidth().padding(24.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Text(titulo, fontSize = 22.sp, fontWeight = FontWeight.Bold, color = TintaPapel)
        Text(detalle, fontSize = 14.sp, color = SuavePapel, textAlign = TextAlign.Center)
        Text(ubicacion, fontSize = 14.sp, color = SuavePapel)
    }
}
