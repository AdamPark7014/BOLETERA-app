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
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.outlined.EventBusy
import androidx.compose.material.icons.outlined.ExpandMore
import androidx.compose.material.icons.outlined.PersonSearch
import androidx.compose.material.icons.outlined.QrCodeScanner
import androidx.compose.material.icons.outlined.Sensors
import androidx.compose.material3.Icon
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import kotlinx.coroutines.delay
import mx.boletera.mobile.data.*
import mx.boletera.mobile.ui.Fuentes
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.PerfilEquipoScreen
import mx.boletera.mobile.ui.colorDePerfil
import mx.boletera.mobile.ui.taquilla.AlturaBoton
import mx.boletera.mobile.ui.taquilla.EstadoCargando
import mx.boletera.mobile.ui.taquilla.EstadoError
import mx.boletera.mobile.ui.taquilla.EstadoVacio
import mx.boletera.mobile.ui.taquilla.Monto
import mx.boletera.mobile.ui.taquilla.Pastilla
import mx.boletera.mobile.ui.taquilla.Texto
import mx.boletera.mobile.ui.taquilla.BotonContorno
import mx.boletera.mobile.ui.taquilla.rememberEnLinea

/** Colores de cada pestaña de la puerta: a color siempre, nunca grises. */
private val ColorEscanear = Color(0xFF4ADE80)
private val ColorEnVivo = Color(0xFF7FC4FF)
private val ColorBuscar = Color(0xFFF2B54A)

private enum class PestanaPuerta(val etiqueta: String, val icono: ImageVector, val color: Color) {
    ESCANEAR("Escanear", Icons.Outlined.QrCodeScanner, ColorEscanear),
    EN_VIVO("En vivo", Icons.Outlined.Sensors, ColorEnVivo),
    BUSCAR("Buscar", Icons.Outlined.PersonSearch, ColorBuscar),
}

/**
 * Interfaz de la puerta: elige la función y escanea con la cámara; el veredicto es una hoja
 * grande verde o roja. La app solo muestra: el API decide si el boleto pasa.
 */
@Composable
fun PuertaApp(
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
    var verPerfil by rememberSaveable { mutableStateOf(false) }
    var pestanaNombre by rememberSaveable { mutableStateOf(PestanaPuerta.ESCANEAR.name) }
    val pestana = PestanaPuerta.valueOf(pestanaNombre)
    val enLinea = rememberEnLinea()
    val dueno = LocalLifecycleOwner.current

    LaunchedEffect(vm.sesionVencida) { if (vm.sesionVencida) onSalir() }
    BackHandler(enabled = verPerfil) { verPerfil = false }

    // El conteo en vivo se refresca cada 15 s mientras la app se ve; en segundo plano no gasta batería.
    LaunchedEffect(vm.eventoId) {
        if (vm.eventoId == null) return@LaunchedEffect
        dueno.lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
            while (true) {
                vm.refrescarEnVivo()
                delay(15_000)
            }
        }
    }

    val hayFuncion = vm.eventoId != null
    val iniciales = iniciales(session.userName() ?: session.userEmail())

    Box(Modifier.fillMaxSize()) {
        Scaffold(
            containerColor = piel.fondo,
            contentWindowInsets = WindowInsets(0),
            bottomBar = {
                if (hayFuncion && !verPerfil) BarraPuerta(pestana) { pestanaNombre = it.name }
            },
        ) { pad ->
            Box(Modifier.padding(pad).fillMaxSize()) {
                val rol = session.userRole()
                when {
                    verPerfil -> Column(Modifier.fillMaxSize().statusBarsPadding().navigationBarsPadding()) {
                        BarraSuperior("Perfil", enLinea, iniciales, atras = true, onPerfil = { verPerfil = false })
                        PerfilEquipoScreen(
                            nombre = session.userName(),
                            correo = session.userEmail(),
                            rol = nombreDeRol(rol),
                            organizacion = session.organizationName(),
                            perfilActual = Perfil.PUERTA,
                            disponibles = perfilesDisponibles(rol),
                            onCambiar = onCambiarPerfil,
                            onSalir = onSalir,
                        )
                    }
                    !hayFuncion -> ElegirFuncion(vm, enLinea, iniciales) { verPerfil = true }
                    pestana == PestanaPuerta.ESCANEAR -> EscanerScreen(vm) {
                        CabeceraDeCamara(vm, iniciales, onPerfil = { verPerfil = true })
                    }
                    pestana == PestanaPuerta.EN_VIVO -> Column(Modifier.fillMaxSize()) {
                        CabeceraDeFuncion(vm, enLinea, iniciales, onPerfil = { verPerfil = true })
                        EnVivoScreen(vm)
                    }
                    else -> Column(Modifier.fillMaxSize()) {
                        CabeceraDeFuncion(vm, enLinea, iniciales, onPerfil = { verPerfil = true })
                        BuscarScreen(vm)
                    }
                }
            }
        }

        // El veredicto va encima de todo, también de la barra de abajo.
        if (!verPerfil) {
            VeredictoPuerta(
                visible = vm.veredicto,
                onCerrar = vm::descartarVeredicto,
                modifier = Modifier.align(Alignment.BottomCenter),
            )
        }
    }
}

