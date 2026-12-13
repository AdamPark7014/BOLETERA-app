package mx.boletera.mobile.ui.taquilla

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.outlined.Inventory2
import androidx.compose.material.icons.outlined.PointOfSale
import androidx.compose.material.icons.outlined.ReceiptLong
import androidx.compose.material3.*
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
import androidx.lifecycle.viewmodel.compose.viewModel
import mx.boletera.mobile.data.ApiClient
import mx.boletera.mobile.data.Perfil
import mx.boletera.mobile.data.SessionStore
import mx.boletera.mobile.data.nombreDeRol
import mx.boletera.mobile.data.perfilesDisponibles
import mx.boletera.mobile.ui.Fuentes
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.PerfilEquipoScreen
import mx.boletera.mobile.ui.colorDePerfil

/** Colores de cada pestaña: a color siempre, nunca grises (Vender ámbar, Entregar azul, Corte verde). */
internal val ColorVender = Color(0xFFF2B54A)
internal val ColorEntregar = Color(0xFF7FC4FF)
internal val ColorCorte = Color(0xFF8EE3B5)

private enum class PestanaTaquilla(val etiqueta: String, val icono: ImageVector, val color: Color) {
    VENDER("Vender", Icons.Outlined.PointOfSale, ColorVender),
    ENTREGAR("Entregar", Icons.Outlined.Inventory2, ColorEntregar),
    CORTE("Corte", Icons.Outlined.ReceiptLong, ColorCorte),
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
    val contexto = LocalContext.current.applicationContext
    val vm: TaquillaViewModel = viewModel(
        key = "taquilla-${session.userId()}",
        factory = TaquillaViewModel.Factory(contexto, api, session),
    )
    val piel = LocalPiel.current
    var verPerfil by rememberSaveable { mutableStateOf(false) }
    var pestanaNombre by rememberSaveable { mutableStateOf(PestanaTaquilla.VENDER.name) }
    val pestana = PestanaTaquilla.valueOf(pestanaNombre)
    val enLinea = rememberEnLinea()

    // 401: el servidor ya no reconoce la sesión; el contrato manda volver a Entrar.
    LaunchedEffect(vm.sesionVencida) { if (vm.sesionVencida) onSalir() }
    BackHandler(enabled = verPerfil) { verPerfil = false }

    val hayTurno = vm.turno != null
    val cobroTerminado = vm.exito != null
    val mostrarBarra = hayTurno && !verPerfil && !cobroTerminado && vm.cierreMostrado == null

    Scaffold(
        containerColor = piel.fondo,
        topBar = {
            Cabecera(
                titulo = if (verPerfil) "Perfil" else tituloDeCaja(vm.terminal?.nombre, session.userName(), hayTurno),
                enLinea = enLinea,
                iniciales = iniciales(session.userName() ?: session.userEmail()),
                verPerfil = verPerfil,
                onPerfil = { verPerfil = !verPerfil },
            )
        },
        bottomBar = {
            if (mostrarBarra) {
                BarraPestanas(pestana) { pestanaNombre = it.name }
            }
        },
    ) { pad ->
        Box(Modifier.padding(pad).fillMaxSize()) {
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
                )
                vm.cierreMostrado != null -> TurnoCerradoScreen(vm)
                !hayTurno -> AbrirTurnoScreen(vm)
                else -> when (pestana) {
                    PestanaTaquilla.VENDER -> VenderScreen(vm, enLinea)
                    PestanaTaquilla.ENTREGAR -> EntregarScreen(vm)
                    PestanaTaquilla.CORTE -> CorteScreen(vm)
                }
            }
        }
    }
}

/** «Caja 1 · Turno de Ana». Sin turno, solo la caja. */
internal fun tituloDeCaja(terminal: String?, nombre: String?, hayTurno: Boolean): String {
    val caja = terminal?.takeIf { it.isNotBlank() } ?: "Caja"
    val primero = nombre?.trim()?.substringBefore(' ')?.takeIf { it.isNotBlank() }
    return if (hayTurno && primero != null) "$caja · Turno de $primero" else caja
}

internal fun iniciales(nombre: String?): String =
    (nombre ?: "?").split(' ', '@').filter { it.isNotBlank() }.take(2).joinToString("") { it.first().uppercase() }

@Composable
private fun Cabecera(
    titulo: String,
    enLinea: Boolean,
    iniciales: String,
    verPerfil: Boolean,
    onPerfil: () -> Unit,
) {
    val piel = LocalPiel.current
    Row(
        Modifier
            .fillMaxWidth()
            .background(piel.superficie)
            .statusBarsPadding()
            .padding(horizontal = 16.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (verPerfil) {
            Box(
                Modifier.size(48.dp).clickable(role = Role.Button, onClickLabel = "Volver", onClick = onPerfil),
                contentAlignment = Alignment.Center,
            ) {
                Icon(Icons.AutoMirrored.Outlined.ArrowBack, contentDescription = "Volver", tint = piel.tinta)
            }
            Spacer(Modifier.width(8.dp))
        }
        Column(Modifier.weight(1f)) {
            Text(
                titulo,
                color = piel.tinta,
                fontSize = 20.sp,
                fontWeight = FontWeight.Bold,
                fontFamily = Fuentes.Texto,
                maxLines = 1,
            )
            Spacer(Modifier.height(4.dp))
            if (enLinea) Pastilla("En línea", piel.exito, conPunto = true)
            else Pastilla("Sin señal", piel.aviso, conPunto = true)
        }
        if (!verPerfil) {
            Spacer(Modifier.width(12.dp))
            Box(
                Modifier
                    .size(56.dp)
                    .background(colorDePerfil(Perfil.TAQUILLA), CircleShape)
                    .clickable(role = Role.Button, onClickLabel = "Abrir perfil", onClick = onPerfil),
                contentAlignment = Alignment.Center,
            ) {
                Text(iniciales, color = Color.White, fontSize = 20.sp, fontWeight = FontWeight.Bold)
            }
        }
    }
}

@Composable
private fun BarraPestanas(actual: PestanaTaquilla, onElegir: (PestanaTaquilla) -> Unit) {
    val piel = LocalPiel.current
    NavigationBar(containerColor = piel.superficie, contentColor = piel.tinta) {
        PestanaTaquilla.entries.forEach { p ->
            val activa = p == actual
            NavigationBarItem(
                selected = activa,
                onClick = { onElegir(p) },
                icon = {
                    // El ícono siempre lleva el color de su módulo; la pestaña activa se marca con la pastilla.
                    Icon(p.icono, contentDescription = p.etiqueta, tint = p.color, modifier = Modifier.size(30.dp))
                },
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
