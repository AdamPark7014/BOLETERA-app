package mx.boletera.mobile.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.RadioButton
import androidx.compose.material3.RadioButtonDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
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
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.abonoInicial
import mx.boletera.mobile.data.acotarCantidadAbonos
import mx.boletera.mobile.data.debeAbrirBanco
import mx.boletera.mobile.data.detalleMetodoAbono
import mx.boletera.mobile.data.etiquetaMetodoAbono
import mx.boletera.mobile.data.fechaDeCompraAbono
import mx.boletera.mobile.data.mensajeEstadoAbono
import mx.boletera.mobile.data.rangoDeTemporada
import mx.boletera.mobile.data.textoCantidadAbonos
import mx.boletera.mobile.data.tituloEstadoAbono
import mx.boletera.mobile.data.totalDeAbonos
import mx.boletera.mobile.ui.comprador.Adaptable
import mx.boletera.mobile.ui.comprador.BarraTitulo
import mx.boletera.mobile.ui.comprador.BotonSecundario
import mx.boletera.mobile.ui.comprador.ContenidoCentrado
import mx.boletera.mobile.ui.comprador.EsqueletoFilas
import mx.boletera.mobile.ui.comprador.EstadoVacio
import mx.boletera.mobile.ui.comprador.Insignia
import mx.boletera.mobile.ui.comprador.MensajeEstado
import mx.boletera.mobile.ui.comprador.CartelEvento
import mx.boletera.mobile.ui.comprador.tintaDeEvento
import mx.boletera.mobile.data.FaseDePase
import mx.boletera.mobile.data.nombresDistinguidos
import mx.boletera.mobile.data.progresoDePase
import mx.boletera.mobile.ui.comprador.diaYHora
import mx.boletera.mobile.ui.comprador.precio
import mx.boletera.mobile.ui.comun.Alto
import mx.boletera.mobile.ui.comun.BotonBT
import mx.boletera.mobile.ui.comun.EstiloBoton
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.Radio
import mx.boletera.mobile.ui.comun.Tipo
import mx.boletera.mobile.ui.comun.negrita
import mx.boletera.mobile.ui.comun.seminegrita
import mx.boletera.mobile.ui.comun.tnum
import mx.boletera.mobile.ui.comun.Ph

/*
 * Abonos de temporada del comprador (paridad con la web `/abonos` y `/abonos/pago/:id`).
 *
 * Dos pantallas:
 *  - AbonosScreen: «Abonos a la venta» (elegir abono, cantidad y forma de pago) y «Mis abonos».
 *  - AbonoPagoScreen: el pago de la compra, con la CLABE o la referencia y el estado al día (se pregunta cada 4 s).
 *
 * Las reglas viven en el API. Aquí solo se muestra lo que contesta; el único número que la pantalla arma sola es el
 * total ANTES de pagar (precio × cantidad, ver `totalDeAbonos`); el importe que vale es el que devuelve el API.
 */

/** Desde este ancho la compra se reparte en dos paneles (abonos a la izquierda, tu compra a la derecha). */
private val ANCHO_DOS_PANELES = 720.dp

// ───────────────────────── Abonos a la venta y Mis abonos ─────────────────────────

