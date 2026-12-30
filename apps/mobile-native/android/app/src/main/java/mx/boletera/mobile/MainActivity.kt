package mx.boletera.mobile

import mx.boletera.mobile.data.Aparato
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import mx.boletera.mobile.ui.comun.Apariencia
import mx.boletera.mobile.ui.comun.Tipo
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.ventana
import mx.boletera.mobile.ui.comun.DosPaneles
import mx.boletera.mobile.ui.comun.AvisoBT
import mx.boletera.mobile.ui.comun.DatosFila
import mx.boletera.mobile.ui.comprador.Adaptable
import mx.boletera.mobile.ui.v4.V4EnModulo
import mx.boletera.mobile.ui.v4.V4GuardadosScreen
import mx.boletera.mobile.ui.v4.V4DatosYSeguridadScreen
import mx.boletera.mobile.ui.v4.V4MisComprasScreen
import mx.boletera.mobile.ui.comprador.BloqueoDeBoletoScreen
import mx.boletera.mobile.avisos.BloqueoDeBoletos
import mx.boletera.mobile.avisos.Recordatorios
import mx.boletera.mobile.data.eventosRecordables
import mx.boletera.mobile.ui.comprador.HojaDeTitular
import mx.boletera.mobile.ui.comun.abrirEnCalendario
import mx.boletera.mobile.ui.comun.abrirEnMapa
import mx.boletera.mobile.data.CuentaApi
import mx.boletera.mobile.ui.v4.V4AcercaDeScreen
import mx.boletera.mobile.ui.comprador.ActualizarAppScreen
import mx.boletera.mobile.ui.comprador.AvisoDeVersion
import mx.boletera.mobile.ui.comprador.abrirTienda
import mx.boletera.mobile.ui.v4.V4AjustesScreen
import mx.boletera.mobile.ui.v4.V4LicenciasScreen
import mx.boletera.mobile.ui.comprador.PerfilCompradorScreen
import mx.boletera.mobile.ui.comprador.cifrasComprador
import mx.boletera.mobile.ui.comprador.ventasActivas
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.background
import androidx.compose.material3.*
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.ui.graphics.toArgb
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.ViewModel
import androidx.lifecycle.repeatOnLifecycle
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
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.withContext
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import mx.boletera.mobile.data.*
import mx.boletera.mobile.ui.*
import mx.boletera.mobile.ui.mapa.FaseAsientos
import mx.boletera.mobile.ui.mapa.FaseMapa
import mx.boletera.mobile.ui.mapa.MapaUi
import mx.boletera.mobile.ui.comprador.BarraComprador
import mx.boletera.mobile.ui.comprador.RielComprador
import mx.boletera.mobile.ui.comprador.urlImagen
import mx.boletera.mobile.ui.comprador.boletosDeHoy
import mx.boletera.mobile.ui.comprador.quitarChip
import mx.boletera.mobile.ui.comprador.recientesCon
import mx.boletera.mobile.ui.comprador.BuscarState
import mx.boletera.mobile.ui.comprador.FiltroInicio
import mx.boletera.mobile.ui.ElegirPerfilPantalla
import mx.boletera.mobile.ui.LocalElegirPerfil
import mx.boletera.mobile.ui.v4.V4Acceso
import mx.boletera.mobile.ui.v4.V4SinJuntosHoja
import mx.boletera.mobile.ui.v4.V4BarraDelShell
import mx.boletera.mobile.ui.v4.V4BoletoScreen
import mx.boletera.mobile.ui.v4.V4BoletosScreen
import mx.boletera.mobile.ui.v4.V4BuscarScreen
import mx.boletera.mobile.ui.v4.V4InicioLogica
import mx.boletera.mobile.ui.v4.V4InicioScreen
import mx.boletera.mobile.ui.v4.V4PagoScreen
import mx.boletera.mobile.ui.v4.V4PerfilCartel
import mx.boletera.mobile.ui.v4.V4PerfilLogica
import mx.boletera.mobile.ui.v4.V4CuantosPorFuente
import mx.boletera.mobile.ui.v4.V4GustosLogica
import mx.boletera.mobile.ui.v4.V4GustosTienda
import mx.boletera.mobile.ui.v4.V4MisGustosScreen
import mx.boletera.mobile.ui.v4.V4PerfilScreen
import mx.boletera.mobile.ui.v4.V4Piel
import mx.boletera.mobile.ui.v4.V4PrimeraVezScreen
import mx.boletera.mobile.ui.v4.V4SenalesDeGusto
import mx.boletera.mobile.ui.v4.V4CartelDeReventa
import mx.boletera.mobile.ui.v4.V4AbonoPagoScreen
import mx.boletera.mobile.data.MembresiaApi
import mx.boletera.mobile.ui.MembresiaControl
import mx.boletera.mobile.ui.v4.V4AbonosScreen
import mx.boletera.mobile.ui.v4.V4MembresiaScreen
import mx.boletera.mobile.ui.v4.V4PalabrasDePago
import mx.boletera.mobile.ui.v4.V4ConfirmarCorreo
import mx.boletera.mobile.ui.v4.V4EntradaComprador
import mx.boletera.mobile.ui.v4.LocalAbrirRecinto
import mx.boletera.mobile.ui.v4.V4RecintoScreen
import mx.boletera.mobile.ui.v4.V4RielDelComprador
import mx.boletera.mobile.ui.v4.V4Paleta
import mx.boletera.mobile.ui.v4.V4
import mx.boletera.mobile.ui.comun.inicialesDe
import mx.boletera.mobile.ui.v4.V4EsperaScreen
import mx.boletera.mobile.ui.v4.V4HojaDeTransferencia
import mx.boletera.mobile.ui.v4.V4TransferenciasScreen
import mx.boletera.mobile.ui.v4.V4ResultadoDePago
import mx.boletera.mobile.ui.v4.V4ReventaClabe
import mx.boletera.mobile.ui.v4.V4ReventaCompra
import mx.boletera.mobile.ui.v4.V4ReventaLogica
import mx.boletera.mobile.ui.v4.V4ReventaPublicacion
import mx.boletera.mobile.ui.v4.V4ReventaScreen
import mx.boletera.mobile.ui.v4.V4Vendible
import mx.boletera.mobile.ui.v4.v4PestanasComprador
import mx.boletera.mobile.ui.comprador.RespuestaInteligente
import mx.boletera.mobile.ui.comprador.VisualEvento
import mx.boletera.mobile.ui.comprador.aCard
import mx.boletera.mobile.ui.comprador.busquedaInteligente
import mx.boletera.mobile.ui.comprador.diaYHora
import mx.boletera.mobile.ui.comprador.eventoYaPaso
import mx.boletera.mobile.ui.comprador.itemsBarra
import mx.boletera.mobile.ui.comprador.boletosEnHoras
import mx.boletera.mobile.ui.comprador.boletosProximos
import mx.boletera.mobile.ui.comprador.tintaDeEvento
import mx.boletera.mobile.ui.admin.AdminApp
import mx.boletera.mobile.ui.promotor.PromotorApp
import mx.boletera.mobile.ui.puerta.PuertaApp
import mx.boletera.mobile.ui.taquilla.TaquillaApp
import org.json.JSONArray
import org.json.JSONObject
import androidx.activity.compose.BackHandler
import android.widget.Toast
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.displayCutout
import androidx.compose.foundation.layout.union
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.isImeVisible
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.ui.Alignment
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.compose.ui.unit.sp
import mx.boletera.mobile.ui.comun.Ph
import mx.boletera.mobile.ui.comun.escribirCorreo

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        // Arranque: fondo negro con la placa 3D del ícono (negra con filo dorado); al terminar pasa al tema negro (sin salto gris).
        installSplashScreen()
        super.onCreate(savedInstanceState)
        AvisoDeFallas.instalar(this)
        // De borde a borde: el contenido pasa bajo las barras del sistema. El color de las barras y el
        // de sus íconos los pone `TemaDePerfil` según la piel del perfil que esté abierto.
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.dark(android.graphics.Color.TRANSPARENT),
            navigationBarStyle = SystemBarStyle.dark(android.graphics.Color.TRANSPARENT),
        )
        Apariencia.iniciar(this)
        mx.boletera.mobile.data.Aparato.esTableta = resources.configuration.smallestScreenWidthDp >= 600
        // El fondo de la ventana sigue el tema ELEGIDO (Apariencia), no el negro fijo de themes.xml: con Marfil la app
        // ya no arranca negra y salta a claro. Se pone antes del primer cuadro y se mantiene al cambiar de tema.
        pintarFondoDeVentana(Apariencia.resolverOscuro(sistemaEnOscuro()))
        // Si la app estuvo cerrada y pasó la hora `expiresAt` de las claves de la puerta, se borran al abrir.
        Thread { LimpiezaLocal.barrerPuerta(applicationContext) }.start()
        setContent {
            val oscuro = Apariencia.resolverOscuro(isSystemInDarkTheme())
            SideEffect { pintarFondoDeVentana(oscuro) }
            BoleteraTheme {
                Surface(color = Marca.Fondo) {
                    RaizApp(initialIntent = intent)
                }
            }
        }
    }

    private fun sistemaEnOscuro(): Boolean =
        (resources.configuration.uiMode and android.content.res.Configuration.UI_MODE_NIGHT_MASK) ==
            android.content.res.Configuration.UI_MODE_NIGHT_YES

    private fun pintarFondoDeVentana(oscuro: Boolean) {
        val fondo = if (oscuro) BtTemas.Noche.canvas else BtTemas.Marfil.canvas
        window.setBackgroundDrawable(android.graphics.drawable.ColorDrawable(fondo.toArgb()))
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
    }
}

/** Destinos de la barra del comprador: Inicio · Buscar · Boletos · Perfil. La reventa ya no es pestaña. */
private sealed class Tab(val route: String) {
    data object Inicio : Tab("inicio")
    data object Buscar : Tab("buscar")
    data object Boletos : Tab("boletos")
    data object Perfil : Tab("perfil")
}

/** Pestañas del comprador que ya se ven con el diseño v4 (barra inferior incluida). Crece conforme se aprueba cada pantalla. */
private val PESTANAS_V4 = setOf(Tab.Inicio.route, Tab.Buscar.route, Tab.Boletos.route, Tab.Perfil.route)

/** Las subpantallas de Perfil: en tableta y teléfono acostado conservan el riel con «Perfil» marcado. */
private val SUBPANTALLAS_DE_PERFIL = setOf("gustos", "guardados", "compras", "datos", "ajustes", "acerca", "licencias", "transferencias")

/**
 * Las pantallas que ya se dibujan con su propio fondo v4 (Marfil o Noche) pero que no son «a sangre»: el margen de la barra de
 * estado lo pone el Scaffold y debe ser del mismo color que la pantalla (no el crema de siempre).
 */
private fun esPantallaV4ConMargen(ruta: String): Boolean =
    ruta in SUBPANTALLAS_DE_PERFIL || ruta == "primera-vez" || ruta.startsWith("espera/") || ruta.startsWith("abonos") || ruta.startsWith("abono-pago/") ||
        ruta.startsWith("membresia") ||
        ruta.startsWith("reventa")

/** Las que además pintan el color de su módulo hasta la orilla de arriba: el margen de la barra de estado lo ponen ellas. */
private fun pintaBajoElReloj(ruta: String): Boolean =
    ruta in SUBPANTALLAS_DE_PERFIL || ruta.startsWith("abonos") || ruta.startsWith("abono-pago/") || ruta.startsWith("membresia") || ruta.startsWith("reventa")

/** Ficha del evento; `oferta` y `cantidad` solo llegan desde el aviso de la lista de espera. */
private const val RUTA_EVENTO = "evento/{slug}?oferta={oferta}&cantidad={cantidad}"

/** Abonos de temporada; `tab=mis` abre «Mis abonos». */
private const val RUTA_ABONOS = "abonos?tab={tab}"

/** Reventa: se entra desde un boleto (Vender), desde la ficha del evento o desde el perfil. */
private const val RUTA_REVENTA = "reventa?ticket={ticket}&evento={evento}&eventoId={eventoId}&tab={tab}"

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
    val googleDisponible by vm.googleDisponible.collectAsState()
    val avisoContrasenaQuitada by vm.avisoContrasenaQuitada.collectAsState()
    val vencida by vm.sesionVencida.collectAsState()
    val codigo by vm.codigo.collectAsState()
    // Los carteles de la cartelera real para la portada de Entrar (la cartelera es pública: llega antes de entrar).
    val catalogoDeEntrada by vm.catalogo.collectAsState()
    val cartelesDeEntrada = remember(catalogoDeEntrada.events) {
        catalogoDeEntrada.events.mapNotNull { urlImagen(it.image, BuildConfig.WEB_BASE_URL, 480) }.distinct().take(9)
    }
    val olvideEnviado by vm.olvideEnviado.collectAsState()
    // El arranque con la placa se ve una vez por apertura, solo si no hay sesión (con sesión se abre directo en la app).
    var arranqueVisto by rememberSaveable { mutableStateOf(false) }
    // El selector de Google se dibuja sobre la Activity: la llamada sale de aquí (y se cancela si la pantalla se va),
    // no del ViewModel, que no debe guardar una Activity.
    val actividad = LocalContext.current
    val alcance = rememberCoroutineScope()
    val alGoogle: () -> Unit = {
        alcance.launch {
            vm.entrarConGoogle { nonce -> pedirTokenDeGoogle(actividad, BuildConfig.GOOGLE_WEB_CLIENT_ID.trim(), nonce) }
        }
    }

    LaunchedEffect(sesion.logueado) { if (sesion.logueado) vm.refrescarCuenta() }

    // ¿Esta versión ya no puede operar? Al abrir y cada vez que la app vuelve al frente (con pausa de 30 min en el ViewModel).
    val estadoDeVersion by vm.version.collectAsState()
    val ciclo = androidx.lifecycle.compose.LocalLifecycleOwner.current.lifecycle
    DisposableEffect(ciclo) {
        val observador = androidx.lifecycle.LifecycleEventObserver { _, evento ->
            if (evento == androidx.lifecycle.Lifecycle.Event.ON_START) vm.comprobarVersion()
        }
        ciclo.addObserver(observador)
        onDispose { ciclo.removeObserver(observador) }
    }
    (estadoDeVersion as? EstadoDeVersion.Obligatoria)?.let { obligatoria ->
        TemaDePerfil(Perfil.COMPRADOR) { ActualizarAppScreen(obligatoria.mensaje, obligatoria.urlTienda) }
        return
    }

    if (!sesion.logueado) {
        val esEquipo = vencida != null && vencida?.perfil != Perfil.COMPRADOR
        // Si venció la sesión de una persona del equipo, Entrar usa la piel sobria de su interfaz y dice «Tu sesión venció».
        TemaDePerfil(vencida?.perfil ?: Perfil.COMPRADOR) {
            if (esEquipo) {
                // El equipo (taquilla, puerta, promotor, admin) sigue entrando con contraseña: su turno y su cola siguen en el teléfono.
                LoginScreen(
                    ui = authUi,
                    onEntrar = vm::entrar,
                    onOlvide = vm::olvideContrasena,
                    onCrearCuenta = { },
                    googleDisponible = googleDisponible,
                    onGoogle = alGoogle,
                    vencida = vencida,
                )
            } else if (!arranqueVisto && codigo.pendiente == null && vencida == null) {
                SplashMarca { arranqueVisto = true }
            } else {
                V4EntradaComprador(
                    carteles = cartelesDeEntrada,
                    ui = authUi,
                    codigo = codigo,
                    olvideEnviado = olvideEnviado,
                    vencida = vencida,
                    googleDisponible = googleDisponible,
                    onPedirCodigo = vm::pedirCodigo,
                    onVerificar = vm::verificarCodigo,
                    onReenviar = vm::reenviarCodigo,
                    onVolverDeCodigo = vm::volverDeCodigo,
                    onCrear = vm::crearCuentaConCodigo,
                    onEntrarConClave = vm::entrar,
                    onOlvide = vm::olvideContrasena,
                    onVolverDeOlvide = vm::volverDeOlvide,
                    onGoogle = alGoogle,
                    onOtraCuenta = vm::usarOtraCuenta,
                    onLimpiar = vm::limpiarAuth,
                )
            }
        }
        return
    }

    // Administra y además vende o escanea: antes de abrir nada, con qué perfil entra.
    if (sesion.debeElegirPerfil) {
        TemaDePerfil(Perfil.COMPRADOR) {
            ElegirPerfilPantalla(perfilesDisponibles(vm.session.userRole()), actual = null, onCerrar = null, onElegir = vm::cambiarPerfil)
        }
        return
    }

    var eligiendoPerfil by rememberSaveable(sesion.perfil) { mutableStateOf(false) }
    CompositionLocalProvider(LocalElegirPerfil provides { eligiendoPerfil = true }) { TemaDePerfil(sesion.perfil) {
        // Se ligó Google a una cuenta con correo sin verificar: el servidor le quitó la contraseña. Se avisa UNA vez.
        if (avisoContrasenaQuitada) {
            AvisoBT(
                titulo = "Tu cuenta ahora entra con Google",
                mensaje = "Si quieres contraseña, usa «¿Olvidaste tu contraseña?» en la pantalla de Entrar.",
                onEntendido = vm::cerrarAvisoContrasenaQuitada,
            )
        }
        // Comprador y Admin dicen además en qué pantalla están.
        LaunchedEffect(sesion.perfil) { AvisoDeFallas.pantalla = "/" + sesion.perfil.name.lowercase() }
        when (sesion.perfil) {
            Perfil.COMPRADOR -> BoleteraApp(initialIntent = initialIntent, vm = vm)
            // La piel v4 cubre todo el administrador: sin ella, los estados y botones v4 de «Mi organización» salían claros en Noche.
            Perfil.ADMIN -> V4Piel { AdminApp(vm.api, vm.session, vm::cambiarPerfil, vm::logout) }
            Perfil.PROMOTOR -> PromotorApp(vm.api, vm.session, vm::cambiarPerfil, vm::logout)
            Perfil.TAQUILLA -> TaquillaApp(vm.api, vm.session, vm::cambiarPerfil, vm::logout)
            Perfil.PUERTA -> PuertaApp(vm.api, vm.session, vm::cambiarPerfil, vm::logout)
        }
        // Confirmar el correo va encima de la app, sin perder dónde estaba la persona.
        val confirmandoCorreo by vm.confirmandoCorreo.collectAsState()
        if (confirmandoCorreo) {
            Dialog(
                onDismissRequest = vm::cerrarConfirmacionDeCorreo,
                properties = DialogProperties(usePlatformDefaultWidth = false),
            ) {
                V4ConfirmarCorreo(codigo, authUi.error, vm::verificarCodigo, vm::reenviarCodigo, vm::cerrarConfirmacionDeCorreo)
            }
        }
        if (eligiendoPerfil) {
            Dialog(
                onDismissRequest = { eligiendoPerfil = false },
                properties = DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false),
            ) {
                ElegirPerfilPantalla(
                    perfilesDisponibles(vm.session.userRole()),
                    actual = sesion.perfil,
                    onCerrar = { eligiendoPerfil = false },
                    onElegir = { p ->
                        eligiendoPerfil = false
                        if (p != sesion.perfil) vm.cambiarPerfil(p)
                    },
                )
            }
        }
    } }
}

