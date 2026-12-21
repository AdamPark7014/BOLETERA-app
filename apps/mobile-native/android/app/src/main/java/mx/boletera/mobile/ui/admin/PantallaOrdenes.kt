package mx.boletera.mobile.ui.admin

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.TouchApp
import androidx.compose.material.icons.automirrored.outlined.ReceiptLong
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material.icons.outlined.SearchOff
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import mx.boletera.mobile.data.AdminApi
import mx.boletera.mobile.data.CANALES_DE_ORDEN
import mx.boletera.mobile.data.ESTADOS_DE_ORDEN
import mx.boletera.mobile.data.ErrorEquipo
import mx.boletera.mobile.data.EventoLista
import mx.boletera.mobile.data.FiltroOrdenes
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.OrdenAdmin
import mx.boletera.mobile.ui.comun.inicialesDe
import mx.boletera.mobile.data.clasificarError
import mx.boletera.mobile.data.etiquetaCanal
import mx.boletera.mobile.data.etiquetaEstadoOrden
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.comun.Alto
import mx.boletera.mobile.ui.comun.BotonBT
import mx.boletera.mobile.ui.comun.CampoBT
import mx.boletera.mobile.ui.comun.EleccionBT
import mx.boletera.mobile.ui.comun.EstiloBoton
import mx.boletera.mobile.ui.comun.HojaBT
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.OpcionHoja
import mx.boletera.mobile.ui.comun.Radio
import mx.boletera.mobile.ui.comun.TopBarBT

internal val AzulOrdenes = Color(0xFF1F7FD1)

/** Lo que enseña la lista de órdenes. */
internal sealed interface EstadoOrdenes {
    data object Cargando : EstadoOrdenes

    /** `aviso` != null: el último intento falló y se dejan las órdenes de antes. */
    data class Listo(val aviso: ErrorEquipo? = null, val actualizadoMs: Long = 0L) : EstadoOrdenes

    data class Fallo(val error: ErrorEquipo) : EstadoOrdenes
}

private const val FECHA_HOY = "hoy"
private const val FECHA_AYER = "ayer"
private const val FECHA_7 = "7"
private const val FECHA_30 = "30"

/** Un filtro de fecha de la lista: de las 00:00 de México de hace `dias` días hasta hoy (o solo ese día). */
internal fun filtroDeFecha(clave: String?, ahora: Long, base: FiltroOrdenes): FiltroOrdenes = when (clave) {
    FECHA_HOY -> base.copy(desdeMs = FormatoEquipo.inicioDelDiaMxMs(ahora), hastaMs = null)
    FECHA_AYER -> base.copy(
        desdeMs = FormatoEquipo.inicioDelDiaMxMs(ahora, 1),
        hastaMs = FormatoEquipo.inicioDelDiaMxMs(ahora) - 1,
    )
    FECHA_7 -> base.copy(desdeMs = FormatoEquipo.inicioDelDiaMxMs(ahora, 6), hastaMs = null)
    FECHA_30 -> base.copy(desdeMs = FormatoEquipo.inicioDelDiaMxMs(ahora, 29), hastaMs = null)
    else -> base.copy(desdeMs = null, hastaMs = null)
}

/** Qué opción de fecha es el filtro actual; null si no es ninguna de las cuatro. */
internal fun claveDeFecha(f: FiltroOrdenes, ahora: Long): String? {
    if (f.desdeMs == null && f.hastaMs == null) return null
    return listOf(FECHA_HOY, FECHA_AYER, FECHA_7, FECHA_30).firstOrNull {
        val e = filtroDeFecha(it, ahora, FiltroOrdenes())
        e.desdeMs == f.desdeMs && e.hastaMs == f.hastaMs
    }
}

private fun etiquetaDeFecha(clave: String?): String = when (clave) {
    FECHA_HOY -> "Hoy"
    FECHA_AYER -> "Ayer"
    FECHA_7 -> "Últimos 7 días"
    FECHA_30 -> "Últimos 30 días"
    else -> "Fecha"
}

