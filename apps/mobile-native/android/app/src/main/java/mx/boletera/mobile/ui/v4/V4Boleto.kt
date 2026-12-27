package mx.boletera.mobile.ui.v4

import androidx.activity.compose.LocalActivity
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import android.view.WindowManager
import kotlinx.coroutines.delay
import mx.boletera.mobile.crypto.RotatingTicketCode
import mx.boletera.mobile.data.FaseDelShow
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.UsoArte
import mx.boletera.mobile.data.WalletEvent
import mx.boletera.mobile.data.WalletTicket
import mx.boletera.mobile.data.ZonaDelEvento
import mx.boletera.mobile.data.enModoDiaDelShow
import mx.boletera.mobile.data.faseDelShow
import mx.boletera.mobile.data.lineaDeAcceso
import mx.boletera.mobile.ui.INTENSIDAD_DESTELLO_QR
import mx.boletera.mobile.ui.Marca
import mx.boletera.mobile.ui.QrRenderer
import mx.boletera.mobile.ui.comprador.AvisoDeCaptura
import mx.boletera.mobile.ui.comprador.AvisoDeEvento
import mx.boletera.mobile.ui.comprador.VisualEvento
import mx.boletera.mobile.ui.comprador.avisoDeEvento
import mx.boletera.mobile.ui.comprador.etiquetaBoleto
import mx.boletera.mobile.ui.comprador.eventoYaPaso
import mx.boletera.mobile.ui.comprador.letraGrande
import mx.boletera.mobile.ui.comprador.recintoCorto
import mx.boletera.mobile.ui.comprador.rememberAhoraDelShow
import mx.boletera.mobile.ui.comprador.rememberAvisoDeCaptura
import mx.boletera.mobile.ui.comprador.textoDeCaptura
import mx.boletera.mobile.ui.comun.Ph
import mx.boletera.mobile.ui.comun.PlacaMarca
import mx.boletera.mobile.ui.comun.TextoQueSeEncoge
import mx.boletera.mobile.ui.comun.abrirEnCalendario
import mx.boletera.mobile.ui.comun.abrirEnMapa
import mx.boletera.mobile.ui.comun.animacionesActivas
import mx.boletera.mobile.ui.comun.destello

/**
 * Boleto (diseño v4, maqueta 06). La barra con «Boleto 1 de 2» y su zona; una tarjeta negra con el título, la foto (nunca bajo el
 * texto), cuándo y dónde; el QR sobre una placa blanca con un anillo dorado que se vacía hasta el siguiente cambio de código, «En vivo»,
 * zona, fila y asiento, y el titular con «Cambiar»; los puntos del carrusel; y debajo Transferir, Reventa y Más y los datos de apoyo.
 * Solo cambia la presentación: el QR se firma y se renueva en el teléfono (`RotatingTicketCode`, sirve sin señal), la pantalla sube al
 * brillo máximo mientras el QR está a la vista, se avisa si alguien graba o captura, y cada regla de transferir, reventa y titular es
 * la de siempre. En tableta vertical la columna se ensancha a 704 dp (QR de 312); en tableta horizontal va en dos paneles (QR de 236 y los
 * boletos de la compra a la derecha) y en teléfono acostado en tres columnas (QR de 172): maquetas 93.
 */
@Composable
fun V4BoletoScreen(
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
    /** «Cambiar» el nombre del titular (el que ve la puerta); null = solo se lee. */
    onTitular: ((WalletTicket) -> Unit)? = null,
) {
    val activity = LocalActivity.current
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
    var masAbierto by remember { mutableStateOf(false) }
    val contexto = LocalContext.current
    val lugar = remember(evento.venue) { evento.venue?.takeIf { it.isNotBlank() } }
    val inicioMs = remember(evento.startsAt) { FormatoEquipo.parseInstante(evento.startsAt) }
    val yaPaso = remember(evento.startsAt) { eventoYaPaso(evento.startsAt, System.currentTimeMillis()) }
    val vigente = actual.esUtilizable && !evento.cancelado

    // Lo que no es de cada día va en «Más»: calendario y mapa, reenviar al correo y el PDF.
    val opciones = buildList {
        if (vigente && !yaPaso && inicioMs != null) {
            add(OpcionDeBoleto(CALENDARIO, Ph.CalendarPlus, true) { abrirEnCalendario(contexto, evento.title, lugar, inicioMs) })
        }
        if (lugar != null) add(OpcionDeBoleto(COMO_LLEGAR, Ph.NavigationArrow, true) { abrirEnMapa(contexto, lugar) })
        if (onReenviar != null) {
            add(OpcionDeBoleto(if (resendBusy) "Enviando a tu correo…" else "Reenviar a mi correo", Ph.EnvelopeSimple, !resendBusy) { onReenviar() })
        }
        if (onDescargarPdf != null) {
            add(OpcionDeBoleto(if (pdfBusy) "Preparando el PDF…" else "Descargar PDF", Ph.DownloadSimple, !pdfBusy) { onDescargarPdf(actual) })
        }
    }

    val forma = v4Forma()
    V4Tema(columna = false) {
        if (forma.acostada) {
            // Tableta horizontal (dos paneles) y teléfono acostado (tres columnas): el QR manda, no se desliza.
            V4BoletoAcostado(
                forma = forma,
                evento = evento,
                boletos = boletos,
                indiceInicial = pager.currentPage,
                visual = visual,
                sincronizada = sincronizada,
                titularFallback = titularFallback,
                captura = captura,
                aviso = aviso,
                error = error,
                yaPaso = yaPaso,
                opciones = opciones,
                lugarDelEvento = lugar,
                onVolver = onVolver,
                onTransferir = onTransferir,
                onVender = onVender,
                onMas = { masAbierto = true },
                onTitular = onTitular,
            )
        } else {
            // Teléfono: la columna de lectura de siempre. Tableta vertical: una sola columna centrada a 704 dp y el QR a 312.
            Column(
                Modifier
                    .widthIn(max = if (forma == V4Forma.TABLET_V) V4Forma.ANCHO_TABLET_V else V4Dim.AnchoLectura)
                    .fillMaxSize()
                    .statusBarsPadding(),
            ) {
                V4BoletoBarra(
                    titulo = etiquetaBoleto(pager.currentPage + 1, boletos.size),
                    subtitulo = V4BoletoLogica.ubicacionCorta(actual.section, actual.row, actual.ubicacion),
                    onVolver = onVolver,
                    onMas = if (opciones.isNotEmpty()) ({ masAbierto = true }) else null,
                )
                HorizontalPager(
                    state = pager,
                    modifier = Modifier.weight(1f).fillMaxWidth(),
                    contentPadding = PaddingValues(horizontal = V4Dim.Pad),
                    pageSpacing = 24.dp,
                    key = { boletos[it].id },
                ) { i ->
                    V4PaginaDelBoleto(
                        evento = evento,
                        boleto = boletos[i],
                        visual = visual,
                        sincronizada = sincronizada,
                        titularFallback = titularFallback,
                        esActual = pager.currentPage == i,
                        total = boletos.size,
                        posicion = pager.currentPage,
                        captura = captura,
                        aviso = aviso,
                        error = error,
                        yaPaso = yaPaso,
                        ladoMax = if (forma == V4Forma.TABLET_V) 312.dp else 232.dp,
                        onTransferir = { onTransferir(boletos[i]) },
                        onVender = { onVender(boletos[i]) },
                        onCalendario = opciones.firstOrNull { it.texto == CALENDARIO }?.onClick,
                        onComoLlegar = opciones.firstOrNull { it.texto == COMO_LLEGAR }?.onClick,
                        onTitular = onTitular?.let { f -> { f(boletos[i]) } },
                    )
                }
            }
        }
        if (masAbierto) {
            V4HojaDelBoleto(opciones = opciones, onCerrar = { masAbierto = false })
        }
    }
}

