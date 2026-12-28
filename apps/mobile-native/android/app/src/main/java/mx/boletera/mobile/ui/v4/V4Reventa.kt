package mx.boletera.mobile.ui.v4

import mx.boletera.mobile.data.Aparato
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import mx.boletera.mobile.BuildConfig
import mx.boletera.mobile.data.ArteEvento
import mx.boletera.mobile.data.ResaleCheckout
import mx.boletera.mobile.data.ResaleListing
import mx.boletera.mobile.data.UsoArte
import mx.boletera.mobile.data.VentaReventa
import mx.boletera.mobile.data.WalletTicket
import mx.boletera.mobile.data.esTextoTecnico
import mx.boletera.mobile.ui.comprador.precio
import mx.boletera.mobile.ui.openCustomTab

/*
 * Reventa, diseño v4 (maquetas 62 a 64 y 70 a 74, 78 y 80 a 82; la misma pantalla de iPhone, `V4Reventa.swift`): el título con el
 * círculo de volver, las tres pestañas en una pista, la tarjeta de cada anuncio con su cartel, la CLABE, los boletos que se pueden
 * vender, las ventas propias y las hojas de comprar y de poner en venta.
 *
 * Solo la presentación: de dónde salen los datos, las validaciones, los mensajes del servidor y las confirmaciones son los de siempre.
 * El total de la compra NO se calcula con lo que no manda el servidor: el cargo por servicio es el `fee` del anuncio.
 */

/** El cartel de un evento: la imagen de siempre y, si el API trae `artwork`, su recorte. */
@Immutable
class V4CartelDeReventa(val imagen: String?, val arte: ArteEvento?)

/** Un boleto del teléfono que se puede poner en venta, con el evento al que pertenece. */
@Immutable
class V4Vendible(val evento: String, val inicio: String?, val ticket: WalletTicket, val zona: String? = null, val eventoId: String? = null)

/** Lo que pasa con la compra que se está haciendo (el anuncio abierto en la hoja). */
@Immutable
data class V4ReventaCompra(
    val checkout: ResaleCheckout? = null,
    val iniciando: Boolean = false,
    val error: String? = null,
)

/** Lo que pasa con el boleto que se está poniendo en venta. */
@Immutable
data class V4ReventaPublicacion(
    val ocupada: Boolean = false,
    val error: String? = null,
    val publicado: Boolean = false,
)

/** La CLABE donde se depositan las ventas. */
@Immutable
data class V4ReventaClabe(
    val enmascarada: String? = null,
    val mensaje: String? = null,
    val error: String? = null,
    val ocupada: Boolean = false,
)

private const val PESTANA_COMPRAR = 0
private const val PESTANA_VENDER = 1
private const val PESTANA_VENTAS = 2

private const val MENSAJE_TECNICO = "No pudimos completar eso. Inténtalo de nuevo en un momento."

/** Lo que el servidor dijo, o una frase con qué hacer cuando es un texto técnico. */
private fun mensajeLegible(texto: String?): String = if (esTextoTecnico(texto)) MENSAJE_TECNICO else texto.orEmpty()

// ── Pantalla ───────────────────────────────────────────────────────────────────────────────────────────────────────────────

