package mx.boletera.mobile.ui.promotor

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Check
import androidx.compose.material.icons.outlined.Event
import androidx.compose.material.icons.outlined.Groups
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material.icons.automirrored.outlined.ShowChart
import androidx.compose.material.icons.outlined.UnfoldMore
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import mx.boletera.mobile.data.ApiClient
import mx.boletera.mobile.data.EventoLista
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.Perfil
import mx.boletera.mobile.data.PromotorApi
import mx.boletera.mobile.data.SessionStore
import mx.boletera.mobile.data.nombreDeRol
import mx.boletera.mobile.data.perfilesDisponibles
import mx.boletera.mobile.data.separarProximos
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.PerfilEquipoScreen
import mx.boletera.mobile.ui.TemaDePerfil
import mx.boletera.mobile.ui.admin.BarraEquipo
import mx.boletera.mobile.ui.admin.Carga
import mx.boletera.mobile.ui.admin.Cifra
import mx.boletera.mobile.ui.admin.DestinoEquipo
import mx.boletera.mobile.ui.admin.Divisor
import mx.boletera.mobile.ui.admin.Esqueleto
import mx.boletera.mobile.ui.admin.EstadoCarga
import mx.boletera.mobile.ui.admin.EstadoError
import mx.boletera.mobile.ui.admin.EstadoVacio
import mx.boletera.mobile.ui.admin.IconosDeBarrasOscuros
import mx.boletera.mobile.ui.admin.Texto
import mx.boletera.mobile.ui.admin.rememberCarga
import androidx.compose.runtime.rememberCoroutineScope
import kotlinx.coroutines.launch

private const val REFRESCO_MS = 30_000L

internal val VerdePromotor = Color(0xFF1E7A55)
internal val AzulEntradas = Color(0xFF1F7FD1)

private val DESTINOS = listOf(
    DestinoEquipo("Ventas", Icons.AutoMirrored.Outlined.ShowChart, VerdePromotor),
    DestinoEquipo("Entradas", Icons.Outlined.Groups, AzulEntradas),
    DestinoEquipo("Perfil", Icons.Outlined.Person, Color(0xFFC4572E)),
)

/**
 * Interfaz del promotor: Ventas · Entradas · Perfil. Solo ve los eventos que el equipo le dio
 * y nunca el cargo por servicio ni la comisión (el API no se los manda).
 * Es pantalla completa y maneja sus propios márgenes del sistema: no la metas dentro de otro
 * Scaffold con padding.
 */
@Composable
fun PromotorApp(
    api: ApiClient,
    session: SessionStore,
    onCambiarPerfil: (Perfil) -> Unit,
    onSalir: () -> Unit,
) {
    TemaDePerfil(Perfil.PROMOTOR) {
        PromotorRaiz(api, session, onCambiarPerfil, onSalir)
    }
}

@Composable
private fun PromotorRaiz(
    api: ApiClient,
    session: SessionStore,
    onCambiarPerfil: (Perfil) -> Unit,
    onSalir: () -> Unit,
) {
    val piel = LocalPiel.current
    IconosDeBarrasOscuros(oscuros = !piel.oscura)
    val promotor = remember(api) { PromotorApi(api) }
    val alSinSesion = {
        session.logout()
        onSalir()
    }
    var pestana by rememberSaveable { mutableIntStateOf(0) }
    var elegido by rememberSaveable { mutableStateOf<String?>(null) }
    val snackbar = remember { SnackbarHostState() }
    val eventos = rememberCarga("eventos", 0L, alSinSesion) { promotor.eventos() }
    val scope = rememberCoroutineScope()

    Scaffold(
        containerColor = piel.fondo,
        snackbarHost = {
            SnackbarHost(snackbar) { datos ->
                Snackbar(
                    datos,
                    containerColor = piel.destacado,
                    contentColor = piel.sobreDestacado,
                    actionColor = Color(0xFF6FE0A8),
                )
            }
        },
        bottomBar = { BarraEquipo(DESTINOS, pestana) { pestana = it } },
    ) { pad ->
        Box(Modifier.padding(pad).fillMaxSize()) {
            if (pestana == 2) {
                PerfilEquipoScreen(
                    nombre = session.userName(),
                    correo = session.userEmail(),
                    rol = nombreDeRol(session.userRole()),
                    organizacion = session.organizationName(),
                    perfilActual = Perfil.PROMOTOR,
                    disponibles = perfilesDisponibles(session.userRole()),
                    onCambiar = onCambiarPerfil,
                    onSalir = onSalir,
                )
            } else {
                when (val e = eventos.estado) {
                    EstadoCarga.Cargando -> Column(
                        Modifier.fillMaxSize().background(piel.fondo).padding(16.dp),
                        verticalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        Esqueleto(Modifier.fillMaxWidth().height(64.dp), RoundedCornerShape(16.dp))
                        Esqueleto(Modifier.fillMaxWidth().height(200.dp), RoundedCornerShape(24.dp), oscuro = true)
                        Esqueleto(Modifier.fillMaxWidth().height(140.dp), RoundedCornerShape(20.dp))
                    }
                    is EstadoCarga.Fallo -> Column(
                        Modifier.fillMaxSize().background(piel.fondo).verticalScroll(rememberScrollState()),
                    ) {
                        EstadoError(e.error, alReintentar = { scope.launch { eventos.cargar(conIndicador = true) } })
                    }
                    is EstadoCarga.Listo -> {
                        if (e.dato.isEmpty()) {
                            Column(Modifier.fillMaxSize().background(piel.fondo).verticalScroll(rememberScrollState())) {
                                EstadoVacio(
                                    icono = Icons.Outlined.Event,
                                    titulo = "Aún no tienes eventos",
                                    frase = "Cuando el equipo de Black Ticket te dé acceso a uno, aquí verás sus ventas y entradas.",
                                    color = VerdePromotor,
                                )
                            }
                        } else {
                            ConEvento(
                                lista = e.dato,
                                elegido = elegido,
                                alElegir = { elegido = it },
                                pestana = pestana,
                                promotor = promotor,
                                snackbar = snackbar,
                                alSinSesion = alSinSesion,
                            )
                        }
                    }
                }
            }
        }
    }
}