private const val CALENDARIO = "Añadir al calendario"
private const val COMO_LLEGAR = "Cómo llegar"

private class OpcionDeBoleto(val texto: String, val icono: ImageVector, val activa: Boolean, val onClick: () -> Unit)

/* ── Barra de arriba ── */

/** Atrás a la izquierda, «Boleto 1 de 2» con la zona y la fila debajo al centro y «···» a la derecha. Fija: lo que se desliza es la tarjeta. */
@Composable
private fun V4BoletoBarra(titulo: String, subtitulo: String, onVolver: () -> Unit, onMas: (() -> Unit)?) {
    val c = LocalV4.current
    Box(Modifier.fillMaxWidth().padding(horizontal = V4Dim.Pad - 4.dp, vertical = 8.dp), contentAlignment = Alignment.Center) {
        Column(Modifier.padding(horizontal = 56.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            Text(
                titulo,
                color = c.tx,
                style = V4Letra.Section,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                textAlign = TextAlign.Center,
                modifier = Modifier.semantics { heading() },
            )
            if (subtitulo.isNotEmpty()) {
                Text(subtitulo, color = c.tx2, style = V4Letra.Body, maxLines = 1, overflow = TextOverflow.Ellipsis, textAlign = TextAlign.Center)
            }
        }
        Box(Modifier.align(Alignment.CenterStart)) { V4BotonIcono(V4Gl.CaretLeft, "Volver", onVolver) }
        if (onMas != null) {
            Box(Modifier.align(Alignment.CenterEnd)) { V4BotonIcono(V4Gl.DotsThree, "Más opciones del boleto", onMas) }
        }
    }
}

/* ── Una página: avisos, tarjeta, puntos, acciones y datos de apoyo ── */

@Composable
private fun V4PaginaDelBoleto(
    evento: WalletEvent,
    boleto: WalletTicket,
    visual: VisualEvento,
    sincronizada: Boolean,
    titularFallback: String?,
    esActual: Boolean,
    total: Int,
    posicion: Int,
    captura: AvisoDeCaptura,
    aviso: String?,
    error: String?,
    yaPaso: Boolean,
    ladoMax: Dp = 232.dp,
    onTransferir: () -> Unit,
    onVender: () -> Unit,
    /** Calendario y mapa: null si el evento no trae fecha o lugar (o ya pasó). */
    onCalendario: (() -> Unit)?,
    onComoLlegar: (() -> Unit)?,
    onTitular: (() -> Unit)?,
) {
    val vigente = boleto.esUtilizable && !evento.cancelado
    Column(
        Modifier.fillMaxSize().v4Desplazable().padding(top = 4.dp, bottom = 32.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        // Lo primero que se lee, antes del QR: cancelado o con nueva fecha, y lo que pasa con la pantalla o con la acción.
        avisoDeEvento(evento)?.let { V4AvisoDelEvento(it) }
        if (esActual) {
            textoDeCaptura(captura)?.let { V4BannerDelBoleto(it, V4Tono.Atencion, V4Gl.WarningCircleFill) }
            if (yaPaso && !evento.cancelado) V4BannerDelBoleto("Este evento ya pasó.", V4Tono.Info, V4Gl.Clock)
            aviso?.let { V4BannerDelBoleto(it, V4Tono.Ok, V4Gl.CheckCircleFill) }
            error?.let { V4BannerDelBoleto(it, V4Tono.Error, V4Gl.WarningCircleFill) }
        }
        V4BoletoTarjeta(
            evento = evento,
            boleto = boleto,
            imagen = visual.imagen ?: evento.image,
            vigente = vigente,
            sincronizada = sincronizada,
            titular = V4BoletoLogica.titular(boleto.holderName, titularFallback),
            ladoMax = ladoMax,
            onTitular = onTitular,
        )
        if (total > 1) V4PuntosDelCarrusel(total, posicion)
        V4MosaicosDelBoleto(vigente, onTransferir, onVender, onCalendario, onComoLlegar)
        V4DetallesDelBoleto(evento, boleto, vigente)
    }
}

/* ── La tarjeta negra ── */

@Composable
private fun V4BoletoTarjeta(
    evento: WalletEvent,
    boleto: WalletTicket,
    imagen: String?,
    vigente: Boolean,
    sincronizada: Boolean,
    titular: String,
    ladoMax: Dp = 184.dp,
    /** Tableta horizontal: portada baja, para que el QR quepa entero sin deslizar. */
    portadaBaja: Boolean = false,
    onTitular: (() -> Unit)?,
) {
    val c = LocalV4.current
    val forma = RoundedCornerShape(V4Dim.R2xl)
    val arte = evento.arte
    val modo = remember(arte, imagen) { V4InicioBoletoLogica.modoDeImagen(arte, imagen) }
    val contexto = LocalContext.current
    Column(Modifier.fillMaxWidth()) {
        BoxWithConstraints(Modifier.fillMaxWidth()) {
            val ancho = maxWidth
            // La placa del QR: grande para leerse de una pasada en la puerta, sin pasarse del ancho del teléfono.
            val lado = ((ancho - V4Dim.Pad * 2) / 1.1f).coerceIn(140.dp, ladoMax)
            Column(
                Modifier
                    .fillMaxWidth()
                    .v4Sombra(2, forma)
                    .clip(forma)
                    .background(V4Negro)
                    .border(1.dp, V4Oro.C300.copy(alpha = if (c.oscuro) 0.34f else 0.24f), forma),
            ) {
                // Un cartel con letras (o un evento sin foto) conserva su cabeza: nunca se recorta ni se le escribe encima.
                if (modo == V4ModoDeImagen.TILE || (arte != null && modo == V4ModoDeImagen.CARTEL)) {
                    V4BoletoCabeza(evento.title, evento.startsAt, evento.venue, imagen, arte, modo, ancho, evento.timezone)
                } else {
                    V4BoletoPortada(evento, imagen, ancho, portadaBaja)
                }
                Box(Modifier.padding(start = V4Dim.Pad, end = V4Dim.Pad, top = 12.dp, bottom = 10.dp)) { V4CeldasDelBoleto(boleto) }
                V4Perforacion(c.bg)
                Column(
                    Modifier.fillMaxWidth().padding(start = V4Dim.Pad, end = V4Dim.Pad, top = 12.dp, bottom = V4Dim.Pad),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(16.dp),
                ) {
                    if (vigente) V4BoletoCodigo(evento, boleto, lado, sincronizada) else V4BoletoInactivo(evento, boleto, lado)
                    Box(Modifier.fillMaxWidth().height(1.dp).background(Color.White.copy(alpha = 0.14f)))
                    V4TitularDelBoleto(titular, onTitular)
                }
            }
        }
        // El crédito de la foto (licencias que lo exigen): lleva a la página de la foto si el API la manda.
        if (arte != null && arte.tieneCredito && modo != V4ModoDeImagen.TILE) {
            V4CreditoDeFoto(arte, "Foto", Modifier.align(Alignment.End).padding(top = 8.dp, end = 4.dp))
        }
    }
}

/** La foto del evento a todo lo ancho, con el nombre, cuándo y dónde sobre su parte de abajo, que se funde con el negro del boleto. */
@Composable
private fun V4BoletoPortada(evento: WalletEvent, imagen: String?, ancho: Dp, baja: Boolean = false) {
    val partes = remember(evento.title) { V4BoletoLogica.partirTitulo(evento.title) }
    val donde = listOfNotNull(
        V4EventoLogica.diaYHora24(evento.startsAt, evento.timezone).takeIf { it.isNotEmpty() },
        recintoCorto(evento.venue)?.takeIf { it.isNotBlank() },
    ).joinToString(" · ")
    Box(Modifier.fillMaxWidth().heightIn(min = if (baja) 136.dp else (ancho * 0.6f).coerceIn(200.dp, 300.dp))) {
        V4ImagenEvento(
            url = imagen,
            titulo = evento.title,
            modifier = Modifier.matchParentSize(),
            arte = evento.arte,
            uso = UsoArte.TABLETA,
            anchoPx = 1000,
            tituloDeRespaldo = false,
        )
        Box(
            Modifier.matchParentSize().background(
                Brush.verticalGradient(0f to V4Negro.copy(alpha = 0f), 0.35f to V4Negro.copy(alpha = 0f), 0.80f to V4Negro.copy(alpha = 0.86f), 1f to V4Negro),
            ),
        )
        Column(
            Modifier.align(Alignment.BottomStart).fillMaxWidth().padding(start = V4Dim.Pad, end = V4Dim.Pad, top = if (baja) 40.dp else 96.dp, bottom = 4.dp),
            verticalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            Text(
                partes.first,
                color = Color.White,
                style = rememberTituloQueCabe(partes.first, ancho - V4Dim.Pad * 2),
                maxLines = 3,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.semantics { heading() },
            )
            partes.second?.let { Text(it, color = V4Oro.C300, style = V4Letra.Strong, maxLines = 2, overflow = TextOverflow.Ellipsis) }
            if (donde.isNotEmpty()) Text(donde, color = Color.White.copy(alpha = 0.82f), style = V4Letra.Body, maxLines = 3, overflow = TextOverflow.Ellipsis)
        }
    }
}

/**
 * Marca, título, cuándo y dónde. Con foto de una persona va a la derecha (252 dp, 36 dp fuera del borde) y se desvanece hacia la izquierda
 * y hacia abajo: el título y la fecha nunca quedan sobre la cara. Un cartel con letras va chico y entero. Sin foto, solo texto.
 */
@Composable
internal fun V4BoletoCabeza(
    titulo: String,
    inicioIso: String?,
    lugar: String?,
    imagen: String?,
    arte: mx.boletera.mobile.data.ArteEvento?,
    modo: V4ModoDeImagen,
    ancho: Dp,
    zonaHoraria: String? = null,
) {
    val partes = remember(titulo) { V4BoletoLogica.partirTitulo(titulo) }
    val fecha = remember(inicioIso, zonaHoraria) { V4InicioBoletoLogica.fechaYHoraEn(inicioIso, zonaHoraria) }
    val recinto = remember(lugar) { recintoCorto(lugar) }
    val columna = when (modo) {
        V4ModoDeImagen.RETRATO -> ancho * 0.64f
        V4ModoDeImagen.CARTEL -> ancho - V4Dim.Pad * 2 - 84.dp - 12.dp
        else -> ancho - V4Dim.Pad * 2
    }
    val estiloTitulo = rememberTituloQueCabe(partes.first, columna)
    Box(Modifier.fillMaxWidth()) {
        if (modo == V4ModoDeImagen.RETRATO) {
            Box(Modifier.matchParentSize()) {
                Box(
                    Modifier
                        .align(Alignment.TopEnd)
                        .offset(x = 36.dp)
                        .width(252.dp)
                        .fillMaxHeight()
                        .desvanecerALaIzquierdaYAbajo(),
                ) {
                    V4ImagenEvento(
                        url = imagen,
                        titulo = titulo,
                        modifier = Modifier.matchParentSize(),
                        arte = arte,
                        uso = UsoArte.CARTEL,
                        anchoPx = 720,
                        tituloDeRespaldo = false,
                    )
                }
            }
        }
        if (modo == V4ModoDeImagen.CARTEL) {
            val formaCartel = RoundedCornerShape(V4Dim.RMd)
            V4ImagenEvento(
                url = imagen,
                titulo = titulo,
                modifier = Modifier
                    .align(Alignment.TopEnd)
                    .padding(V4Dim.Pad)
                    .size(84.dp, 112.dp)
                    .clip(formaCartel)
                    .border(1.dp, Color.White.copy(alpha = 0.16f), formaCartel),
                arte = arte,
                uso = UsoArte.CARTEL,
                anchoPx = 360,
                tituloDeRespaldo = false,
            )
        }
        Column(
            Modifier.fillMaxWidth().heightIn(min = 214.dp).padding(V4Dim.Pad),
            verticalArrangement = Arrangement.SpaceBetween,
        ) {
            Column(Modifier.widthIn(max = columna).padding(bottom = 16.dp)) {
                PlacaMarca(40.dp)
                Spacer(Modifier.height(10.dp))
                Text(
                    partes.first,
                    color = Color.White,
                    style = estiloTitulo,
                    maxLines = 3,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.semantics { heading() },
                )
                partes.second?.let {
                    Text(
                        it,
                        color = V4Oro.C300,
                        style = V4Letra.Strong,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.padding(top = 6.dp),
                    )
                }
            }
            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                if (fecha.isNotEmpty()) Text(fecha, color = Color.White, style = V4Letra.Strong, maxLines = 1, overflow = TextOverflow.Ellipsis)
                if (!recinto.isNullOrBlank()) {
                    Text(recinto, color = Color.White.copy(alpha = 0.72f), style = V4Letra.Body, maxLines = 2, overflow = TextOverflow.Ellipsis)
                }
            }
        }
    }
}

/** El renglón perforado: dos muescas (del color de la pantalla) y una línea punteada champaña. */
@Composable
internal fun V4Perforacion(fondo: Color) {
    Canvas(Modifier.fillMaxWidth().height(22.dp)) {
        val y = size.height / 2f
        drawLine(
            color = V4Oro.C300.copy(alpha = 0.45f),
            start = Offset(22.dp.toPx(), y),
            end = Offset(size.width - 22.dp.toPx(), y),
            strokeWidth = 1.5.dp.toPx(),
            pathEffect = PathEffect.dashPathEffect(floatArrayOf(8.dp.toPx(), 6.dp.toPx())),
        )
        drawCircle(fondo, radius = 11.dp.toPx(), center = Offset(0f, y))
        drawCircle(fondo, radius = 11.dp.toPx(), center = Offset(size.width, y))
    }
}

/* ── El QR con su anillo ── */

/**
 * El QR rotativo del boleto sobre una placa blanca, con el anillo dorado que se vacía hasta el próximo cambio y, debajo, que ya
 * sirve para entrar. Lleva su propio reloj (cada 200 ms): solo se redibuja este bloque, no la pantalla entera.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun V4BoletoCodigo(evento: WalletEvent, boleto: WalletTicket, lado: Dp, sincronizada: Boolean) {
    val n = V4Paleta.Noche
    var ahora by remember { mutableLongStateOf(System.currentTimeMillis()) }
    LaunchedEffect(Unit) {
        while (true) {
            delay(200)
            ahora = System.currentTimeMillis()
        }
    }
    val ventana = RotatingTicketCode.windowAt(ahora)
    val payload = remember(boleto.id, ventana) { RotatingTicketCode.payload(boleto.signingKey, boleto.id, evento.id, ahora) }
    val bitmap = remember(payload) { QrRenderer.generar(payload, 512) }
    // Un barrido de 900 ms cada vez que el código cambia (y al abrir); con «Quitar animaciones» no se mueve nada.
    val animar = animacionesActivas()
    val barrido = remember { Animatable(0f) }
    LaunchedEffect(ventana, animar) {
        if (animar) {
            barrido.snapTo(0f)
            barrido.animateTo(1f, tween(900, easing = LinearEasing))
        }
    }
    val restanteMs = RotatingTicketCode.millisUntilNextWindow(ahora)
    val segundos = V4BoletoLogica.segundosQueFaltan(restanteMs)
    val porVencer = V4BoletoLogica.porVencer(segundos)
    val progreso by animateFloatAsState(
        targetValue = V4BoletoLogica.avance(restanteMs, RotatingTicketCode.ROTATION_SECONDS),
        animationSpec = tween(200, easing = LinearEasing),
        label = "anillo-del-qr",
    )
    val anillo = (lado * 1.1f)
    val colorDelAnillo = if (porVencer) n.warn else V4Oro.C300
    val pista = V4Oro.C300.copy(alpha = 0.22f)

    Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(16.dp)) {
        Box(Modifier.size(anillo), contentAlignment = Alignment.Center) {
            Canvas(Modifier.matchParentSize().clearAndSetSemantics { }) {
                val grosor = 3.dp.toPx()
                val tam = Size(size.width - grosor, size.height - grosor)
                val origen = Offset(grosor / 2f, grosor / 2f)
                drawArc(pista, 0f, 360f, false, origen, tam, style = Stroke(grosor))
                drawArc(colorDelAnillo, -90f, 360f * progreso, false, origen, tam, style = Stroke(grosor, cap = StrokeCap.Round))
            }
            val formaPlaca = RoundedCornerShape(V4Dim.RLg + 4.dp)
            Box(
                Modifier
                    .size(lado)
                    .clip(formaPlaca)
                    // Destello al cambiar de código: dice «esto está vivo» sin tapar nada. Intensidad baja a propósito: sobre los
                    // módulos negros del QR deja ≥ 8:1 de contraste (`DestelloDelQrTest`), lo que cualquier lector resuelve.
                    .destello({ barrido.value }, color = Marca.Dorado, intensidad = INTENSIDAD_DESTELLO_QR)
                    .background(Color.White)
                    .padding(lado / 16.5f),
            ) {
                Image(
                    bitmap = bitmap.asImageBitmap(),
                    filterQuality = FilterQuality.None,
                    contentDescription =
                        "Código de acceso del boleto ${boleto.code}. Cambia cada ${RotatingTicketCode.ROTATION_SECONDS} segundos.",
                    modifier = Modifier.fillMaxWidth().aspectRatio(1f),
                )
            }
        }
        // «● Listo para entrar, con o sin señal». Cuánto falta para el siguiente código lo dice el anillo (y TalkBack, con segundos).
        FlowRow(
            Modifier.fillMaxWidth().clearAndSetSemantics { contentDescription = V4BoletoLogica.vozDelEstado(segundos, sincronizada) },
            horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally),
            verticalArrangement = Arrangement.spacedBy(2.dp),
        ) {
            Box(Modifier.size(9.dp).align(Alignment.CenterVertically).clip(CircleShape).background(if (sincronizada) V4Modulos.Esmeralda else n.warn))
            Text(
                V4BoletoLogica.listo(sincronizada),
                color = if (sincronizada) Color.White else n.warn,
                style = V4Letra.LabelStrong.equilibrada(),
                textAlign = TextAlign.Center,
                modifier = Modifier.align(Alignment.CenterVertically),
            )
        }
    }
}

/** El lugar del QR cuando el boleto ya no abre la puerta: el estado con su color y una frase, del mismo alto que la placa. */
@Composable
private fun V4BoletoInactivo(evento: WalletEvent, boleto: WalletTicket, lado: Dp) {
    val n = V4Paleta.Noche
    val forma = RoundedCornerShape(V4Dim.RLg + 4.dp)
    val estado = if (evento.cancelado) {
        Triple("Evento cancelado", "Tu boleto ya no sirve para entrar.", n.bad)
    } else {
        when (boleto.status.uppercase()) {
            "USED" -> Triple("Ya se usó", "Este boleto se escaneó en la puerta.", n.ok)
            "REFUNDED" -> Triple("Reembolsado", "Se devolvió el importe; ya no da acceso.", n.info)
            "CANCELLED" -> Triple("Cancelado", "Este boleto quedó cancelado.", n.bad)
            "TRANSFERRED" -> Triple("Transferido", "El código lo tiene ahora otra cuenta.", n.info)
            else -> Triple("No disponible", "Este boleto no está activo (${boleto.status}).", n.warn)
        }
    }
    val icono = if (evento.cancelado) Ph.XCircle else when (boleto.status.uppercase()) {
        "USED" -> Ph.SealCheck
        "REFUNDED" -> Ph.ArrowUUpLeft
        "CANCELLED" -> Ph.XCircle
        "TRANSFERRED" -> Ph.PaperPlaneTilt
        else -> Ph.WarningCircle
    }
    Column(
        Modifier
            .fillMaxWidth()
            .heightIn(min = lado * 1.1f)
            .clip(forma)
            .background(Color.White.copy(alpha = 0.06f))
            .border(1.dp, Color.White.copy(alpha = 0.12f), forma)
            .padding(horizontal = 16.dp, vertical = 20.dp)
            .semantics(mergeDescendants = true) { },
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterVertically),
    ) {
        Icon(icono, contentDescription = null, tint = estado.third, modifier = Modifier.size(48.dp))
        Text(estado.first, color = Color.White, style = V4Letra.Section, textAlign = TextAlign.Center)
        Text(estado.second, color = Color.White.copy(alpha = 0.7f), style = V4Letra.Body, textAlign = TextAlign.Center)
    }
}