@Composable
fun V4ReventaScreen(
    anuncios: List<ResaleListing>,
    ventas: List<VentaReventa>,
    vendibles: List<V4Vendible>,
    sesionIniciada: Boolean,
    cargando: Boolean,
    error: String?,
    aviso: String?,
    compra: V4ReventaCompra,
    publicacion: V4ReventaPublicacion,
    clabe: V4ReventaClabe,
    quitando: String?,
    cartelDeEvento: (eventoId: String?, titulo: String?) -> V4CartelDeReventa?,
    onActualizar: () -> Unit,
    onComprar: (listingId: String) -> Unit,
    onRevisarPago: () -> Unit,
    onCerrarCompra: () -> Unit,
    onVerBoletos: () -> Unit,
    onPublicar: (ticketId: String, precio: Double) -> Unit,
    onCerrarPublicacion: () -> Unit,
    onGuardarClabe: (String) -> Unit,
    onQuitar: (listingId: String) -> Unit,
    onIrAPerfil: () -> Unit,
    onVolver: () -> Unit,
    ticketInicial: String? = null,
    eventoTitulo: String? = null,
    onVerTodas: () -> Unit = {},
    pestanaInicial: Int? = null,
) {
    V4Tema(ancho = v4AnchoDeLectura()) {
        val c = LocalV4.current
        var pestana by rememberSaveable { mutableStateOf(pestanaInicial ?: if (ticketInicial != null) PESTANA_VENDER else PESTANA_COMPRAR) }
        var anuncioAbierto by remember { mutableStateOf<ResaleListing?>(null) }
        var vendibleAbierto by remember { mutableStateOf<V4Vendible?>(null) }
        var porQuitar by remember { mutableStateOf<VentaReventa?>(null) }
        var inicialAtendido by rememberSaveable { mutableStateOf(false) }

        // Quien llega desde «Vender» en Mi boleto cae directo en la hoja de poner ese boleto en venta: un toque menos.
        LaunchedEffect(ticketInicial, vendibles) {
            if (!inicialAtendido && ticketInicial != null) {
                vendibles.firstOrNull { it.ticket.id == ticketInicial }?.let {
                    vendibleAbierto = it
                    inicialAtendido = true
                }
            }
        }

        val abajo = WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding()
        Column(Modifier.fillMaxSize().v4FondoDeModulo(c.bg).statusBarsPadding()) {
            LazyColumn(
                modifier = Modifier.fillMaxWidth().weight(1f),
                contentPadding = PaddingValues(start = V4Dim.Pad, end = V4Dim.Pad, top = 8.dp, bottom = abajo + 32.dp),
                verticalArrangement = Arrangement.spacedBy(16.dp),
            ) {
                item(key = "titulo") {
                    V4PantallaTitulo(
                        titulo = "Reventa",
                        subtitulo = if (!eventoTitulo.isNullOrBlank()) "Solo boletos de $eventoTitulo" else "",
                        onVolver = onVolver,
                    )
                }
                item(key = "pestanas") {
                    V4Segmentado(listOf("Comprar", "Vender", "Mis ventas"), pestana, { pestana = it }, Modifier.fillMaxWidth(), alto = 56.dp)
                }
                if (error != null && (pestana != PESTANA_COMPRAR || anuncios.isNotEmpty())) {
                    item(key = "error") { V4AvisoDeTono(mensajeLegible(error), V4Tono.Error) }
                }
                if (aviso != null) {
                    item(key = "aviso") { V4AvisoDeTono(aviso, V4Tono.Ok) }
                }
                when (pestana) {
                    PESTANA_COMPRAR -> pestanaComprar(
                        anuncios = anuncios,
                        cargando = cargando,
                        error = error,
                        eventoTitulo = eventoTitulo,
                        cartelDeEvento = cartelDeEvento,
                        onAbrir = { anuncio ->
                            // Sin sesión no hay compra: se manda a entrar en vez de abrir una hoja que no puede terminar.
                            if (!sesionIniciada) onIrAPerfil() else anuncioAbierto = anuncio
                        },
                        onActualizar = onActualizar,
                        onVerTodas = onVerTodas,
                    )
                    PESTANA_VENDER -> pestanaVender(
                        sesionIniciada = sesionIniciada,
                        vendibles = vendibles,
                        cartelDeEvento = cartelDeEvento,
                        clabe = clabe,
                        onGuardarClabe = onGuardarClabe,
                        onPoner = { vendibleAbierto = it },
                        onIrAPerfil = onIrAPerfil,
                    )
                    else -> pestanaVentas(
                        sesionIniciada = sesionIniciada,
                        cargando = cargando,
                        ventas = ventas,
                        clabeGuardada = clabe.enmascarada != null,
                        quitando = quitando,
                        onQuitar = { porQuitar = it },
                        onIrAPerfil = onIrAPerfil,
                    )
                }
            }
        }

        anuncioAbierto?.let { anuncio ->
            V4HojaDeCompra(
                anuncio = anuncio,
                cartel = cartelDeEvento(anuncio.eventId, anuncio.eventTitle),
                compra = compra,
                onComprar = { onComprar(anuncio.id) },
                onRevisarPago = onRevisarPago,
                onReintentar = onCerrarCompra,
                onCerrar = {
                    onCerrarCompra()
                    anuncioAbierto = null
                },
                onVerBoletos = {
                    onCerrarCompra()
                    anuncioAbierto = null
                    onVerBoletos()
                },
            )
        }
        vendibleAbierto?.let { vendible ->
            V4HojaDePublicar(
                vendible = vendible,
                clabeFaltante = clabe.enmascarada == null && !cargando,
                publicacion = publicacion,
                onPublicar = { precioPedido -> onPublicar(vendible.ticket.id, precioPedido) },
                onCerrar = {
                    onCerrarPublicacion()
                    vendibleAbierto = null
                },
                onListo = {
                    onCerrarPublicacion()
                    vendibleAbierto = null
                    pestana = PESTANA_VENTAS
                },
            )
        }
        porQuitar?.let { venta ->
            V4HojaModal(onCerrar = { porQuitar = null }) {
                Column(Modifier.padding(top = 8.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
                    Text("¿Quitar este anuncio?", color = c.tx, style = V4Letra.Section, modifier = Modifier.semantics { heading() })
                    Text(
                        "«${venta.eventoTitulo ?: "Boleto"}» deja de estar en reventa y el boleto vuelve a ser tuyo.",
                        color = c.tx2,
                        style = V4Letra.Body,
                    )
                    V4Boton("Quitar anuncio", { onQuitar(venta.id); porQuitar = null }, estilo = V4EstiloBoton.Peligro, icono = V4Gl.XCircleFill)
                    V4Boton("Mejor no", { porQuitar = null }, estilo = V4EstiloBoton.Texto, alto = V4Dim.Tap)
                }
            }
        }
    }
}

// ── Encabezado ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** El círculo de volver, el título de la pantalla y su frase. */
@Composable
internal fun V4PantallaTitulo(titulo: String, subtitulo: String, onVolver: () -> Unit, modifier: Modifier = Modifier) {
    val c = LocalV4.current
    // Teléfono acostado: volver y el título en un solo renglón; apilados se llevaban la mitad de la pantalla.
    if (LocalConfiguration.current.screenHeightDp < 480) {
        Row(modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            V4BotonIcono(V4Gl.CaretLeft, "Volver", onVolver)
            Column(Modifier.weight(1f)) {
                Text(titulo, color = c.tx, style = V4Letra.Section, maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.semantics { heading() })
                if (subtitulo.isNotEmpty()) Text(subtitulo, color = c.tx2, style = V4Letra.Meta, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
        return
    }
    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        V4BotonIcono(V4Gl.CaretLeft, "Volver", onVolver)
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(titulo, color = c.tx, style = V4Letra.Title, maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.semantics { heading() })
            if (subtitulo.isNotEmpty()) Text(subtitulo, color = c.tx2, style = V4Letra.Body)
        }
    }
}

/** Un aviso: glifo y texto sobre un fondo suave del color del tono (Ok, Info, Atencion, Error). */
@Composable
internal fun V4AvisoDeTono(texto: String, tono: V4Tono, modifier: Modifier = Modifier) {
    val c = LocalV4.current
    val (fondo, color, glifo) = when (tono) {
        V4Tono.Ok -> Triple(c.okBg, c.ok, V4Gl.CheckCircleFill)
        V4Tono.Atencion -> Triple(c.warnBg, c.warn, V4Gl.WarningFill)
        V4Tono.Error -> Triple(c.badBg, c.bad, V4Gl.WarningOctagonFill)
        else -> Triple(c.infoBg, c.info, V4Gl.InfoFill)
    }
    Row(
        modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(V4Dim.RMd))
            .background(fondo)
            .padding(16.dp)
            .semantics { liveRegion = LiveRegionMode.Polite },
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        V4Icono(glifo, color, tam = 20.dp)
        Text(texto, color = c.tx, style = V4Letra.Body, modifier = Modifier.weight(1f))
    }
}

// ── Comprar ────────────────────────────────────────────────────────────────────────────────────────────────────────────────

private fun androidx.compose.foundation.lazy.LazyListScope.pestanaComprar(
    anuncios: List<ResaleListing>,
    cargando: Boolean,
    error: String?,
    eventoTitulo: String?,
    cartelDeEvento: (String?, String?) -> V4CartelDeReventa?,
    onAbrir: (ResaleListing) -> Unit,
    onActualizar: () -> Unit,
    onVerTodas: () -> Unit,
) {
    if (eventoTitulo != null) {
        item(key = "solo-evento") { V4SoloDeEvento(eventoTitulo, onVerTodas) }
    }
    when {
        cargando && anuncios.isEmpty() -> items(3, key = { "esqueleto-$it" }) {
            V4Esqueleto(Modifier.fillMaxWidth().height(232.dp), radio = V4Dim.RXl)
        }
        anuncios.isEmpty() && error != null -> item(key = "error-vacio") {
            V4Estado(
                glifo = V4Gl.WifiSlash,
                titulo = "No pudimos cargar la reventa",
                detalle = mensajeLegible(error),
                boton = "Reintentar",
                onBoton = onActualizar,
                tono = V4Tono.Error,
            )
        }
        anuncios.isEmpty() -> item(key = "vacio") {
            V4Estado(
                glifo = V4Gl.Tag,
                titulo = if (eventoTitulo != null) "Nadie vende boletos de este evento" else "Nadie está revendiendo ahora",
                detalle = if (eventoTitulo != null) {
                    "Cuando alguien ponga a la venta un boleto de este evento, lo verás aquí."
                } else {
                    "Cuando alguien ponga un boleto a la venta, lo verás aquí con su precio."
                },
                boton = "Actualizar",
                onBoton = onActualizar,
            )
        }
        else -> {
            items(anuncios, key = { "anuncio-${it.id}" }) { anuncio ->
                V4TarjetaDeAnuncio(anuncio, cartelDeEvento(anuncio.eventId, anuncio.eventTitle), onClick = { onAbrir(anuncio) })
            }
            item(key = "actualizar") {
                V4Boton("Actualizar", onActualizar, estilo = V4EstiloBoton.Texto, icono = V4Gl.ArrowClockwise, alto = V4Dim.Tap)
            }
        }
    }
}

/** «Solo de {evento}» con el enlace para ver toda la reventa. */
@Composable
private fun V4SoloDeEvento(titulo: String, onVerTodas: () -> Unit) {
    val c = LocalV4.current
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Text("Solo de $titulo", color = c.tx, style = V4Letra.Strong, maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
        V4Boton("Ver toda la reventa", onVerTodas, estilo = V4EstiloBoton.Texto, anchoCompleto = false, alto = V4Dim.Tap)
    }
}

/** Un boleto a la venta: cartel, evento, cuándo y dónde; el precio con el original y la flecha; y la franja de reventa oficial. */
@Composable
private fun V4TarjetaDeAnuncio(anuncio: ResaleListing, cartel: V4CartelDeReventa?, onClick: () -> Unit) {
    val c = LocalV4.current
    val titulo = anuncio.eventTitle ?: "Evento"
    val cuando = remember(anuncio.eventoInicio, anuncio.eventoZona) { V4InicioBoletoLogica.fechaYHoraEn(anuncio.eventoInicio, anuncio.eventoZona) }
    V4Tarjeta(radio = V4Dim.RXl, onClick = onClick, etiquetaDeToque = "Abre la compra de este boleto", relleno = PaddingValues(16.dp)) {
        Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
            Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                Box(Modifier.size(width = 78.dp, height = 104.dp).clip(RoundedCornerShape(V4Dim.RMd))) {
                    V4ImagenEvento(
                        url = cartel?.imagen,
                        titulo = titulo,
                        modifier = Modifier.fillMaxSize(),
                        arte = cartel?.arte,
                        uso = UsoArte.TARJETA,
                        anchoPx = 240,
                        tituloDeRespaldo = false,
                    )
                }
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(titulo, color = c.tx, style = V4Letra.FigM, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    if (cuando.isNotEmpty()) V4LineaConGlifo(V4Gl.CalendarDots, cuando)
                    anuncio.seatLabel?.takeIf { it.isNotBlank() }?.let { V4LineaConGlifo(V4Gl.MapPin, it) }
                }
            }
            V4Linea()
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    V4CifraQueCabe(precio(anuncio.askingPrice), c.tx)
                    anuncio.precioOriginal?.takeIf { it > 0 }?.let {
                        Text("Original ${precio(it)}", color = c.tx2, style = V4Letra.Meta, maxLines = 1)
                    }
                }
                Box(Modifier.size(44.dp).clip(CircleShape).background(c.bg2), contentAlignment = Alignment.Center) {
                    V4Icono(V4Gl.CaretRight, c.tx, tam = 18.dp)
                }
            }
            Row(
                Modifier.fillMaxWidth().clip(RoundedCornerShape(V4Dim.RMd)).background(c.okBg).padding(12.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                V4Icono(V4Gl.SealCheckFill, c.ok, tam = 20.dp)
                Text("Reventa oficial · Verificado · QR nuevo al comprar", color = c.ok, style = V4Letra.LabelStrong, maxLines = 2, modifier = Modifier.weight(1f))
            }
        }
    }
}

