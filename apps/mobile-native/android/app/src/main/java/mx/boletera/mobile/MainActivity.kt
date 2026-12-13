package mx.boletera.mobile

import android.content.Intent
import android.net.Uri
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ConfirmationNumber
import androidx.compose.material.icons.outlined.Event
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material.icons.outlined.SwapHoriz
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavType
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import androidx.navigation.navArgument
import androidx.navigation.navDeepLink
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import mx.boletera.mobile.data.*
import mx.boletera.mobile.ui.*
import mx.boletera.mobile.ui.admin.AdminApp
import mx.boletera.mobile.ui.promotor.PromotorApp
import mx.boletera.mobile.ui.puerta.PuertaApp
import mx.boletera.mobile.ui.taquilla.TaquillaApp
import org.json.JSONArray
import org.json.JSONObject
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            BoleteraTheme {
                Surface(color = Marca.Fondo) {
                    RaizApp(initialIntent = intent)
                }
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
    }
}

private sealed class Tab(val route: String, val label: String, val icon: ImageVector) {
    data object Boletos : Tab("boletos", "Boletos", Icons.Outlined.ConfirmationNumber)
    data object Cartelera : Tab("cartelera", "Cartelera", Icons.Outlined.Event)
    data object Reventa : Tab("reventa", "Reventa", Icons.Outlined.SwapHoriz)
    data object Cuenta : Tab("cuenta", "Cuenta", Icons.Outlined.Person)
}

/**
 * Una sola app y un solo login. Sin cuenta solo se ve Entrar / Crear cuenta; con cuenta,
 * el rol (o la interfaz que eligió en su perfil) decide qué app completa se abre.
 */
@Composable
private fun RaizApp(initialIntent: Intent?) {
    val ctx = LocalContext.current.applicationContext
    val vm: AppViewModel = viewModel(factory = AppViewModel.Factory(ctx))
    val sesion by vm.sesion.collectAsState()
    val authUi by vm.authUi.collectAsState()
    var registrando by rememberSaveable { mutableStateOf(false) }

    LaunchedEffect(sesion.logueado) { if (sesion.logueado) vm.refrescarCuenta() }

    if (!sesion.logueado) {
        TemaDePerfil(Perfil.COMPRADOR) {
            if (registrando) {
                BackHandler { registrando = false }
                RegistroScreen(
                    ui = authUi,
                    onCrear = vm::crearCuenta,
                    onVolver = { registrando = false; vm.limpiarAuth() },
                )
            } else {
                LoginScreen(
                    ui = authUi,
                    onEntrar = vm::entrar,
                    onOlvide = vm::olvideContrasena,
                    onCrearCuenta = { registrando = true; vm.limpiarAuth() },
                )
            }
        }
        return
    }

    TemaDePerfil(sesion.perfil) {
        when (sesion.perfil) {
            Perfil.COMPRADOR -> BoleteraApp(initialIntent = initialIntent, vm = vm)
            Perfil.ADMIN -> AdminApp(vm.api, vm.session, vm::cambiarPerfil, vm::logout)
            Perfil.PROMOTOR -> PromotorApp(vm.api, vm.session, vm::cambiarPerfil, vm::logout)
            Perfil.TAQUILLA -> TaquillaApp(vm.api, vm.session, vm::cambiarPerfil, vm::logout)
            Perfil.PUERTA -> PuertaApp(vm.api, vm.session, vm::cambiarPerfil, vm::logout)
        }
    }
}

