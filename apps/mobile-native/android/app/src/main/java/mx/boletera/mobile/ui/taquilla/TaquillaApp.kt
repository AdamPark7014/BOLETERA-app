package mx.boletera.mobile.ui.taquilla

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.outlined.Inventory2
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material.icons.outlined.PointOfSale
import androidx.compose.material.icons.outlined.ReceiptLong
import androidx.compose.material.icons.outlined.WifiOff
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.Density
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.draw.clip
import androidx.lifecycle.viewmodel.compose.viewModel
import mx.boletera.mobile.data.*
import mx.boletera.mobile.ui.Fuentes
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.GrupoPerfil
import mx.boletera.mobile.ui.PerfilEquipoScreen
import mx.boletera.mobile.ui.anotaToques
import mx.boletera.mobile.ui.colorDePerfil
import mx.boletera.mobile.ui.comun.AvatarBT
import mx.boletera.mobile.ui.comun.ConLetraAcotada
import mx.boletera.mobile.ui.comun.DatosFila
import mx.boletera.mobile.ui.comun.Ph
import mx.boletera.mobile.ui.comun.sinConectores
import mx.boletera.mobile.ui.v4.LocalV4
import mx.boletera.mobile.ui.v4.V4BarraInferior
import mx.boletera.mobile.ui.v4.V4CajasPantalla
import mx.boletera.mobile.ui.v4.V4EquipoTema
import mx.boletera.mobile.ui.v4.V4Gl
import mx.boletera.mobile.ui.v4.V4GlEquipo
import mx.boletera.mobile.ui.v4.V4Icono
import mx.boletera.mobile.ui.v4.V4Insignia
import mx.boletera.mobile.ui.v4.V4Letra
import mx.boletera.mobile.ui.v4.V4Pestana
import mx.boletera.mobile.ui.v4.V4RielFlotante
import mx.boletera.mobile.ui.v4.V4Tono
import mx.boletera.mobile.ui.v4.hora24

/**
 * Las cuatro pestañas (rediseño 20-12-2026: Perfil dejó de ser un avatar suelto en la cabecera y pasó a la barra). Sistema v2: ya no
 * hay un color por módulo; la pestaña activa lleva el dorado de acción y las demás el neutro suave, así el color siempre dice «esto
 * es lo que está abierto» y nada más.
 */
private enum class PestanaTaquilla(val etiqueta: String) {
    VENDER("Vender"),
    ENTREGAR("Entregar"),
    CORTE("Corte"),
    PERFIL("Perfil"),
}

/** La barra del diseño v4 (la misma del comprador): glifo en línea inactivo y relleno activo, en la misma cápsula flotante. */
private val PestanasDeTaquilla: List<V4Pestana> = listOf(
    V4Pestana(PestanaTaquilla.VENDER.name, "Vender", V4Gl.Ticket, V4Gl.TicketFill),
    V4Pestana(PestanaTaquilla.ENTREGAR.name, "Entregar", V4GlEquipo.PackageRegular, V4GlEquipo.PackageFill),
    V4Pestana(PestanaTaquilla.CORTE.name, "Corte", V4GlEquipo.CalculatorRegular, V4GlEquipo.CalculatorFill),
    V4Pestana(PestanaTaquilla.PERFIL.name, "Perfil", V4Gl.UserCircle, V4Gl.UserCircleFill),
)

/** Sin «Entregar» para quien no ve compradores (gerente de recinto): el servidor también le cierra esa búsqueda. */
private fun pestanasDeTaquilla(puedeEntregar: Boolean): List<V4Pestana> =
    if (puedeEntregar) PestanasDeTaquilla else PestanasDeTaquilla.filter { it.ruta != PestanaTaquilla.ENTREGAR.name }

/**
 * Cómo se acomoda la pantalla según el aparato. Se calcula una vez aquí y baja a las pantallas.
 *  - teléfono vertical: una columna y barra de cobro anclada abajo;
 *  - teléfono horizontal (alto < 480 dp): encabezado de una fila de 56 dp y riel lateral en lugar de pestañas;
 *  - tablet o ventana ≥ 840 dp: dos paneles (zonas a la izquierda, carrito y cobro a la derecha).
 */