/* ── Zona, fila y asiento, y el titular ── */

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun V4CeldasDelBoleto(boleto: WalletTicket, apretadas: Boolean = false) {
    val celdas = remember(boleto) { V4BoletoLogica.celdas(boleto.section, boleto.row, boleto.seatNumber, boleto.gate, boleto.buyerType) }
    val celda: @Composable (Pair<String, String>, Modifier) -> Unit = { (etiqueta, valor), m ->
        Column(m.semantics(mergeDescendants = true) { }) {
            Text(etiqueta, color = Color.White.copy(alpha = 0.62f), style = V4Letra.Label, maxLines = 1)
            Text(valor, color = Color.White, style = V4Letra.FigM, maxLines = 2, overflow = TextOverflow.Ellipsis)
        }
    }
    if (letraGrande() || apretadas) {
        // Con letra grande (o en la columna angosta del teléfono acostado) las celdas bajan a otro renglón en vez de apretarse y cortarse.
        FlowRow(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(24.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            celdas.forEach { celda(it, Modifier) }
        }
    } else {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(16.dp)) {
            celdas.forEachIndexed { i, par -> celda(par, if (i == 0) Modifier.weight(1f) else Modifier) }
            if (celdas.size < 2) Spacer(Modifier.weight(1f))
        }
    }
}

