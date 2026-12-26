package mx.boletera.mobile.ui.v4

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
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import kotlinx.coroutines.delay
import mx.boletera.mobile.data.ABONOS_CANTIDAD_MAX
import mx.boletera.mobile.data.ABONOS_CANTIDAD_MIN
import mx.boletera.mobile.data.ABONOS_SONDEO_MS
import mx.boletera.mobile.data.Abono
import mx.boletera.mobile.data.AbonoComprado
import mx.boletera.mobile.data.CompraAbono
import mx.boletera.mobile.data.ErrorEquipo
import mx.boletera.mobile.data.EstadoCompraAbono
import mx.boletera.mobile.data.FaseDePase
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.abonoInicial
import mx.boletera.mobile.data.acotarCantidadAbonos
import mx.boletera.mobile.data.debeAbrirBanco
import mx.boletera.mobile.data.detalleMetodoAbono
import mx.boletera.mobile.data.etiquetaMetodoAbono
import mx.boletera.mobile.data.mensajeDePagoDeMembresia
import mx.boletera.mobile.data.mensajeEstadoAbono
import mx.boletera.mobile.data.nombresDistinguidos
import mx.boletera.mobile.data.progresoDePase
import mx.boletera.mobile.data.textoCantidadAbonos
import mx.boletera.mobile.data.tituloEstadoAbono
import mx.boletera.mobile.data.totalDeAbonos
import mx.boletera.mobile.ui.AbonosUi
import mx.boletera.mobile.ui.PagoAbonoUi
import mx.boletera.mobile.ui.comprador.precio
import mx.boletera.mobile.ui.copiar

/*
 * Abonos de temporada v4 (maquetas 60, 60-oscuro y 61). «A la venta»: una tarjeta por abono con la tira de carteles de sus eventos, el
 * nombre, la temporada, el precio y cuántos eventos incluye; el elegido lleva el filo dorado y abajo se ve qué incluye, la cantidad y
 * cómo se paga; el total y «Pagar» quedan fijos abajo. «Mis abonos»: el pase con su barra de temporada y un solo botón. «Pago de tu
 * abono»: el estado al día, el importe exacto del API y la CLABE o la referencia con su botón de copiar.
 * Las reglas viven en el API (y en data/Abonos.kt): aquí solo se pinta. El único número que se arma en el teléfono es el total ANTES de
 * pagar (precio × cantidad); el importe que vale es el que devuelve el API.
 */

/** Desde este ancho (tableta, teléfono acostado) la compra se reparte en dos paneles: abonos a la izquierda, tu compra a la derecha. */
private val ANCHO_DE_DOS_PANELES = 720.dp
private val ANCHO_MAXIMO_DE_DOS_PANELES = 1040.dp

private enum class V4VistaDeVenta { CARGANDO, ERROR, SIN_ORGANIZACION, VACIO, LISTA }

// ───────────────────────── Abonos a la venta y Mis abonos ─────────────────────────

