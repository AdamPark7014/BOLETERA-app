package mx.boletera.mobile.ui.puerta

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.NavigationRail
import androidx.compose.material3.NavigationRailItem
import androidx.compose.material3.NavigationRailItemDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import kotlinx.coroutines.delay
import mx.boletera.mobile.data.*
import mx.boletera.mobile.ui.BtTemas
import mx.boletera.mobile.ui.BtVeredicto
import mx.boletera.mobile.ui.Fuentes
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.PerfilEquipoScreen
import mx.boletera.mobile.ui.colorDePerfil
import mx.boletera.mobile.ui.comun.AvatarBT
import mx.boletera.mobile.ui.comun.ConLetraAcotada
import mx.boletera.mobile.ui.comun.MedidasEquipo
import mx.boletera.mobile.ui.comun.Ph
import mx.boletera.mobile.ui.comun.sinConectores
import mx.boletera.mobile.ui.comun.usaRielEquipo
import mx.boletera.mobile.ui.taquilla.AlturaBoton
import mx.boletera.mobile.ui.taquilla.BotonContorno
import mx.boletera.mobile.ui.taquilla.BotonGrande
import mx.boletera.mobile.ui.taquilla.Disposicion
import mx.boletera.mobile.ui.taquilla.EstadoCargando
import mx.boletera.mobile.ui.taquilla.EstadoError
import mx.boletera.mobile.ui.taquilla.EstadoVacio
import mx.boletera.mobile.ui.taquilla.ExtraDePerfilEquipo
import mx.boletera.mobile.ui.taquilla.HojaInferior
import mx.boletera.mobile.ui.taquilla.MarcaBT
import mx.boletera.mobile.ui.taquilla.Monto
import mx.boletera.mobile.ui.taquilla.Pastilla
import mx.boletera.mobile.ui.taquilla.Texto
import mx.boletera.mobile.ui.taquilla.rememberDisposicion
import mx.boletera.mobile.ui.taquilla.rememberEnLinea
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import mx.boletera.mobile.ui.v4.EsquemaDeEscaner
import mx.boletera.mobile.ui.v4.LocalV4
import mx.boletera.mobile.ui.v4.esquemaDeEscaner
import mx.boletera.mobile.ui.v4.partirFuncionesParaElegir
import mx.boletera.mobile.ui.v4.fechaCorta24ConNota
import mx.boletera.mobile.ui.v4.V4Oro
import mx.boletera.mobile.ui.v4.V4Dim
import mx.boletera.mobile.ui.admin.PosterDeEvento
import mx.boletera.mobile.ui.v4.V4BarraInferior
import mx.boletera.mobile.ui.v4.V4DesvanecidoAbajo
import mx.boletera.mobile.ui.v4.v4DesvanecerArriba
import mx.boletera.mobile.ui.v4.V4Gl
import mx.boletera.mobile.ui.v4.V4GlEquipo
import mx.boletera.mobile.ui.v4.V4Icono
import mx.boletera.mobile.ui.v4.V4Insignia
import mx.boletera.mobile.ui.v4.V4Letra
import mx.boletera.mobile.ui.v4.V4Tono
import mx.boletera.mobile.ui.v4.V4NocheSiempre
import mx.boletera.mobile.ui.v4.V4Pestana
import mx.boletera.mobile.ui.v4.V4RielFlotante
import mx.boletera.mobile.ui.v4.V4Tarjeta
import mx.boletera.mobile.ui.v4.inicialesDeAvatar
import mx.boletera.mobile.ui.v4.v4Cristal

/** El verde de «pasa» (el mismo del veredicto): «148 dentro» y el color de lo que va bien. */
private val ColorEscanear = BtTemas.Noche.success
private val AmbarSinSenal = BtTemas.Noche.warn

/** Pestañas de la puerta (diseño v4: Escanear · En vivo · Buscar). El color ya no distingue una de otra: manda el champaña de la barra. */
private enum class PestanaPuerta(val etiqueta: String) {
    ESCANEAR("Escanear"),
    EN_VIVO("En vivo"),
    BUSCAR("Buscar"),
}

/** La misma barra del diseño en la barra inferior flotante y en el riel: glifo en línea inactivo y relleno activo. */
private val PestanasDeLaPuerta: List<V4Pestana> = listOf(
    V4Pestana(PestanaPuerta.ESCANEAR.name, "Escanear", V4GlEquipo.QrCodeRegular, V4GlEquipo.QrCodeFill),
    V4Pestana(PestanaPuerta.EN_VIVO.name, "En vivo", V4GlEquipo.PulseRegular, V4GlEquipo.PulseBold),
    V4Pestana(PestanaPuerta.BUSCAR.name, "Buscar", V4Gl.LupaRegular, V4Gl.LupaFill),
)

/**
 * Interfaz de la puerta: elige la función, elige tu puerta y escanea con la cámara (o con un lector externo, o escribiendo
 * el código); el veredicto ocupa toda la pantalla (PuertaVeredicto.kt). La app solo muestra: el API decide si el boleto pasa
 * (y, sin señal, la lista descargada).
 */