@Composable
private fun V4TitularDelBoleto(titular: String, onTitular: (() -> Unit)?) {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        Column(Modifier.weight(1f).semantics(mergeDescendants = true) { }) {
            Text("Titular", color = Color.White.copy(alpha = 0.62f), style = V4Letra.Label)
            Text(titular, color = Color.White, style = V4Letra.Strong, maxLines = 2, overflow = TextOverflow.Ellipsis)
        }
        if (onTitular != null) {
            Box(
                Modifier
                    .heightIn(min = V4Dim.Tap)
                    .widthIn(min = V4Dim.Tap)
                    .clip(RoundedCornerShape(V4Dim.RSm))
                    .clickable(role = Role.Button, onClickLabel = "Cambiar el nombre del titular", onClick = onTitular)
                    .semantics { contentDescription = "Cambiar el nombre del titular" },
                contentAlignment = Alignment.Center,
            ) { Text("Cambiar", color = V4Oro.C300, style = V4Letra.Strong, maxLines = 1) }
        }
    }
}

/* ── Puntos del carrusel ── */

/** La página elegida es una píldora de tinta; las demás, puntos. Con un solo boleto no se dibujan. */
@Composable
private fun V4PuntosDelCarrusel(total: Int, actual: Int) {
    val c = LocalV4.current
    Row(
        Modifier.fillMaxWidth().clearAndSetSemantics { contentDescription = V4BoletoLogica.pistaDeDeslizar(actual + 1, total) },
        horizontalArrangement = Arrangement.spacedBy(6.dp, Alignment.CenterHorizontally),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        repeat(total) { i ->
            val ancho by animateDpAsState(if (i == actual) 26.dp else 8.dp, tween(180), label = "punto-del-boleto")
            Box(Modifier.height(8.dp).width(ancho).clip(CircleShape).background(if (i == actual) c.ink else c.line2))
        }
    }
}