@Composable
fun V4AbonosScreen(
    ui: AbonosUi,
    tabInicial: Int,
    onVolver: () -> Unit,
    onReintentar: () -> Unit,
    onReintentarMis: () -> Unit,
    onPagar: (abono: Abono, cantidad: Int, metodo: String) -> Unit,
    /** «Ver mis boletos del abono»: lleva a Boletos, donde viven los boletos para usar. */
    onVerBoletos: () -> Unit = {},
) {
    var tab by rememberSaveable { mutableStateOf(tabInicial) }
    var elegidoId by rememberSaveable { mutableStateOf<String?>(null) }
    var cantidad by rememberSaveable { mutableStateOf(ABONOS_CANTIDAD_MIN) }
    var metodo by rememberSaveable { mutableStateOf("CARD") }

    val abonos = ui.catalogo?.abonos.orEmpty()
    // Igual que la web: queda elegido el primero que aún se puede comprar.
    val elegido = abonos.firstOrNull { it.id == elegidoId && !it.agotado } ?: abonoInicial(abonos)
    val metodoEfectivo = if (metodo in ui.metodos) metodo else ui.metodos.first()
    val elegir: (Abono) -> Unit = {
        if (it.id != elegido?.id) cantidad = ABONOS_CANTIDAD_MIN // otro abono, otra cuenta: se empieza en 1
        elegidoId = it.id
    }
    val vista = when {
        ui.cargando && ui.catalogo == null -> V4VistaDeVenta.CARGANDO
        ui.error != null && ui.catalogo == null -> V4VistaDeVenta.ERROR
        ui.sinOrganizacion -> V4VistaDeVenta.SIN_ORGANIZACION
        abonos.isEmpty() -> V4VistaDeVenta.VACIO
        else -> V4VistaDeVenta.LISTA
    }

    V4Tema(columna = false) {
        BoxWithConstraints(Modifier.fillMaxSize(), contentAlignment = Alignment.TopCenter) {
            val dosPaneles = maxWidth >= ANCHO_DE_DOS_PANELES
            val anchoMaximo = if (dosPaneles) ANCHO_MAXIMO_DE_DOS_PANELES else V4Dim.AnchoLectura
            Column(Modifier.widthIn(max = anchoMaximo).fillMaxSize().statusBarsPadding()) {
                if (dosPaneles) {
                    V4EncabezadoDeAbonos(ui.catalogo?.organizacion, tab, { tab = it }, onVolver, Modifier.padding(bottom = 16.dp))
                    when {
                        tab == 1 -> Column(
                            Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = V4Dim.Pad).padding(bottom = 28.dp),
                            verticalArrangement = Arrangement.spacedBy(16.dp),
                        ) { V4MisAbonos(ui, true, onReintentarMis, { tab = 0 }, onVerBoletos) }
                        vista != V4VistaDeVenta.LISTA -> Column(
                            Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = V4Dim.Pad).padding(bottom = 28.dp),
                            verticalArrangement = Arrangement.spacedBy(16.dp),
                        ) { V4EstadoDeVenta(vista, ui, onReintentar) }
                        else -> Row(
                            Modifier.weight(1f).fillMaxWidth().padding(horizontal = V4Dim.Pad),
                            horizontalArrangement = Arrangement.spacedBy(24.dp),
                        ) {
                            Column(
                                Modifier.weight(1f).fillMaxHeight().verticalScroll(rememberScrollState()).padding(bottom = 28.dp),
                                verticalArrangement = Arrangement.spacedBy(16.dp),
                            ) { V4ListaDeAbonos(abonos, elegido, elegir) }
                            Column(
                                Modifier.weight(1f).fillMaxHeight().verticalScroll(rememberScrollState()).padding(bottom = 28.dp),
                                verticalArrangement = Arrangement.spacedBy(16.dp),
                            ) {
                                if (elegido != null) {
                                    V4DetalleDeAbono(elegido)
                                    V4OpcionesDeCompra(cantidad, metodoEfectivo, ui.metodos, { cantidad = acotarCantidadAbonos(it) }, { metodo = it })
                                    V4BarraDePagoAbono(elegido, cantidad, ui.comprando, ui.errorCompra, { onPagar(elegido, cantidad, metodoEfectivo) }, fija = false)
                                }
                            }
                        }
                    }
                } else {
                    val conBarra = tab == 0 && vista == V4VistaDeVenta.LISTA && elegido != null
                    Column(
                        Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(bottom = 28.dp),
                        verticalArrangement = Arrangement.spacedBy(24.dp),
                    ) {
                        V4EncabezadoDeAbonos(ui.catalogo?.organizacion, tab, { tab = it }, onVolver)
                        Column(Modifier.padding(horizontal = V4Dim.Pad), verticalArrangement = Arrangement.spacedBy(16.dp)) {
                            when {
                                tab == 1 -> V4MisAbonos(ui, false, onReintentarMis, { tab = 0 }, onVerBoletos)
                                vista != V4VistaDeVenta.LISTA -> V4EstadoDeVenta(vista, ui, onReintentar)
                                else -> {
                                    V4ListaDeAbonos(abonos, elegido, elegir)
                                    if (elegido != null) {
                                        V4DetalleDeAbono(elegido)
                                        V4OpcionesDeCompra(cantidad, metodoEfectivo, ui.metodos, { cantidad = acotarCantidadAbonos(it) }, { metodo = it })
                                    }
                                }
                            }
                        }
                    }
                    // Con la compra a la vista, el total y el botón quedan fijos abajo: no hay que bajar a buscarlos.
                    if (conBarra && elegido != null) {
                        V4BarraDePagoAbono(elegido, cantidad, ui.comprando, ui.errorCompra, { onPagar(elegido, cantidad, metodoEfectivo) }, fija = true)
                    }
                }
            }
        }
    }
}