@Composable
private fun BoleteraApp(initialIntent: Intent?, vm: AppViewModel) {
    val nav = rememberNavController()
    val tabs = listOf(Tab.Boletos, Tab.Cartelera, Tab.Reventa, Tab.Cuenta)
    val backStack by nav.currentBackStackEntryAsState()
    val route = backStack?.destination?.route.orEmpty()
    val showBar = tabs.any { route == it.route || route.startsWith(it.route) }

    LaunchedEffect(Unit) {
        vm.bootstrap()
        deepLinkEspera(initialIntent?.data)?.let { nav.navigate("espera/$it") }
    }

    Scaffold(
        containerColor = Marca.Fondo,
        bottomBar = {
            if (showBar) {
                NavigationBar(containerColor = Marca.Carbon, contentColor = Marca.Tinta) {
                    tabs.forEach { tab ->
                        NavigationBarItem(
                            selected = route == tab.route,
                            onClick = {
                                nav.navigate(tab.route) {
                                    popUpTo(Tab.Boletos.route) { saveState = true }
                                    launchSingleTop = true
                                    restoreState = true
                                }
                            },
                            icon = { Icon(tab.icon, contentDescription = tab.label) },
                            label = { Text(tab.label) },
                            colors = NavigationBarItemDefaults.colors(
                                selectedIconColor = Marca.Dorado,
                                selectedTextColor = Marca.Dorado,
                                unselectedIconColor = Marca.TintaSuave,
                                unselectedTextColor = Marca.TintaSuave,
                                indicatorColor = Marca.Negro,
                            ),
                        )
                    }
                }
            }
        },
    ) { pad ->
        NavHost(navController = nav, startDestination = Tab.Boletos.route, modifier = Modifier.padding(pad)) {
            composable(Tab.Boletos.route) {
                val estado by vm.cartera.collectAsState()
                var abierto by remember { mutableStateOf<Pair<Wallet, WalletTicket>?>(null) }
                var transfer by remember { mutableStateOf<WalletTicket?>(null) }
                val sel = abierto
                if (sel != null) {
                    val ticketUi by vm.ticketUi.collectAsState()
                    TicketScreen(
                        evento = sel.first.event,
                        boleto = sel.second,
                        sincronizada = estado.sincronizada,
                        titularFallback = sel.second.holderName ?: vm.session.userName(),
                        pdfBusy = ticketUi.pdfBusy,
                        resendBusy = ticketUi.resendBusy,
                        aviso = ticketUi.aviso,
                        error = ticketUi.error,
                        onVolver = {
                            abierto = null
                            vm.limpiarTicketUi()
                            vm.cargarCartera()
                        },
                        onDescargarPdf = { vm.descargarPdf(sel.first, sel.second) },
                        onReenviar = { vm.reenviarDesdeBoleto(sel.first) },
                    )
                } else {
                    WalletScreen(
                        estado = estado,
                        onAgregarOrden = vm::agregarOrden,
                        onAbrirBoleto = { w, t -> abierto = w to t },
                        onRefrescar = vm::cargarCartera,
                        onOlvidar = vm::olvidar,
                        onTransferir = { transfer = it },
                        onReenviar = vm::reenviar,
                    )
                }
                TransferDialog(
                    open = transfer != null,
                    ticketLabel = transfer?.ubicacion.orEmpty(),
                    busy = estado.cargando,
                    error = estado.error,
                    onDismiss = { transfer = null },
                    onConfirm = { email, msg ->
                        val t = transfer ?: return@TransferDialog
                        vm.transferir(t.id, email, msg) { transfer = null }
                    },
                )
            }
            composable(Tab.Cartelera.route) {
                val cat by vm.catalogo.collectAsState()
                CatalogScreen(
                    events = cat.events,
                    cargando = cat.cargando,
                    error = cat.error,
                    query = cat.query,
                    onQuery = vm::setQuery,
                    onBuscar = vm::buscarEventos,
                    onAbrir = { nav.navigate("evento/${it.slug}") },
                )
            }
            composable(
                "evento/{slug}",
                arguments = listOf(navArgument("slug") { type = NavType.StringType }),
            ) { entry ->
                val slug = entry.arguments?.getString("slug").orEmpty()
                val det by vm.detalle.collectAsState()
                LaunchedEffect(slug) { vm.cargarEvento(slug) }
                val ev = det.event
                if (ev == null && det.cargando) {
                    CircularProgressIndicator(color = Marca.Dorado)
                } else if (ev != null) {
                    HumanChallengeDialog(
                        open = det.challengeOpen,
                        busy = det.challengeBusy,
                        error = det.challengeError,
                        onDismiss = { vm.cancelarReto() },
                        onConfirm = { vm.resolverReto { nav.navigate("checkout") } },
                    )
                    if (det.waitingRoomEnabled && !det.queueAdmitted) {
                        LaunchedEffect(ev.id) {
                            while (true) {
                                kotlinx.coroutines.delay(2500)
                                vm.sondearFila()
                            }
                        }
                        WaitingRoomScreen(
                            eventTitle = ev.title,
                            status = det.queueStatus,
                            cargando = det.cargando,
                            error = det.error,
                            onSalir = { nav.popBackStack() },
                        )
                    } else {
                        EventDetailScreen(
                            event = ev,
                            cargando = det.cargando,
                            error = det.error,
                            onVolver = { nav.popBackStack() },
                            onApartar = { offer, qty, code, best ->
                                vm.apartar(ev, offer, qty, code, best) {
                                    nav.navigate("checkout")
                                }
                            },
                            onEspera = { offer ->
                                vm.unirseEspera(ev.id, offer.id) {
                                    nav.navigate(Tab.Cuenta.route)
                                }
                            },
                            onPuntosVenta = { nav.navigate("puntos") },
                            onArtista = { nav.navigate("artista/$it") },
                        )
                    }
                } else {
                    TextButton(onClick = { nav.popBackStack() }) {
                        Text(det.error ?: "No encontramos el evento", color = Marca.Peligro)
                    }
                }
            }
            composable(
                "artista/{slug}",
                arguments = listOf(navArgument("slug") { type = NavType.StringType }),
            ) { entry ->
                val slug = entry.arguments?.getString("slug").orEmpty()
                val art by vm.artista.collectAsState()
                LaunchedEffect(slug) { vm.cargarArtista(slug) }
                ArtistScreen(
                    artista = art.profile,
                    cargando = art.cargando,
                    error = art.error,
                    onReintentar = { vm.cargarArtista(slug) },
                    onVolver = { nav.popBackStack() },
                    onAbrirEvento = { nav.navigate("evento/${it.slug}") },
                )
            }
            composable("checkout") {
                val chk by vm.checkout.collectAsState()
                CheckoutScreen(
                    eventTitle = chk.eventTitle,
                    seatSummary = chk.seatSummary,
                    estimatedTotal = chk.estimatedTotal,
                    expiresAt = chk.expiresAt,
                    config = chk.config,
                    defaultName = vm.session.userName().orEmpty(),
                    defaultEmail = vm.session.userEmail().orEmpty(),
                    busy = chk.busy,
                    error = chk.error,
                    lastOrder = chk.lastOrder,
                    onPagar = { n, e, p, m, inst -> vm.pagar(n, e, p, m, inst) },
                    onVolver = { nav.popBackStack() },
                    onIrBoletos = {
                        vm.cargarCartera()
                        nav.navigate(Tab.Boletos.route) { launchSingleTop = true }
                    },
                    cantidad = chk.quantity,
                    tipos = chk.buyerTypes,
                    seleccion = chk.typeSelection,
                    cotizacion = chk.quote,
                    cotizando = chk.quoting,
                    errorCotizacion = chk.quoteError,
                    onElegirTipo = vm::elegirTipo,
                    onRecotizar = vm::recotizar,
                )
            }
            composable(Tab.Reventa.route) {
                val r by vm.reventa.collectAsState()
                val cartera by vm.cartera.collectAsState()
                LaunchedEffect(Unit) { vm.cargarReventa() }
                ResaleScreen(
                    listings = r.listings,
                    sales = r.sales,
                    loggedIn = vm.session.isLoggedIn(),
                    cargando = r.cargando,
                    error = r.error,
                    lastCheckout = r.lastCheckout,
                    sellable = cartera.carteras.flatMap { it.tickets }.filter { it.esUtilizable },
                    clabeMasked = r.clabeMasked,
                    clabeMsg = r.clabeMsg,
                    clabeBusy = r.clabeBusy,
                    onRefresh = vm::cargarReventa,
                    onBuy = { id -> vm.comprarReventa(id) },
                    onSell = { id, price -> vm.venderReventa(id, price) },
                    onSaveClabe = vm::guardarClabe,
                    onLoginHint = { nav.navigate(Tab.Cuenta.route) },
                )
            }
            composable(Tab.Cuenta.route) {
                val acc by vm.cuenta.collectAsState()
                PerfilEquipoScreen(
                    nombre = vm.session.userName(),
                    correo = vm.session.userEmail(),
                    rol = nombreDeRol(vm.session.userRole()),
                    organizacion = vm.session.organizationName(),
                    perfilActual = Perfil.COMPRADOR,
                    disponibles = perfilesDisponibles(vm.session.userRole()),
                    onCambiar = vm::cambiarPerfil,
                    onSalir = vm::logout,
                ) {
                    Spacer(Modifier.height(16.dp))
                    // Igual que el pie de la web: dónde comprar en persona.
                    TextButton(onClick = { nav.navigate("puntos") }, modifier = Modifier.heightIn(min = 48.dp)) {
                        Text("Puntos de venta", color = Marca.Dorado, fontSize = 16.sp)
                    }
                }
            }
            composable("puntos") {
                val pts by vm.puntos.collectAsState()
                LaunchedEffect(Unit) { vm.cargarPuntos() }
                PointsOfSaleScreen(
                    ciudades = pts.ciudades,
                    cargando = pts.cargando,
                    error = pts.error,
                    onReintentar = vm::cargarPuntos,
                    onVolver = { nav.popBackStack() },
                )
            }
            composable(
                "espera/{token}",
                arguments = listOf(navArgument("token") { type = NavType.StringType }),
                deepLinks = listOf(
                    navDeepLink { uriPattern = "boletera://espera/{token}" },
                    navDeepLink { uriPattern = "https://*.boletera.mx/espera/{token}" },
                    navDeepLink { uriPattern = "http://localhost:3000/espera/{token}" },
                ),
            ) { entry ->
                val token = entry.arguments?.getString("token").orEmpty()
                val w by vm.waitlist.collectAsState()
                LaunchedEffect(token) { vm.abrirEspera(token) }
                WaitlistClaimScreen(
                    claim = w.claim,
                    cargando = w.cargando,
                    error = w.error,
                    onConvert = { vm.convertirEspera(token) },
                    onPagar = {
                        vm.checkoutDesdeEspera()
                        nav.navigate("checkout")
                    },
                    onVolver = { nav.popBackStack() },
                )
            }
        }
    }
}