@Composable
private fun BoleteraApp(initialIntent: Intent?, vm: AppViewModel) {
    val ctx = LocalContext.current
    val nav = rememberNavController()
    // La compra que se abre al entrar a «Mis compras» desde el aviso de «compra en proceso» del pago; se suelta al salir de ahí.
    var folioDeCompraAbierta by remember { mutableStateOf<String?>(null) }
    // Compras, transferencias y datos de la cuenta: un solo cliente por pantalla abierta, con la sesión del teléfono.
    val cuentaApi = remember(vm) { CuentaApi(vm.api) }
    // Los recordatorios (un día y dos horas antes) se ajustan solos cada vez que la cartera cambia.
    val cartera0 by vm.cartera.collectAsState()
    LaunchedEffect(cartera0.carteras) {
        Recordatorios.actualizarEventos(ctx.applicationContext, eventosRecordables(cartera0.carteras, System.currentTimeMillis()))
    }
    val backStack by nav.currentBackStackEntryAsState()
    val route = backStack?.destination?.route.orEmpty()
    // El patrón de la ruta («event/{slug}»), no la dirección con el evento.
    LaunchedEffect(route) { if (route.isNotEmpty()) AvisoDeFallas.pantalla = "/comprador/" + route.substringBefore('?') }
    val cartera by vm.cartera.collectAsState()
    val catalogo by vm.catalogo.collectAsState()
    val tabs = listOf(Tab.Inicio, Tab.Buscar, Tab.Boletos, Tab.Perfil)
    // Con el teclado abierto (escribiendo en Buscar) la barra se esconde: no se monta sobre las teclas.
    @OptIn(ExperimentalLayoutApi::class)
    val tecladoAbierto = WindowInsets.isImeVisible
    // Teléfono horizontal o pantalla de 600 dp o más (tableta, también en vertical): la barra de abajo pasa a un
    // riel a la izquierda. Se decide por el ancho en dp, no por la orientación (r2 G-07).
    val pantalla = androidx.compose.ui.platform.LocalConfiguration.current
    val horizontal = Adaptable.usaRiel(pantalla.screenWidthDp.toFloat(), pantalla.screenHeightDp.toFloat())
    val showBar = tabs.any { route == it.route } && !(tecladoAbierto && route == Tab.Buscar.route)
    // «Ahora» se relee cuando cambia la pantalla o la cartera: basta para la insignia y los filtros.
    val ahora = remember(route, cartera.carteras, catalogo.events) { System.currentTimeMillis() }
    // La barra solo enseña un punto en Boletos cuando hay un evento en las próximas 24 h (SISTEMA-V2 §3.4).
    val proximos = remember(cartera.carteras, ahora) { boletosEnHoras(cartera.carteras, ahora, 24) }
    val barra = remember(proximos) { itemsBarra(proximos) }
    // Cartel y tinta de cada evento, a partir de la cartelera ya descargada (la cartera no trae imagen).
    val visual: (String) -> VisualEvento = remember(catalogo.events) {
        { id ->
            val e = catalogo.events.firstOrNull { it.id == id }
            VisualEvento(e?.image, tintaDeEvento(e?.category, id))
        }
    }

    fun irATab(ruta: String) {
        nav.navigate(ruta) {
            popUpTo(Tab.Inicio.route) { saveState = true }
            launchSingleTop = true
            restoreState = true
        }
    }

    /**
     * Sale de una compra que ya existe. El evento y el pago se descartan: `irATab` los guardaría y la pestaña «Inicio» los
     * restauraría, así que tocarla (o «Seguir explorando») regresaba a «¡Listo!».
     */
    fun salirDeLaCompra(ruta: String) {
        nav.popBackStack(Tab.Inicio.route, inclusive = false)
        if (ruta != Tab.Inicio.route) irATab(ruta)
    }

    LaunchedEffect(Unit) {
        vm.bootstrap()
        deepLinkEspera(initialIntent?.data)?.let { nav.navigate("espera/$it") }
    }

    // La app abre en Boletos si hay un evento en menos de 48 h (una sola vez por arranque, y solo si la persona sigue en
    // Inicio y no entró por un enlace): lo que necesita en la puerta es el QR, no la cartelera (SISTEMA-V2 §3.4).
    var abrioEnBoletos by rememberSaveable { mutableStateOf(false) }
    LaunchedEffect(cartera.carteras, cartera.cargando, initialIntent?.data) {
        if (!abrioEnBoletos && cartera.carteras.isNotEmpty() && !cartera.cargando && initialIntent?.data == null) {
            abrioEnBoletos = true
            val hay = boletosEnHoras(cartera.carteras, System.currentTimeMillis(), 48) > 0
            if (hay && nav.currentBackStackEntry?.destination?.route == Tab.Inicio.route) irATab(Tab.Boletos.route)
        }
    }

    // «¿Qué te gusta ver?» y «Para ti»: todo se calcula en el teléfono con lo que la app ya bajó (`V4GustosLogica`).
    val misGustos by vm.gustos.gustos.collectAsState()
    val usuarioDeGustos = vm.session.userId()
    LaunchedEffect(usuarioDeGustos) { vm.gustos.abrir(usuarioDeGustos) }
    val cartelera = remember(catalogo.events) { catalogo.events.map { it.aCard() } }
    LaunchedEffect(misGustos, cartelera, cartera.cargando, route) {
        val g = misGustos ?: return@LaunchedEffect
        // Una sola vez, en Inicio y con la cartelera puesta; nunca encima de un enlace ni de los boletos de un evento cercano.
        if (route != Tab.Inicio.route || cartera.cargando || initialIntent?.data != null) return@LaunchedEffect
        if (V4GustosLogica.tocaPreguntar(g, cartelera)) nav.navigate("primera-vez") { launchSingleTop = true }
    }

    // Inicio, la ficha del evento y el boleto son «a sangre»: el cartel llega hasta arriba, bajo la barra de estado; cada una
    // pone sus controles con `statusBarsPadding`. El resto de las pantallas deja el margen de la barra de estado al Scaffold.
    val estadoDeVersion by vm.version.collectAsState()
    val versionCerrada by vm.avisoVersionCerrado.collectAsState()
    val avisoVersion = (estadoDeVersion as? EstadoDeVersion.Disponible)?.takeIf { (it.version ?: "?") != versionCerrada }
    val asangre = route == Tab.Inicio.route || route == Tab.Buscar.route || route == Tab.Boletos.route || route == Tab.Perfil.route || route.startsWith("evento/") || route.startsWith("recinto/") || route.startsWith("boleto/")
    // El Pago v4 va a sangre de arriba abajo (barra de estado, de navegación y teclado los resuelve él mismo, también la confirmación).
    val pagoV4 = route == "checkout"
    // El margen de la barra de estado de las subpantallas v4 lleva el mismo color que su fondo (antes quedaba crema sobre gris).
    val v4Oscuro = V4.oscuro()
    val fondoDelMarco = if (asangre || pagoV4 || esPantallaV4ConMargen(route)) (if (v4Oscuro) V4Paleta.Noche.bg else V4Paleta.Marfil.bg) else Marca.Fondo
    Scaffold(
        containerColor = fondoDelMarco,
        contentWindowInsets = if (pagoV4) {
            WindowInsets.safeDrawing.only(WindowInsetsSides.Horizontal)
        } else if (asangre) {
            WindowInsets.safeDrawing.only(WindowInsetsSides.Horizontal + WindowInsetsSides.Bottom)
        } else if (pintaBajoElReloj(route)) {
            ScaffoldDefaults.contentWindowInsets.union(WindowInsets.displayCutout.only(WindowInsetsSides.Horizontal))
                .only(WindowInsetsSides.Horizontal + WindowInsetsSides.Bottom)
        } else {
            // Con el teléfono acostado la muesca de la cámara queda a un lado: el contenido no puede caer debajo de ella.
            ScaffoldDefaults.contentWindowInsets.union(WindowInsets.displayCutout.only(WindowInsetsSides.Horizontal))
        },
        bottomBar = {
            // En vertical, barra abajo; con el teléfono horizontal pasa a un riel a la izquierda (más alto útil).
            if (showBar && !horizontal) {
                // Las pestañas que ya tienen el diseño v4 llevan su barra; las demás conservan la de siempre hasta que se aprueben.
                if (route in PESTANAS_V4) V4BarraDelShell(v4PestanasComprador(proximos), route, ::irATab)
                else BarraComprador(items = barra, rutaActual = route, onIr = ::irATab)
            }
        },
    ) { pad ->
        Box(Modifier.fillMaxSize().padding(pad).consumeWindowInsets(pad)) {
        Row(Modifier.fillMaxSize()) {
        // El boleto de una compra (QR grande) también lleva el riel, con Boletos marcado: así lo dibujan las maquetas 93.
        // Las subpantallas de Perfil lo llevan con «Perfil» marcado; la reventa, con la pestaña desde la que se llegó.
        val rutaDelRiel = when {
            route.startsWith("boleto/") -> Tab.Boletos.route
            route in SUBPANTALLAS_DE_PERFIL || route.startsWith("abonos") || route == "membresia" -> Tab.Perfil.route
            route.startsWith("reventa") ->
                if (nav.previousBackStackEntry?.destination?.route == Tab.Boletos.route) Tab.Boletos.route else Tab.Perfil.route
            else -> route
        }
        if ((showBar || rutaDelRiel != route) && horizontal) {
            // Tableta y teléfono acostado: el riel flotante del diseño v4 (Inicio · Buscar · Boletos · Perfil, con el globo de Boletos).
            if (rutaDelRiel in PESTANAS_V4) {
                V4RielDelComprador(
                    v4PestanasComprador(proximos),
                    rutaDelRiel,
                    ::irATab,
                    iniciales = inicialesDe(vm.session.userName(), vm.session.userEmail()).takeIf { vm.session.userName() != null || vm.session.userEmail() != null },
                )
            }
            else RielComprador(items = barra, rutaActual = route, onIr = ::irATab)
        }
        NavHost(
            navController = nav,
            startDestination = Tab.Inicio.route,
            modifier = Modifier.weight(1f).fillMaxHeight(),
        ) {
            composable(Tab.Inicio.route) {
                val ciudad by vm.ciudad.collectAsState()
                val guardados by vm.guardados.collectAsState()
                val tarjetas = remember(catalogo.events) { catalogo.events.map { it.aCard() } }
                // «Tu próximo evento»: el más cercano del que hay boletos vigentes; «Abrir QR» abre el del primer boleto sin pasar por Boletos.
                val proximosConBoleto = remember(cartera.carteras, ahora) { V4InicioLogica.proximosEventos(cartera.carteras, ahora) }
                val proximo = proximosConBoleto.firstOrNull()
                // Transferir desde Inicio: la misma hoja que en el boleto, con el mismo servidor y los mismos avisos.
                val listaGuardados by vm.listaGuardados.collectAsState()
                val deSeguidos by vm.deSeguidos.collectAsState()
                LaunchedEffect(Unit) { vm.cargarDeSeguidos() }
                val paraTi = remember(tarjetas, misGustos, cartera.carteras, guardados, listaGuardados, deSeguidos) {
                    misGustos?.let { g ->
                        val nombres = listaGuardados.items.associate { it.eventId to it.titulo } + tarjetas.associate { it.id to it.titulo }
                        val senales = V4SenalesDeGusto(
                            compras = V4GustosLogica.antecedentes(cartera.carteras.map { it.event.id to it.event.title }, tarjetas, g),
                            guardados = V4GustosLogica.antecedentes(guardados.mapNotNull { id -> nombres[id]?.let { id to it } }, tarjetas, g),
                            deSeguidos = deSeguidos,
                        )
                        V4GustosLogica.paraTi(tarjetas, g, senales, System.currentTimeMillis())
                    }.orEmpty()
                }
                var transferirDesdeInicio by remember { mutableStateOf<WalletTicket?>(null) }
                // La dirección para «Cómo llegar» y el calendario: la del catálogo si bajó; si no, la que guardó la cartera.
                val lugarDe: (String) -> String? = { eventoId ->
                    val deCatalogo = catalogo.events.firstOrNull { it.id == eventoId }?.let { e ->
                        listOfNotNull(e.venueName, e.venueAddress ?: e.city).filter { it.isNotBlank() }.joinToString(", ")
                    }?.takeIf { it.isNotBlank() }
                    deCatalogo ?: cartera.carteras.firstOrNull { it.event.id == eventoId }?.event?.venue?.takeIf { it.isNotBlank() }
                }
                V4InicioScreen(
                    nombre = vm.session.userName(),
                    eventos = tarjetas,
                    cargando = catalogo.cargando,
                    error = catalogo.error,
                    sinSenal = catalogo.causa == CausaDeFalla.SIN_SENAL,
                    ciudad = ciudad,
                    ahora = ahora,
                    onCiudad = vm::elegirCiudad,
                    // Tocar la lupa de Inicio abre Buscar con el teclado listo.
                    onBuscar = {
                        vm.pedirFocoBuscar()
                        irATab(Tab.Buscar.route)
                    },
                    onAbrirEvento = { nav.navigate("evento/${Uri.encode(it.slug)}") },
                    onReintentar = vm::buscarEventos,
                    proximo = proximo,
                    onAbrirBoleto = { nav.navigate("boleto/${Uri.encode(it)}") },
                    tieneBoletos = cartera.carteras.any { it.tickets.isNotEmpty() },
                    onVerBoletos = { irATab(Tab.Boletos.route) },
                    guardados = guardados,
                    onGuardar = { vm.alternarGuardado(it.id) },
                    proximos = proximosConBoleto,
                    paraTi = paraTi,
                    onMisGustos = { nav.navigate("gustos") },
                    onMasComo = { gusto -> vm.gustos.cambiar { V4GustosLogica.conMas(it, gusto) } },
                    onMenosComo = { gusto -> vm.gustos.cambiar { V4GustosLogica.conMenos(it, gusto) } },
                    onAbrirQr = { p -> nav.navigate("boleto/${Uri.encode(p.ticketId)}") { launchSingleTop = true } },
                    onAcceso = { acceso, p ->
                        when (acceso) {
                            V4Acceso.MIS_BOLETOS -> irATab(Tab.Boletos.route)
                            V4Acceso.COMO_LLEGAR -> {
                                val lugar = lugarDe(p.eventoId)
                                if (lugar != null) abrirEnMapa(ctx, lugar)
                                else Toast.makeText(ctx, "Todavía no tenemos la dirección de este evento.", Toast.LENGTH_LONG).show()
                            }
                            V4Acceso.CALENDARIO -> {
                                val inicio = p.inicioMs
                                if (inicio != null) abrirEnCalendario(ctx, p.titulo, lugarDe(p.eventoId), inicio)
                                else Toast.makeText(ctx, "No pudimos leer la fecha del evento.", Toast.LENGTH_LONG).show()
                            }
                            V4Acceso.TRANSFERIR -> transferirDesdeInicio = cartera.carteras.flatMap { it.tickets }.firstOrNull { it.id == p.ticketId }
                        }
                    },
                )
                val enTransferencia = transferirDesdeInicio
                if (enTransferencia != null) {
                    val delEvento = cartera.carteras.firstOrNull { w -> w.tickets.any { it.id == enTransferencia.id } }
                    V4HojaDeTransferencia(
                        cuenta = cuentaApi,
                        boleto = enTransferencia,
                        evento = delEvento?.event?.title,
                        hermanos = delEvento?.tickets?.filter { it.esUtilizable }.orEmpty().ifEmpty { listOf(enTransferencia) },
                        onCerrar = { transferirDesdeInicio = null },
                        onEnviado = { aviso ->
                            transferirDesdeInicio = null
                            Toast.makeText(ctx, aviso, Toast.LENGTH_LONG).show()
                            vm.cargarCartera()
                        },
                    )
                }
            }
            composable(Tab.Buscar.route) {
                val b by vm.buscar.collectAsState()
                val enfocar by vm.enfocarBuscar.collectAsState()
                val recientes by vm.recientes.collectAsState()
                val guardadosBuscar by vm.guardados.collectAsState()
                val proximosEventos = remember(catalogo.events) { catalogo.events.map { it.aCard() } }
                V4EnModulo("hoy") {
                    V4BuscarScreen(
                        estado = b,
                        proximos = proximosEventos,
                        onTexto = vm::escribirBusqueda,
                        onEnviar = { vm.buscarInteligente(b.consulta) },
                        onDictado = vm::buscarInteligente,
                        onSugerencia = vm::buscarInteligente,
                        onLimpiar = { vm.escribirBusqueda("") },
                        onAbrir = { nav.navigate("evento/${Uri.encode(it.slug)}") },
                        onReintentar = { vm.buscarInteligente(b.consulta) },
                        catalogoCargando = catalogo.cargando,
                        catalogoError = catalogo.error,
                        catalogoCausa = catalogo.causa,
                        onReintentarCatalogo = vm::buscarEventos,
                        enfocar = enfocar,
                        onEnfoqueUsado = vm::enfoqueBuscarUsado,
                        recientes = recientes,
                        onBorrarRecientes = vm::borrarRecientes,
                        onQuitarChip = vm::quitarChipBusqueda,
                        guardados = guardadosBuscar,
                        onGuardar = { vm.alternarGuardado(it.id) },
                        ahora = ahora,
                    )
                }
            }
            composable(Tab.Boletos.route) {
                LaunchedEffect(Unit) { vm.cargarCartera() }
                // El boleto abre siempre en su pantalla (en tableta horizontal y teléfono acostado, con el riel y el QR grande), no en un panel.
                V4EnModulo("boletos") {
                    V4BoletosScreen(
                        estado = cartera,
                        visual = visual,
                        ahora = ahora,
                        onAgregarOrden = vm::agregarOrden,
                        onAbrirBoleto = { _, t -> nav.navigate("boleto/${Uri.encode(t.id)}") },
                        onRefrescar = vm::cargarCartera,
                        onOlvidar = vm::olvidar,
                        onReenviar = vm::reenviar,
                        onVerCartelera = { irATab(Tab.Inicio.route) },
                        onReventa = { nav.navigate("reventa") },
                        onConfirmarCorreo = vm::confirmarCorreo,
                    )
                }
            }
            composable(
                "boleto/{ticketId}",
                arguments = listOf(navArgument("ticketId") { type = NavType.StringType }),
            ) { entry ->
                val ticketId = entry.arguments?.getString("ticketId").orEmpty()
                DetalleDeBoleto(
                    ticketId = ticketId,
                    vm = vm,
                    cartera = cartera,
                    visual = visual,
                    onVolver = {
                        nav.popBackStack()
                        vm.cargarCartera()
                    },
                    onNoEncontrado = { nav.popBackStack() },
                    onVender = { nav.navigate("reventa?ticket=${Uri.encode(it)}") },
                )
            }
            composable(
                RUTA_EVENTO,
                arguments = listOf(
                    navArgument("slug") { type = NavType.StringType },
                    // Solo desde el aviso de la lista de espera: la zona y los boletos que se ofrecieron.
                    navArgument("oferta") { type = NavType.StringType; nullable = true; defaultValue = null },
                    navArgument("cantidad") { type = NavType.IntType; defaultValue = 0 },
                ),
            ) { entry ->
                val slug = entry.arguments?.getString("slug").orEmpty()
                val ofertaAviso = entry.arguments?.getString("oferta")
                val cantidadAviso = entry.arguments?.getInt("cantidad")?.takeIf { it > 0 }
                val det by vm.detalle.collectAsState()
                val mapaUi by vm.mapa.collectAsState()
                val guardados by vm.guardados.collectAsState()
                val puntosDeVenta by vm.puntos.collectAsState()
                // Los eventos a cuya lista de espera se apuntó en esta visita: la ficha lo dice en lugar de ofrecer otra vez el botón.
                val apuntadosEnEspera = remember { mutableStateListOf<String>() }
                LaunchedEffect(slug) { vm.cargarEvento(slug) }
                val ev = det.event
                LaunchedEffect(ev?.id) { ev?.let { vm.gustos.visto(it.aCard(), System.currentTimeMillis()) } }
                if (ev == null && det.cargando) {
                    // Esqueleto con la silueta de la ficha y del mapa, no un círculo sobre negro (capataz r3, M-06).
                    mx.boletera.mobile.ui.mapa.EsqueletoFicha(onVolver = { nav.popBackStack() })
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
                        // Salir de la ficha con el aviso «no hay lugares juntos» abierto devuelve los lugares a la venta; «Continuar»
                        // ya vació el aviso antes de navegar, así que no suelta lo que se va a pagar.
                        // Con un cambio de tema o idioma la actividad se recrea y el aviso vuelve a salir: ahí no se sueltan.
                        DisposableEffect(ev.id) {
                            onDispose { if ((ctx as? android.app.Activity)?.isChangingConfigurations != true) vm.descartarSinJuntos() }
                        }
                        det.sinJuntos?.let { s ->
                            V4SinJuntosHoja(
                                event = ev,
                                sinJuntos = s,
                                onContinuar = { vm.continuarSinJuntos { nav.navigate("checkout") } },
                                onOtraZona = { vm.descartarSinJuntos() },
                            )
                        }
                        CompositionLocalProvider(LocalAbrirRecinto provides { slug -> nav.navigate("recinto/${Uri.encode(slug)}") }) { EventDetailScreen(
                            event = ev,
                            ofertaInicial = ofertaAviso,
                            cantidadInicial = cantidadAviso,
                            cargando = det.cargando,
                            error = det.error,
                            onVolver = { nav.popBackStack() },
                            onApartar = { offer, qty, code, best, asientos ->
                                vm.apartar(ev, offer, qty, code, best, asientos) {
                                    nav.navigate("checkout")
                                }
                            },
                            mapaUi = if (mapaUi.eventId == ev.id) mapaUi else MapaUi(),
                            onNecesitaAsientos = { vm.cargarAsientos() },
                            onReintentarAsientos = { vm.cargarAsientos(forzar = true) },
                            onEstados3D = { vm.estados3D(ev.id) },
                            onEspera = { offer ->
                                vm.unirseEspera(ev.id, offer.id) {
                                    val c = vm.cuenta.value
                                    if (c.error == null && c.aviso != null && ev.id !in apuntadosEnEspera) apuntadosEnEspera.add(ev.id)
                                    Toast.makeText(ctx, c.aviso ?: c.error ?: "Listo.", Toast.LENGTH_LONG).show()
                                }
                            },
                            esperaUnida = ev.id in apuntadosEnEspera,
                            onPuntosVenta = { nav.navigate("puntos") },
                            onArtista = { nav.navigate("artista/$it") },
                            // Cambia de fecha sin apilar fichas: «volver» regresa a la cartelera.
                            onFecha = { slug ->
                                nav.popBackStack()
                                nav.navigate("evento/${Uri.encode(slug)}")
                            },
                            onReventa = {
                                nav.navigate("reventa?evento=${Uri.encode(ev.title)}&eventoId=${Uri.encode(ev.id)}")
                            },
                            guardado = ev.id in guardados,
                            onGuardar = { vm.alternarGuardado(ev.id) },
                            // Mientras el API no traiga puntos de venta, el enlace no se enseña (ver Perfil: mismo criterio).
                            hayPuntosVenta = puntosDeVenta.ciudades.isNotEmpty(),
                        ) }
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
                    onAbrirEvento = { nav.navigate("evento/${Uri.encode(it.slug)}") },
                )
            }
            composable(
                "recinto/{slug}",
                arguments = listOf(navArgument("slug") { type = NavType.StringType }),
            ) { entry ->
                V4RecintoScreen(
                    slug = entry.arguments?.getString("slug").orEmpty(),
                    onVolver = { nav.popBackStack() },
                    onAbrirEvento = { nav.navigate("evento/${Uri.encode(it.slug)}") },
                )
            }
            composable("checkout") {
                val chk by vm.checkout.collectAsState()
                val duenoDelPago = androidx.lifecycle.compose.LocalLifecycleOwner.current
                val contacto = remember {
                    ContactoDelPago(vm.session.userName().orEmpty(), vm.session.userEmail().orEmpty(), vm.session.userPhone().orEmpty())
                }
                androidx.compose.runtime.LaunchedEffect(chk.holdIds, duenoDelPago) {
                    duenoDelPago.lifecycle.repeatOnLifecycle(androidx.lifecycle.Lifecycle.State.RESUMED) {
                        vm.confirmarApartado()
                        while (true) {
                            kotlinx.coroutines.delay(1000)
                            vm.renovarSiSigueEnElPago()
                        }
                    }
                }
                // El mismo Pago en las dos posiciones: acostado (teléfono o tableta horizontal) reparte sus piezas en dos columnas.
                Box(Modifier.fillMaxSize().anotaToques(vm::huboActividadEnElPago)) {
                    V4PagoScreen(
                        onActividad = vm::huboActividadEnElPago,
                        eventTitle = chk.eventTitle,
                        eventDetail = chk.eventDetail,
                        eventoInicio = chk.eventoInicio,
                        eventoZona = chk.eventoZona,
                        eventoLugar = chk.eventoLugar,
                        eventoImagen = chk.eventoImagen,
                        defaultPhone = vm.session.userPhone().orEmpty(),
                        onSeguirExplorando = { salirDeLaCompra(Tab.Inicio.route) },
                        eventId = chk.eventId.takeIf { it.isNotBlank() },
                        codigoPromo = chk.codigoPromo,
                        onCodigoPromo = vm::aplicarCodigo,
                        avisoCodigo = chk.avisoCodigo,
                        seatSummary = chk.seatSummary,
                        estimatedTotal = chk.estimatedTotal,
                        expiresAt = chk.expiresAt,
                        config = chk.config,
                        defaultName = vm.session.userName().orEmpty(),
                        defaultEmail = vm.session.userEmail().orEmpty(),
                        busy = chk.busy,
                        error = chk.error,
                        conflicto = chk.conflicto,
                        onContinuarCompra = vm::continuarCompraEnCurso,
                        onRevisarCompra = { id ->
                            // Un intento anterior pudo cobrar: se va a ver esa compra (o a Mis boletos), nunca otra vez a pagar.
                            if (id != null) {
                                folioDeCompraAbierta = id
                                nav.navigate("compras")
                            } else {
                                vm.cargarCartera()
                                salirDeLaCompra(Tab.Boletos.route)
                            }
                        },
                        lastOrder = chk.lastOrder,
                        onPagar = { n, e, p, m, inst -> vm.pagar(n, e, p, m, inst) },
                        onVolver = {
                            vm.alVolverDelPago()
                            nav.popBackStack()
                        },
                        onIrBoletos = {
                            vm.cargarCartera()
                            salirDeLaCompra(Tab.Boletos.route)
                        },
                        cantidad = chk.quantity,
                        tipos = chk.buyerTypes,
                        seleccion = chk.typeSelection,
                        cotizacion = chk.quote,
                        cotizando = chk.quoting,
                        errorCotizacion = chk.quoteError,
                        onElegirTipo = vm::elegirTipo,
                        onRecotizar = vm::recotizar,
                        onPago = vm::elegirPago,
                        metodoInicial = chk.metodo,
                        mesesInicial = chk.meses,
                        contacto = contacto,
                        zona = chk.zona,
                        eventoArte = chk.eventoArte,
                    )
                }
            }
            composable(
                RUTA_REVENTA,
                arguments = listOf(
                    navArgument("ticket") { type = NavType.StringType; nullable = true; defaultValue = null },
                    navArgument("evento") { type = NavType.StringType; nullable = true; defaultValue = null },
                    navArgument("eventoId") { type = NavType.StringType; nullable = true; defaultValue = null },
                    navArgument("tab") { type = NavType.StringType; nullable = true; defaultValue = null },
                ),
            ) { entry ->
                val ticket = entry.arguments?.getString("ticket")
                val evento = entry.arguments?.getString("evento")
                val eventoId = entry.arguments?.getString("eventoId")
                val pestana = entry.arguments?.getString("tab")
                val r by vm.reventa.collectAsState()
                LaunchedEffect(eventoId) {
                    // Una compra que quedó abierta de la vez anterior no se vuelve a enseñar.
                    vm.cerrarCompraReventa(recargar = false)
                    vm.cargarReventa(eventoId)
                }
                val vendibles = remember(cartera.carteras, ahora) {
                    cartera.carteras
                        .filter { !eventoYaPaso(it.event.startsAt, ahora) }
                        .flatMap { w -> w.tickets.map { V4Vendible(w.event.title, w.event.startsAt, it, w.event.timezone, w.event.id) } }
                        .filter { it.ticket.esUtilizable }
                        .distinctBy { it.ticket.id }
                }
                val ventas = remember(r.sales) { parseVentasReventa(r.sales) }
                // El API de reventa no manda el título: sale del catálogo por id de evento.
                val listadoConTitulo = remember(r.listings, catalogo.events, eventoId, evento) {
                    val titulos = catalogo.events.associate { it.id to it.title }
                    r.listings.map { l ->
                        if (l.eventTitle != null) l
                        else l.copy(
                            eventTitle = titulos[l.eventId]
                                ?: evento?.takeIf { eventoId != null && eventoId == l.eventId },
                        )
                    }
                }
                V4EnModulo("reportes") {
                    V4ReventaScreen(
                        anuncios = listadoConTitulo,
                        ventas = ventas,
                        vendibles = vendibles,
                        sesionIniciada = vm.session.isLoggedIn(),
                        cargando = r.cargando,
                        error = r.error,
                        aviso = r.aviso,
                        compra = V4ReventaCompra(checkout = r.lastCheckout, iniciando = r.comprando, error = r.compraError),
                        publicacion = V4ReventaPublicacion(ocupada = r.publicando, error = r.publicarError, publicado = r.publicado),
                        clabe = V4ReventaClabe(enmascarada = r.clabeMasked, mensaje = r.clabeMsg, error = r.clabeError, ocupada = r.clabeBusy),
                        quitando = r.quitando,
                        // Cada anuncio lleva el cartel de su evento, sacado de la cartelera por id o por título.
                        cartelDeEvento = { id, titulo ->
                            catalogo.events
                                .firstOrNull { (id != null && it.id == id) || (titulo != null && it.title == titulo) }
                                ?.let { V4CartelDeReventa(it.image, it.arte) }
                        },
                        onActualizar = { vm.cargarReventa(eventoId) },
                        onComprar = { id -> vm.comprarReventa(id) },
                        onRevisarPago = vm::revisarPagoReventa,
                        onCerrarCompra = { vm.cerrarCompraReventa() },
                        onVerBoletos = { irATab(Tab.Boletos.route) },
                        onPublicar = { id, precio -> vm.venderReventa(id, precio) },
                        onCerrarPublicacion = vm::cerrarPublicacionReventa,
                        onGuardarClabe = vm::guardarClabe,
                        onQuitar = vm::cancelarReventa,
                        onIrAPerfil = { irATab(Tab.Perfil.route) },
                        onVolver = { nav.popBackStack() },
                        ticketInicial = ticket,
                        eventoTitulo = evento,
                        onVerTodas = {
                            nav.navigate("reventa") { popUpTo(RUTA_REVENTA) { inclusive = true } }
                        },
                        pestanaInicial = if (pestana == "ventas") 2 else null,
                    )
                }
            }
            composable(Tab.Perfil.route) {
                val puntosDeVenta by vm.puntos.collectAsState()
                val reventa by vm.reventa.collectAsState()
                val abonosUi by vm.abonos.ui.collectAsState()
                // Las ventas y los abonos se piden una vez para las cifras de los accesos; si ya están, no se vuelve a la red.
                LaunchedEffect(Unit) {
                    if (vm.reventa.value.sales == null && vm.session.isLoggedIn()) vm.cargarReventa(null)
                    if (vm.abonos.ui.value.misAbonos == null && vm.session.isLoggedIn()) vm.abonos.cargarMisAbonos()
                }
                val activas = remember(reventa.sales) { ventasActivas(parseVentasReventa(reventa.sales)) }
                var pasoEliminar by rememberSaveable { mutableIntStateOf(0) }
                val guardadosIds by vm.guardados.collectAsState()
                // Los carteles de la cabecera: los primeros eventos de la cartelera que traen imagen.
                val carteles = remember(catalogo.events) {
                    V4PerfilLogica.indicesDeCarteles(catalogo.events.map { it.arte != null || !it.image.isNullOrBlank() })
                        .map { i -> catalogo.events[i].let { V4PerfilCartel(it.title, it.image, it.arte) } }
                }
                V4EnModulo("hoy") {
                    V4PerfilScreen(
                        nombre = vm.session.userName(),
                        correo = vm.session.userEmail(),
                        celular = vm.session.userPhone(),
                        cifras = remember(cartera.carteras, ahora, activas) { cifrasComprador(cartera.carteras, ahora, activas) },
                        carteles = carteles,
                        guardados = guardadosIds.size,
                        ventasActivas = activas,
                        // Igual que el pie de la web: dónde comprar en persona. Mientras `GET discovery/points-of-sale`
                        // no traiga ciudades, la entrada no se enseña (llevaba a una pantalla vacía).
                        hayPuntosDeVenta = puntosDeVenta.ciudades.isNotEmpty(),
                        // Una cuenta del equipo que entró a Comprador ve aquí la vuelta a su trabajo; solo los modos
                        // a los que de verdad puede entrar (`perfilesDisponibles`). Sin «Eliminar mi cuenta» si es del equipo.
                        perfilesDeTrabajo = perfilesDisponibles(vm.session.userRole()).filter { it != Perfil.COMPRADOR },
                        puedeEliminarCuenta = puedeBorrarseDesdeComprador(vm.session.userRole()),
                        onBoletos = { irATab(Tab.Boletos.route) },
                        onAbonos = { nav.navigate("abonos?tab=mis") },
                        onReventa = { nav.navigate("reventa?tab=ventas") },
                        onGuardados = { nav.navigate("guardados") },
                        onMisCompras = { nav.navigate("compras") },
                        onTransferencias = { nav.navigate("transferencias") },
                        onDatos = { nav.navigate("datos") },
                        onPuntosDeVenta = { nav.navigate("puntos") },
                        onAjustes = { nav.navigate("ajustes") },
                        onAcercaDe = { nav.navigate("acerca") },
                        onSalir = vm::salir,
                        onEliminar = { pasoEliminar = 1 },
                        // «Siguiendo»: tocar un evento abre su ficha (recibe el slug).
                        onAbrirEvento = { nav.navigate("evento/${Uri.encode(it)}") },
                        onMisGustos = { nav.navigate("gustos") },
                        onMembresia = { nav.navigate("membresia") },
                        onPagoDeMembresia = { nav.navigate("membresia-pago/${Uri.encode(it)}") },
                    )
                }
                when (pasoEliminar) {
                    1 -> EliminarCuentaAviso(onConservar = { pasoEliminar = 0 }, onContinuar = { pasoEliminar = 2 })
                    2 -> EliminarCuentaHoja(
                        onCerrar = { pasoEliminar = 0 },
                        // Ya se eliminó en el servidor y se borró lo del teléfono: se sale de la sesión.
                        onEliminada = { pasoEliminar = 0; vm.logout() },
                        onSoporte = { pedirBajaPorCorreo(ctx, vm.session.userName(), vm.session.userEmail()) },
                    )
                }
            }
            composable("primera-vez") {
                val ofrecidos = remember(cartelera) { V4GustosLogica.gustosDeLaCartelera(cartelera) }
                val contestar: (Set<String>?) -> Unit = { elegidos ->
                    vm.gustos.cambiar { g ->
                        if (elegidos == null) g.copy(preguntado = true) else V4GustosLogica.conElegidos(g, ofrecidos.map { it.first }, elegidos)
                    }
                    nav.popBackStack()
                }
                BackHandler { contestar(null) }
                V4PrimeraVezScreen(
                    gustos = ofrecidos,
                    yaElegidos = misGustos?.mas.orEmpty(),
                    onAhoraNo = { contestar(null) },
                    onListo = { contestar(it) },
                )
            }
            composable("gustos") {
                val guardadosIds by vm.guardados.collectAsState()
                val deSeguidos by vm.deSeguidos.collectAsState()
                LaunchedEffect(Unit) { vm.cargarDeSeguidos() }
                misGustos?.let { g ->
                    V4EnModulo("musica") {
                        V4MisGustosScreen(
                            gustos = g,
                            cuantos = V4CuantosPorFuente(cartera.carteras.map { it.event.id }.distinct().size, guardadosIds.size, deSeguidos.size),
                            hayDeDondeElegir = remember(cartelera) { V4GustosLogica.gustosDeLaCartelera(cartelera).isNotEmpty() },
                            onVolver = { nav.popBackStack() },
                            onEncender = { si -> vm.gustos.cambiar { it.copy(encendidas = si) } },
                            onFuente = { fuente, si -> vm.gustos.cambiar { it.copy(apagadas = if (si) it.apagadas - fuente else it.apagadas + fuente) } },
                            onAgregar = { nav.navigate("primera-vez") },
                            onQuitar = { gusto -> vm.gustos.cambiar { V4GustosLogica.sin(it, gusto) } },
                            onBorrar = { vm.gustos.borrar() },
                        )
                    }
                }
            }
            composable("guardados") {
                val lista by vm.listaGuardados.collectAsState()
                // Al abrir se pone al día con la cuenta (lo pendiente sale y llega lo guardado en otro teléfono).
                LaunchedEffect(Unit) { vm.sincronizarGuardados() }
                V4EnModulo("compradores") {
                    V4GuardadosScreen(
                        api = vm.api,
                        estado = lista,
                        ahora = ahora,
                        onVolver = { nav.popBackStack() },
                        onAbrir = { nav.navigate("evento/${Uri.encode(it.slug)}") },
                        onQuitar = { vm.alternarGuardado(it.eventId) },
                        onReintentar = vm::sincronizarGuardados,
                        onExplorar = { irATab(Tab.Inicio.route) },
                    )
                }
            }
            composable("compras") {
                DisposableEffect(Unit) { onDispose { folioDeCompraAbierta = null } }
                V4EnModulo("eventos") {
                    V4MisComprasScreen(
                        api = vm.api,
                        cuenta = cuentaApi,
                        onVolver = { nav.popBackStack() },
                        onVerBoletos = { irATab(Tab.Boletos.route) },
                        folioInicial = folioDeCompraAbierta,
                    )
                }
            }
            composable("transferencias") {
                V4EnModulo("transferencias") {
                    V4TransferenciasScreen(
                        cuenta = cuentaApi,
                        onVolver = { nav.popBackStack() },
                        onVerBoletos = { irATab(Tab.Boletos.route) },
                        // Un boleto entró a la cuenta: la cartera se vuelve a leer para que ya salga en «Boletos».
                        onAceptada = { vm.cargarCartera() },
                    )
                }
            }
            composable("datos") {
                V4EnModulo("equipo") {
                    V4DatosYSeguridadScreen(
                        cuenta = cuentaApi,
                        correo = vm.session.userEmail(),
                        nombreInicial = vm.session.userName(),
                        celularInicial = vm.session.userPhone(),
                        onVolver = { nav.popBackStack() },
                        onPerfilGuardado = { vm.session.guardarPerfilEditado(it) },
                        onSesionNueva = { vm.session.guardarSesionNueva(it) },
                        onSalirDeTodos = vm::logout,
                        onEscribirASoporte = {
                            escribirCorreo(
                                ctx, BuildConfig.SOPORTE_EMAIL, "Cambiar el correo de mi cuenta",
                                "Hola, quiero cambiar el correo de mi cuenta de Black Ticket (${vm.session.userEmail().orEmpty()}) por: \n\n",
                            )
                        },
                    )
                }
            }
            composable("ajustes") { V4EnModulo("equipo") { V4AjustesScreen(onVolver = { nav.popBackStack() }) } }
            composable("acerca") { V4EnModulo("equipo") { V4AcercaDeScreen(onVolver = { nav.popBackStack() }, onLicencias = { nav.navigate("licencias") }) } }
            composable("licencias") { V4EnModulo("equipo") { V4LicenciasScreen(onVolver = { nav.popBackStack() }) } }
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
                V4EsperaScreen(
                    claim = w.claim,
                    cargando = w.cargando,
                    falla = w.falla,
                    // La compra es la normal: la ficha llega con la zona y los boletos ofrecidos ya elegidos, y al
                    // pagar se elige quiénes van (adulto, niño…). Nada se cobra desde el aviso.
                    onComprar = { destino ->
                        val c = w.claim
                        val ruta = buildString {
                            append("evento/${Uri.encode(destino)}")
                            val oferta = c?.offerId
                            val sep = if (oferta.isNullOrBlank()) "?" else "?oferta=${Uri.encode(oferta)}&"
                            append(sep).append("cantidad=${cantidadDeEspera(c?.quantity)}")
                        }
                        nav.navigate(ruta)
                    },
                    onReintentar = { vm.abrirEspera(token) },
                    onVerCartelera = { irATab(Tab.Inicio.route) },
                    onVolver = { if (!nav.popBackStack()) irATab(Tab.Inicio.route) },
                    // Con el turno vencido, la reventa de ese mismo evento es la salida.
                    onVerReventa = w.claim?.takeIf { !it.eventId.isNullOrBlank() }?.let { c ->
                        { nav.navigate("reventa?evento=${Uri.encode(c.eventTitle.orEmpty())}&eventoId=${Uri.encode(c.eventId.orEmpty())}") }
                    },
                )
            }
            composable(
                RUTA_ABONOS,
                arguments = listOf(navArgument("tab") { type = NavType.StringType; nullable = true; defaultValue = null }),
            ) { entry ->
                val ui by vm.abonos.ui.collectAsState()
                val tab = if (entry.arguments?.getString("tab") == "mis") 1 else 0
                LaunchedEffect(Unit) { vm.abonos.cargar() }
                V4EnModulo("abonos") {
                    V4AbonosScreen(
                        ui = ui,
                        tabInicial = tab,
                        onVolver = { nav.popBackStack() },
                        onReintentar = { vm.abonos.cargar(forzar = true) },
                        onReintentarMis = vm.abonos::cargarMisAbonos,
                        onVerBoletos = { irATab(Tab.Boletos.route) },
                        onPagar = { abono, cantidad, metodo ->
                            vm.abonos.comprar(abono, cantidad, metodo) { compra ->
                                nav.navigate("abono-pago/${Uri.encode(compra.publicId)}")
                            }
                        },
                    )
                }
            }
            composable(
                "abono-pago/{publicId}",
                arguments = listOf(navArgument("publicId") { type = NavType.StringType }),
            ) { entry ->
                val id = entry.arguments?.getString("publicId").orEmpty()
                val pago by vm.abonos.pago.collectAsState()
                val alcance = rememberCoroutineScope()
                LaunchedEffect(id) { vm.abonos.abrirPago(id) }
                V4EnModulo("abonos") {
                    V4AbonoPagoScreen(
                        publicId = id,
                        pago = pago,
                        leer = { vm.abonos.refrescarPago(id) },
                        sigue = vm.abonos::sigueEsperando,
                        urlDelBanco = vm.abonos::urlDelBancoPorAbrir,
                        onAbrirBanco = { url -> openCustomTab(ctx, url) },
                        onSimular = vm.abonos::simularPago,
                        onVolver = {
                            vm.abonos.cerrarPago()
                            nav.popBackStack()
                        },
                        onVerMisAbonos = {
                            vm.abonos.cerrarPago()
                            nav.navigate("abonos?tab=mis") { popUpTo(RUTA_ABONOS) { inclusive = true } }
                        },
                        onReintentar = { alcance.launch { vm.abonos.refrescarPago(id) } },
                    )
                }
            }
            composable("membresia") {
                val ui by vm.membresia.ui.collectAsState()
                LaunchedEffect(Unit) { vm.membresia.cargar() }
                V4EnModulo("hoy") {
                    V4MembresiaScreen(
                        ui = ui,
                        onVolver = { nav.popBackStack() },
                        onReintentar = { vm.membresia.cargar(forzar = true) },
                        onElegir = { vm.membresia.limpiarErrorDeCompra() },
                        onPagar = { plan, metodo ->
                            vm.membresia.comprar(plan, metodo) { compra -> nav.navigate("membresia-pago/${Uri.encode(compra.publicId)}") }
                        },
                        onTerminarPago = { nav.navigate("membresia-pago/${Uri.encode(it)}") },
                    )
                }
            }
            composable(
                "membresia-pago/{publicId}",
                arguments = listOf(navArgument("publicId") { type = NavType.StringType }),
            ) { entry ->
                val id = entry.arguments?.getString("publicId").orEmpty()
                val pago by vm.membresia.pago.collectAsState()
                val alcance = rememberCoroutineScope()
                LaunchedEffect(id) { vm.membresia.abrirPago(id) }
                V4EnModulo("hoy") {
                    V4AbonoPagoScreen(
                        publicId = id,
                        pago = pago,
                        leer = { vm.membresia.refrescarPago(id) },
                        sigue = vm.membresia::sigueEsperando,
                        urlDelBanco = vm.membresia::urlDelBancoPorAbrir,
                        onAbrirBanco = { url -> openCustomTab(ctx, url) },
                        onSimular = vm.membresia::simularPago,
                        onVolver = {
                            vm.membresia.cerrarPago()
                            nav.popBackStack()
                        },
                        onVerMisAbonos = {
                            vm.membresia.cerrarPago()
                            nav.popBackStack(Tab.Perfil.route, inclusive = false)
                        },
                        onReintentar = { alcance.launch { vm.membresia.refrescarPago(id) } },
                        palabras = V4PalabrasDePago.Membresia,
                    )
                }
            }
        }
        }
        // «Hay una versión nueva»: una pastilla chica sobre la barra, solo en las pestañas, que se cierra y no vuelve por esa versión.
        if (avisoVersion != null && showBar && !horizontal) {
            AvisoDeVersion(
                mensaje = "Hay una versión nueva",
                onActualizar = { abrirTienda(ctx, avisoVersion.urlTienda) },
                onCerrar = { vm.cerrarAvisoDeVersion(avisoVersion.version) },
                modifier = Modifier.align(Alignment.BottomCenter).padding(horizontal = Adaptable.Margen, vertical = Esp.S),
            )
        }
        }

    }
}

