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
import androidx.compose.material.icons.outlined.Email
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
import mx.boletera.mobile.ui.comprador.Adaptable
import mx.boletera.mobile.ui.comprador.CartelEvento
import mx.boletera.mobile.ui.comprador.ContenidoCentrado
import mx.boletera.mobile.ui.comprador.MedidasComprador
import mx.boletera.mobile.ui.comprador.escalaDeLetra
import mx.boletera.mobile.ui.comprador.VisualEvento
import mx.boletera.mobile.ui.comprador.celdasBoleto
import mx.boletera.mobile.ui.comprador.diaYHora
import mx.boletera.mobile.ui.comprador.etiquetaBoleto
import mx.boletera.mobile.ui.comprador.recintoCorto
import mx.boletera.mobile.ui.comun.Alto
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.TextoQueSeEncoge
import mx.boletera.mobile.ui.comun.Tipo
import mx.boletera.mobile.ui.comun.negrita
import mx.boletera.mobile.ui.comun.seminegrita
import mx.boletera.mobile.ui.comun.tnum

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
    val escala = escalaDeLetra()
    // Con letra ampliada las acciones van dentro de la página, tras el QR: nada fijo le quita lugar al código.
    val accionesEnPagina = Adaptable.accionesEnPagina(escala)
    val acciones: @Composable (WalletTicket) -> Unit = { b ->
        BarraAcciones(b, pdfBusy, onTransferir, onVender, onDescargarPdf, Modifier)
    }

    BoxWithConstraints(Modifier.fillMaxSize().background(Marca.Fondo)) {
        val horizontal = maxWidth > maxHeight
        if (horizontal) {
            ContenidoCentrado {
                Row(Modifier.fillMaxSize()) {
                    Column(Modifier.weight(0.5f).fillMaxHeight()) {
                        BarraSuperior(pager.currentPage + 1, boletos.size, onVolver, onReenviar, resendBusy)
                        Column(Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(horizontal = Adaptable.Margen)) {
                            EncabezadoBoleto(evento, visual, actual, titularFallback, sincronizada, redondeoInferior = true)
                            if (accionesEnPagina) {
                                Spacer(Modifier.height(Esp.S + Esp.Mini))
                                acciones(actual)
                                Mensajes(aviso, error)
                                Spacer(Modifier.height(Esp.S + Esp.Mini))
                            }
                        }
                        if (!accionesEnPagina) {
                            Mensajes(aviso, error)
                            BarraAcciones(actual, pdfBusy, onTransferir, onVender, onDescargarPdf, Modifier.padding(horizontal = Adaptable.Margen, vertical = Esp.S))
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
                                if (b.esUtilizable) {
                                    // El QR nunca baja de 140 dp; el código y la cuenta atrás van debajo y, si no caben, se desplaza.
                                    val lado = minOf(ancho - Esp.XL, alto - (96f * escala.coerceAtLeast(1f)).dp).coerceIn(140.dp, 300.dp)
                                    BloqueQr(evento, b, lado, tintaTexto = Marca.Tinta)
                                    Spacer(Modifier.height(Esp.S))
                                    CodigoBoleto(b.code, Marca.TintaSuave)
                                } else {
                                    EstadoNoUtilizable(b.status, b.ubicacion, Modifier.clip(RoundedCornerShape(22.dp)).background(Papel))
                                }
                            }
                        }
                    }
                }
            }
        } else {
            // En tableta vertical la página se centra con tope de ancho (640 dp): el QR no se queda perdido en un mar de papel
            // y las acciones van pegadas al QR, no al fondo de la pantalla con un vacío en medio (capataz r3, B-04).
            val accionesEnPagina = accionesEnPagina || maxWidth.value >= Adaptable.CORTE_MEDIA
            ContenidoCentrado(maximo = Adaptable.AnchoForma) {
                Column(Modifier.fillMaxSize()) {
                    BarraSuperior(pager.currentPage + 1, boletos.size, onVolver, onReenviar, resendBusy)
                    HorizontalPager(
                        state = pager,
                        modifier = Modifier.weight(1f).fillMaxWidth(),
                        pageSpacing = Esp.S + Esp.Mini,
                        key = { boletos[it].id },
                    ) { i ->
                        PaginaRetrato(
                            evento, boletos[i], visual, sincronizada, titularFallback,
                            enPagina = if (accionesEnPagina) {
                                {
                                    acciones(boletos[i])
                                    Mensajes(aviso, error)
                                }
                            } else null,
                        )
                    }
                    if (!accionesEnPagina) {
                        Mensajes(aviso, error)
                        BarraAcciones(actual, pdfBusy, onTransferir, onVender, onDescargarPdf, Modifier.padding(horizontal = Adaptable.Margen, vertical = Esp.S + 2.dp))
                    }
                }
            }
        }
    }
}

