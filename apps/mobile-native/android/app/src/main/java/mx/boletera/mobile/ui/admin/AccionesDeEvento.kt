package mx.boletera.mobile.ui.admin

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import mx.boletera.mobile.data.AdminOperacionApi
import mx.boletera.mobile.data.AdminOrganizacionApi
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.puedeGestionarPromotores
import mx.boletera.mobile.data.puedeVerCupones
import mx.boletera.mobile.data.puedeVerOrdenes
import mx.boletera.mobile.ui.comun.DatosFila
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.v4.V4GrupoAdmin
import mx.boletera.mobile.ui.v4.V4HojaDeAcceso
import mx.boletera.mobile.ui.v4.V4HojaDeApartados
import mx.boletera.mobile.ui.v4.V4HojaDeReventa
import mx.boletera.mobile.ui.admin.eventos.SeccionDeEdicion
import mx.boletera.mobile.ui.admin.organizacion.HojaPromotoresDeEvento
import mx.boletera.mobile.ui.comun.Ph

/** Lo que hace falta para gestionar un evento desde la app: el API, quién es la persona y a dónde ir si la sesión venció. */
internal data class GestionDeEvento(
    val ops: AdminOperacionApi,
    val rol: String?,
    val organizacion: String?,
    val alSinSesion: () -> Unit,
    /**
     * false para el Promotor: su cuenta solo usa las rutas de «promoter» del API (su estado de cuenta y sus ventas en CSV).
     * La venta en vivo, las metas, los cupones y la analítica son del Admin y el servidor se las niega: no se le enseñan.
     */
    val completo: Boolean = true,
    /**
     * Abre la pantalla de edición del evento (a pantalla completa, la hospeda AdminRaiz) y, si se pide, directo en una sección:
     * publicar, duplicar, cancelar. null = el grupo «Evento» no sale (no hay dónde hospedarla).
     */
    val alEditar: ((String, SeccionDeEdicion?) -> Unit)? = null,
    /**
     * Las llamadas de promotores del evento (alta, contraseña, baja). null = la fila «Promotores» no sale: el Promotor no administra
     * a otros promotores, y sin esto no hay dónde pedirlo.
     */
    val promotores: AdminOrganizacionApi? = null,
)

private enum class HojaDeEvento { VENTA, ACCESO, APARTADOS, REVENTA, META, ESPERA, AVISOS, CUPONES, PROMOTORES, CUENTA, EXPORTAR }

/**
 * Lo que se puede hacer con un evento además de verlo, en tres grupos de filas de 56 dp: la venta en vivo, lo que
 * se configura y los reportes. Cada fila abre UNA hoja con una sola decisión. El API decide qué roles pueden cada cosa.
 */