internal fun iniciales(nombre: String?): String =
    (nombre ?: "?").split(' ', '@').filter { it.isNotBlank() }.take(2).joinToString("") { it.first().uppercase() }

// ───────────────────────── Cabeceras ─────────────────────────

@Composable
private fun BotonAvatar(iniciales: String, onClick: () -> Unit) {
    Box(
        Modifier
            .size(56.dp)
            .background(colorDePerfil(Perfil.PUERTA), CircleShape)
            .border(2.dp, Color.White.copy(alpha = 0.35f), CircleShape)
            .clickable(role = Role.Button, onClickLabel = "Abrir perfil", onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        Text(iniciales, color = Color.White, fontSize = 20.sp, fontWeight = FontWeight.Bold)
    }
}

/** Barra simple (título + estado de la red + avatar). */
@Composable
private fun BarraSuperior(
    titulo: String,
    enLinea: Boolean,
    iniciales: String,
    atras: Boolean = false,
    onPerfil: () -> Unit,
) {
    val piel = LocalPiel.current
    Row(
        Modifier.fillMaxWidth().background(piel.superficie).padding(horizontal = 16.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (atras) {
            Box(
                Modifier.size(48.dp).clickable(role = Role.Button, onClickLabel = "Volver", onClick = onPerfil),
                contentAlignment = Alignment.Center,
            ) { Icon(Icons.AutoMirrored.Outlined.ArrowBack, contentDescription = "Volver", tint = piel.tinta) }
            Spacer(Modifier.width(8.dp))
        }
        Column(Modifier.weight(1f)) {
            Texto(titulo, tamano = 20.sp, peso = FontWeight.Bold, maxLineas = 1)
            Spacer(Modifier.height(4.dp))
            if (enLinea) Pastilla("En línea", piel.acento, conPunto = true)
            else Pastilla("Sin señal", Color(0xFFFFB347), conPunto = true)
        }
        if (!atras) {
            Spacer(Modifier.width(12.dp))
            BotonAvatar(iniciales, onPerfil)
        }
    }
}

/** Franja de las pestañas En vivo y Buscar: función elegida (se puede cambiar) y perfil. */
@Composable
private fun CabeceraDeFuncion(vm: PuertaViewModel, enLinea: Boolean, iniciales: String, onPerfil: () -> Unit) {
    val piel = LocalPiel.current
    Row(
        Modifier.fillMaxWidth().background(piel.superficie).statusBarsPadding().padding(horizontal = 16.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        FuncionElegida(vm, Modifier.weight(1f))
        Spacer(Modifier.width(10.dp))
        if (!enLinea) {
            Pastilla("Sin señal", Color(0xFFFFB347), conPunto = true)
            Spacer(Modifier.width(10.dp))
        }
        BotonAvatar(iniciales, onPerfil)
    }
}

/** Función de esta puerta; tocarla permite elegir otra. */
@Composable
private fun FuncionElegida(vm: PuertaViewModel, modifier: Modifier = Modifier, sobreCamara: Boolean = false) {
    val piel = LocalPiel.current
    val funcion = vm.funcionActual()
    Row(
        modifier
            .heightIn(min = 56.dp)
            .background(if (sobreCamara) Color(0x99000000) else piel.fondo, RoundedCornerShape(16.dp))
            .clickable(role = Role.Button, onClickLabel = "Cambiar de función") { vm.elegirFuncion(null) }
            .padding(horizontal = 14.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f)) {
            Texto(funcion?.titulo ?: "Función", peso = FontWeight.Bold, tamano = 17.sp, maxLineas = 1, color = Color.White)
            val detalle = listOfNotNull(
                fechaCorta(funcion?.inicio).takeIf { it.isNotBlank() },
                funcion?.recinto,
            ).joinToString(" · ")
            if (detalle.isNotBlank()) Texto(detalle, color = piel.tintaSuave, maxLineas = 1)
        }
        Spacer(Modifier.width(6.dp))
        Icon(Icons.Outlined.ExpandMore, contentDescription = null, tint = Color.White, modifier = Modifier.size(28.dp))
    }
}

/** Encima de la cámara: función, aforo dentro, avatar y el interruptor Entrada/Salida. */
@Composable
private fun CabeceraDeCamara(vm: PuertaViewModel, iniciales: String, onPerfil: () -> Unit) {
    Column(Modifier.fillMaxWidth().statusBarsPadding().padding(horizontal = 16.dp, vertical = 10.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            FuncionElegida(vm, Modifier.weight(1f), sobreCamara = true)
            Spacer(Modifier.width(10.dp))
            BotonAvatar(iniciales, onPerfil)
        }
        Spacer(Modifier.height(10.dp))
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            InterruptorDeModo(vm, Modifier.weight(1f))
            Row(
                Modifier
                    .heightIn(min = 56.dp)
                    .background(Color(0x99000000), RoundedCornerShape(16.dp))
                    .padding(horizontal = 14.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Monto(vm.dentro?.toString() ?: "—", tamano = 30.sp, color = Color(0xFF4ADE80))
                Spacer(Modifier.width(8.dp))
                Texto("dentro", color = Color.White, tamano = 16.sp)
            }
        }
    }
}

/** Entrada / Salida. Se queda como la dejaste hasta que la cambies. */
@Composable
internal fun InterruptorDeModo(vm: PuertaViewModel, modifier: Modifier = Modifier, sobreCamara: Boolean = true) {
    val piel = LocalPiel.current
    Row(
        modifier
            .heightIn(min = 56.dp)
            .background(if (sobreCamara) Color(0x99000000) else piel.superficie, RoundedCornerShape(16.dp))
            .padding(4.dp),
    ) {
        ModoPuerta.entries.forEach { m ->
            val activo = vm.modo == m
            Box(
                Modifier
                    .weight(1f)
                    .heightIn(min = 48.dp)
                    .background(
                        if (activo) (if (m == ModoPuerta.ENTRADA) Color(0xFF15803D) else Color(0xFFB45309)) else Color.Transparent,
                        RoundedCornerShape(12.dp),
                    )
                    .clickable(role = Role.RadioButton, onClickLabel = m.etiqueta) { vm.cambiarModo(m) },
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    m.etiqueta,
                    color = Color.White.copy(alpha = if (activo) 1f else 0.7f),
                    fontSize = 18.sp,
                    fontWeight = if (activo) FontWeight.Bold else FontWeight.Medium,
                    fontFamily = Fuentes.Texto,
                )
            }
        }
    }
}

@Composable
private fun BarraPuerta(actual: PestanaPuerta, onElegir: (PestanaPuerta) -> Unit) {
    val piel = LocalPiel.current
    NavigationBar(containerColor = piel.superficie, contentColor = piel.tinta) {
        PestanaPuerta.entries.forEach { p ->
            val activa = p == actual
            NavigationBarItem(
                selected = activa,
                onClick = { onElegir(p) },
                icon = { Icon(p.icono, contentDescription = p.etiqueta, tint = p.color, modifier = Modifier.size(30.dp)) },
                label = {
                    Text(
                        p.etiqueta,
                        fontSize = 16.sp,
                        fontWeight = if (activa) FontWeight.Bold else FontWeight.Medium,
                        fontFamily = Fuentes.Texto,
                        color = if (activa) p.color else piel.tintaSuave,
                    )
                },
                colors = NavigationBarItemDefaults.colors(
                    selectedIconColor = p.color,
                    unselectedIconColor = p.color,
                    selectedTextColor = p.color,
                    unselectedTextColor = piel.tintaSuave,
                    indicatorColor = p.color.copy(alpha = 0.18f),
                ),
                modifier = Modifier.heightIn(min = 72.dp),
            )
        }
    }
}

// ───────────────────────── Elegir función ─────────────────────────

@Composable
private fun ElegirFuncion(vm: PuertaViewModel, enLinea: Boolean, iniciales: String, onPerfil: () -> Unit) {
    val piel = LocalPiel.current
    Column(Modifier.fillMaxSize().statusBarsPadding().navigationBarsPadding()) {
        BarraSuperior("Puerta", enLinea, iniciales, onPerfil = onPerfil)
        when (val f = vm.funciones) {
            CargaPersonal.Cargando -> EstadoCargando(texto = "Cargando funciones…")
            is CargaPersonal.Falla -> EstadoError(f.error.mensaje, f.error.sinSenal, vm::cargarFunciones)
            is CargaPersonal.Listo -> {
                if (f.datos.isEmpty()) {
                    Column(Modifier.fillMaxSize().padding(24.dp), verticalArrangement = Arrangement.Center) {
                        EstadoVacio(
                            Icons.Outlined.EventBusy,
                            "No hay funciones para escanear",
                            "Cuando tu organización tenga una función a la venta, aparece aquí.",
                            piel.acento,
                        )
                        BotonContorno("Actualizar", vm::cargarFunciones)
                    }
                } else {
                    LazyColumn(
                        Modifier.fillMaxSize(),
                        contentPadding = PaddingValues(16.dp),
                        verticalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        item {
                            Monto("¿QUÉ FUNCIÓN ESCANEAS?", tamano = 32.sp, color = piel.acento)
                            Texto("Elígela una vez; la app la recuerda.", color = piel.tintaSuave)
                            Spacer(Modifier.height(4.dp))
                        }
                        items(f.datos, key = { it.id }) { funcion ->
                            Column(
                                Modifier
                                    .fillMaxWidth()
                                    .background(piel.superficie, RoundedCornerShape(18.dp))
                                    .clickable(role = Role.Button) { vm.elegirFuncion(funcion.id) }
                                    .heightIn(min = 76.dp)
                                    .padding(horizontal = 18.dp, vertical = 14.dp),
                                verticalArrangement = Arrangement.Center,
                            ) {
                                Texto(funcion.titulo, tamano = 20.sp, peso = FontWeight.Bold, maxLineas = 2)
                                val detalle = listOfNotNull(
                                    fechaCorta(funcion.inicio).takeIf { it.isNotBlank() },
                                    funcion.recinto,
                                ).joinToString(" · ")
                                if (detalle.isNotBlank()) Texto(detalle, color = piel.tintaSuave)
                            }
                        }
                    }
                }
            }
        }
    }
}