@Composable
fun AbonosScreen(
    ui: AbonosUi,
    tabInicial: Int,
    onVolver: () -> Unit,
    onReintentar: () -> Unit,
    onReintentarMis: () -> Unit,
    onPagar: (abono: Abono, cantidad: Int, metodo: String) -> Unit,
    /** «Ver mis boletos del abono»: lleva a Boletos, donde viven los boletos para usar (A6-COMP-08). */
    onVerBoletos: () -> Unit = {},
) {
    val piel = LocalPiel.current
    var tab by rememberSaveable { mutableIntStateOf(tabInicial) }
    var elegidoId by rememberSaveable { mutableStateOf<String?>(null) }
    var cantidad by rememberSaveable { mutableIntStateOf(ABONOS_CANTIDAD_MIN) }
    var metodo by rememberSaveable { mutableStateOf("CARD") }

    val abonos = ui.catalogo?.abonos.orEmpty()
    // Igual que la web: queda elegido el primero que aún se puede comprar.
    val elegido = abonos.firstOrNull { it.id == elegidoId && !it.agotado } ?: abonoInicial(abonos)
    val metodoEfectivo = if (metodo in ui.metodos) metodo else ui.metodos.first()
    val elegir: (Abono) -> Unit = {
        if (it.id != elegido?.id) cantidad = ABONOS_CANTIDAD_MIN // otro abono, otra cuenta: se empieza en 1
        elegidoId = it.id
    }

    Box(Modifier.fillMaxSize().background(piel.fondo)) {
        ContenidoCentrado(maximo = Adaptable.AnchoContenido) {
            BoxWithConstraints(Modifier.fillMaxSize()) {
                val dosPaneles = maxWidth >= ANCHO_DOS_PANELES
                Column(Modifier.fillMaxSize()) {
                    BarraTitulo(
                        "Abonos de temporada",
                        subtitulo = ui.catalogo?.organizacion,
                        onVolver = onVolver,
                        compacto = this@BoxWithConstraints.maxHeight < 480.dp,
                    )
                    Spacer(Modifier.height(Esp.S))
                    PestanasDeTexto(listOf("A la venta", "Mis abonos"), tab) { tab = it }
                    Spacer(Modifier.height(Esp.S))
                    if (tab == 0) {
                        ContenidoDeCompra(
                            ui = ui,
                            abonos = abonos,
                            elegido = elegido,
                            cantidad = cantidad,
                            metodo = metodoEfectivo,
                            dosPaneles = dosPaneles,
                            onElegir = elegir,
                            onCantidad = { cantidad = acotarCantidadAbonos(it) },
                            onMetodo = { metodo = it },
                            onReintentar = onReintentar,
                            onPagar = { a -> onPagar(a, cantidad, metodoEfectivo) },
                        )
                    } else {
                        ContenidoDeMisAbonos(ui, dosPaneles, onReintentarMis, onVerVenta = { tab = 0 }, onVerBoletos = onVerBoletos)
                    }
                }
            }
        }
    }
}

@Composable
private fun ContenidoDeCompra(
    ui: AbonosUi,
    abonos: List<Abono>,
    elegido: Abono?,
    cantidad: Int,
    metodo: String,
    dosPaneles: Boolean,
    onElegir: (Abono) -> Unit,
    onCantidad: (Int) -> Unit,
    onMetodo: (String) -> Unit,
    onReintentar: () -> Unit,
    onPagar: (Abono) -> Unit,
) {
    val margen = Adaptable.Margen
    when {
        ui.cargando && ui.catalogo == null ->
            EsqueletoFilas(3, Modifier.padding(horizontal = margen, vertical = Esp.S))
        ui.error != null && ui.catalogo == null ->
            MensajeEstado(
                titulo = if (ui.error is ErrorEquipo.SinSenal) "Sin señal" else "No pudimos cargar los abonos",
                detalle = ui.error.mensaje,
                modifier = Modifier.padding(horizontal = margen),
                boton = "Reintentar",
                onBoton = onReintentar,
            )
        ui.sinOrganizacion ->
            MensajeEstado(
                titulo = "No encontramos los abonos",
                detalle = "No pudimos saber de qué organización mostrarte los abonos. Inténtalo de nuevo en un momento.",
                modifier = Modifier.padding(horizontal = margen),
                boton = "Reintentar",
                onBoton = onReintentar,
            )
        abonos.isEmpty() ->
            EstadoVacio(
                icono = Ph.IdentificationCard,
                titulo = "Por ahora no hay abonos a la venta",
                detalle = "Cuando se abra una temporada, la verás aquí.",
            )
        dosPaneles -> Row(
            Modifier.fillMaxSize().padding(horizontal = margen),
            horizontalArrangement = Arrangement.spacedBy(Esp.M),
        ) {
            Column(
                Modifier.weight(1f).fillMaxHeight().verticalScroll(rememberScrollState()).padding(bottom = Esp.L),
                verticalArrangement = Arrangement.spacedBy(Esp.S + Esp.Mini),
            ) {
                ListaDeAbonos(abonos, elegido, onElegir)
            }
            Column(
                Modifier.weight(1f).fillMaxHeight().verticalScroll(rememberScrollState()).padding(bottom = Esp.L),
                verticalArrangement = Arrangement.spacedBy(Esp.M),
            ) {
                if (elegido != null) {
                    DetalleDeAbono(elegido)
                    OpcionesDeCompra(cantidad, metodo, ui.metodos, onCantidad, onMetodo)
                    BarraDePago(elegido, cantidad, ui.comprando, ui.errorCompra, { onPagar(elegido) }, fija = false)
                }
            }
        }
        else -> Column(Modifier.fillMaxSize()) {
            Column(
                Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState())
                    .padding(horizontal = margen).padding(bottom = Esp.M),
                verticalArrangement = Arrangement.spacedBy(Esp.M),
            ) {
                ListaDeAbonos(abonos, elegido, onElegir)
                if (elegido != null) {
                    DetalleDeAbono(elegido)
                    OpcionesDeCompra(cantidad, metodo, ui.metodos, onCantidad, onMetodo)
                }
            }
            // Con la compra a la vista, el total y el botón quedan fijos abajo: no hay que bajar a buscarlos.
            if (elegido != null) BarraDePago(elegido, cantidad, ui.comprando, ui.errorCompra, { onPagar(elegido) }, fija = true)
        }
    }
}