@Composable
private fun V4LineaConGlifo(glifo: Int, texto: String) {
    val c = LocalV4.current
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.Top) {
        V4Icono(glifo, c.tx2, tam = 18.dp, modifier = Modifier.padding(top = 2.dp))
        Text(texto, color = c.tx2, style = V4Letra.Body, maxLines = 2, overflow = TextOverflow.Ellipsis)
    }
}

// ── Vender ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────

private fun androidx.compose.foundation.lazy.LazyListScope.pestanaVender(
    sesionIniciada: Boolean,
    vendibles: List<V4Vendible>,
    cartelDeEvento: (String?, String?) -> V4CartelDeReventa?,
    clabe: V4ReventaClabe,
    onGuardarClabe: (String) -> Unit,
    onPoner: (V4Vendible) -> Unit,
    onIrAPerfil: () -> Unit,
) {
    if (!sesionIniciada) {
        item(key = "sin-sesion") {
            V4Estado(
                glifo = V4Gl.UserCircle,
                titulo = "Tu sesión venció",
                detalle = "Vuelve a entrar para vender un boleto.",
                boton = "Ir a mi perfil",
                onBoton = onIrAPerfil,
            )
        }
        return
    }
    item(key = "clabe") { V4TarjetaDeClabe(clabe, onGuardarClabe) }
    item(key = "tus-boletos") { V4EtiquetaDeSeccion("TUS BOLETOS") }
    if (vendibles.isEmpty()) {
        item(key = "sin-boletos") {
            V4Estado(
                glifo = V4Gl.Ticket,
                titulo = "No tienes boletos para vender",
                detalle = "Aquí aparecen tus boletos vigentes de eventos que aún no pasan.",
            )
        }
    } else {
        items(vendibles, key = { "vendible-${it.ticket.id}" }) { vendible -> V4TarjetaDeVendible(vendible, cartelDeEvento(vendible.eventoId, vendible.evento), onPoner = { onPoner(vendible) }) }
    }
}

