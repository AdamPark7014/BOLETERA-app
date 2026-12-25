package mx.boletera.mobile.ui.v4

import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import mx.boletera.mobile.data.CausaDeFalla
import mx.boletera.mobile.data.UsoArte
import mx.boletera.mobile.data.Wallet
import mx.boletera.mobile.data.WalletTicket
import mx.boletera.mobile.data.avisoDeCopias
import mx.boletera.mobile.data.detalleDeError
import mx.boletera.mobile.data.detalleSinRepetirTitulo
import mx.boletera.mobile.ui.EstadoCartera
import mx.boletera.mobile.ui.comprador.GrupoBoletos
import mx.boletera.mobile.ui.comprador.VisualEvento
import mx.boletera.mobile.ui.comprador.agruparBoletos
import mx.boletera.mobile.ui.comprador.boletoParaMostrar
import mx.boletera.mobile.ui.comprador.diaYMes
import mx.boletera.mobile.ui.comprador.estadoDePasado
import mx.boletera.mobile.ui.comprador.letraGrande
import mx.boletera.mobile.ui.comprador.textoCantidadBoletos

/**
 * Boletos (diseño v4, maqueta 12). El título con «Reventa» al lado, el subtítulo de una línea, «Próximos» y «Pasados» con su cuenta y
 * una tarjeta por evento: cartel con el día en una franja negra, título, cuándo (24 h), dónde, «En N días» y cuántos boletos. Al final,
 * «¿Compraste sin cuenta?» abre la hoja del código de orden. Solo cambia la presentación: de dónde salen los boletos, cómo se agrupan,
 * qué pasa al tocar un evento, las copias sin señal, jalar para actualizar y la pulsación larga (reenviar o quitar de este teléfono)
 * son los de siempre.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun V4BoletosScreen(
    estado: EstadoCartera,
    visual: (eventId: String) -> VisualEvento,
    ahora: Long,
    onAgregarOrden: (String) -> Unit,
    onAbrirBoleto: (Wallet, WalletTicket) -> Unit,
    onRefrescar: () -> Unit,
    onOlvidar: (String) -> Unit,
    onReenviar: (Wallet) -> Unit,
    onVerCartelera: () -> Unit,
    onReventa: () -> Unit,
    onConfirmarCorreo: () -> Unit = {},
) {
    var agregando by remember { mutableStateOf(false) }
    var refrescando by remember { mutableStateOf(false) }
    LaunchedEffect(estado.cargando) { if (!estado.cargando) refrescando = false }
    LaunchedEffect(refrescando) { if (refrescando) { delay(8000); refrescando = false } }

    // Un boleto puede venir de la cuenta y de una orden guardada: se muestra una sola vez, agrupado por evento.
    val grupos = remember(estado.carteras, ahora) { agruparBoletos(estado.carteras, ahora) }
    val proximos = remember(grupos) { grupos.filter { !it.pasado } }
    val pasados = remember(grupos) { grupos.filter { it.pasado } }
    val hayBoletos = grupos.isNotEmpty()

    V4Tema(ancho = v4AnchoDeLectura()) {
        val c = LocalV4.current
        val arriba = WindowInsets.statusBars.asPaddingValues().calculateTopPadding()
        Box(Modifier.fillMaxSize()) {
            PullToRefreshBox(
                isRefreshing = refrescando,
                onRefresh = { refrescando = true; onRefrescar() },
                modifier = Modifier.fillMaxSize(),
            ) {
                val lista = rememberLazyListState()
                LazyColumn(
                    Modifier.fillMaxSize().v4VeloDeBarraDeEstado(lista),
                    state = lista,
                    contentPadding = PaddingValues(start = V4Dim.Pad, end = V4Dim.Pad, top = arriba + 12.dp, bottom = 32.dp),
                ) {
                    item(key = "encabezado") { V4EncabezadoDeBoletos(sinBoletos = !hayBoletos, onReventa = onReventa) }
                    if (estado.faltaCorreo) {
                        item(key = "confirmar-correo") {
                            Box(Modifier.padding(top = 16.dp)) {
                                V4AvisoDeBoletos(
                                    "Confirma tu correo para ver tus compras y boletos recibidos. Si habías puesto contraseña, deja de funcionar.",
                                    V4Gl.EnvelopeSimpleFill,
                                    accion = "Confirmar",
                                    onAccion = onConfirmarCorreo,
                                )
                            }
                        }
                    }

                    if (!estado.sincronizada && hayBoletos) {
                        item(key = "copias") {
                            val causa = estado.causa ?: CausaDeFalla.SIN_SENAL
                            Box(Modifier.padding(top = 16.dp)) {
                                if (causa == CausaDeFalla.SIN_SENAL) {
                                    V4AvisoDeBoletos(avisoDeCopias(causa), V4Gl.WifiSlash)
                                } else {
                                    V4AvisoDeBoletos(avisoDeCopias(causa), V4Gl.WarningCircleFill, accion = "Reintentar", onAccion = onRefrescar)
                                }
                            }
                        }
                    }
                    estado.error?.let { mensaje ->
                        item(key = "error") {
                            val titulo = when {
                                estado.causa == CausaDeFalla.SIN_SENAL -> "Sin señal"
                                estado.causa == CausaDeFalla.SESION -> "Tu sesión venció"
                                hayBoletos -> "No pudimos actualizar"
                                else -> "No pudimos cargar tus boletos"
                            }
                            val detalle = detalleSinRepetirTitulo(titulo, detalleDeError(mensaje)) +
                                if (hayBoletos) " Tus boletos guardados siguen funcionando." else ""
                            val glifo = if (estado.causa == CausaDeFalla.SIN_SENAL) V4Gl.WifiSlash else V4Gl.WarningCircleFill
                            if (hayBoletos) {
                                Box(Modifier.padding(top = 16.dp)) {
                                    V4AvisoDeBoletos("$titulo · $detalle".trim(), glifo, accion = "Reintentar", onAccion = onRefrescar)
                                }
                            } else {
                                V4Estado(
                                    glifo = glifo,
                                    titulo = titulo,
                                    detalle = detalle.trim(),
                                    boton = "Reintentar",
                                    onBoton = onRefrescar,
                                    tono = if (estado.causa == CausaDeFalla.SIN_SENAL) V4Tono.Atencion else V4Tono.Error,
                                )
                            }
                        }
                    }
                    estado.aviso?.let { aviso ->
                        item(key = "aviso") {
                            Text(aviso, color = c.warn, style = V4Letra.Body, modifier = Modifier.padding(top = 16.dp))
                        }
                    }

                    when {
                        !hayBoletos && estado.cargando -> item(key = "cargando") { V4EsqueletoDeBoletos() }
                        // Con falla y sin copias en el teléfono no sabemos si hay boletos: decir «Todavía no hay boletos» contradecía el
                        // error de arriba. Solo el error y su «Reintentar».
                        !hayBoletos && estado.error != null -> item(key = "sin-cuenta-error") { V4SinCuenta(onClick = { agregando = true }, primero = false) }
                        !hayBoletos -> {
                            item(key = "vacio") {
                                V4Estado(
                                    glifo = V4Gl.Ticket,
                                    titulo = "Todavía no hay boletos aquí",
                                    detalle = "Cuando compres un boleto lo verás en esta pestaña, con su QR listo para la puerta.",
                                    boton = "Ver cartelera",
                                    onBoton = onVerCartelera,
                                )
                            }
                            item(key = "sin-cuenta-vacio") { V4SinCuenta(onClick = { agregando = true }, primero = false) }
                        }
                        else -> {
                            if (proximos.isNotEmpty()) {
                                item(key = "t-proximos") { V4TituloConCuenta("Próximos", proximos.size, primero = true) }
                                items(proximos, key = { "p-" + it.evento.id }) { g ->
                                    V4TarjetaDeBoletos(g, visual(g.evento.id), ahora, onAbrirBoleto, onReenviar, onOlvidar)
                                }
                            } else if (pasados.isNotEmpty()) {
                                item(key = "t-proximos-vacio") {
                                    Column(Modifier.padding(top = V4Dim.GapSec), verticalArrangement = Arrangement.spacedBy(V4Dim.TituloAContenido)) {
                                        Text("Próximos", color = c.tx, style = V4Letra.Section, modifier = Modifier.semantics { heading() })
                                        Text(
                                            "No tienes boletos de eventos que vengan. Los de eventos que ya pasaron están abajo.",
                                            color = c.tx2,
                                            style = V4Letra.Body,
                                        )
                                    }
                                }
                            }
                            if (pasados.isNotEmpty()) {
                                item(key = "t-pasados") { V4TituloConCuenta("Pasados", pasados.size, primero = false) }
                                items(pasados, key = { "a-" + it.evento.id }) { g ->
                                    V4TarjetaDeBoletos(g, visual(g.evento.id), ahora, onAbrirBoleto, onReenviar, onOlvidar)
                                }
                            }
                            item(key = "sin-cuenta") { V4SinCuenta(onClick = { agregando = true }, primero = false) }
                        }
                    }
                }
            }
            // Lo que se desliza no pasa por debajo del reloj: un velo del color del fondo en la barra de estado.
            Box(
                Modifier
                    .align(Alignment.TopCenter)
                    .fillMaxWidth()
                    .height(arriba + 6.dp)
                    .background(Brush.verticalGradient(0f to c.bg, 0.85f to c.bg, 1f to Color.Transparent)),
            )
        }

        if (agregando) {
            V4HojaModal(onCerrar = { agregando = false }) {
                V4AgregarOrden(
                    cargando = estado.cargando,
                    onAgregar = { agregando = false; onAgregarOrden(it) },
                )
            }
        }
    }
}

/** «Boletos» y, a su lado, «Reventa»; si no caben en un renglón (letra grande), «Reventa» baja debajo del título. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun V4EncabezadoDeBoletos(sinBoletos: Boolean, onReventa: () -> Unit) {
    val c = LocalV4.current
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        FlowRow(
            Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Text("Boletos", color = c.tx, style = V4Letra.Title, modifier = Modifier.align(Alignment.CenterVertically).semantics { heading() })
            V4BotonReventa(onReventa, Modifier.align(Alignment.CenterVertically))
        }
        V4BoletosLogica.subtitulo(sinBoletos)?.let { Text(it, color = c.tx3, style = V4Letra.Body) }
    }
}

/** «Reventa»: pastilla blanca con la etiqueta y el glifo de la etiqueta de precio. Mismo nombre accesible que siempre. */
@Composable
private fun V4BotonReventa(onClick: () -> Unit, modifier: Modifier = Modifier) {
    val c = LocalV4.current
    val forma = RoundedCornerShape(50)
    Row(
        modifier
            .heightIn(min = 52.dp)
            .v4Sombra(1, forma)
            .clip(forma)
            .background(c.card)
            .then(if (c.oscuro) Modifier.border(1.dp, c.line, forma) else Modifier)
            .clickable(role = Role.Button, onClickLabel = "Reventa de boletos", onClick = onClick)
            .padding(horizontal = 20.dp)
            .semantics { contentDescription = "Reventa de boletos" },
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        V4Icono(V4Gl.Tag, c.tx, tam = 24.dp)
        Text("Reventa", color = c.tx, style = V4Letra.Strong, maxLines = 1, softWrap = false)
    }
}