private fun deepLinkEspera(uri: Uri?): String? {
    if (uri == null) return null
    val path = uri.path.orEmpty()
    if (path.contains("/espera/")) return path.substringAfterLast('/')
    if (uri.host == "espera") return uri.lastPathSegment
    return null
}

/* ── ViewModel ── */

data class CatalogState(
    val events: List<CatalogEvent> = emptyList(),
    val query: String = "",
    val cargando: Boolean = false,
    val error: String? = null,
)

data class DetailState(
    val event: CatalogEvent? = null,
    val cargando: Boolean = false,
    val error: String? = null,
    val waitingRoomEnabled: Boolean = false,
    val queueStatus: QueueStatus? = null,
    val queueAdmitted: Boolean = false,
    val challengeOpen: Boolean = false,
    val challengeBusy: Boolean = false,
    val challengeError: String? = null,
    val challengeToken: String? = null,
    val pendingChallenge: IssuedPowChallenge? = null,
    val pendingOffer: OfferCard? = null,
    val pendingQty: Int = 1,
    val pendingCode: String = "",
    val pendingBest: Boolean = true,
)

data class CheckoutState(
    val eventId: String = "",
    val eventTitle: String = "",
    val offerId: String? = null,
    val holdIds: List<String> = emptyList(),
    val seatSummary: String = "",
    val estimatedTotal: Double = 0.0,
    val expiresAt: String? = null,
    val config: PaymentConfig? = null,
    val busy: Boolean = false,
    val error: String? = null,
    val lastOrder: CreatedOrder? = null,
    /** Boletos apartados (uno por apartado): lo que se reparte entre general y tipos. */
    val quantity: Int = 0,
    /** Tipos de comprador que aplican a la zona apartada. */
    val buyerTypes: List<BuyerTypeChoice> = emptyList(),
    /** id del tipo -> cuántos boletos; lo no indicado es general. */
    val typeSelection: Map<String, Int> = emptyMap(),
    /** Última cotización del servidor (`pricing/calculate-cart`). */
    val quote: CartQuote? = null,
    val quoting: Boolean = false,
    val quoteError: String? = null,
)

data class ArtistState(
    val profile: ArtistProfile? = null,
    val cargando: Boolean = false,
    val error: String? = null,
)