/**
 * El boleto con su QR: el mismo en pantalla completa (teléfono) que en el panel derecho de la tableta acostada. Los boletos
 * de la misma compra se pasan con el dedo; transferir y vender salen de aquí.
 */
@Composable
private fun DetalleDeBoleto(
    ticketId: String,
    vm: AppViewModel,
    cartera: EstadoCartera,
    visual: (String) -> VisualEvento,
    onVolver: () -> Unit,
    onNoEncontrado: () -> Unit,
    onVender: (String) -> Unit,
) {
    // Opcional (Ajustes → Privacidad): antes del QR se pide huella, rostro o PIN; después de desbloquear hay 2 minutos de gracia.
    val contextoDelBoleto = LocalContext.current
    var desbloqueado by remember { mutableStateOf(!BloqueoDeBoletos.hayQueDesbloquear(contextoDelBoleto)) }
    if (!desbloqueado) {
        BloqueoDeBoletoScreen(onVolver = onVolver, onDesbloqueado = { desbloqueado = true })
        return
    }
    val ticketUi by vm.ticketUi.collectAsState()
    val cuenta = remember(vm) { CuentaApi(vm.api) }
    var transfer by remember { mutableStateOf<WalletTicket?>(null) }
    var titularDe by remember { mutableStateOf<WalletTicket?>(null) }
    val hallado = remember(cartera.carteras, ticketId) {
        cartera.carteras.firstNotNullOfOrNull { w ->
            w.tickets.firstOrNull { it.id == ticketId }?.let { w to it }
        }
    }
    DisposableEffect(Unit) { onDispose { vm.limpiarTicketUi() } }
    if (hallado == null) {
        // La cartera aún carga, o el boleto ya no está en ella (transferido, quitado).
        if (cartera.cargando) {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                CircularProgressIndicator(color = Marca.Dorado)
            }
        } else {
            LaunchedEffect(Unit) { onNoEncontrado() }
        }
    } else {
        val (wallet, boleto) = hallado
        // Los boletos de la misma compra se pasan con el dedo (pager): el de la ruta es solo el primero que se ve.
        val hermanos = remember(wallet, boleto.id) { wallet.tickets.filter { it.esUtilizable || it.id == boleto.id } }
        val i = hermanos.indexOfFirst { it.id == boleto.id }.coerceAtLeast(0)
        // El diseño v4 (maquetas 06 y 93): una sola pantalla que se acomoda a teléfono, tableta vertical y horizontal, y teléfono acostado.
        V4BoletoScreen(
            evento = wallet.event,
            boletos = hermanos,
            indiceInicial = i,
            sincronizada = cartera.sincronizada,
            titularFallback = boleto.holderName ?: vm.session.userName(),
            visual = visual(wallet.event.id),
            pdfBusy = ticketUi.pdfBusy,
            resendBusy = ticketUi.resendBusy,
            aviso = ticketUi.aviso,
            error = ticketUi.error,
            onVolver = onVolver,
            onTransferir = { transfer = it },
            onVender = { onVender(it.id) },
            onDescargarPdf = { vm.descargarPdf(wallet, it) },
            onReenviar = { vm.reenviarDesdeBoleto(wallet) },
            onTitular = { titularDe = it },
        )
    }
    val enTransferencia = transfer
    if (enTransferencia != null) {
        val cartera0 = hallado?.first
        V4HojaDeTransferencia(
            cuenta = cuenta,
            boleto = enTransferencia,
            evento = cartera0?.event?.title,
            hermanos = cartera0?.tickets?.filter { it.esUtilizable }.orEmpty().ifEmpty { listOf(enTransferencia) },
            onCerrar = { transfer = null },
            onEnviado = { aviso -> transfer = null; vm.avisarEnBoleto(aviso); vm.cargarCartera() },
        )
    }
    titularDe?.let { t ->
        HojaDeTitular(
            cuenta = cuenta,
            boleto = t,
            nombreActual = t.holderName,
            onCerrar = { titularDe = null },
            onGuardado = { titularDe = null; vm.avisarEnBoleto("Guardamos el nombre del titular."); vm.cargarCartera() },
        )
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
    /** Por qué falló la cartelera: «Sin señal» y «el servidor no responde» no se dicen igual (COMP-A4-01 y 03). */
    val causa: CausaDeFalla? = null,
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
    /** Asientos elegidos en el mapa (vacío = zona sin asiento fijo). */
    val pendingSeatIds: List<String> = emptyList(),
    /** «Mejor lugar» sin lugares juntos: los más cercanos están apartados y la persona decide antes de pagar (null = nada que decidir). */
    val sinJuntos: SinJuntos? = null,
)

