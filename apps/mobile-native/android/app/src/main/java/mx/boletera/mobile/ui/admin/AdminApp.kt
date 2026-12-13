package mx.boletera.mobile.ui.admin

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.rememberLazyListState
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
import mx.boletera.mobile.data.EventoLista
import mx.boletera.mobile.data.FiltroOrdenes
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.Perfil
import mx.boletera.mobile.data.SessionStore
import mx.boletera.mobile.data.nombreDeRol
import mx.boletera.mobile.data.perfilesDisponibles
import mx.boletera.mobile.data.separarProximos
import mx.boletera.mobile.ui.CifraPerfil
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.Marca
import mx.boletera.mobile.ui.PerfilEquipoScreen
import mx.boletera.mobile.ui.TemaDePerfil

private const val REFRESCO_MS = 30_000L

/**
 * Hoy es negro con ícono dorado cuando está abierta y un ícono negro cuando no. En la piel oscura el negro no se
 * distingue del fondo: ahí es dorado con ícono negro, y el ícono apagado también dorado.
 */
private fun destinosAdmin(oscura: Boolean) = listOf(
    if (oscura) {
        DestinoEquipo("Hoy", Icons.Outlined.Insights, Marca.DoradoSuave, sobreColor = Color(0xFF141414), iconoInactivo = Marca.DoradoSuave)
    } else {
        DestinoEquipo("Hoy", Icons.Outlined.Insights, Color(0xFF141414), sobreColor = Marca.DoradoSuave, iconoInactivo = Color(0xFF141414))
    },
    DestinoEquipo("Eventos", Icons.Outlined.Event, MoradoEventos),
    DestinoEquipo("Órdenes", Icons.AutoMirrored.Outlined.ReceiptLong, AzulOrdenes),
    DestinoEquipo("Perfil", Icons.Outlined.Person, Color(0xFFC4572E)),
)