/** El título de una sección con su cuenta en una pastilla: «Próximos 2». */
@Composable
private fun V4TituloConCuenta(titulo: String, cuenta: Int, primero: Boolean) {
    val c = LocalV4.current
    Row(
        Modifier
            .fillMaxWidth()
            .padding(top = if (primero) V4Dim.GapSec else 28.dp, bottom = V4Dim.TituloAContenido)
            .semantics(mergeDescendants = true) {
                heading()
                contentDescription = "$titulo, $cuenta"
            },
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text(titulo, color = c.tx, style = V4Letra.Section)
        Box(
            Modifier.heightIn(min = 32.dp).widthIn(min = 32.dp).clip(CircleShape).background(c.bg2).padding(horizontal = 12.dp),
            contentAlignment = Alignment.Center,
        ) {
            Text("$cuenta", color = c.tx2, style = V4Letra.Strong, maxLines = 1)
        }
    }
}

/**
 * Una tarjeta de la lista: cartel (82 × 108) con el día en una franja negra, título, cuándo, dónde y, abajo, el chip y los boletos. Los
 * eventos que ya pasaron se ven en una tarjeta más tenue y con la franja gris; nunca con el texto a medias de opacidad.
 */
@OptIn(ExperimentalFoundationApi::class, ExperimentalLayoutApi::class)
@Composable
private fun V4TarjetaDeBoletos(
    grupo: GrupoBoletos,
    visual: VisualEvento,
    ahora: Long,
    onAbrirBoleto: (Wallet, WalletTicket) -> Unit,
    onReenviar: (Wallet) -> Unit,
    onOlvidar: (String) -> Unit,
) {
    val c = LocalV4.current
    val ev = grupo.evento
    val pasado = grupo.pasado
    val forma = RoundedCornerShape(V4Dim.RLg)
    val grande = letraGrande()
    val chip = remember(ev, pasado, ahora) { V4BoletosLogica.chip(ev, pasado, ahora) }
    val primero = remember(grupo) { grupo.boletos.first() }
    val sePuedeQuitar = !primero.cartera.publicId.startsWith("mine:")
    var menu by remember { mutableStateOf(false) }
    val etiqueta = remember(grupo, chip) {
        V4BoletosLogica.etiquetaAccesible(grupo, chip, if (pasado && chip == null) estadoDePasado(grupo) else null)
    }
    val cuando = V4BoletosLogica.cuando(ev.startsAt, ev.timezone)
    val abrir = { val b = boletoParaMostrar(grupo); onAbrirBoleto(b.cartera, b.boleto) }
    Box(Modifier.fillMaxWidth().padding(bottom = 12.dp)) {
        Row(
            Modifier
                .fillMaxWidth()
                .then(if (pasado) Modifier else Modifier.v4Sombra(1, forma))
                .clip(forma)
                .background(if (pasado) c.card2 else c.card)
                .then(if (c.oscuro) Modifier.border(1.dp, c.line, forma) else Modifier)
                .combinedClickable(
                    role = Role.Button,
                    onClickLabel = if (pasado || ev.cancelado) "Abrir tus boletos de este evento" else "Mostrar el código QR",
                    onClick = abrir,
                    onLongClickLabel = "Más opciones",
                    onLongClick = { menu = true },
                )
                .padding(12.dp)
                .semantics(mergeDescendants = true) {
                    contentDescription = etiqueta
                    customActions = buildList {
                        add(CustomAccessibilityAction("Reenviar al correo") { onReenviar(primero.cartera); true })
                        if (sePuedeQuitar) add(CustomAccessibilityAction("Quitar de este teléfono") { onOlvidar(primero.cartera.publicId); true })
                    }
                },
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            V4CartelConDia(grupo, visual)
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(
                    ev.title,
                    color = if (pasado) c.tx2 else c.tx,
                    style = V4Letra.Section,
                    maxLines = if (grande) 4 else 2,
                    overflow = TextOverflow.Ellipsis,
                )
                if (cuando.isNotEmpty()) {
                    Text(cuando, color = c.tx2, style = V4Letra.Strong, maxLines = if (grande) 3 else 1, overflow = TextOverflow.Ellipsis)
                }
                ev.venue?.takeIf { it.isNotBlank() }?.let {
                    Text(it, color = c.tx3, style = V4Letra.Body, maxLines = if (grande) 3 else 1, overflow = TextOverflow.Ellipsis)
                }
                FlowRow(
                    Modifier.padding(top = 8.dp),
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    chip?.let {
                        V4Insignia(
                            it.texto,
                            when (it.tono) {
                                V4TonoChipDeEvento.Dias -> V4Tono.Info
                                V4TonoChipDeEvento.Aviso -> V4Tono.Atencion
                                V4TonoChipDeEvento.Malo -> V4Tono.Error
                            },
                            Modifier.align(Alignment.CenterVertically),
                        )
                    }
                    Row(
                        Modifier.align(Alignment.CenterVertically),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        V4Icono(V4Gl.Ticket, if (pasado) c.tx2 else c.tx, tam = 20.dp)
                        Text(
                            textoCantidadBoletos(grupo.boletos.size),
                            color = if (pasado) c.tx2 else c.tx,
                            style = V4Letra.Strong,
                            maxLines = 1,
                        )
                    }
                }
            }
            V4Icono(V4Gl.CaretRight, c.tx3, tam = 20.dp)
        }
        Box(Modifier.align(Alignment.TopEnd)) {
            DropdownMenu(expanded = menu, onDismissRequest = { menu = false }, containerColor = c.card) {
                DropdownMenuItem(
                    text = { Text("Reenviar al correo", color = c.tx, style = V4Letra.Body) },
                    onClick = { menu = false; onReenviar(primero.cartera) },
                )
                if (sePuedeQuitar) {
                    DropdownMenuItem(
                        text = { Text("Quitar de ${v4EsteAparato()}", color = c.tx, style = V4Letra.Body) },
                        onClick = { menu = false; onOlvidar(primero.cartera.publicId) },
                    )
                }
            }
        }
    }
}