/* ── Acciones ── */

/** Transferir, Revender, Calendario y Cómo llegar con su ícono; lo demás (correo y PDF) vive en «···». Con letra grande, de dos en dos. */
@Composable
private fun V4MosaicosDelBoleto(
    activo: Boolean,
    onTransferir: () -> Unit,
    onVender: () -> Unit,
    onCalendario: (() -> Unit)?,
    onComoLlegar: (() -> Unit)?,
) {
    val grande = letraGrande()
    val piezas = buildList<@Composable (Modifier) -> Unit> {
        add { m -> V4MosaicoDeAccion("Transferir", "transferencias", m, grande, "Transferir este boleto", activo, onTransferir) }
        add { m -> V4MosaicoDeAccion("Revender", "reventa", m, grande, "Vender este boleto en reventa", activo, onVender) }
        if (onCalendario != null) add { m -> V4MosaicoDeAccion("Calendario", "agregar_calendario", m, grande, "Añadir al calendario", onClick = onCalendario) }
        if (onComoLlegar != null) add { m -> V4MosaicoDeAccion("Cómo llegar", "como_llegar", m, grande, onClick = onComoLlegar) }
    }
    val porRenglon = if (grande) 2 else piezas.size
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        piezas.chunked(porRenglon).forEach { renglon ->
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                renglon.forEach { it(Modifier.weight(1f)) }
                repeat(porRenglon - renglon.size) { Spacer(Modifier.weight(1f)) }
            }
        }
    }
}

/**
 * Transferir y Reventa en píldoras (lo demás está a la vista abajo y en los tres puntos de arriba), con las mismas reglas de siempre: se apagan igual (boleto que ya no sirve o evento cancelado)
 * y abren las mismas hojas. Con letra grande, una debajo de otra a todo lo ancho.
 */
@Composable
private fun V4AccionesDelBoleto(activo: Boolean, onTransferir: () -> Unit, onVender: () -> Unit) {
    if (letraGrande()) {
        Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            V4PildoraDeAccion("Transferir", "transferencias", activo, "Transferir este boleto", Modifier.fillMaxWidth(), onTransferir)
            V4PildoraDeAccion("Reventa", "reventa", activo, "Vender este boleto en reventa", Modifier.fillMaxWidth(), onVender)
        }
    } else {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            V4PildoraDeAccion("Transferir", "transferencias", activo, "Transferir este boleto", Modifier.weight(1f), onTransferir)
            V4PildoraDeAccion("Reventa", "reventa", activo, "Vender este boleto en reventa", Modifier.weight(1f), onVender)
        }
    }
}

/** Una píldora blanca con el ícono de su módulo y su nombre. Apagada baja a 40 %. La letra nunca se parte: si no cabe, se encoge. */
@Composable
private fun V4PildoraDeAccion(
    titulo: String,
    clave: String,
    habilitada: Boolean,
    descripcion: String,
    modifier: Modifier,
    onClick: () -> Unit,
) {
    val c = LocalV4.current
    val forma = RoundedCornerShape(50)
    Row(
        modifier
            .heightIn(min = V4Dim.Boton)
            .alpha(if (habilitada) 1f else 0.4f)
            .v4Sombra(1, forma)
            .clip(forma)
            .background(c.card)
            .then(if (c.oscuro) Modifier.border(1.dp, c.line, forma) else Modifier)
            .semantics(mergeDescendants = true) { contentDescription = descripcion }
            .clickable(enabled = habilitada, role = Role.Button, onClick = onClick)
            .padding(start = 6.dp, end = 14.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.Center,
    ) {
        V4IconoModulo(clave, tam = 40.dp)
        Spacer(Modifier.width(6.dp))
        TextoQueSeEncoge(titulo, V4Letra.Strong, c.tx, Modifier.weight(1f, fill = false))
    }
}

/* ── Datos de apoyo ── */

/**
 * La cuenta regresiva y, desde el día de antes, las puertas y la puerta asignada; el tipo de boleto, el código del boleto y el de la
 * orden (se copian, para soporte o la puerta) y la nota de que el QR se genera en el teléfono. Lo mismo de siempre, en una tarjeta.
 */
@Composable
private fun V4DetallesDelBoleto(evento: WalletEvent, boleto: WalletTicket, vigente: Boolean) {
    val c = LocalV4.current
    val puerta = boleto.gate?.trim()?.takeIf { it.isNotEmpty() }
    val tipo = V4BoletoLogica.tipoVisible(boleto.ticketType, boleto.section)
    val hayCodigo = boleto.code.isNotBlank()
    val folio = boleto.orderPublicId?.takeIf { it.isNotBlank() }
    V4Tarjeta(Modifier.fillMaxWidth(), relleno = PaddingValues(16.dp)) {
        Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
            if (vigente) V4FranjaDelShow(evento, boleto)
            if (puerta != null) V4DatoDelBoleto("Puerta", puerta)
            if (tipo != null || boleto.buyerType?.isNotBlank() == true) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    Box(Modifier.weight(1f)) { V4DatoDelBoleto("Tipo de boleto", tipo ?: boleto.ticketType?.takeIf { it.isNotBlank() } ?: "General") }
                    boleto.buyerType?.takeIf { it.isNotBlank() }?.let { V4Insignia(it, V4Tono.Neutro) }
                }
            }
            if (hayCodigo) {
                V4FilaDeCopia("Código del boleto", "Cópialo para soporte o para la puerta", boleto.code, "Copiar el código completo del boleto")
            }
            if (folio != null) {
                V4FilaDeCopia("Código de orden", "Cópialo para recuperar tu compra o escribir a soporte", folio, "Copiar el código de orden")
            }
            if (vigente) {
                Box(Modifier.fillMaxWidth().height(1.dp).background(c.line))
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    Icon(Ph.ShieldCheck, contentDescription = null, tint = c.goldText, modifier = Modifier.size(22.dp))
                    Text(
                        "El código se genera en ${v4EsteAparato()}. Una captura no sirve: caduca en ${RotatingTicketCode.ROTATION_SECONDS} segundos.",
                        color = c.tx2,
                        style = V4Letra.Meta,
                        modifier = Modifier.weight(1f),
                    )
                }
            }
        }
    }
}

@Composable
private fun V4DatoDelBoleto(titulo: String, valor: String) {
    val c = LocalV4.current
    Column(Modifier.fillMaxWidth().semantics(mergeDescendants = true) { }) {
        Text(titulo, color = c.tx3, style = V4Letra.Label)
        Text(valor, color = c.tx, style = V4Letra.Strong)
    }
}