/** Volver, el título con la organización y las dos pestañas. */
@Composable
private fun V4EncabezadoDeAbonos(organizacion: String?, tab: Int, onTab: (Int) -> Unit, onVolver: () -> Unit, modifier: Modifier = Modifier) {
    Column(modifier.fillMaxWidth().padding(horizontal = V4Dim.Pad).padding(top = 8.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
        V4PantallaTitulo("Abonos de temporada", organizacion.orEmpty(), onVolver)
        V4Segmentado(listOf("A la venta", "Mis abonos"), tab, onTab, Modifier.fillMaxWidth())
    }
}

/** Cargando, con error, sin organización o sin abonos a la venta. */
@Composable
private fun V4EstadoDeVenta(vista: V4VistaDeVenta, ui: AbonosUi, onReintentar: () -> Unit) {
    when (vista) {
        V4VistaDeVenta.CARGANDO -> {
            V4Esqueleto(Modifier.fillMaxWidth().height(330.dp), radio = V4Dim.RXl)
            V4Esqueleto(Modifier.fillMaxWidth().height(180.dp), radio = V4Dim.RXl)
        }
        V4VistaDeVenta.ERROR -> {
            val error = ui.error
            val sinSenal = error is ErrorEquipo.SinSenal
            V4Estado(
                glifo = if (sinSenal) V4Gl.WifiSlash else V4Gl.WarningCircleFill,
                titulo = if (sinSenal) "Sin señal" else "No pudimos cargar los abonos",
                detalle = error?.mensaje.orEmpty(),
                boton = "Reintentar",
                onBoton = onReintentar,
                tono = V4Tono.Atencion,
            )
        }
        V4VistaDeVenta.SIN_ORGANIZACION -> V4Estado(
            glifo = V4Gl.WarningCircleFill,
            titulo = "No encontramos los abonos",
            detalle = "No pudimos saber de qué organización mostrarte los abonos. Inténtalo de nuevo en un momento.",
            boton = "Reintentar",
            onBoton = onReintentar,
            tono = V4Tono.Atencion,
        )
        else -> V4Estado(
            glifo = V4Gl.TicketFill,
            titulo = "Por ahora no hay abonos a la venta",
            detalle = "Cuando se abra una temporada, la verás aquí.",
        )
    }
}

@Composable
private fun V4ListaDeAbonos(abonos: List<Abono>, elegido: Abono?, onElegir: (Abono) -> Unit) {
    val c = LocalV4.current
    if (abonos.none { !it.agotado }) {
        Text("Todos los abonos están agotados por ahora.", color = c.tx2, style = V4Letra.Body)
    }
    val nombres = remember(abonos) { nombresDistinguidos(abonos) }
    abonos.forEach { a -> V4TarjetaDeAbono(a, nombres[a.id] ?: a.nombre, elegido = a.id == elegido?.id, onClick = { onElegir(a) }) }
}

/** Un abono a la venta: la tira de carteles de sus eventos, el nombre, la temporada, el precio y cuántos eventos incluye. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun V4TarjetaDeAbono(a: Abono, nombre: String, elegido: Boolean, onClick: () -> Unit) {
    val c = LocalV4.current
    val forma = RoundedCornerShape(V4Dim.RXl)
    V4Tarjeta(
        Modifier.then(if (elegido) Modifier.border(2.dp, V4Oro.C500, forma) else Modifier),
        radio = V4Dim.RXl,
    ) {
        Column(
            Modifier
                .fillMaxWidth()
                .selectable(selected = elegido, enabled = !a.agotado, role = Role.RadioButton, onClick = onClick)
                .padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            V4TiraDeCarteles(a, apagado = a.agotado)
            Row(verticalAlignment = Alignment.Top, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text(
                        nombre,
                        color = if (a.agotado) c.tx2 else c.tx,
                        style = V4Letra.Section,
                        maxLines = 3,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.semantics { heading() },
                    )
                    V4AbonosLogica.lineaDeTemporada(nombre, a.temporada)?.let {
                        Text(it, color = c.goldText, style = V4Letra.LabelStrong)
                    }
                }
                when {
                    a.agotado -> V4Insignia("Agotado", V4Tono.Error)
                    elegido -> Box(Modifier.size(28.dp).clip(CircleShape).background(c.ink), contentAlignment = Alignment.Center) {
                        V4Icono(V4Gl.Check, c.onInk, tam = 16.dp, descripcion = "Elegido")
                    }
                }
            }
            V4AbonosLogica.lineaDeFechas(a.empieza, a.termina, a.sede, nombre, a.zona)?.let {
                Text(it, color = c.tx2, style = V4Letra.Label.copy(fontWeight = androidx.compose.ui.text.font.FontWeight.Normal))
            }
            a.descripcion?.takeIf { it.isNotBlank() }?.let {
                Text(it, color = c.tx, style = V4Letra.Body, maxLines = 3, overflow = TextOverflow.Ellipsis)
            }
            FlowRow(
                Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(12.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Row(Modifier.align(Alignment.CenterVertically), verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(precio(a.precio), color = if (a.agotado) c.tx2 else c.tx, style = V4Letra.FigL, maxLines = 1)
                    Text("por abono", color = c.tx2, style = V4Letra.Meta, modifier = Modifier.padding(bottom = 4.dp))
                }
                V4AbonosLogica.incluye(a.numEventos)?.let { V4Insignia(it, V4Tono.Neutro, Modifier.align(Alignment.CenterVertically)) }
            }
        }
    }
}

/** Los carteles de los eventos del abono en una tira (hasta 4); con un solo evento va ancho, y sin imágenes un boleto dorado. */
@Composable
private fun V4TiraDeCarteles(a: Abono, apagado: Boolean) {
    val c = LocalV4.current
    val carteles = remember(a.eventos) { a.eventos.filter { !it.imagen.isNullOrBlank() }.take(V4AbonosLogica.CARTELES_MAX) }
    val forma = RoundedCornerShape(14.dp)
    val opacidad = if (apagado) 0.5f else 1f
    when {
        carteles.size >= 2 -> Row(Modifier.fillMaxWidth().alpha(opacidad), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            carteles.forEach { e ->
                V4ImagenEvento(
                    url = e.imagen,
                    titulo = e.titulo,
                    modifier = Modifier.weight(1f).aspectRatio(0.9f).clip(forma),
                    anchoPx = 360,
                    tituloDeRespaldo = false,
                )
            }
        }
        carteles.size == 1 -> V4ImagenEvento(
            url = carteles[0].imagen,
            titulo = carteles[0].titulo,
            modifier = Modifier.fillMaxWidth().aspectRatio(16f / 9f).clip(forma).alpha(opacidad),
            anchoPx = 720,
            tituloDeRespaldo = false,
        )
        else -> Box(Modifier.fillMaxWidth().height(88.dp).clip(forma).background(c.bg2), contentAlignment = Alignment.Center) {
            V4Icono(V4Gl.TicketFill, c.goldText, tam = 32.dp)
        }
    }
}

/** Qué incluye el abono elegido: beneficios y la lista de sus eventos con su cartel y su hora. */
@Composable
private fun V4DetalleDeAbono(a: Abono) {
    val c = LocalV4.current
    if (a.beneficios.isEmpty() && a.eventos.isEmpty()) return
    V4Tarjeta(radio = V4Dim.RXl, relleno = PaddingValues(20.dp)) {
        if (a.beneficios.isNotEmpty()) {
            V4EtiquetaDeSeccion("Incluye")
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                a.beneficios.forEach { b ->
                    Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.Top) {
                        Box(Modifier.size(24.dp).clip(CircleShape).background(c.ok), contentAlignment = Alignment.Center) {
                            V4Icono(V4Gl.Check, c.bg, tam = 14.dp)
                        }
                        Text(b, color = c.tx, style = V4Letra.Body, modifier = Modifier.weight(1f))
                    }
                }
            }
        }
        if (a.eventos.isNotEmpty()) {
            if (a.beneficios.isNotEmpty()) Spacer(Modifier.height(24.dp))
            V4EtiquetaDeSeccion("Eventos del abono")
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                a.eventos.forEach { e ->
                    Row(horizontalArrangement = Arrangement.spacedBy(14.dp), verticalAlignment = Alignment.CenterVertically) {
                        V4ImagenEvento(
                            url = e.imagen,
                            titulo = e.titulo,
                            modifier = Modifier.size(width = 44.dp, height = 56.dp).clip(RoundedCornerShape(10.dp)),
                            anchoPx = 240,
                            tituloDeRespaldo = false,
                        )
                        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                            Text(e.titulo, color = c.tx, style = V4Letra.Strong, maxLines = 2, overflow = TextOverflow.Ellipsis)
                            V4InicioBoletoLogica.fechaYHoraEn(e.empieza, e.zona).takeIf { it.isNotEmpty() }?.let {
                                Text(it, color = c.tx2, style = V4Letra.Label.copy(fontWeight = androidx.compose.ui.text.font.FontWeight.Normal))
                            }
                        }
                    }
                }
            }
            V4AbonosLogica.eventosQueFaltan(a.numEventos, a.eventos.size)?.let {
                Text(it, color = c.tx2, style = V4Letra.Label, modifier = Modifier.padding(top = 12.dp))
            }
        }
    }
}

