package mx.boletera.mobile.ui.admin

import android.content.Context
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material3.Scaffold
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import mx.boletera.mobile.BuildConfig
import mx.boletera.mobile.data.AdminApi
import mx.boletera.mobile.data.DestinoDeOrganizacion
import mx.boletera.mobile.data.ApiClient
import mx.boletera.mobile.data.AvisoDeFallas
import mx.boletera.mobile.data.EstadoSimulado
import mx.boletera.mobile.data.EventoLista
import mx.boletera.mobile.data.FiltroOrdenes
import mx.boletera.mobile.data.Perfil
import mx.boletera.mobile.data.PestanaAdmin
import mx.boletera.mobile.data.SeccionDeOrdenes
import mx.boletera.mobile.data.SessionStore
import mx.boletera.mobile.data.leerEstadoSimulado
import mx.boletera.mobile.data.nombreDeRol
import mx.boletera.mobile.data.puedeAdministrarEventos
import mx.boletera.mobile.data.pestanasDeAdmin
import mx.boletera.mobile.data.puedeElegirOrganizacion
import mx.boletera.mobile.data.puedeVerCalendario
import mx.boletera.mobile.data.puedeVerEquipo
import mx.boletera.mobile.data.puedeVerEventosAdmin
import mx.boletera.mobile.data.destinosDeOrganizacion
import mx.boletera.mobile.data.puedeVerLiquidaciones
import mx.boletera.mobile.data.puedeVerRecintos
import mx.boletera.mobile.data.puedeFacturar
import mx.boletera.mobile.data.puedeVerCajas
import mx.boletera.mobile.data.puedeVerCobros
import mx.boletera.mobile.data.puedeVerPagos
import mx.boletera.mobile.data.modulosDe
import mx.boletera.mobile.data.puedeVerFacturacion
import mx.boletera.mobile.data.puedeVerReportes
import mx.boletera.mobile.data.tieneDecisiones
import mx.boletera.mobile.data.seccionesDeOrdenes
import mx.boletera.mobile.data.perfilesDisponibles
import mx.boletera.mobile.data.separarProximos
import mx.boletera.mobile.ui.admin.organizacion.OrganizacionEnAdmin
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.LocalElegirPerfil
import mx.boletera.mobile.ui.PerfilEquipoScreen
import mx.boletera.mobile.ui.TemaDePerfil
import mx.boletera.mobile.ui.admin.eventos.CrearEventoPantalla
import mx.boletera.mobile.ui.admin.eventos.EditarEventoPantalla
import mx.boletera.mobile.ui.admin.eventos.SeccionDeEdicion
import mx.boletera.mobile.ui.v4.v4FondoDeModulo
import mx.boletera.mobile.ui.v4.V4EnModulo
import mx.boletera.mobile.ui.v4.V4
import mx.boletera.mobile.ui.v4.MasV4
import mx.boletera.mobile.ui.v4.ModuloDeMas
import mx.boletera.mobile.ui.v4.V4BarraAdmin
import mx.boletera.mobile.ui.v4.V4BarraDeAdmin
import mx.boletera.mobile.ui.v4.V4AdminGl
import mx.boletera.mobile.ui.v4.V4CabeceraDeOrdenes
import mx.boletera.mobile.ui.v4.V4CajasPantalla
import mx.boletera.mobile.ui.v4.V4CobrosPantalla
import mx.boletera.mobile.ui.v4.V4MensajesPantalla
import mx.boletera.mobile.ui.v4.V4PagosPantalla
import mx.boletera.mobile.ui.v4.V4Estado
import mx.boletera.mobile.ui.v4.V4FacturacionPantalla
import mx.boletera.mobile.ui.v4.V4Paleta
import mx.boletera.mobile.ui.v4.V4Piel
import mx.boletera.mobile.ui.v4.V4RielDeAdmin
import mx.boletera.mobile.ui.v4.v4PestanaDeRuta
import mx.boletera.mobile.ui.v4.v4PestanasDeAdmin
import mx.boletera.mobile.ui.v4.v4RutaDePestana
import kotlinx.coroutines.launch
import java.io.File

private const val REFRESCO_MS = 30_000L

// Los números son los de `PestanaAdmin` (data): la barra solo enseña las pestañas que el rol puede abrir, en su orden.
private const val PESTANA_HOY = PestanaAdmin.HOY
private const val PESTANA_EVENTOS = PestanaAdmin.EVENTOS
private const val PESTANA_ORDENES = PestanaAdmin.ORDENES
private const val PESTANA_REPORTES = PestanaAdmin.REPORTES

// ───────────────────────── Tamaños de pantalla ─────────────────────────

/** Qué tan ancha es la ventana: decide dónde va la navegación y si lista y detalle van juntos. */
internal enum class ClaseDeAncho { COMPACTA, MEDIA, EXPANDIDA }

/** Desde cuántos dp se pasa de la barra de abajo al riel de la izquierda (tableta o teléfono acostado). */
internal const val ANCHO_RIEL_DP = 600

/** Desde cuántos dp caben lista y detalle uno al lado del otro. */
internal const val ANCHO_DOS_PANELES_DP = 840

/** El contenido de una pantalla de una sola columna no se estira más que esto: más ancho solo separa el dato de su cifra. */
internal const val ANCHO_MAXIMO_CONTENIDO_DP = 720

/** Desde cuántos dp de alto: un teléfono acostado (844 × 390) tiene ancho de sobra pero no alto para dos paneles. */
internal const val ALTO_DOS_PANELES_DP = 480

/** El ancho de Hoy en tableta horizontal (el `AnchoContenido` de las otras apps): ahí la tarjeta de ventas y «Por atender» van lado a lado. */
internal const val ANCHO_HOY_EXPANDIDO_DP = 1040