data class ResaleState(
    val listings: List<ResaleListing> = emptyList(),
    val sales: JSONArray? = null,
    val cargando: Boolean = false,
    val error: String? = null,
    val lastCheckout: ResaleCheckout? = null,
    val clabeMasked: String? = null,
    val clabeMsg: String? = null,
    val clabeBusy: Boolean = false,
)

data class TicketUiState(
    val pdfBusy: Boolean = false,
    val resendBusy: Boolean = false,
    val aviso: String? = null,
    val error: String? = null,
)

data class SesionUi(val logueado: Boolean, val perfil: Perfil)
data class AccountState(val busy: Boolean = false, val error: String? = null, val aviso: String? = null)
data class PuntosState(
    val ciudades: List<CiudadPuntos> = emptyList(),
    val cargando: Boolean = false,
    val error: String? = null,
)
data class WaitlistState(val claim: WaitlistClaim? = null, val cargando: Boolean = false, val error: String? = null)

class AppViewModel(context: android.content.Context) : ViewModel() {
    private val appContext = context.applicationContext
    val session = SessionStore(appContext)
    val api = ApiClient(session)
    private val buyer = BuyerApi(api, session)
    private val walletRepo = WalletRepository(appContext)

    private val _cartera = MutableStateFlow(EstadoCartera())
    val cartera: StateFlow<EstadoCartera> = _cartera
    private val _catalogo = MutableStateFlow(CatalogState())
    val catalogo: StateFlow<CatalogState> = _catalogo
    private val _detalle = MutableStateFlow(DetailState())
    val detalle: StateFlow<DetailState> = _detalle
    private val _checkout = MutableStateFlow(CheckoutState())
    val checkout: StateFlow<CheckoutState> = _checkout
    private val _reventa = MutableStateFlow(ResaleState())
    val reventa: StateFlow<ResaleState> = _reventa
    private val _cuenta = MutableStateFlow(AccountState())
    val cuenta: StateFlow<AccountState> = _cuenta
    private val _waitlist = MutableStateFlow(WaitlistState())
    val waitlist: StateFlow<WaitlistState> = _waitlist
    private val _ticketUi = MutableStateFlow(TicketUiState())
    val ticketUi: StateFlow<TicketUiState> = _ticketUi
    private val _puntos = MutableStateFlow(PuntosState())
    val puntos: StateFlow<PuntosState> = _puntos
    private val _artista = MutableStateFlow(ArtistState())
    val artista: StateFlow<ArtistState> = _artista
    private val _sesion = MutableStateFlow(SesionUi(session.isLoggedIn(), session.perfilActivo()))
    val sesion: StateFlow<SesionUi> = _sesion
    private val _authUi = MutableStateFlow(AuthUi())
    val authUi: StateFlow<AuthUi> = _authUi

    private fun publicarSesion() {
        _sesion.value = SesionUi(session.isLoggedIn(), session.perfilActivo())
    }

    fun limpiarAuth() { _authUi.value = AuthUi() }

    fun entrar(correo: String, contrasena: String) {
        viewModelScope.launch {
            _authUi.value = AuthUi(busy = true)
            try {
                session.login(api, correo, contrasena)
                _authUi.value = AuthUi()
                publicarSesion()
                bootstrap()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                _authUi.value = AuthUi(error = mensajeDeAcceso(e))
            }
        }
    }

    fun crearCuenta(nombre: String, apellido: String, correo: String, celular: String, contrasena: String, preventas: Boolean) {
        viewModelScope.launch {
            _authUi.value = AuthUi(busy = true)
            try {
                session.register(api, nombre, apellido, correo, celular, contrasena, preventas)
                _authUi.value = AuthUi()
                publicarSesion()
                bootstrap()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                _authUi.value = AuthUi(
                    error = if (e is ApiException && e.code == 409) "Ese correo ya tiene cuenta. Entra con tu contraseña."
                    else mensajeDeAcceso(e),
                )
            }
        }
    }

    fun olvideContrasena(correo: String) {
        if (!ReglasRegistro.correoValido(correo)) {
            _authUi.value = AuthUi(error = "Escribe tu correo arriba y vuelve a tocar «¿Olvidaste tu contraseña?».")
            return
        }
        viewModelScope.launch {
            _authUi.value = AuthUi(busy = true)
            runCatching { api.post("auth/forgot-password", JSONObject().put("email", correo.trim()), auth = false) }
            // Misma respuesta exista o no la cuenta: no revela qué correos están registrados.
            _authUi.value = AuthUi(aviso = "Si ese correo tiene cuenta, te mandamos un enlace para crear otra contraseña.")
        }
    }

    /** Relee el rol: si cambió, la interfaz cambia sola. Un 401 devuelve a Entrar. */
    fun refrescarCuenta() {
        viewModelScope.launch {
            try {
                session.refrescarCuenta(api)
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                // Sin señal: se queda con lo guardado.
            }
            publicarSesion()
        }
    }

    fun cambiarPerfil(perfil: Perfil) {
        session.elegirPerfil(perfil)
        publicarSesion()
        if (perfil == Perfil.COMPRADOR) bootstrap()
    }

    private fun mensajeDeAcceso(e: Exception): String = when {
        e is ApiException && e.code == 401 -> "Correo o contraseña incorrectos."
        e is ApiException && e.code == 400 -> e.message
        e is ApiException -> e.message
        else -> "No hay conexión. Revisa tu señal e inténtalo de nuevo."
    }

    private var artistaJob: Job? = null
    private var quoteJob: Job? = null