@Composable
private fun ListaDeAbonos(abonos: List<Abono>, elegido: Abono?, onElegir: (Abono) -> Unit) {
    val piel = LocalPiel.current
    if (abonos.none { !it.agotado }) {
        Text("Todos los abonos están agotados por ahora.", style = Tipo.Cuerpo, color = piel.tintaSuave)
    }
    val nombres = remember(abonos) { nombresDistinguidos(abonos) }
    abonos.forEach { a -> TarjetaDeAbono(a, nombres[a.id] ?: a.nombre, elegido = a.id == elegido?.id, onClick = { onElegir(a) }) }
}

@Composable
private fun TarjetaDeAbono(a: Abono, nombre: String, elegido: Boolean, onClick: () -> Unit) {
    val piel = LocalPiel.current
    val forma = RoundedCornerShape(Radio.Tarjeta)
    Column(
        Modifier
            .fillMaxWidth()
            .alpha(if (a.agotado) 0.6f else 1f)
            .clip(forma)
            .background(piel.superficie)
            .border(if (elegido) 2.dp else 1.dp, if (elegido) piel.acento else piel.borde, forma)
            .selectable(selected = elegido, enabled = !a.agotado, role = Role.RadioButton, onClick = onClick)
            .padding(Esp.M),
        verticalArrangement = Arrangement.spacedBy(Esp.S),
    ) {
        Row(verticalAlignment = Alignment.Top) {
            // Cartel de 96: la imagen del primer evento del abono o, si no hay, el cartel tipográfico con su nombre.
            CartelDeAbono(
                a.eventos.firstOrNull { !it.imagen.isNullOrBlank() }?.imagen,
                a.id,
                Modifier.size(96.dp).clip(RoundedCornerShape(16.dp)),
            )
            Spacer(Modifier.width(Esp.M))
            Column(Modifier.weight(1f)) {
                Text(nombre, style = Tipo.Subtitulo, color = piel.tinta, maxLines = 3, overflow = TextOverflow.Ellipsis)
                a.temporada?.takeIf { !nombre.contains(it, ignoreCase = true) }?.let { Text(it, style = Tipo.Secundario, color = piel.tintaSuave) }
            }
            when {
                a.agotado -> Insignia("Agotado", piel.peligro.copy(alpha = 0.18f), piel.peligro, Modifier.padding(start = Esp.S))
                elegido -> Icon(
                    Ph.Check,
                    contentDescription = "Elegido",
                    tint = piel.acento,
                    modifier = Modifier.padding(start = Esp.S).size(24.dp),
                )
            }
        }
        listOfNotNull(rangoDeTemporada(a.empieza, a.termina), a.sede?.takeIf { !nombre.contains(it, ignoreCase = true) }).forEach {
            Text(it, style = Tipo.Secundario, color = piel.tintaSuave)
        }
        a.descripcion?.let { Text(it, style = Tipo.Secundario, color = piel.tinta, maxLines = 3, overflow = TextOverflow.Ellipsis) }
        Row(verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(Esp.S)) {
            Text(precio(a.precio), style = Tipo.Grande.tnum(), color = piel.acento)
            Text("por abono", style = Tipo.Secundario, color = piel.tintaSuave, modifier = Modifier.padding(bottom = Esp.Mini))
        }
        if (a.numEventos > 0) {
            Text(
                if (a.numEventos == 1) "Incluye 1 evento" else "Incluye ${a.numEventos} eventos",
                style = Tipo.Secundario,
                color = piel.tintaSuave,
            )
        }
    }
}