@Composable
fun PuertaApp(
    api: ApiClient,
    session: SessionStore,
    onCambiarPerfil: (Perfil) -> Unit,
    onSalir: () -> Unit,
) {
    // La Puerta es un quiosco: siempre Noche (diseño v4), sin importar la apariencia del teléfono.
    V4NocheSiempre { PuertaContenido(api, session, onCambiarPerfil, onSalir) }
}

@Composable
private fun PuertaContenido(
    api: ApiClient,
    session: SessionStore,
    onCambiarPerfil: (Perfil) -> Unit,
    onSalir: () -> Unit,
) {
    val contexto = LocalContext.current.applicationContext
    val vm: PuertaViewModel = viewModel(
        key = "puerta-${session.userId()}",
        factory = PuertaViewModel.Factory(contexto, api, session),
    )
    val piel = LocalPiel.current
    val disp = rememberDisposicion()
    var verPerfil by rememberSaveable { mutableStateOf(false) }
    var verHistorial by rememberSaveable { mutableStateOf(false) }
    var verCodigo by rememberSaveable { mutableStateOf(false) }
    var verSupervision by rememberSaveable { mutableStateOf(false) }
    var confirmarCambio by rememberSaveable { mutableStateOf(false) }
    var pestanaNombre by rememberSaveable { mutableStateOf(PestanaPuerta.ESCANEAR.name) }
    val pestana = PestanaPuerta.valueOf(pestanaNombre)
    val enLinea = rememberEnLinea()
    val dueno = LocalLifecycleOwner.current

    // Cerrar sesión (o que la sesión venza) primero sube lo escaneado sin señal y borra la lista y las claves de la
    // puerta: ninguna clave de boleto se queda en el teléfono de quien ya salió. (Cerrar sesión desde otro perfil
    // también las borra: lo hace `SessionStore.logout`.)
    val alSalir: () -> Unit = { vm.salirDeLaPuerta(MotivoBorrado.CERRAR_SESION, onSalir) }

    // 401: se anota quién era para que Entrar diga «Tu sesión venció»; lo escaneado sin señal sigue en la cola del teléfono.
    LaunchedEffect(vm.sesionVencida) {
        if (vm.sesionVencida) {
            session.marcarSesionVencida()
            alSalir()
        }
    }
    LaunchedEffect(enLinea) { vm.cambioDeRed(enLinea) }
    BackHandler(enabled = verPerfil) { verPerfil = false }
    // Atrás desde «En vivo» o «Buscar» vuelve al escáner (lo que se espera en la puerta); no saca de la app a media fila.
    BackHandler(enabled = vm.eventoId != null && !verPerfil && pestana != PestanaPuerta.ESCANEAR) {
        pestanaNombre = PestanaPuerta.ESCANEAR.name
    }

    // El conteo en vivo se refresca cada 15 s mientras la app se ve; en segundo plano no gasta batería.
    LaunchedEffect(vm.eventoId) {
        if (vm.eventoId == null) return@LaunchedEffect
        dueno.lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
            // Al abrir y al volver a la app: si ya pasó la hora de las claves se borran, sin esperar al reloj.
            vm.alReanudar()
            while (true) {
                vm.refrescarEnVivo()
                delay(15_000)
            }
        }
    }

    val hayFuncion = vm.eventoId != null
    val iniciales = iniciales(session.userName() ?: session.userEmail())
    // Riel desde 600 dp o con el teléfono acostado (la misma regla del Admin y del Promotor).
    val usarRiel = usaRielEquipo(disp.anchoDp, disp.altoDp) || disp.apaisado
    val mostrarNavegacion = hayFuncion && !verPerfil
    // El lector externo (teclado Bluetooth/USB) solo escucha con el escáner a la vista y ninguna hoja que necesite el teclado.
    val lectorActivo = hayFuncion && !verPerfil && pestana == PestanaPuerta.ESCANEAR && !verHistorial && !verCodigo &&
        !verSupervision && !confirmarCambio && !vm.hojaDePuerta && vm.porDeshacer == null
    val alLlamar: () -> Unit = {
        val telefono = vm.telefonoDeSupervision
        if (telefono != null) marcarNumero(contexto, telefono) else verSupervision = true
    }

    Box(Modifier.fillMaxSize()) {
        Scaffold(
            containerColor = piel.fondo,
            contentWindowInsets = WindowInsets(0),
            bottomBar = {
                if (mostrarNavegacion && !usarRiel) {
                    // Sobre la cámara no hay velo: ahí la imagen llega hasta la barra.
                    val velo = if (pestana == PestanaPuerta.ESCANEAR) Modifier else Modifier.v4DesvanecerArriba(piel.fondo)
                    Box(Modifier.fillMaxWidth().then(velo)) { BarraPuerta(pestana) { pestanaNombre = it.name } }
                }
            },
        ) { pad ->
            Row(Modifier.padding(pad).fillMaxSize()) {
                if (mostrarNavegacion && usarRiel) {
                    // Riel flotante (diseño 95): tarjeta propia con su borde, también sobre la cámara (PU-B1).
                    RielPuerta(pestana) { pestanaNombre = it.name }
                }
                Box(Modifier.weight(1f).fillMaxHeight()) {
                    val rol = session.userRole()
                    when {
                        verPerfil -> Column(Modifier.fillMaxSize().statusBarsPadding().navigationBarsPadding()) {
                            BarraSuperior("Perfil", chipDe(vm, enLinea), iniciales, atras = true, onPerfil = { verPerfil = false })
                            PerfilEquipoScreen(
                                nombre = session.userName(),
                                correo = session.userEmail(),
                                rol = nombreDeRol(rol),
                                organizacion = session.organizationName(),
                                perfilActual = Perfil.PUERTA,
                                disponibles = perfilesDisponibles(rol),
                                onCambiar = onCambiarPerfil,
                                onSalir = alSalir,
                                // El título «Perfil» ya lo dice la barra de arriba: no se repite.
                                conTitulo = false,
                                extra = {
                                    ExtraDePerfilEquipo(
                                        "Esta sesión en la puerta",
                                        cifrasDeLaPuerta(vm, enLinea),
                                        detalleDeSonido = "Al leer cada boleto",
                                    )
                                },
                            )
                        }
                        !hayFuncion -> ElegirFuncion(vm, enLinea, iniciales) { verPerfil = true }
                        pestana == PestanaPuerta.ESCANEAR -> EscanerScreen(
                            vm = vm,
                            disp = disp,
                            lectorActivo = lectorActivo,
                            onHistorial = { verHistorial = true },
                            onEscribirCodigo = { verCodigo = true },
                        ) {
                            CabeceraDeCamara(
                                vm, enLinea, iniciales,
                                onPerfil = { verPerfil = true },
                                onCambiarFuncion = { confirmarCambio = true },
                                // Acostado en teléfono, la puerta elegida va sobre la cámara, a la izquierda (no le quita alto al marco).
                                conChipDePuerta = esquemaDeEscaner(disp.anchoDp, disp.altoDp) != EsquemaDeEscaner.TELEFONO_ACOSTADO,
                            )
                        }
                        // Con riel (acostado o tableta) nadie más reparte el inset de abajo: la barra de gestos ya no tapa «Dejar pasar».
                        pestana == PestanaPuerta.EN_VIVO -> Column(Modifier.fillMaxSize().then(if (usarRiel) Modifier.navigationBarsPadding() else Modifier)) {
                            CabeceraDeFuncion(vm, enLinea, iniciales, onPerfil = { verPerfil = true }, onCambiarFuncion = { confirmarCambio = true })
                            EnVivoScreen(vm, enLinea)
                        }
                        else -> Column(Modifier.fillMaxSize().then(if (usarRiel) Modifier.navigationBarsPadding() else Modifier)) {
                            CabeceraDeFuncion(vm, enLinea, iniciales, onPerfil = { verPerfil = true }, onCambiarFuncion = { confirmarCambio = true })
                            BuscarScreen(vm)
                        }
                    }
                }
            }
        }

        // El veredicto va a PANTALLA COMPLETA, encima de todo (también de la barra de abajo).
        if (!verPerfil) {
            VeredictoPuerta(
                visible = vm.veredicto,
                onCerrar = vm::descartarVeredicto,
                onLlamar = alLlamar,
                onNoPasa = vm::noPasaDesdeVeredicto,
                onDejarPasar = vm::pedirDejarPasar,
                modifier = Modifier.fillMaxSize(),
            )
        }
    }

    if (verHistorial) HojaDeHistorial(vm) { verHistorial = false }
    if (vm.hojaDePuerta) HojaElegirPuerta(vm)
    if (verCodigo) HojaCodigoManual(vm) { verCodigo = false }
    if (vm.porDeshacer != null) HojaDeshacer(vm)
    if (vm.porDejarPasar != null) HojaDejarPasar(vm)
    if (verSupervision) HojaSupervision(vm) { verSupervision = false }
    if (confirmarCambio) {
        HojaConfirmarCambio(
            titulo = vm.funcionActual()?.titulo,
            onCambiar = {
                confirmarCambio = false
                vm.elegirFuncion(null)
            },
            onSeguir = { confirmarCambio = false },
        )
    }
}