@Composable
private fun V4EtiquetaDeSeccion(texto: String) {
    Text(
        texto,
        color = LocalV4.current.tx2,
        style = V4Letra.LabelStrong.copy(letterSpacing = 0.8.sp),
        modifier = Modifier.padding(top = 8.dp).semantics { heading() },
    )
}

/** Un mosaico negro con un glifo champaña: el del boleto, el del banco. */
@Composable
private fun V4MosaicoNegro(glifo: Int) {
    Box(Modifier.size(56.dp).clip(RoundedCornerShape(16.dp)).background(V4Negro), contentAlignment = Alignment.Center) {
        V4Icono(glifo, V4Oro.C200, tam = 28.dp)
    }
}

/** La CLABE donde se depositan las ventas: guardarla, cambiarla y avisar si falta. */
@Composable
private fun V4TarjetaDeClabe(clabe: V4ReventaClabe, onGuardar: (String) -> Unit) {
    val c = LocalV4.current
    var texto by rememberSaveable { mutableStateOf("") }
    var editando by rememberSaveable { mutableStateOf(false) }
    var intentado by rememberSaveable { mutableStateOf(false) }
    // Al guardarse, el formulario se cierra y el campo queda limpio.
    LaunchedEffect(clabe.mensaje) {
        if (clabe.mensaje != null) {
            texto = ""
            intentado = false
            editando = false
        }
    }
    val guardada = clabe.enmascarada != null
    V4Tarjeta(radio = V4Dim.RXl, relleno = PaddingValues(16.dp)) {
        Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                V4MosaicoNegro(V4Gl.BankFill)
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text("CLABE para depósito", color = c.tx, style = V4Letra.FigS, modifier = Modifier.semantics { heading() })
                    Text("La usamos solo para depositarte lo de tus ventas.", color = c.tx2, style = V4Letra.Body)
                }
            }
            if (guardada && !editando) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    V4Icono(V4Gl.CheckCircleFill, c.ok, tam = 24.dp)
                    Text(clabe.enmascarada.orEmpty(), color = c.tx, style = V4Letra.Mono, modifier = Modifier.weight(1f))
                    V4Boton("Cambiar", { editando = true }, estilo = V4EstiloBoton.Texto, anchoCompleto = false, alto = V4Dim.Tap)
                }
            } else {
                if (!guardada) {
                    V4AvisoDeTono("Aún no guardas tu CLABE. La necesitas para recibir el pago cuando se venda un boleto tuyo.", V4Tono.Atencion)
                }
                V4Campo(
                    valor = texto,
                    onCambio = { texto = V4ReventaLogica.clabeLimpia(it) },
                    etiqueta = "CLABE de 18 dígitos",
                    marcador = "000000000000000000",
                    error = V4ReventaLogica.errorDeClabe(texto, intentado),
                    teclado = KeyboardOptions(keyboardType = KeyboardType.Number),
                )
                clabe.error?.let { V4AvisoDeTono(mensajeLegible(it), V4Tono.Error) }
                V4Boton(
                    "Guardar CLABE",
                    onClick = {
                        intentado = true
                        if (V4ReventaLogica.clabeValida(texto)) onGuardar(texto)
                    },
                    icono = V4Gl.CheckCircleFill,
                    cargando = clabe.ocupada,
                )
                if (guardada) {
                    V4Boton(
                        "Cancelar",
                        { editando = false; intentado = false; texto = "" },
                        estilo = V4EstiloBoton.Texto,
                        alto = V4Dim.Tap,
                        habilitado = !clabe.ocupada,
                    )
                }
            }
            if (clabe.mensaje != null && !editando) V4AvisoDeTono(clabe.mensaje, V4Tono.Ok)
        }
    }
}