/** El evento que se ve: el que eligió la persona, o el próximo más cercano. */
private fun eventoActual(lista: List<EventoLista>, elegido: String?): EventoLista {
    lista.firstOrNull { it.id == elegido }?.let { return it }
    val (proximos, _) = separarProximos(lista, System.currentTimeMillis())
    return proximos.firstOrNull() ?: lista.first()
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun ConEvento(
    lista: List<EventoLista>,
    elegido: String?,
    alElegir: (String) -> Unit,
    pestana: Int,
    promotor: PromotorApi,
    snackbar: SnackbarHostState,
    alSinSesion: () -> Unit,
) {
    val piel = LocalPiel.current
    val actual = eventoActual(lista, elegido)
    var hoja by remember { mutableStateOf(false) }
    val resumen = rememberCarga(actual.id, REFRESCO_MS, alSinSesion) { promotor.resumen(actual.id) }

    Column(Modifier.fillMaxSize().background(piel.fondo)) {
        SelectorEvento(actual, puedeCambiar = lista.size > 1) { hoja = true }
        Box(Modifier.weight(1f).fillMaxWidth()) {
            if (pestana == 0) {
                VentasPantalla(resumen, promotor, snackbar)
            } else {
                EntradasPantalla(resumen)
            }
        }
    }

    if (hoja) {
        ModalBottomSheet(
            onDismissRequest = { hoja = false },
            sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
            containerColor = piel.superficie,
        ) {
            Column(
                Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(bottom = 24.dp),
            ) {
                Cifra("ELIGE UN EVENTO", 24.sp, piel.tinta, Modifier.padding(horizontal = 20.dp, vertical = 8.dp), FontWeight.SemiBold)
                lista.forEachIndexed { i, e ->
                    if (i > 0) Divisor(Modifier.padding(horizontal = 20.dp))
                    val activo = e.id == actual.id
                    Row(
                        Modifier
                            .fillMaxWidth()
                            .clickable(role = Role.Button) {
                                alElegir(e.id)
                                hoja = false
                            }
                            .heightIn(min = 64.dp)
                            .padding(horizontal = 20.dp, vertical = 10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column(Modifier.weight(1f)) {
                            Texto(e.titulo, peso = FontWeight.SemiBold, tam = 16.sp, maxLineas = 1)
                            Texto(
                                listOf(FormatoEquipo.fechaEvento(e.empieza), "${e.porcentaje} % vendido")
                                    .filter { it.isNotBlank() }.joinToString(" · "),
                                color = piel.tintaSuave,
                                tam = 13.sp,
                                maxLineas = 1,
                                tabular = true,
                            )
                        }
                        if (activo) {
                            Icon(Icons.Outlined.Check, contentDescription = "Evento abierto", tint = VerdePromotor)
                        }
                    }
                }
            }
        }
    }
}

/** Lo que va arriba en Ventas y Entradas: qué evento estás viendo y cómo cambiarlo. */
@Composable
private fun SelectorEvento(evento: EventoLista, puedeCambiar: Boolean, onClick: () -> Unit) {
    val piel = LocalPiel.current
    Row(
        Modifier
            .fillMaxWidth()
            .background(piel.superficie)
            .then(if (puedeCambiar) Modifier.clickable(role = Role.Button, onClick = onClick) else Modifier)
            .heightIn(min = 64.dp)
            .padding(horizontal = 16.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f)) {
            Texto(if (puedeCambiar) "Evento · toca para cambiar" else "Tu evento", color = piel.tintaSuave, tam = 12.sp)
            Texto(evento.titulo, peso = FontWeight.Bold, tam = 18.sp, maxLineas = 1)
            val cuando = FormatoEquipo.fechaEvento(evento.empieza)
            if (cuando.isNotBlank()) Texto(cuando, color = piel.tintaSuave, tam = 13.sp, maxLineas = 1)
        }
        if (puedeCambiar) {
            Icon(Icons.Outlined.UnfoldMore, contentDescription = null, tint = VerdePromotor)
        }
    }
    Divisor()
}