/** Qué incluye el abono elegido: beneficios y la lista de sus eventos. */
@Composable
private fun DetalleDeAbono(a: Abono) {
    val piel = LocalPiel.current
    if (a.beneficios.isEmpty() && a.eventos.isEmpty()) return
    CartaAbono {
        if (a.beneficios.isNotEmpty()) {
            EtiquetaDeSeccion("Incluye")
            a.beneficios.forEach { b ->
                Row(Modifier.padding(vertical = Esp.Mini), verticalAlignment = Alignment.Top) {
                    Icon(Ph.Check, contentDescription = null, tint = piel.exito, modifier = Modifier.size(20.dp))
                    Spacer(Modifier.width(Esp.S))
                    Text(b, style = Tipo.Cuerpo, color = piel.tinta, modifier = Modifier.weight(1f))
                }
            }
        }
        if (a.eventos.isNotEmpty()) {
            if (a.beneficios.isNotEmpty()) Spacer(Modifier.height(Esp.M))
            EtiquetaDeSeccion("Eventos del abono")
            a.eventos.forEach { e ->
                Column(Modifier.padding(vertical = Esp.S)) {
                    Text(e.titulo, style = Tipo.Cuerpo.seminegrita(), color = piel.tinta)
                    diaYHora(e.empieza).takeIf { it.isNotEmpty() }?.let {
                        Text(it, style = Tipo.Secundario, color = piel.tintaSuave)
                    }
                }
            }
            val faltan = a.numEventos - a.eventos.size
            if (faltan > 0) {
                Text(
                    if (faltan == 1) "y 1 evento más" else "y $faltan eventos más",
                    style = Tipo.Secundario,
                    color = piel.tintaSuave,
                )
            }
        }
    }
}

/** Cantidad (1 a 10) y forma de pago. */
@Composable
private fun OpcionesDeCompra(
    cantidad: Int,
    metodo: String,
    metodos: List<String>,
    onCantidad: (Int) -> Unit,
    onMetodo: (String) -> Unit,
) {
    val piel = LocalPiel.current
    CartaAbono {
        EtiquetaDeSeccion("¿Cuántos abonos?")
        Row(verticalAlignment = Alignment.CenterVertically) {
            PasoDeCantidad(Ph.Minus, "Quitar un abono", cantidad > ABONOS_CANTIDAD_MIN) { onCantidad(cantidad - 1) }
            Text(
                "$cantidad",
                style = Tipo.Subtitulo.tnum().negrita(),
                color = piel.tinta,
                modifier = Modifier.widthIn(min = 48.dp).semantics { liveRegion = LiveRegionMode.Polite },
                maxLines = 1,
                textAlign = androidx.compose.ui.text.style.TextAlign.Center,
            )
            PasoDeCantidad(Ph.Plus, "Agregar un abono", cantidad < ABONOS_CANTIDAD_MAX) { onCantidad(cantidad + 1) }
            Spacer(Modifier.width(Esp.S))
            Text(
                if (cantidad == 1) "abono" else "abonos",
                style = Tipo.Cuerpo,
                color = piel.tintaSuave,
                modifier = Modifier.weight(1f),
            )
        }
        Spacer(Modifier.height(Esp.M))
        EtiquetaDeSeccion("¿Cómo pagas?")
        metodos.forEach { m ->
            Row(
                Modifier
                    .fillMaxWidth()
                    .heightIn(min = Alto.Fila)
                    .selectable(selected = m == metodo, role = Role.RadioButton, onClick = { onMetodo(m) })
                    .padding(vertical = Esp.Mini),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                RadioButton(
                    selected = m == metodo,
                    onClick = null,
                    colors = RadioButtonDefaults.colors(selectedColor = piel.acento, unselectedColor = piel.tintaSuave),
                )
                Spacer(Modifier.width(Esp.M))
                Column(Modifier.weight(1f)) {
                    Text(etiquetaMetodoAbono(m), style = Tipo.Cuerpo, color = piel.tinta)
                    detalleMetodoAbono(m).takeIf { it.isNotEmpty() }?.let {
                        Text(it, style = Tipo.Secundario, color = piel.tintaSuave)
                    }
                }
            }
        }
    }
}