/** Un boleto propio con «Poner en venta». */
@Composable
private fun V4TarjetaDeVendible(vendible: V4Vendible, cartel: V4CartelDeReventa?, onPoner: () -> Unit) {
    val c = LocalV4.current
    val cuando = remember(vendible.inicio, vendible.zona) { V4InicioBoletoLogica.fechaYHoraEn(vendible.inicio, vendible.zona) }
    V4Tarjeta(radio = V4Dim.RXl, relleno = PaddingValues(16.dp)) {
        Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
            Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                Box(Modifier.size(width = 64.dp, height = 84.dp).clip(RoundedCornerShape(V4Dim.RMd))) {
                    V4ImagenEvento(
                        url = cartel?.imagen,
                        titulo = vendible.evento,
                        modifier = Modifier.fillMaxSize(),
                        arte = cartel?.arte,
                        uso = UsoArte.TARJETA,
                        anchoPx = 240,
                        tituloDeRespaldo = false,
                    )
                }
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text(vendible.evento, color = c.tx, style = V4Letra.FigS, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    if (cuando.isNotEmpty()) Text(cuando, color = c.tx2, style = V4Letra.Body)
                    Text(vendible.ticket.ubicacion, color = c.tx, style = V4Letra.Strong)
                }
            }
            V4Boton("Poner en venta", onPoner, estilo = V4EstiloBoton.Suave, icono = V4Gl.TagFill, alto = V4Dim.Tap)
        }
    }
}

// ── Mis ventas ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

private fun androidx.compose.foundation.lazy.LazyListScope.pestanaVentas(
    sesionIniciada: Boolean,
    cargando: Boolean,
    ventas: List<VentaReventa>,
    clabeGuardada: Boolean,
    quitando: String?,
    onQuitar: (VentaReventa) -> Unit,
    onIrAPerfil: () -> Unit,
) {
    if (!sesionIniciada) {
        item(key = "sin-sesion") {
            V4Estado(
                glifo = V4Gl.UserCircle,
                titulo = "Tu sesión venció",
                detalle = "Vuelve a entrar para ver tus ventas.",
                boton = "Ir a mi perfil",
                onBoton = onIrAPerfil,
            )
        }
        return
    }
    if (V4ReventaLogica.requiereClabe(ventas.map { it.estado to it.estadoPago }, clabeGuardada)) {
        item(key = "pide-clabe") {
            V4AvisoDeTono(
                "Tienes ventas por depositar y todavía no guardas tu CLABE. Guárdala en la pestaña Vender para recibir tu dinero.",
                V4Tono.Atencion,
            )
        }
    }
    when {
        ventas.isEmpty() && cargando -> items(2, key = { "esqueleto-venta-$it" }) {
            V4Esqueleto(Modifier.fillMaxWidth().height(176.dp), radio = V4Dim.RXl)
        }
        ventas.isEmpty() -> item(key = "sin-ventas") {
            V4Estado(
                glifo = V4Gl.Tag,
                titulo = "Aún no vendes boletos",
                detalle = "Para vender uno, ábrelo en Boletos y toca «Revender».",
                modulo = "reventa",
            )
        }
        else -> items(ventas, key = { "venta-${it.id}" }) { venta ->
            V4TarjetaDeVenta(venta, quitando = quitando == venta.id, onQuitar = { onQuitar(venta) })
        }
    }
}

