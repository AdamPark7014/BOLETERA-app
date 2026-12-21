package mx.boletera.mobile.ui.admin

import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import mx.boletera.mobile.data.AdminFechaZona
import mx.boletera.mobile.data.EventoLista
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.RitmoEvento
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.v4.EventosV4

internal val MoradoEventos = Color(0xFF7A4FD0)

@Composable
internal fun colorDeEstado(estado: String): Color {
    val piel = LocalPiel.current
    return when (estado) {
        "LIVE", "SCHEDULED" -> piel.exito
        "CANCELLED" -> piel.peligro
        "RESCHEDULED" -> piel.aviso
        else -> piel.tintaSuave
    }
}

/**
 * Lista de eventos (diseño v4, `ui/v4/V4AdminEventos.kt`). Con 25 o más eventos hacía falta buscar y filtrar: hay un campo de
 * búsqueda y cuatro filtros. Cada evento es una tarjeta con su cartel, su avance y el semáforo en palabras (el mismo código que
 * en Hoy). La búsqueda y los grupos son los de siempre.
 */
@Composable
internal fun EventosPantalla(
    eventos: Carga<List<EventoLista>>,
    ritmo: List<RitmoEvento>,
    lista: LazyListState,
    onAbrir: (String) -> Unit,
    /** El evento abierto en el panel de al lado (tableta): su tarjeta lleva el borde marcado. */
    elegido: String? = null,
    /** Llegaron desde «Por atender» de Hoy: se abre con el filtro «Atrasados» ya puesto (una sola vez). */
    soloAtrasados: Boolean = false,
    alMostrarAtrasados: () -> Unit = {},
    /** «Crear» arriba a la derecha: abre crear evento (con IA o paso a paso). null = no se enseña (el Admin sí; otros perfiles no). */
    onCrear: (() -> Unit)? = null,
    /** «Calendario» arriba: abre la vista de mes. null = no se enseña (solo quien el API deja ver el calendario). */
    onCalendario: (() -> Unit)? = null,
) {
    EventosV4(eventos, ritmo, lista, onAbrir, elegido, soloAtrasados, alMostrarAtrasados, onCrear, onCalendario)
}

/** Hora y cuándo empieza, para otras pantallas que lo necesiten igual que la tarjeta. */
internal fun cuandoDeEvento(empieza: String?, ahora: Long, zona: String? = null): String =
    listOf(AdminFechaZona.fechaConNota(empieza, zona), AdminFechaZona.cuandoEs(empieza, ahora, zona))
        .filter { it.isNotBlank() }.joinToString(" · ")

/** Un grupo de la lista de eventos: «Próximos 7 días», «Enero 2027»… */
internal data class GrupoDeEventos(val titulo: String, val eventos: List<EventoVista>)

/** Hasta cuántos eventos caben en una sola lista sin encabezados por periodo. */
internal const val EVENTOS_SIN_GRUPOS = 6

/** Los primeros días que se agrupan juntos. */
internal const val DIAS_DE_LA_SEMANA = 7

/**
 * Agrupa los eventos que vienen (ya en orden de fecha) en «Próximos 7 días» y un grupo por mes; los que no
 * traen fecha van al final. Con pocos eventos no se agrupa: un solo grupo «Próximos».
 */
internal fun agruparProximos(lista: List<EventoVista>, ahora: Long): List<GrupoDeEventos> {
    if (lista.isEmpty()) return emptyList()
    if (lista.size <= EVENTOS_SIN_GRUPOS) return listOf(GrupoDeEventos("Próximos", lista))
    val grupos = LinkedHashMap<String, MutableList<EventoVista>>()
    val sinFecha = mutableListOf<EventoVista>()
    for (e in lista) {
        val dias = FormatoEquipo.diasDeCalendarioHasta(e.empieza, ahora, AdminFechaZona.idDelEvento(e.zona, null))
        val clave = when {
            dias == null -> null
            dias < DIAS_DE_LA_SEMANA -> "Próximos 7 días"
            else -> FormatoEquipo.mesYAnio(e.empieza, AdminFechaZona.idDelEvento(e.zona, null))
        }
        if (clave == null) sinFecha += e else grupos.getOrPut(clave) { mutableListOf() } += e
    }
    val resultado = grupos.map { (titulo, eventos) -> GrupoDeEventos(titulo, eventos) }
    return if (sinFecha.isEmpty()) resultado else resultado + GrupoDeEventos("Sin fecha", sinFecha)
}