@Composable
internal fun AccionesDeEvento(
    gestion: GestionDeEvento,
    eventoId: String,
    eventoTitulo: String,
    vendidos: Int,
    ingreso: Double,
    modifier: Modifier = Modifier,
) {
    var abierta by remember(eventoId) { mutableStateOf<HojaDeEvento?>(null) }
    // Cuántos esperan que abra la venta: una lectura barata que se enseña en la fila; si falla (servidor viejo) la fila va sin número.
    val avisos = rememberCarga("avisos-$eventoId", 60_000L, gestion.alSinSesion, activa = gestion.completo) { gestion.ops.avisosDeVenta(eventoId) }
    val esperan = (avisos.estado as? EstadoCarga.Listo)?.dato?.esperan
    val cerrar = { abierta = null }

    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(Esp.M)) {
        val editar = gestion.alEditar
        if (gestion.completo && editar != null) V4GrupoAdmin(
            titulo = "Evento",
            filas = listOf(
                DatosFila("Editar evento", Ph.Gear, "Datos, horarios, zonas, fases y artistas", onClick = { editar(eventoId, null) }),
                DatosFila("Fechas", Ph.CalendarDots, "Agregar, mover o reprogramar", onClick = { editar(eventoId, SeccionDeEdicion.FECHAS) }),
                DatosFila("Revisar y publicar", Ph.Broadcast, "Lo que falta antes de que se venda", onClick = { editar(eventoId, SeccionDeEdicion.PUBLICAR) }),
                DatosFila("Duplicar", Ph.Copy, "Una copia en otra fecha", onClick = { editar(eventoId, SeccionDeEdicion.DUPLICAR) }),
                DatosFila("Cancelar evento", Ph.CalendarX, "Devuelve el dinero de todas las órdenes", peligro = true, onClick = { editar(eventoId, SeccionDeEdicion.CANCELAR) }),
            ),
        )
        if (gestion.completo) V4GrupoAdmin(
            titulo = "Venta en vivo",
            filas = listOf(
                DatosFila("Operación de venta", Ph.Lightning, "Pausar la fila o cerrar la venta", onClick = { abierta = HojaDeEvento.VENTA }),
                DatosFila("Acceso en vivo", Ph.DoorOpen, "Cuántos ya entraron y por dónde", onClick = { abierta = HojaDeEvento.ACCESO }),
                DatosFila("Apartados y cortesías", Ph.Gift, "Lugares en proceso de pago, bloqueados y regalados", onClick = { abierta = HojaDeEvento.APARTADOS }),
                DatosFila("Reventa", Ph.ArrowsLeftRight, "Qué se revende y a qué precio", onClick = { abierta = HojaDeEvento.REVENTA }),
                DatosFila("Lista de espera", Ph.Hourglass, "Avisar a quien quiso boleto", onClick = { abierta = HojaDeEvento.ESPERA }),
                DatosFila(
                    "Avísame cuando abra", Ph.BellRinging, "Quienes esperan que abra la venta",
                    valor = esperan?.takeIf { it > 0 }?.let { FormatoEquipo.entero(it) },
                    onClick = { abierta = HojaDeEvento.AVISOS },
                ),
            ),
        )
        if (gestion.completo) V4GrupoAdmin(
            titulo = "Configurar",
            filas = listOfNotNull(
                DatosFila("Meta de ventas", Ph.ChartLineUp, "Cuántos boletos y cuánto ingreso", onClick = { abierta = HojaDeEvento.META }),
                // Solo a quien el API le deja listar campañas (ADMIN, SUPER_ADMIN, VENUE_MANAGER): lo demás daría 403.
                if (puedeVerCupones(gestion.rol)) {
                    DatosFila("Cupones", Ph.Tag, "Crear, editar, pausar y ver cuánto se usan", onClick = { abierta = HojaDeEvento.CUPONES })
                } else null,
                if (gestion.promotores != null && puedeGestionarPromotores(gestion.rol)) {
                    DatosFila("Promotores", Ph.UserGear, "Quién vende este evento y su acceso", onClick = { abierta = HojaDeEvento.PROMOTORES })
                } else null,
            ),
        )
        V4GrupoAdmin(
            titulo = "Reportes",
            filas = listOfNotNull(
                DatosFila(
                    "Estado de cuenta", Ph.Receipt,
                    if (gestion.completo) "Lo que le toca al promotor" else "Lo que te toca de este evento",
                    onClick = { abierta = HojaDeEvento.CUENTA },
                ),
                // El Promotor ya tiene «Ventas en CSV» en Ventas y «Compartir el estado de cuenta» dentro del estado de cuenta: la
                // hoja «Exportar» hacía lo mismo. Solo el equipo la usa (suma la analítica).
                if (gestion.completo) {
                    DatosFila(
                        "Exportar", Ph.Export,
                        "Ventas, estado de cuenta y analítica",
                        onClick = { abierta = HojaDeEvento.EXPORTAR },
                    )
                } else null,
            ),
        )
    }

    val ops = gestion.ops
    val sinSesion = gestion.alSinSesion
    when (abierta) {
        HojaDeEvento.VENTA -> HojaOperacionDeVenta(ops, eventoId, eventoTitulo, sinSesion, cerrar)
        HojaDeEvento.META -> HojaMetaDeVentas(ops, eventoId, eventoTitulo, vendidos, ingreso, sinSesion, cerrar)
        HojaDeEvento.ACCESO -> V4HojaDeAcceso(ops, eventoId, eventoTitulo, sinSesion, cerrar)
        HojaDeEvento.APARTADOS -> V4HojaDeApartados(ops, eventoId, eventoTitulo, puedeVerOrdenes(gestion.rol), sinSesion, cerrar)
        HojaDeEvento.REVENTA -> V4HojaDeReventa(ops, eventoId, eventoTitulo, sinSesion, cerrar)
        HojaDeEvento.ESPERA -> HojaListaDeEspera(ops, eventoId, eventoTitulo, sinSesion, cerrar)
        HojaDeEvento.AVISOS -> HojaAvisosDeVenta(ops, eventoId, eventoTitulo, sinSesion, cerrar)
        HojaDeEvento.CUPONES -> HojaCupones(ops, gestion.organizacion, eventoId, eventoTitulo, sinSesion, cerrar)
        HojaDeEvento.PROMOTORES -> gestion.promotores?.let { HojaPromotoresDeEvento(it, eventoId, eventoTitulo, sinSesion, cerrar) } ?: cerrar()
        HojaDeEvento.CUENTA -> HojaEstadoDeCuenta(ops, eventoId, eventoTitulo, sinSesion, cerrar)
        HojaDeEvento.EXPORTAR -> HojaExportar(ops, eventoId, eventoTitulo, sinSesion, cerrar, conAnalitica = gestion.completo)
        null -> Unit
    }
}