/**
 * El cartel con el día y el mes en una franja negra abajo (gris en los pasados): el texto champaña queda a más de 4.5:1 sobre cualquier
 * foto. La cara va arriba (punto focal del retrato) y la franja solo tapa el pecho: nada de texto sobre una cara.
 */
@Composable
private fun V4CartelConDia(grupo: GrupoBoletos, visual: VisualEvento) {
    val c = LocalV4.current
    val ev = grupo.evento
    val pasado = grupo.pasado
    val matiz = rememberMatizDelEvento(ev.arte, visual.imagen)
    val tinte = remember(matiz, c.oscuro) { V4Tinte.de(matiz ?: V4Tinte.MATIZ_RESPALDO, c.oscuro) }
    val fecha = remember(ev.startsAt, ev.timezone) { diaYMes(ev.startsAt, ev.timezone) }
    Box(Modifier.size(width = 82.dp, height = 108.dp).clip(RoundedCornerShape(V4Dim.RMd))) {
        CompositionLocalProvider(LocalV4Tinte provides tinte) {
            V4ImagenEvento(
                url = visual.imagen ?: ev.image,
                titulo = ev.title,
                modifier = Modifier.fillMaxSize().alpha(if (pasado || ev.cancelado) 0.8f else 1f),
                arte = ev.arte,
                uso = UsoArte.TARJETA,
                anchoPx = 330,
                tituloDeRespaldo = false,
            )
        }
        Column(
            Modifier
                .align(Alignment.BottomCenter)
                .fillMaxWidth()
                .background(if (pasado) Color.Black.copy(alpha = 0.74f) else V4Negro)
                .padding(vertical = 4.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            if (fecha != null) {
                Text(
                    fecha.first,
                    color = V4Oro.C200,
                    style = V4Letra.FigM.copy(fontSize = 18.sp, lineHeight = 20.sp),
                    maxLines = 1,
                )
                Text(
                    fecha.second,
                    color = V4Oro.C300,
                    style = V4Letra.Tab.copy(fontSize = 11.sp, lineHeight = 12.sp, letterSpacing = 1.4.sp),
                    maxLines = 1,
                )
            } else {
                V4Icono(V4Gl.TicketFill, V4Oro.C200, tam = 20.dp)
            }
        }
    }
}

/** «¿Compraste sin cuenta?»: fila discontinua que abre la hoja del código de orden. Mismo nombre accesible que siempre. */
@Composable
private fun V4SinCuenta(onClick: () -> Unit, primero: Boolean) {
    val c = LocalV4.current
    val forma = RoundedCornerShape(V4Dim.RLg)
    val trazo = c.line2
    Row(
        Modifier
            .fillMaxWidth()
            .padding(top = if (primero) 0.dp else 16.dp)
            .heightIn(min = 68.dp)
            .clip(forma)
            .clickable(role = Role.Button, onClick = onClick)
            .drawBehind {
                // El trazo va por dentro del borde (a media raya) para que la esquina no se recorte.
                val medio = 0.75.dp.toPx()
                drawRoundRect(
                    color = trazo,
                    topLeft = Offset(medio, medio),
                    size = Size(size.width - 2 * medio, size.height - 2 * medio),
                    cornerRadius = CornerRadius(V4Dim.RLg.toPx() - medio),
                    style = Stroke(width = 1.5.dp.toPx(), pathEffect = PathEffect.dashPathEffect(floatArrayOf(6.dp.toPx(), 5.dp.toPx()))),
                )
            }
            .padding(12.dp)
            .semantics(mergeDescendants = true) { contentDescription = "¿Compraste sin cuenta? Agregar con código de orden" },
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Box(Modifier.size(44.dp), contentAlignment = Alignment.Center) { V4Icono(V4Gl.Receipt, c.goldText, tam = 24.dp) }
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text("¿Compraste sin cuenta?", color = c.tx, style = V4Letra.Strong)
            Text("Agregar con código de orden", color = c.goldText, style = V4Letra.LabelStrong)
        }
        V4Icono(V4Gl.CaretRight, c.tx3, tam = 20.dp)
    }
}