    fun cargarArtista(slug: String) {
        artistaJob?.cancel()
        // Si ya se ve este artista (al volver de una fecha), se queda a la vista mientras se actualiza.
        val previo = _artista.value.profile?.takeIf { it.slug == slug }
        _artista.value = ArtistState(profile = previo, cargando = true)
        artistaJob = viewModelScope.launch {
            _artista.value = try {
                ArtistState(profile = buyer.artistBySlug(slug))
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                val api = e as? ApiException
                ArtistState(
                    profile = previo,
                    error = if (api?.code == 404) "No encontramos a este artista." else
                        api?.message ?: "Sin señal. Intenta de nuevo.",
                )
            }
        }
    }

    /** Cambia cuántos boletos van con un tipo de comprador y pide al servidor el total nuevo. */
    fun elegirTipo(typeId: String, cantidad: Int) {
        val c = _checkout.value
        val tipo = c.buyerTypes.firstOrNull { it.type.id == typeId }?.type ?: return
        val nueva = cantidad.coerceIn(0, maximoParaTipo(c.quantity, tipo, c.typeSelection))
        val seleccion = c.typeSelection.toMutableMap().apply {
            if (nueva == 0) remove(typeId) else put(typeId, nueva)
        }
        if (seleccion == c.typeSelection) return
        _checkout.value = c.copy(typeSelection = seleccion, quoteError = null, error = null)
        cotizar(espera = 250)
    }

    fun recotizar() = cotizar()

    /**
     * El total sale del servidor (`pricing/calculate-cart`) con los tipos elegidos. Una combinación
     * que no vale vuelve como 400 con el motivo en español y se muestra tal cual.
     */
    private fun cotizar(espera: Long = 0) {
        quoteJob?.cancel()
        val c = _checkout.value
        val offerId = c.offerId
        if (offerId.isNullOrBlank() || c.eventId.isBlank() || c.quantity <= 0) {
            _checkout.value = c.copy(quoting = false)
            return
        }
        // Lo que ya sabemos que no vale se avisa en pantalla sin gastar una llamada.
        if (validarTipos(c.quantity, c.buyerTypes.map { it.type }, c.typeSelection) != null) {
            _checkout.value = c.copy(quoting = false)
            return
        }
        val seleccion = c.typeSelection
        val holds = c.holdIds
        quoteJob = viewModelScope.launch {
            _checkout.value = _checkout.value.copy(quoting = true, quoteError = null)
            try {
                if (espera > 0) kotlinx.coroutines.delay(espera)
                val q = buyer.calculateCart(c.eventId, offerId, c.quantity, seleccion)
                if (_checkout.value.holdIds != holds) return@launch
                _checkout.value = _checkout.value.copy(
                    quote = q,
                    estimatedTotal = q.total,
                    quoting = false,
                    quoteError = null,
                )
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                if (_checkout.value.holdIds != holds) return@launch
                _checkout.value = _checkout.value.copy(
                    quoting = false,
                    // Sin tipos elegidos se conserva el total estimado y se puede pagar igual.
                    quoteError = if (seleccion.isEmpty()) null
                    else (e as? ApiException)?.message ?: "Sin señal para calcular el total. Intenta de nuevo.",
                )
            }
        }
    }

    fun cargarPuntos() {
        if (_puntos.value.cargando) return
        viewModelScope.launch {
            _puntos.value = _puntos.value.copy(cargando = true, error = null)
            _puntos.value = try {
                PuntosState(ciudades = buyer.pointsOfSale())
            } catch (e: Exception) {
                _puntos.value.copy(
                    cargando = false,
                    error = (e as? ApiException)?.message ?: "Sin señal. Intenta de nuevo.",
                )
            }
        }
    }

    fun bootstrap() {
        cargarCartera()
        buscarEventos()
    }

    fun cargarCartera() {
        viewModelScope.launch {
            _cartera.value = _cartera.value.copy(cargando = true, error = null)
            try {
                val mine = runCatching { walletRepo.cargarMine(session.accessToken()) }.getOrNull()
                val ids = walletRepo.ordenesGuardadas().filter { !it.startsWith("mine:") }
                val porOrden = mutableListOf<Wallet>()
                var sync = mine?.sincronizada != false
                for (id in ids) {
                    try {
                        val r = walletRepo.cargar(id, session.accessToken())
                        porOrden += r.wallet
                        if (!r.sincronizada) sync = false
                    } catch (_: Exception) {
                        sync = false
                    }
                }
                val todas = ((mine?.carteras ?: emptyList()) + porOrden)
                    .sortedBy { it.event.startsAt ?: "9999" }
                _cartera.value = EstadoCartera(
                    carteras = todas,
                    cargando = false,
                    sincronizada = sync,
                    aviso = mine?.aviso ?: if (sync) null else "Sin conexión · copias guardadas",
                )
            } catch (e: Exception) {
                _cartera.value = _cartera.value.copy(
                    cargando = false,
                    error = e.message ?: "No se pudo cargar la cartera",
                )
            }
        }
    }

    fun agregarOrden(publicId: String) {
        val limpio = publicId.trim().uppercase()
        viewModelScope.launch {
            _cartera.value = _cartera.value.copy(cargando = true, error = null)
            try {
                val w = walletRepo.descargar(limpio, session.accessToken())
                walletRepo.guardar(w)
                cargarCartera()
            } catch (e: Exception) {
                _cartera.value = _cartera.value.copy(
                    cargando = false,
                    error = (e as? WalletException)?.message
                        ?: "No se pudo añadir. Revisa el código y tu conexión.",
                )
            }
        }
    }

    fun olvidar(publicId: String) {
        walletRepo.olvidar(publicId)
        cargarCartera()
    }