/**
 * La lista de órdenes con sus filtros. Vive arriba de la pestaña: al cambiar de pantalla y volver, el texto, los
 * filtros y lo cargado siguen ahí. Un servidor al día filtra y pagina; si no, el teléfono filtra lo que llegó.
 */
@Stable
internal class ListaOrdenes(
    internal val api: AdminApi,
    internal val alSinSesion: () -> Unit,
) {
    var filtro: FiltroOrdenes by mutableStateOf(FiltroOrdenes())
        private set

    /** Lo escrito en el campo (el filtro lo toma medio segundo después de dejar de teclear). */
    var texto: String by mutableStateOf("")

    /** Nombre de la zona del filtro, para el chip («Platino 108»). */
    var zonaNombre: String? by mutableStateOf(null)
        private set

    var ordenes: List<OrdenAdmin> by mutableStateOf(emptyList())
        private set
    var estado: EstadoOrdenes by mutableStateOf(EstadoOrdenes.Cargando)
        private set
    var hayMas: Boolean by mutableStateOf(false)
        private set
    var cargandoMas: Boolean by mutableStateOf(false)
        private set
    var falloMas: Boolean by mutableStateOf(false)
        private set
    var refrescando: Boolean by mutableStateOf(false)
        private set

    /** Verdadero si se pidió una zona y el servidor no la filtró: se enseñan las órdenes de todo el evento. */
    var zonaSinFiltrar: Boolean by mutableStateOf(false)
        private set

    /** Cada vez que sube, la pantalla pone el cursor en el campo de búsqueda. */
    var pedidoDeEnfoque: Int by mutableIntStateOf(0)
        private set

    private var siguiente: String? = null
    private var generacion = 0
    private var filtroCargado: FiltroOrdenes? = null

    fun pedirEnfoque() {
        pedidoDeEnfoque++
    }

    /** Abre la lista con otro filtro (desde Hoy o desde un evento). */
    fun abrirCon(nuevo: FiltroOrdenes, zona: String? = null) {
        texto = nuevo.texto
        zonaNombre = zona
        aplicar(nuevo)
    }

    fun aplicar(nuevo: FiltroOrdenes) {
        if (nuevo == filtro) return
        filtro = nuevo
        if (nuevo.zonaId == null) zonaNombre = null
    }

    fun quitarFiltros() {
        texto = ""
        zonaNombre = null
        aplicar(FiltroOrdenes())
    }

    suspend fun cargar(conIndicador: Boolean = false) {
        val gen = ++generacion
        val f = filtro
        val previo = estado
        val mismoFiltro = filtroCargado == f
        if (conIndicador) refrescando = true
        if (!(previo is EstadoOrdenes.Listo && mismoFiltro)) {
            estado = EstadoOrdenes.Cargando
            ordenes = emptyList()
            hayMas = false
        }
        try {
            val p = api.ordenes(f)
            if (gen != generacion) return
            ordenes = p.ordenes
            siguiente = p.siguiente
            hayMas = p.hayMas
            falloMas = false
            zonaSinFiltrar = f.zonaId != null && "zona" !in p.aplicados
            filtroCargado = f
            estado = EstadoOrdenes.Listo(null, System.currentTimeMillis())
        } catch (e: CancellationException) {
            throw e
        } catch (e: Throwable) {
            if (gen != generacion) return
            val error = clasificarError(e)
            if (error is ErrorEquipo.SinSesion) alSinSesion()
            estado = if (previo is EstadoOrdenes.Listo && mismoFiltro) {
                previo.copy(aviso = error)
            } else {
                EstadoOrdenes.Fallo(error)
            }
        } finally {
            if (gen == generacion) refrescando = false
        }
    }

    /** La siguiente página, sin repetir las que ya están. */
    suspend fun masResultados() {
        val cursor = siguiente ?: return
        if (!hayMas || cargandoMas) return
        val f = filtro
        val gen = generacion
        cargandoMas = true
        falloMas = false
        try {
            val p = api.ordenes(f, cursor)
            if (gen != generacion) return
            val vistos = ordenes.mapTo(HashSet()) { it.id }
            ordenes = ordenes + p.ordenes.filter { it.id !in vistos }
            siguiente = p.siguiente
            hayMas = p.hayMas
        } catch (e: CancellationException) {
            throw e
        } catch (e: Throwable) {
            if (clasificarError(e) is ErrorEquipo.SinSesion) alSinSesion()
            if (gen == generacion) falloMas = true
        } finally {
            cargandoMas = false
        }
    }
}