/** Cantidad (1 a 10) y forma de pago. */
@Composable
private fun V4OpcionesDeCompra(
    cantidad: Int,
    metodo: String,
    metodos: List<String>,
    onCantidad: (Int) -> Unit,
    onMetodo: (String) -> Unit,
) {
    val c = LocalV4.current
    V4Tarjeta(radio = V4Dim.RXl, relleno = PaddingValues(20.dp)) {
        V4EtiquetaDeSeccion("¿Cuántos abonos?")
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
            V4PasoDeCantidad(V4Gl.Minus, "Quitar un abono", cantidad > ABONOS_CANTIDAD_MIN) { onCantidad(cantidad - 1) }
            Text(
                textoCantidadAbonos(cantidad),
                color = c.tx,
                style = V4Letra.FigM,
                textAlign = TextAlign.Center,
                maxLines = 1,
                modifier = Modifier.weight(1f).semantics { liveRegion = LiveRegionMode.Polite },
            )
            V4PasoDeCantidad(V4Gl.Plus, "Agregar un abono", cantidad < ABONOS_CANTIDAD_MAX) { onCantidad(cantidad + 1) }
        }
        Spacer(Modifier.height(28.dp))
        V4EtiquetaDeSeccion("¿Cómo pagas?")
        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            metodos.forEach { m -> V4MetodoDeAbono(m, activo = m == metodo, onElegir = { onMetodo(m) }) }
        }
    }
}