/** Una venta propia: evento, precio, estado, depósito y «Quitar anuncio» si sigue publicada. */
@Composable
private fun V4TarjetaDeVenta(venta: VentaReventa, quitando: Boolean, onQuitar: () -> Unit) {
    val c = LocalV4.current
    val cuando = remember(venta.eventoInicio, venta.eventoZona) { V4InicioBoletoLogica.fechaYHoraEn(venta.eventoInicio, venta.eventoZona) }
    val deposito = V4ReventaLogica.etiquetaDeDeposito(venta.estadoPago)
    val tono = when (V4ReventaLogica.tonoDeEstado(venta.estado)) {
        V4TonoDeVenta.Ok -> V4Tono.Ok
        V4TonoDeVenta.Info -> V4Tono.Info
        V4TonoDeVenta.Atencion -> V4Tono.Atencion
        V4TonoDeVenta.Neutro -> V4Tono.Neutro
    }
    V4Tarjeta(radio = V4Dim.RXl, relleno = PaddingValues(16.dp)) {
        Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text(venta.eventoTitulo ?: "Evento", color = c.tx, style = V4Letra.FigS, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    if (cuando.isNotEmpty()) Text(cuando, color = c.tx2, style = V4Letra.Body)
                    venta.lugar?.takeIf { it.isNotBlank() }?.let { Text(it, color = c.tx2, style = V4Letra.Body, maxLines = 2, overflow = TextOverflow.Ellipsis) }
                }
                Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(precio(venta.precioPedido ?: venta.precio), color = c.tx, style = V4Letra.FigM, maxLines = 1)
                    V4Insignia(V4ReventaLogica.etiquetaDeEstado(venta.estado), tono)
                }
            }
            if (deposito != null) {
                V4Linea()
                val colorDeposito = when {
                    V4ReventaLogica.depositado(venta.estadoPago) -> c.ok
                    V4ReventaLogica.depositoConProblema(venta.estadoPago) -> c.bad
                    else -> c.warn
                }
                val recibes = V4ReventaLogica.lineaDeRecibes(venta.neto) { precio(it) }
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    V4Icono(V4Gl.CurrencyCircleDollarFill, colorDeposito, tam = 28.dp)
                    Text(
                        buildAnnotatedString {
                            withStyle(SpanStyle(color = c.tx, fontWeight = FontWeight.SemiBold)) { append(deposito) }
                            if (recibes != null) withStyle(SpanStyle(color = c.tx2)) { append(" · $recibes") }
                        },
                        style = V4Letra.Body,
                        modifier = Modifier.weight(1f),
                    )
                }
            }
            if (V4ReventaLogica.estaActiva(venta.estado)) {
                V4Boton(
                    if (quitando) "Quitando…" else "Quitar anuncio",
                    onQuitar,
                    estilo = V4EstiloBoton.Peligro,
                    icono = V4Gl.XCircleFill,
                    cargando = quitando,
                    alto = V4Dim.Tap,
                )
            }
        }
    }
}

// ── Hojas ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** El encabezado de una hoja de reventa: el ícono, el título y, debajo, el evento y el lugar. */
@Composable
private fun V4CabeceraDeHoja(titulo: String, evento: String, detalle: String?) {
    val c = LocalV4.current
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(16.dp)) {
        V4IconoModulo("reventa", tam = 64.dp)
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(titulo, color = c.tx, style = V4Letra.Section, maxLines = 2, modifier = Modifier.semantics { heading() })
            Text(evento, color = c.tx2, style = V4Letra.Strong, maxLines = 2, overflow = TextOverflow.Ellipsis)
            if (!detalle.isNullOrBlank()) Text(detalle, color = c.tx2, style = V4Letra.Body, maxLines = 2, overflow = TextOverflow.Ellipsis)
        }
    }
}

/** El resultado de un paso de la hoja: un sello de color, el título y la explicación. */
@Composable
internal fun V4ResultadoDeHoja(glifo: Int, tono: V4Tono, titulo: String, detalle: String) {
    val c = LocalV4.current
    val (fondo, letra) = when (tono) {
        V4Tono.Ok -> c.okBg to c.ok
        V4Tono.Error -> c.badBg to c.bad
        else -> c.infoBg to c.info
    }
    Column(
        Modifier.fillMaxWidth().padding(top = 8.dp).semantics { liveRegion = LiveRegionMode.Polite },
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Box(Modifier.size(72.dp).clip(CircleShape).background(fondo), contentAlignment = Alignment.Center) {
            V4Icono(glifo, letra, tam = 36.dp)
        }
        Text(titulo, color = c.tx, style = V4Letra.FigM, textAlign = TextAlign.Center, modifier = Modifier.semantics { heading() })
        Text(detalle, color = c.tx2, style = V4Letra.Body, textAlign = TextAlign.Center)
    }
}

/** Una línea de garantía de la compra: un glifo champaña y la frase. */
@Composable
private fun V4LineaDeGarantia(glifo: Int, texto: String) {
    val c = LocalV4.current
    Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.Top) {
        V4Icono(glifo, c.goldText, tam = 24.dp, modifier = Modifier.width(28.dp))
        Text(texto, color = c.tx, style = V4Letra.Body, modifier = Modifier.weight(1f))
    }
}

/** «TOTAL A PAGAR» con la cifra grande, el desglose que manda el API y el precio original. */
@Composable
private fun V4TotalesDeReventa(anuncio: ResaleListing) {
    val c = LocalV4.current
    val total = V4ReventaLogica.totalAPagar(anuncio.askingPrice, anuncio.fee)
    V4Tarjeta(radio = V4Dim.RXl, relleno = PaddingValues(16.dp)) {
        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Text(
                if (total == null) "PRECIO DEL BOLETO" else "TOTAL A PAGAR",
                color = c.tx2,
                style = V4Letra.LabelStrong.copy(letterSpacing = 0.8.sp),
            )
            V4CifraQueCabe(precio(total ?: anuncio.askingPrice), c.tx, estilo = V4Letra.FigXl)
            if (anuncio.fee != null) {
                V4Linea()
                V4FilaDeTotal("Boleto", precio(anuncio.askingPrice))
                V4FilaDeTotal("Cargo por servicio", precio(anuncio.fee))
            }
            anuncio.precioOriginal?.takeIf { it > 0 }?.let {
                Text("Precio original del boleto: ${precio(it)}", color = c.tx2, style = V4Letra.Body)
            }
        }
    }
}

@Composable
private fun V4FilaDeTotal(titulo: String, valor: String) {
    val c = LocalV4.current
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Text(titulo, color = c.tx2, style = V4Letra.Body, modifier = Modifier.weight(1f))
        Spacer(Modifier.width(12.dp))
        Text(valor, color = c.tx, style = V4Letra.Strong.copy(fontFeatureSettings = "tnum"))
    }
}