internal data class Disposicion(
    val anchoDp: Int,
    val altoDp: Int,
    val letraGrande: Boolean,
) {
    val apaisado: Boolean get() = altoDp < 480
    /**
     * Tableta en vertical (lado menor desde 600 dp y más alta que ancha): UNA columna ancha, nunca dos paneles apretados
     * (diseño 94 y SISTEMA.md, «Tablet y teléfono acostado»). Vender la arma con las zonas 2×2 y la venta debajo en dos columnas.
     */
    val tabletVertical: Boolean get() = minOf(anchoDp, altoDp) >= 600 && altoDp > anchoDp
    /** Tableta (también en vertical, desde 700 dp) o teléfono acostado: dos paneles. La tableta no es un teléfono estirado. */
    val dosPaneles: Boolean get() = anchoDp >= 700 || (apaisado && anchoDp >= 560)
    /**
     * Corte: dos paneles solo en horizontal (tableta ancha o teléfono acostado). En la tableta vertical cada panel quedaba de ~300 dp
     * y se partían «Total vendido», «Retirar efectivo» y el folio: ahí va una columna a todo el ancho, como en el teléfono.
     */
    val corteDosPaneles: Boolean get() = dosPaneles && !tabletVertical
    /** Ancho del panel del carrito (a la derecha): el teléfono acostado y la tableta angosta, 340 dp; la ancha, 400. */
    val anchoCarritoDp: Int get() = if (apaisado || anchoDp < 1000) 340 else 400
    /** Riel desde 600 dp (la misma regla del Admin, el Promotor y el comprador) o con el teléfono acostado. */
    val usarRiel: Boolean get() = anchoDp >= mx.boletera.mobile.ui.comun.MedidasEquipo.CORTE_RIEL_DP || apaisado
}

@Composable
internal fun rememberDisposicion(): Disposicion {
    val cfg = LocalConfiguration.current
    return Disposicion(cfg.screenWidthDp, cfg.screenHeightDp, cfg.fontScale > 1.15f)
}

/**
 * Interfaz de la taquilla: abre turno con el fondo de caja y vende, entrega y corta.
 * La app solo elige pantallas; el API autoriza cada llamada.
 */
@Composable
fun TaquillaApp(
    api: ApiClient,
    session: SessionStore,
    onCambiarPerfil: (Perfil) -> Unit,
    onSalir: () -> Unit,
) {
    // Diseño v4: Marfil por omisión (o Noche si la persona lo eligió) y la `Piel` de siempre con esos colores.
    V4EquipoTema { TaquillaContenido(api, session, onCambiarPerfil, onSalir) }
}