/** Una fila con título, ayuda y el botón que copia el valor al portapapeles (se vuelve palomita dos segundos). */
@Composable
private fun V4FilaDeCopia(titulo: String, ayuda: String, valor: String, etiquetaDeCopiar: String) {
    val c = LocalV4.current
    val portapapeles = LocalClipboardManager.current
    var copiado by remember(valor) { mutableStateOf(false) }
    LaunchedEffect(copiado) {
        if (copiado) {
            delay(2000)
            copiado = false
        }
    }
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        Column(Modifier.weight(1f)) {
            Text(titulo, color = c.tx, style = V4Letra.Strong)
            Text(ayuda, color = c.tx3, style = V4Letra.Meta)
        }
        val etiqueta = if (copiado) "Código copiado" else etiquetaDeCopiar
        Box(
            Modifier
                .size(V4Dim.Tap)
                .clip(CircleShape)
                .clickable(role = Role.Button, onClickLabel = etiquetaDeCopiar) {
                    portapapeles.setText(AnnotatedString(valor))
                    copiado = true
                }
                .semantics { contentDescription = etiqueta },
            contentAlignment = Alignment.Center,
        ) {
            Icon(if (copiado) Ph.CheckCircle else Ph.Copy, contentDescription = null, tint = if (copiado) c.ok else c.tx2, modifier = Modifier.size(22.dp))
        }
    }
}

/** «Faltan 3 h 12 min» y, desde el día de antes, las puertas y «Entra por la puerta X». Late solo (cada segundo en la última hora). */
@Composable
private fun V4FranjaDelShow(evento: WalletEvent, boleto: WalletTicket) {
    val c = LocalV4.current
    val inicio = remember(evento.startsAt) { FormatoEquipo.parseInstante(evento.startsAt) } ?: return
    val puertas = remember(evento.doorsAt) { FormatoEquipo.parseInstante(evento.doorsAt) }
    val ahora = rememberAhoraDelShow(inicio)
    val fase = faseDelShow(ahora, inicio, puertas)
    if (fase == FaseDelShow.Terminado) return
    val resto = inicio - ahora
    val cuenta = V4BoletosLogica.cuentaDelBoleto(evento.startsAt, ahora, evento.timezone) ?: "Ya empezó"
    val acceso = lineaDeAcceso(
        fase,
        puertas?.takeIf { it < inicio }?.let { ZonaDelEvento.hora24(it, evento.timezone) },
        ZonaDelEvento.hora24(inicio, evento.timezone),
    )?.let { linea ->
        // «hora de Cancún» solo si el recinto no va con la hora de Ciudad de México y la línea dice una hora.
        val zona = ZonaDelEvento.etiqueta(evento.timezone, inicio)
        if (zona != null && linea.any { it.isDigit() }) "$linea · $zona" else linea
    }
    val puerta = boleto.gate?.takeIf { it.isNotBlank() }
    Row(
        Modifier
            .fillMaxWidth()
            // Late cada segundo: a TalkBack se le da un texto que solo cambia por minutos.
            .semantics(mergeDescendants = true) {
                contentDescription = if (resto in 1 until 3_600_000L) "Falta menos de una hora para el evento" else cuenta
            },
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        V4Icono(V4Gl.Clock, c.goldText, Modifier.padding(top = 1.dp), 22.dp)
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(cuenta, color = c.tx, style = V4Letra.CifraTexto)
            if (acceso != null) Text(acceso, color = c.tx2, style = V4Letra.Meta)
            if (enModoDiaDelShow(fase) && puerta != null) Text("Entra por la puerta $puerta", color = c.tx, style = V4Letra.LabelStrong)
        }
    }
}

/* ── Avisos ── */

/** Un aviso corto con su ícono, en el tono que toca: ok, atención, error o información. */
@Composable
private fun V4BannerDelBoleto(texto: String, tono: V4Tono, glifo: Int) {
    val c = LocalV4.current
    val (fondo, color) = when (tono) {
        V4Tono.Ok -> c.okBg to c.ok
        V4Tono.Atencion -> c.warnBg to c.warn
        V4Tono.Error -> c.badBg to c.bad
        V4Tono.Info -> c.infoBg to c.info
        V4Tono.Neutro -> c.card2 to c.tx2
    }
    Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(V4Dim.RMd)).background(fondo).padding(14.dp).semantics(mergeDescendants = true) { },
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        V4Icono(glifo, color, Modifier.padding(top = 1.dp), 22.dp)
        Text(texto, color = c.tx, style = V4Letra.Label, modifier = Modifier.weight(1f))
    }
}

/** El aviso del evento (cancelado en rojo, nueva fecha en ámbar): título corto y qué hacer. Va antes que el QR. */
@Composable
private fun V4AvisoDelEvento(aviso: AvisoDeEvento) {
    val c = LocalV4.current
    val fondo = if (aviso.cancelado) c.badBg else c.warnBg
    val color = if (aviso.cancelado) c.bad else c.warn
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(V4Dim.RMd)).background(fondo).padding(14.dp).semantics(mergeDescendants = true) { },
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Icon(if (aviso.cancelado) Ph.CalendarX else Ph.CalendarBlank, contentDescription = null, tint = color, modifier = Modifier.size(20.dp))
            Text(aviso.titulo, color = color, style = V4Letra.Strong, modifier = Modifier.semantics { heading() })
        }
        Text(aviso.detalle, color = c.tx, style = V4Letra.Label)
    }
}

/* ── «Más» ── */