data class CheckoutState(
    val eventId: String = "",
    val eventTitle: String = "",
    /** «Sáb 20 dic · 8:30 p. m. · Arena CDMX» para el resumen del pago. */
    val eventDetail: String = "",
    /** Cuándo es el evento (ISO) y el recinto: con ellos la confirmación del pago ofrece «Añadir al calendario». */
    val eventoInicio: String? = null,
    /** `timezone` del evento (IANA): la hora del pago y del boleto de compra es la de su recinto; null = Ciudad de México. */
    val eventoZona: String? = null,
    val eventoLugar: String = "",
    /** Cartel del evento para la miniatura del resumen. */
    val eventoImagen: String? = null,
    /** Arte del evento (recorte del cartel y matiz del tinte) para el Pago v4. */
    val eventoArte: ArteEvento? = null,
    /** Nombre de la zona apartada («Platea baja»): el Pago la dice junto a los lugares. */
    val zona: String = "",
    val offerId: String? = null,
    val holdIds: List<String> = emptyList(),
    /** La sesión de invitado con la que se apartaron [holdIds]: la misma al soltarlos y al pagar. */
    val sesionDelApartado: String? = null,
    val seatSummary: String = "",
    val estimatedTotal: Double = 0.0,
    val expiresAt: String? = null,
    val config: PaymentConfig? = null,
    /** Cómo va a pagar y a cuántos meses (null = de contado): la cotización los lleva y se recalcula al cambiarlos. */
    val metodo: String = "CARD",
    val meses: Int? = null,
    val busy: Boolean = false,
    val error: String? = null,
    /** Un 409 con código estable al crear la orden (lugares en otra orden, el total cambió): manda sobre `error`. */
    val conflicto: ConflictoDeOrden? = null,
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
    /**
     * Cupón ya validado con el servidor. Va en la cotización y en la orden (`promotionCode`). Nace vacío con cada apartado nuevo:
     * un cupón no pasa de un carrito a otro.
     */
    val codigoPromo: String? = null,
    /** Por qué se quitó el cupón (la cotización llegó sin descuento). */
    val avisoCodigo: String? = null,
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
    /** Mensaje de lo que acaba de pasar (p. ej. «Publicamos tu anuncio»). */
    val aviso: String? = null,
    /** Se está empezando el pago de un boleto de reventa. */
    val comprando: Boolean = false,
    /** Por qué no se pudo empezar la compra (el mensaje del servidor, tal cual). */
    val compraError: String? = null,
    /** Se está publicando un anuncio, y cómo terminó. */
    val publicando: Boolean = false,
    val publicarError: String? = null,
    val publicado: Boolean = false,
    /** El anuncio que se está quitando de la venta. */
    val quitando: String? = null,
    /** Por qué no se guardó la CLABE (el éxito va en `clabeMsg`). */
    val clabeError: String? = null,
)