@Composable
private fun TaquillaContenido(
    api: ApiClient,
    session: SessionStore,
    onCambiarPerfil: (Perfil) -> Unit,
    onSalir: () -> Unit,
) {
    val contexto = LocalContext.current.applicationContext
    val vm: TaquillaViewModel = viewModel(
        key = "taquilla-${session.userId()}",
        factory = TaquillaViewModel.Factory(contexto, api, session),
    )
    val piel = LocalPiel.current
    val disp = rememberDisposicion()
    // Con turno, Perfil es una pestaña más. Sin turno no hay barra (solo se puede abrir el turno): el avatar de la cabecera lleva a Perfil.
    var perfilSinTurno by rememberSaveable { mutableStateOf(false) }
    // «Cajas» (supervisión): encima de todo, desde el Perfil.
    var verCajas by rememberSaveable { mutableStateOf(false) }
    var verImpresoras by rememberSaveable { mutableStateOf(false) }
    var pestanaNombre by rememberSaveable { mutableStateOf(PestanaTaquilla.VENDER.name) }
    val puedeEntregar = "taquilla.entregar" in modulosDe(session.userRole())
    val pestana = PestanaTaquilla.valueOf(pestanaNombre).takeIf { it != PestanaTaquilla.ENTREGAR || puedeEntregar } ?: PestanaTaquilla.VENDER
    val enLinea = rememberEnLinea()
    val hayTurno = vm.turno != null
    val verPerfil = if (hayTurno) pestana == PestanaTaquilla.PERFIL else perfilSinTurno

    // 401: el servidor ya no reconoce la sesión; el contrato manda volver a Entrar. Se anota quién era para que Entrar
    // diga «Tu sesión venció» (y no «Cerraste sesión»); el turno abierto y la venta en curso siguen en el teléfono.
    LaunchedEffect(vm.sesionVencida) {
        if (vm.sesionVencida) {
            session.marcarSesionVencida()
            vm.sesionAtendida()
            onSalir()
        }
    }
    LaunchedEffect(Unit) { vm.alVolver() }
    BackHandler(enabled = perfilSinTurno && !hayTurno) { perfilSinTurno = false }
    // Si el turno se cierra estando en Perfil, la próxima vez se vuelve a Vender (no a una pestaña que ya no existe sin turno).
    LaunchedEffect(hayTurno) { if (!hayTurno && pestana == PestanaTaquilla.PERFIL) pestanaNombre = PestanaTaquilla.VENDER.name }
    // T5: la ViewModel sabe si hay conexión; al volver, envía lo guardado sin señal.
    LaunchedEffect(enLinea) { vm.fijarConexion(enLinea) }

    val cobroTerminado = vm.exito != null
    // Un cobro con terminal que se registró desde otra pestaña (o al reabrir): su «Cobrado» está en Vender.
    LaunchedEffect(cobroTerminado) { if (cobroTerminado) pestanaNombre = PestanaTaquilla.VENDER.name }
    val mostrarNavegacion = hayTurno && !cobroTerminado && vm.cierreMostrado == null

    // Atrás (el gesto o el botón del sistema) nunca saca de la app a media venta: desde Entregar o Corte vuelve a Vender, y desde el
    // «COBRADO» equivale a «Nueva venta». Con una hoja abierta, Atrás la cierra (la hoja lo atiende primero).
    BackHandler(enabled = mostrarNavegacion && pestana != PestanaTaquilla.VENDER) { pestanaNombre = PestanaTaquilla.VENDER.name }
    BackHandler(enabled = cobroTerminado && !verPerfil) { vm.nuevaVenta() }

    // «Cerrar ese turno y abrir uno nuevo» (desde el aviso de turno retomado): al corte, con el cierre abierto.
    LaunchedEffect(vm.cerrarRetomadoPendiente) {
        if (vm.cerrarRetomadoPendiente) {
            perfilSinTurno = false
            pestanaNombre = PestanaTaquilla.CORTE.name
            vm.cargarResumen()
            vm.abrirCierre()
            vm.cierreRetomadoAtendido()
        }
    }
    // El perfil enseña las cifras del turno: se piden al abrirlo.
    LaunchedEffect(verPerfil) { if (verPerfil && hayTurno) vm.cargarResumen() }

    Box(Modifier.fillMaxSize()) {
        // Con riel (diseño 94) el riel flotante va pegado al borde, a todo el alto y FUERA de la cabecera: la cabecera y el contenido
        // viven a su derecha. En teléfono vertical no hay riel y la barra inferior sigue siendo la del Scaffold.
        val conRiel = mostrarNavegacion && disp.usarRiel
        // Teléfono acostado en Vender (diseño 94): sin cabecera, el alto es para las zonas y la venta. Si algo pide atención (sin señal,
        // ventas por enviar o rechazadas) la cabecera vuelve, porque ahí vive ese aviso.
        val sinCabecera = disp.apaisado && hayTurno && !verPerfil && pestana == PestanaTaquilla.VENDER &&
            enLinea && vm.pendientes == 0 && vm.porRevisar == 0 && vm.avisoAnulado == null &&
            vm.avisoSinSoltar == null && vm.avisoDeAnotado == null
        Row(
            Modifier
                .fillMaxSize()
                .background(piel.fondo)
                .then(if (conRiel) Modifier.windowInsetsPadding(WindowInsets.displayCutout.only(WindowInsetsSides.Start)) else Modifier),
        ) {
        if (conRiel) RielPestanas(pestana, puedeEntregar) { pestanaNombre = it.name }
        Scaffold(
            modifier = Modifier.weight(1f).fillMaxHeight(),
            containerColor = piel.fondo,
            topBar = {
                // El resumen del cierre (diseño 69) va sin cabecera: «Listo» ya regresa a abrir turno.
                if (sinCabecera || vm.cierreMostrado != null) {
                    Spacer(Modifier.fillMaxWidth().windowInsetsTopHeight(WindowInsets.statusBars))
                } else Column {
                    // En Corte, «Actualizar» va junto al título (antes ocupaba un renglón propio bajo él).
                    val accionDeCabecera: (@Composable () -> Unit)? =
                        if (hayTurno && !verPerfil && pestana == PestanaTaquilla.CORTE && vm.resumen is CargaPersonal.Listo) {
                            { BotonActualizarCorte(vm) }
                        } else {
                            null
                        }
                    Cabecera(
                        titulo = when {
                            verPerfil -> "Perfil"
                            hayTurno -> pestana.etiqueta
                            else -> nombreLegibleDeCaja(vm.terminal?.nombre)
                        },
                        // Diseño v4: ni «Caja 1» bajo el título; la caja se ve en Perfil.
                        subtitulo = null,
                        // «Caja abierta · 6:00 p. m.»: el chip verde del diseño; sin hora del servidor, solo «Caja abierta».
                        // En Corte el único chip es «Turno desde… · lleva…» (diseño 54), así que el de la cabecera no se repite.
                        chipTurno = if (hayTurno && !verPerfil && pestana != PestanaTaquilla.CORTE) chipDeTurno(vm.turno?.inicio) else null,
                        enLinea = enLinea,
                        iniciales = iniciales(session.userName() ?: session.userEmail()),
                        // Con turno, Perfil vive en la barra de abajo: la cabecera no repite el avatar.
                        conAvatar = !hayTurno && !perfilSinTurno,
                        conVolver = !hayTurno && perfilSinTurno,
                        compacta = disp.apaisado,
                        pendientes = vm.pendientes,
                        porRevisar = vm.porRevisar,
                        onPerfil = { perfilSinTurno = !perfilSinTurno },
                        accion = accionDeCabecera,
                    )
                    // T3: «Venta anulada…» se queda hasta que la persona lo cierra (dice si hay que devolver dinero).
                    vm.avisoAnulado?.let { AvisoAnulado(it, vm::descartarAvisoAnulado) }
                    vm.avisoSinSoltar?.let { AvisoSinSoltar(it, vm::descartarAvisoSinSoltar) }
                    // Lo que pasó con un cobro anotado para el gerente: se registró o quedó por devolver.
                    vm.avisoDeAnotado?.let { AvisoSinSoltar(it, vm::descartarAvisoDeAnotado) }
                }
            },
            bottomBar = {
                if (mostrarNavegacion && !disp.usarRiel) {
                    BarraPestanas(pestana, puedeEntregar) { pestanaNombre = it.name }
                }
            },
        ) { pad ->
            // `consumeWindowInsets`: las barras ya van en `pad`; así el teclado (imePadding) no suma la barra dos veces.
            Row(Modifier.padding(pad).consumeWindowInsets(pad).fillMaxSize()) {
                Box(Modifier.weight(1f).fillMaxHeight()) {
                    val rol = session.userRole()
                    when {
                        verPerfil -> PerfilEquipoScreen(
                            nombre = session.userName(),
                            correo = session.userEmail(),
                            rol = nombreDeRol(rol),
                            organizacion = session.organizationName(),
                            perfilActual = Perfil.TAQUILLA,
                            disponibles = perfilesDisponibles(rol),
                            onCambiar = onCambiarPerfil,
                            onSalir = onSalir,
                            // La cabecera ya dice «Perfil» en grande: no se repite el título.
                            conTitulo = false,
                            gruposExtra = listOfNotNull(
                                DatosFila("Cajas", Ph.CashRegister, "Cajas abiertas, cortes y reglas", onClick = { verCajas = true })
                                    .takeIf { puedeVerCajas(rol) },
                                DatosFila("Impresoras", Ph.Ticket, "Boletos en papel desde el teléfono", onClick = { vm.impresion.abrir(null); verImpresoras = true })
                                    .takeIf { puedeAdministrarImpresoras(rol) },
                            ).let { if (it.isEmpty()) emptyList() else listOf(GrupoPerfil("Taquilla", it)) },
                            extra = { ExtraDePerfilEquipo("Tu turno", cifrasDelTurno(vm)) },
                        )
                        vm.cierreMostrado != null -> TurnoCerradoScreen(vm)
                        !hayTurno -> AbrirTurnoScreen(vm)
                        else -> when (pestana) {
                            PestanaTaquilla.VENDER -> VenderScreen(
                                vm, enLinea, disp,
                                onIrACorte = {
                                    pestanaNombre = PestanaTaquilla.CORTE.name
                                    vm.cargarResumen()
                                },
                                // «Entregar boletos» desde el éxito: va a Entregar con el folio ya buscado (TQ-A4-21).
                                onEntregarOrden = if (!puedeEntregar) null else { folio ->
                                    vm.nuevaVenta()
                                    vm.consulta = folio
                                    pestanaNombre = PestanaTaquilla.ENTREGAR.name
                                    vm.buscarOrdenes()
                                },
                            )
                            PestanaTaquilla.ENTREGAR -> EntregarScreen(vm)
                            PestanaTaquilla.CORTE -> CorteScreen(vm, enLinea)
                            // Perfil lo pinta la rama `verPerfil` de arriba; aquí no hay nada más que dibujar.
                            PestanaTaquilla.PERFIL -> Unit
                        }
                    }
                    // Lo que se desplaza se difumina al llegar a la cabecera y a la barra de abajo, en vez de cortarse en seco (Adam, 21-12-2026).
                    val fondoDeCabecera = LocalPiel.current.fondo
                    Box(
                        Modifier
                            .align(Alignment.TopCenter)
                            .fillMaxWidth()
                            .height(12.dp)
                            .background(androidx.compose.ui.graphics.Brush.verticalGradient(listOf(fondoDeCabecera, fondoDeCabecera.copy(alpha = 0f)))),
                    )
                    // Vender lleva su propia barra de cobro pegada abajo: ahí no se difumina.
                    if (pestana != PestanaTaquilla.VENDER || verPerfil || !hayTurno) {
                        Box(
                            Modifier
                                .align(Alignment.BottomCenter)
                                .fillMaxWidth()
                                .height(12.dp)
                                .background(androidx.compose.ui.graphics.Brush.verticalGradient(listOf(fondoDeCabecera.copy(alpha = 0f), fondoDeCabecera))),
                        )
                    }
                }
            }
        }
        }
        if (verCajas && verPerfil && puedeVerCajas(session.userRole())) {
            V4CajasPantalla(remember(api) { CajasApi(api) }, session.userRole(), session.organizationId(), vm::alSinSesion, onCerrar = { verCajas = false })
        }
        if (verImpresoras && verPerfil) HojaImpresoras(vm.impresion, onCerrar = { verImpresoras = false })
        // Cobrar es una página completa encima de Vender (con la cabecera y la barra cubiertas).
        if (vm.hojaCobro && hayTurno) {
            Box(Modifier.fillMaxSize().anotaToques(vm::huboActividadDeCobro)) { PantallaDeCobro(vm) }
        }
        // El plano de Elegir lugar exacto toma la piel de la pantalla (Marfil o Noche) y el color del evento, como el del comprador.
        val colorV4 = LocalV4.current
        val tinteV4 = mx.boletera.mobile.ui.v4.LocalV4Tinte.current
        val estiloDelPlano = remember(colorV4, tinteV4) {
            mx.boletera.mobile.ui.v4.v4EstiloPlano(colorV4, tinteV4, mx.boletera.mobile.ui.mapa.CapaPlano.PRECIO)
        }
        LaunchedEffect(estiloDelPlano) { vm.lugar.usarEstilo(estiloDelPlano) }
        // Elegir lugar exacto es otra página completa (plano y lista); nunca coincide con el cobro.
        if (vm.lugar.abierta && hayTurno && !vm.hojaCobro) PantallaDeLugar(vm)
        // Cobro con terminal (paso 2): la venta fija tapa Vender y Cobrar hasta que se conteste o se anote para el gerente.
        val cobroAbierto = vm.cobroAbierto
        if (hayTurno && vm.devolucionesPendientes.isEmpty()) {
            if (cobroAbierto != null) PantallaTerminal(vm, cobroAbierto) else vm.anotadoAhora?.let { PantallaPendiente(vm, it) }
        }
    }

    // Con una devolución sin hacer, «Devuelve $X al cliente» cubre TODO: ninguna otra hoja se abre debajo ni encima de ella.
    if (vm.devolucionesPendientes.isEmpty()) {
        if (hayTurno && !verPerfil && vm.cobroAbierto == null) {
            vm.retomado?.let { HojaTurnoRetomado(vm, it) }
        }
        // Ola 2: enviar boletos (T1/T4), anular (T3) y el detalle de una venta del corte, desde cualquier pestaña.
        vm.envio?.let { HojaEnviarBoletos(vm, it) }
        vm.anulacion?.let { HojaAnular(vm, it) }
        vm.cambio?.let { HojaCambiarBoletos(vm, it) }
        vm.cambioHecho?.let { HojaCambioHecho(vm, it) }
        vm.ventaElegida?.let { HojaVentaReciente(vm, it) }
    }
    // El servidor pidió confirmar un total mayor antes de cobrar (409): antes y ahora, con el cliente. Sin Atrás si la terminal ya cobró.
    vm.totalCambiado?.takeIf { vm.devolucionesPendientes.isEmpty() }?.let {
        HojaTotalCambiado(
            it, enviando = vm.cobrando, onConfirmar = vm::confirmarTotalNuevo, onCancelar = vm::cancelarTotalNuevo,
            error = vm.errorCobro,
        )
    }
    // Lo último que se compone es lo que queda encima de todo: la devolución pendiente no se cierra con Atrás ni con un gesto.
    // Se lee del teléfono al crear la pantalla: sobrevive a cerrar o a que maten la app.
    if (vm.devolucionesPendientes.isNotEmpty()) {
        PantallaDeDevolucion(
            vm.devolucionesPendientes,
            vm::yaDevolvi,
            vm::dejarAlGerente,
            pidePin = vm::pidePinAlDevolver,
            avisoSinSenal = vm::avisoSinSenalAlDevolver,
            unToque = vm::esDeUnToque,
            preguntaComo = vm::preguntaComoSeDevuelve,
            error = vm.errorDevolver,
            enviando = vm.devolviendo,
            onMostrar = vm::revisarDevolucion,
        )
    }
}