    fun reenviar(wallet: Wallet) {
        viewModelScope.launch {
            try {
                val id = wallet.tickets.firstOrNull()?.orderPublicId ?: wallet.publicId
                if (id.startsWith("mine:")) {
                    _cartera.value = _cartera.value.copy(error = "Abre la orden desde el correo para reenviar.")
                    return@launch
                }
                buyer.resendTickets(id, null)
                _cartera.value = _cartera.value.copy(error = null, aviso = "Reenviamos los boletos al correo de la orden.")
            } catch (e: Exception) {
                _cartera.value = _cartera.value.copy(error = (e as? ApiException)?.message ?: e.message)
            }
        }
    }

    fun transferir(ticketId: String, email: String, message: String, onDone: () -> Unit) {
        viewModelScope.launch {
            try {
                if (!session.isLoggedIn()) {
                    _cartera.value = _cartera.value.copy(error = "Entra a tu cuenta para transferir.")
                    return@launch
                }
                buyer.transferTicket(ticketId, email, message)
                onDone()
                cargarCartera()
            } catch (e: Exception) {
                _cartera.value = _cartera.value.copy(error = (e as? ApiException)?.message ?: e.message)
            }
        }
    }

    fun setQuery(q: String) {
        _catalogo.value = _catalogo.value.copy(query = q)
    }

    fun buscarEventos() {
        viewModelScope.launch {
            _catalogo.value = _catalogo.value.copy(cargando = true, error = null)
            try {
                val list = buyer.listEvents(_catalogo.value.query.ifBlank { null })
                _catalogo.value = _catalogo.value.copy(events = list, cargando = false)
            } catch (e: Exception) {
                _catalogo.value = _catalogo.value.copy(
                    cargando = false,
                    error = (e as? ApiException)?.message ?: "Sin señal. Intenta de nuevo.",
                )
            }
        }
    }

    fun cargarEvento(slug: String) {
        viewModelScope.launch {
            _detalle.value = DetailState(cargando = true)
            try {
                val ev = buyer.eventBySlug(slug)
                val room = runCatching { buyer.waitingRoomConfig(ev.id) }.getOrNull()
                val gated = room?.enabled == true
                var status: QueueStatus? = null
                var admitted = !gated
                if (gated) {
                    val guest = session.ensureGuestSession(api)
                    val stored = session.queuePass(ev.id)
                    if (!stored.isNullOrBlank()) {
                        status = runCatching { buyer.waitingRoomStatus(ev.id, guest) }.getOrNull()
                        if (status?.admitted == true || status?.pass != null) {
                            status?.pass?.let { session.saveQueuePass(ev.id, it) }
                            admitted = true
                        }
                    }
                    if (!admitted) {
                        status = buyer.joinWaitingRoom(ev.id, guest)
                        status.pass?.let { session.saveQueuePass(ev.id, it) }
                        admitted = status.admitted
                        // Sondeo breve hasta admitir o 30 s
                        var n = 0
                        while (!admitted && n < 15) {
                            kotlinx.coroutines.delay(2000)
                            status = buyer.waitingRoomStatus(ev.id, guest)
                            status.pass?.let { session.saveQueuePass(ev.id, it) }
                            admitted = status.admitted
                            _detalle.value = DetailState(
                                event = ev,
                                waitingRoomEnabled = true,
                                queueStatus = status,
                                queueAdmitted = admitted,
                                cargando = false,
                            )
                            n++
                        }
                    }
                }
                _detalle.value = DetailState(
                    event = ev,
                    waitingRoomEnabled = gated,
                    queueStatus = status,
                    queueAdmitted = admitted,
                )
            } catch (e: Exception) {
                _detalle.value = DetailState(error = (e as? ApiException)?.message ?: e.message)
            }
        }
    }

    fun apartar(
        event: CatalogEvent,
        offer: OfferCard,
        qty: Int,
        accessCode: String,
        best: Boolean,
        onOk: () -> Unit,
    ) {
        viewModelScope.launch {
            _detalle.value = _detalle.value.copy(
                cargando = true,
                error = null,
                pendingOffer = offer,
                pendingQty = qty,
                pendingCode = accessCode,
                pendingBest = best,
            )
            try {
                val pass = session.queuePass(event.id)
                val token = _detalle.value.challengeToken
                val hold = if (best) {
                    buyer.createBestAvailableHold(
                        event.id, offer.id, qty, accessCode.ifBlank { null },
                        queuePass = pass, clearanceToken = token,
                    )
                } else {
                    buyer.createGaHold(
                        event.id, offer.id, qty, accessCode.ifBlank { null },
                        queuePass = pass, clearanceToken = token,
                    )
                }
                val config = buyer.paymentConfig(event.id)
                quoteJob?.cancel()
                _checkout.value = CheckoutState(
                    eventId = event.id,
                    eventTitle = event.title,
                    offerId = offer.id,
                    holdIds = hold.holdIds,
                    seatSummary = hold.resumen(),
                    estimatedTotal = offer.allInPrice * hold.holdIds.size.coerceAtLeast(qty),
                    expiresAt = hold.expiresAt,
                    config = config,
                    quantity = hold.holdIds.size.takeIf { it > 0 } ?: qty,
                    buyerTypes = tiposParaZona(event, offer),
                )
                // El estimado de arriba se reemplaza en cuanto responde el servidor.
                cotizar()
                _detalle.value = _detalle.value.copy(cargando = false, challengeOpen = false)
                onOk()
            } catch (e: Exception) {
                if (isChallengeRequired(e)) {
                    val apiEx = e as? ApiException
                    _detalle.value = _detalle.value.copy(
                        cargando = false,
                        challengeOpen = true,
                        challengeError = apiEx?.message ?: "Confirma que eres una persona para continuar.",
                        pendingChallenge = apiEx?.challenge ?: parseChallengeFromBody(apiEx?.body),
                    )
                } else {
                    _detalle.value = _detalle.value.copy(cargando = false, error = mensajeHoldError(e))
                }
            }
        }
    }