/** Ancho de la lista cuando va junto al detalle. */
internal const val ANCHO_LISTA_DP = 400

internal fun claseDeAncho(anchoDp: Int): ClaseDeAncho = when {
    anchoDp >= ANCHO_DOS_PANELES_DP -> ClaseDeAncho.EXPANDIDA
    anchoDp >= ANCHO_RIEL_DP -> ClaseDeAncho.MEDIA
    else -> ClaseDeAncho.COMPACTA
}

/** ¿Se enseña la lista de eventos con el detalle al lado? Solo en la pestaña Eventos y con ancho de sobra. */
internal fun usaDosPaneles(clase: ClaseDeAncho, pestana: Int, altoDp: Int): Boolean =
    clase == ClaseDeAncho.EXPANDIDA && pestana == PESTANA_EVENTOS && altoDp >= ALTO_DOS_PANELES_DP

/**
 * Ancho máximo de una pantalla de una columna: 560 dp en tableta vertical (la columna de lectura común, ADM-A4-09: a 630 dp las
 * barras de progreso quedaban muy largas y lejos de su cifra) y 720 dp acostado.
 */
internal fun anchoMaximoContenido(clase: ClaseDeAncho): Int =
    if (clase == ClaseDeAncho.MEDIA) mx.boletera.mobile.ui.comun.ReglasVentana.COLUMNA_LECTURA_DP else ANCHO_MAXIMO_CONTENIDO_DP

/** Pone el contenido centrado y con un ancho máximo: en una tableta no queda una sola columna de 1,400 px. */
@Composable
private fun Centrado(modifier: Modifier = Modifier, maximoDp: Int? = null, contenido: @Composable () -> Unit) {
    val clase = claseDeAncho(LocalConfiguration.current.screenWidthDp)
    Box(modifier.fillMaxSize(), contentAlignment = Alignment.TopCenter) {
        Box(Modifier.widthIn(max = (maximoDp ?: anchoMaximoContenido(clase)).dp).fillMaxSize()) { contenido() }
    }
}

/**
 * Solo en la versión de depuración: lee `simular-estado.txt` de la carpeta de archivos de la app y fuerza ese estado
 * en las lecturas (cargando, sin señal, sesión vencida, sin permiso o error), para poder fotografiarlos.
 * Ejemplo: `adb shell "echo sin-senal > /sdcard/Android/data/mx.boletera.mobile.debug/files/simular-estado.txt"`;
 * para quitarlo se borra el archivo. En la versión de tienda no se abre ningún archivo.
 */
private fun simuladorDeDepuracion(contexto: Context): () -> EstadoSimulado? {
    if (!BuildConfig.DEBUG) return { null }
    val archivo = File(contexto.getExternalFilesDir(null) ?: contexto.filesDir, "simular-estado.txt")
    return { runCatching { if (archivo.exists()) leerEstadoSimulado(archivo.readText()) else null }.getOrNull() }
}

/**
 * Interfaz del administrador: Hoy · Eventos · Ventas · Reportes · Más (según el rol; ver `pestanasDeAdmin`).
 * Es pantalla completa y maneja sus propios márgenes del sistema (barra de estado y de
 * navegación): no la metas dentro de otro Scaffold con padding.
 * El API autoriza cada llamada; un 403 se explica en pantalla y un 401 cierra la sesión.
 */
@Composable
fun AdminApp(
    api: ApiClient,
    session: SessionStore,
    onCambiarPerfil: (Perfil) -> Unit,
    onSalir: () -> Unit,
) {
    TemaDePerfil(Perfil.ADMIN) {
        // Todo el admin (Perfil, Recintos, Crear evento…) pinta sobre el neutro v4 (Marfil o Noche), no sobre el crema de la piel vieja.
        val base = LocalPiel.current
        val neutro = (if (V4.oscuro()) V4Paleta.Noche else V4Paleta.Marfil).bg
        val piel = remember(base, neutro) { base.copy(fondo = neutro) }
        CompositionLocalProvider(LocalPiel provides piel) {
            CompositionLocalProvider(LocalMemoriaDeCargas provides remember(session.organizationId(), session.userRole()) { mutableMapOf<Any?, EstadoCarga.Listo<*>>() }) {
                AdminRaiz(api, session, onCambiarPerfil, onSalir)
            }
        }
    }
}