@Composable
private fun PasoDeCantidad(icono: androidx.compose.ui.graphics.vector.ImageVector, descripcion: String, activo: Boolean, onClick: () -> Unit) {
    val piel = LocalPiel.current
    IconButton(
        onClick = onClick,
        enabled = activo,
        modifier = Modifier
            .size(Alto.Toque)
            .border(1.dp, if (activo) piel.tintaSuave.copy(alpha = 0.5f) else piel.borde, RoundedCornerShape(Radio.Boton)),
    ) {
        Icon(
            icono,
            contentDescription = descripcion,
            tint = if (activo) piel.tinta else piel.tintaSuave.copy(alpha = 0.4f),
            modifier = Modifier.size(24.dp),
        )
    }
}

/** Total y «Pagar»: fijo abajo en teléfono; en tableta va dentro del panel de la derecha. */
@Composable
private fun BarraDePago(
    abono: Abono,
    cantidad: Int,
    comprando: Boolean,
    error: String?,
    onPagar: () -> Unit,
    fija: Boolean,
) {
    val piel = LocalPiel.current
    val total = totalDeAbonos(abono.precio, cantidad)
    Column(
        Modifier
            .fillMaxWidth()
            .then(
                if (fija) Modifier.background(piel.superficie)
                else Modifier.clip(RoundedCornerShape(Radio.Tarjeta)).background(piel.superficie)
                    .border(1.dp, piel.borde, RoundedCornerShape(Radio.Tarjeta)),
            ),
    ) {
        // Fija abajo: una línea fina arriba la separa de lo que se desplaza.
        if (fija) Box(Modifier.fillMaxWidth().height(1.dp).background(piel.borde))
        Column(
            Modifier.fillMaxWidth().padding(horizontal = Adaptable.Margen, vertical = Esp.S + Esp.Mini),
            verticalArrangement = Arrangement.spacedBy(Esp.S),
        ) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text("Total", style = Tipo.Etiqueta, color = piel.tintaSuave)
                    Text(textoCantidadAbonos(cantidad), style = Tipo.Secundario, color = piel.tintaSuave)
                }
                Text(precio(total), style = Tipo.Grande.tnum(), color = piel.tinta, maxLines = 1)
            }
            error?.let { Text(it, style = Tipo.Secundario, color = piel.peligro) }
            BotonBT("Pagar ${precio(total)}", onPagar, cargando = comprando)
        }
    }
}

// ───────────────────────── Mis abonos ─────────────────────────

@Composable
private fun ContenidoDeMisAbonos(ui: AbonosUi, dosPaneles: Boolean, onReintentar: () -> Unit, onVerVenta: () -> Unit, onVerBoletos: () -> Unit) {
    val margen = Adaptable.Margen
    val lista = ui.misAbonos
    when {
        lista == null && ui.errorMis == null ->
            EsqueletoFilas(2, Modifier.padding(horizontal = margen, vertical = Esp.S))
        lista == null ->
            MensajeEstado(
                titulo = if (ui.errorMis is ErrorEquipo.SinSenal) "Sin señal" else "No pudimos cargar tus abonos",
                detalle = ui.errorMis?.mensaje.orEmpty(),
                modifier = Modifier.padding(horizontal = margen),
                boton = "Reintentar",
                onBoton = onReintentar,
            )
        lista.isEmpty() ->
            EstadoVacio(
                icono = Ph.IdentificationCard,
                titulo = "Todavía no tienes abonos",
                detalle = "Cuando pagues uno, aparece aquí.",
                boton = "Ver abonos a la venta",
                onBoton = onVerVenta,
            )
        else -> Column(
            Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = margen).padding(bottom = Esp.L),
            verticalArrangement = Arrangement.spacedBy(Esp.S + Esp.Mini),
        ) {
            if (ui.errorMis != null) {
                Text(
                    if (ui.errorMis is ErrorEquipo.SinSenal) "Sin señal. Esto puede no estar al día." else "No se pudo actualizar.",
                    style = Tipo.Secundario,
                    color = LocalPiel.current.aviso,
                )
            }
            if (dosPaneles) {
                lista.chunked(2).forEach { fila ->
                    Row(horizontalArrangement = Arrangement.spacedBy(Esp.S + Esp.Mini)) {
                        fila.forEach { TarjetaDeAbonoComprado(it, Modifier.weight(1f), onVerBoletos) }
                        if (fila.size == 1) Spacer(Modifier.weight(1f))
                    }
                }
            } else {
                lista.forEach { TarjetaDeAbonoComprado(it, Modifier, onVerBoletos) }
            }
        }
    }
}

