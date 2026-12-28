package mx.boletera.mobile.ui.v4

import mx.boletera.mobile.ui.comun.TextoQueSeEncoge
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import mx.boletera.mobile.data.AdminFechaZona
import mx.boletera.mobile.data.CANALES_DE_ORDEN
import mx.boletera.mobile.data.ESTADOS_DE_ORDEN
import mx.boletera.mobile.data.EventoLista
import mx.boletera.mobile.data.OrdenAdmin
import mx.boletera.mobile.data.SeccionDeOrdenes
import mx.boletera.mobile.data.etiquetaCanal
import mx.boletera.mobile.data.etiquetaCortaEstadoOrden
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.etiquetaDeOrden
import mx.boletera.mobile.data.fraseDevolucionDelPersonal
import mx.boletera.mobile.data.etiquetaEstadoOrden
import mx.boletera.mobile.ui.admin.BuscadorFijo
import mx.boletera.mobile.ui.admin.DetalleOrden
import mx.boletera.mobile.ui.admin.EstadoOrdenes
import mx.boletera.mobile.ui.admin.FECHA_30
import mx.boletera.mobile.ui.admin.FECHA_7
import mx.boletera.mobile.ui.admin.FECHA_AYER
import mx.boletera.mobile.ui.admin.FECHA_HOY
import mx.boletera.mobile.ui.admin.ListaOrdenes
import mx.boletera.mobile.ui.admin.PullTodo
import mx.boletera.mobile.ui.admin.claveDeFecha
import mx.boletera.mobile.ui.admin.cuantos
import mx.boletera.mobile.ui.admin.etiquetaDeFecha
import mx.boletera.mobile.ui.admin.filtroDeFecha
import mx.boletera.mobile.ui.admin.mensajeDeOrdenesVacias
import mx.boletera.mobile.ui.admin.textoBoletosDeOrden
import mx.boletera.mobile.ui.admin.textoParaQuitarFiltros
import mx.boletera.mobile.ui.admin.unirSinPartir
import mx.boletera.mobile.ui.comun.inicialesDe

/*
 * Órdenes, diseño v4 (maqueta 32-ordenes): título y selector «Órdenes · Reembolsos · Compradores» (las del rol), buscador en
 * pastilla, filtros en una sola fila que corre de lado (Estado, Canal, Evento, Fecha) y una tarjeta por orden con las iniciales de
 * quien compró, el evento, el canal, cuándo y cuántos boletos, el folio y su estado. Filtros, búsqueda, paginación y detalle son
 * los de siempre (`ListaOrdenes`, `DetalleOrden`).
 */

private enum class HojaDeFiltro { ESTADO, CANAL, EVENTO, FECHA }