@Composable
private fun V4EtiquetaDeSeccion(texto: String) {
    Text(
        texto.uppercase(),
        color = LocalV4.current.tx2,
        style = V4Letra.MetaStrong.copy(letterSpacing = 1.sp),
        modifier = Modifier.padding(bottom = 12.dp).semantics { heading() },
    )
}

@Composable
private fun V4PasoDeCantidad(glifo: Int, descripcion: String, activo: Boolean, onClick: () -> Unit) {
    val c = LocalV4.current
    val forma = RoundedCornerShape(V4Dim.RMd)
    Box(
        Modifier
            .size(52.dp)
            .clip(forma)
            .border(1.dp, if (activo) c.line2 else c.line, forma)
            .clickable(enabled = activo, role = Role.Button, onClickLabel = descripcion, onClick = onClick)
            .semantics { contentDescription = descripcion },
        contentAlignment = Alignment.Center,
    ) {
        V4Icono(glifo, if (activo) c.tx else c.tx3, tam = 22.dp)
    }
}

/** Una forma de pago: su ícono, cómo se paga y el círculo de elegida (con el filo dorado). */
@Composable
private fun V4MetodoDeAbono(clave: String, activo: Boolean, onElegir: () -> Unit) {
    val c = LocalV4.current
    val forma = RoundedCornerShape(V4Dim.RLg)
    Row(
        Modifier
            .fillMaxWidth()
            .heightIn(min = 72.dp)
            .clip(forma)
            .background(c.bg)
            .border(if (activo) 2.dp else 1.dp, if (activo) V4Oro.C500 else c.line, forma)
            .selectable(selected = activo, role = Role.RadioButton, onClick = onElegir)
            .padding(horizontal = 14.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        V4IconoModulo(V4PagoLogica.claveDeIcono(clave), tam = 48.dp)
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(etiquetaMetodoAbono(clave), color = c.tx, style = V4Letra.Strong)
            detalleMetodoAbono(clave).takeIf { it.isNotEmpty() }?.let { Text(it, color = c.tx2, style = V4Letra.Meta) }
        }
        Box(
            Modifier
                .size(28.dp)
                .clip(CircleShape)
                .then(if (activo) Modifier.background(c.ink) else Modifier.border(2.dp, c.line2, CircleShape)),
            contentAlignment = Alignment.Center,
        ) {
            if (activo) V4Icono(V4Gl.Check, c.bg, tam = 16.dp)
        }
    }
}

/** Total y «Pagar»: fijo abajo en teléfono; en tableta va dentro del panel de la derecha. */
@Composable
private fun V4BarraDePagoAbono(
    abono: Abono,
    cantidad: Int,
    comprando: Boolean,
    error: String?,
    onPagar: () -> Unit,
    fija: Boolean,
) {
    val c = LocalV4.current
    val total = totalDeAbonos(abono.precio, cantidad)
    val contenido: @Composable () -> Unit = {
        Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
                Column {
                    Text("Total", color = c.tx2, style = V4Letra.Strong)
                    Text(textoCantidadAbonos(cantidad), color = c.tx2, style = V4Letra.Label.copy(fontWeight = androidx.compose.ui.text.font.FontWeight.Normal))
                }
                V4CifraQueCabe(precio(total), c.goldText, Modifier.padding(start = 12.dp), V4Letra.FigL)
            }
            if (error != null) {
                Text(error, color = c.bad, style = V4Letra.Label, modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite })
            }
            V4Boton("Pagar ${precio(total)}", onPagar, icono = V4Gl.LockSimpleFill, cargando = comprando)
        }
    }
    if (fija) {
        Column(Modifier.fillMaxWidth().background(c.bg)) {
            V4Linea()
            Column(Modifier.navigationBarsPadding().padding(horizontal = V4Dim.Pad).padding(top = 12.dp, bottom = 8.dp)) { contenido() }
        }
    } else {
        V4Tarjeta(radio = V4Dim.RXl, relleno = PaddingValues(20.dp)) { contenido() }
    }
}

// ───────────────────────── Mis abonos ─────────────────────────