    fun sondearFila() {
        val ev = _detalle.value.event ?: return
        if (!_detalle.value.waitingRoomEnabled || _detalle.value.queueAdmitted) return
        viewModelScope.launch {
            try {
                val guest = session.ensureGuestSession(api)
                val status = buyer.waitingRoomStatus(ev.id, guest)
                status.pass?.let { session.saveQueuePass(ev.id, it) }
                _detalle.value = _detalle.value.copy(
                    queueStatus = status,
                    queueAdmitted = status.admitted,
                    error = null,
                )
            } catch (e: Exception) {
                _detalle.value = _detalle.value.copy(error = (e as? ApiException)?.message ?: e.message)
            }
        }
    }

    fun cancelarReto() {
        _detalle.value = _detalle.value.copy(challengeOpen = false, challengeBusy = false, challengeError = null)
    }

    fun resolverReto(onOk: () -> Unit) {
        val d = _detalle.value
        val event = d.event ?: return
        val offer = d.pendingOffer ?: return
        viewModelScope.launch {
            _detalle.value = d.copy(challengeBusy = true, challengeError = null)
            try {
                val guest = session.ensureGuestSession(api)
                val issued = d.pendingChallenge
                    ?: throw Exception("Falta el reto. Intenta apartar de nuevo.")
                val token = HumanChallengeSolver.solve(api, guest, issued)
                _detalle.value = _detalle.value.copy(
                    challengeToken = token,
                    pendingChallenge = null,
                    challengeBusy = false,
                    challengeOpen = false,
                )
                apartar(event, offer, d.pendingQty, d.pendingCode, d.pendingBest, onOk)
            } catch (e: Exception) {
                _detalle.value = _detalle.value.copy(
                    challengeBusy = false,
                    challengeError = e.message ?: "No se pudo confirmar el reto.",
                )
            }
        }
    }

    fun pagar(name: String, email: String, phone: String, method: String, installments: Int?) {
        val c = _checkout.value
        if (c.holdIds.isEmpty()) {
            _checkout.value = c.copy(error = "El apartado venció. Vuelve a la ficha.")
            return
        }
        if (c.quoting) return
        // Mismo aviso que ve la pantalla: nada se envía si el servidor lo rechazaría.
        validarTipos(c.quantity, c.buyerTypes.map { it.type }, c.typeSelection)?.let {
            _checkout.value = c.copy(error = it)
            return
        }
        viewModelScope.launch {
            _checkout.value = c.copy(busy = true, error = null)
            try {
                val order = buyer.createOrder(
                    eventId = c.eventId,
                    holdIds = c.holdIds,
                    offerId = c.offerId,
                    buyerName = name,
                    buyerEmail = email,
                    buyerPhone = phone.ifBlank { null },
                    paymentMethod = method,
                    installments = installments,
                    buyerTypes = buyerTypeLines(c.offerId, c.typeSelection),
                )
                order.accessToken?.let { /* guest access token kept client-side if needed */ }
                // Si pagó de contado sin redirect, refrescar cartera.
                if (order.paymentAction?.redirectUrl.isNullOrBlank() &&
                    order.paymentAction?.reference.isNullOrBlank()
                ) {
                    runCatching { walletRepo.descargar(order.publicId, order.accessToken) }
                        .onSuccess { walletRepo.guardar(it) }
                    cargarCartera()
                } else if (!order.accessToken.isNullOrBlank()) {
                    runCatching { walletRepo.descargar(order.publicId, order.accessToken) }
                        .getOrNull()?.let { /* still pending */ }
                }
                _checkout.value = _checkout.value.copy(busy = false, lastOrder = order)
            } catch (e: Exception) {
                _checkout.value = _checkout.value.copy(
                    busy = false,
                    error = (e as? ApiException)?.message ?: e.message,
                )
            }
        }
    }

    fun cargarReventa() {
        viewModelScope.launch {
            _reventa.value = _reventa.value.copy(cargando = true, error = null)
            try {
                val list = buyer.listResale()
                val sales = if (session.isLoggedIn()) runCatching { buyer.myResaleSales() }.getOrNull() else null
                val clabe = if (session.isLoggedIn()) runCatching { buyer.getResaleClabe().clabe }.getOrNull() else null
                _reventa.value = ResaleState(
                    listings = list,
                    sales = sales,
                    cargando = false,
                    clabeMasked = clabe,
                )
            } catch (e: Exception) {
                _reventa.value = _reventa.value.copy(
                    cargando = false,
                    error = (e as? ApiException)?.message ?: "No se pudo cargar la reventa.",
                )
            }
        }
    }

    fun guardarClabe(clabe: String) {
        viewModelScope.launch {
            _reventa.value = _reventa.value.copy(clabeBusy = true, clabeMsg = null, error = null)
            try {
                val saved = buyer.saveResaleClabe(clabe)
                _reventa.value = _reventa.value.copy(
                    clabeBusy = false,
                    clabeMasked = saved.clabe,
                    clabeMsg = "CLABE guardada para tus depósitos de reventa.",
                )
            } catch (e: Exception) {
                _reventa.value = _reventa.value.copy(
                    clabeBusy = false,
                    clabeMsg = (e as? ApiException)?.message ?: "No se guardó la CLABE.",
                )
            }
        }
    }

    fun limpiarTicketUi() {
        _ticketUi.value = TicketUiState()
    }