@Composable
private fun AdminRaiz(
    api: ApiClient,
    session: SessionStore,
    onCambiarPerfil: (Perfil) -> Unit,
    onSalir: () -> Unit,
) {
    val piel = LocalPiel.current
    val contexto = LocalContext.current
    val elegirPerfil = LocalElegirPerfil.current
    val admin = remember(api) { AdminApi(api, simulado = simuladorDeDepuracion(contexto)) }
    // El 401 no te saca de golpe: se queda la pantalla «Tu sesión venció» con un botón para volver a entrar.
    var sesionVencida by rememberSaveable { mutableStateOf(false) }
    val alSinSesion = { sesionVencida = true }
    val entrarDeNuevo = {
        session.logout()
        onSalir()
    }
    val configuracion = LocalConfiguration.current
    val clase = claseDeAncho(configuracion.screenWidthDp)

    // Solo las pestañas que el API deja abrir a este rol (Reportes, por ejemplo, no le sale a Soporte).
    val rol = session.userRole()
    val pestanas = remember(rol) { pestanasDeAdmin(rol) }
    var pestana by rememberSaveable { mutableIntStateOf(pestanasDeAdmin(rol).first()) }
    LaunchedEffect(pestana) {
        val nombre = when (pestana) {
            PESTANA_HOY -> "hoy"
            PESTANA_EVENTOS -> "eventos"
            PESTANA_ORDENES -> "ordenes"
            PESTANA_REPORTES -> "reportes"
            else -> "mas"
        }
        AvisoDeFallas.pantalla = "/admin/$nombre"
    }
    val alcance = rememberCoroutineScope()

    // Crear y editar un evento son flujos a pantalla completa (sin la barra de abajo) que se abren sobre cualquier pestaña.
    var creando by rememberSaveable { mutableStateOf(false) }
    var editando by rememberSaveable { mutableStateOf<String?>(null) }
    var seccionDeEdicion by rememberSaveable { mutableStateOf<SeccionDeEdicion?>(null) }
    val enFlujo = creando || editando != null
    val puedeEventos = puedeAdministrarEventos(rol)
    val puedeCalendario = puedeVerCalendario(rol)
    // Eventos › Calendario y Órdenes › Reembolsos/Compradores (M-ADMIN-2).
    var verCalendario by rememberSaveable { mutableStateOf(false) }
    var seccionDeOrdenes by rememberSaveable { mutableStateOf(SeccionDeOrdenes.ORDENES) }
    val seccionesOrdenes = remember(rol) { seccionesDeOrdenes(rol) }
    val seccionActualOrdenes = if (seccionDeOrdenes in seccionesOrdenes) seccionDeOrdenes else seccionesOrdenes.firstOrNull() ?: SeccionDeOrdenes.ORDENES
    val cabeceraOrdenes: @Composable () -> Unit = {
        V4CabeceraDeOrdenes(seccionesOrdenes, seccionActualOrdenes, { seccionDeOrdenes = it })
    }
    // Recintos y mapas va encima de todo (tapa la barra de abajo); se abre desde el Perfil y desde crear o editar un evento.
    var verRecintos by rememberSaveable { mutableStateOf(false) }
    // El mapa en 3D de un evento: su id, su título y su recinto.
    var mapaEn3D by rememberSaveable { mutableStateOf<Triple<String, String, String>?>(null) }
    var verCobros by rememberSaveable { mutableStateOf(false) }
    var verPagos by rememberSaveable { mutableStateOf(false) }
    var verMensajes by rememberSaveable { mutableStateOf(false) }
    var verFacturacion by rememberSaveable { mutableStateOf(false) }
    var verCajas by rememberSaveable { mutableStateOf(false) }
    var vecesQueSeVolvioDeRecintos by rememberSaveable { mutableIntStateOf(0) }
    // Marca y tienda, artistas, promotores y abonos: también encima de todo, abiertos desde Perfil › Mi organización.
    // Se guarda el nombre del destino (no el objeto) para que sobreviva a girar la pantalla.
    var destinoDeOrganizacion by rememberSaveable { mutableStateOf<String?>(null) }
    // Dentro de Más: la cuenta y sus ajustes.
    var verCuenta by rememberSaveable { mutableStateOf(false) }
    // Reportes abierto en «Cuentas» y, cuando no está en la barra, a qué pestaña regresa.
    var reportesEnCuentas by rememberSaveable { mutableStateOf(false) }
    var origenDeReportes by rememberSaveable { mutableIntStateOf(PESTANA_HOY) }
    // Clientes, Reembolsos y Calendario abiertos desde Más: «atrás» regresa a Más.
    var vieneDeMas by rememberSaveable { mutableStateOf(false) }

    /** El evento que se está viendo por encima de la pestaña. Cerrarlo vuelve a la pestaña de donde se abrió. */
    var detalle by rememberSaveable { mutableStateOf<String?>(null) }

    // Las posiciones de las listas viven aquí, no en cada pantalla: volver de un detalle deja todo donde estaba.
    val scrollHoy = rememberSaveable(saver = ScrollState.Saver) { ScrollState(0) }
    val scrollEventos = rememberLazyListState()

    val verHoy = pestana == PESTANA_HOY && detalle == null
    // Hoy se refresca cada 30 s solo mientras se ve; lo demás carga al abrir y al volver a la app.
    // El tablero de Hoy (ventas por hora contra ayer, ticket promedio y «por atender») sale de `metrics/today`; con un
    // servidor que todavía no lo tiene se arma con lo que ya leía Hoy y se ve igual, con menos detalle.
    val tablero = rememberCarga("tablero", REFRESCO_MS, alSinSesion, activa = verHoy) {
        admin.operaciones.tablero(respaldo = { admin.hoy() })
    }
    val alertas = rememberCarga("alertas", REFRESCO_MS * 2, alSinSesion, activa = verHoy) { admin.operaciones.alertas() }
    // Lo que espera tu decisión en Hoy: solo para quien la puede tomar.
    val decide = remember(rol) { tieneDecisiones(rol) }
    val decisiones = rememberCarga("decisiones", REFRESCO_MS * 2, alSinSesion, activa = verHoy && decide) { admin.pendientesDeDecidir(rol) }
    // El ritmo (semáforo) lo usan Hoy y Eventos; solo se refresca cada 30 s mientras se mira una de las dos.
    val ritmo = rememberCarga("ritmo", REFRESCO_MS, alSinSesion, activa = pestana == PESTANA_HOY || pestana == PESTANA_EVENTOS) { admin.ritmo() }
    val eventos = rememberCarga("eventos", 0L, alSinSesion, activa = rol.isNullOrBlank() || puedeVerEventosAdmin(rol)) { admin.eventos() }
    val ordenes = remember(admin) { ListaOrdenes(admin, alSinSesion) }
    val refrescarEventos: () -> Unit = { alcance.launch { eventos.cargar() } }

    val listaEventos = (eventos.estado as? EstadoCarga.Listo)?.dato.orEmpty()
    val listaRitmo = (ritmo.estado as? EstadoCarga.Listo)?.dato.orEmpty()

    // De dónde se llegó a Órdenes con un evento a medias («Ver N órdenes», una zona): «atrás» regresa a ese evento.
    var eventoDeOrigen by rememberSaveable { mutableStateOf<String?>(null) }
    // «Ver los N atrasados» desde Hoy abre Eventos con ese filtro ya puesto.
    var soloAtrasados by remember { mutableStateOf(false) }
    var verEquipo by remember { mutableStateOf(false) }
    // La orden que se abrió desde un aviso de Hoy (id a folio).
    var ordenDeAviso by remember { mutableStateOf<Pair<String, String>?>(null) }
    var pestanaDeOrigen by rememberSaveable { mutableIntStateOf(PESTANA_HOY) }

    // Atrás, de lo más general a lo más concreto (el último que se registra manda): fuera de Hoy vuelve a Hoy;
    // en Órdenes abiertas desde un evento vuelve a ese evento; con un evento abierto lo cierra.
    BackHandler(enabled = pestana != pestanas.first() && detalle == null) { pestana = pestanas.first() }
    BackHandler(enabled = pestana == PESTANA_REPORTES && PESTANA_REPORTES !in pestanas && detalle == null) { pestana = origenDeReportes }
    BackHandler(enabled = pestana == PestanaAdmin.PERFIL && verCuenta) { verCuenta = false }
    BackHandler(enabled = pestana == PESTANA_ORDENES && detalle == null && eventoDeOrigen != null) {
        detalle = eventoDeOrigen
        pestana = pestanaDeOrigen
        eventoDeOrigen = null
    }
    BackHandler(enabled = verCalendario && pestana == PESTANA_EVENTOS && detalle == null) { verCalendario = false }
    BackHandler(enabled = vieneDeMas && pestana != PestanaAdmin.PERFIL && detalle == null) {
        vieneDeMas = false
        verCalendario = false
        pestana = PestanaAdmin.PERFIL
    }
    BackHandler(enabled = detalle != null) { detalle = null }
    // El flujo de editar va al final: es el más concreto y el que manda. (Crear lleva su propio «atrás» dentro de sus pasos.)
    BackHandler(enabled = editando != null) { editando = null }

    fun abrirReportes(enCuentas: Boolean = false) {
        if (pestana != PESTANA_REPORTES) origenDeReportes = pestana
        reportesEnCuentas = enCuentas
        detalle = null
        pestana = PESTANA_REPORTES
    }

    fun abrirOrdenes(filtro: FiltroOrdenes, zona: String? = null) {
        // Quien no ve Órdenes (el gerente de recinto) se queda en Reportes, donde sí ve esas ventas; igual que el iPhone.
        if (SeccionDeOrdenes.ORDENES !in seccionesOrdenes) {
            if (puedeVerReportes(rol)) abrirReportes()
            return
        }
        ordenes.abrirCon(filtro, zona)
        seccionDeOrdenes = SeccionDeOrdenes.ORDENES
        eventoDeOrigen = detalle
        pestanaDeOrigen = pestana
        detalle = null
        pestana = PESTANA_ORDENES
    }

    // «N reembolsos por aprobar» de Hoy: va a la sección Reembolsos (las solicitudes), no a órdenes con un estado.
    fun abrirReembolsos() {
        seccionDeOrdenes = SeccionDeOrdenes.REEMBOLSOS
        eventoDeOrigen = detalle
        pestanaDeOrigen = pestana
        detalle = null
        pestana = PESTANA_ORDENES
    }

    fun buscar() {
        seccionDeOrdenes = SeccionDeOrdenes.ORDENES
        eventoDeOrigen = null
        detalle = null
        pestana = PESTANA_ORDENES
        ordenes.pedirEnfoque()
    }

    val alElegir: (String) -> Unit = { ruta ->
        val elegida = v4PestanaDeRuta(ruta)
        // Tocar cualquier pestaña cierra el detalle; tocar la que ya está abierta también.
        eventoDeOrigen = null
        detalle = null
        verCalendario = false
        verCuenta = false
        vieneDeMas = false
        reportesEnCuentas = false
        pestana = if (elegida in pestanas) elegida else pestanas.first()
    }
    // Reportes abierto desde Más no está en la barra: se queda marcada la pestaña de donde salió.
    val pestanaMarcada = if (pestana in pestanas) pestana else origenDeReportes
    val conRiel = clase != ClaseDeAncho.COMPACTA
    val dosPaneles = usaDosPaneles(clase, pestana, configuracion.screenHeightDp)

    if (sesionVencida) {
        SesionVencida(onEntrar = entrarDeNuevo)
        return
    }

    // Al volver de «Editar evento» o de Ventas la ficha sigue en la pestaña donde estaba («Gestionar»); al cerrarla, se olvida.
    val fichas = rememberSaveableStateHolder()
    var fichaPrevia by remember { mutableStateOf(detalle) }
    LaunchedEffect(detalle, pestana) {
        // Con una lista de ventas abierta desde la ficha, `detalle` se apaga y regresa: ahí no se olvida nada.
        if (pestana == PESTANA_ORDENES) return@LaunchedEffect
        fichaPrevia?.takeIf { it != detalle }?.let { fichas.removeState(it) }
        fichaPrevia = detalle
    }

    /** El detalle de un evento, a pantalla completa o en el panel de la derecha. */
    val detalleDe: @Composable (String, Boolean) -> Unit = { abierto, mostrarVolver ->
        val resumen = rememberCarga(abierto, REFRESCO_MS, alSinSesion) { admin.resumen(abierto) }
        val base = listaEventos.firstOrNull { it.id == abierto }
        val veOrdenes = SeccionDeOrdenes.ORDENES in seccionesOrdenes
        EventoDetalle(
            resumen = resumen,
            base = base,
            ritmo = listaRitmo.firstOrNull { it.id == abierto },
            volverA = if (pestana == PESTANA_HOY) "Hoy" else "Eventos",
            puedeVerDinero = true,
            onVolver = { detalle = null },
            onVerOrdenes = if (veOrdenes) { r ->
                abrirOrdenes(FiltroOrdenes(eventoId = r.id), zona = null)
            } else null,
            onVerOrdenesDeZona = if (veOrdenes) { r, zona ->
                abrirOrdenes(FiltroOrdenes(eventoId = r.id, zonaId = zona.id), zona = zona.nombre)
            } else null,
            onVer3D = { r -> mapaEn3D = Triple(r.id, r.titulo, r.lugar) },
            mostrarVolver = mostrarVolver,
            sangrado = mostrarVolver && !conRiel,
            // «Gestionar» (venta en vivo, lista de espera, estado de cuenta…) es de quien administra; el gerente de recinto solo mira.
            gestion = if (!puedeEventos) null else GestionDeEvento(
                admin.operaciones, session.userRole(), session.organizationId(), alSinSesion,
                alEditar = { id, seccion ->
                    seccionDeEdicion = seccion
                    editando = id
                },
                promotores = admin.organizacion,
            ),
        )
    }

    // El módulo que da su color a la pantalla: cada sección de Ventas lleva el suyo (Clientes en rosa, Reembolsos en naranja) y Cuentas el
    // de su tarjeta. Hoy y Módulos van en champaña.
    val moduloActual = when {
        creando || editando != null || detalle != null -> "eventos"
        pestana == PESTANA_EVENTOS -> if (verCalendario && puedeCalendario) "calendario" else "eventos"
        pestana == PESTANA_ORDENES -> when (seccionActualOrdenes) {
            SeccionDeOrdenes.ORDENES -> "ordenes"
            SeccionDeOrdenes.COMPRADORES -> "compradores"
            SeccionDeOrdenes.REEMBOLSOS -> "reembolsos"
        }
        pestana == PESTANA_REPORTES -> if (reportesEnCuentas) "liquidaciones" else "reportes"
        else -> "hoy"
    }
    // Si el rol ya no puede abrir el destino guardado (otra cuenta, otra sesión), no se abre nada.
    val destinoAbierto = destinoDeOrganizacion
        ?.let { nombre -> DestinoDeOrganizacion.entries.firstOrNull { it.name == nombre } }
        ?.takeIf { it in destinosDeOrganizacion(rol, session.organizationId()) }
    // Con un módulo abierto encima a pantalla completa, lo de abajo no se ve: tampoco lo lee TalkBack ni recibe el foco.
    val tapado = mapaEn3D != null || verRecintos || verMensajes || destinoAbierto != null ||
        (verCobros && puedeVerCobros(rol)) || (verPagos && puedeVerPagos(rol)) || (verCajas && puedeVerCajas(rol)) ||
        (verFacturacion && puedeVerFacturacion(rol))
    V4EnModulo(moduloActual) { Box(Modifier.fillMaxSize()) {
        // Hoy, Eventos, Órdenes y Reportes son v4 (fondo Marfil o Noche del sistema nuevo); Perfil y los flujos largos siguen con la piel de siempre.
        val v4Oscuro = V4.oscuro()
        val fondoV4 = (if (v4Oscuro) V4Paleta.Noche else V4Paleta.Marfil).bg
        val fondoDeLaPestana = fondoV4
        Scaffold(
            modifier = if (tapado) Modifier.clearAndSetSemantics {} else Modifier,
            // Editar y crear un evento ya son v4 (cada pantalla pinta su propio fondo).
            containerColor = fondoDeLaPestana,
            bottomBar = {
                if (!conRiel && !enFlujo) {
                    V4BarraDeAdmin(
                        pestanas = v4PestanasDeAdmin(pestanas),
                        actual = v4RutaDePestana(pestanaMarcada),
                        fondo = fondoDeLaPestana,
                        onIr = alElegir,
                    )
                }
            },
        ) { pad ->
            // El evento abierto en el teléfono sube a sangre bajo la barra de estado: solo se deja el aire de abajo (la barra de pestañas).
            val sangraArriba = detalle != null && !creando && editando == null && !dosPaneles && !conRiel
            val aireDelAdmin = if (sangraArriba) PaddingValues(bottom = pad.calculateBottomPadding()) else pad
            Row(Modifier.v4FondoDeModulo(fondoDeLaPestana).padding(aireDelAdmin).consumeWindowInsets(aireDelAdmin).fillMaxSize()) {
                if (conRiel && !enFlujo) {
                    // El riel flotante de Taquilla y Puerta (diseños 94 y 95): tarjeta con el logo arriba y la pestaña activa en cápsula.
                    V4Piel {
                        V4RielDeAdmin(
                            pestanas = v4PestanasDeAdmin(pestanas),
                            actual = v4RutaDePestana(pestanaMarcada),
                            onIr = alElegir,
                        )
                    }
                }
                Box(Modifier.weight(1f).fillMaxHeight()) {
                    // En dos paneles el de la derecha nunca queda vacío: sin elegir, enseña el evento que viene (o el primero de la lista).
                    val primeroDeLaLista = remember(listaEventos) {
                        (separarProximos(listaEventos, System.currentTimeMillis()).first.firstOrNull() ?: listaEventos.firstOrNull())?.id
                    }
                    val abierto = detalle ?: if (dosPaneles && !(verCalendario && puedeCalendario)) primeroDeLaLista else null
                    if (creando) {
                        // La revisión del borrador va en dos columnas en tableta y teléfono acostado: pide el ancho de Hoy.
                        Centrado(maximoDp = if (clase == ClaseDeAncho.EXPANDIDA) ANCHO_HOY_EXPANDIDO_DP else null) {
                            CrearEventoPantalla(
                                api = admin.eventosAdmin,
                                alSinSesion = alSinSesion,
                                alCerrar = { creando = false; refrescarEventos() },
                                alCambiar = refrescarEventos,
                                alVerEvento = { id -> creando = false; pestana = PESTANA_EVENTOS; detalle = id; refrescarEventos() },
                                alEditarEvento = { id, seccion -> creando = false; seccionDeEdicion = seccion; editando = id },
                                onAbrirRecintos = if (puedeVerRecintos(rol)) ({ verRecintos = true }) else null,
                                refrescoDeRecintos = vecesQueSeVolvioDeRecintos,
                            )
                        }
                    } else if (editando != null) {
                        val id = editando!!
                        Centrado {
                            key(id) {
                                EditarEventoPantalla(
                                    api = admin.eventosAdmin,
                                    eventoId = id,
                                    abrirAlInicio = seccionDeEdicion,
                                    alSinSesion = alSinSesion,
                                    alCerrar = { editando = null; seccionDeEdicion = null; refrescarEventos() },
                                    alCambiar = refrescarEventos,
                                    alAbrirOtro = { otro, seccion -> seccionDeEdicion = seccion; editando = otro },
                                    onAbrirRecintos = if (puedeVerRecintos(rol)) ({ verRecintos = true }) else null,
                                    refrescoDeRecintos = vecesQueSeVolvioDeRecintos,
                                )
                            }
                        }
                    } else if (dosPaneles) {
                        // Tableta: la lista a la izquierda y el evento elegido a la derecha.
                        Row(Modifier.fillMaxSize()) {
                            Box(Modifier.width(ANCHO_LISTA_DP.dp).fillMaxHeight()) {
                                if (verCalendario && puedeCalendario) {
                                    CalendarioPantalla(
                                        negocio = admin.negocio,
                                        alSinSesion = alSinSesion,
                                        onAbrirEvento = { detalle = it },
                                        onVolver = { verCalendario = false },
                                    )
                                } else {
                                    EventosPantalla(
                                        eventos = eventos,
                                        ritmo = listaRitmo,
                                        lista = scrollEventos,
                                        onAbrir = { detalle = it },
                                        elegido = abierto,
                                        onCrear = if (puedeEventos) ({ creando = true }) else null,
                                        onCalendario = if (puedeCalendario) ({ verCalendario = true }) else null,
                                    )
                                }
                            }
                            Box(Modifier.width(1.dp).fillMaxHeight().background(piel.borde))
                            Box(Modifier.weight(1f).fillMaxHeight()) {
                                if (abierto != null) {
                                    Centrado { fichas.SaveableStateProvider(abierto) { detalleDe(abierto, false) } }
                                } else {
                                    // Solo se ve con la lista vacía: con eventos, el panel ya trae el primero.
                                    V4Piel {
                                        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                                            V4Estado(
                                                glifo = V4AdminGl.EventosLinea,
                                                titulo = "Elige un evento",
                                                detalle = "Toca uno de la lista para ver su venta, sus zonas y su dinero.",
                                            )
                                        }
                                    }
                                }
                            }
                        }
                    } else if (abierto != null) {
                        Centrado { fichas.SaveableStateProvider(abierto) { detalleDe(abierto, true) } }
                    } else if (pestana == PESTANA_ORDENES && seccionActualOrdenes == SeccionDeOrdenes.ORDENES && conRiel && configuracion.screenWidthDp >= 780 && configuracion.screenHeightDp >= 600) {
                        // Tableta: la lista de órdenes y la orden elegida lado a lado, sin el tope de 720 dp.
                        OrdenesPantalla(
                            lista = ordenes,
                            eventos = listaEventos,
                            rol = session.userRole(),
                            enPanel = true,
                            cabecera = cabeceraOrdenes,
                        )
                    } else {
                        // Hoy en tableta horizontal usa todo el ancho de lectura (dos columnas); lo demás, la columna de siempre.
                        Centrado(maximoDp = if (pestana == PESTANA_HOY && clase == ClaseDeAncho.EXPANDIDA) ANCHO_HOY_EXPANDIDO_DP else null) {
                            when (pestana) {
                                PESTANA_HOY -> HoyPantalla(
                                    tablero = tablero,
                                    alertas = (alertas.estado as? EstadoCarga.Listo)?.dato.orEmpty(),
                                    ritmo = ritmo,
                                    eventos = listaEventos,
                                    decisiones = if (decide) decisiones else null,
                                    scroll = scrollHoy,
                                    nombre = session.userName(),
                                    organizacion = session.organizationName(),
                                    salidas = SalidasDeHoy(
                                        onAbrirEvento = if (PESTANA_EVENTOS in pestanas) ({ detalle = it }) else null,
                                        onVerEventos = if (PESTANA_EVENTOS in pestanas) ({ pestana = PESTANA_EVENTOS }) else null,
                                        onVerAtrasados = if (PESTANA_EVENTOS in pestanas) {
                                            {
                                                soloAtrasados = true
                                                pestana = PESTANA_EVENTOS
                                            }
                                        } else null,
                                        onAbrirOrdenes = if (SeccionDeOrdenes.ORDENES in seccionesOrdenes) ({ filtro -> abrirOrdenes(filtro) }) else null,
                                        onBuscar = if (SeccionDeOrdenes.ORDENES in seccionesOrdenes) ::buscar else null,
                                        onAbrirReembolsos = if (SeccionDeOrdenes.REEMBOLSOS in seccionesOrdenes) ({ abrirReembolsos() }) else null,
                                        onAbrirOrden = if (SeccionDeOrdenes.ORDENES in seccionesOrdenes) {
                                            { id, folio -> ordenDeAviso = id to folio }
                                        } else null,
                                        onVerReportes = if (puedeVerReportes(rol)) ({ abrirReportes() }) else null,
                                        onVerCuentas = if (puedeVerLiquidaciones(rol)) ({ abrirReportes(enCuentas = true) }) else null,
                                        onVerCajas = if (puedeVerCajas(rol)) ({ verCajas = true }) else null,
                                        puedeEntregar = admin::puedeEntregarBoletos,
                                        entregar = admin::entregarBoletos,
                                    ),
                                    negocio = admin.negocio,
                                    alSinSesion = alSinSesion,
                                )
                                PESTANA_EVENTOS -> if (verCalendario && puedeCalendario) {
                                    CalendarioPantalla(
                                        negocio = admin.negocio,
                                        alSinSesion = alSinSesion,
                                        onAbrirEvento = { detalle = it },
                                        onVolver = { verCalendario = false },
                                    )
                                } else {
                                    EventosPantalla(
                                        eventos = eventos,
                                        ritmo = listaRitmo,
                                        lista = scrollEventos,
                                        onAbrir = { detalle = it },
                                        soloAtrasados = soloAtrasados,
                                        alMostrarAtrasados = { soloAtrasados = false },
                                        onCrear = if (puedeEventos) ({ creando = true }) else null,
                                        onCalendario = if (puedeCalendario) ({ verCalendario = true }) else null,
                                    )
                                }
                                PESTANA_ORDENES -> when (seccionActualOrdenes) {
                                    SeccionDeOrdenes.ORDENES -> OrdenesPantalla(
                                        lista = ordenes,
                                        eventos = listaEventos,
                                        rol = session.userRole(),
                                        cabecera = cabeceraOrdenes,
                                    )
                                    SeccionDeOrdenes.REEMBOLSOS -> ReembolsosPantalla(
                                        negocio = admin.negocio,
                                        admin = admin,
                                        rol = rol,
                                        alSinSesion = alSinSesion,
                                        organizacionId = if (puedeElegirOrganizacion(rol)) session.organizationId() else null,
                                        cabecera = cabeceraOrdenes,
                                    )
                                    SeccionDeOrdenes.COMPRADORES -> CompradoresPantalla(
                                        admin = admin,
                                        rol = rol,
                                        alSinSesion = alSinSesion,
                                        cabecera = cabeceraOrdenes,
                                    )
                                }
                                PESTANA_REPORTES -> ReportesPantalla(
                                    negocio = admin.negocio,
                                    rol = rol,
                                    organizacionPropiaId = session.organizationId(),
                                    organizacionPropiaNombre = session.organizationName(),
                                    alSinSesion = alSinSesion,
                                    activa = true,
                                    onAtras = if (PESTANA_REPORTES in pestanas) null else ({ pestana = origenDeReportes }),
                                    enCuentas = reportesEnCuentas,
                                )
                                else -> if (!verCuenta) {
                                    val porRevisar = (decisiones.estado as? EstadoCarga.Listo)?.dato
                                        ?.let { if (it.hayMasReembolsos || it.incompleto) null else it.reembolsos.size }
                                    MasV4(
                                        cuenta = session.userId().orEmpty(),
                                        nombre = session.userName(),
                                        correo = session.userEmail(),
                                        cargo = nombreDeRol(rol),
                                        organizacion = session.organizationName(),
                                        modulos = buildList {
                                            if (SeccionDeOrdenes.COMPRADORES in seccionesOrdenes) add(
                                                ModuloDeMas("compradores", "compradores", "Clientes") {
                                                    vieneDeMas = true
                                                    seccionDeOrdenes = SeccionDeOrdenes.COMPRADORES
                                                    pestana = PESTANA_ORDENES
                                                },
                                            )
                                            if (puedeVerReportes(rol) && PESTANA_REPORTES !in pestanas) add(ModuloDeMas("reportes", "reportes", "Reportes") { abrirReportes() })
                                            if (puedeVerRecintos(rol)) add(ModuloDeMas("recintos", "recintos", "Recintos") { verRecintos = true })
                                            if (puedeVerEquipo(rol)) add(ModuloDeMas("equipo", "equipo", "Equipo") { verEquipo = true })
                                            if (puedeVerLiquidaciones(rol)) add(ModuloDeMas("liquidaciones", "liquidaciones", "Cuentas") { abrirReportes(enCuentas = true) })
                                            if ("admin.salas" in modulosDe(rol)) add(ModuloDeMas("mensajes", "soporte", "Mensajes") { verMensajes = true })
                                            if (puedeVerPagos(rol)) add(ModuloDeMas("pagos", "transferencias", "Pagos") { verPagos = true })
                                            if (puedeVerCajas(rol)) add(ModuloDeMas("cajas", "taquilla", "Cajas") { verCajas = true })
                                            if (puedeVerCobros(rol)) add(ModuloDeMas("comisiones", "cupones", "Comisiones e IVA") { verCobros = true })
                                            if (puedeVerFacturacion(rol)) add(ModuloDeMas("facturacion", "ordenes", "Facturación") { verFacturacion = true })
                                            if (SeccionDeOrdenes.REEMBOLSOS in seccionesOrdenes) add(
                                                ModuloDeMas("reembolsos", "reembolsos", "Reembolsos", porRevisar?.takeIf { it > 0 }?.let { "$it por revisar" }) {
                                                    abrirReembolsos()
                                                    vieneDeMas = true
                                                },
                                            )
                                            if (puedeCalendario) add(
                                                ModuloDeMas("calendario", "calendario", "Calendario") {
                                                    vieneDeMas = true
                                                    verCalendario = true
                                                    pestana = PESTANA_EVENTOS
                                                },
                                            )
                                            destinosDeOrganizacion(rol, session.organizationId()).forEach { d ->
                                                val (icono, nombreCorto) = when (d) {
                                                    DestinoDeOrganizacion.MARCA -> "arte" to "Marca y tienda"
                                                    DestinoDeOrganizacion.ARTISTAS -> "musica" to "Artistas"
                                                    DestinoDeOrganizacion.PROMOTORES -> "promotor" to "Promotores"
                                                    DestinoDeOrganizacion.ABONOS -> "abonos" to "Abonos"
                                                }
                                                add(ModuloDeMas(d.name.lowercase(), icono, nombreCorto) { destinoDeOrganizacion = d.name })
                                            }
                                        },
                                        onCambiarDePerfil = elegirPerfil.takeIf { perfilesDisponibles(rol).size > 1 },
                                        onBuscarEnVentas = if (SeccionDeOrdenes.ORDENES in seccionesOrdenes) {
                                            { texto -> vieneDeMas = true; abrirOrdenes(FiltroOrdenes(texto = texto)) }
                                        } else null,
                                        onCuenta = { verCuenta = true },
                                    )
                                } else {
                                    Column(Modifier.fillMaxSize()) {
                                        V4BarraAdmin("Tu cuenta", onAtras = { verCuenta = false }, compacto = true)
                                        Box(Modifier.weight(1f)) {
                                            PerfilEquipoScreen(
                                                nombre = session.userName(),
                                                correo = session.userEmail(),
                                                rol = nombreDeRol(rol),
                                                organizacion = session.organizationName(),
                                                perfilActual = Perfil.ADMIN,
                                                disponibles = perfilesDisponibles(rol),
                                                onCambiar = onCambiarPerfil,
                                                onSalir = onSalir,
                                                conTitulo = false,
                                            )
                                        }
                                    }
                                }
                            }
                        }
                    }
                    // Con riel no hay barra de abajo que tape el borde: lo que se desplaza se desvanece en los 28 dp de abajo, no se corta en seco.
                    if (conRiel && !enFlujo) {
                        Box(
                            Modifier
                                .align(Alignment.BottomCenter)
                                .fillMaxWidth()
                                .height(28.dp)
                                .background(Brush.verticalGradient(listOf(fondoDeLaPestana.copy(alpha = 0f), fondoDeLaPestana))),
                        )
                    }
                }
            }
        }
        if (verEquipo) {
            V4EnModulo("equipo") {
                HojaEquipo(
                    ops = admin.operaciones,
                    organizacion = session.organizationId(),
                    rolActor = session.userRole(),
                    idActor = session.userId(),
                    alSinSesion = alSinSesion,
                    onCerrar = { verEquipo = false },
                )
            }
        }
        ordenDeAviso?.let { (id, folio) ->
            OrdenDeAviso(
                id = id,
                folio = folio,
                admin = admin,
                rol = rol,
                alSinSesion = alSinSesion,
                onCerrar = { ordenDeAviso = null },
                onBuscarEnLista = {
                    ordenDeAviso = null
                    abrirOrdenes(FiltroOrdenes(texto = folio))
                },
            )
        }
        mapaEn3D?.let { (id, titulo, lugar) -> EventoEn3D(api, id, titulo, lugar, onCerrar = { mapaEn3D = null }) }
        if (verRecintos) {
            V4EnModulo("recintos") {
                RecintosEnAdmin(
                    api = api,
                    session = session,
                    alSinSesion = alSinSesion,
                    onCerrar = { verRecintos = false; vecesQueSeVolvioDeRecintos += 1 },
                )
            }
        }
        if (verCobros && puedeVerCobros(rol)) {
            V4EnModulo("cupones") { V4CobrosPantalla(admin.cobros, rol, session.organizationId(), alSinSesion, onCerrar = { verCobros = false }) }
        }
        if (verMensajes) {
            V4EnModulo("soporte") { V4MensajesPantalla(admin.mensajes, alSinSesion, onCerrar = { verMensajes = false }) }
        }
        if (verPagos && puedeVerPagos(rol)) {
            V4EnModulo("transferencias") { V4PagosPantalla(admin.pagos, rol, session.organizationId(), alSinSesion, onCerrar = { verPagos = false }) }
        }
        if (verCajas && puedeVerCajas(rol)) {
            V4EnModulo("taquilla") { V4CajasPantalla(admin.cajas, rol, session.organizationId(), alSinSesion, onCerrar = { verCajas = false }) }
        }
        if (verFacturacion && puedeVerFacturacion(rol)) {
            V4EnModulo("ordenes") {
                V4FacturacionPantalla(
                    admin.facturacion, session.organizationId(), alSinSesion, onCerrar = { verFacturacion = false }, soloLectura = !puedeFacturar(rol),
                )
            }
        }
        if (destinoAbierto != null) {
            V4EnModulo(when (destinoAbierto) {
                DestinoDeOrganizacion.MARCA -> "arte"
                DestinoDeOrganizacion.ARTISTAS -> "musica"
                DestinoDeOrganizacion.PROMOTORES -> "promotor"
                DestinoDeOrganizacion.ABONOS -> "abonos"
            }) {
                OrganizacionEnAdmin(
                    admin = admin,
                    destino = destinoAbierto,
                    rol = rol,
                    propiaId = session.organizationId(),
                    propiaNombre = session.organizationName(),
                    alSinSesion = alSinSesion,
                    onCerrar = { destinoDeOrganizacion = null },
                )
            }
        }
    } }
}
