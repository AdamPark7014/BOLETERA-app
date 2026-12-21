package mx.boletera.mobile.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import mx.boletera.mobile.data.ResaleCheckout
import mx.boletera.mobile.data.ResaleListing
import mx.boletera.mobile.data.VentaReventa
import mx.boletera.mobile.data.WalletTicket
import mx.boletera.mobile.data.parseVentasReventa
import mx.boletera.mobile.ui.comun.Alto
import mx.boletera.mobile.ui.comun.CampoBT
import mx.boletera.mobile.ui.comun.ConfirmacionBT
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.Tipo
import mx.boletera.mobile.ui.comun.negrita
import mx.boletera.mobile.ui.comun.seminegrita
import mx.boletera.mobile.ui.comun.tnum
import mx.boletera.mobile.ui.comprador.Adaptable
import mx.boletera.mobile.ui.comprador.BarraTitulo
import mx.boletera.mobile.ui.comprador.BotonPrimario
import mx.boletera.mobile.ui.comprador.BotonSecundario
import mx.boletera.mobile.ui.comprador.CartelEvento
import mx.boletera.mobile.ui.comprador.EsqueletoFilas
import mx.boletera.mobile.ui.comprador.Insignia
import mx.boletera.mobile.ui.comprador.MedidasComprador
import mx.boletera.mobile.ui.comprador.MensajeEstado
import mx.boletera.mobile.ui.comprador.Segmentado
import mx.boletera.mobile.ui.comprador.filasEnColumnas
import mx.boletera.mobile.ui.comprador.letraGrande
import mx.boletera.mobile.ui.comprador.VisualEvento
import mx.boletera.mobile.ui.comprador.diaYHora
import mx.boletera.mobile.ui.comprador.precio
import mx.boletera.mobile.ui.comprador.tintaDeEvento
import org.json.JSONArray
import mx.boletera.mobile.ui.comun.Ph
import mx.boletera.mobile.data.EstadoDePedido
import mx.boletera.mobile.data.esTextoTecnico
import mx.boletera.mobile.data.estadoDePedido

/**
 * Reventa oficial. Ya no es pestaña: se entra desde el boleto («Vender», con ese boleto elegido)
 * y desde la ficha del evento («Comprar en reventa», solo anuncios de ese evento).
 *
 * Ronda 2 del capataz (n.º 66 y 67): «Mis ventas» muestra cada anuncio como tarjeta de boleto, con su
 * cartel, precio, estado y «Quitar» (`POST resale/listings/:id/cancel`); la CLABE queda recogida abajo.
 * «Cambiar precio» no está: el API no tiene ese endpoint, y no se finge un botón que no hace nada.
 */