internal fun iniciales(nombre: String?): String =
    sinConectores((nombre ?: "?").split(' ', '@').filter { it.isNotBlank() }).take(2).joinToString("") { it.first().uppercase() }

/** Cifras de la sesión para el Perfil: función, escaneos y lo que queda por sincronizar. */
private fun cifrasDeLaPuerta(vm: PuertaViewModel, enLinea: Boolean): List<Pair<String, String>> = buildList {
    vm.funcionActual()?.let { add("Función" to it.titulo) }
    vm.puertaElegida?.let { add("Tu puerta" to it.nombre) }
    // De ESTE teléfono: «Han entrado» de En vivo es el total del evento entre todas las puertas. «Dentro ahora» es el
    // mismo número que el encabezado y En vivo (un solo origen: `vm.dentro`), y los avisos van aparte de los rechazos.
    vm.dentro?.let { add("Dentro ahora" to miles(it)) }
    // Palabras de la puerta, sin jerga (PU-A4-13): «Escaneos» contaba también las admisiones a mano.
    // Sin nada escaneado, cuatro renglones en cero no dicen nada: una sola línea (valor vacío = nota sin cifra).
    if (sesionSinEscaneos(vm.escaneos, vm.entradas, vm.salidas, vm.rechazos, vm.avisos)) {
        add(SESION_SIN_ESCANEOS to "")
    } else {
        add("Boletos revisados" to miles(vm.escaneos))
        add("Entradas que registraste" to miles(vm.entradas))
        add("Salidas que registraste" to miles(vm.salidas))
        add("Rechazos" to miles(vm.rechazos))
        if (vm.avisos > 0) add("Avisos (no se marcó)" to miles(vm.avisos))
    }
    // Mismo estado que dice el encabezado y En vivo: un solo origen (`estadoDeSincronizacion`).
    add("Envío" to estadoDeSincronizacion(enLinea, vm.pendientes, vm.sincronizando))
}

