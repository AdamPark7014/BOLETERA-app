package mx.boletera.mobile.ui

import mx.boletera.mobile.data.Aparato
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.CircleShape
import mx.boletera.mobile.ui.comprador.EventoCard
import mx.boletera.mobile.ui.comprador.BarraPlegable
import mx.boletera.mobile.ui.comprador.CajaEsqueleto
import mx.boletera.mobile.ui.comprador.CarruselEventos
import mx.boletera.mobile.ui.comprador.TituloGrande
import mx.boletera.mobile.ui.comprador.boletoParaMostrar
import mx.boletera.mobile.ui.comprador.estadoDePasado
import mx.boletera.mobile.ui.comprador.etiquetaProximidad
import mx.boletera.mobile.ui.comprador.fraccionDePliegue
import mx.boletera.mobile.ui.comprador.hayBoletoUtilizable
import mx.boletera.mobile.ui.comprador.resumenDeGrupo
import mx.boletera.mobile.ui.comprador.textoCantidadBoletos
import mx.boletera.mobile.ui.comun.BotonBT
import mx.boletera.mobile.ui.comun.EstiloBoton
import mx.boletera.mobile.ui.comprador.avisoDeEvento
import mx.boletera.mobile.ui.comun.PlacaMarca
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.*
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.graphics.drawscope.inset
import kotlinx.coroutines.delay
import mx.boletera.mobile.data.CausaDeFalla
import mx.boletera.mobile.data.Wallet
import mx.boletera.mobile.data.avisoDeCopias
import mx.boletera.mobile.data.conPunto
import mx.boletera.mobile.data.detalleDeError
import mx.boletera.mobile.data.detalleSinRepetirTitulo
import mx.boletera.mobile.data.WalletTicket
import mx.boletera.mobile.ui.comprador.Adaptable
import mx.boletera.mobile.ui.comprador.BarraTitulo
import mx.boletera.mobile.ui.comprador.BoletoDeEvento
import mx.boletera.mobile.ui.comprador.BotonPrimario
import mx.boletera.mobile.ui.comprador.CartelEvento
import mx.boletera.mobile.ui.comprador.EsqueletoFilas
import mx.boletera.mobile.ui.comprador.GrupoBoletos
import mx.boletera.mobile.ui.comprador.MedidasComprador
import mx.boletera.mobile.ui.comprador.MensajeEstado
import mx.boletera.mobile.ui.comprador.Segmentado
import mx.boletera.mobile.ui.comprador.ContenidoCentrado
import mx.boletera.mobile.ui.comprador.letraGrande
import mx.boletera.mobile.ui.comprador.VisualEvento
import mx.boletera.mobile.ui.comprador.agruparBoletos
import mx.boletera.mobile.ui.comprador.diaYHora
import mx.boletera.mobile.ui.comprador.diaYMes
import mx.boletera.mobile.ui.comprador.horaDe
import mx.boletera.mobile.ui.comprador.etiquetaBoleto
import mx.boletera.mobile.ui.comprador.filasEnColumnas
import mx.boletera.mobile.ui.comprador.recintoCorto
import mx.boletera.mobile.ui.comun.Alto
import mx.boletera.mobile.ui.comun.CampoBT
import mx.boletera.mobile.ui.comun.AcentoBT
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.Tipo
import mx.boletera.mobile.ui.comun.negrita
import mx.boletera.mobile.ui.comun.seminegrita
import mx.boletera.mobile.ui.comun.tnum
import mx.boletera.mobile.ui.comun.Ph

private val FondoTarjeta = MedidasComprador.FondoTarjeta

/**
 * Boletos v2 (SISTEMA-V2 «Boletos»): título grande que se pliega; «Próximos · Pasados» como texto con filete dorado;
 * el próximo evento como héroe con UN solo botón dorado («Mostrar QR»); los demás como filas de 72 dp con miniatura.
 * Pasados con «Asististe» o «No usado». Vacía: la marca, «Aún no tienes boletos» y lo que viene. Agregar con código de orden
 * vive en el «+» de la barra, no en una tarjeta punteada. Sin señal, los boletos guardados siguen funcionando y se dice.
 */