/** Cartel de un abono: la imagen de su primer evento o, si no hay, la tinta con un boleto dorado (nunca letras partidas). */
@Composable
private fun CartelDeAbono(imagen: String?, id: String, modifier: Modifier) {
    val tinta = remember(id) { tintaDeEvento(null, id) }
    Box(modifier, contentAlignment = Alignment.Center) {
        CartelEvento(imagen, tinta, Modifier.fillMaxSize(), anchoPx = 360)
        if (imagen.isNullOrBlank()) {
            Icon(Ph.Ticket, contentDescription = null, tint = LocalPiel.current.acento, modifier = Modifier.size(36.dp))
        }
    }
}

/**
 * Un abono comprado como pase: cartel a la izquierda, a la derecha el nombre en 20 Bold, cuántos abonos son, cómo va la
 * temporada (barra de tiempo con sus fechas) y UN botón. El recibo va al final, chico: el pase manda, el dinero no.
 */
@Composable
private fun TarjetaDeAbonoComprado(c: AbonoComprado, modifier: Modifier, onVerBoletos: () -> Unit) {
    val piel = LocalPiel.current
    val ahora = remember { System.currentTimeMillis() }
    val progreso = remember(c.empieza, c.termina) { progresoDePase(c.empieza, c.termina, ahora) }
    val forma = RoundedCornerShape(Radio.Tarjeta)
    Column(modifier.fillMaxWidth().clip(forma).background(piel.superficie).border(1.dp, piel.borde, forma)) {
        Row(Modifier.fillMaxWidth().heightIn(min = 160.dp).height(IntrinsicSize.Min)) {
            CartelDeAbono(null, c.id, Modifier.width(112.dp).fillMaxHeight())
            Column(Modifier.weight(1f).padding(Esp.M), verticalArrangement = Arrangement.spacedBy(Esp.Mini)) {
                // «Mis abonos» solo trae compras ya pagadas: el estado va con palabra, ícono y color (A6-COMP-08).
                Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.semantics(mergeDescendants = true) { contentDescription = "Estado: pagado" }) {
                    Icon(Ph.CheckCircleFill, contentDescription = null, tint = piel.exito, modifier = Modifier.size(16.dp))
                    Spacer(Modifier.width(Esp.Mini + 2.dp))
                    Text("Pagado", style = Tipo.Etiqueta.seminegrita(), color = piel.exito)
                }
                Text(c.nombre, style = Tipo.Subtitulo.copy(fontWeight = FontWeight.Bold), color = piel.tinta, maxLines = 3, overflow = TextOverflow.Ellipsis)
                Text(
                    listOfNotNull(textoCantidadAbonos(c.cantidad), c.temporada, c.sede).joinToString(" · "),
                    style = Tipo.Secundario,
                    color = piel.tintaSuave,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
                if (progreso.fase != FaseDePase.SIN_FECHAS) {
                    Spacer(Modifier.height(Esp.S))
                    Box(Modifier.fillMaxWidth().height(4.dp).clip(RoundedCornerShape(2.dp)).background(piel.borde)) {
                        Box(Modifier.fillMaxWidth(progreso.fraccion).height(4.dp).background(piel.acento))
                    }
                    Text(progreso.texto, style = Tipo.Etiqueta, color = piel.tintaSuave, modifier = Modifier.padding(top = Esp.Mini))
                }
                rangoDeTemporada(c.empieza, c.termina)?.let { Text(it, style = Tipo.Etiqueta, color = piel.tintaSuave) }
            }
        }
        Box(Modifier.fillMaxWidth().height(1.dp).background(piel.borde))
        Column(Modifier.padding(Esp.M), verticalArrangement = Arrangement.spacedBy(Esp.S)) {
            BotonBT("Ver mis boletos del abono", onClick = onVerBoletos, icono = Ph.Ticket)
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                    listOfNotNull("Recibo", fechaDeCompraAbono(c.comprado)?.let { "comprado el $it" }).joinToString(" · "),
                    style = Tipo.Etiqueta,
                    color = piel.tintaSuave,
                    modifier = Modifier.weight(1f),
                )
                Text(precio(c.total), style = Tipo.Secundario.seminegrita().tnum(), color = piel.tinta, maxLines = 1)
            }
        }
    }
}