/** El chip de señal del encabezado: «Sin señal · 3 por enviar». null cuando no hay nada que decir. */
private fun chipDe(vm: PuertaViewModel, enLinea: Boolean): ChipSenal? =
    chipDeSenal(enLinea, vm.pendientes, vm.sincronizando, vm.lista is EstadoLista.Lista)

private fun colorDeTono(tono: TonoVeredicto): Color = when (tono) {
    TonoVeredicto.VERDE -> ColorEscanear
    TonoVeredicto.AMBAR -> AmbarSinSenal
    TonoVeredicto.ROJO -> BtTemas.Noche.danger
}

// ───────────────────────── Cabeceras ─────────────────────────

/**
 * Avatar de 56 dp (diseño v4): círculo de cristal con filo y las iniciales en Archivo. La letra no crece con la del teléfono
 * (se dibuja en `sp` fijo dentro de `ConLetraAcotada`): «MA» cabe aun al 200 %.
 */
@Composable
private fun BotonAvatar(iniciales: String, onClick: () -> Unit) {
    val c = LocalV4.current
    Box(
        Modifier
            .size(56.dp)
            .v4Cristal(CircleShape)
            .clickable(role = Role.Button, onClickLabel = "Abrir perfil", onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        Text(iniciales, color = c.tx, style = V4Letra.FigS, maxLines = 1, softWrap = false)
    }
}

/** Barra de una fila: marca, título y avatar. El aviso de señal solo sale cuando falta. */
@Composable
private fun BarraSuperior(
    titulo: String,
    chip: ChipSenal?,
    iniciales: String,
    atras: Boolean = false,
    onPerfil: () -> Unit,
) {
    val piel = LocalPiel.current
    val c = LocalV4.current
    ConLetraAcotada {
    Row(
        Modifier.fillMaxWidth().background(piel.fondo).heightIn(min = 64.dp).padding(horizontal = 16.dp, vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (atras) {
            Box(
                Modifier.size(56.dp).clickable(role = Role.Button, onClickLabel = "Volver", onClick = onPerfil),
                contentAlignment = Alignment.Center,
            ) { V4Icono(V4Gl.CaretLeft, c.tx, tam = 26.dp, descripcion = "Volver") }
            Spacer(Modifier.width(8.dp))
        }
        Text(
            titulo,
            color = c.tx,
            style = V4Letra.Title.copy(fontSize = 28.sp, lineHeight = 32.sp),
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.weight(1f),
        )
        if (chip != null) {
            Spacer(Modifier.width(8.dp))
            // Dos renglones y un ancho tope: «Sin señal · sin lista descargada» ya no se corta con «…» (PU-A4-11).
            // Con letra grande el chip largo dejaba el título en «P…» (A6-PUERTA-14): en la barra va corto («Sin señal») y el detalle
            // («· sin lista descargada») lo dice la banda de abajo.
            val corto = LocalDensity.current.fontScale > 1.15f
            Pastilla(
                if (corto) chip.texto.substringBefore(" · ") else chip.texto,
                colorDeTono(chip.tono),
                Modifier.widthIn(max = 220.dp),
                conPunto = true,
                maxLineas = 2,
            )
        }
        if (!atras) {
            Spacer(Modifier.width(12.dp))
            BotonAvatar(iniciales, onPerfil)
        }
    }
    }
}

/**
 * Franja de las pestañas En vivo y Buscar: UNA fila con la función elegida (se puede cambiar, con confirmación) y el
 * perfil. Debajo, solo si hace falta, la banda de estado sin señal.
 */
@Composable
private fun CabeceraDeFuncion(vm: PuertaViewModel, enLinea: Boolean, iniciales: String, onPerfil: () -> Unit, onCambiarFuncion: () -> Unit) {
    val piel = LocalPiel.current
    ConLetraAcotada {
        Column(Modifier.fillMaxWidth().background(piel.fondo).statusBarsPadding()) {
            Row(
                Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 6.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                FuncionElegida(vm, Modifier.weight(1f), onClick = onCambiarFuncion)
                Spacer(Modifier.width(10.dp))
                BotonAvatar(iniciales, onPerfil)
            }
            if (vm.hayQueElegirPuerta) {
                Row(Modifier.fillMaxWidth().padding(start = 16.dp, end = 16.dp, bottom = 6.dp)) {
                    ChipDePuerta(vm, sobreCamara = false)
                }
            }
            BandaSinRed(vm, enLinea)
        }
    }
}

/** Función de esta puerta; tocarla pide confirmar antes de salir a elegir otra. */
@Composable
private fun FuncionElegida(vm: PuertaViewModel, modifier: Modifier = Modifier, sobreCamara: Boolean = false, onClick: () -> Unit) {
    val c = LocalV4.current
    val funcion = vm.funcionActual()
    // Con letra grande el nombre baja a dos renglones y se quitan fecha y sede: el nombre completo se lee (G15).
    val escala = LocalDensity.current.fontScale
    // Acostado la píldora va en una línea (nombre · fecha): el alto es del resultado, no del encabezado (PU-G3).
    val acostado = LocalConfiguration.current.screenHeightDp < 480
    // Diseño v4: una píldora de cristal con el nombre, «sáb 27 feb · Auditorio…» en un solo renglón y el chevrón.
    Row(
        modifier
            .heightIn(min = 56.dp)
            .v4Cristal(RoundedCornerShape(28.dp), if (sobreCamara) Color.Black.copy(alpha = 0.55f) else c.card)
            .clickable(role = Role.Button, onClickLabel = "Cambiar de función", onClick = onClick)
            .padding(start = 18.dp, end = 12.dp, top = 6.dp, bottom = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f)) {
            Text(
                funcion?.titulo ?: "Elige una función",
                color = c.tx,
                style = V4Letra.Section.copy(fontSize = 18.sp, lineHeight = 22.sp),
                maxLines = ReglasFuncion.lineasDeNombreEnPildora(escala, acostado),
                overflow = TextOverflow.Ellipsis,
            )
            if (ReglasFuncion.conDetalle(escala) && !acostado) {
                val detalle = listOfNotNull(
                    fechaCorta24ConNota(funcion?.inicio, funcion?.zona).takeIf { it.isNotBlank() },
                    funcion?.recinto?.takeIf { it.isNotBlank() },
                ).joinToString(" · ")
                if (detalle.isNotEmpty()) Text(detalle, color = c.tx2, style = V4Letra.Meta, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
        Spacer(Modifier.width(6.dp))
        V4Icono(V4Gl.CaretDown, c.tx2, tam = 20.dp)
    }
}

/**
 * Banda de estado de la lista sin señal:
 *  - sin señal y con lista: «Sin señal · validando en el teléfono» (ámbar);
 *  - sin señal y sin lista: lo dice en rojo (no hay con qué validar);
 *  - con señal y escaneos pendientes: «N por sincronizar» con botón (56 dp);
 *  - recién enviados: «Se enviaron N escaneos» (verde, unos segundos);
 *  - descargando la lista: el avance.
 * Sin nada que decir no ocupa lugar.
 */
@Composable
private fun BandaSinRed(vm: PuertaViewModel, enLinea: Boolean) {
    val lista = vm.lista
    val chip = chipDe(vm, enLinea)
    val envio = vm.avisoDeEnvio
    val (texto, color, icono) = when {
        // Sin señal: el mismo texto del chip del encabezado («Sin señal · 3 por enviar»), no dos versiones.
        !enLinea && chip != null -> Triple(
            if (lista is EstadoLista.Lista) chip.texto else "${chip.texto}: no se puede validar",
            colorDeTono(chip.tono),
            Ph.CloudSlash,
        )
        lista is EstadoLista.Descargando -> Triple(
            "Descargando la lista para trabajar sin señal… ${miles(lista.cargados)}",
            BtTemas.Noche.info,
            Ph.ArrowsClockwise,
        )
        vm.sincronizando && chip != null -> Triple(chip.texto, BtTemas.Noche.info, Ph.ArrowsClockwise)
        envio != null && vm.pendientes == 0 -> Triple(envio, BtTemas.Noche.success, Ph.CloudCheck)
        vm.pendientes > 0 && chip != null -> Triple(chip.texto, colorDeTono(chip.tono), Ph.CloudArrowUp)
        vm.conflictos.isNotEmpty() -> Triple(
            "${vm.conflictos.size} ${if (vm.conflictos.size == 1) "boleto escaneado" else "boletos escaneados"} también en otra puerta",
            BtTemas.Noche.danger,
            Ph.WarningFill,
        )
        else -> {
            // Sin nada urgente: si la lista bajó sin claves de firma, un aviso discreto dice por qué.
            // A6-PUERTA-04: era una franja PERMANENTE (≈27 % del alto); ahora se puede descartar y no vuelve en esta función.
            if (vm.avisoDeClavesDescartado) return
            val aviso = ((lista as? EstadoLista.Lista)?.meta?.sinClavesMotivo).let(::avisoDeClaves) ?: return
            AvisoDeClaves(aviso, onDescartar = vm::descartarAvisoDeClaves)
            return
        }
    }
    val formaBanda = RoundedCornerShape(22.dp)
    Row(
        Modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp, vertical = 4.dp)
            .clip(formaBanda)
            .background(color.copy(alpha = 0.18f))
            .border(1.dp, color.copy(alpha = 0.40f), formaBanda)
            .heightIn(min = 56.dp)
            .padding(horizontal = 16.dp, vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(icono, contentDescription = null, tint = color, modifier = Modifier.size(26.dp))
        Spacer(Modifier.width(10.dp))
        Text(
            texto,
            color = Color.White,
            style = V4Letra.Strong,
            maxLines = 2,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.weight(1f),
        )
        if (enLinea && (vm.pendientes > 0 || vm.conflictos.isNotEmpty()) && !vm.sincronizando) {
            Spacer(Modifier.width(8.dp))
            Box(
                Modifier
                    .heightIn(min = 56.dp)
                    .background(color, RoundedCornerShape(14.dp))
                    .clickable(
                        role = Role.Button,
                        onClickLabel = if (vm.pendientes > 0) "Sincronizar ahora" else "Entendido",
                    ) { if (vm.pendientes > 0) vm.actualizarListaAhora() else vm.descartarConflictos() }
                    .padding(horizontal = 14.dp),
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    if (vm.pendientes > 0) "Sincronizar" else "Entendido",
                    color = Color.Black,
                    fontSize = 16.sp,
                    fontWeight = FontWeight.Bold,
                    fontFamily = Fuentes.Texto,
                    maxLines = 1,
                )
            }
        }
    }
}

/** Aviso pequeño y callado: no es una falla, solo explica por qué esta lista no comprueba la firma del QR sin señal. */
@Composable
private fun AvisoDeClaves(texto: String, onDescartar: () -> Unit) {
    val forma = RoundedCornerShape(22.dp)
    Row(
        Modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp, vertical = 4.dp)
            .clip(forma)
            .background(LocalPiel.current.superficie.copy(alpha = 0.92f))
            .border(1.dp, Color.White.copy(alpha = 0.10f), forma)
            .padding(start = 16.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        val suave = LocalPiel.current.tintaSuave
        Icon(Ph.Info, contentDescription = null, tint = suave, modifier = Modifier.size(20.dp))
        Spacer(Modifier.width(8.dp))
        Text(
            texto,
            color = suave,
            fontSize = 14.sp,
            fontFamily = Fuentes.Texto,
            maxLines = 2,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.weight(1f),
        )
        Box(
            Modifier.size(56.dp).clickable(role = Role.Button, onClickLabel = "Ocultar este aviso", onClick = onDescartar),
            contentAlignment = Alignment.Center,
        ) {
            Icon(Ph.X, contentDescription = "Ocultar este aviso", tint = suave, modifier = Modifier.size(22.dp))
        }
    }
}

/** «148 dentro»: la cifra grande en Archivo sobre el verde de «pasa», con su resplandor (diseño v4). */
@Composable
private fun PildoraDentro(valor: String) {
    val forma = RoundedCornerShape(28.dp)
    val verde = BtVeredicto.Pase.fondo
    Column(
        Modifier
            .heightIn(min = 56.dp)
            .widthIn(min = 72.dp)
            .shadow(10.dp, forma, clip = false, ambientColor = verde, spotColor = verde)
            .clip(forma)
            .background(verde)
            .padding(horizontal = 14.dp, vertical = 4.dp)
            .semantics(mergeDescendants = true) { contentDescription = "$valor dentro" },
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        Text(valor, color = Color.Black, style = V4Letra.FigM.copy(fontSize = 24.sp, lineHeight = 26.sp), maxLines = 1, softWrap = false)
        Text("dentro", color = Color.Black, style = V4Letra.LabelStrong, maxLines = 1, softWrap = false)
    }
}

/** Encima de la cámara, UNA fila: función, aforo dentro y avatar. Entrada/Salida bajó junto al pulgar. */
@Composable
private fun CabeceraDeCamara(
    vm: PuertaViewModel,
    enLinea: Boolean,
    iniciales: String,
    onPerfil: () -> Unit,
    onCambiarFuncion: () -> Unit,
    conChipDePuerta: Boolean,
) {
    ConLetraAcotada {
    Column(Modifier.fillMaxWidth().statusBarsPadding()) {
        Row(
            Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            FuncionElegida(vm, Modifier.weight(1f), sobreCamara = true, onClick = onCambiarFuncion)
            PildoraDentro(vm.dentro?.let { miles(it) } ?: "—")
            BotonAvatar(iniciales, onPerfil)
        }
        // Tu puerta, siempre a la vista: con teléfono acostado pasa a la columna de controles (no le quita sitio al marco).
        if (conChipDePuerta && vm.hayQueElegirPuerta) {
            Row(Modifier.fillMaxWidth().padding(start = 16.dp, end = 16.dp, bottom = 6.dp)) {
                ChipDePuerta(vm, sobreCamara = true)
            }
        }
        BandaSinRed(vm, enLinea)
    }
    }
}

/** Entrada / Salida. Se queda como la dejaste hasta que la cambies. */
@Composable
internal fun InterruptorDeModo(vm: PuertaViewModel, modifier: Modifier = Modifier, sobreCamara: Boolean = true) {
    val c = LocalV4.current
    val forma = RoundedCornerShape(50)
    // Diseño v4: cápsula de cristal; la opción activa se levanta con un relleno claro y filo. Ya no hay azul petróleo.
    Row(
        modifier
            .heightIn(min = 56.dp)
            .v4Cristal(forma, if (sobreCamara) Color.Black.copy(alpha = 0.55f) else c.card2)
            .padding(4.dp)
            .selectableGroup(),
        horizontalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        ModoPuerta.entries.forEach { m ->
            val activo = vm.modo == m
            Box(
                Modifier
                    .weight(1f)
                    .heightIn(min = 48.dp)
                    .clip(forma)
                    .background(if (activo) Color.White.copy(alpha = 0.12f) else Color.Transparent)
                    .then(if (activo) Modifier.border(1.dp, c.line2, forma) else Modifier)
                    .clickable(role = Role.RadioButton, onClickLabel = m.etiqueta) { vm.cambiarModo(m) },
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    m.etiqueta,
                    color = if (activo) c.tx else c.tx2,
                    style = if (activo) V4Letra.Strong.copy(fontSize = 18.sp) else V4Letra.Body.copy(fontSize = 18.sp, fontWeight = FontWeight.Medium),
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
    }
}

@Composable
private fun BarraPuerta(actual: PestanaPuerta, onElegir: (PestanaPuerta) -> Unit) {
    // Barra flotante del diseño v4 (la misma del comprador): la pestaña activa es la cápsula champaña con letra negra en Noche.
    V4BarraInferior(
        pestanas = PestanasDeLaPuerta,
        actual = actual.name,
        onIr = { ruta -> PestanaPuerta.entries.firstOrNull { it.name == ruta }?.let(onElegir) },
    )
}

/** Riel lateral flotante (diseño 95): teléfono acostado y tablets. El logo arriba y las pestañas; la activa en champaña. */
@Composable
private fun RielPuerta(actual: PestanaPuerta, onElegir: (PestanaPuerta) -> Unit) {
    V4RielFlotante(
        pestanas = PestanasDeLaPuerta,
        actual = actual.name,
        onIr = { ruta -> PestanaPuerta.entries.firstOrNull { it.name == ruta }?.let(onElegir) },
    )
}

/** «¿Cambiar de función?»: cambiarla sin querer mientras hay fila no es poca cosa, así que se confirma. */
@Composable
private fun HojaConfirmarCambio(titulo: String?, onCambiar: () -> Unit, onSeguir: () -> Unit) {
    val piel = LocalPiel.current
    HojaInferior(onCerrar = onSeguir) {
        Texto("¿Cambiar de función?", tamano = 22.sp, peso = FontWeight.Bold, modifier = Modifier.padding(vertical = 8.dp))
        Texto(
            if (titulo != null) "Dejarás de escanear «$titulo» y tendrás que elegir otra." else "Tendrás que elegir otra función.",
            color = piel.tintaSuave,
        )
        Spacer(Modifier.height(16.dp))
        BotonGrande("Seguir en esta función", onClick = onSeguir, fondo = BtVeredicto.Pase.fondo, tinta = BtVeredicto.Pase.letra)
        Spacer(Modifier.height(10.dp))
        BotonContorno("Sí, cambiar de función", onCambiar)
    }
}

// ───────────────────────── Elegir función ─────────────────────────

@Composable
private fun ElegirFuncion(vm: PuertaViewModel, enLinea: Boolean, iniciales: String, onPerfil: () -> Unit) {
    val piel = LocalPiel.current
    val c = LocalV4.current
    Column(Modifier.fillMaxSize().statusBarsPadding().navigationBarsPadding()) {
        BarraSuperior("Puerta", chipDe(vm, enLinea), iniciales, onPerfil = onPerfil)
        when (val f = vm.funciones) {
            CargaPersonal.Cargando -> EstadoCargando(texto = "Cargando funciones…", onReintentar = vm::cargarFunciones)
            is CargaPersonal.Falla -> EstadoError(f.error.mensaje, f.error.sinSenal, vm::cargarFunciones)
            is CargaPersonal.Listo -> {
                if (f.datos.isEmpty()) {
                    Column(Modifier.fillMaxSize().padding(24.dp), verticalArrangement = Arrangement.Center) {
                        EstadoVacio(
                            Ph.CalendarX,
                            "No hay funciones para escanear",
                            "Cuando tu organización tenga una función a la venta, aparece aquí.",
                            piel.acento,
                        )
                        BotonContorno("Actualizar", vm::cargarFunciones)
                    }
                } else {
                    val ordenadas = remember(f.datos) { ordenarFuncionesParaElegir(f.datos) }
                    val (destacada, resto) = remember(ordenadas) { partirFuncionesParaElegir(ordenadas) }
                    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.TopCenter) {
                        LazyColumn(
                            Modifier.widthIn(max = MedidasEquipo.COLUMNA_MAX_DP.dp).fillMaxHeight(),
                            contentPadding = PaddingValues(start = 16.dp, top = 16.dp, end = 16.dp, bottom = 32.dp),
                            verticalArrangement = Arrangement.spacedBy(12.dp),
                        ) {
                            item {
                                // Puede ocupar dos renglones con letra grande: no se corta con «…».
                                Text("¿Qué función escaneas?", color = c.tx, style = V4Letra.Title.copy(fontSize = 28.sp, lineHeight = 32.sp))
                                Spacer(Modifier.height(6.dp))
                                Text("Elígela una vez; la app la recuerda.", color = c.tx2, style = V4Letra.Body)
                                Spacer(Modifier.height(4.dp))
                            }
                            // La de hoy (en curso u hoy) va destacada arriba, con el arte del evento; las demás, compactas debajo.
                            destacada?.let { d ->
                                item(key = d.id) { TarjetaFuncionDestacada(d) { vm.elegirFuncion(d.id) } }
                            }
                            if (resto.isNotEmpty()) {
                                if (destacada != null) {
                                    item(key = "otras") {
                                        Text("Otras funciones", color = c.tx2, style = V4Letra.LabelStrong, modifier = Modifier.padding(top = 8.dp, start = 4.dp))
                                    }
                                }
                                items(resto, key = { it.id }) { funcion -> FilaFuncionCompacta(funcion) { vm.elegirFuncion(funcion.id) } }
                            }
                        }
                        V4DesvanecidoAbajo(c.bg)
                    }
                }
            }
        }
    }
}

/** La función de hoy, grande: el arte del evento (o su inicial y su fecha si el servidor no manda arte), el momento y cómo se llama. */
@Composable
private fun TarjetaFuncionDestacada(funcion: PosFuncion, onClick: () -> Unit) {
    val c = LocalV4.current
    val momento = momentoDeFuncion(funcion.inicio, zona = funcion.zona)
    val detalle = listOfNotNull(fechaCorta24ConNota(funcion.inicio, funcion.zona).takeIf { it.isNotBlank() }, funcion.recinto?.takeIf { it.isNotBlank() }).joinToString(" · ")
    // Acostado, el botón va a la derecha: debajo del cartel quedaba fuera de la pantalla.
    val acostado = LocalConfiguration.current.screenHeightDp < 480
    // El toque es de toda la tarjeta; esto solo dice qué pasa al tocarla.
    val boton: @Composable (Modifier) -> Unit = { m ->
        Row(
            m.heightIn(min = 52.dp).background(c.ink, RoundedCornerShape(50)).padding(horizontal = 20.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.Center,
        ) {
            Text("Escanear esta función", color = c.onInk, style = V4Letra.Strong, maxLines = 2, textAlign = TextAlign.Center, modifier = Modifier.weight(1f, fill = false))
            Spacer(Modifier.width(8.dp))
            V4Icono(V4Gl.CaretRight, c.onInk, tam = 20.dp, descripcion = "Elegir esta función")
        }
    }
    V4Tarjeta(Modifier.fillMaxWidth(), radio = V4Dim.RXl, onClick = onClick, relleno = PaddingValues(16.dp)) {
        Row(verticalAlignment = if (acostado) Alignment.CenterVertically else Alignment.Top) {
            PosterDeEvento(funcion.imagen, funcion.titulo, funcion.inicio, ancho = if (acostado) 72.dp else 96.dp, color = V4Oro.C400, conFecha = true, zona = funcion.zona)
            Spacer(Modifier.width(14.dp))
            Column(Modifier.weight(1f)) {
                momento.etiqueta?.let {
                    V4Insignia(it, if (momento == MomentoFuncion.EN_CURSO) V4Tono.Ok else V4Tono.Atencion)
                    Spacer(Modifier.height(8.dp))
                }
                Text(
                    funcion.titulo,
                    color = c.tx,
                    style = V4Letra.Title.copy(fontSize = 24.sp, lineHeight = 28.sp),
                    maxLines = 3,
                    overflow = TextOverflow.Ellipsis,
                )
                if (detalle.isNotBlank()) {
                    Text(detalle, color = c.tx2, style = V4Letra.Meta, maxLines = 3, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 4.dp))
                }
            }
            if (acostado) {
                Spacer(Modifier.width(16.dp))
                boton(Modifier.widthIn(max = 250.dp))
            }
        }
        if (!acostado) {
            Spacer(Modifier.height(14.dp))
            boton(Modifier.fillMaxWidth())
        }
    }
}

/** Una función que no es la de hoy: miniatura, nombre y fecha en una fila baja. */
@Composable
private fun FilaFuncionCompacta(funcion: PosFuncion, onClick: () -> Unit) {
    val c = LocalV4.current
    val detalle = listOfNotNull(fechaCorta24ConNota(funcion.inicio, funcion.zona).takeIf { it.isNotBlank() }, funcion.recinto?.takeIf { it.isNotBlank() }).joinToString(" · ")
    V4Tarjeta(Modifier.fillMaxWidth(), radio = V4Dim.RLg, onClick = onClick, relleno = PaddingValues(horizontal = 12.dp, vertical = 10.dp)) {
        Row(Modifier.heightIn(min = 60.dp), verticalAlignment = Alignment.CenterVertically) {
            PosterDeEvento(funcion.imagen, funcion.titulo, funcion.inicio, ancho = 44.dp, color = V4Oro.C400, conFecha = false, zona = funcion.zona)
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f)) {
                Text(funcion.titulo, color = c.tx, style = V4Letra.Strong, maxLines = 2, overflow = TextOverflow.Ellipsis)
                if (detalle.isNotBlank()) Text(detalle, color = c.tx2, style = V4Letra.Meta, maxLines = 2, overflow = TextOverflow.Ellipsis)
            }
            Spacer(Modifier.width(8.dp))
            V4Icono(V4Gl.CaretRight, c.tx3, tam = 20.dp, descripcion = "Elegir esta función")
        }
    }
}