@OptIn(ExperimentalMaterial3Api::class, ExperimentalFoundationApi::class)
@Composable
fun WalletScreen(
    estado: EstadoCartera,
    visual: (eventId: String) -> VisualEvento,
    ahora: Long,
    onAgregarOrden: (String) -> Unit,
    onAbrirBoleto: (Wallet, WalletTicket) -> Unit,
    onRefrescar: () -> Unit,
    onOlvidar: (String) -> Unit,
    onReenviar: (Wallet) -> Unit,
    onVerCartelera: () -> Unit,
    /** Lo que viene (cartelera ya descargada) para el estado vacío. */
    proximosEventos: List<EventoCard> = emptyList(),
    onAbrirEvento: (EventoCard) -> Unit = {},
) {
    var agregando by remember { mutableStateOf(false) }
    var segmento by rememberSaveable { mutableIntStateOf(0) }
    var refrescando by remember { mutableStateOf(false) }
    LaunchedEffect(estado.cargando) { if (!estado.cargando) refrescando = false }
    LaunchedEffect(refrescando) { if (refrescando) { delay(8000); refrescando = false } }

    // Un boleto puede venir de la cuenta y de una orden guardada: se muestra una sola vez, agrupado por evento.
    val grupos = remember(estado.carteras, ahora) { agruparBoletos(estado.carteras, ahora) }
    val proximos = remember(grupos) { grupos.filter { !it.pasado } }
    val pasados = remember(grupos) { grupos.filter { it.pasado } }
    val visibles = if (segmento == 0) proximos else pasados
    val hayBoletos = grupos.isNotEmpty()
    val lista = rememberLazyListState()
    val pliegue = fraccionDePliegue(lista)

    BoxWithConstraints(Modifier.fillMaxSize().background(Marca.Fondo), contentAlignment = Alignment.TopCenter) {
        val pantallaBaja = maxHeight < 480.dp
        Column(Modifier.widthIn(max = Adaptable.AnchoContenido).fillMaxSize()) {
            BarraPlegable("Boletos", pliegue, compacto = pantallaBaja) {
                // Un «+» suelto no dice qué hace: la acción lleva su nombre («Agregar boleto», con el código de la orden).
                TextButton(
                    onClick = { agregando = true },
                    modifier = Modifier.heightIn(min = Alto.Toque).semantics { contentDescription = "Agregar un boleto con el código de su orden" },
                ) {
                    Icon(Ph.Plus, contentDescription = null, tint = Marca.DoradoSuave, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(Esp.Mini + 2.dp))
                    Text("Agregar boleto", color = Marca.DoradoSuave, style = Tipo.Secundario.seminegrita(), maxLines = 1)
                }
            }
            if (!estado.sincronizada && hayBoletos) AvisoDeCopias(estado.causa, onRefrescar)
            PullToRefreshBox(
                isRefreshing = refrescando,
                onRefresh = { refrescando = true; onRefrescar() },
                modifier = Modifier.weight(1f).fillMaxWidth(),
            ) {
                LazyColumn(
                    state = lista,
                    modifier = Modifier.fillMaxSize(),
                    contentPadding = PaddingValues(bottom = Esp.L),
                ) {
                    item(key = "titulo") { TituloGrande("Boletos", pliegue) }
                    if (hayBoletos) {
                        stickyHeader(key = "pestanas") {
                            PestanasDeTexto(listOf("Próximos", "Pasados"), segmento) { segmento = it }
                        }
                    }
                    estado.error?.let {
                        item(key = "error") {
                            val tituloError = when {
                                estado.causa == CausaDeFalla.SIN_SENAL -> "Sin señal"
                                estado.causa == CausaDeFalla.SESION -> "Tu sesión venció"
                                hayBoletos -> "No pudimos actualizar"
                                else -> "No pudimos cargar tus boletos"
                            }
                            MensajeEstado(
                                titulo = tituloError,
                                detalle = detalleSinRepetirTitulo(tituloError, detalleDeError(it)) +
                                    if (hayBoletos) " Tus boletos guardados siguen funcionando." else "",
                                boton = "Reintentar",
                                onBoton = onRefrescar,
                                modifier = Modifier.padding(horizontal = Adaptable.Margen, vertical = Esp.S),
                            )
                        }
                    }
                    estado.aviso?.let {
                        item(key = "aviso") {
                            Text(it, style = Tipo.Secundario, color = Marca.Aviso, modifier = Modifier.padding(horizontal = Adaptable.Margen, vertical = Esp.S))
                        }
                    }

                    when {
                        !hayBoletos && estado.cargando -> item(key = "cargando") { EsqueletoBoletos() }
                        // Con falla y sin copias en el teléfono no sabemos si hay boletos: decir «Aún no tienes boletos» contradecía
                        // la tarjeta de arriba. Solo el error y su «Reintentar» (A6-COMP-09).
                        !hayBoletos && estado.error != null -> Unit
                        !hayBoletos -> item(key = "sin") { SinBoletos(onVerCartelera, proximosEventos, onAbrirEvento) }
                        visibles.isEmpty() -> item(key = "vacio") {
                            Box(Modifier.padding(horizontal = Adaptable.Margen, vertical = Esp.M)) {
                                if (segmento == 0) {
                                    MensajeEstado(
                                        titulo = "No tienes eventos próximos",
                                        detalle = "Tus boletos de eventos que ya pasaron están en «Pasados».",
                                        boton = "Ver cartelera",
                                        onBoton = onVerCartelera,
                                    )
                                } else {
                                    MensajeEstado(titulo = "Todavía no hay boletos pasados", detalle = "Cuando termine un evento suyo, lo verás aquí.")
                                }
                            }
                        }
                        else -> {
                            // El primero de «Próximos» es el héroe; el resto, filas.
                            val conHeroe = segmento == 0
                            itemsIndexed(visibles, key = { _, g -> (if (g.pasado) "a-" else "p-") + g.evento.id }) { i, g ->
                                val v = visual(g.evento.id)
                                if (conHeroe && i == 0) {
                                    HeroeDeBoleto(
                                        grupo = g, visual = v, ahora = ahora,
                                        onMostrar = { b -> onAbrirBoleto(b.cartera, b.boleto) },
                                        onReenviar = { onReenviar(g.boletos.first().cartera) },
                                        onOlvidar = { onOlvidar(g.boletos.first().cartera.publicId) },
                                    )
                                } else {
                                    FilaDeEvento(
                                        grupo = g, visual = v,
                                        primera = i == 0 || (conHeroe && i == 1),
                                        onAbrir = { b -> onAbrirBoleto(b.cartera, b.boleto) },
                                        onReenviar = { onReenviar(g.boletos.first().cartera) },
                                        onOlvidar = { onOlvidar(g.boletos.first().cartera.publicId) },
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    if (agregando) {
        ModalBottomSheet(
            onDismissRequest = { agregando = false },
            sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
            containerColor = FondoTarjeta,
            contentColor = Marca.Tinta,
        ) {
            AgregarOrden(
                cargando = estado.cargando,
                onAgregar = { agregando = false; onAgregarOrden(it) },
            )
        }
    }
}

/** «Próximos · Pasados» como texto: el elegido en tinta con un filete dorado de 2 dp debajo; el otro en gris. Sin bloque relleno. */
@Composable
internal fun PestanasDeTexto(opciones: List<String>, elegida: Int, onElegir: (Int) -> Unit) {
    Column(Modifier.fillMaxWidth().background(Marca.Fondo)) {
        Row(Modifier.padding(horizontal = Adaptable.Margen), horizontalArrangement = Arrangement.spacedBy(Esp.L)) {
            opciones.forEachIndexed { i, texto ->
                val activa = i == elegida
                Column(
                    Modifier.width(IntrinsicSize.Max).selectable(selected = activa, role = Role.Tab, onClick = { onElegir(i) }),
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    Text(
                        texto,
                        style = Tipo.Cuerpo.seminegrita(),
                        color = if (activa) Marca.Tinta else Marca.TintaSuave,
                        modifier = Modifier.padding(top = 14.dp, bottom = 10.dp),
                    )
                    Box(Modifier.height(2.dp).fillMaxWidth().background(if (activa) Marca.Dorado else Color.Transparent))
                }
            }
        }
        Box(Modifier.fillMaxWidth().height(1.dp).background(Marca.Borde))
    }
}

/**
 * El próximo evento: cartel 16:10 con esquina de 24, chip de cuándo arriba («HOY · 8:00 P. M.»), nombre en 24 y UN botón dorado.
 * Crece hacia abajo con letra grande (la altura mínima es la proporción; el contenido manda).
 */
@Composable
private fun HeroeDeBoleto(
    grupo: GrupoBoletos,
    visual: VisualEvento,
    ahora: Long,
    onMostrar: (BoletoDeEvento) -> Unit,
    onReenviar: () -> Unit,
    onOlvidar: () -> Unit,
) {
    val ev = grupo.evento
    val forma = RoundedCornerShape(24.dp)
    val aviso = avisoDeEvento(ev)
    // Un evento cancelado o con nueva fecha dice eso en el chip (y en rojo si se canceló): es lo primero que debe leerse.
    val chip = when {
        aviso?.cancelado == true -> "CANCELADO"
        aviso != null -> "NUEVA FECHA"
        else -> etiquetaProximidad(ev.startsAt, ahora, ev.timezone)
    }
    val utilizable = hayBoletoUtilizable(grupo) && !ev.cancelado
    var menu by remember { mutableStateOf(false) }
    val resumen = "${aviso?.titulo?.plus(". ").orEmpty()}${ev.title}. ${diaYHora(ev.startsAt, ev.timezone)}. ${resumenDeGrupo(grupo)}."
    BoxWithConstraints(Modifier.padding(horizontal = Adaptable.Margen, vertical = Esp.S + Esp.Mini)) {
        Box(
            Modifier
                .fillMaxWidth()
                .heightIn(min = maxWidth * 0.625f)
                .clip(forma)
                .border(1.dp, Marca.Borde, forma)
                .semantics(mergeDescendants = false) { contentDescription = resumen },
        ) {
            // Sin `titulo`: la tarjeta ya escribe el nombre abajo; el cartel tipográfico de un evento sin imagen lo repetía al centro
            // y se encimaba con «N boletos · zona» (se vio con la cartelera sin señal).
            CartelEvento(visual.imagen, visual.tinta, Modifier.matchParentSize(), anchoPx = 900)
            // Velo de abajo hacia arriba: el nombre y el botón se leen sobre cualquier cartel.
            Box(
                Modifier.matchParentSize().background(
                    // Más cerrado hacia el centro: «2 boletos · Pista General» queda a media altura y sobre un escenario claro
                    // no se leía (revisión Android del 20-12: contraste justo).
                    Brush.verticalGradient(
                        0f to Color.Black.copy(alpha = 0.22f),
                        0.3f to Color.Black.copy(alpha = 0.40f),
                        0.55f to Color.Black.copy(alpha = 0.68f),
                        1f to Color.Black.copy(alpha = 0.90f),
                    ),
                ),
            )
            Column(Modifier.fillMaxWidth().padding(Esp.M), verticalArrangement = Arrangement.spacedBy(Esp.M)) {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.Top) {
                    if (chip != null) {
                        Text(
                            chip,
                            style = Tipo.Etiqueta.negrita().tnum().copy(letterSpacing = 0.8.sp),
                            color = if (aviso != null && !aviso.cancelado) Bt.colores.onGold else Color.White,
                            modifier = Modifier
                                .clip(RoundedCornerShape(MedidasComprador.RadioChip))
                                .background(
                                    when {
                                        aviso?.cancelado == true -> AcentoBT.Coral
                                        aviso != null -> Marca.Dorado
                                        else -> Color.Black.copy(alpha = 0.55f)
                                    },
                                )
                                .padding(horizontal = Esp.S + Esp.Mini, vertical = 6.dp),
                        )
                    }
                    Spacer(Modifier.weight(1f))
                    Box {
                        Box(
                            Modifier
                                .size(40.dp)
                                .clip(RoundedCornerShape(20.dp))
                                .background(Color.Black.copy(alpha = 0.45f))
                                .clickable(role = Role.Button, onClickLabel = "Más opciones de este evento") { menu = true },
                            contentAlignment = Alignment.Center,
                        ) { Icon(Ph.DotsThreeVertical, contentDescription = "Más opciones del evento", tint = Color.White, modifier = Modifier.size(22.dp)) }
                        MenuDeEvento(menu, { menu = false }, grupo, onReenviar, onOlvidar)
                    }
                }
                Spacer(Modifier.weight(1f, fill = false).heightIn(min = Esp.L))
                Column(verticalArrangement = Arrangement.spacedBy(Esp.Mini)) {
                    Text(
                        ev.title,
                        style = Tipo.Subtitulo.copy(fontSize = 24.sp, lineHeight = 28.sp, fontFamily = Fuentes.Titulos, fontWeight = FontWeight.Bold),
                        color = Color.White,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                    )
                    // Cuándo y dónde, en la tarjeta: es lo primero que se busca de un boleto (antes solo decía «1 boleto · General»).
                    val cuando = listOfNotNull(diaYHora(ev.startsAt, ev.timezone).takeIf { it.isNotEmpty() }, ev.venue?.takeIf { it.isNotBlank() }).joinToString(" · ")
                    if (cuando.isNotEmpty()) {
                        Text(
                            cuando,
                            style = Tipo.Secundario.seminegrita(),
                            color = Color.White.copy(alpha = 0.96f),
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                    Text(
                        resumenDeGrupo(grupo),
                        style = Tipo.Secundario.tnum(),
                        color = Color.White.copy(alpha = 0.86f),
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                    )
                    if (aviso != null) {
                        Text(
                            aviso.detalle,
                            style = Tipo.Secundario,
                            color = Color.White,
                            maxLines = 3,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.padding(top = Esp.Mini),
                        )
                    }
                }
                if (utilizable) {
                    BotonBT("Mostrar QR", onClick = { onMostrar(boletoParaMostrar(grupo)) }, icono = Ph.QrCode)
                } else if (ev.cancelado) {
                    // Sin QR: lo que sigue es leer qué pasó y por dónde se reembolsa.
                    BotonBT("Ver detalles", onClick = { onMostrar(boletoParaMostrar(grupo)) }, estilo = EstiloBoton.Secundario)
                } else {
                    Text(etiquetaEstado(boletoParaMostrar(grupo).boleto.status), style = Tipo.Cuerpo.seminegrita(), color = Marca.Aviso)
                }
            }
        }
    }
}

/** «Reenviar al correo» y «Quitar de este teléfono»: el menú del héroe y de la pulsación larga de cada fila. */
@Composable
private fun MenuDeEvento(abierto: Boolean, alCerrar: () -> Unit, grupo: GrupoBoletos, onReenviar: () -> Unit, onOlvidar: () -> Unit) {
    DropdownMenu(expanded = abierto, onDismissRequest = alCerrar, containerColor = Bt.colores.surface3) {
        DropdownMenuItem(
            text = { Text("Reenviar al correo", color = Marca.Tinta, style = Tipo.Cuerpo) },
            onClick = { alCerrar(); onReenviar() },
        )
        if (!grupo.boletos.first().cartera.publicId.startsWith("mine:")) {
            DropdownMenuItem(
                text = { Text("Quitar de este ${Aparato.nombre}", color = Marca.Tinta, style = Tipo.Cuerpo) },
                onClick = { alCerrar(); onOlvidar() },
            )
        }
    }
}

/**
 * Fila de 72 dp: miniatura de 56 con esquina de 12, nombre en 16 seminegrita, fecha en 14 y la cantidad en un chip. Los pasados
 * llevan «Asististe» o «No usado» y la miniatura al 70 % (sin gris). Con letra grande el chip baja bajo la fecha. Pulsación larga =
 * reenviar o quitar.
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun FilaDeEvento(
    grupo: GrupoBoletos,
    visual: VisualEvento,
    primera: Boolean,
    onAbrir: (BoletoDeEvento) -> Unit,
    onReenviar: () -> Unit,
    onOlvidar: () -> Unit,
) {
    val ev = grupo.evento
    val grande = letraGrande()
    var menu by remember { mutableStateOf(false) }
    val aviso = avisoDeEvento(ev)
    val chipTexto = when {
        aviso?.cancelado == true -> "Cancelado"
        aviso != null -> "Nueva fecha"
        grupo.pasado -> estadoDePasado(grupo)
        else -> textoCantidadBoletos(grupo.boletos.size)
    }
    val cancelado = aviso?.cancelado == true
    val chip: @Composable () -> Unit = {
        Text(
            chipTexto,
            style = Tipo.Etiqueta.seminegrita(),
            color = when {
                cancelado -> Color.White
                grupo.pasado -> Marca.TintaSuave
                else -> Marca.DoradoSuave
            },
            maxLines = 1,
            modifier = Modifier
                .clip(RoundedCornerShape(MedidasComprador.RadioChip))
                .background(if (cancelado) AcentoBT.Coral else if (grupo.pasado) Bt.colores.surface3 else Bt.colores.goldWash)
                .padding(horizontal = Esp.S + 2.dp, vertical = 4.dp),
        )
    }
    val descripcion = "${ev.title}. ${diaYHora(ev.startsAt, ev.timezone)}. $chipTexto.${aviso?.let { " ${it.detalle}" }.orEmpty()}"
    Box {
        Column {
            if (!primera) Box(Modifier.padding(start = Adaptable.Margen + 56.dp + Esp.M).fillMaxWidth().height(1.dp).background(Bt.colores.hairline))
            Row(
                Modifier
                    .fillMaxWidth()
                    .heightIn(min = 72.dp)
                    .combinedClickable(
                        role = Role.Button,
                        onClickLabel = if (grupo.pasado || cancelado) "Abrir el boleto" else "Mostrar el código QR",
                        onClick = { onAbrir(boletoParaMostrar(grupo)) },
                        onLongClickLabel = "Más opciones",
                        onLongClick = { menu = true },
                    )
                    .padding(horizontal = Adaptable.Margen, vertical = Esp.S + Esp.Mini)
                    .semantics(mergeDescendants = true) { contentDescription = descripcion },
                verticalAlignment = Alignment.CenterVertically,
            ) {
                CartelEvento(
                    visual.imagen, visual.tinta,
                    Modifier.size(56.dp).clip(RoundedCornerShape(12.dp)).alpha(if (grupo.pasado || cancelado) 0.7f else 1f),
                    anchoPx = 240, titulo = null,
                )
                Spacer(Modifier.width(Esp.M))
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text(ev.title, style = Tipo.Cuerpo.seminegrita(), color = Marca.Tinta, maxLines = if (grande) 3 else 1, overflow = TextOverflow.Ellipsis)
                    Text(diaYHora(ev.startsAt, ev.timezone), style = Tipo.Secundario.tnum(), color = Marca.TintaSuave, maxLines = if (grande) 3 else 1, overflow = TextOverflow.Ellipsis)
                    if (grande) Box(Modifier.padding(top = Esp.Mini)) { chip() }
                }
                if (!grande) {
                    Spacer(Modifier.width(Esp.S))
                    chip()
                }
                Spacer(Modifier.width(Esp.S))
                Icon(Ph.CaretRight, contentDescription = null, tint = Marca.TintaSuave, modifier = Modifier.size(18.dp))
            }
        }
        Box(Modifier.align(Alignment.TopEnd)) { MenuDeEvento(menu, { menu = false }, grupo, onReenviar, onOlvidar) }
    }
}

/** El esqueleto de la lista: héroe de 232 dp y dos filas, con la misma geometría que lo real (sin avisos de invitado). */
@Composable
private fun EsqueletoBoletos() {
    Column(Modifier.padding(horizontal = Adaptable.Margen).padding(top = Esp.M), verticalArrangement = Arrangement.spacedBy(Esp.M)) {
        CajaEsqueleto(Modifier.fillMaxWidth().height(232.dp), radio = 24.dp)
        repeat(2) {
            Row(Modifier.fillMaxWidth().height(72.dp), verticalAlignment = Alignment.CenterVertically) {
                CajaEsqueleto(Modifier.size(56.dp), radio = 12.dp)
                Spacer(Modifier.width(Esp.M))
                Column(verticalArrangement = Arrangement.spacedBy(Esp.S)) {
                    CajaEsqueleto(Modifier.fillMaxWidth(0.6f).height(16.dp), radio = 6.dp)
                    CajaEsqueleto(Modifier.fillMaxWidth(0.4f).height(14.dp), radio = 6.dp)
                }
            }
        }
    }
}

/**
 * UN solo aviso cuando se muestran las copias guardadas (COMP-A4-02): «Sin señal · tus boletos siguen funcionando» si no hay
 * conexión y «No pudimos actualizar tus boletos» (con «Reintentar») si el servidor falló. Antes un error 500 decía «Sin
 * señal» y repetía el aviso debajo.
 */
@Composable
private fun AvisoDeCopias(causa: CausaDeFalla?, onReintentar: () -> Unit) {
    val c = causa ?: CausaDeFalla.SIN_SENAL
    if (c == CausaDeFalla.SIN_SENAL) {
        BannerSinSenal(avisoDeCopias(c))
    } else {
        BannerSinSenal(avisoDeCopias(c), icono = Ph.WarningCircle, accion = "Reintentar", onAccion = onReintentar)
    }
}

/** El aviso de copias guardadas: la copia guardada abre la puerta igual. */
@Composable
private fun BannerSinSenal(
    texto: String,
    icono: androidx.compose.ui.graphics.vector.ImageVector = Ph.CloudSlash,
    accion: String? = null,
    onAccion: () -> Unit = {},
) {
    Row(
        Modifier
            .padding(horizontal = Adaptable.Margen, vertical = Esp.S)
            .fillMaxWidth()
            .clip(RoundedCornerShape(12.dp))
            .background(Marca.Aviso.copy(alpha = 0.14f))
            .padding(horizontal = Esp.S + Esp.Mini, vertical = Esp.S + Esp.Mini),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(icono, contentDescription = null, tint = Marca.Aviso, modifier = Modifier.size(20.dp))
        Spacer(Modifier.width(Esp.S + Esp.Mini))
        Text(texto, color = Marca.Tinta, style = Tipo.Secundario, modifier = Modifier.weight(1f, fill = false))
        if (accion != null) {
            Spacer(Modifier.width(Esp.S))
            Text(
                accion,
                color = Marca.DoradoSuave,
                style = Tipo.Secundario.seminegrita(),
                modifier = Modifier.heightIn(min = Alto.Toque).clickable(role = Role.Button, onClick = onAccion).wrapContentHeight(Alignment.CenterVertically),
            )
        }
    }
}

/** Sin boletos: la marca con halo, un titular y un solo botón; abajo «Lo que viene» para que la pantalla no quede vacía. */
@Composable
private fun SinBoletos(onVerCartelera: () -> Unit, proximos: List<EventoCard>, onAbrirEvento: (EventoCard) -> Unit) {
    Column(Modifier.fillMaxWidth().padding(top = Esp.L), horizontalAlignment = Alignment.CenterHorizontally) {
        Box(contentAlignment = Alignment.Center) {
            Box(Modifier.size(200.dp).background(Brush.radialGradient(listOf(Bt.colores.gold.copy(alpha = 0.2f), Color.Transparent)), CircleShape))
            PlacaMarca(96.dp)
        }
        Spacer(Modifier.height(Esp.M))
        Text("Aún no tienes boletos", style = Tipo.Subtitulo.copy(fontWeight = FontWeight.Bold), color = Marca.Tinta, textAlign = TextAlign.Center)
        Spacer(Modifier.height(Esp.S))
        Text(
            "Cuando compres, tus boletos aparecen aquí. El QR abre la puerta aunque no tengas internet.",
            style = Tipo.Secundario,
            color = Marca.TintaSuave,
            textAlign = TextAlign.Center,
            modifier = Modifier.padding(horizontal = Esp.L),
        )
        Spacer(Modifier.height(Esp.L))
        BotonBT("Ver eventos", onClick = onVerCartelera, modifier = Modifier.padding(horizontal = Adaptable.Margen))
        if (proximos.isNotEmpty()) {
            Spacer(Modifier.height(Esp.XL))
            Text(
                "Lo que viene",
                style = Tipo.Subtitulo.seminegrita(),
                color = Marca.Tinta,
                modifier = Modifier.fillMaxWidth().padding(horizontal = Adaptable.Margen).padding(bottom = Esp.S),
            )
            CarruselEventos(proximos, onAbrirEvento)
        }
    }
}

@Composable
private fun AgregarOrden(cargando: Boolean, onAgregar: (String) -> Unit) {
    var texto by remember { mutableStateOf("") }
    Column(
        Modifier.padding(horizontal = Adaptable.Margen).padding(bottom = Esp.XL),
        verticalArrangement = Arrangement.spacedBy(Esp.S + Esp.Mini),
    ) {
        Text("Agregar con código de orden", color = Marca.Tinta, style = Tipo.Subtitulo.copy(fontFamily = Fuentes.Titulos, fontWeight = FontWeight.Bold))
        Text(
            "Si compraste sin cuenta, el código viene en el correo de tu orden. Al agregarlo, el boleto queda en este ${Aparato.nombre}.",
            style = Tipo.Secundario,
            color = Marca.TintaSuave,
        )
        // El campo de la base común (Archivo, 56 dp, borde de la piel), no el de Material suelto.
        CampoBT(
            valor = texto,
            onCambio = { texto = it.trim() },
            etiqueta = "Código de orden",
            ayuda = "Ejemplo: BLT-XXXXXX",
            teclado = KeyboardOptions(
                capitalization = KeyboardCapitalization.Characters,
                autoCorrectEnabled = false,
                imeAction = ImeAction.Done,
            ),
        )
        BotonPrimario(
            texto = "Añadir",
            onClick = { if (texto.isNotBlank() && !cargando) onAgregar(texto) },
            modifier = Modifier.fillMaxWidth(),
            enabled = texto.isNotBlank(),
            cargando = cargando,
        )
    }
}

/** Tipo de comprador del boleto («Niño», «INAPAM») junto a la zona y el asiento. */
@Composable
internal fun EtiquetaTipo(tipo: String) {
    Surface(shape = RoundedCornerShape(6.dp), color = Marca.Dorado.copy(alpha = 0.18f)) {
        Text(
            tipo,
            modifier = Modifier.padding(horizontal = Esp.S, vertical = 2.dp),
            style = Tipo.Etiqueta.seminegrita(),
            color = Marca.DoradoSuave,
        )
    }
}

internal fun etiquetaEstado(status: String) = when (status.uppercase()) {
    "USED" -> "Ya usado"
    "REFUNDED" -> "Reembolsado"
    "CANCELLED" -> "Cancelado"
    "TRANSFERRED" -> "Transferido"
    else -> status.lowercase().replaceFirstChar { it.uppercase() }
}

@Composable
fun btFieldColors() = OutlinedTextFieldDefaults.colors(
    focusedTextColor = Marca.Tinta,
    unfocusedTextColor = Marca.Tinta,
    focusedBorderColor = Marca.Dorado,
    unfocusedBorderColor = Marca.Borde,
    focusedLabelColor = Marca.DoradoSuave,
    unfocusedLabelColor = Marca.TintaSuave,
    cursorColor = Marca.Dorado,
)

data class EstadoCartera(
    val carteras: List<Wallet> = emptyList(),
    val cargando: Boolean = false,
    val error: String? = null,
    val aviso: String? = null,
    val sincronizada: Boolean = true,
    /** Por qué no se pudo actualizar (para decir «Sin señal» o «No pudimos actualizar», nunca lo uno por lo otro). */
    val causa: CausaDeFalla? = null,
    /** Falta confirmar el correo para ver lo comprado antes con él y lo que le llegó. */
    val faltaCorreo: Boolean = false,
)