private const val PESTANA_HOY = 0
private const val PESTANA_EVENTOS = 1
private const val PESTANA_ORDENES = 2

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
    val admin = remember(api) { AdminApi(api) }
    val alSinSesion = {
        session.logout()
        onSalir()
    }

    var pestana by rememberSaveable { mutableIntStateOf(PESTANA_HOY) }

    /** El evento que se está viendo por encima de la pestaña. Cerrarlo vuelve a la pestaña de donde se abrió. */
    var detalle by rememberSaveable { mutableStateOf<String?>(null) }

    // Las posiciones de las listas viven aquí, no en cada pantalla: volver de un detalle deja todo donde estaba.
    val scrollHoy = rememberSaveable(saver = ScrollState.Saver) { ScrollState(0) }
    val scrollEventos = rememberLazyListState()

    val verHoy = pestana == PESTANA_HOY && detalle == null
    // Hoy se refresca cada 30 s solo mientras se ve; lo demás carga al abrir y al volver a la app.
    val hoy = rememberCarga("hoy", REFRESCO_MS, alSinSesion, activa = verHoy) { admin.hoy() }
    // El ritmo (semáforo) lo usan Hoy y Eventos; solo se refresca cada 30 s mientras se mira una de las dos.
    val ritmo = rememberCarga("ritmo", REFRESCO_MS, alSinSesion, activa = pestana == PESTANA_HOY || pestana == PESTANA_EVENTOS) { admin.ritmo() }
    val eventos = rememberCarga("eventos", 0L, alSinSesion) { admin.eventos() }
    val ordenes = remember(admin) { ListaOrdenes(admin, alSinSesion) }

    val listaEventos = (eventos.estado as? EstadoCarga.Listo)?.dato.orEmpty()
    val listaRitmo = (ritmo.estado as? EstadoCarga.Listo)?.dato.orEmpty()

    // De dónde se llegó a Órdenes con un evento a medias («Ver N órdenes», una zona): «atrás» regresa a ese evento.
    var eventoDeOrigen by rememberSaveable { mutableStateOf<String?>(null) }
    var pestanaDeOrigen by rememberSaveable { mutableIntStateOf(PESTANA_HOY) }

    // Atrás, de lo más general a lo más concreto (el último que se registra manda): fuera de Hoy vuelve a Hoy;
    // en Órdenes abiertas desde un evento vuelve a ese evento; con un evento abierto lo cierra.
    BackHandler(enabled = pestana != PESTANA_HOY && detalle == null) { pestana = PESTANA_HOY }
    BackHandler(enabled = pestana == PESTANA_ORDENES && detalle == null && eventoDeOrigen != null) {
        detalle = eventoDeOrigen
        pestana = pestanaDeOrigen
        eventoDeOrigen = null
    }
    BackHandler(enabled = detalle != null) { detalle = null }

    fun abrirOrdenes(filtro: FiltroOrdenes, zona: String? = null) {
        ordenes.abrirCon(filtro, zona)
        eventoDeOrigen = detalle
        pestanaDeOrigen = pestana
        detalle = null
        pestana = PESTANA_ORDENES
    }

    fun buscar() {
        eventoDeOrigen = null
        detalle = null
        pestana = PESTANA_ORDENES
        ordenes.pedirEnfoque()
    }

    Scaffold(
        containerColor = piel.fondo,
        bottomBar = {
            BarraEquipo(remember(piel.oscura) { destinosAdmin(piel.oscura) }, pestana) { elegida ->
                // Tocar cualquier pestaña cierra el detalle; tocar la que ya está abierta también.
                eventoDeOrigen = null
                detalle = null
                pestana = elegida
            }
        },
    ) { pad ->
        Box(Modifier.padding(pad).consumeWindowInsets(pad).fillMaxSize()) {
            val abierto = detalle
            if (abierto != null) {
                val resumen = rememberCarga(abierto, REFRESCO_MS, alSinSesion) { admin.resumen(abierto) }
                val base = listaEventos.firstOrNull { it.id == abierto }
                EventoDetalle(
                    resumen = resumen,
                    base = base,
                    ritmo = listaRitmo.firstOrNull { it.id == abierto },
                    volverA = if (pestana == PESTANA_HOY) "Hoy" else "Eventos",
                    puedeVerDinero = true,
                    onVolver = { detalle = null },
                    onVerOrdenes = { r ->
                        abrirOrdenes(FiltroOrdenes(eventoId = r.id), zona = null)
                    },
                    onVerOrdenesDeZona = { r, zona ->
                        abrirOrdenes(FiltroOrdenes(eventoId = r.id, zonaId = zona.id), zona = zona.nombre)
                    },
                )
            } else {
                when (pestana) {
                    PESTANA_HOY -> HoyPantalla(
                        hoy = hoy,
                        ritmo = ritmo,
                        eventos = listaEventos,
                        scroll = scrollHoy,
                        nombre = session.userName(),
                        organizacion = session.organizationName(),
                        onAbrirEvento = { detalle = it },
                        onVerEventos = { pestana = PESTANA_EVENTOS },
                        onVerOrdenesDeHoy = {
                            abrirOrdenes(
                                FiltroOrdenes(estado = "COMPLETED", desdeMs = FormatoEquipo.inicioDelDiaMxMs(System.currentTimeMillis())),
                            )
                        },
                        onBuscar = ::buscar,
                    )
                    PESTANA_EVENTOS -> EventosPantalla(
                        eventos = eventos,
                        ritmo = listaRitmo,
                        lista = scrollEventos,
                        onAbrir = { detalle = it },
                    )
                    PESTANA_ORDENES -> OrdenesPantalla(
                        lista = ordenes,
                        eventos = listaEventos,
                        rol = session.userRole(),
                    )
                    else -> {
                        val ahora = System.currentTimeMillis()
                        val h = (hoy.estado as? EstadoCarga.Listo)?.dato
                        val proximos = separarProximos(listaEventos, ahora).first
                        PerfilEquipoScreen(
                            nombre = session.userName(),
                            correo = session.userEmail(),
                            rol = nombreDeRol(session.userRole()),
                            organizacion = session.organizationName(),
                            perfilActual = Perfil.ADMIN,
                            disponibles = perfilesDisponibles(session.userRole()),
                            onCambiar = onCambiarPerfil,
                            onSalir = onSalir,
                            cifras = listOf(
                                CifraPerfil(h?.let { FormatoEquipo.pesos(it.ventasHoy) } ?: "–", "Vendido hoy"),
                                CifraPerfil(h?.let { FormatoEquipo.entero(it.ordenesHoy) } ?: "–", "Órdenes hoy"),
                                CifraPerfil(if (listaEventos.isEmpty()) "–" else FormatoEquipo.entero(proximos.size), "Eventos próximos"),
                            ),
                        )
                    }
                }
            }
        }
    }
}