/**
 * La hoja de comprar un boleto de reventa: el total con los garantías, el pago en la página del banco, la espera, y el resultado
 * (pagado, no se pudo, devolución, sin respuesta). El pago lo sigue el servidor: cada 3 segundos se le pregunta cómo va.
 */
@Composable
private fun V4HojaDeCompra(
    anuncio: ResaleListing,
    cartel: V4CartelDeReventa?,
    compra: V4ReventaCompra,
    onComprar: () -> Unit,
    onRevisarPago: () -> Unit,
    onReintentar: () -> Unit,
    onCerrar: () -> Unit,
    onVerBoletos: () -> Unit,
) {
    val c = LocalV4.current
    val contexto = LocalContext.current
    val publicId = compra.checkout?.publicId
    var esperaSegundos by remember(publicId) { mutableIntStateOf(0) }
    var revisiones by remember(publicId) { mutableIntStateOf(0) }
    var abierta by rememberSaveable(publicId) { mutableStateOf(false) }
    val paso = V4ReventaLogica.paso(compra.iniciando, compra.error, compra.checkout?.status, compra.checkout != null, esperaSegundos)
    val url = V4ReventaLogica.urlDePago(compra.checkout?.redirectUrl, BuildConfig.WEB_BASE_URL)
    val revisar by rememberUpdatedState(onRevisarPago)

    // Al empezar el pago se abre la página del banco una vez; si la persona la cierra, la hoja tiene el botón para abrirla otra vez.
    LaunchedEffect(publicId, url) {
        if (publicId != null && url != null && !abierta) {
            abierta = true
            openCustomTab(contexto, url)
        }
    }
    // Mientras se espera, cada 3 segundos se pregunta cómo va el pago; a los 2 minutos se deja de preguntar y se dice.
    val esperando = paso == V4PasoDeCompra.Esperando
    LaunchedEffect(publicId, esperando, revisiones) {
        if (!esperando) return@LaunchedEffect
        while (isActive) {
            delay(V4ReventaLogica.SEGUNDOS_ENTRE_REVISIONES * 1000L)
            esperaSegundos += V4ReventaLogica.SEGUNDOS_ENTRE_REVISIONES
            revisar()
        }
    }

    val total = V4ReventaLogica.totalAPagar(anuncio.askingPrice, anuncio.fee)
    val lugar = anuncio.seatLabel
    V4HojaModal(onCerrar = onCerrar, cerrable = paso != V4PasoDeCompra.Iniciando) {
        Column(
            Modifier.weight(1f, fill = false).v4Desplazable(fondo = LocalV4.current.card).padding(top = 8.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            V4CabeceraDeHoja("Boleto de reventa", anuncio.eventTitle ?: "Evento", lugar)
            when (paso) {
                V4PasoDeCompra.Confirmar, V4PasoDeCompra.Iniciando -> {
                    V4TotalesDeReventa(anuncio)
                    V4Tarjeta(radio = V4Dim.RXl, relleno = PaddingValues(16.dp)) {
                        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                            V4LineaDeGarantia(V4Gl.SealCheckFill, "Reventa oficial: el boleto sale de la misma boletera.")
                            V4LineaDeGarantia(V4Gl.ShieldCheckFill, "Verificado: el servidor revisa que el boleto siga vigente.")
                            V4LineaDeGarantia(V4Gl.QrCodeFill, "QR nuevo al comprar: el del vendedor deja de servir.")
                        }
                    }
                    Text(
                        if (anuncio.fee == null) {
                            "Pagas con tarjeta en la página segura del banco. El total, con el cargo por servicio, lo calcula el servidor al empezar el pago."
                        } else {
                            "Pagas con tarjeta en la página segura del banco."
                        },
                        color = c.tx2,
                        style = V4Letra.Meta,
                    )
                    V4Boton(
                        if (anuncio.fee == null) "Comprar por ${precio(anuncio.askingPrice)}" else "Pagar ${precio(total ?: anuncio.askingPrice)}",
                        onComprar,
                        icono = V4Gl.LockSimpleFill,
                        cargando = paso == V4PasoDeCompra.Iniciando,
                    )
                    V4Boton("Cancelar", onCerrar, estilo = V4EstiloBoton.Texto, alto = V4Dim.Tap, habilitado = paso != V4PasoDeCompra.Iniciando)
                }
                V4PasoDeCompra.Esperando -> {
                    Column(
                        Modifier.fillMaxWidth().padding(top = 8.dp).semantics { liveRegion = LiveRegionMode.Polite },
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        CircularProgressIndicator(color = c.goldText, strokeWidth = 4.dp, modifier = Modifier.size(48.dp))
                        Text("Esperando tu pago", color = c.tx, style = V4Letra.FigM, textAlign = TextAlign.Center, modifier = Modifier.semantics { heading() })
                        val aPagar = compra.checkout?.amount ?: total
                        if (aPagar != null) Text("Total a pagar: ${precio(aPagar)}", color = c.tx, style = V4Letra.Strong, textAlign = TextAlign.Center)
                        Text(
                            "Termina el pago en la página del banco. En cuanto se confirme, el boleto aparece en Boletos. " +
                                "Si cierras esta hoja, aparecerá ahí cuando el pago se confirme.",
                            color = c.tx2,
                            style = V4Letra.Body,
                            textAlign = TextAlign.Center,
                        )
                    }
                    if (url != null) {
                        V4Boton("Abrir la página de pago", { openCustomTab(contexto, url) }, estilo = V4EstiloBoton.Suave, icono = V4Gl.CreditCardFill)
                    }
                    V4Boton("Ya pagué, revisar ahora", { revisar() }, icono = V4Gl.ArrowClockwise)
                    V4Boton("Cerrar", onCerrar, estilo = V4EstiloBoton.Texto, alto = V4Dim.Tap)
                }
                V4PasoDeCompra.Pagada -> {
                    V4ResultadoDeHoja(
                        V4Gl.CheckCircleFill, V4Tono.Ok, "¡Listo, es tuyo!",
                        "Se confirmó el pago. Tu boleto ya está en Boletos, con un QR nuevo que solo funciona en este ${Aparato.nombre}.",
                    )
                    V4Boton("Ver mis boletos", onVerBoletos, icono = V4Gl.TicketFill)
                }
                V4PasoDeCompra.Fallo -> {
                    V4ResultadoDeHoja(
                        V4Gl.WarningOctagonFill, V4Tono.Error, "No se pudo comprar",
                        mensajeLegible(compra.error ?: V4ReventaLogica.mensajeDePagoFallido(compra.checkout?.status)),
                    )
                    V4Boton("Intentar de nuevo", onReintentar)
                    V4Boton("Cerrar", onCerrar, estilo = V4EstiloBoton.Texto, alto = V4Dim.Tap)
                }
                V4PasoDeCompra.Devolucion -> {
                    V4ResultadoDeHoja(
                        V4Gl.ArrowUUpLeft, V4Tono.Info, "Estamos devolviendo tu pago",
                        "El boleto ya no estaba disponible cuando se confirmó el pago. El servidor está regresando el importe a tu tarjeta.",
                    )
                    V4Boton("Entendido", onCerrar)
                }
                V4PasoDeCompra.SinRespuesta -> {
                    V4ResultadoDeHoja(
                        V4Gl.ClockCountdownFill, V4Tono.Info, "Todavía no vemos tu pago",
                        "Si ya pagaste, puede tardar un poco en confirmarse: el boleto aparecerá en Boletos. Si no terminaste el pago, ábrelo otra vez.",
                    )
                    V4Boton("Revisar de nuevo", { esperaSegundos = 0; revisiones += 1; revisar() }, icono = V4Gl.ArrowClockwise)
                    if (url != null) {
                        V4Boton(
                            "Abrir la página de pago",
                            { esperaSegundos = 0; revisiones += 1; openCustomTab(contexto, url) },
                            estilo = V4EstiloBoton.Suave,
                            icono = V4Gl.CreditCardFill,
                        )
                    }
                    V4Boton("Cerrar", onCerrar, estilo = V4EstiloBoton.Texto, alto = V4Dim.Tap)
                }
            }
        }
    }
}