@Composable
fun ResaleScreen(
    listings: List<ResaleListing>,
    sales: JSONArray?,
    loggedIn: Boolean,
    cargando: Boolean,
    error: String?,
    lastCheckout: ResaleCheckout?,
    /** Boletos que se pueden vender, con el nombre de su evento. */
    sellable: List<Pair<String, WalletTicket>>,
    clabeMasked: String?,
    clabeMsg: String?,
    clabeBusy: Boolean,
    onRefresh: () -> Unit,
    onBuy: (String) -> Unit,
    onSell: (ticketId: String, price: Double) -> Unit,
    onSaveClabe: (String) -> Unit,
    onLoginHint: () -> Unit,
    onVolver: () -> Unit = {},
    /** Boleto que viene de «Vender» en Mi boleto: se abre la pestaña Vender con él elegido. */
    ticketInicial: String? = null,
    /** Evento de la ficha desde la que se entró; null = toda la reventa. */
    eventoTitulo: String? = null,
    onVerTodas: () -> Unit = {},
    aviso: String? = null,
    /** 0 Comprar, 1 Vender, 2 Mis ventas; null = según de dónde se entró. */
    pestanaInicial: Int? = null,
    /** Cartel y tinta del evento de una venta, buscado por su slug o su título. */
    visualDeVenta: (slug: String?, titulo: String?) -> VisualEvento = { _, t -> VisualEvento(null, tintaDeEvento(null, t.orEmpty())) },
    onQuitarVenta: (listingId: String) -> Unit = {},
) {
    var tab by remember { mutableIntStateOf(pestanaInicial ?: if (ticketInicial != null) 1 else 0) }
    var priceText by remember { mutableStateOf("") }
    var selectedId by remember(ticketInicial) { mutableStateOf(ticketInicial) }
    val selectedTicket = sellable.firstOrNull { it.second.id == selectedId }?.second
    var clabeInput by remember { mutableStateOf("") }
    var verClabe by remember { mutableStateOf(false) }
    var porQuitar by remember { mutableStateOf<VentaReventa?>(null) }
    // Al publicar un anuncio se pasa solo a «Mis ventas» para verlo ahí.
    LaunchedEffect(aviso) { if (aviso != null) tab = 2 }
    val ventas = remember(sales) { parseVentasReventa(sales) }

    BoxWithConstraints(Modifier.fillMaxSize().background(Marca.Fondo), contentAlignment = Alignment.TopCenter) {
    // Mismo tope de ancho y mismo margen que las demás pantallas; en tableta, los anuncios en columnas.
    val columnas = Adaptable.columnasLista(minOf(maxWidth, Adaptable.AnchoContenido).value)
    val pantallaBaja = maxHeight < 480.dp
    Column(Modifier.widthIn(max = Adaptable.AnchoContenido).fillMaxSize()) {
        BarraTitulo("Reventa oficial", subtitulo = "Verificado · QR nuevo al comprar", onVolver = onVolver, compacto = pantallaBaja)
        Spacer(Modifier.height(Esp.S))
        Segmentado(
            listOf("Comprar", "Vender", "Mis ventas"),
            tab,
            { tab = it },
            Modifier.padding(horizontal = Adaptable.Margen),
        )
        Column(Modifier.padding(horizontal = Adaptable.Margen)) {
            error?.let {
                Spacer(Modifier.height(Esp.S))
                // Un texto técnico («Internal Server Error») nunca llega a la persona: se cambia por una frase con qué hacer.
                Text(
                    if (esTextoTecnico(it)) "No pudimos completar eso. Inténtalo de nuevo en un momento." else it,
                    color = Marca.Peligro,
                    style = Tipo.Secundario,
                )
            }
            aviso?.let {
                Spacer(Modifier.height(Esp.S))
                Text(it, color = Marca.Exito, style = Tipo.Secundario)
            }
            lastCheckout?.let {
                Spacer(Modifier.height(Esp.S))
                Text(
                    when (estadoDePedido(it.status)) {
                        EstadoDePedido.PAGADO -> "Listo: compraste este boleto. Ya está en Mis boletos."
                        EstadoDePedido.RECHAZADO -> "El banco no aceptó el pago. No se hizo ningún cargo."
                        EstadoDePedido.PENDIENTE, EstadoDePedido.DESCONOCIDO ->
                            if (it.redirectUrl != null) "Falta terminar el pago en tu banco." else "Tu compra está pendiente de pago."
                        else -> "Tu compra quedó registrada. Revisa Mis compras."
                    },
                    color = Marca.Exito,
                    style = Tipo.Secundario,
                )
                it.redirectUrl?.let { url ->
                    val ctx = LocalContext.current
                    TextButton(onClick = { openCustomTab(ctx, url) }, modifier = Modifier.heightIn(min = Alto.Toque)) {
                        Text("Continuar pago", color = Marca.DoradoSuave, style = Tipo.Cuerpo)
                    }
                }
            }
        }

        when (tab) {
            0 -> PestanaComprar(listings, cargando, error, eventoTitulo, loggedIn, columnas, onRefresh, onBuy, onLoginHint, onVerTodas)
            1 -> PestanaVender(
                loggedIn, sellable, selectedTicket, { selectedId = it }, priceText, { priceText = it }, onSell, onLoginHint,
            )
            else -> PestanaVentas(
                columnas = columnas,
                loggedIn = loggedIn,
                cargando = cargando,
                ventas = ventas,
                visualDeVenta = visualDeVenta,
                onQuitar = { porQuitar = it },
                clabeMasked = clabeMasked,
                clabeMsg = clabeMsg,
                clabeBusy = clabeBusy,
                clabeInput = clabeInput,
                onClabeInput = { clabeInput = it.filter { c -> c.isDigit() }.take(18) },
                verClabe = verClabe,
                onVerClabe = { verClabe = !verClabe },
                onSaveClabe = onSaveClabe,
            )
        }
    }
    }

    porQuitar?.let { v ->
        ConfirmacionBT(
            titulo = "¿Quitar este anuncio?",
            mensaje = "«${v.eventoTitulo ?: "Boleto"}» deja de estar en reventa y el boleto vuelve a ser tuyo.",
            textoAccion = "Quitar anuncio",
            peligro = true,
            onConfirmar = { porQuitar = null; onQuitarVenta(v.id) },
            onCancelar = { porQuitar = null },
            textoCancelar = "Mejor no",
        )
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun PestanaComprar(
    listings: List<ResaleListing>,
    cargando: Boolean,
    error: String?,
    eventoTitulo: String?,
    loggedIn: Boolean,
    columnas: Int,
    onRefresh: () -> Unit,
    onBuy: (String) -> Unit,
    onLoginHint: () -> Unit,
    onVerTodas: () -> Unit,
) {
    Column(Modifier.padding(horizontal = Adaptable.Margen)) {
        if (eventoTitulo != null) {
            // «Solo de …» y el enlace: con letra grande el enlace baja a otro renglón en vez de apretar el nombre.
            FlowRow(
                Modifier.fillMaxWidth().padding(top = 6.dp),
                horizontalArrangement = Arrangement.spacedBy(Esp.S),
                verticalArrangement = Arrangement.Center,
            ) {
                Text(
                    "Solo de $eventoTitulo",
                    modifier = Modifier.align(Alignment.CenterVertically),
                    color = Marca.DoradoSuave,
                    style = Tipo.Secundario.seminegrita(),
                )
                TextButton(onClick = onVerTodas, modifier = Modifier.heightIn(min = Alto.Toque)) {
                    Text("Ver toda la reventa", color = Marca.TintaSuave, style = Tipo.Secundario)
                }
            }
        }
        if (cargando) {
            Box(Modifier.padding(top = Esp.S + Esp.Mini)) { EsqueletoFilas(3) }
        } else if (listings.isEmpty() && error == null) {
            Column(Modifier.padding(top = Esp.L), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(
                    if (eventoTitulo != null) "Nadie vende boletos de este evento" else "Nadie está revendiendo ahora",
                    color = Marca.Tinta,
                    style = Tipo.Cuerpo.seminegrita(),
                )
                Text(
                    "Cuando alguien publique un boleto, aparece aquí con el precio y la zona. Los anuncios son verificados.",
                    color = Marca.TintaSuave,
                    style = Tipo.Secundario,
                )
                TextButton(onClick = onRefresh, modifier = Modifier.heightIn(min = Alto.Toque), contentPadding = PaddingValues(horizontal = 0.dp)) {
                    Text("Actualizar", color = Marca.DoradoSuave, style = Tipo.Cuerpo)
                }
            }
        } else {
            LazyColumn(
                verticalArrangement = Arrangement.spacedBy(Esp.S + Esp.Mini),
                contentPadding = PaddingValues(top = Esp.S + Esp.Mini, bottom = Esp.L),
            ) {
                filasEnColumnas(listings, columnas, clave = { it.id }, prefijo = "rev", margen = 0.dp, aireVertical = 0.dp) { item ->
                    Column(
                        Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(14.dp))
                            .background(MedidasComprador.FondoTarjeta)
                            .padding(Esp.S + Esp.Mini + 2.dp),
                        verticalArrangement = Arrangement.spacedBy(2.dp),
                    ) {
                        Text(item.eventTitle ?: "Boleto en reventa", style = Tipo.Cuerpo.seminegrita(), color = Marca.Tinta)
                        item.seatLabel?.let { Text(it, style = Tipo.Secundario, color = Marca.TintaSuave) }
                        Text(precio(item.askingPrice), style = Tipo.Subtitulo.tnum().negrita(), color = Marca.DoradoSuave)
                        Spacer(Modifier.height(Esp.S))
                        BotonPrimario(
                            "Comprar este boleto",
                            { if (!loggedIn) onLoginHint() else onBuy(item.id) },
                            Modifier.fillMaxWidth(),
                        )
                    }
                }
                item {
                    TextButton(onClick = onRefresh, modifier = Modifier.heightIn(min = Alto.Toque)) {
                        Text("Actualizar", color = Marca.TintaSuave, style = Tipo.Cuerpo)
                    }
                }
            }
        }
    }
}

@Composable
private fun PestanaVender(
    loggedIn: Boolean,
    sellable: List<Pair<String, WalletTicket>>,
    selectedTicket: WalletTicket?,
    onElegir: (String) -> Unit,
    priceText: String,
    onPrecio: (String) -> Unit,
    onSell: (ticketId: String, price: Double) -> Unit,
    onLoginHint: () -> Unit,
) {
    Column(Modifier.padding(horizontal = Adaptable.Margen)) {
        if (!loggedIn) {
            Text("Tu sesión venció. Vuelve a entrar para vender un boleto.", color = Marca.TintaSuave, style = Tipo.Secundario, modifier = Modifier.padding(top = Esp.S + Esp.Mini))
            TextButton(onClick = onLoginHint, modifier = Modifier.heightIn(min = Alto.Toque)) { Text("Ir a mi perfil", color = Marca.DoradoSuave, style = Tipo.Cuerpo) }
        } else if (sellable.isEmpty()) {
            Column(Modifier.padding(top = Esp.L), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text("No tienes boletos para vender", color = Marca.Tinta, style = Tipo.Cuerpo.seminegrita())
                Text(
                    "Solo se pueden vender boletos vigentes que estén en este teléfono.",
                    color = Marca.TintaSuave,
                    style = Tipo.Secundario,
                )
            }
        } else {
            LazyColumn(
                verticalArrangement = Arrangement.spacedBy(Esp.S),
                contentPadding = PaddingValues(top = Esp.S + Esp.Mini, bottom = Esp.L),
            ) {
                item { Text("Elige el boleto", color = Marca.TintaSuave, style = Tipo.Secundario) }
                items(sellable, key = { it.second.id }) { (evento, t) ->
                    val active = selectedTicket?.id == t.id
                    val forma = RoundedCornerShape(12.dp)
                    Column(
                        Modifier
                            .fillMaxWidth()
                            .heightIn(min = Alto.Fila)
                            .clip(forma)
                            .background(if (active) Marca.Dorado.copy(alpha = 0.14f) else MedidasComprador.FondoTarjeta)
                            .border(if (active) 2.dp else 1.dp, if (active) Marca.Dorado else MedidasComprador.BordeTarjeta, forma)
                            .clickable(role = Role.RadioButton, onClick = { onElegir(t.id) })
                            .padding(Esp.S + Esp.Mini),
                    ) {
                        Text(evento, color = Marca.Tinta, style = Tipo.Cuerpo.seminegrita())
                        Text(t.ubicacion, color = Marca.TintaSuave, style = Tipo.Secundario)
                        Text(t.code, color = Marca.TintaSuave, style = Tipo.Etiqueta.tnum())
                    }
                }
                item {
                    CampoBT(
                        valor = priceText,
                        onCambio = { onPrecio(it.filter { c -> c.isDigit() || c == '.' }) },
                        etiqueta = "Precio pedido (MXN)",
                        teclado = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                    )
                    Spacer(Modifier.height(Esp.S + Esp.Mini))
                    BotonPrimario(
                        "Publicar anuncio",
                        {
                            val t = selectedTicket ?: return@BotonPrimario
                            val p = priceText.toDoubleOrNull() ?: return@BotonPrimario
                            onSell(t.id, p)
                        },
                        Modifier.fillMaxWidth(),
                        enabled = selectedTicket != null && (priceText.toDoubleOrNull() ?: 0.0) > 0,
                    )
                }
            }
        }
    }
}

@Composable
private fun PestanaVentas(
    columnas: Int,
    loggedIn: Boolean,
    cargando: Boolean,
    ventas: List<VentaReventa>,
    visualDeVenta: (String?, String?) -> VisualEvento,
    onQuitar: (VentaReventa) -> Unit,
    clabeMasked: String?,
    clabeMsg: String?,
    clabeBusy: Boolean,
    clabeInput: String,
    onClabeInput: (String) -> Unit,
    verClabe: Boolean,
    onVerClabe: () -> Unit,
    onSaveClabe: (String) -> Unit,
) {
    if (!loggedIn) {
        Text("Tu sesión venció. Vuelve a entrar para ver tus ventas.", color = Marca.TintaSuave, style = Tipo.Secundario, modifier = Modifier.padding(Adaptable.Margen))
        return
    }
    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(start = Adaptable.Margen, end = Adaptable.Margen, top = Esp.S + Esp.Mini, bottom = Esp.L),
        verticalArrangement = Arrangement.spacedBy(Esp.S + Esp.Mini),
    ) {
        when {
            ventas.isEmpty() && cargando -> item { EsqueletoFilas(2) }
            ventas.isEmpty() -> item {
                MensajeEstado(
                    titulo = "Aún no vendes boletos",
                    detalle = "Para vender uno, ábrelo en Boletos y toca «Vender». Aquí verás cada anuncio y su depósito.",
                )
            }
            else -> filasEnColumnas(ventas, columnas, clave = { it.id }, prefijo = "venta", margen = 0.dp, aireVertical = 0.dp) { v ->
                TarjetaVenta(v, visualDeVenta(v.eventoSlug, v.eventoTitulo), onQuitar = { onQuitar(v) })
            }
        }
        // Lo que se hace una vez (guardar la CLABE) va al final y recogido: no estorba lo de cada día.
        item(key = "clabe") {
            Column(
                Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(14.dp))
                    .background(MedidasComprador.FondoTarjeta),
            ) {
                Row(
                    Modifier
                        .fillMaxWidth()
                        .heightIn(min = Alto.Fila)
                        .clickable(role = Role.Button, onClickLabel = if (verClabe) "Cerrar la CLABE" else "Abrir la CLABE", onClick = onVerClabe)
                        .padding(horizontal = Esp.M, vertical = Esp.S),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(Modifier.weight(1f)) {
                        Text("CLABE para depósito", style = Tipo.Cuerpo.seminegrita(), color = Marca.Tinta)
                        Text(
                            clabeMsg ?: if (clabeMasked != null) "Guardada: $clabeMasked" else "Aún no la agregas",
                            style = Tipo.Secundario,
                            color = Marca.TintaSuave,
                        )
                    }
                    Icon(
                        if (verClabe) Ph.CaretUp else Ph.CaretDown,
                        contentDescription = null,
                        tint = Marca.DoradoSuave,
                    )
                }
                if (verClabe) {
                    Column(Modifier.padding(start = Esp.M, end = Esp.M, bottom = Esp.M), verticalArrangement = Arrangement.spacedBy(Esp.S + Esp.Mini)) {
                        Text("La usamos solo para depositarte lo de tus ventas.", style = Tipo.Secundario, color = Marca.TintaSuave)
                        CampoBT(
                            valor = clabeInput,
                            onCambio = onClabeInput,
                            etiqueta = "CLABE de 18 dígitos",
                            ayuda = clabeMasked?.let { "Guardada: $it" },
                            teclado = KeyboardOptions(keyboardType = KeyboardType.Number),
                        )
                        BotonPrimario(
                            if (clabeBusy) "Guardando…" else "Guardar CLABE",
                            { onSaveClabe(clabeInput) },
                            Modifier.fillMaxWidth(),
                            enabled = !clabeBusy && clabeInput.length == 18,
                        )
                    }
                }
            }
        }
    }
}

