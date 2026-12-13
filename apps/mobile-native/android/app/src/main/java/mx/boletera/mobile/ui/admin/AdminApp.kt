package mx.boletera.mobile.ui.admin

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ReceiptLong
import androidx.compose.material.icons.outlined.Event
import androidx.compose.material.icons.outlined.Insights
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material3.Scaffold
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import mx.boletera.mobile.data.AdminApi
import mx.boletera.mobile.data.ApiClient
import mx.boletera.mobile.data.Perfil
import mx.boletera.mobile.data.SessionStore
import mx.boletera.mobile.data.nombreDeRol
import mx.boletera.mobile.data.perfilesDisponibles
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.Marca
import mx.boletera.mobile.ui.PerfilEquipoScreen
import mx.boletera.mobile.ui.TemaDePerfil

private const val REFRESCO_MS = 30_000L

private val DESTINOS = listOf(
    DestinoEquipo(
        "Hoy",
        Icons.Outlined.Insights,
        Color(0xFF141414),
        sobreColor = Marca.Dorado,
        // Abierta: pastilla negra con ícono dorado. Cerrada: pastilla dorada suave con ícono negro.
        fondoSuave = Color(0xFFF1E2BC),
        iconoInactivo = Color(0xFF141414),
    ),
    DestinoEquipo("Eventos", Icons.Outlined.Event, MoradoEventos),
    DestinoEquipo("Órdenes", Icons.AutoMirrored.Outlined.ReceiptLong, AzulOrdenes),
    DestinoEquipo("Perfil", Icons.Outlined.Person, Color(0xFFC4572E)),
)

/**
 * Interfaz del administrador: Hoy · Eventos · Órdenes · Perfil.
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
        AdminRaiz(api, session, onCambiarPerfil, onSalir)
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
    IconosDeBarrasOscuros(oscuros = !piel.oscura)
    val admin = remember(api) { AdminApi(api) }
    val alSinSesion = {
        session.logout()
        onSalir()
    }

    var pestana by rememberSaveable { mutableIntStateOf(0) }
    var eventoAbierto by rememberSaveable { mutableStateOf<String?>(null) }

    // Hoy se refresca cada 30 s solo mientras se ve; lo demás carga al abrir y al volver a la app.
    val hoy = rememberCarga("hoy", if (pestana == 0) REFRESCO_MS else 0L, alSinSesion) { admin.hoy() }
    val ritmo = rememberCarga("ritmo", if (pestana == 0) REFRESCO_MS else 0L, alSinSesion) { admin.ritmo() }
    val eventos = rememberCarga("eventos", 0L, alSinSesion) { admin.eventos() }
    val buscador = remember(admin) { BuscadorOrdenes(admin, alSinSesion) }

    BackHandler(enabled = pestana == 1 && eventoAbierto != null) { eventoAbierto = null }

    Scaffold(
        containerColor = piel.fondo,
        bottomBar = {
            BarraEquipo(DESTINOS, pestana) { elegida ->
                // Tocar «Eventos» estando en un detalle vuelve a la lista.
                if (elegida == 1 && pestana == 1) eventoAbierto = null
                pestana = elegida
            }
        },
    ) { pad ->
        Box(Modifier.padding(pad).consumeWindowInsets(pad).fillMaxSize()) {
            when (pestana) {
                0 -> HoyPantalla(
                    hoy = hoy,
                    ritmo = ritmo,
                    nombre = session.userName(),
                    organizacion = session.organizationName(),
                    onAbrirEvento = { id ->
                        eventoAbierto = id
                        pestana = 1
                    },
                    onVerEventos = {
                        eventoAbierto = null
                        pestana = 1
                    },
                )
                1 -> {
                    val id = eventoAbierto
                    if (id == null) {
                        EventosPantalla(eventos, onAbrir = { eventoAbierto = it })
                    } else {
                        val resumen = rememberCarga(id, REFRESCO_MS, alSinSesion) { admin.resumen(id) }
                        val titulo = (eventos.estado as? EstadoCarga.Listo)?.dato?.firstOrNull { it.id == id }?.titulo
                        EventoDetalle(resumen, titulo, onVolver = { eventoAbierto = null })
                    }
                }
                2 -> OrdenesPantalla(buscador)
                else -> PerfilEquipoScreen(
                    nombre = session.userName(),
                    correo = session.userEmail(),
                    rol = nombreDeRol(session.userRole()),
                    organizacion = session.organizationName(),
                    perfilActual = Perfil.ADMIN,
                    disponibles = perfilesDisponibles(session.userRole()),
                    onCambiar = onCambiarPerfil,
                    onSalir = onSalir,
                )
            }
        }
    }
}