private enum class Hoja { ESTADO, CANAL, EVENTO, FECHA }

/**
 * Órdenes: abre con «Últimas órdenes», sin pedir que escribas nada. Arriba el buscador (folio, nombre o
 * correo) y los filtros (estado, canal, evento, fecha). Cada orden se abre con su detalle y sus acciones.
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
internal fun OrdenesPantalla(
    lista: ListaOrdenes,
    eventos: List<EventoLista>,
    rol: String?,
    /** Tableta: la lista a la izquierda y la orden elegida como panel a la derecha (capataz r3, A3-G2). */
    enPanel: Boolean = false,
    /** El encabezado de la pestaña (título y secciones Órdenes · Reembolsos · Compradores); null = solo el título «Órdenes». */
    cabecera: (@Composable () -> Unit)? = null,
) {
    val piel = LocalPiel.current
    val scope = rememberCoroutineScope()
    val foco = LocalFocusManager.current
    val enfoque = remember { FocusRequester() }
    val estadoLista = rememberLazyListState()
    var hoja by rememberSaveable { mutableStateOf<Hoja?>(null) }
    var abierta by remember { mutableStateOf<OrdenAdmin?>(null) }
    val ahora = System.currentTimeMillis()
    val f = lista.filtro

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
    // Los cuatro filtros no caben en una fila de teléfono (el último, «Fecha», salía cortado): pasan a un segundo renglón. Con
    // dos renglones el bloque fijo se come casi un tercio de una pantalla chica: ahí se va con la lista (BuscadorFijo).
    val buscadorFijo = BuscadorFijo.sePuedeFijar(LocalConfiguration.current.screenHeightDp)

    Row(Modifier.fillMaxSize().background(piel.fondo)) {
    Column(Modifier.weight(if (enPanel) 0.5f else 1f).fillMaxHeight()) {
        PullTodo(
            refrescando = lista.refrescando,
            alJalar = { scope.launch { lista.cargar(conIndicador = true) } },
            modifier = Modifier.weight(1f).fillMaxWidth(),
        ) {
            LazyColumn(
                state = estadoLista,
                modifier = Modifier.fillMaxSize(),
                contentPadding = PaddingValues(start = Esp.Margen, end = Esp.Margen, bottom = Esp.S),
                verticalArrangement = Arrangement.spacedBy(Esp.S),
            ) {
                // El título se va con el desplazamiento; solo el buscador y los filtros se quedan fijos
                // (antes el encabezado completo comía el 28 % de la pantalla).
                item(key = "barra") { if (cabecera != null) cabecera() else TopBarBT("Órdenes", margen = 0.dp) }
                val buscador: @Composable () -> Unit = {
                    Column(Modifier.fillMaxWidth().background(piel.fondo)) {
                        Column(verticalArrangement = Arrangement.spacedBy(Esp.S)) {
                            CampoBT(
                                valor = lista.texto,
                                onCambio = { lista.texto = it },
                                etiqueta = "Folio, nombre o correo",
                                teclado = KeyboardOptions(imeAction = ImeAction.Search),
                                acciones = KeyboardActions(onSearch = { foco.clearFocus() }),
                                enfoque = enfoque,
                                iconoInicial = Icons.Outlined.Search,
                            )
                            FilaDeChips(envolver = true) {
                                ChipFiltro(
                                    f.estado?.let { etiquetaEstadoOrden(it) } ?: "Estado",
                                    activo = f.estado != null, onClick = { hoja = Hoja.ESTADO }, desplegable = true,
                                )
                                ChipFiltro(
                                    f.canal?.let { etiquetaCanal(it) } ?: "Canal",
                                    activo = f.canal != null, onClick = { hoja = Hoja.CANAL }, desplegable = true,
                                )
                                ChipFiltro(
                                    f.eventoId?.let { eventoElegido?.titulo?.take(22) ?: "Un evento" } ?: "Evento",
                                    activo = f.eventoId != null, onClick = { hoja = Hoja.EVENTO }, desplegable = true,
                                )
                                ChipFiltro(
                                    if (f.desdeMs != null || f.hastaMs != null) etiquetaDeFecha(claveFecha).let { if (it == "Fecha") "Fechas" else it } else "Fecha",
                                    activo = f.desdeMs != null || f.hastaMs != null, onClick = { hoja = Hoja.FECHA }, desplegable = true,
                                )
                                if (f.zonaId != null) {
                                    ChipFiltro(
                                        "Zona: ${lista.zonaNombre ?: "elegida"}",
                                        activo = true,
                                        onClick = { lista.aplicar(f.copy(zonaId = null)) },
                                    )
                                }
                                if (f.hayFiltros) {
                                    ChipFiltro("Quitar filtros", activo = false, onClick = { lista.quitarFiltros() })
                                }
                            }
                        }
                        // Un degradado corto: el texto de la lista se desvanece al pasar bajo el buscador en vez de cortarse.
                        Box(
                            Modifier.fillMaxWidth().height(Esp.S)
                                .background(Brush.verticalGradient(listOf(piel.fondo, piel.fondo.copy(alpha = 0f)))),
                        )
                    }
                }
                // Teléfono acostado: buscador y filtros se van con la lista; fijos ocupaban ~55 % del alto y dejaban ver una sola
                // tarjeta (ADM-A4-08). En vertical y en tableta se quedan fijos.
                if (altoBajo || !buscadorFijo) item(key = "buscador") { buscador() } else stickyHeader(key = "buscador") { buscador() }
                when (val e = lista.estado) {
                    EstadoOrdenes.Cargando -> items(6) {
                        Esqueleto(Modifier.fillMaxWidth().height(88.dp), RoundedCornerShape(Radio.Tarjeta))
                    }
                    is EstadoOrdenes.Fallo -> item {
                        EstadoError(e.error, alReintentar = { scope.launch { lista.cargar(conIndicador = true) } })
                    }
                    is EstadoOrdenes.Listo -> {
                        item(key = "titulo") {
                            Column(verticalArrangement = Arrangement.spacedBy(Esp.S)) {
                                e.aviso?.let { AvisoDeActualizacion(it, e.actualizadoMs) }
                                if (lista.zonaSinFiltrar) {
                                    Texto(
                                        "Todavía no se puede filtrar por zona: se ven las órdenes de todo el evento.",
                                        tam = 14.sp,
                                        color = piel.tintaSuave,
                                    )
                                }
                                // Sin filas el «0 órdenes» repetía el mensaje de vacío de abajo (A6-ADM-18).
                                if (lista.ordenes.isNotEmpty()) {
                                    TituloSeccion(if (f.hayFiltros) cuantos(lista.ordenes.size, "orden", "órdenes") + if (lista.hayMas) " o más" else "" else "Últimas órdenes")
                                }
                            }
                        }
                        if (lista.ordenes.isEmpty()) {
                            item(key = "vacio") {
                                val vacio = mensajeDeOrdenesVacias(f)
                                Carta {
                                    EstadoVacio(
                                        icono = if (f.hayFiltros) Icons.Outlined.SearchOff else Icons.AutoMirrored.Outlined.ReceiptLong,
                                        titulo = vacio.first,
                                        frase = vacio.second,
                                        color = AzulOrdenes,
                                        acciones = if (f.hayFiltros) {
                                            { BotonBT(textoParaQuitarFiltros(f), { lista.quitarFiltros() }, anchoCompleto = false) }
                                        } else null,
                                    )
                                }
                            }
                        } else {
                            items(lista.ordenes, key = { it.id }) { o ->
                                FilaOrden(o, estadoYaFiltrado = f.estado) { abierta = o }
                            }
                            if (lista.cargandoMas) {
                                item(key = "cargando-mas") {
                                    Esqueleto(Modifier.fillMaxWidth().height(88.dp), RoundedCornerShape(Radio.Tarjeta))
                                }
                            } else if (lista.falloMas) {
                                item(key = "fallo-mas") {
                                    BotonBT(
                                        "No se pudo cargar más. Reintentar",
                                        { scope.launch { lista.masResultados() } },
                                        estilo = EstiloBoton.Secundario,
                                    )
                                }
                            } else if (lista.hayMas) {
                                item(key = "ver-mas") {
                                    BotonBT("Ver más órdenes", { scope.launch { lista.masResultados() } }, estilo = EstiloBoton.Secundario)
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    if (enPanel) {
        Box(Modifier.width(1.dp).fillMaxHeight().background(piel.borde))
        Box(Modifier.weight(0.5f).fillMaxHeight()) {
            val o = abierta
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
                    EstadoVacio(
                        icono = Icons.Outlined.TouchApp,
                        titulo = "Elige una orden",
                        frase = "Toca una de la lista para ver a quién se vendió, qué boletos lleva y qué puedes hacer con ella.",
                        color = piel.tinta,
                    )
                }
            }
        }
    }
    }

    when (hoja) {
        Hoja.ESTADO -> EleccionBT(
            titulo = "Estado de la orden",
            opciones = listOf(OpcionHoja("Todas", elegida = f.estado == null, clave = "")) +
                ESTADOS_DE_ORDEN.map { OpcionHoja(etiquetaEstadoOrden(it), elegida = f.estado == it, clave = it) },
            onElegir = { lista.aplicar(f.copy(estado = it.clave.ifEmpty { null })) },
            onCerrar = { hoja = null },
        )
        Hoja.CANAL -> EleccionBT(
            titulo = "Canal de venta",
            opciones = listOf(OpcionHoja("Todos", elegida = f.canal == null, clave = "")) +
                listOf("WEB", "MOBILE", "TAQUILLA", "PROMOTER", "COURTESY").filter { it in CANALES_DE_ORDEN }
                    .map { OpcionHoja(etiquetaCanal(it), elegida = f.canal == it, clave = it) },
            onElegir = { lista.aplicar(f.copy(canal = it.clave.ifEmpty { null })) },
            onCerrar = { hoja = null },
        )
        Hoja.FECHA -> EleccionBT(
            titulo = "Fecha de la orden",
            opciones = listOf(
                OpcionHoja("Cualquier fecha", elegida = f.desdeMs == null && f.hastaMs == null, clave = ""),
                OpcionHoja("Hoy", elegida = claveFecha == FECHA_HOY, clave = FECHA_HOY),
                OpcionHoja("Ayer", elegida = claveFecha == FECHA_AYER, clave = FECHA_AYER),
                OpcionHoja("Últimos 7 días", elegida = claveFecha == FECHA_7, clave = FECHA_7),
                OpcionHoja("Últimos 30 días", elegida = claveFecha == FECHA_30, clave = FECHA_30),
            ),
            onElegir = { lista.aplicar(filtroDeFecha(it.clave.ifEmpty { null }, System.currentTimeMillis(), lista.filtro)) },
            onCerrar = { hoja = null },
        )
        Hoja.EVENTO -> HojaDeEventos(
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

/** Lo que dice la lista cuando no hay órdenes: nunca culpa a «los filtros» cuando lo que no apareció fue un texto. */
/** «Borrar búsqueda» cuando lo único aplicado es el texto; «Quitar filtros» si hay algún filtro (ADM-A4-15). */
internal fun textoParaQuitarFiltros(f: FiltroOrdenes): String =
    if (f.texto.isNotBlank() && f.copy(texto = "").hayFiltros.not()) "Borrar búsqueda" else "Quitar filtros"

internal fun mensajeDeOrdenesVacias(f: FiltroOrdenes): Pair<String, String> {
    if (!f.hayFiltros) return "Todavía no hay órdenes" to "Cuando alguien compre, su orden aparecerá aquí."
    val texto = f.texto.trim()
    if (texto.isNotEmpty()) {
        val otros = f.estado != null || f.canal != null || f.eventoId != null || f.zonaId != null
        val conFecha = f.desdeMs != null || f.hastaMs != null
        val frase = when {
            otros -> "Buscamos ese texto en folio, correo y nombre. Prueba con otra palabra o quita alguno de los filtros."
            conFecha -> "Buscamos ese texto en folio, correo y nombre. Revisa cómo está escrito o cambia la fecha."
            else -> "Buscamos ese texto en folio y correo, y en el nombre de los últimos 90 días. Revisa cómo está escrito."
        }
        return "Nada con «$texto»" to frase
    }
    return "No hay órdenes así" to "Con esos filtros no apareció nada. Prueba quitando alguno."
}

/** «2 boletos»; null cuando la orden no trae partidas (órdenes sembradas o importadas): no se dice «0 boletos» de una orden cobrada. */
internal fun textoBoletosDeOrden(boletos: Int): String? = if (boletos > 0) FormatoEquipo.boletos(boletos) else null

/** Una orden: quién, de qué evento, cuándo y por dónde compró, folio y su estado. */
@Composable
private fun FilaOrden(o: OrdenAdmin, estadoYaFiltrado: String? = null, onClick: () -> Unit) {
    val piel = LocalPiel.current
    val forma = RoundedCornerShape(Radio.Tarjeta)
    val letraGrande = LocalDensity.current.fontScale > LETRA_GRANDE
    val cuando = listOf(
        FormatoEquipo.fechaHora(o.creada),
        etiquetaCanal(o.canal),
        textoBoletosDeOrden(o.boletos).orEmpty(),
    ).filter { it.isNotBlank() }
    Row(
        Modifier
            .fillMaxWidth()
            .background(piel.superficie, forma)
            .border(1.dp, piel.borde, forma)
            .clip(forma)
            .clickable(role = Role.Button, onClick = onClick)
            .heightIn(min = 88.dp)
            .padding(horizontal = Esp.M, vertical = Esp.S + 4.dp),
        verticalAlignment = Alignment.Top,
    ) {
        // Las iniciales de quien compró: la lista se reconoce a golpe de vista sin leer cada renglón.
        if (!letraGrande) {
            Box(
                Modifier.size(40.dp).background(AzulOrdenes.copy(alpha = 0.14f), CircleShape),
                contentAlignment = Alignment.Center,
            ) {
                Cifra(inicialesDe(o.comprador, o.correo.takeIf { !o.sinCorreoReal }), 16.sp, colorDeTextoSobreTinte(AzulOrdenes, piel.oscura))
            }
            Spacer(Modifier.width(Esp.S + 4.dp))
        }
        // Renglones enteros: ninguno comparte fila con otro que le quite espacio, ni con la letra grande.
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(Esp.Mini)) {
            Row(verticalAlignment = Alignment.Top, horizontalArrangement = Arrangement.spacedBy(Esp.S)) {
                Texto(o.titulo, peso = FontWeight.SemiBold, maxLineas = 2, modifier = Modifier.weight(1f))
                Texto(FormatoEquipo.pesos(o.total), peso = FontWeight.Bold, tabular = true, maxLineas = 1)
            }
            if (o.evento.isNotBlank()) Texto(o.evento, tam = 14.sp, color = piel.tintaSuave, maxLineas = if (letraGrande) 3 else 1)
            if (cuando.isNotEmpty()) {
                Texto(unirSinPartir(cuando.flatMap { it.split(" · ") }), tam = 14.sp, color = piel.tintaSuave, maxLineas = 3, tabular = true)
            }
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Esp.S)) {
                Texto(o.folio, tam = 13.sp, color = piel.tintaSuave, maxLineas = 2, tabular = true, modifier = Modifier.weight(1f))
                // Un correo de relleno de taquilla no es de nadie: se marca para que no se intente escribirle (ola 3, syntheticEmail).
                if (o.sinCorreoReal) Etiquetita("Sin correo", piel.tintaSuave)
                // Todas las órdenes dicen su estado, no solo las que no están completadas: se distinguen a simple vista.
                // Con el filtro de estado puesto, el chip ya lo dice: repetirlo en cada renglón era ruido (chip, título y etiqueta).
                if (!BuscadorFijo.estadoRepetido(estadoYaFiltrado, o.estado)) {
                    Etiquetita(etiquetaEstadoOrden(o.estado), colorDeEstadoOrden(o.estado))
                }
            }
        }
    }
}

/** Reglas del bloque de búsqueda y filtros de Órdenes (puras, para probarlas sin pantalla). */
internal object BuscadorFijo {
    /** Alto mínimo (dp) para que el bloque de dos renglones se quede fijo arriba; más bajo se desplaza con la lista. */
    const val ALTO_MINIMO_DP = 700

    fun sePuedeFijar(altoDp: Int): Boolean = altoDp >= ALTO_MINIMO_DP

    /** El renglón no repite el estado cuando el filtro ya lo fija (mismo estado, sin importar mayúsculas). */
    fun estadoRepetido(filtrado: String?, deLaOrden: String): Boolean =
        !filtrado.isNullOrBlank() && filtrado.equals(deLaOrden, ignoreCase = true)
}

@Composable
internal fun colorDeEstadoOrden(estado: String): Color {
    val piel = LocalPiel.current
    return when (estado) {
        "COMPLETED" -> piel.exito
        "PENDING", "PENDING_REFUND", "PARTIALLY_REFUNDED" -> piel.aviso
        "FAILED", "CANCELLED" -> piel.peligro
        else -> piel.tintaSuave
    }
}

/** Los eventos para filtrar: una lista que sí hace scroll (hay decenas) con «Todos los eventos» arriba. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun HojaDeEventos(
    eventos: List<EventoLista>,
    elegido: String?,
    onElegir: (String?) -> Unit,
    onCerrar: () -> Unit,
) {
    val estado = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    val alcance = rememberCoroutineScope()
    fun elegir(id: String?) {
        alcance.launch { estado.hide() }.invokeOnCompletion { onElegir(id) }
    }
    HojaBT(onCerrar = onCerrar, estado = estado) {
        Texto(
            "Evento",
            tam = 20.sp,
            peso = FontWeight.SemiBold,
            modifier = Modifier.padding(horizontal = Esp.Margen).padding(bottom = Esp.S),
        )
        LazyColumn(Modifier.fillMaxWidth().weight(1f, fill = false), contentPadding = PaddingValues(bottom = Esp.L)) {
            item {
                FilaHoja("Todos los eventos", null, elegido == null) { elegir(null) }
            }
            items(eventos, key = { it.id }) { ev ->
                FilaHoja(ev.titulo, FormatoEquipo.fechaEvento(ev.empieza).ifBlank { null }, elegido == ev.id) { elegir(ev.id) }
            }
        }
    }
}

@Composable
private fun FilaHoja(titulo: String, detalle: String?, elegida: Boolean, onClick: () -> Unit) {
    val piel = LocalPiel.current
    Row(
        Modifier
            .fillMaxWidth()
            .heightIn(min = Alto.Fila)
            .clickable(role = Role.RadioButton, onClick = onClick)
            .padding(horizontal = Esp.Margen, vertical = Esp.S),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f)) {
            Texto(titulo, maxLineas = 2, peso = if (elegida) FontWeight.Bold else FontWeight.Normal)
            if (detalle != null) Texto(detalle, tam = 14.sp, color = piel.tintaSuave, maxLineas = 1)
        }
        if (elegida) Texto("✓", color = piel.acento, peso = FontWeight.Bold)
    }
}