@Composable
private fun V4HojaDelBoleto(opciones: List<OpcionDeBoleto>, onCerrar: () -> Unit) {
    val c = LocalV4.current
    V4HojaModal(onCerrar = onCerrar) {
        Text("Más opciones", color = c.tx, style = V4Letra.Section, modifier = Modifier.semantics { heading() })
        Spacer(Modifier.height(V4Dim.TituloAContenido))
        opciones.forEach { o ->
            Row(
                Modifier
                    .fillMaxWidth()
                    .heightIn(min = 56.dp)
                    .alpha(if (o.activa) 1f else 0.4f)
                    .clickable(enabled = o.activa, role = Role.Button) { onCerrar(); o.onClick() }
                    .padding(vertical = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(16.dp),
            ) {
                Icon(o.icono, contentDescription = null, tint = c.tx2, modifier = Modifier.size(24.dp))
                Text(o.texto, color = c.tx, style = V4Letra.Strong, modifier = Modifier.weight(1f))
            }
        }
        Spacer(Modifier.height(16.dp))
    }
}

/* ── Tableta horizontal y teléfono acostado (maquetas 93) ── */

/** Los avisos de siempre (evento cancelado o con nueva fecha, captura, ya pasó, éxito, error) para las disposiciones en columnas. */
@Composable
private fun V4AvisosDelBoleto(evento: WalletEvent, captura: AvisoDeCaptura, yaPaso: Boolean, aviso: String?, error: String?) {
    avisoDeEvento(evento)?.let { V4AvisoDelEvento(it) }
    textoDeCaptura(captura)?.let { V4BannerDelBoleto(it, V4Tono.Atencion, V4Gl.WarningCircleFill) }
    if (yaPaso && !evento.cancelado) V4BannerDelBoleto("Este evento ya pasó.", V4Tono.Info, V4Gl.Clock)
    aviso?.let { V4BannerDelBoleto(it, V4Tono.Ok, V4Gl.CheckCircleFill) }
    error?.let { V4BannerDelBoleto(it, V4Tono.Error, V4Gl.WarningCircleFill) }
}

/** El QR (o, si el boleto ya no abre la puerta, su estado) con el mismo alto de siempre. */
@Composable
private fun V4CodigoODeEstado(vigente: Boolean, evento: WalletEvent, boleto: WalletTicket, lado: Dp, sincronizada: Boolean) {
    if (vigente) V4BoletoCodigo(evento, boleto, lado, sincronizada) else V4BoletoInactivo(evento, boleto, lado)
}

@Composable
private fun V4BoletoAcostado(
    forma: V4Forma,
    evento: WalletEvent,
    boletos: List<WalletTicket>,
    indiceInicial: Int,
    visual: VisualEvento,
    sincronizada: Boolean,
    titularFallback: String?,
    captura: AvisoDeCaptura,
    aviso: String?,
    error: String?,
    yaPaso: Boolean,
    opciones: List<OpcionDeBoleto>,
    lugarDelEvento: String?,
    onVolver: () -> Unit,
    onTransferir: (WalletTicket) -> Unit,
    onVender: (WalletTicket) -> Unit,
    onMas: () -> Unit,
    onTitular: ((WalletTicket) -> Unit)?,
) {
    var indice by rememberSaveable { mutableStateOf(indiceInicial.coerceIn(0, (boletos.size - 1).coerceAtLeast(0))) }
    val actual = boletos.getOrNull(indice) ?: boletos.firstOrNull() ?: return
    val vigente = actual.esUtilizable && !evento.cancelado
    val titular = V4BoletoLogica.titular(actual.holderName, titularFallback)
    val imagen = visual.imagen ?: evento.image
    val cambiarTitular: (() -> Unit)? = onTitular?.let { f -> { f(actual) } }
    if (forma == V4Forma.TABLET_H) {
        val pocoAlto = androidx.compose.ui.platform.LocalConfiguration.current.screenHeightDp < 840
        Row(
            Modifier.fillMaxSize().statusBarsPadding().padding(start = 12.dp, end = 24.dp),
            horizontalArrangement = Arrangement.spacedBy(24.dp),
        ) {
            // Izquierda: la tarjeta del boleto, con el QR de 236 dp.
            Column(Modifier.width(452.dp).fillMaxHeight().verticalScroll(rememberScrollState()).padding(vertical = 16.dp)) {
                V4BoletoTarjeta(
                    evento = evento,
                    boleto = actual,
                    imagen = imagen,
                    vigente = vigente,
                    sincronizada = sincronizada,
                    titular = titular,
                    ladoMax = if (pocoAlto) 204.dp else 236.dp,
                    portadaBaja = pocoAlto,
                    onTitular = cambiarTitular,
                )
            }
            // Derecha: los boletos de la compra, las acciones, cómo llegar y lo demás.
            Column(
                Modifier.weight(1f).widthIn(max = 560.dp).fillMaxHeight().verticalScroll(rememberScrollState()).padding(bottom = 24.dp),
                verticalArrangement = Arrangement.spacedBy(16.dp),
            ) {
                V4BoletoBarra(
                    titulo = etiquetaBoleto(indice + 1, boletos.size),
                    subtitulo = V4BoletoLogica.ubicacionCorta(actual.section, actual.row, actual.ubicacion),
                    onVolver = onVolver,
                    // Todo lo del menú «…» ya está a la vista en este panel: no se repite.
                    onMas = null,
                )
                V4AvisosDelBoleto(evento, captura, yaPaso, aviso, error)
                if (boletos.size > 1) V4BoletosDeLaCompra(boletos, indice, titularFallback) { indice = it }
                V4AccionesDelBoleto(activo = vigente, onTransferir = { onTransferir(actual) }, onVender = { onVender(actual) })
                if (!lugarDelEvento.isNullOrBlank()) {
                    val comoLlegar = opciones.firstOrNull { it.texto == COMO_LLEGAR }
                    V4TarjetaComoLlegar(recintoCorto(lugarDelEvento).orEmpty(), comoLlegar?.onClick)
                }
                V4OtrasAccionesDelBoleto(
                    opciones = opciones.filter { it.texto != "Cómo llegar" },
                    repartir = if (boletos.size > 1 && vigente) ({ onTransferir(actual) }) else null,
                )
                V4DetallesDelBoleto(evento, actual, vigente)
            }
        }
    } else {
        // Teléfono acostado: una sola tarjeta negra en tres columnas (cartel y datos | QR de 172 dp | zona, fila, asiento y acciones).
        val partes = remember(evento.title) { V4BoletoLogica.partirTitulo(evento.title) }
        val fecha = remember(evento.startsAt, evento.timezone) { V4InicioBoletoLogica.fechaYHoraEn(evento.startsAt, evento.timezone) }
        val recinto = remember(evento.venue) { recintoCorto(evento.venue) }
        val arte = evento.arte
        val tarjeta = RoundedCornerShape(V4Dim.R2xl)
        BoxWithConstraints(Modifier.fillMaxSize().statusBarsPadding()) {
        val altoDeLaTarjeta = (maxHeight - 16.dp).coerceAtLeast(260.dp)
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(start = 8.dp, end = 16.dp, top = 6.dp, bottom = 10.dp)) {
            val hayAvisos = avisoDeEvento(evento) != null || textoDeCaptura(captura) != null || yaPaso || aviso != null || error != null
            if (hayAvisos) {
                Column(Modifier.padding(bottom = 8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    V4AvisosDelBoleto(evento, captura, yaPaso, aviso, error)
                }
            }
            Row(
                Modifier
                    .fillMaxWidth()
                    .height(altoDeLaTarjeta)
                    .v4Sombra(2, tarjeta)
                    .clip(tarjeta)
                    .background(V4Negro)
                    .border(1.dp, V4Oro.C300.copy(alpha = 0.24f), tarjeta)
                    .padding(16.dp),
                horizontalArrangement = Arrangement.spacedBy(16.dp),
            ) {
                // Cartel, título, cuándo y dónde.
                Column(Modifier.weight(1f).fillMaxHeight().verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    V4ImagenEvento(
                        url = imagen,
                        titulo = evento.title,
                        // Alto fijo: con proporción y tope a la vez el cartel se dibujaba más alto que su lugar y tapaba el título.
                        modifier = Modifier.fillMaxWidth().height(116.dp).clip(RoundedCornerShape(V4Dim.RMd)),
                        arte = arte,
                        // El cartel con el título horneado repetiría el nombre que va debajo: la variante de tarjeta va sin letras.
                        uso = UsoArte.TARJETA,
                        anchoPx = 480,
                        tituloDeRespaldo = false,
                    )
                    Text(partes.first, color = Color.White, style = V4Letra.Section, maxLines = 3, overflow = TextOverflow.Ellipsis, modifier = Modifier.semantics { heading() })
                    partes.second?.let { Text(it, color = V4Oro.C300, style = V4Letra.LabelStrong, maxLines = 2, overflow = TextOverflow.Ellipsis) }
                    if (fecha.isNotEmpty()) Text(fecha, color = Color.White, style = V4Letra.LabelStrong, maxLines = 1)
                    if (!recinto.isNullOrBlank()) Text(recinto, color = Color.White.copy(alpha = 0.72f), style = V4Letra.Label, maxLines = 2, overflow = TextOverflow.Ellipsis)
                }
                // El QR.
                Column(Modifier.width(206.dp).fillMaxHeight().verticalScroll(rememberScrollState()), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center) {
                    V4CodigoODeEstado(vigente, evento, actual, 172.dp, sincronizada)
                }
                // Zona, fila, asiento, titular y las tres acciones.
                Column(Modifier.weight(1f).fillMaxHeight().verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(etiquetaBoleto(indice + 1, boletos.size), color = Color.White, style = V4Letra.Section, modifier = Modifier.weight(1f))
                        if (boletos.size > 1) {
                            V4SaltoDeBoleto(V4Gl.CaretLeft, "Boleto anterior", indice > 0) { indice -= 1 }
                            V4SaltoDeBoleto(V4Gl.CaretRight, "Boleto siguiente", indice < boletos.lastIndex) { indice += 1 }
                        }
                    }
                    V4CeldasDelBoleto(actual, apretadas = true)
                    V4TitularDelBoleto(titular, cambiarTitular)
                    // Las tres acciones juntas en un renglón (icono arriba, texto abajo): caben sin desplazar la columna.
                    Row(Modifier.fillMaxWidth().height(IntrinsicSize.Max), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        V4AccionEnTarjeta("Transferir", V4Gl.PaperPlaneTiltFill, vigente, Modifier.weight(1f).fillMaxHeight()) { onTransferir(actual) }
                        V4AccionEnTarjeta("Poner en reventa", V4Gl.TagFill, vigente, Modifier.weight(1f).fillMaxHeight()) { onVender(actual) }
                        V4AccionEnTarjeta("Más", V4Gl.DotsThree, true, Modifier.weight(1f).fillMaxHeight(), onMas)
                    }
                }
            }
            // Lo demás del boleto (puerta, tipo, códigos y la franja del show) queda debajo de la tarjeta, sin quitarse.
            Spacer(Modifier.height(16.dp))
            V4DetallesDelBoleto(evento, actual, vigente)
        }
        }
    }
}