// ───────────────────────── Pago ─────────────────────────

/**
 * Pantalla de pago de una compra de abonos. Mientras el pago esté pendiente y la pantalla a la vista, pregunta al
 * API cada 4 s (`leer`); `sigue` dice si todavía hay algo que esperar. Con tarjeta real abre el banco una sola vez
 * (`urlDelBanco`) y deja «Abrir el banco» por si se cerró. SPEI y OXXO enseñan CLABE, concepto o referencia.
 */
@Composable
fun AbonoPagoScreen(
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
) {
    val piel = LocalPiel.current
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

    Box(Modifier.fillMaxSize().background(piel.fondo)) {
        ContenidoCentrado(maximo = Adaptable.AnchoForma) {
            Column(Modifier.fillMaxSize()) {
                BarraTitulo(
                    "Pago de tu abono",
                    subtitulo = compra?.nombre,
                    onVolver = onVolver,
                    compacto = LocalConfiguration.current.screenHeightDp < 480,
                )
                Column(
                    Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState())
                        .padding(horizontal = Adaptable.Margen, vertical = Esp.S).padding(bottom = Esp.L),
                    verticalArrangement = Arrangement.spacedBy(Esp.M),
                ) {
                    when {
                        compra != null -> ContenidoDelPago(compra, pago, onAbrirBanco, onSimular, onVolver, onVerMisAbonos, leer = onReintentar)
                        pago.error != null -> MensajeEstado(
                            titulo = if (pago.error is ErrorEquipo.SinSenal) "Sin señal" else "No pudimos cargar este pago",
                            detalle = pago.error.mensaje,
                            boton = "Reintentar",
                            onBoton = onReintentar,
                            botonExtra = "Volver",
                            onBotonExtra = onVolver,
                        )
                        else -> EsqueletoFilas(2)
                    }
                }
            }
        }
    }
}