/**
 * Una venta como tarjeta de boleto: cartel, evento, precio, estado y, si sigue publicada, «Quitar».
 * Con letra grande el precio y el estado bajan debajo del título (no se aprietan contra él ni se cortan).
 */
@Composable
private fun TarjetaVenta(v: VentaReventa, visual: VisualEvento, onQuitar: () -> Unit) {
    val activa = v.estado.trim().uppercase() in setOf("ACTIVE", "LISTED", "OPEN", "")
    val grande = letraGrande()
    val (fondoEstado, tintaEstado) = when (v.estado.trim().uppercase()) {
        "SOLD", "COMPLETED" -> Marca.Exito.copy(alpha = 0.18f) to Marca.Exito
        "PENDING", "RESERVED" -> Marca.Aviso.copy(alpha = 0.18f) to Marca.Aviso
        "CANCELLED", "CANCELED", "EXPIRED" -> Marca.Borde to Marca.TintaSuave
        else -> Marca.Dorado.copy(alpha = 0.2f) to Marca.DoradoSuave
    }
    val precioEstado: @Composable (Modifier, Alignment.Horizontal) -> Unit = { m, alineacion ->
        Column(m, horizontalAlignment = alineacion, verticalArrangement = Arrangement.spacedBy(6.dp)) {
            if (v.precio > 0) Text(precio(v.precio), style = Tipo.Cuerpo.tnum().negrita(), color = Marca.DoradoSuave)
            Insignia(etiquetaAnuncio(v.estado), fondoEstado, tintaEstado)
        }
    }
    Column(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(MedidasComprador.FondoTarjeta)
            .padding(Esp.S + Esp.Mini),
        verticalArrangement = Arrangement.spacedBy(Esp.S + Esp.Mini),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            CartelEvento(visual.imagen, visual.tinta, Modifier.size(72.dp).clip(RoundedCornerShape(12.dp)), anchoPx = 288)
            Spacer(Modifier.width(Esp.S + Esp.Mini))
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(
                    v.eventoTitulo ?: "Boleto en reventa",
                    color = Marca.Tinta,
                    style = Tipo.Cuerpo.seminegrita(),
                    maxLines = 4,
                    overflow = TextOverflow.Ellipsis,
                )
                diaYHora(v.eventoInicio).takeIf { it.isNotEmpty() }?.let {
                    Text(it, color = Marca.TintaSuave, style = Tipo.Secundario.tnum(), maxLines = 3, overflow = TextOverflow.Ellipsis)
                }
                v.lugar?.takeIf { it.isNotBlank() }?.let { Text(it, color = Marca.TintaSuave, style = Tipo.Secundario, maxLines = 3, overflow = TextOverflow.Ellipsis) }
                if (grande) precioEstado(Modifier.padding(top = Esp.S), Alignment.Start)
            }
            if (!grande) precioEstado(Modifier, Alignment.End)
        }
        Text(etiquetaPagoVenta(v.estadoPago, v.estado), color = Marca.TintaSuave, style = Tipo.Secundario)
        if (activa) BotonSecundario("Quitar anuncio", onQuitar, Modifier.fillMaxWidth())
    }
}