/** La hoja de poner un boleto propio en la reventa oficial. El precio y el tope los valida el servidor; su mensaje se muestra tal cual. */
@Composable
private fun V4HojaDePublicar(
    vendible: V4Vendible,
    clabeFaltante: Boolean,
    publicacion: V4ReventaPublicacion,
    onPublicar: (Double) -> Unit,
    onCerrar: () -> Unit,
    onListo: () -> Unit,
) {
    var precioTexto by rememberSaveable { mutableStateOf("") }
    var intentado by rememberSaveable { mutableStateOf(false) }
    V4HojaModal(onCerrar = onCerrar, cerrable = !publicacion.ocupada) {
        Column(
            Modifier.weight(1f, fill = false).imePadding().v4Desplazable(fondo = LocalV4.current.card).padding(top = 8.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            V4CabeceraDeHoja("Poner en reventa", vendible.evento, vendible.ticket.ubicacion)
            if (publicacion.publicado) {
                V4ResultadoDeHoja(
                    V4Gl.CheckCircleFill, V4Tono.Ok, "Tu boleto está a la venta",
                    "Publicamos tu anuncio. Ya aparece en Mis ventas, donde puedes quitarlo cuando quieras. " +
                        "Cuando alguien lo compre, el depósito llega a tu CLABE.",
                )
                V4Boton("Listo", onListo)
            } else {
                V4AvisoDeTono(
                    "Tú pones el precio y el servidor revisa que esté dentro del tope de este evento. " +
                        "Al ponerlo en venta, el boleto sale de tu lista; si lo quitas de la venta, regresa. " +
                        "Quien lo compre recibe un QR nuevo.",
                    V4Tono.Info,
                )
                if (clabeFaltante) {
                    V4AvisoDeTono(
                        "Todavía no guardas tu CLABE. La necesitas para recibir el pago cuando se venda: agrégala en Reventa, pestaña Vender.",
                        V4Tono.Atencion,
                    )
                }
                V4Campo(
                    valor = precioTexto,
                    onCambio = { precioTexto = V4ReventaLogica.precioLimpio(it) },
                    etiqueta = "Precio del boleto (MXN)",
                    marcador = "850.00",
                    error = if (intentado && V4ReventaLogica.precio(precioTexto) == null) "Escribe un precio mayor a cero." else null,
                    teclado = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                )
                publicacion.error?.let { V4AvisoDeTono(mensajeLegible(it), V4Tono.Error) }
                V4Boton(
                    "Poner en venta",
                    onClick = {
                        intentado = true
                        V4ReventaLogica.precio(precioTexto)?.let(onPublicar)
                    },
                    icono = V4Gl.TagFill,
                    cargando = publicacion.ocupada,
                )
                V4Boton("Cancelar", onCerrar, estilo = V4EstiloBoton.Texto, alto = V4Dim.Tap, habilitado = !publicacion.ocupada)
            }
            Spacer(Modifier.heightIn(min = 4.dp))
        }
    }
}