/** El encabezado de la pestaña Órdenes: el título y, si el rol tiene más de una sección, el selector de secciones. */
@Composable
internal fun V4CabeceraDeOrdenes(
    secciones: List<SeccionDeOrdenes>,
    actual: SeccionDeOrdenes,
    onElegir: (SeccionDeOrdenes) -> Unit,
    modifier: Modifier = Modifier,
) {
    V4Piel {
        Column(modifier, verticalArrangement = Arrangement.spacedBy(16.dp)) {
            V4AdminCabecera("Ventas")
            if (secciones.size > 1) {
                V4Segmentado(
                    opciones = v4EtiquetasDeSecciones(secciones),
                    indice = secciones.indexOf(actual).coerceAtLeast(0),
                    onElegir = { onElegir(secciones[it]) },
                    modifier = Modifier.fillMaxWidth(),
                    alto = V4Dim.Tap,
                )
            }
        }
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
internal fun OrdenesV4(
    lista: ListaOrdenes,
    eventos: List<EventoLista>,
    rol: String?,
    enPanel: Boolean,
    cabecera: (@Composable () -> Unit)?,
) {
    V4Tema(columna = false) {
        val c = LocalV4.current
        val scope = rememberCoroutineScope()
        val foco = LocalFocusManager.current
        val enfoque = remember { FocusRequester() }
        val estadoLista = rememberLazyListState()
        var hoja by rememberSaveable { mutableStateOf<HojaDeFiltro?>(null) }
        var abierta by remember { mutableStateOf<OrdenAdmin?>(null) }
        // En dos paneles el de la derecha nunca queda vacío: sin elegir, enseña la primera orden de la lista (como Eventos).
        val enPantalla = abierta ?: if (enPanel) lista.ordenes.firstOrNull() else null
        val ahora = System.currentTimeMillis()
        val f = lista.filtro
        val margen = Modifier.padding(horizontal = V4Dim.Pad)
        val cartelPorEvento = remember(eventos) { eventos.associate { it.id to it.imagen } }

        // Carga al abrir y cada vez que cambia el filtro; al volver a la pestaña refresca sin esqueleto.
        LaunchedEffect(f) { lista.cargar() }
        // El texto pasa al filtro medio segundo después de dejar de teclear.
        LaunchedEffect(lista.texto) {
            val t = lista.texto.trim()
            if (t != f.texto) {
                delay(500)
                lista.aplicar(lista.filtro.copy(texto = t))
            }
        }
        LaunchedEffect(lista.pedidoDeEnfoque) {
            if (lista.pedidoDeEnfoque > 0) {
                delay(150)
                runCatching { enfoque.requestFocus() }
            }
        }
        // Pide la página siguiente cuando se llega casi al final.
        val casiAlFinal by remember {
            derivedStateOf {
                val ultimo = estadoLista.layoutInfo.visibleItemsInfo.lastOrNull()?.index ?: 0
                ultimo >= estadoLista.layoutInfo.totalItemsCount - 4
            }
        }
        LaunchedEffect(casiAlFinal, lista.hayMas, lista.ordenes.size) {
            if (casiAlFinal && lista.hayMas && !lista.falloMas) lista.masResultados()
        }

        val eventoElegido = eventos.firstOrNull { it.id == f.eventoId }
        val claveFecha = claveDeFecha(f, ahora)
        val altoBajo = LocalConfiguration.current.screenHeightDp < 480
        // Con el teléfono bajito el bloque fijo se come casi un tercio de la pantalla: ahí se va con la lista.
        val buscadorFijo = BuscadorFijo.sePuedeFijar(LocalConfiguration.current.screenHeightDp)

        Row(Modifier.fillMaxSize()) {
            Column(Modifier.weight(if (enPanel) 0.5f else 1f).fillMaxHeight()) {
                PullTodo(
                    refrescando = lista.refrescando,
                    alJalar = { scope.launch { lista.cargar(conIndicador = true) } },
                    modifier = Modifier.weight(1f).fillMaxWidth(),
                ) {
                    LazyColumn(
                        state = estadoLista,
                        modifier = Modifier.fillMaxSize().v4OrillasDeLista(estadoLista),
                        contentPadding = PaddingValues(top = 8.dp, bottom = 28.dp),
                        verticalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        item(key = "barra") {
                            Box(margen) { if (cabecera != null) cabecera() else V4AdminCabecera("Ventas") }
                        }
                        val buscador: @Composable () -> Unit = {
                            Column(Modifier.fillMaxWidth().v4FondoDeModulo(c.bg)) {
                                V4CampoBusqueda(
                                    valor = lista.texto,
                                    onCambio = { lista.texto = it },
                                    pista = "Folio, nombre o correo",
                                    modifier = margen,
                                    enfoque = enfoque,
                                    onBuscar = { foco.clearFocus() },
                                )
                                Spacer(Modifier.height(4.dp))
                                V4FilaDeFiltros {
                                    item {
                                        V4ChipFiltro(
                                            f.estado?.let { etiquetaCortaEstadoOrden(it) } ?: "Estado",
                                            activo = f.estado != null, onClick = { hoja = HojaDeFiltro.ESTADO }, desplegable = true,
                                        )
                                    }
                                    item {
                                        V4ChipFiltro(
                                            f.canal?.let { etiquetaCanal(it) } ?: "Canal",
                                            activo = f.canal != null, onClick = { hoja = HojaDeFiltro.CANAL }, desplegable = true,
                                        )
                                    }
                                    item {
                                        V4ChipFiltro(
                                            f.eventoId?.let { eventoElegido?.titulo?.take(22) ?: "Un evento" } ?: "Evento",
                                            activo = f.eventoId != null, onClick = { hoja = HojaDeFiltro.EVENTO }, desplegable = true,
                                        )
                                    }
                                    item {
                                        V4ChipFiltro(
                                            if (f.desdeMs != null || f.hastaMs != null) etiquetaDeFecha(claveFecha).let { if (it == "Fecha") "Fechas" else it } else "Fecha",
                                            activo = f.desdeMs != null || f.hastaMs != null, onClick = { hoja = HojaDeFiltro.FECHA }, desplegable = true,
                                        )
                                    }
                                    if (f.zonaId != null) {
                                        item {
                                            V4ChipFiltro("Zona: ${lista.zonaNombre ?: "elegida"}", activo = true, onClick = { lista.aplicar(f.copy(zonaId = null)) })
                                        }
                                    }
                                    if (f.hayFiltros) {
                                        item { V4ChipFiltro("Quitar filtros", activo = false, onClick = { lista.quitarFiltros() }) }
                                    }
                                }
                                // Un degradado corto: el texto de la lista se desvanece al pasar bajo el buscador en vez de cortarse.
                                Box(
                                    Modifier.fillMaxWidth().height(10.dp)
                                        .background(Brush.verticalGradient(listOf(c.bg, c.bg.copy(alpha = 0f)))),
                                )
                            }
                        }
                        if (altoBajo || !buscadorFijo) item(key = "buscador") { buscador() } else stickyHeader(key = "buscador") { buscador() }
                        when (val e = lista.estado) {
                            EstadoOrdenes.Cargando -> items(6) {
                                V4Esqueleto(margen.fillMaxWidth().height(104.dp), V4Dim.RLg)
                            }
                            is EstadoOrdenes.Fallo -> item(key = "error") {
                                V4ErrorAdmin(e.error, { scope.launch { lista.cargar(conIndicador = true) } }, margen)
                            }
                            is EstadoOrdenes.Listo -> {
                                item(key = "titulo") {
                                    Column(margen, verticalArrangement = Arrangement.spacedBy(12.dp)) {
                                        e.aviso?.let { V4AvisoDeActualizacion(it, e.actualizadoMs) }
                                        if (lista.zonaSinFiltrar) {
                                            Text(
                                                "Todavía no se puede filtrar por zona: se ven las ventas de todo el evento.",
                                                color = c.tx2,
                                                style = V4Letra.Label,
                                            )
                                        }
                                        // Sin filas el «0 órdenes» repetía el mensaje de vacío de abajo.
                                        if (lista.ordenes.isNotEmpty()) {
                                            V4SeccionConCuenta(
                                                if (f.hayFiltros) cuantos(lista.ordenes.size, "venta", "ventas") + if (lista.hayMas) " o más" else "" else "Últimas ventas",
                                                null,
                                            )
                                        }
                                    }
                                }
                                if (lista.ordenes.isEmpty()) {
                                    item(key = "vacio") {
                                        val vacio = mensajeDeOrdenesVacias(f)
                                        V4Tarjeta(margen) {
                                            V4Estado(
                                                glifo = if (f.hayFiltros) V4Gl.Lupa else V4AdminGl.OrdenesLinea,
                                                titulo = vacio.first,
                                                detalle = vacio.second,
                                                boton = if (f.hayFiltros) textoParaQuitarFiltros(f) else null,
                                                onBoton = if (f.hayFiltros) ({ lista.quitarFiltros() }) else null,
                                            )
                                        }
                                    }
                                } else {
                                    items(lista.ordenes, key = { it.id }) { o ->
                                        V4TarjetaDeOrden(
                                            o, ahora, f.estado, margen,
                                            cartel = o.eventoId?.let { cartelPorEvento[it] },
                                            resaltada = enPanel && o.id == enPantalla?.id,
                                        ) { abierta = o }
                                    }
                                    if (lista.cargandoMas) {
                                        item(key = "cargando-mas") { V4Esqueleto(margen.fillMaxWidth().height(104.dp), V4Dim.RLg) }
                                    } else if (lista.falloMas) {
                                        item(key = "fallo-mas") {
                                            V4Boton(
                                                "No se pudo cargar más. Reintentar",
                                                { scope.launch { lista.masResultados() } },
                                                modifier = margen,
                                                estilo = V4EstiloBoton.Secundario,
                                            )
                                        }
                                    } else if (lista.hayMas) {
                                        item(key = "ver-mas") {
                                            V4Boton(
                                                "Ver más ventas",
                                                { scope.launch { lista.masResultados() } },
                                                modifier = margen,
                                                estilo = V4EstiloBoton.Secundario,
                                            )
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }

            if (enPanel) {
                Box(Modifier.width(1.dp).fillMaxHeight().background(c.line))
                Box(Modifier.weight(0.5f).fillMaxHeight()) {
                    val o = enPantalla
                    if (o != null) {
                        key(o.id) {
                            DetalleOrden(
                                orden = o,
                                admin = lista.api,
                                rol = rol,
                                alSinSesion = lista.alSinSesion,
                                alCambiar = { scope.launch { lista.cargar() } },
                                onCerrar = { abierta = null },
                                enPanel = true,
                            )
                        }
                    } else {
                        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                            // Mientras carga no se dice «sin órdenes»: el panel espera a la primera.
                            if (lista.estado != EstadoOrdenes.Cargando) {
                                V4Estado(
                                    glifo = V4AdminGl.OrdenesLinea,
                                    titulo = "Sin ventas que mostrar",
                                    detalle = "Cuando haya una venta en la lista, la primera se abre aquí con sus boletos y lo que puedes hacer con ella.",
                                )
                            }
                        }
                    }
                }
            }
        }

        when (hoja) {
            HojaDeFiltro.ESTADO -> V4HojaDeOpciones(
                titulo = "Estado de la orden",
                opciones = listOf(Triple("Todas", f.estado == null, "")) +
                    ESTADOS_DE_ORDEN.map { Triple(etiquetaCortaEstadoOrden(it), f.estado == it, it) },
                onElegir = { lista.aplicar(f.copy(estado = it.ifEmpty { null })) },
                onCerrar = { hoja = null },
            )
            HojaDeFiltro.CANAL -> V4HojaDeOpciones(
                titulo = "Canal de venta",
                opciones = listOf(Triple("Todos", f.canal == null, "")) +
                    listOf("WEB", "MOBILE", "TAQUILLA", "PROMOTER", "COURTESY").filter { it in CANALES_DE_ORDEN }
                        .map { Triple(etiquetaCanal(it), f.canal == it, it) },
                onElegir = { lista.aplicar(f.copy(canal = it.ifEmpty { null })) },
                onCerrar = { hoja = null },
            )
            HojaDeFiltro.FECHA -> V4HojaDeOpciones(
                titulo = "Fecha de la orden",
                opciones = listOf(
                    Triple("Cualquier fecha", f.desdeMs == null && f.hastaMs == null, ""),
                    Triple("Hoy", claveFecha == FECHA_HOY, FECHA_HOY),
                    Triple("Ayer", claveFecha == FECHA_AYER, FECHA_AYER),
                    Triple("Últimos 7 días", claveFecha == FECHA_7, FECHA_7),
                    Triple("Últimos 30 días", claveFecha == FECHA_30, FECHA_30),
                ),
                onElegir = { lista.aplicar(filtroDeFecha(it.ifEmpty { null }, System.currentTimeMillis(), lista.filtro)) },
                onCerrar = { hoja = null },
            )
            HojaDeFiltro.EVENTO -> V4HojaDeEventos(
                eventos = eventos,
                elegido = f.eventoId,
                onElegir = { id -> lista.aplicar(f.copy(eventoId = id, zonaId = if (id == f.eventoId) f.zonaId else null)) },
                onCerrar = { hoja = null },
            )
            null -> Unit
        }

        if (!enPanel) abierta?.let { o ->
            DetalleOrden(
                orden = o,
                admin = lista.api,
                rol = rol,
                alSinSesion = lista.alSinSesion,
                alCambiar = { scope.launch { lista.cargar() } },
                onCerrar = { abierta = null },
            )
        }
    }
}

/**
 * Una orden: el cartel de su evento (sin foto, las iniciales de quien compró), nombre y total, evento, canal con cuándo y cuántos boletos, y abajo
 * el folio con su estado. Con letra enorme se quita el avatar para que el texto tenga todo el ancho.
 */
@Composable
private fun V4TarjetaDeOrden(
    o: OrdenAdmin,
    ahora: Long,
    estadoYaFiltrado: String?,
    modifier: Modifier,
    cartel: String? = null,
    resaltada: Boolean = false,
    onClick: () -> Unit,
) {
    val c = LocalV4.current
    val letraGrande = LocalDensity.current.fontScale > 1.15f
    val letraEnorme = LocalDensity.current.fontScale > 1.3f
    val linea = v4LineaDeOrden(etiquetaCanal(o.canal), v4CuandoDeOrden(o.creada, ahora), textoBoletosDeOrden(o.boletos))
    V4Tarjeta(
        modifier.then(if (resaltada) Modifier.border(2.dp, c.ink, RoundedCornerShape(V4Dim.RLg)) else Modifier),
        onClick = onClick,
        etiquetaDeToque = "Abrir la orden ${o.folio}",
        relleno = PaddingValues(horizontal = 14.dp, vertical = 14.dp)) {
        Row(verticalAlignment = Alignment.Top) {
            if (!letraEnorme) {
                if (!cartel.isNullOrBlank()) V4PosterConFecha(cartel, o.evento, null, ancho = 54.dp, alto = 72.dp)
                else V4AvatarIniciales(inicialesDe(o.comprador, o.correo.takeIf { !o.sinCorreoReal }), v4MatizDe(o.eventoId ?: o.evento), tam = 44.dp, modulo = "ordenes")
                Spacer(Modifier.width(12.dp))
            }
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                Row(verticalAlignment = Alignment.Top, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(o.titulo, color = c.tx, style = V4Letra.Strong, maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                    Text(v4Pesos(o.total), color = c.tx, style = V4Letra.CifraTexto, maxLines = 1)
                }
                if (o.evento.isNotBlank()) {
                    Text(o.evento, color = c.tx2, style = V4Letra.Label, maxLines = if (letraGrande) 3 else 1, overflow = TextOverflow.Ellipsis)
                }
                if (linea.isNotEmpty()) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        if (!o.canal.isNullOrBlank()) {
                            V4Icono(v4GlifoDeCanal(o.canal.orEmpty()), c.tx3, tam = 14.dp)
                            Spacer(Modifier.width(6.dp))
                        }
                        Text(
                            unirSinPartir(linea),
                            color = c.tx3,
                            style = V4Letra.Meta.copy(fontFeatureSettings = "tnum"),
                            maxLines = 3,
                        )
                    }
                }
                Spacer(Modifier.height(4.dp))
                // Todas las órdenes dicen su estado; con el filtro de estado puesto, el chip ya lo dice (salvo «dinero devuelto»,
                // que dice algo más que el filtro).
                val devuelta = o.devolucion != null
                val conEstado = devuelta || !BuscadorFijo.estadoRepetido(estadoYaFiltrado, o.estado)
                // La frase larga lleva su propio renglón: al lado dejaría el folio sin lugar.
                val estadoAparte = conEstado && (devuelta || o.estado == "PENDING_REFUND")
                if (estadoAparte) {
                    V4Insignia(etiquetaDeOrden(o.estado, o.devolucion), v4TonoDeOrden(o.estado, devuelta), lineas = 2)
                    Spacer(Modifier.height(4.dp))
                }
                o.devolucion?.let { d ->
                    Text(
                        fraseDevolucionDelPersonal(FormatoEquipo.pesos(d.monto, 2), FormatoEquipo.fechaHora24(d.fecha), d.por),
                        color = c.tx2,
                        style = V4Letra.Meta,
                    )
                    Spacer(Modifier.height(4.dp))
                }
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    TextoQueSeEncoge(o.folio, V4Letra.Mono, c.tx3, Modifier.weight(1f))
                    // Un correo de relleno de taquilla no es de nadie: se marca para que no se intente escribirle.
                    if (o.sinCorreoReal) V4Insignia("Sin correo", V4Tono.Neutro)
                    if (conEstado && !estadoAparte) V4Insignia(etiquetaEstadoOrden(o.estado), v4TonoDeOrden(o.estado))
                }
            }
        }
    }
}

/** Hoja para elegir una opción entre pocas (estado, canal, fecha): título, filas de 56 dp y la elegida con su palomita. */
@Composable
internal fun V4HojaDeOpciones(
    titulo: String,
    /** (texto, elegida, clave). */
    opciones: List<Triple<String, Boolean, String>>,
    onElegir: (String) -> Unit,
    onCerrar: () -> Unit,
) {
    V4HojaModal(onCerrar = onCerrar) {
        Text(titulo, color = LocalV4.current.tx, style = V4Letra.Section, modifier = Modifier.padding(top = 4.dp, bottom = 8.dp))
        opciones.forEach { (texto, elegida, clave) -> FilaDeOpcion(texto, null, elegida) { onElegir(clave); onCerrar() } }
    }
}

/** Los eventos para filtrar: una lista que sí hace scroll (hay decenas) con «Todos los eventos» arriba. */
@Composable
private fun V4HojaDeEventos(eventos: List<EventoLista>, elegido: String?, onElegir: (String?) -> Unit, onCerrar: () -> Unit) {
    V4HojaModal(onCerrar = onCerrar) {
        Text("Evento", color = LocalV4.current.tx, style = V4Letra.Section, modifier = Modifier.padding(top = 4.dp, bottom = 8.dp))
        LazyColumn(Modifier.fillMaxWidth().weight(1f, fill = false)) {
            item { FilaDeOpcion("Todos los eventos", null, elegido == null) { onElegir(null); onCerrar() } }
            items(eventos, key = { it.id }) { ev ->
                FilaDeOpcion(ev.titulo, AdminFechaZona.fechaConNota(ev.empieza, ev.zona).ifBlank { null }, elegido == ev.id) { onElegir(ev.id); onCerrar() }
            }
        }
    }
}

@Composable
private fun FilaDeOpcion(titulo: String, detalle: String?, elegida: Boolean, onClick: () -> Unit) {
    val c = LocalV4.current
    Row(
        Modifier
            .fillMaxWidth()
            .heightIn(min = 56.dp)
            .semantics { selected = elegida }
            .clickable(role = Role.RadioButton, onClick = onClick)
            .padding(vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f)) {
            Text(titulo, color = c.tx, style = if (elegida) V4Letra.Strong else V4Letra.Body, maxLines = 2, overflow = TextOverflow.Ellipsis)
            if (detalle != null) Text(detalle, color = c.tx3, style = V4Letra.Meta, maxLines = 1)
        }
        if (elegida) {
            Spacer(Modifier.width(12.dp))
            V4Icono(V4Gl.Check, c.tx, tam = 22.dp, descripcion = "Elegida")
        }
    }
}