data class TicketUiState(
    val pdfBusy: Boolean = false,
    val resendBusy: Boolean = false,
    val aviso: String? = null,
    val error: String? = null,
)

data class SesionUi(val logueado: Boolean, val perfil: Perfil, val debeElegirPerfil: Boolean = false)
data class AccountState(val busy: Boolean = false, val error: String? = null, val aviso: String? = null)
data class PuntosState(
    val ciudades: List<CiudadPuntos> = emptyList(),
    val cargando: Boolean = false,
    val error: String? = null,
)
data class WaitlistState(
    val claim: WaitlistClaim? = null,
    val cargando: Boolean = false,
    val error: String? = null,
    /** Por qué no se pudo abrir el aviso (enlace que no existe, turno vencido, sin señal…). */
    val falla: FallaEspera? = null,
)

/** Lista de «Guardados»: `cargado` distingue «todavía no llegó» de «llegó vacía»; con copia a la vista un error no la tapa. */
data class EstadoGuardados(
    val items: List<Guardado> = emptyList(),
    val cargando: Boolean = false,
    val cargado: Boolean = false,
    val error: String? = null,
    val causa: CausaDeFalla? = null,
)

class AppViewModel(context: android.content.Context) : ViewModel() {
    private val appContext = context.applicationContext
    val session = SessionStore(appContext)
    val api = ApiClient(session)
    private val buyer = BuyerApi(api, session)
    private val walletRepo = WalletRepository(appContext).also { repo -> repo.renovador = { usado -> api.renovarSesion(usado) } }

    /** Abonos de temporada: venta, pago y «Mis abonos». */
    val abonos = AbonosControl(buyer, viewModelScope) { sesionVencidaDelComprador() }

    /** Membresía: planes, compra y pago. */
    val membresia = MembresiaControl(MembresiaApi(api), buyer, viewModelScope) { sesionVencidaDelComprador() }

    private val _cartera = MutableStateFlow(EstadoCartera())
    val cartera: StateFlow<EstadoCartera> = _cartera
    // Nace «cargando»: el primer cuadro de Inicio es el esqueleto, no «Todavía no hay eventos» (el bootstrap pide la cartelera enseguida).
    private val _catalogo = MutableStateFlow(CatalogState(cargando = true))
    val catalogo: StateFlow<CatalogState> = _catalogo
    private val _detalle = MutableStateFlow(DetailState())
    val detalle: StateFlow<DetailState> = _detalle

    /** El mapa del recinto de la ficha abierta: se lee aparte de la ficha para no frenarla (ver `prepararMapa`). */
    private val _mapa = MutableStateFlow(MapaUi())
    val mapa: StateFlow<MapaUi> = _mapa
    private var asientosJob: Job? = null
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
    private val _sesion = MutableStateFlow(SesionUi(session.isLoggedIn(), session.perfilActivo(), session.debeElegirPerfil()))
    val sesion: StateFlow<SesionUi> = _sesion
    private val _authUi = MutableStateFlow(AuthUi())
    val authUi: StateFlow<AuthUi> = _authUi

    /** Entrar sin contraseña: el código de 6 dígitos que se mandó al correo y sigue vivo (sobrevive a cerrar la app). */
    private val _codigo = MutableStateFlow(CodigoUi(pendiente = session.codigoPendiente()))
    val codigo: StateFlow<CodigoUi> = _codigo

    /** Correo al que se mandó el enlace de «¿Olvidaste tu contraseña?»: enseña la pantalla «Revisa tu correo». */
    private val _olvideEnviado = MutableStateFlow<String?>(null)
    val olvideEnviado: StateFlow<String?> = _olvideEnviado

    /** La sesión de una persona del equipo venció: Entrar dice «Tu sesión venció» (G4). null = la pantalla de siempre. */
    private val _sesionVencida = MutableStateFlow(if (session.isLoggedIn()) null else session.sesionVencida())
    val sesionVencida: StateFlow<SesionVencidaInfo?> = _sesionVencida

    /** Lo último que dijo el servidor de `social` (`app/config`), recordado en el teléfono: Entrar sale armado y no brinca. */
    private val recuerdoSocial = RecuerdoSocial(almacenSocialDe(appContext))
    private var servidorSocial = recuerdoSocial.leer()

    /**
     * «Continuar con Google» sale si la app trae su ID de cliente web (`-PGOOGLE_WEB_CLIENT_ID`) y el servidor no dijo
     * `social.google: false` en `app/config`. Sin dato (un servidor anterior que no manda `social`, sin respuesta de red)
     * sale. Un 503 `SOCIAL_LOGIN_NOT_CONFIGURED` al intentar entrar lo esconde en esta sesión.
     */
    private val _googleDisponible = MutableStateFlow(googleVisible(BuildConfig.GOOGLE_WEB_CLIENT_ID, servidorSocial, SocialEnSesion.googleOculto))
    val googleDisponible: StateFlow<Boolean> = _googleDisponible

    private fun aplicarSocial(c: ConfigSocial) {
        servidorSocial = c
        recuerdoSocial.guardar(c)
        _googleDisponible.value = googleVisible(BuildConfig.GOOGLE_WEB_CLIENT_ID, c, SocialEnSesion.googleOculto)
    }

    /** El servidor quitó la contraseña al ligar Google (correo sin verificar): se avisa una vez. */
    private val _avisoContrasenaQuitada = MutableStateFlow(false)
    val avisoContrasenaQuitada: StateFlow<Boolean> = _avisoContrasenaQuitada
    fun cerrarAvisoContrasenaQuitada() { _avisoContrasenaQuitada.value = false }

    private val _confirmandoCorreo = MutableStateFlow(false)
    val confirmandoCorreo: StateFlow<Boolean> = _confirmandoCorreo

    /** Mis boletos: manda el código al correo de la sesión, sin salir de la cuenta. */
    fun confirmarCorreo() {
        val correo = session.userEmail() ?: return
        _authUi.value = AuthUi()
        _confirmandoCorreo.value = true
        pedirCodigo(correo)
    }

    fun cerrarConfirmacionDeCorreo() {
        _confirmandoCorreo.value = false
        volverDeCodigo()
    }

    /* ── Interfaz del comprador: ciudad de Inicio y pantalla Buscar ── */
    private val prefsComprador = appContext.getSharedPreferences("boletera_comprador", android.content.Context.MODE_PRIVATE)
    private val _ciudad = MutableStateFlow(prefsComprador.getString("ciudad", null))
    /** Ciudad que eligió en Inicio; null = todas. Se recuerda entre aperturas. */
    val ciudad: StateFlow<String?> = _ciudad
    private val _buscar = MutableStateFlow(BuscarState())
    val buscar: StateFlow<BuscarState> = _buscar
    private var buscarJob: Job? = null

    fun elegirCiudad(ciudad: String?) {
        prefsComprador.edit().apply { if (ciudad == null) remove("ciudad") else putString("ciudad", ciudad) }.apply()
        _ciudad.value = ciudad
    }

    /* ── Ronda 2 del comprador: foco de Buscar, recientes, guardados y quitar anuncios ── */
    private val _enfocarBuscar = MutableStateFlow(false)
    /** Verdadero solo cuando se llegó a Buscar tocando la barra de Inicio: ahí sí se abre el teclado. */
    val enfocarBuscar: StateFlow<Boolean> = _enfocarBuscar
    fun pedirFocoBuscar() { _enfocarBuscar.value = true }
    fun enfoqueBuscarUsado() { _enfocarBuscar.value = false }

    private val _recientes = MutableStateFlow(
        prefsComprador.getString("recientes", "").orEmpty().split('\n').filter { it.isNotBlank() },
    )
    /** Las últimas búsquedas mandadas, la más nueva primero (máximo 5). */
    val recientes: StateFlow<List<String>> = _recientes
    private fun recordarBusqueda(q: String) {
        val lista = recientesCon(_recientes.value, q)
        _recientes.value = lista
        prefsComprador.edit().putString("recientes", lista.joinToString("\n")).apply()
    }

    /** «Borrar» de Recientes: vacía la lista y la olvida también en el teléfono. */
    fun borrarRecientes() {
        _recientes.value = emptyList()
        prefsComprador.edit().remove("recientes").apply()
    }

    /** Quita de la búsqueda lo que decía un chip (la × de «Buscaste:») y vuelve a buscar. */
    fun quitarChipBusqueda(chip: String) {
        val nueva = quitarChip(_buscar.value.consulta, chip)
        if (nueva.isBlank()) escribirBusqueda("") else buscarInteligente(nueva)
    }

    private val _version = MutableStateFlow<EstadoDeVersion>(EstadoDeVersion.Ok)
    /** Lo que dice `app/config` de esta versión. Sin señal o con una respuesta rara queda en Ok: los boletos guardados siguen sirviendo. */
    val version: StateFlow<EstadoDeVersion> = _version
    private val _avisoVersionCerrado = MutableStateFlow(prefsComprador.getString("aviso_version_cerrado", null))
    val avisoVersionCerrado: StateFlow<String?> = _avisoVersionCerrado
    private var versionComprobadaEn = 0L

    private var configJob: Job? = null

    /**
     * Pregunta `app/config`: la versión mínima y qué botones sociales atiende el servidor. Una vez cada 30 min como mucho; si
     * la última no se pudo leer (sin señal) se vuelve a intentar enseguida y, dentro de la misma llamada, un par de veces más
     * (a los 3 y a los 8 s) para que Entrar no se quede sin saber qué botones enseñar.
     */
    fun comprobarVersion() {
        val ahora = System.currentTimeMillis()
        if (ahora - versionComprobadaEn < 30 * 60_000L) return
        if (configJob?.isActive == true) return
        configJob = viewModelScope.launch {
            for (espera in listOf(0L, 3_000L, 8_000L)) {
                if (espera > 0) kotlinx.coroutines.delay(espera)
                try {
                    val raw = api.pedirConfigDeApp(BuildConfig.VERSION_NAME)
                    _version.value = parseEstadoDeVersion(raw, appContext.packageName)
                    parseConfigSocial(raw)?.let(::aplicarSocial)
                    versionComprobadaEn = System.currentTimeMillis()
                    return@launch
                } catch (e: CancellationException) {
                    throw e
                } catch (_: Exception) {
                    // Sin señal o error del servidor: no se bloquea nada (se queda lo último que se supo) y no se enciende ningún botón.
                }
            }
        }
    }

    fun cerrarAvisoDeVersion(version: String?) {
        val clave = version ?: "?"
        _avisoVersionCerrado.value = clave
        prefsComprador.edit().putString("aviso_version_cerrado", clave).apply()
    }

    /** «Mis gustos»: solo en este teléfono, uno por cuenta. */
    val gustos = V4GustosTienda(prefsComprador)

    private val _deSeguidos = MutableStateFlow<Map<String, String>>(emptyMap())
    /** Evento → «Sigues a …» (`GET me/follows/events`), para «Para ti». Sin red se queda con lo último. */
    val deSeguidos: StateFlow<Map<String, String>> = _deSeguidos

    fun cargarDeSeguidos() {
        if (!session.isLoggedIn()) return
        viewModelScope.launch {
            try {
                _deSeguidos.value = parseFechasDeSeguidos(api.get("me/follows/events")).associate { it.id to (it.porque?.let { n -> "Sigues a $n" } ?: "Sigues a quien lo organiza") }
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                // «Para ti» sale con lo demás; no es un error que la persona deba resolver.
            }
        }
    }