    fun descargarPdf(wallet: Wallet, ticket: WalletTicket) {
        viewModelScope.launch {
            _ticketUi.value = TicketUiState(pdfBusy = true)
            try {
                val publicId = ticket.orderPublicId ?: wallet.publicId
                if (publicId.startsWith("mine:")) {
                    _ticketUi.value = TicketUiState(error = "Abre la orden desde el correo para el PDF.")
                    return@launch
                }
                val bytes = buyer.ticketsPdfBytes(publicId, null)
                val dir = java.io.File(appContext.cacheDir, "pdfs").apply { mkdirs() }
                val file = java.io.File(dir, "boletos-$publicId.pdf")
                file.writeBytes(bytes)
                lastPdfFile = file
                _ticketUi.value = TicketUiState(
                    aviso = "PDF guardado (${bytes.size / 1024} KB). Ábrelo con la app de documentos.",
                )
            } catch (e: Exception) {
                _ticketUi.value = TicketUiState(error = (e as? ApiException)?.message ?: e.message)
            }
        }
    }

    @Volatile var lastPdfFile: java.io.File? = null

    fun reenviarDesdeBoleto(wallet: Wallet) {
        viewModelScope.launch {
            _ticketUi.value = TicketUiState(resendBusy = true)
            try {
                val id = wallet.tickets.firstOrNull()?.orderPublicId ?: wallet.publicId
                if (id.startsWith("mine:")) {
                    _ticketUi.value = TicketUiState(error = "Abre la orden desde el correo para reenviar.")
                    return@launch
                }
                buyer.resendTickets(id, null)
                _ticketUi.value = TicketUiState(aviso = "Reenviamos los boletos al correo de la orden.")
            } catch (e: Exception) {
                _ticketUi.value = TicketUiState(error = (e as? ApiException)?.message ?: e.message)
            }
        }
    }

    fun comprarReventa(listingId: String) {
        viewModelScope.launch {
            try {
                val co = buyer.buyResale(listingId)
                _reventa.value = _reventa.value.copy(lastCheckout = co, error = null)
            } catch (e: Exception) {
                _reventa.value = _reventa.value.copy(error = (e as? ApiException)?.message ?: e.message)
            }
        }
    }

    fun venderReventa(ticketId: String, price: Double) {
        viewModelScope.launch {
            try {
                buyer.createResaleListing(ticketId, price)
                cargarReventa()
            } catch (e: Exception) {
                _reventa.value = _reventa.value.copy(error = (e as? ApiException)?.message ?: e.message)
            }
        }
    }

    fun login(email: String, password: String) {
        viewModelScope.launch {
            _cuenta.value = AccountState(busy = true)
            try {
                session.login(api, email, password)
                _cuenta.value = AccountState(aviso = "Sesión iniciada")
                cargarCartera()
            } catch (e: Exception) {
                _cuenta.value = AccountState(
                    error = when {
                        e is ApiException && e.code == 401 -> "Correo o contraseña incorrectos."
                        else -> (e as? ApiException)?.message ?: "No se pudo entrar. Revisa tu conexión."
                    },
                )
            }
        }
    }

    fun logout() {
        session.logout()
        _cuenta.value = AccountState()
        _authUi.value = AuthUi(aviso = "Cerraste sesión. Tus boletos guardados siguen en el teléfono.")
        publicarSesion()
    }

    fun unirseEspera(eventId: String, offerId: String?, onOk: () -> Unit) {
        viewModelScope.launch {
            try {
                val email = session.userEmail()
                    ?: _cuenta.value.let { null }
                val mail = email ?: return@launch run {
                    _cuenta.value = AccountState(error = "Indica tu correo entrando a la cuenta o en el formulario web.")
                    onOk()
                }
                buyer.joinWaitlist(eventId, mail, offerId, 1)
                _cuenta.value = AccountState(aviso = "Te apuntamos a la lista de espera.")
                onOk()
            } catch (e: Exception) {
                _detalle.value = _detalle.value.copy(error = (e as? ApiException)?.message ?: e.message)
            }
        }
    }

    fun abrirEspera(token: String) {
        viewModelScope.launch {
            _waitlist.value = WaitlistState(cargando = true)
            try {
                _waitlist.value = WaitlistState(claim = buyer.waitlistClaim(token))
            } catch (e: Exception) {
                _waitlist.value = WaitlistState(error = (e as? ApiException)?.message ?: e.message)
            }
        }
    }

    fun convertirEspera(token: String) {
        viewModelScope.launch {
            _waitlist.value = _waitlist.value.copy(cargando = true, error = null)
            try {
                buyer.convertWaitlistClaim(token)
                _waitlist.value = WaitlistState(claim = buyer.waitlistClaim(token))
            } catch (e: Exception) {
                _waitlist.value = _waitlist.value.copy(
                    cargando = false,
                    error = (e as? ApiException)?.message ?: e.message,
                )
            }
        }
    }

    fun checkoutDesdeEspera() {
        val claim = _waitlist.value.claim ?: return
        val eventId = claim.eventId ?: return
        viewModelScope.launch {
            val config = runCatching { buyer.paymentConfig(eventId) }.getOrNull()
            _checkout.value = CheckoutState(
                eventId = eventId,
                eventTitle = claim.eventTitle.orEmpty(),
                offerId = claim.offerId,
                holdIds = claim.holdIds,
                seatSummary = "${claim.holdIds.size} boleto(s) · lista de espera",
                estimatedTotal = 0.0,
                expiresAt = claim.expiresAt,
                config = config,
                quantity = claim.holdIds.size,
            )
            cotizar()
        }
    }

    class Factory(private val context: android.content.Context) : ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : ViewModel> create(modelClass: Class<T>): T = AppViewModel(context) as T
    }
}