/* ── Barra superior: volver, «Boleto n de m» con sus puntos y el menú ── */

@Composable
private fun BarraSuperior(indice: Int, total: Int, onVolver: () -> Unit, onReenviar: (() -> Unit)?, resendBusy: Boolean) {
    // La flecha cae en el margen de siempre (16 dp menos los 16 dp de aire del botón), igual que en TopBarBT.
    Row(
        Modifier.fillMaxWidth().padding(start = Adaptable.Margen - 16.dp, end = Adaptable.Margen - 12.dp, top = Esp.Mini, bottom = Esp.Mini),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        IconButton(onClick = onVolver, modifier = Modifier.size(Alto.Toque)) {
            Icon(Icons.AutoMirrored.Outlined.ArrowBack, contentDescription = "Volver", tint = Marca.Tinta)
        }
        Column(Modifier.weight(1f), horizontalAlignment = Alignment.CenterHorizontally) {
            Text(
                etiquetaBoleto(indice, total),
                style = Tipo.Cuerpo.seminegrita().tnum(),
                color = Marca.Tinta,
                textAlign = TextAlign.Center,
                modifier = Modifier.semantics { heading() },
            )
            if (total > 1) {
                Row(Modifier.padding(top = Esp.Mini), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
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
        // Una sola opción: va como botón a la vista y no escondida en un menú de tres puntos (C-m8).
        Box(Modifier.size(Alto.Toque)) {
            if (onReenviar != null) {
                IconButton(onClick = onReenviar, enabled = !resendBusy, modifier = Modifier.size(Alto.Toque)) {
                    Icon(
                        Icons.Outlined.Email,
                        contentDescription = if (resendBusy) "Enviando a tu correo" else "Reenviar a mi correo",
                        tint = if (resendBusy) Marca.Borde else Marca.Tinta,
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
    /** Con letra ampliada: las acciones y los avisos entran a la página, después de la tarjeta. */
    enPagina: (@Composable ColumnScope.() -> Unit)? = null,
) {
    // Con letra grande las partes de texto crecen y el QR cede: nunca baja de 160 dp (se lee en la puerta).
    val escala = maxOf(1f, LocalDensity.current.fontScale)
    // El boleto es UNO solo con el mismo orden con cualquier letra: evento → zona → QR (COMP-A4-08). Con letra grande el QR
    // queda más abajo y la página se desplaza, pero ya no se desarma en dos tarjetas distintas al vertical.
    val qrPrimero = false
    BoxWithConstraints(Modifier.fillMaxSize()) {
        val reservado = (RESERVADO_RETRATO * escala).dp
        val lado = if (qrPrimero) {
            // QR arriba, sin nada encima: ocupa el ancho disponible (hasta 300 dp) y deja ver la cuenta atrás y el código.
            minOf(maxWidth - Esp.XXL - Esp.M, maxHeight - (150f * escala).dp).coerceIn(160.dp, 300.dp)
        } else {
            minOf(maxWidth - 80.dp, maxHeight - reservado).coerceIn(160.dp, 300.dp)
        }
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = Adaptable.Margen)) {
            if (qrPrimero) {
                // Letra grande: primero el QR con su cuenta atrás y su código, y debajo los datos del boleto.
                Column(
                    Modifier.fillMaxWidth().clip(RoundedCornerShape(22.dp)).background(Papel).padding(vertical = Esp.M),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(Esp.S),
                ) {
                    BloqueQr(evento, boleto, lado)
                    CodigoBoleto(boleto.code, SuavePapel)
                }
                Spacer(Modifier.height(Esp.S + Esp.Mini))
                Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(22.dp)).background(Papel)) {
                    EncabezadoCartel(evento, visual, grande = true)
                    CeldasBoleto(boleto)
                    Box(Modifier.fillMaxWidth().padding(horizontal = Adaptable.Margen).padding(bottom = Esp.S + Esp.Mini)) {
                        LineaTitular(boleto, titularFallback, sincronizada)
                    }
                }
            } else {
                Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(22.dp)).background(Papel)) {
                    EncabezadoCartel(evento, visual, grande = true)
                    if (boleto.esUtilizable) {
                        CeldasBoleto(boleto)
                        CortePunteado()
                        Column(
                            Modifier.fillMaxWidth().padding(start = Adaptable.Margen, end = Adaptable.Margen, top = 6.dp, bottom = Esp.S + Esp.Mini),
                            horizontalAlignment = Alignment.CenterHorizontally,
                            verticalArrangement = Arrangement.spacedBy(6.dp),
                        ) {
                            BloqueQr(evento, boleto, lado)
                            // El código va pegado al QR (se lee en la puerta), antes que el titular.
                            CodigoBoleto(boleto.code, SuavePapel)
                            LineaTitular(boleto, titularFallback, sincronizada)
                        }
                    } else {
                        EstadoNoUtilizable(boleto.status, boleto.ubicacion)
                    }
                }
            }
            if (enPagina != null) {
                Spacer(Modifier.height(Esp.S + Esp.Mini))
                enPagina()
            }
            Text(
                "Una captura no sirve: el código cambia cada ${RotatingTicketCode.ROTATION_SECONDS} s.",
                modifier = Modifier.fillMaxWidth().padding(vertical = Esp.S + Esp.Mini),
                style = Tipo.Etiqueta,
                color = Color(0xFF9A9388),
                textAlign = TextAlign.Center,
            )
        }
    }
}

/** El código del boleto, en Archivo con cifras parejas y un poco de aire entre letras: se lee o se teclea en la puerta. */
@Composable
private fun CodigoBoleto(codigo: String, color: Color) {
    Text(
        codigo,
        style = Tipo.Secundario.tnum().seminegrita().copy(letterSpacing = 0.8.sp),
        color = color,
        textAlign = TextAlign.Center,
    )
}

/** Alto, en dp, de todo lo que rodea al QR en la tarjeta (cartel, celdas, corte, cuenta atrás, titular, código, pie). */
private const val RESERVADO_RETRATO = 330f

/* ── Piezas de la tarjeta ── */

@Composable
private fun EncabezadoCartel(evento: WalletEvent, visual: VisualEvento, grande: Boolean) {
    Box(Modifier.fillMaxWidth()) {
        CartelEvento(visual.imagen, visual.tinta, Modifier.matchParentSize(), anchoPx = 900)
        Box(
            Modifier.matchParentSize().background(
                Brush.verticalGradient(listOf(Color.Black.copy(alpha = 0.40f), Color.Black.copy(alpha = 0.72f))),
            ),
        )
        Column(Modifier.padding(horizontal = Adaptable.Margen, vertical = Esp.S + Esp.Mini), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(
                evento.title,
                // 24 sp en la tarjeta ancha y 20 sp en la de dos columnas: del lado de la escala, no de un número suelto.
                style = if (grande) Tipo.Grande.copy(fontFamily = Fuentes.Titulos) else Tipo.Subtitulo.copy(fontFamily = Fuentes.Titulos, fontWeight = FontWeight.Bold),
                color = Color(0xFFF5F2EB),
                maxLines = 3,
                overflow = TextOverflow.Ellipsis,
            )
            Text(
                listOfNotNull(diaYHora(evento.startsAt).takeIf { it.isNotEmpty() }, recintoCorto(evento.venue)).joinToString(" · "),
                style = Tipo.Secundario.tnum(),
                color = Color(0xFFEDE3D3),
                maxLines = 3,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

/** Zona, fila y asiento (los que existan) en grande. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun CeldasBoleto(boleto: WalletTicket) {
    val celdas = celdasBoleto(boleto.section, boleto.row, boleto.seatNumber, boleto.gate, boleto.buyerType)
    // Con letra grande las celdas (Zona, Fila, Asiento) bajan a otro renglón en vez de apretarse y cortarse.
    FlowRow(
        Modifier.fillMaxWidth().padding(horizontal = Adaptable.Margen, vertical = Esp.S + Esp.Mini),
        horizontalArrangement = Arrangement.spacedBy(Esp.M),
        verticalArrangement = Arrangement.spacedBy(Esp.S),
    ) {
        celdas.forEach { (etiqueta, valor) ->
            Column {
                Text(etiqueta, style = Tipo.Etiqueta, color = SuavePapel)
                Text(
                    valor,
                    modifier = Modifier.padding(top = 2.dp),
                    style = Tipo.Subtitulo.tnum().negrita(),
                    color = TintaPapel,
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
        style = Tipo.Secundario,
        color = if (sincronizada) SuavePapel else Color(0xFF8A5A00),
        textAlign = TextAlign.Center,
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
        EncabezadoCartel(evento, visual, grande = false)
        if (boleto.esUtilizable) {
            CeldasBoleto(boleto)
            Box(Modifier.fillMaxWidth().padding(horizontal = Adaptable.Margen).padding(bottom = Esp.S + Esp.Mini)) {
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
@OptIn(ExperimentalLayoutApi::class)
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
    Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(Esp.S)) {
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
        // La barra y el texto en un renglón; con letra grande el texto baja y la barra queda encima (FlowRow).
        FlowRow(
            horizontalArrangement = Arrangement.spacedBy(Esp.S + 2.dp, Alignment.CenterHorizontally),
            verticalArrangement = Arrangement.spacedBy(Esp.Mini),
        ) {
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
                style = Tipo.Secundario.tnum(),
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
        Text(it, color = Marca.Exito, style = Tipo.Secundario, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth().padding(horizontal = Adaptable.Margen, vertical = Esp.Mini))
    }
    error?.let {
        Text(it, color = Marca.Peligro, style = Tipo.Secundario, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth().padding(horizontal = Adaptable.Margen, vertical = Esp.Mini))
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
    BoxWithConstraints(modifier) {
        BarraAccionesInterna(boleto, pdfBusy, onTransferir, onVender, onDescargarPdf, Adaptable.renglonesDeAcciones(escalaDeLetra(), maxWidth.value))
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
) {
    val modifier = Modifier
    val transferir: @Composable (Modifier) -> Unit = { m ->
        Accion("Transferir", Icons.AutoMirrored.Outlined.ArrowForward, boleto.esUtilizable, m) { onTransferir(boleto) }
    }
    val vender: @Composable (Modifier) -> Unit = { m ->
        Accion("Vender", Icons.Outlined.Sell, boleto.esUtilizable, m) { onVender(boleto) }
    }
    val pdf: @Composable (Modifier) -> Unit = { m ->
        Accion(
            if (pdfBusy) "…" else "PDF",
            Icons.Outlined.FileDownload,
            onDescargarPdf != null && !pdfBusy,
            m,
            descripcion = "Descargar PDF",
        ) { onDescargarPdf?.invoke(boleto) }
    }
    when (renglones) {
        // Letra normal: las tres en un renglón.
        1 -> Row(modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(Esp.S + 2.dp)) {
            transferir(Modifier.weight(1f)); vender(Modifier.weight(1f)); pdf(Modifier.weight(1f))
        }
        // Letra ampliada: Transferir y Vender arriba, PDF a lo ancho debajo. Ningún texto se parte.
        2 -> Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(Esp.S)) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(Esp.S)) {
                transferir(Modifier.weight(1f)); vender(Modifier.weight(1f))
            }
            pdf(Modifier.fillMaxWidth())
        }
        // Letra muy grande: una por renglón, a lo ancho.
        else -> Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(Esp.S)) {
            transferir(Modifier.fillMaxWidth()); vender(Modifier.fillMaxWidth()); pdf(Modifier.fillMaxWidth())
        }
    }
}

/** Botón de acción de Mi boleto: alto mínimo de 56 dp (crece con la letra), ícono y texto en hasta dos renglones. */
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
            .heightIn(min = Alto.Boton)
            .alpha(if (habilitada) 1f else 0.4f)
            .clip(RoundedCornerShape(MedidasComprador.RadioBoton))
            .background(Color(0xFF111111))
            .border(1.dp, Marca.Dorado.copy(alpha = 0.6f), RoundedCornerShape(MedidasComprador.RadioBoton))
            .semantics(mergeDescendants = true) { contentDescription = descripcion }
            .clickable(enabled = habilitada, role = Role.Button, onClick = onClick)
            .padding(horizontal = Esp.S + 2.dp, vertical = Esp.S),
        horizontalArrangement = Arrangement.Center,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(icono, contentDescription = null, tint = Marca.DoradoSuave, modifier = Modifier.size(20.dp))
        Spacer(Modifier.width(6.dp))
        // Una sola palabra que nunca se parte a media palabra («Transferi / r», COMP-A4-08): si no cabe, se encoge.
        TextoQueSeEncoge(texto, style = Tipo.Secundario.seminegrita(), color = Marca.Tinta, modifier = Modifier.weight(1f, fill = false))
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
        modifier.fillMaxWidth().padding(Esp.L),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Text(titulo, style = Tipo.Subtitulo.negrita(), color = TintaPapel)
        Text(detalle, style = Tipo.Secundario, color = SuavePapel, textAlign = TextAlign.Center)
        Text(ubicacion, style = Tipo.Secundario, color = SuavePapel)
    }
}