/** Cifras del turno para el Perfil: desde cuándo, cuántas ventas y cuánto. */
private fun cifrasDelTurno(vm: TaquillaViewModel): List<Pair<String, String>> {
    val r = (vm.resumen as? CargaPersonal.Listo)?.datos
    val inicio = r?.inicio ?: vm.turno?.inicio
    return buildList {
        if (vm.turno != null) {
            // «Turno · las 8:30 p. m.» no decía desde cuándo: la etiqueta lo dice y el valor es solo la hora (o la fecha).
            val desde = etiquetaDeTurno(inicio).removePrefix("Turno desde ").removePrefix("las ")
            if (desde.isBlank() || desde == "Turno abierto") add("Turno" to "abierto") else add("Turno desde" to desde)
        }
        if (r != null) {
            add("Ventas" to r.transacciones.toString())
            add("Total vendido" to dinero(r.ventaTotal))
            add("Efectivo en caja" to dinero(r.efectivoEsperado))
        }
    }
}

/** «Caja 1 · Turno de Ana». Sin turno, solo la caja. */
internal fun tituloDeCaja(terminal: String?, nombre: String?, hayTurno: Boolean): String {
    val caja = nombreLegibleDeCaja(terminal)
    val primero = nombre?.trim()?.substringBefore(' ')?.takeIf { it.isNotBlank() }
    return if (hayTurno && primero != null) "$caja · Turno de $primero" else caja
}