/** Estado del anuncio en español sencillo (el API manda ACTIVE, SOLD…). */
fun etiquetaAnuncio(status: String?): String = when (status.orEmpty().trim().uppercase()) {
    "ACTIVE", "LISTED", "OPEN" -> "Publicado"
    "SOLD", "COMPLETED" -> "Vendido"
    "PENDING", "RESERVED" -> "En proceso de compra"
    "CANCELLED", "CANCELED" -> "Cancelado"
    "EXPIRED" -> "Venció"
    "" -> "Publicado"
    else -> status.orEmpty().lowercase().replaceFirstChar { it.uppercase() }
}

/**
 * Línea de pago de una venta. Mientras nadie compra no hay depósito: se dice eso,
 * no «Pago: ACTIVE».
 */
fun etiquetaPagoVenta(estadoPago: String?, estadoAnuncio: String?): String {
    val pago = estadoPago.orEmpty().trim().uppercase()
    val anuncio = estadoAnuncio.orEmpty().trim().uppercase()
    return when {
        pago == "PAID" -> "Depositado"
        pago == "PENDING" -> "Depósito en proceso"
        pago == "FAILED" -> "Depósito con problema: escríbenos"
        anuncio in setOf("ACTIVE", "LISTED", "OPEN", "") -> "Aún sin comprador: no hay depósito"
        anuncio in setOf("CANCELLED", "CANCELED", "EXPIRED") -> "Sin depósito"
        else -> "Depósito en proceso"
    }
}