@Composable
private fun ContenidoDelPago(
    compra: CompraAbono,
    pago: PagoAbonoUi,
    onAbrirBanco: (String) -> Unit,
    onSimular: () -> Unit,
    onVolver: () -> Unit,
    onVerMisAbonos: () -> Unit,
    leer: () -> Unit,
) {
    val piel = LocalPiel.current
    val pendiente = compra.estado == EstadoCompraAbono.Pendiente
    val colorEstado = when (compra.estado) {
        EstadoCompraAbono.Pagada -> piel.exito
        EstadoCompraAbono.Pendiente, EstadoCompraAbono.EnDevolucion -> piel.aviso
        EstadoCompraAbono.Rechazada -> piel.peligro
        EstadoCompraAbono.Cerrada -> piel.tintaSuave
    }

    // Estado, con la frase de qué sigue. Se anuncia a los lectores de pantalla cuando cambia.
    CartaAbono(Modifier.semantics { liveRegion = LiveRegionMode.Polite }) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            if (pendiente) {
                CircularProgressIndicator(
                    modifier = Modifier.size(18.dp).semantics { contentDescription = "Esperando el pago" },
                    color = colorEstado,
                    strokeWidth = 2.dp,
                )
                Spacer(Modifier.width(Esp.S))
            }
            Text(tituloEstadoAbono(compra.estado), style = Tipo.Subtitulo, color = colorEstado)
        }
        Spacer(Modifier.height(Esp.S))
        Text(mensajeEstadoAbono(compra), style = Tipo.Cuerpo, color = piel.tinta)
    }

    // Lo que se paga: el importe es el que cobró el API.
    CartaAbono {
        EtiquetaDeSeccion(if (pendiente) "Importe exacto" else "Importe")
        Text(precio(compra.monto), style = Tipo.Titulo.tnum(), color = piel.tinta, maxLines = 1)
        Text(
            "${textoCantidadAbonos(compra.cantidad)} · ${compra.nombre}",
            style = Tipo.Secundario,
            color = piel.tintaSuave,
        )
        if (pendiente) {
            Spacer(Modifier.height(Esp.S))
            DatoDePago("Forma de pago", etiquetaMetodoAbono(compra.metodo))
            compra.venceEn?.let { DatoDePago("Paga antes de", FormatoEquipo.fechaEvento(it).ifEmpty { it }) }
            compra.clabe?.let { DatoDePago("CLABE", it, copiable = true) }
            compra.concepto?.let { DatoDePago("Concepto", it, copiable = true) }
            compra.referencia?.let { DatoDePago("Referencia", it, copiable = true) }
        }
    }

    if (compra.demo && pendiente) {
        Text("Modo demo: datos de prueba, no transfieras dinero real.", style = Tipo.Secundario, color = piel.aviso)
    }
    if (pago.error != null) {
        Text(
            if (pago.error is ErrorEquipo.SinSenal) "Sin señal. Seguimos intentando." else "No pudimos revisar el pago. Seguimos intentando.",
            style = Tipo.Secundario,
            color = piel.aviso,
        )
    }
    pago.errorSimular?.let { Text(it, style = Tipo.Secundario, color = piel.peligro) }

    when (compra.estado) {
        EstadoCompraAbono.Pendiente -> {
            if (debeAbrirBanco(compra)) {
                BotonBT("Abrir el banco", { onAbrirBanco(compra.redirectUrl.orEmpty()) })
            }
            if (compra.demo) {
                BotonBT("Simular pago (demo)", onSimular, cargando = pago.simulando)
            }
            BotonBT("Revisar si ya se pagó", leer, estilo = EstiloBoton.Texto)
        }
        EstadoCompraAbono.Pagada -> BotonBT("Ver mis abonos", onVerMisAbonos)
        EstadoCompraAbono.Rechazada, EstadoCompraAbono.Cerrada -> BotonBT("Volver a intentar", onVolver)
        EstadoCompraAbono.EnDevolucion -> BotonBT("Entendido", onVolver)
    }
}

/** Una línea «etiqueta → dato»; con `copiable`, un botón de 48 dp copia el dato y avisa «Copiado». */
@Composable
private fun DatoDePago(etiqueta: String, valor: String, copiable: Boolean = false) {
    val piel = LocalPiel.current
    val ctx = LocalContext.current
    var copiado by remember(valor) { mutableStateOf(false) }
    LaunchedEffect(copiado) {
        if (copiado) {
            delay(2000)
            copiado = false
        }
    }
    Row(Modifier.fillMaxWidth().heightIn(min = Alto.Toque), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f).padding(vertical = Esp.S)) {
            Text(etiqueta, style = Tipo.Etiqueta, color = piel.tintaSuave)
            Text(valor, style = Tipo.Cuerpo.seminegrita().tnum(), color = piel.tinta)
        }
        if (copiable) {
            IconButton(onClick = { copiar(ctx, valor); copiado = true }, modifier = Modifier.size(Alto.Toque)) {
                Icon(
                    if (copiado) Ph.Check else Ph.Copy,
                    contentDescription = if (copiado) "Copiado" else "Copiar $etiqueta",
                    tint = if (copiado) piel.exito else piel.tintaSuave,
                    modifier = Modifier.size(22.dp),
                )
            }
        }
    }
}

// ───────────────────────── Piezas ─────────────────────────

@Composable
private fun CartaAbono(modifier: Modifier = Modifier, contenido: @Composable ColumnScope.() -> Unit) {
    val piel = LocalPiel.current
    val forma = RoundedCornerShape(Radio.Tarjeta)
    Column(
        modifier.fillMaxWidth().clip(forma).background(piel.superficie).border(1.dp, piel.borde, forma).padding(Esp.M),
        content = contenido,
    )
}

@Composable
private fun EtiquetaDeSeccion(texto: String) {
    Text(
        texto.uppercase(),
        style = Tipo.Etiqueta,
        color = LocalPiel.current.tintaSuave,
        modifier = Modifier.padding(bottom = Esp.S),
    )
}