@Composable
private fun V4MisAbonos(ui: AbonosUi, dosColumnas: Boolean, onReintentar: () -> Unit, onVerVenta: () -> Unit, onVerBoletos: () -> Unit) {
    val lista = ui.misAbonos
    val error = ui.errorMis
    when {
        lista == null && error == null -> {
            V4Esqueleto(Modifier.fillMaxWidth().height(260.dp), radio = V4Dim.RXl)
            V4Esqueleto(Modifier.fillMaxWidth().height(260.dp), radio = V4Dim.RXl)
        }
        lista == null -> V4Estado(
            glifo = if (error is ErrorEquipo.SinSenal) V4Gl.WifiSlash else V4Gl.WarningCircleFill,
            titulo = if (error is ErrorEquipo.SinSenal) "Sin señal" else "No pudimos cargar tus abonos",
            detalle = error?.mensaje.orEmpty(),
            boton = "Reintentar",
            onBoton = onReintentar,
            tono = V4Tono.Atencion,
        )
        lista.isEmpty() -> V4Estado(
            glifo = V4Gl.TicketFill,
            titulo = "Todavía no tienes abonos",
            detalle = "Cuando pagues uno, aparece aquí.",
            boton = "Ver abonos a la venta",
            onBoton = onVerVenta,
        )
        else -> {
            if (error != null) {
                V4AvisoDeTono(
                    if (error is ErrorEquipo.SinSenal) "Sin señal. Esto puede no estar al día." else "No se pudo actualizar.",
                    V4Tono.Atencion,
                )
            }
            if (dosColumnas) {
                lista.chunked(2).forEach { fila ->
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                        fila.forEach { V4TarjetaDeAbonoComprado(it, Modifier.weight(1f), onVerBoletos) }
                        if (fila.size == 1) Spacer(Modifier.weight(1f))
                    }
                }
            } else {
                lista.forEach { V4TarjetaDeAbonoComprado(it, Modifier, onVerBoletos) }
            }
        }
    }
}

/**
 * Un abono comprado como pase: el ícono del módulo, «Pagado», el nombre, cuántos abonos son, cómo va la temporada (barra con sus
 * fechas) y UN botón. El recibo va al final, chico: el pase manda, el dinero no.
 */