/** «Boletos de esta compra»: una fila por boleto con su lugar y su titular; el elegido lleva el filo de la tinta. */
@Composable
private fun V4BoletosDeLaCompra(boletos: List<WalletTicket>, indice: Int, titularFallback: String?, onElegir: (Int) -> Unit) {
    val c = LocalV4.current
    V4Tarjeta(Modifier.fillMaxWidth(), radio = V4Dim.RXl, relleno = PaddingValues(16.dp)) {
        Text(
            "BOLETOS DE ESTA COMPRA",
            color = c.tx2,
            style = V4Letra.MetaStrong,
            modifier = Modifier.padding(start = 4.dp, bottom = 12.dp).semantics { heading() },
        )
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            boletos.forEachIndexed { i, b ->
                val activo = i == indice
                val forma = RoundedCornerShape(V4Dim.RMd)
                Row(
                    Modifier
                        .fillMaxWidth()
                        .clip(forma)
                        .background(if (activo) V4Oro.C500.copy(alpha = 0.16f) else Color.Transparent)
                        .border(if (activo) 2.dp else 1.dp, if (activo) V4Oro.C500 else c.line, forma)
                        .selectable(selected = activo, role = Role.RadioButton, onClick = { onElegir(i) })
                        .padding(12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    Box(Modifier.size(44.dp).clip(RoundedCornerShape(12.dp)).background(c.ink), contentAlignment = Alignment.Center) {
                        V4Icono(V4Gl.QrCode, c.onInk, tam = 24.dp)
                    }
                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Text(etiquetaBoleto(i + 1, boletos.size), color = c.tx, style = V4Letra.Strong)
                        Text(b.ubicacion, color = c.tx2, style = V4Letra.Meta, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    }
                    Text(
                        V4BoletoLogica.titular(b.holderName, titularFallback),
                        color = c.tx2,
                        style = V4Letra.Meta,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.widthIn(max = 120.dp),
                    )
                }
            }
        }
    }
}

/** El recinto en una tarjeta negra con «Cómo llegar» (abre el mapa); sin la acción, solo el nombre. */
@Composable
private fun V4TarjetaComoLlegar(recinto: String, onComoLlegar: (() -> Unit)?) {
    val forma = RoundedCornerShape(V4Dim.RXl)
    Row(
        Modifier
            .fillMaxWidth()
            .clip(forma)
            .background(V4Negro)
            .border(1.dp, V4Oro.C300.copy(alpha = 0.24f), forma)
            .padding(20.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text("Dónde es", color = Color.White.copy(alpha = 0.62f), style = V4Letra.Label)
            Text(recinto, color = Color.White, style = V4Letra.Section, maxLines = 3, overflow = TextOverflow.Ellipsis)
        }
        if (onComoLlegar != null) V4Boton("Cómo llegar", onComoLlegar, estilo = V4EstiloBoton.Champana, anchoCompleto = false, alto = 48.dp)
    }
}

/** Repartir boletos, calendario, reenviar al correo y PDF: las acciones de siempre de «Más», en filas con su flecha. */
@Composable
private fun V4OtrasAccionesDelBoleto(opciones: List<OpcionDeBoleto>, repartir: (() -> Unit)?) {
    val c = LocalV4.current
    val filas = buildList {
        if (repartir != null) add(OpcionDeBoleto("Repartir boletos", Ph.PaperPlaneTilt, true, repartir))
        addAll(opciones)
    }
    if (filas.isEmpty()) return
    V4Tarjeta(Modifier.fillMaxWidth(), radio = V4Dim.RXl) {
        filas.forEachIndexed { i, o ->
            Row(
                Modifier
                    .fillMaxWidth()
                    .heightIn(min = 56.dp)
                    .alpha(if (o.activa) 1f else 0.4f)
                    .clickable(enabled = o.activa, role = Role.Button, onClick = o.onClick)
                    .padding(horizontal = 16.dp, vertical = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(16.dp),
            ) {
                Icon(o.icono, contentDescription = null, tint = c.tx2, modifier = Modifier.size(22.dp))
                Text(o.texto, color = c.tx, style = V4Letra.Strong, modifier = Modifier.weight(1f))
                V4Icono(V4Gl.CaretRight, c.tx3, tam = 18.dp)
            }
            if (i < filas.lastIndex) V4Linea(Modifier.padding(start = 54.dp))
        }
    }
}

/** Una acción en la tarjeta negra (teléfono acostado): contorno claro, glifo y texto. Apagada baja a 40 %. */
@Composable
private fun V4AccionEnTarjeta(texto: String, glifo: Int, activa: Boolean, modifier: Modifier = Modifier, onClick: () -> Unit) {
    val forma = RoundedCornerShape(V4Dim.RMd)
    Column(
        modifier
            .heightIn(min = 60.dp)
            .alpha(if (activa) 1f else 0.4f)
            .clip(forma)
            .border(1.dp, Color.White.copy(alpha = 0.24f), forma)
            .clickable(enabled = activa, role = Role.Button, onClick = onClick)
            .padding(horizontal = 6.dp, vertical = 8.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(4.dp, Alignment.CenterVertically),
    ) {
        V4Icono(glifo, Color.White, tam = 20.dp)
        Text(texto, color = Color.White, style = V4Letra.Tab, textAlign = TextAlign.Center, maxLines = 2, overflow = TextOverflow.Ellipsis)
    }
}

/** Una flecha chica para pasar de un boleto de la compra al otro en la tarjeta negra. */
@Composable
private fun V4SaltoDeBoleto(glifo: Int, descripcion: String, activo: Boolean, onClick: () -> Unit) {
    Box(
        Modifier
            .size(V4Dim.Tap)
            .clip(CircleShape)
            .alpha(if (activo) 1f else 0.3f)
            .clickable(enabled = activo, role = Role.Button, onClickLabel = descripcion, onClick = onClick)
            .semantics { contentDescription = descripcion },
        contentAlignment = Alignment.Center,
    ) {
        V4Icono(glifo, Color.White, tam = 20.dp)
    }
}