    private val _guardados = MutableStateFlow(prefsComprador.getStringSet("guardados", emptySet()).orEmpty().toSet())
    /** Ids con el corazón encendido: lo de la cuenta (`me/favorites`) más lo que se tocó sin señal y aún no se manda. */
    val guardados: StateFlow<Set<String>> = _guardados

    private val _listaGuardados = MutableStateFlow(EstadoGuardados())
    /** Para la pantalla «Guardados»: los eventos con su título, fecha y cartel. */
    val listaGuardados: StateFlow<EstadoGuardados> = _listaGuardados

    private val candadoGuardados = Mutex()
    private fun pendientesDeGuardados(): Set<String> = prefsComprador.getStringSet("guardados_pend", emptySet()).orEmpty().toSet()
    private fun guardarPendientes(p: Set<String>) { prefsComprador.edit().putStringSet("guardados_pend", p).apply() }

    /** El corazón responde al instante; al servidor se manda en segundo plano y, sin señal, se queda pendiente para después. */
    fun alternarGuardado(eventId: String) {
        val guardar = eventId !in _guardados.value
        val nuevo = if (guardar) _guardados.value + eventId else _guardados.value - eventId
        _guardados.value = nuevo
        prefsComprador.edit().putStringSet("guardados", nuevo).apply()
        if (!guardar) _listaGuardados.value = _listaGuardados.value.copy(items = _listaGuardados.value.items.filter { it.eventId != eventId })
        if (!session.isLoggedIn()) return
        guardarPendientes(pendientesTras(pendientesDeGuardados(), eventId, guardar))
        viewModelScope.launch { mandarPendientesDeGuardados() }
    }

    /** Manda `POST`/`DELETE me/favorites/:id` de lo pendiente. Sin señal se detiene y queda para la próxima; un rechazo definitivo se descarta. */
    private suspend fun mandarPendientesDeGuardados() = candadoGuardados.withLock {
        for (p in pendientesDeGuardados().toList()) {
            val id = p.drop(1)
            try {
                if (p.startsWith("+")) api.post("me/favorites/${Uri.encode(id)}") else api.delete("me/favorites/${Uri.encode(id)}")
                guardarPendientes(pendientesDeGuardados() - p)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                val definitivo = e is ApiException && e.code in 400..499 && e.code != 401 && e.code != 408 && e.code != 429
                if (definitivo) guardarPendientes(pendientesDeGuardados() - p) else break
            }
        }
    }

    /**
     * Pone al día los guardados con la cuenta: manda lo pendiente y baja la lista. La primera vez en esta cuenta funde lo que ya
     * estaba guardado en el teléfono (`PUT`), después solo lee (`GET`), así lo quitado en otro teléfono no regresa.
     */
    fun sincronizarGuardados() {
        if (!session.isLoggedIn()) return
        viewModelScope.launch {
            if (!_listaGuardados.value.cargado) _listaGuardados.value = _listaGuardados.value.copy(cargando = true, error = null)
            try {
                mandarPendientesDeGuardados()
                val usuario = session.userId().orEmpty()
                val claveFusion = "guardados_fusion_$usuario"
                val raw = if (!prefsComprador.getBoolean(claveFusion, false)) {
                    val locales = idsConPendientes(_guardados.value, pendientesDeGuardados())
                    api.put("me/favorites", JSONObject(cuerpoDeFusion(locales))).also { prefsComprador.edit().putBoolean(claveFusion, true).apply() }
                } else {
                    api.get("me/favorites")
                }
                val items = parseGuardados(raw)
                val ids = idsConPendientes(items.map { it.eventId }, pendientesDeGuardados())
                _guardados.value = ids
                prefsComprador.edit().putStringSet("guardados", ids).apply()
                _listaGuardados.value = EstadoGuardados(items = items.filter { it.eventId in ids }, cargado = true)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                _listaGuardados.value = _listaGuardados.value.copy(
                    cargando = false,
                    error = if (_listaGuardados.value.items.isEmpty()) textoDeFalla(e, "cargar tus guardados") else null,
                    causa = causaDeFalla(e),
                )
            }
        }
    }

    /** «Quitar anuncio» en Mis ventas: `POST resale/listings/:id/cancel`; el boleto vuelve a ser del vendedor. */
    fun cancelarReventa(listingId: String) {
        if (_reventa.value.quitando != null) return
        viewModelScope.launch {
            _reventa.value = _reventa.value.copy(quitando = listingId, error = null)
            try {
                buyer.cancelResaleListing(listingId)
                cargarReventa(eventoDeReventa, aviso = "Anuncio quitado. El boleto vuelve a ser tuyo.")
                cargarCartera()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                _reventa.value = _reventa.value.copy(quitando = null, error = (e as? ApiException)?.message ?: "No se pudo quitar el anuncio.")
            }
        }
    }

    /** Al escribir: resultados sencillos del buscador normal, con pausa de 350 ms entre letras. */
    fun escribirBusqueda(texto: String) {
        buscarJob?.cancel()
        if (texto.isBlank()) {
            _buscar.value = BuscarState(consulta = texto)
            return
        }
        _buscar.value = _buscar.value.copy(
            consulta = texto, cargando = true, error = null, buscado = false,
            entendido = null, chips = emptyList(), inteligente = false,
        )
        buscarJob = viewModelScope.launch {
            kotlinx.coroutines.delay(350)
            try {
                val lista = buyer.listEvents(texto.trim(), limit = 20).map { it.aCard() }
                _buscar.value = _buscar.value.copy(
                    cargando = false, buscado = true, resultados = lista, parecidos = emptyList(), error = null,
                )
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                _buscar.value = _buscar.value.copy(
                    cargando = false,
                    error = textoDeFalla(e, "buscar"),
                    causa = causaDeFalla(e),
                )
            }
        }
    }