/**
 * Bajo el título grande de la cabecera: «Caja 1 · abierta desde las 9:12 a. m.». Sin turno solo dice la caja. Si el servidor no dijo
 * a qué hora abrió, «Caja 1 · turno abierto» (no se inventa una hora).
 */
internal fun subtituloDeCaja(terminal: String?, inicioIso: String?, hayTurno: Boolean, ahoraMs: Long = System.currentTimeMillis()): String {
    val caja = nombreLegibleDeCaja(terminal)
    if (!hayTurno) return caja
    val desde = etiquetaDeTurno(inicioIso, ahoraMs).removePrefix("Turno desde ")
    return if (desde == "Turno abierto") "$caja · turno abierto" else "$caja · abierta desde $desde"
}

/** «TAQ-01» es un código de sistema: se lee «Caja 1» (capataz r3, TQ-M3). Un nombre propio («Puerta norte») se respeta. */
internal fun nombreLegibleDeCaja(terminal: String?): String {
    val t = terminal?.trim().orEmpty()
    if (t.isEmpty()) return "Caja"
    val m = Regex("^[A-Za-z]{2,5}[-_ ]?0*(\\d+)$").find(t) ?: return t
    return "Caja ${m.groupValues[1]}"
}

internal fun iniciales(nombre: String?): String =
    sinConectores((nombre ?: "?").split(' ', '@').filter { it.isNotBlank() }).take(2).joinToString("") { it.first().uppercase() }