/**
 * Aviso de una línea sobre la lista: copias guardadas sin señal o que no se pudieron actualizar. Ámbar, con su glifo y, si hay algo que
 * intentar, «Reintentar» con zona táctil de 48 dp.
 */
@Composable
internal fun V4AvisoDeBoletos(texto: String, glifo: Int, accion: String? = null, onAccion: () -> Unit = {}) {
    val c = LocalV4.current
    val forma = RoundedCornerShape(V4Dim.RMd)
    Row(
        Modifier.fillMaxWidth().clip(forma).background(c.warnBg).padding(start = 14.dp, top = 6.dp, bottom = 6.dp, end = if (accion != null) 4.dp else 14.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        V4Icono(glifo, c.warn, tam = 20.dp)
        Spacer(Modifier.width(10.dp))
        Text(texto, color = c.tx, style = V4Letra.Label, modifier = Modifier.weight(1f).padding(vertical = 6.dp))
        if (accion != null) {
            Box(
                Modifier
                    .heightIn(min = V4Dim.Tap)
                    .clip(RoundedCornerShape(50))
                    .clickable(role = Role.Button, onClick = onAccion)
                    .padding(horizontal = 12.dp),
                contentAlignment = Alignment.Center,
            ) {
                Text(accion, color = c.goldText, style = V4Letra.LabelStrong, maxLines = 1)
            }
        }
    }
}

/** El esqueleto de la lista: dos tarjetas con la misma geometría que las reales. */
@Composable
private fun V4EsqueletoDeBoletos() {
    Column(Modifier.padding(top = V4Dim.GapSec), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        V4Esqueleto(Modifier.width(150.dp).height(28.dp), radio = 8.dp)
        repeat(2) { V4Esqueleto(Modifier.fillMaxWidth().height(132.dp), radio = V4Dim.RLg) }
    }
}

/** La hoja del código de orden: si compraste sin cuenta, el boleto queda en este teléfono. */
@Composable
private fun V4AgregarOrden(cargando: Boolean, onAgregar: (String) -> Unit) {
    val c = LocalV4.current
    var texto by remember { mutableStateOf("") }
    val enviar = { if (texto.isNotBlank() && !cargando) onAgregar(texto) }
    Column(
        Modifier.padding(start = V4Dim.Pad, end = V4Dim.Pad, top = 8.dp, bottom = 28.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text("Agregar con código de orden", color = c.tx, style = V4Letra.Section, modifier = Modifier.semantics { heading() })
        Text(
            "Si compraste sin cuenta, el código viene en el correo de tu orden. Al agregarlo, el boleto queda en ${v4EsteAparato()}.",
            color = c.tx2,
            style = V4Letra.Body,
        )
        V4Campo(
            valor = texto,
            onCambio = { texto = it.trim() },
            etiqueta = "Código de orden",
            marcador = "Ejemplo: BLT-XXXXXX",
            teclado = KeyboardOptions(
                capitalization = KeyboardCapitalization.Characters,
                autoCorrectEnabled = false,
                imeAction = ImeAction.Done,
            ),
            acciones = KeyboardActions(onDone = { enviar() }),
        )
        V4Boton("Añadir", onClick = { enviar() }, habilitado = texto.isNotBlank(), cargando = cargando)
    }
}