    /**
     * Al mandar (teclado o micrófono): el buscador inteligente entiende frases como
     * «rock este sábado, menos de $800». Si falla, está saturado o no encuentra nada,
     * se busca el texto tal cual en el buscador normal.
     */
    fun buscarInteligente(texto: String) {
        val q = texto.trim()
        if (q.isEmpty()) return
        recordarBusqueda(q)
        buscarJob?.cancel()
        _buscar.value = _buscar.value.copy(consulta = q, cargando = true, error = null, causa = null)
        buscarJob = viewModelScope.launch {
            val precios = _catalogo.value.events.associate { it.id to it.minPriceAllIn }.filterValues { it > 0 }
            var respuesta: RespuestaInteligente? = null
            try {
                respuesta = api.busquedaInteligente(q, session.userId(), precios)
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                // Tope de uso o sin buscador: se sigue con el normal.
            }
            if (respuesta != null && respuesta.resultados.isNotEmpty()) {
                _buscar.value = BuscarState(
                    consulta = q, buscado = true, entendido = respuesta.entendido, chips = respuesta.chips,
                    inteligente = true, resultados = respuesta.resultados, parecidos = respuesta.parecidos,
                )
                return@launch
            }
            try {
                // El inteligente no halló nada exacto: el normal busca el texto tal cual (un nombre, una ciudad).
                val lista = buyer.listEvents(q, limit = 20).map { it.aCard() }
                _buscar.value = if (lista.isEmpty() && respuesta != null && respuesta.parecidos.isNotEmpty()) {
                    BuscarState(
                        consulta = q, buscado = true, entendido = respuesta.entendido, chips = respuesta.chips,
                        inteligente = true, parecidos = respuesta.parecidos,
                    )
                } else {
                    BuscarState(
                        consulta = q, buscado = true, entendido = respuesta?.entendido?.takeIf { lista.isNotEmpty() },
                        chips = if (lista.isNotEmpty()) respuesta?.chips.orEmpty() else emptyList(),
                        inteligente = respuesta != null && lista.isNotEmpty(), resultados = lista,
                    )
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                _buscar.value = _buscar.value.copy(
                    cargando = false,
                    error = textoDeFalla(e, "buscar"),
                    causa = causaDeFalla(e),
                )
            }
        }
    }

    private fun publicarSesion() {
        _sesion.value = SesionUi(session.isLoggedIn(), session.perfilActivo(), session.debeElegirPerfil())
        _sesionVencida.value = if (session.isLoggedIn()) null else session.sesionVencida()
    }

    fun limpiarAuth() { _authUi.value = AuthUi() }

    fun entrar(correo: String, contrasena: String) {
        // Doble toque: ya hay un acceso en marcha.
        if (_authUi.value.busy || _authUi.value.busyGoogle) return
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

    /**
     * Entrar o crear cuenta con Google (el mismo botón hace las dos cosas: el API crea la cuenta si no existe).
     * `pedirToken` abre el selector de Google con el nonce que le da el servidor; lo pone la pantalla porque
     * necesita la Activity. Cerrar el selector no deja ningún mensaje.
     */
    suspend fun entrarConGoogle(pedirToken: suspend (nonce: String) -> ResultadoGoogle) {
        if (_authUi.value.busy || _authUi.value.busyGoogle) return
        _authUi.value = AuthUi(busyGoogle = true)
        try {
            val entrada = EntradaGoogle(
                obtener = {
                    obtenerPruebaDeGoogle(
                        // 503 aquí es «Google no está configurado», no saturación: no se reintenta cuatro veces.
                        pedirNonce = { parseNonce(api.post("auth/social/nonce", null, auth = false, reintentar503 = false)) },
                        pedirToken = pedirToken,
                    )
                },
                entrar = { idToken, nonce -> session.loginConGoogle(api, idToken, nonce) },
            )
            when (val r = entrada.ejecutar()) {
                is ResultadoEntradaGoogle.Exito -> {
                    _authUi.value = AuthUi()
                    if (r.acceso.contrasenaQuitada) _avisoContrasenaQuitada.value = true
                    publicarSesion()
                    bootstrap()
                }
                ResultadoEntradaGoogle.Cancelado -> _authUi.value = AuthUi()
                is ResultadoEntradaGoogle.Falla -> {
                    if (r.error.ocultarBoton) {
                        SocialEnSesion.googleOculto = true
                        _googleDisponible.value = false
                    }
                    _authUi.value = AuthUi(error = r.error.mensaje)
                }
            }
        } catch (e: CancellationException) {
            // La pantalla se fue a medio camino (giro, otra pantalla): no queda el botón girando.
            _authUi.value = AuthUi()
            throw e
        }
    }

    fun crearCuenta(nombre: String, apellido: String, correo: String, celular: String, contrasena: String, preventas: Boolean) {
        if (_authUi.value.busy || _authUi.value.busyGoogle) return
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

    /**
     * Pide el código de 6 dígitos al correo. El servidor contesta igual exista o no la cuenta, y no manda otro antes de 45 s:
     * si ya hay uno vivo para ese correo, se vuelve a esa pantalla sin pedirlo otra vez.
     */
    fun pedirCodigo(correo: String) {
        if (_authUi.value.busy || _authUi.value.busyGoogle) return
        val c = correo.trim()
        ReglasAlta.errorCorreo(c)?.let { _authUi.value = AuthUi(error = it); return }
        val previo = session.codigoPendiente()?.takeIf { it.correo.equals(c, ignoreCase = true) }
        viewModelScope.launch {
            val ahora = System.currentTimeMillis()
            if (previo != null && ReglasCodigo.segundosParaReenviar(previo.enviadoEnMs, ahora) > 0) {
                _codigo.value = CodigoUi(pendiente = previo)
                _authUi.value = AuthUi()
                return@launch
            }
            if (previo != null && !ReglasCodigo.quedanEnvios(previo.envios, ahora)) {
                _authUi.value = AuthUi(error = textoDeTopeDeEnvios(ReglasCodigo.minutosParaOtroEnvio(previo.envios, ahora)))
                return@launch
            }
            _authUi.value = AuthUi(busy = true)
            try {
                val vigencia = session.pedirCodigo(api, c)
                val p = previo?.conEnvio(ahora, vigencia) ?: CodigoPendiente.nuevo(c, ahora, vigencia, deAlta = false)
                session.guardarCodigoPendiente(p)
                _codigo.value = CodigoUi(pendiente = p)
                _authUi.value = AuthUi()
            } catch (e: CancellationException) {
                _authUi.value = AuthUi()
                throw e
            } catch (e: Exception) {
                _authUi.value = AuthUi(error = errorDeCodigo(e).mensaje)
            }
        }
    }

    /** Crear cuenta con dos datos: el servidor crea la cuenta (si falta) y manda el código; la sesión llega al verificarlo. */
    fun crearCuentaConCodigo(nombreCompleto: String, correo: String, preventas: Boolean) {
        if (_authUi.value.busy || _authUi.value.busyGoogle) return
        viewModelScope.launch {
            _authUi.value = AuthUi(busy = true)
            try {
                val ahora = System.currentTimeMillis()
                val vigencia = session.registrarSinContrasena(api, nombreCompleto, correo, preventas)
                val p = CodigoPendiente.nuevo(correo, ahora, vigencia, deAlta = true)
                session.guardarCodigoPendiente(p)
                _codigo.value = CodigoUi(pendiente = p)
                _authUi.value = AuthUi()
            } catch (e: CancellationException) {
                _authUi.value = AuthUi()
                throw e
            } catch (e: Exception) {
                _authUi.value = AuthUi(error = errorDeCodigo(e).mensaje)
            }
        }
    }

    /** Cambia los 6 dígitos por la sesión. Un código pegado o autollenado entra solo; el doble toque no manda dos veces. */
    fun verificarCodigo(texto: String) {
        val actual = _codigo.value
        val p = actual.pendiente ?: return
        if (actual.verificando) return
        val ahora = System.currentTimeMillis()
        when {
            !ReglasCodigo.completo(texto) -> { _codigo.value = actual.copy(error = ErrorCodigo.Incompleto, aviso = null); return }
            // Ya venció: no se gasta un intento del servidor para que lo diga.
            ReglasCodigo.vencio(p.venceEnMs, ahora) -> { _codigo.value = actual.copy(error = ErrorCodigo.Vencido, aviso = null); return }
        }
        viewModelScope.launch {
            _codigo.value = _codigo.value.copy(verificando = true, error = null, aviso = null)
            try {
                session.verificarCodigo(api, p.correo, texto)
                _codigo.value = CodigoUi()
                _authUi.value = AuthUi()
                if (_confirmandoCorreo.value) {
                    _confirmandoCorreo.value = false
                    cargarCartera()
                }
                publicarSesion()
                bootstrap()
            } catch (e: CancellationException) {
                _codigo.value = _codigo.value.copy(verificando = false)
                throw e
            } catch (e: Exception) {
                _codigo.value = _codigo.value.copy(verificando = false, error = errorDeCodigo(e))
            }
        }
    }

    /** «Reenviar código»: solo pasados los 45 s y mientras no se llegue a 5 por hora. */
    fun reenviarCodigo() {
        val actual = _codigo.value
        val p = actual.pendiente ?: return
        if (actual.reenviando || actual.verificando) return
        val ahora = System.currentTimeMillis()
        if (ReglasCodigo.segundosParaReenviar(p.enviadoEnMs, ahora) > 0) return
        if (!ReglasCodigo.quedanEnvios(p.envios, ahora)) {
            _codigo.value = actual.copy(error = ErrorCodigo.Otro(textoDeTopeDeEnvios(ReglasCodigo.minutosParaOtroEnvio(p.envios, ahora))))
            return
        }
        viewModelScope.launch {
            _codigo.value = _codigo.value.copy(reenviando = true, error = null, aviso = null)
            try {
                val vigencia = session.pedirCodigo(api, p.correo)
                val nuevo = p.conEnvio(System.currentTimeMillis(), vigencia)
                session.guardarCodigoPendiente(nuevo)
                _codigo.value = CodigoUi(pendiente = nuevo, aviso = "Te mandamos otro código. El anterior ya no sirve.")
            } catch (e: CancellationException) {
                _codigo.value = _codigo.value.copy(reenviando = false)
                throw e
            } catch (e: Exception) {
                _codigo.value = _codigo.value.copy(reenviando = false, error = errorDeCodigo(e))
            }
        }
    }

    /** «Cambiar correo» o atrás desde el código: se olvida el código pendiente y se vuelve a Entrar. */
    fun volverDeCodigo() {
        session.limpiarCodigoPendiente()
        _codigo.value = CodigoUi()
        _authUi.value = AuthUi()
    }

    /** De «Revisa tu correo» (enlace de contraseña) de vuelta a Entrar. */
    fun volverDeOlvide() {
        _olvideEnviado.value = null
        _authUi.value = AuthUi()
    }

    /** «Usar otra cuenta» en la sesión vencida: se olvida el correo recordado. */
    fun usarOtraCuenta() {
        session.limpiarSesionVencida()
        _authUi.value = AuthUi()
        _codigo.value = CodigoUi()
        publicarSesion()
    }

    fun olvideContrasena(correo: String) {
        if (!ReglasRegistro.correoValido(correo)) {
            _authUi.value = AuthUi(error = "Escribe tu correo arriba y vuelve a tocar «¿Olvidaste tu contraseña?».")
            return
        }
        viewModelScope.launch {
            _authUi.value = AuthUi(busy = true)
            val falla = try {
                api.post("auth/forgot-password", JSONObject().put("email", correo.trim()), auth = false)
                null
            } catch (e: CancellationException) {
                _authUi.value = AuthUi()
                throw e
            } catch (e: Exception) {
                avisoDeOlvide(e)
            }
            if (falla != null) {
                // No salió nada: ni se dice que se mandó ni se queda en «Revisa tu correo», que no enseña errores.
                _olvideEnviado.value = null
                _authUi.value = AuthUi(error = falla)
                return@launch
            }
            // Misma respuesta exista o no la cuenta: no revela qué correos están registrados.
            _authUi.value = AuthUi(aviso = "Si ese correo tiene cuenta, te mandamos un enlace para crear otra contraseña.")
            _olvideEnviado.value = correo.trim()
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
     * La forma de pago y los meses que la persona tiene elegidos en el Pago. Cambian los cargos, así que el total se vuelve a pedir
     * al servidor (igual que la web). Los meses solo cuentan con tarjeta.
     */
    fun elegirPago(metodo: String, meses: Int?) {
        val c = _checkout.value
        val mesesReales = if (metodo == "CARD" && meses != null && meses > 1) meses else null
        if (metodo == c.metodo && mesesReales == c.meses) return
        _checkout.value = c.copy(metodo = metodo, meses = mesesReales, quoteError = null, error = null)
        cotizar()
    }

    /**
     * El cupón que la persona validó (o null al quitarlo). Se guarda aquí y se vuelve a cotizar con él: el total que se muestra y
     * el que se cobra son los del servidor, nunca un descuento calculado en el teléfono.
     */
    fun aplicarCodigo(codigo: String?) {
        val c = _checkout.value
        val nuevo = codigo?.trim()?.takeIf { it.isNotEmpty() }
        if (nuevo == c.codigoPromo) return
        _checkout.value = c.copy(codigoPromo = nuevo, avisoCodigo = null, quoteError = null, error = null)
        cotizar()
    }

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
        val codigo = c.codigoPromo
        val metodo = c.metodo
        val meses = c.meses
        quoteJob = viewModelScope.launch {
            _checkout.value = _checkout.value.copy(quoting = true, quoteError = null)
            try {
                if (espera > 0) kotlinx.coroutines.delay(espera)
                val q = buyer.calculateCart(
                    c.eventId, offerId, c.quantity, seleccion, codigo, metodo, meses, holds, c.sesionDelApartado,
                )
                if (_checkout.value.holdIds != holds || _checkout.value.codigoPromo != codigo ||
                    _checkout.value.metodo != metodo || _checkout.value.meses != meses
                ) return@launch
                // El servidor ignora en silencio un cupón que no descuenta: sin descuento no se presume «aplicado».
                val sinEfecto = codigoSinEfecto(codigo, q.discount)
                _checkout.value = _checkout.value.copy(
                    quote = q,
                    estimatedTotal = q.total,
                    quoting = false,
                    quoteError = null,
                    codigoPromo = if (sinEfecto) null else codigo,
                    avisoCodigo = if (sinEfecto) AVISO_CODIGO_SIN_DESCUENTO else null,
                )
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                if (_checkout.value.holdIds != holds || _checkout.value.codigoPromo != codigo ||
                    _checkout.value.metodo != metodo || _checkout.value.meses != meses
                ) return@launch
                _checkout.value = _checkout.value.copy(
                    quoting = false,
                    // Sin tipos ni cupón se conserva el total estimado y se puede pagar igual.
                    quoteError = if (seleccion.isEmpty() && codigo == null) null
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
                    error = textoDeFalla(e, "cargar los puntos de venta"),
                )
            }
        }
    }

    fun bootstrap() {
        cargarCartera()
        sincronizarGuardados()
        buscarEventos()
        // Para saber si hay puntos de venta que enseñar (Perfil y ficha esconden el enlace si no hay).
        cargarPuntos()
    }

    fun cargarCartera() {
        viewModelScope.launch {
            _cartera.value = _cartera.value.copy(cargando = true, error = null)
            try {
                // La causa de la primera falla decide qué se dice: sin señal y error del servidor no son lo mismo.
                var falla: Throwable? = null
                val mine = try {
                    walletRepo.cargarMine(session.accessToken())
                } catch (e: CancellationException) {
                    throw e
                } catch (e: Exception) {
                    falla = e
                    null
                }
                var causa: CausaDeFalla? = mine?.causa
                val ids = walletRepo.ordenesGuardadas().filter { !it.startsWith("mine:") }
                val porOrden = mutableListOf<Wallet>()
                var sync = mine?.sincronizada != false && falla == null
                for (id in ids) {
                    try {
                        val r = walletRepo.cargar(id, session.accessToken())
                        porOrden += r.wallet
                        if (!r.sincronizada) sync = false
                    } catch (e: CancellationException) {
                        throw e
                    } catch (e: Exception) {
                        sync = false
                        if (falla == null) falla = e
                    }
                }
                if (!sync && causa == null) causa = causaDeFalla(falla)
                val todas = ((mine?.carteras ?: emptyList()) + porOrden)
                    .sortedBy { it.event.startsAt ?: "9999" }
                _cartera.value = if (todas.isEmpty() && falla != null) {
                    // Nada que enseñar y el servidor no contestó: un solo mensaje claro con «Reintentar» (nunca «Sin boletos»).
                    EstadoCartera(
                        cargando = false,
                        sincronizada = false,
                        causa = causaDeFalla(falla),
                        error = textoDeFalla(falla, "cargar tus boletos"),
                    )
                } else {
                    // Con copias guardadas se muestran con UN aviso (el de la causa), no con dos.
                    EstadoCartera(carteras = todas, cargando = false, sincronizada = sync, causa = if (sync) null else causa)
                }.copy(faltaCorreo = session.accessToken() != null && walletRepo.faltaConfirmarCorreo)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                _cartera.value = _cartera.value.copy(
                    cargando = false,
                    error = textoDeFalla(e, "cargar tus boletos"),
                    causa = causaDeFalla(e),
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
            _catalogo.value = _catalogo.value.copy(cargando = true, error = null, causa = null)
            try {
                val list = buyer.listEvents(_catalogo.value.query.ifBlank { null })
                _catalogo.value = _catalogo.value.copy(events = list, cargando = false)
            } catch (e: Exception) {
                _catalogo.value = _catalogo.value.copy(
                    cargando = false,
                    error = textoDeFalla(e, "cargar los eventos"),
                    causa = causaDeFalla(e),
                )
            }
        }
    }

    fun cargarEvento(slug: String) {
        viewModelScope.launch {
            _detalle.value = DetailState(cargando = true)
            try {
                val conMapa = buyer.eventBySlugConMapa(slug)
                val ev = conMapa.evento
                prepararMapa(ev.id, conMapa.snapshot)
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
        seatIds: List<String> = emptyList(),
        onOk: () -> Unit,
    ) {
        // Un apartado a la vez: dos toques seguidos no apartan dos veces (quitaría lugares a otros compradores).
        if (!candadoDeApartado.tomar()) return
        val llave = llavesDeApartado.para(huellaDeApartado(event.id, offer.id, qty, best, seatIds, accessCode))
        viewModelScope.launch {
            _detalle.value = _detalle.value.copy(
                cargando = true,
                error = null,
                pendingOffer = offer,
                pendingQty = qty,
                pendingCode = accessCode,
                pendingBest = best,
                pendingSeatIds = seatIds,
            )
            try {
                // Lo apartado antes y no pagado se devuelve a la venta antes de apartar otra vez (tope de 10 por sesión).
                val anterior = _checkout.value
                // Con un cobro en curso no se toca: soltarlos tumbaría ese pago.
                val sobrantes = apartadosPorSoltar(anterior.holdIds, anterior.lastOrder != null || anterior.busy)
                if (sobrantes.isNotEmpty()) {
                    _checkout.value = anterior.copy(holdIds = emptyList())
                    buyer.soltarApartados(sobrantes, anterior.sesionDelApartado)
                }
                val pass = session.queuePass(event.id)
                val token = _detalle.value.challengeToken
                val hold = if (seatIds.isNotEmpty()) {
                    buyer.createSeatHold(
                        event.id, offer.id, seatIds, accessCode.ifBlank { null },
                        queuePass = pass, clearanceToken = token, llaveDeApartado = llave,
                    )
                } else if (best) {
                    buyer.createBestAvailableHold(
                        event.id, offer.id, qty, accessCode.ifBlank { null },
                        queuePass = pass, clearanceToken = token, llaveDeApartado = llave,
                    )
                } else {
                    buyer.createGaHold(
                        event.id, offer.id, qty, accessCode.ifBlank { null },
                        queuePass = pass, clearanceToken = token, llaveDeApartado = llave,
                    )
                }
                // Apartado logrado: la siguiente compra igual (otros 2 generales) es otro intento y lleva otra llave.
                llavesDeApartado.cerrar()
                val config = buyer.paymentConfig(event.id)
                quoteJob?.cancel()
                candadoDePago.soltar() // otro apartado = otra pantalla de pago = otro intento
                _checkout.value = CheckoutState(
                    eventId = event.id,
                    eventTitle = event.title,
                    eventDetail = listOf(diaYHora(event.startsAt, event.timezone), event.venueName.orEmpty()).filter { it.isNotBlank() }.joinToString(" · "),
                    eventoInicio = event.startsAt,
                    eventoZona = event.timezone,
                    eventoLugar = event.venueName.orEmpty(),
                    eventoImagen = event.image,
                    eventoArte = event.arte,
                    zona = offer.name,
                    offerId = offer.id,
                    holdIds = hold.holdIds,
                    sesionDelApartado = hold.sesion,
                    seatSummary = hold.resumen(),
                    estimatedTotal = offer.allInPrice * hold.holdIds.size.coerceAtLeast(qty),
                    expiresAt = hold.expiresAt,
                    config = config,
                    quantity = hold.holdIds.size.takeIf { it > 0 } ?: qty,
                    buyerTypes = tiposParaZona(event, offer),
                )
                // El estimado de arriba se reemplaza en cuanto responde el servidor.
                cotizar()
                if (seatIds.isEmpty() && pedirAvisoSinJuntos(hold.together, hold.holdIds.size, best)) {
                    // No hay lugares juntos: se dice antes de pagar. Los lugares quedan apartados mientras decide (sin llamar a onOk).
                    _detalle.value = _detalle.value.copy(
                        cargando = false,
                        challengeOpen = false,
                        sinJuntos = SinJuntos(hold.holdIds, hold.seatLabels, hold.expiresAt),
                    )
                } else {
                    _detalle.value = _detalle.value.copy(cargando = false, challengeOpen = false)
                    onOk()
                }
            } catch (e: Exception) {
                if (isChallengeRequired(e)) {
                    val apiEx = e as? ApiException
                    _detalle.value = _detalle.value.copy(
                        cargando = false,
                        challengeOpen = true,
                        challengeError = apiEx?.message ?: "Confirma que eres una persona para continuar.",
                        pendingChallenge = apiEx?.challenge ?: parseChallengeFromBody(apiEx?.body),
                    )
                } else if (seatIds.isNotEmpty() && (e as? ApiException)?.code == 409) {
                    // Alguien se adelantó con uno de los asientos: se avisa en español y se vuelven a leer los estados.
                    _detalle.value = _detalle.value.copy(
                        cargando = false,
                        error = "Alguien más apartó uno de esos asientos. Mira el mapa y elige otros.",
                    )
                    cargarAsientos(forzar = true)
                } else {
                    _detalle.value = _detalle.value.copy(cargando = false, error = mensajeHoldError(e))
                }
            } finally {
                candadoDeApartado.soltar()
            }
        }
    }

    private val vigiaDelPago = VigiaDeRenovacion()

    fun huboActividadEnElPago() = vigiaDelPago.huboActividad(System.currentTimeMillis())

    /** Cada segundo con el pago a la vista: renueva el apartado solo si la persona sigue usándolo. */
    fun renovarSiSigueEnElPago() {
        val c = _checkout.value
        if (c.holdIds.isEmpty() || c.busy || c.lastOrder != null) return
        val vence = runCatching { java.time.Instant.parse(c.expiresAt.orEmpty()).toEpochMilli() }.getOrNull() ?: return
        if (!vigiaDelPago.tocaPedir(c.holdIds, vence, System.currentTimeMillis())) return
        viewModelScope.launch {
            val r = renovacion { buyer.renovarApartado(c.holdIds, c.sesionDelApartado) }
            vigiaDelPago.anotar(c.holdIds, r)
            val segundos = when (r) {
                is Renovacion.Renovado -> r.segundos.coerceAtLeast(0)
                Renovacion.Vencido -> 0
                else -> return@launch
            }
            val hoy = _checkout.value
            if (hoy.holdIds != c.holdIds || hoy.lastOrder != null) return@launch
            val nuevo = java.time.Instant.ofEpochMilli(System.currentTimeMillis() + segundos * 1000L).toString()
            _checkout.value = hoy.copy(expiresAt = nuevo)
        }
    }

    /** El reloj del pago dice lo que diga el servidor (al abrir la pantalla y al volver a ella). No alarga el apartado. */
    fun confirmarApartado() {
        val c = _checkout.value
        if (c.holdIds.isEmpty() || c.busy || c.lastOrder != null) return
        viewModelScope.launch {
            val nuevo = vencimientoDelServidor(c.expiresAt, System::currentTimeMillis) {
                buyer.segundosDelApartado(c.holdIds, c.sesionDelApartado)
            }
            val hoy = _checkout.value
            if (hoy.holdIds == c.holdIds && !hoy.busy && hoy.lastOrder == null && nuevo != c.expiresAt) {
                _checkout.value = hoy.copy(expiresAt = nuevo)
            }
        }
    }

    /** «Continuar» con los lugares más cercanos: si el apartado ya venció no se manda a pagar lugares que ya no son suyos. */
    fun continuarSinJuntos(onOk: () -> Unit) {
        val s = _detalle.value.sinJuntos ?: return
        if (apartadoVencido(s.expiresAt, System.currentTimeMillis())) {
            _detalle.value = _detalle.value.copy(sinJuntos = null, error = AVISO_SIN_JUNTOS_VENCIO)
            soltarApartadosSinJuntos(s)
            return
        }
        _detalle.value = _detalle.value.copy(sinJuntos = null)
        onOk()
    }

    /** «Buscar otra zona», cerrar el aviso o salir de la ficha con él abierto: los lugares apartados vuelven a la venta. */
    fun descartarSinJuntos() {
        val s = _detalle.value.sinJuntos ?: return
        _detalle.value = _detalle.value.copy(sinJuntos = null)
        soltarApartadosSinJuntos(s)
    }

    private fun soltarApartadosSinJuntos(s: SinJuntos) {
        val sesion = _checkout.value.takeIf { it.holdIds == s.holdIds }?.sesionDelApartado
        if (_checkout.value.holdIds == s.holdIds) _checkout.value = CheckoutState()
        viewModelScope.launch { runCatching { buyer.soltarApartados(s.holdIds, sesion) } }
    }

    /**
     * Sale de la pantalla de pago. Si el aviso dice que hay que elegir otra vez, los lugares apartados vuelven a la venta. Volver
     * sin aviso los conserva: se sueltan al apartar de nuevo.
     */
    fun alVolverDelPago() {
        val c = _checkout.value
        val aviso = c.conflicto?.let { avisoDeConflicto(it) { "" } } ?: avisoDeFalloDePago(c.error)
        if (aviso?.elegirDeNuevo == true) soltarApartadoDelCobro()
    }

    private fun soltarApartadoDelCobro() {
        val c = _checkout.value
        val ids = apartadosPorSoltar(c.holdIds, c.lastOrder != null)
        if (ids.isEmpty()) return
        _checkout.value = c.copy(holdIds = emptyList())
        viewModelScope.launch {
            runCatching { buyer.soltarApartados(ids, c.sesionDelApartado) }
            // La ficha vuelve a leer los estados: esos asientos ya están libres.
            if (_mapa.value.eventId == c.eventId) cargarAsientos(forzar = true)
        }
    }

    /** El «no es tuyo» repetido del mismo evento ya no ofrece elegir otra vez en bucle (ver [RechazosDeApartado]). */
    private val rechazosDeApartado = RechazosDeApartado()

    /**
     * Lee el mapa que viene en la ficha y lo deja listo para dibujar. Se hace fuera del hilo principal (un recinto
     * grande trae 17,600 asientos). Si es el mismo evento que ya estaba leído, se conserva y solo se vuelven a
     * pedir los estados de asiento (la ficha se recarga al volver del pago).
     */
    private suspend fun prepararMapa(eventId: String, snapshot: org.json.JSONObject?) {
        val actual = _mapa.value
        if (actual.eventId == eventId && actual.fase == FaseMapa.LISTO) {
            asientosJob?.cancel()
            _mapa.value = actual.copy(faseAsientos = FaseAsientos.NINGUNA, asientos = emptyMap())
            return
        }
        asientosJob?.cancel()
        if (snapshot == null) {
            // El evento no trae mapa: se dice de una vez, sin esqueleto, y la lista sigue sirviendo.
            _mapa.value = MapaUi(eventId, FaseMapa.SIN_MAPA)
            return
        }
        _mapa.value = MapaUi(eventId = eventId, fase = FaseMapa.CARGANDO)
        // Además del mapa leído se guarda el texto tal cual: el visor 3D lo lee sin que la app lo arme otra vez.
        val (leido, texto) = withContext(Dispatchers.Default) {
            runCatching { parseMapaRecinto(snapshot) }.getOrNull() to runCatching { snapshot.toString() }.getOrNull()
        }
        if (_mapa.value.eventId != eventId) return
        _mapa.value = if (leido == null) MapaUi(eventId, FaseMapa.SIN_MAPA) else MapaUi(eventId, FaseMapa.LISTO, leido, snapshotJson = texto)
    }

    /**
     * Pide el estado de cada asiento (libre, apartado, ocupado) en páginas de 5,000, solo cuando el comprador
     * acerca el mapa. Sin señal queda `SIN_SENAL` y el mapa de zonas sigue sirviendo.
     */
    fun cargarAsientos(forzar: Boolean = false) {
        val m = _mapa.value
        if (m.fase != FaseMapa.LISTO || m.mapa?.tieneAsientos != true) return
        if (!forzar && (m.faseAsientos == FaseAsientos.CARGANDO || m.faseAsientos == FaseAsientos.LISTA)) return
        val eventId = m.eventId
        asientosJob?.cancel()
        asientosJob = viewModelScope.launch {
            _mapa.value = _mapa.value.copy(faseAsientos = FaseAsientos.CARGANDO)
            try {
                val todos = HashMap<String, EstadoAsiento>()
                var cursor: String? = null
                var paginas = 0
                do {
                    val pagina = buyer.paginaDeAsientos(eventId, cursor)
                    todos.putAll(pagina.estados)
                    cursor = pagina.siguiente
                    paginas++
                    if (cursor != null) kotlinx.coroutines.delay(125)
                } while (cursor != null && paginas < 30)
                if (_mapa.value.eventId == eventId) {
                    _mapa.value = _mapa.value.copy(faseAsientos = FaseAsientos.LISTA, asientos = todos)
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                if (_mapa.value.eventId == eventId) _mapa.value = _mapa.value.copy(faseAsientos = FaseAsientos.SIN_SENAL)
            }
        }
    }

    /** El estado de cada asiento para el visor 3D (texto crudo; null si no se pudo leer: el 3D sirve sin él). */
    suspend fun estados3D(eventId: String): String? = buyer.estadosParaVisor3D(eventId)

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
                apartar(event, offer, d.pendingQty, d.pendingCode, d.pendingBest, d.pendingSeatIds, onOk)
            } catch (e: Exception) {
                _detalle.value = _detalle.value.copy(
                    challengeBusy = false,
                    challengeError = e.message ?: "No se pudo confirmar el reto.",
                )
            }
        }
    }

    /**
     * Un solo cobro a la vez, igual para «Pagar» y para volver a tocarlo tras una falla (mismo botón, misma llave de idempotencia:
     * `llaveDePedido` sale de lo que se compra, no de un contador). Se suelta si falla y al apartar otra vez; con la orden creada
     * se queda puesto mientras la pantalla pasa a la compra terminada o al banco.
     */
    private val candadoDePago = CandadoDePago()

    /**
     * `ORDER_ACCESS_BUSY` (409): el API está atendiendo esa orden en otra petición. Se reintenta hasta 3 veces, 1 s entre una y otra, con la
     * misma llave de idempotencia (sale de lo que se compra), así que nunca se crea una segunda orden.
     */
    private suspend fun <T> reintentandoSiOcupada(bloque: suspend () -> T): T {
        var intento = 0
        while (true) {
            try {
                return bloque()
            } catch (e: ApiException) {
                if (intento >= 3 || !esOrdenOcupada(e.code, e.body)) throw e
                intento++
                kotlinx.coroutines.delay(1000)
            }
        }
    }

    /** Un apartado a la vez y una llave de idempotencia por intento de apartar (ver `LlavesDeApartado`). */
    private val candadoDeApartado = CandadoDePago()
    private val llavesDeApartado = LlavesDeApartado()

    fun pagar(name: String, email: String, phone: String, method: String, installments: Int?) {
        val c = _checkout.value
        if (c.holdIds.isEmpty()) {
            _checkout.value = c.copy(error = "El apartado venció. Vuelve a la ficha.")
            return
        }
        if (c.quoting) return
        // El total que se ve es de la forma de pago y los meses elegidos: si el toque llegó antes de que se recalculara, primero se
        // recalcula (el botón se apaga mientras tanto) y se cobra con el total nuevo en el siguiente toque.
        val mesesPedidos = if (method == "CARD" && installments != null && installments > 1) installments else null
        if (c.metodo != method || c.meses != mesesPedidos) {
            elegirPago(method, installments)
            return
        }
        // Mismo aviso que ve la pantalla: nada se envía si el servidor lo rechazaría.
        validarTipos(c.quantity, c.buyerTypes.map { it.type }, c.typeSelection)?.let {
            _checkout.value = c.copy(error = it)
            return
        }
        if (!candadoDePago.tomar()) return
        viewModelScope.launch {
            var ordenCreada = false
            _checkout.value = _checkout.value.copy(busy = true, error = null, conflicto = null)
            try {
                val order = reintentandoSiOcupada {
                    buyer.createOrder(
                        eventId = c.eventId,
                        holdIds = c.holdIds,
                        offerId = c.offerId,
                        buyerName = name,
                        buyerEmail = email,
                        buyerPhone = phone.ifBlank { null },
                        paymentMethod = method,
                        installments = installments,
                        buyerTypes = buyerTypeLines(c.offerId, c.typeSelection),
                        promotionCode = c.codigoPromo,
                        // El total que la persona está viendo: si el real es mayor, el servidor avisa (409) y no cobra.
                        expectedTotal = c.estimatedTotal,
                        sesionDelApartado = c.sesionDelApartado,
                    )
                }
                ordenCreada = true
                rechazosDeApartado.olvidar()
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
                val leido = (e as? ApiException)?.let { interpretarConflictoDeOrden(it.code, it.body) }
                val conflicto = if (leido is ConflictoDeOrden.ApartadoNoValido) {
                    leido.copy(repetido = rechazosDeApartado.anotar(c.eventId))
                } else {
                    leido
                }
                _checkout.value = if (conflicto != null) {
                    // 409 con código: no es un apartado vencido ni una falla de señal. Los lugares siguen siendo de esta persona.
                    val total = (conflicto as? ConflictoDeOrden.TotalCambio)?.total
                    _checkout.value.copy(busy = false, error = null, conflicto = conflicto, estimatedTotal = total ?: _checkout.value.estimatedTotal)
                } else {
                    _checkout.value.copy(busy = false, error = textoDeFalloDePago(e))
                }
                // El total cambió: se vuelve a cotizar para que el desglose diga lo mismo que el total nuevo. No se cobra solo.
                if (conflicto is ConflictoDeOrden.TotalCambio) cotizar()
                // Segundo «no es tuyo»: los lugares se sueltan ya y solo queda volver al evento.
                if (conflicto is ConflictoDeOrden.ApartadoNoValido && conflicto.repetido) soltarApartadoDelCobro()
                // La sesión de la cuenta venció y no se pudo renovar: no se creó la orden. Se dice y se vuelve a Entrar.
                if ((e as? ApiException)?.esSesionVencida == true) sesionVencidaDelComprador()
            } finally {
                if (!ordenCreada) candadoDePago.soltar()
            }
        }
    }

    /**
     * «Continuar mi compra»: la orden propia que el servidor devolvió en el 409 se retoma como si se acabara de crear (banco,
     * referencia SPEI u OXXO). No se crea otra: el candado de pago se queda puesto, como cuando una orden se crea.
     */
    fun continuarCompraEnCurso() {
        val c = _checkout.value
        val retomar = (c.conflicto as? ConflictoDeOrden.LugaresEnOtraOrden)?.retomar ?: return
        candadoDePago.tomar()
        _checkout.value = c.copy(busy = false, error = null, conflicto = null, lastOrder = retomar.comoOrdenCreada())
    }

    /** Anuncios de reventa; con `eventId` solo los de ese evento (viene de la ficha del evento). */
    /** El evento del que se pidió la reventa (null = toda); lo que se publica o se quita recarga con el mismo filtro. */
    private var eventoDeReventa: String? = null

    fun cargarReventa(eventId: String? = null, aviso: String? = null, publicado: Boolean = false) {
        eventoDeReventa = eventId
        viewModelScope.launch {
            _reventa.value = _reventa.value.copy(cargando = true, error = null, aviso = aviso, publicando = false, publicado = publicado)
            try {
                val list = buyer.listResale(eventId = eventId)
                val sales = if (session.isLoggedIn()) runCatching { buyer.myResaleSales() }.getOrNull() else null
                val clabeResultado = if (session.isLoggedIn()) runCatching { buyer.getResaleClabe().clabe } else null
                // Si no se pudo leer la CLABE no se dice que falta: se queda lo que ya se sabía.
                val clabe = if (clabeResultado?.isFailure == true) _reventa.value.clabeMasked else clabeResultado?.getOrNull()
                // La compra que está en curso (la hoja de pago abierta) sobrevive a la recarga.
                _reventa.value = _reventa.value.copy(
                    listings = list,
                    sales = sales,
                    cargando = false,
                    error = null,
                    clabeMasked = clabe,
                    clabeMsg = null,
                    clabeError = null,
                    clabeBusy = false,
                    aviso = aviso,
                    publicando = false,
                    publicado = publicado,
                    quitando = null,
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
            _reventa.value = _reventa.value.copy(clabeBusy = true, clabeMsg = null, clabeError = null, error = null)
            try {
                val saved = buyer.saveResaleClabe(clabe)
                _reventa.value = _reventa.value.copy(
                    clabeBusy = false,
                    clabeMasked = saved.clabe,
                    clabeMsg = "CLABE guardada para tus depósitos de reventa.",
                )
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                _reventa.value = _reventa.value.copy(
                    clabeBusy = false,
                    clabeError = (e as? ApiException)?.message ?: "No se guardó la CLABE.",
                )
            }
        }
    }

    fun limpiarTicketUi() {
        _ticketUi.value = TicketUiState()
    }

    /** Un aviso verde en Mi boleto («Mandamos el boleto a…», «Guardamos el nombre»). */
    fun avisarEnBoleto(texto: String) {
        _ticketUi.value = TicketUiState(aviso = texto)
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

    /** «Pagar» en la hoja de un anuncio: el servidor arma el cobro; el total y la página del banco son los que él manda. */
    fun comprarReventa(listingId: String) {
        if (_reventa.value.comprando) return
        viewModelScope.launch {
            _reventa.value = _reventa.value.copy(comprando = true, compraError = null, lastCheckout = null)
            try {
                val co = buyer.buyResale(listingId)
                _reventa.value = if (V4ReventaLogica.faltaLaPaginaDePago(co.status, co.redirectUrl)) {
                    _reventa.value.copy(comprando = false, compraError = V4ReventaLogica.MENSAJE_SIN_PAGINA_DE_PAGO)
                } else {
                    _reventa.value.copy(comprando = false, lastCheckout = co, error = null)
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                _reventa.value = _reventa.value.copy(comprando = false, compraError = (e as? ApiException)?.message ?: e.message ?: "")
            }
        }
    }

    /** Pregunta al servidor cómo va el pago de la compra abierta (`GET resale/checkouts/:id`); sin señal se vuelve a preguntar solo. */
    fun revisarPagoReventa() {
        val abierta = _reventa.value.lastCheckout ?: return
        viewModelScope.launch {
            try {
                val nuevo = buyer.resaleCheckoutStatus(abierta.publicId)
                val vigente = _reventa.value.lastCheckout ?: return@launch
                if (vigente.publicId != abierta.publicId) return@launch
                val yaPagada = V4ReventaLogica.resultadoDePago(vigente.status) == V4ResultadoDePago.Pagada
                _reventa.value = _reventa.value.copy(lastCheckout = vigente.copy(status = nuevo.status))
                if (!yaPagada && V4ReventaLogica.resultadoDePago(nuevo.status) == V4ResultadoDePago.Pagada) cargarCartera()
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                // Un mal momento de la señal no corta la espera: la hoja vuelve a preguntar.
            }
        }
    }

    /** Cierra la hoja de comprar: si el pago ya se había completado, la lista se recarga (ese anuncio ya no existe). */
    fun cerrarCompraReventa(recargar: Boolean = true) {
        val estaba = _reventa.value.lastCheckout
        _reventa.value = _reventa.value.copy(lastCheckout = null, comprando = false, compraError = null)
        if (recargar && estaba != null && V4ReventaLogica.resultadoDePago(estaba.status) == V4ResultadoDePago.Pagada) {
            cargarReventa(eventoDeReventa)
        }
    }

    fun venderReventa(ticketId: String, price: Double) {
        if (_reventa.value.publicando) return
        viewModelScope.launch {
            _reventa.value = _reventa.value.copy(publicando = true, publicarError = null)
            try {
                buyer.createResaleListing(ticketId, price)
                cargarReventa(eventoDeReventa, aviso = "Publicamos tu anuncio. Ya aparece en tus ventas.", publicado = true)
                // El boleto sale de la lista de los que se pueden vender.
                cargarCartera()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                _reventa.value = _reventa.value.copy(publicando = false, publicarError = (e as? ApiException)?.message ?: e.message ?: "")
            }
        }
    }

    fun cerrarPublicacionReventa() {
        _reventa.value = _reventa.value.copy(publicando = false, publicarError = null, publicado = false)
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

    /**
     * «Cerrar sesión» del Perfil: avisa al servidor (para que el token de renovación de este teléfono deje de servir) y,
     * pase lo que pase —sin señal, servidor caído—, sale. Nunca deja a la persona colgada: dos segundos y medio de espera.
     */
    fun salir() {
        if (!session.isLoggedIn()) { logout(); return }
        viewModelScope.launch {
            runCatching { kotlinx.coroutines.withTimeout(2_500) { CuentaApi(api).avisarSalida() } }
            logout()
        }
    }

    fun logout() {
        // Si venimos de «Eliminar mi cuenta», la sesión ya se borró por completo (ver `LimpiezaLocal`): otro aviso y
        // nada que conservar en memoria (los boletos guardados también se fueron del teléfono).
        val cuentaEliminada = session.tomarCuentaEliminada()
        BloqueoDeBoletos.olvidar()
        session.logout()
        abonos.limpiar()
        membresia.limpiar()
        // Los guardados son de la cuenta: otra persona que entre en este teléfono no debe ver los de la anterior.
        prefsComprador.edit().remove("guardados").remove("guardados_pend").apply()
        _guardados.value = emptySet()
        _deSeguidos.value = emptyMap()
        _listaGuardados.value = EstadoGuardados()
        _cuenta.value = AccountState()
        _codigo.value = CodigoUi()
        _olvideEnviado.value = null
        if (cuentaEliminada) {
            _cartera.value = EstadoCartera()
            _authUi.value = AuthUi(aviso = "Tu cuenta se eliminó.")
        } else if (session.sesionVencida() != null) {
            // Venció la sesión de una persona del equipo: la pantalla de Entrar lo dice con sus palabras (no «Cerraste sesión»).
            _authUi.value = AuthUi()
        } else {
            _authUi.value = AuthUi(aviso = "Cerraste sesión. Tus boletos guardados siguen en el ${Aparato.nombre}.")
        }
        _avisoContrasenaQuitada.value = false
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
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                _waitlist.value = WaitlistState(error = (e as? ApiException)?.message ?: e.message, falla = fallaDeEspera(e))
            }
        }
    }

    /** 401 en una compra: el token ya no vale. Se dice con palabras claras y se vuelve a Entrar. */
    fun sesionVencidaDelComprador() {
        // Se anota quién era ANTES de cerrar: Entrar dice «Tu sesión venció» con su correo ya escrito (AUTH-A4-02).
        session.marcarSesionVencida()
        session.logout()
        abonos.limpiar()
        membresia.limpiar()
        _cuenta.value = AccountState()
        _authUi.value = AuthUi()
        publicarSesion()
    }

    class Factory(private val context: android.content.Context) : ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : ViewModel> create(modelClass: Class<T>): T = AppViewModel(context) as T
    }
}