/** «Caja abierta · 18:00» (24 h, como el diseño v4); sin la hora del servidor no se inventa una: «Caja abierta». */
internal fun chipDeTurno(inicioIso: String?): String {
    val ms = milisDeIso(inicioIso)
    return if (ms == null) "Caja abierta" else "Caja abierta · ${hora24(ms, FormatoEquipo.zonaMx())}"
}

/**
 * Cabecera de la taquilla (diseño v4): el nombre de la pantalla en Archivo grande y, a la derecha, el chip verde «Caja abierta · hora».
 * Debajo, la caja. El aviso «Sin señal» y las ventas por enviar viajan en la misma fila. Con turno, Perfil está en la barra; solo
 * sin turno (no hay barra) el avatar lleva al perfil.
 */
@Composable
private fun Cabecera(
    titulo: String,
    subtitulo: String?,
    chipTurno: String?,
    enLinea: Boolean,
    iniciales: String,
    conAvatar: Boolean,
    conVolver: Boolean,
    compacta: Boolean,
    pendientes: Int,
    porRevisar: Int,
    onPerfil: () -> Unit,
    accion: (@Composable () -> Unit)? = null,
) {
    val piel = LocalPiel.current
    val c = LocalV4.current
    Row(
        Modifier
            .fillMaxWidth()
            .background(piel.fondo)
            .statusBarsPadding()
            .heightIn(min = 56.dp)
            .padding(start = 20.dp, end = 16.dp, top = if (compacta) 4.dp else 12.dp, bottom = if (compacta) 4.dp else 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (conVolver) {
            Box(
                Modifier.size(48.dp).clickable(role = Role.Button, onClickLabel = "Volver", onClick = onPerfil),
                contentAlignment = Alignment.Center,
            ) {
                V4Icono(V4Gl.CaretLeft, c.tx, tam = 26.dp, descripcion = "Volver")
            }
            Spacer(Modifier.width(8.dp))
        }
        // El aviso «Sin señal» va SIEMPRE dentro de la misma fila del título (A6-TAQUILLA-15): antes bajaba a una segunda fila y
        // empujaba la cabecera. En teléfono angosto o con letra grande es un icono con su texto para el lector de pantalla;
        // con ancho de sobra (tableta, teléfono acostado) lleva la palabra.
        val letraGrande = LocalDensity.current.fontScale > 1.15f
        val anchoDp = LocalConfiguration.current.screenWidthDp
        val soloIcono = !enLinea && anchoDp < 480 && (letraGrande || !compacta)
        Column(Modifier.weight(1f)) {
            // El título grande no crece con la letra del sistema más allá de 1.3: a 2.0 «Entregar» ocuparía todo el ancho.
            ConLetraAcotada {
                Text(
                    titulo,
                    color = c.tx,
                    style = if (compacta) V4Letra.Section.copy(fontSize = 22.sp, lineHeight = 26.sp) else V4Letra.Title,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            if (subtitulo != null) {
                Text(
                    subtitulo,
                    color = c.tx2,
                    style = V4Letra.Meta.copy(fontSize = 14.sp),
                    maxLines = if (letraGrande) 2 else 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
        if (chipTurno != null) {
            Spacer(Modifier.width(8.dp))
            ConLetraAcotada { V4Insignia(chipTurno, V4Tono.Ok) }
        }
        if (!enLinea) {
            Spacer(Modifier.width(8.dp))
            if (soloIcono) IndicadorSinSenal() else Pastilla("Sin señal", piel.aviso, conPunto = true)
        }
        // T5: lo vendido sin señal que aún no llega al servidor.
        if (pendientes > 0 || porRevisar > 0) {
            Spacer(Modifier.width(8.dp))
            PastillasDeCola(pendientes, porRevisar)
        }
        // Un botón propio de la pantalla (hoy, «Actualizar» del Corte) al final de la fila, en el lugar del avatar.
        if (accion != null) {
            Spacer(Modifier.width(8.dp))
            accion()
        }
        if (conAvatar) {
            Spacer(Modifier.width(12.dp))
            Box(
                Modifier
                    .size(48.dp)
                    .clip(CircleShape)
                    .background(c.ink)
                    .clickable(role = Role.Button, onClickLabel = "Abrir perfil", onClick = onPerfil),
                contentAlignment = Alignment.Center,
            ) {
                ConLetraAcotada { Text(iniciales, color = c.onInk, style = V4Letra.FigS, maxLines = 1, softWrap = false) }
            }
        }
    }
}

/** «Sin señal» en un solo icono de 40 dp (ámbar sobre ámbar tenue): cabe en la fila del título de un teléfono angosto. */
@Composable
private fun IndicadorSinSenal() {
    val piel = LocalPiel.current
    Box(
        Modifier
            .size(40.dp)
            .background(piel.aviso.copy(alpha = 0.16f), CircleShape)
            .semantics(mergeDescendants = true) { contentDescription = "Sin señal" },
        contentAlignment = Alignment.Center,
    ) {
        V4Icono(V4Gl.WifiSlash, piel.aviso, tam = 22.dp)
    }
}

@Composable
private fun BarraPestanas(actual: PestanaTaquilla, puedeEntregar: Boolean, onElegir: (PestanaTaquilla) -> Unit) {
    // Barra flotante del diseño v4 (la misma del comprador): la pestaña activa es la cápsula negra con letra champaña.
    V4BarraInferior(
        pestanas = pestanasDeTaquilla(puedeEntregar),
        actual = actual.name,
        onIr = { ruta -> PestanaTaquilla.entries.firstOrNull { it.name == ruta }?.let(onElegir) },
    )
}

/** Riel lateral flotante (diseño 94) para el teléfono acostado y las tablets: el logo arriba y las cuatro pestañas. */
@Composable
private fun RielPestanas(actual: PestanaTaquilla, puedeEntregar: Boolean, onElegir: (PestanaTaquilla) -> Unit) {
    V4RielFlotante(
        pestanas = pestanasDeTaquilla(puedeEntregar),
        actual = actual.name,
        onIr = { ruta -> PestanaTaquilla.entries.firstOrNull { it.name == ruta }?.let(onElegir) },
    )
}

/**
 * El servidor devolvió un turno que ya estaba abierto: se dice con fecha y hora, nunca en silencio.
 * Si lleva más de 12 horas se pinta en ámbar y se sugiere cerrarlo. Cerrar usa el mismo corte con PIN.
 */
@Composable
private fun HojaTurnoRetomado(vm: TaquillaViewModel, info: RetomadoInfo) {
    val piel = LocalPiel.current
    val largo = turnoDemasiadoLargo(info.inicio)
    val cuando = if (esDeHoyEnMexico(info.inicio)) "las ${horaCorta(info.inicio)}" else fechaHoraTurno(info.inicio)
    // TQ-G8: el botón principal es «Seguir con este turno» (lo que el cajero casi siempre quiere). Cerrar el turno viejo
    // es la salida de abajo y pasa por el corte con conteo de efectivo; con un turno de más de 12 h se pinta en ámbar.
    HojaInferior(
        onCerrar = vm::seguirConTurnoRetomado,
        pie = {
            BotonGrande("Seguir con este turno", onClick = vm::seguirConTurnoRetomado, alto = AlturaBotonPrincipal)
            Spacer(Modifier.height(10.dp))
            BotonContorno(
                "Cerrar ese turno y abrir uno nuevo",
                vm::cerrarTurnoRetomado,
                color = if (largo) piel.aviso else piel.tinta,
            )
        },
    ) {
        Texto(
            if (info.inicio == null) "Retomaste un turno abierto" else "Retomaste el turno de $cuando",
            tamano = 22.sp,
            peso = FontWeight.Bold,
            modifier = Modifier.padding(vertical = 8.dp),
        )
        Texto(
            "Ya tenías una caja abierta con ${dinero(info.fondo)} de fondo. Lo que vendas se suma a ese corte.",
            color = piel.tintaSuave,
        )
        textoFondoNoAplicado(info.fondoPedido, info.fondo)?.let {
            Spacer(Modifier.height(8.dp))
            Texto(it, color = piel.aviso, peso = FontWeight.SemiBold)
        }
        if (largo) {
            Spacer(Modifier.height(10.dp))
            Row(
                Modifier.fillMaxWidth().background(piel.aviso.copy(alpha = 0.16f), RoundedCornerShape(14.dp)).padding(12.dp),
            ) {
                Texto("Lleva ${duracionDeTurnoLargo(info.inicio) ?: "más de $HORAS_TURNO_LARGO horas"} abierto. Conviene cerrarlo y empezar uno nuevo.", color = piel.aviso, peso = FontWeight.SemiBold)
            }
        }
    }
}