@Composable
private fun V4TarjetaDeAbonoComprado(compra: AbonoComprado, modifier: Modifier, onVerBoletos: () -> Unit) {
    val c = LocalV4.current
    val ahora = remember { System.currentTimeMillis() }
    val progreso = remember(compra.empieza, compra.termina) { progresoDePase(compra.empieza, compra.termina, ahora) }
    V4Tarjeta(modifier.fillMaxWidth(), radio = V4Dim.RXl, relleno = PaddingValues(20.dp)) {
        Row(horizontalArrangement = Arrangement.spacedBy(16.dp), verticalAlignment = Alignment.Top) {
            V4IconoModulo("abonos", tam = 56.dp)
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                // «Mis abonos» solo trae compras ya pagadas: el estado va con palabra, ícono y color.
                V4Insignia("Pagado", V4Tono.Ok, Modifier.semantics(mergeDescendants = true) { contentDescription = "Estado: pagado" })
                Text(compra.nombre, color = c.tx, style = V4Letra.Section, maxLines = 3, overflow = TextOverflow.Ellipsis, modifier = Modifier.semantics { heading() })
                Text(
                    V4AbonosLogica.lineaDeAbonoComprado(compra.cantidad, compra.temporada, compra.sede),
                    color = c.tx2,
                    style = V4Letra.Label.copy(fontWeight = androidx.compose.ui.text.font.FontWeight.Normal),
                    // La temporada y la sede completas: con letra grande pasan a más renglones, no se cortan en «Ciud…».
                    maxLines = 6,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
        if (progreso.fase != FaseDePase.SIN_FECHAS) {
            Spacer(Modifier.height(16.dp))
            Box(Modifier.fillMaxWidth().height(6.dp).clip(RoundedCornerShape(3.dp)).background(c.line)) {
                Box(Modifier.fillMaxWidth(progreso.fraccion).fillMaxHeight().background(V4Oro.C500))
            }
            Text(progreso.texto, color = c.tx2, style = V4Letra.Meta, modifier = Modifier.padding(top = 8.dp))
        }
        V4AbonosLogica.lineaDeFechas(compra.empieza, compra.termina, null, compra.nombre)?.let {
            Text(it, color = c.tx2, style = V4Letra.Meta, modifier = Modifier.padding(top = 2.dp))
        }
        Spacer(Modifier.height(16.dp))
        V4Boton("Ver mis boletos del abono", onVerBoletos, icono = V4Gl.TicketFill)
        Row(Modifier.fillMaxWidth().padding(top = 14.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(V4AbonosLogica.recibo(compra.comprado), color = c.tx2, style = V4Letra.Meta, modifier = Modifier.weight(1f))
            Text(precio(compra.total), color = c.tx, style = V4Letra.CifraTexto, maxLines = 1)
        }
    }
}

// ───────────────────────── Pago ─────────────────────────

/** Lo que cambia entre pagar un abono y pagar una membresía. */
class V4PalabrasDePago(
    val titulo: String,
    val verLoMio: String,
    val mensaje: (CompraAbono) -> String,
    val detalle: (CompraAbono) -> String,
) {
    companion object {
        val Abono = V4PalabrasDePago("Pago de tu abono", "Ver mis abonos", ::mensajeEstadoAbono) { "${textoCantidadAbonos(it.cantidad)} · ${it.nombre}" }
        val Membresia = V4PalabrasDePago("Pago de tu membresía", "Ver mi membresía", ::mensajeDePagoDeMembresia) { it.nombre }
    }
}

/**
 * Pantalla de pago de una compra de abonos. Mientras el pago esté pendiente y la pantalla a la vista, pregunta al API cada 4 s
 * (`leer`); `sigue` dice si todavía hay algo que esperar. Con tarjeta real abre el banco una sola vez (`urlDelBanco`) y deja «Abrir
 * el banco» por si se cerró. SPEI y OXXO enseñan CLABE, concepto o referencia.
 */
@Composable
fun V4AbonoPagoScreen(
    publicId: String,
    pago: PagoAbonoUi,
    leer: suspend () -> Unit,
    sigue: () -> Boolean,
    urlDelBanco: () -> String?,
    onAbrirBanco: (String) -> Unit,
    onSimular: () -> Unit,
    onVolver: () -> Unit,
    onVerMisAbonos: () -> Unit,
    onReintentar: () -> Unit,
    /** Qué se paga: un abono o una membresía (misma pantalla, otras palabras). */
    palabras: V4PalabrasDePago = V4PalabrasDePago.Abono,
) {
    val dueno = LocalLifecycleOwner.current
    val compra = pago.compra

    LaunchedEffect(publicId) {
        dueno.lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
            while (true) {
                leer()
                if (!sigue()) break
                delay(ABONOS_SONDEO_MS)
            }
        }
    }
    // Con tarjeta real el banco se abre solo, una vez; si se cierra, queda el botón.
    LaunchedEffect(compra?.publicId, compra?.redirectUrl) { urlDelBanco()?.let(onAbrirBanco) }

    V4Tema(ancho = v4AnchoDeLectura()) {
        Column(Modifier.fillMaxSize().statusBarsPadding()) {
            Column(
                Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = V4Dim.Pad).padding(top = 8.dp, bottom = 28.dp),
                verticalArrangement = Arrangement.spacedBy(16.dp),
            ) {
                V4PantallaTitulo(palabras.titulo, compra?.nombre.orEmpty(), onVolver)
                val error = pago.error
                when {
                    compra != null -> V4ContenidoDelPago(compra, pago, palabras, onAbrirBanco, onSimular, onVolver, onVerMisAbonos, onReintentar)
                    error != null -> V4Estado(
                        glifo = if (error is ErrorEquipo.SinSenal) V4Gl.WifiSlash else V4Gl.WarningCircleFill,
                        titulo = if (error is ErrorEquipo.SinSenal) "Sin señal" else "No pudimos cargar este pago",
                        detalle = error.mensaje,
                        boton = "Reintentar",
                        onBoton = onReintentar,
                        botonExtra = "Volver",
                        onBotonExtra = onVolver,
                        tono = V4Tono.Atencion,
                    )
                    else -> {
                        V4Esqueleto(Modifier.fillMaxWidth().height(120.dp), radio = V4Dim.RXl)
                        V4Esqueleto(Modifier.fillMaxWidth().height(220.dp), radio = V4Dim.RXl)
                    }
                }
            }
        }
    }
}

@Composable
private fun V4ContenidoDelPago(
    compra: CompraAbono,
    pago: PagoAbonoUi,
    palabras: V4PalabrasDePago,
    onAbrirBanco: (String) -> Unit,
    onSimular: () -> Unit,
    onVolver: () -> Unit,
    onVerMisAbonos: () -> Unit,
    leer: () -> Unit,
) {
    val c = LocalV4.current
    val pendiente = compra.estado == EstadoCompraAbono.Pendiente
    val colorEstado = when (V4AbonosLogica.tono(compra.estado)) {
        V4Tono.Ok -> c.ok
        V4Tono.Atencion -> c.warn
        V4Tono.Error -> c.bad
        else -> c.tx2
    }
    val glifoEstado = when (compra.estado) {
        EstadoCompraAbono.Pagada -> V4Gl.CheckCircleFill
        EstadoCompraAbono.Rechazada -> V4Gl.XCircleFill
        EstadoCompraAbono.EnDevolucion -> V4Gl.ArrowClockwise
        else -> V4Gl.WarningCircleFill
    }

    // Estado, con la frase de qué sigue. Se anuncia a los lectores de pantalla cuando cambia.
    V4Tarjeta(Modifier.semantics { liveRegion = LiveRegionMode.Polite }, radio = V4Dim.RXl, relleno = PaddingValues(20.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            if (pendiente) {
                CircularProgressIndicator(
                    modifier = Modifier.size(24.dp).semantics { contentDescription = "Esperando el pago" },
                    color = colorEstado,
                    strokeWidth = 2.5.dp,
                )
            } else {
                V4Icono(glifoEstado, colorEstado, tam = 24.dp)
            }
            Text(tituloEstadoAbono(compra.estado), color = colorEstado, style = V4Letra.Section, modifier = Modifier.weight(1f))
        }
        Spacer(Modifier.height(8.dp))
        Text(palabras.mensaje(compra), color = c.tx, style = V4Letra.Body)
    }

    // Lo que se paga: el importe es el que cobró el API.
    V4Tarjeta(radio = V4Dim.RXl, relleno = PaddingValues(20.dp)) {
        V4EtiquetaDeSeccion(if (pendiente) "Importe exacto" else "Importe")
        V4CifraQueCabe(precio(compra.monto), c.tx, estilo = V4Letra.FigL)
        Text(
            palabras.detalle(compra),
            color = c.tx2,
            style = V4Letra.Label.copy(fontWeight = androidx.compose.ui.text.font.FontWeight.Normal),
            modifier = Modifier.padding(top = 4.dp),
        )
        if (pendiente) {
            Spacer(Modifier.height(12.dp))
            V4DatoDePago("Forma de pago", etiquetaMetodoAbono(compra.metodo))
            compra.venceEn?.let { V4Linea(); V4DatoDePago("Paga antes de", FormatoEquipo.fechaEvento(it).ifEmpty { it }) }
            compra.clabe?.let { V4Linea(); V4DatoDePago("CLABE", it, copiable = true) }
            compra.concepto?.let { V4Linea(); V4DatoDePago("Concepto", it, copiable = true) }
            compra.referencia?.let { V4Linea(); V4DatoDePago("Referencia", it, copiable = true) }
        }
    }

    if (compra.demo && pendiente) {
        V4AvisoDeTono("Modo demo: datos de prueba, no transfieras dinero real.", V4Tono.Atencion)
    }
    val error = pago.error
    if (error != null) {
        V4AvisoDeTono(
            if (error is ErrorEquipo.SinSenal) "Sin señal. Seguimos intentando." else "No pudimos revisar el pago. Seguimos intentando.",
            V4Tono.Atencion,
        )
    }
    pago.errorSimular?.let { V4AvisoDeTono(it, V4Tono.Error) }

    Spacer(Modifier.height(4.dp))
    when (compra.estado) {
        EstadoCompraAbono.Pendiente -> {
            if (debeAbrirBanco(compra)) {
                V4Boton("Abrir el banco", { onAbrirBanco(compra.redirectUrl.orEmpty()) }, icono = V4Gl.CreditCardFill)
            }
            if (compra.demo) {
                V4Boton("Simular pago (demo)", onSimular, estilo = V4EstiloBoton.Secundario, cargando = pago.simulando)
            }
            V4Boton("Revisar si ya se pagó", leer, estilo = V4EstiloBoton.Texto, alto = V4Dim.Tap)
        }
        EstadoCompraAbono.Pagada -> V4Boton(palabras.verLoMio, onVerMisAbonos, icono = V4Gl.TicketFill)
        EstadoCompraAbono.Rechazada, EstadoCompraAbono.Cerrada -> V4Boton("Volver a intentar", onVolver, icono = V4Gl.ArrowUUpLeft)
        EstadoCompraAbono.EnDevolucion -> V4Boton("Entendido", onVolver)
    }
}

/** Una línea «etiqueta → dato»; con `copiable`, un botón de 44 dp copia el dato y avisa «Copiado». */
@Composable
private fun V4DatoDePago(etiqueta: String, valor: String, copiable: Boolean = false) {
    val c = LocalV4.current
    val ctx = LocalContext.current
    var copiado by remember(valor) { mutableStateOf(false) }
    LaunchedEffect(copiado) {
        if (copiado) {
            delay(2000)
            copiado = false
        }
    }
    Row(Modifier.fillMaxWidth().heightIn(min = 56.dp), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f).padding(vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(etiqueta, color = c.tx2, style = V4Letra.Meta)
            Text(valor, color = c.tx, style = V4Letra.CifraTexto)
        }
        if (copiable) {
            V4BotonIcono(
                glifo = if (copiado) V4Gl.Check else V4Gl.CopyFill,
                descripcion = if (copiado) "Copiado" else "Copiar $etiqueta",
                onClick = { copiar(ctx, valor); copiado = true },
                tinte = if (copiado) c.ok else c.tx2,
            )
        }
    }
}
