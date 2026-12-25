package mx.boletera.mobile.ui.admin

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.TouchApp
import androidx.compose.material.icons.automirrored.outlined.ReceiptLong
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material.icons.outlined.SearchOff
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import mx.boletera.mobile.data.AdminApi
import mx.boletera.mobile.data.CANALES_DE_ORDEN
import mx.boletera.mobile.data.ESTADOS_DE_ORDEN
import mx.boletera.mobile.data.ErrorEquipo
import mx.boletera.mobile.data.EventoLista
import mx.boletera.mobile.data.FiltroOrdenes
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.OrdenAdmin
import mx.boletera.mobile.ui.comun.inicialesDe
import mx.boletera.mobile.data.clasificarError
import mx.boletera.mobile.data.etiquetaCanal
import mx.boletera.mobile.data.etiquetaEstadoOrden
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.comun.Alto
import mx.boletera.mobile.ui.comun.BotonBT
import mx.boletera.mobile.ui.comun.CampoBT
import mx.boletera.mobile.ui.comun.EleccionBT
import mx.boletera.mobile.ui.comun.EstiloBoton
import mx.boletera.mobile.ui.comun.HojaBT
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.OpcionHoja
import mx.boletera.mobile.ui.comun.Radio
import mx.boletera.mobile.ui.comun.TopBarBT
import mx.boletera.mobile.ui.v4.OrdenesV4

internal val AzulOrdenes = Color(0xFF1F7FD1)

/** Lo que enseña la lista de órdenes. */
internal sealed interface EstadoOrdenes {
    data object Cargando : EstadoOrdenes

    /** `aviso` != null: el último intento falló y se dejan las órdenes de antes. */
    data class Listo(val aviso: ErrorEquipo? = null, val actualizadoMs: Long = 0L) : EstadoOrdenes

    data class Fallo(val error: ErrorEquipo) : EstadoOrdenes
}

internal const val FECHA_HOY = "hoy"
internal const val FECHA_AYER = "ayer"
internal const val FECHA_7 = "7"
internal const val FECHA_30 = "30"

/** Un filtro de fecha de la lista: de las 00:00 de México de hace `dias` días hasta hoy (o solo ese día). */
internal fun filtroDeFecha(clave: String?, ahora: Long, base: FiltroOrdenes): FiltroOrdenes = when (clave) {
    FECHA_HOY -> base.copy(desdeMs = FormatoEquipo.inicioDelDiaMxMs(ahora), hastaMs = null)
    FECHA_AYER -> base.copy(
        desdeMs = FormatoEquipo.inicioDelDiaMxMs(ahora, 1),
        hastaMs = FormatoEquipo.inicioDelDiaMxMs(ahora) - 1,
    )
    FECHA_7 -> base.copy(desdeMs = FormatoEquipo.inicioDelDiaMxMs(ahora, 6), hastaMs = null)
    FECHA_30 -> base.copy(desdeMs = FormatoEquipo.inicioDelDiaMxMs(ahora, 29), hastaMs = null)
    else -> base.copy(desdeMs = null, hastaMs = null)
}

/** Qué opción de fecha es el filtro actual; null si no es ninguna de las cuatro. */
internal fun claveDeFecha(f: FiltroOrdenes, ahora: Long): String? {
    if (f.desdeMs == null && f.hastaMs == null) return null
    return listOf(FECHA_HOY, FECHA_AYER, FECHA_7, FECHA_30).firstOrNull {
        val e = filtroDeFecha(it, ahora, FiltroOrdenes())
        e.desdeMs == f.desdeMs && e.hastaMs == f.hastaMs
    }
}

internal fun etiquetaDeFecha(clave: String?): String = when (clave) {
    FECHA_HOY -> "Hoy"
    FECHA_AYER -> "Ayer"
    FECHA_7 -> "Últimos 7 días"
    FECHA_30 -> "Últimos 30 días"
    else -> "Fecha"
}

/**
 * La lista de órdenes con sus filtros. Vive arriba de la pestaña: al cambiar de pantalla y volver, el texto, los
 * filtros y lo cargado siguen ahí. Un servidor al día filtra y pagina; si no, el teléfono filtra lo que llegó.
 */
@Stable
internal class ListaOrdenes(
    internal val api: AdminApi,
    internal val alSinSesion: () -> Unit,
) {
    var filtro: FiltroOrdenes by mutableStateOf(FiltroOrdenes())
        private set

    /** Lo escrito en el campo (el filtro lo toma medio segundo después de dejar de teclear). */
    var texto: String by mutableStateOf("")

    /** Nombre de la zona del filtro, para el chip («Platino 108»). */
    var zonaNombre: String? by mutableStateOf(null)
        private set

    var ordenes: List<OrdenAdmin> by mutableStateOf(emptyList())
        private set
    var estado: EstadoOrdenes by mutableStateOf(EstadoOrdenes.Cargando)
        private set
    var hayMas: Boolean by mutableStateOf(false)
        private set
    var cargandoMas: Boolean by mutableStateOf(false)
        private set
    var falloMas: Boolean by mutableStateOf(false)
        private set
    var refrescando: Boolean by mutableStateOf(false)
        private set

    /** Verdadero si se pidió una zona y el servidor no la filtró: se enseñan las órdenes de todo el evento. */
    var zonaSinFiltrar: Boolean by mutableStateOf(false)
        private set

    /** Cada vez que sube, la pantalla pone el cursor en el campo de búsqueda. */
    var pedidoDeEnfoque: Int by mutableIntStateOf(0)
        private set

    private var siguiente: String? = null
    private var generacion = 0
    private var filtroCargado: FiltroOrdenes? = null

    fun pedirEnfoque() {
        pedidoDeEnfoque++
    }

    /** Abre la lista con otro filtro (desde Hoy o desde un evento). */
    fun abrirCon(nuevo: FiltroOrdenes, zona: String? = null) {
        texto = nuevo.texto
        zonaNombre = zona
        aplicar(nuevo)
    }

    fun aplicar(nuevo: FiltroOrdenes) {
        if (nuevo == filtro) return
        filtro = nuevo
        if (nuevo.zonaId == null) zonaNombre = null
    }

    fun quitarFiltros() {
        texto = ""
        zonaNombre = null
        aplicar(FiltroOrdenes())
    }

    suspend fun cargar(conIndicador: Boolean = false) {
        val gen = ++generacion
        val f = filtro
        val previo = estado
        val mismoFiltro = filtroCargado == f
        if (conIndicador) refrescando = true
        if (!(previo is EstadoOrdenes.Listo && mismoFiltro)) {
            estado = EstadoOrdenes.Cargando
            ordenes = emptyList()
            hayMas = false
        }
        try {
            val p = api.ordenes(f)
            if (gen != generacion) return
            ordenes = p.ordenes
            siguiente = p.siguiente
            hayMas = p.hayMas
            falloMas = false
            zonaSinFiltrar = f.zonaId != null && "zona" !in p.aplicados
            filtroCargado = f
            estado = EstadoOrdenes.Listo(null, System.currentTimeMillis())
        } catch (e: CancellationException) {
            throw e
        } catch (e: Throwable) {
            if (gen != generacion) return
            val error = clasificarError(e)
            if (error is ErrorEquipo.SinSesion) alSinSesion()
            estado = if (previo is EstadoOrdenes.Listo && mismoFiltro) {
                previo.copy(aviso = error)
            } else {
                EstadoOrdenes.Fallo(error)
            }
        } finally {
            if (gen == generacion) refrescando = false
        }
    }

    /** La siguiente página, sin repetir las que ya están. */
    suspend fun masResultados() {
        val cursor = siguiente ?: return
        if (!hayMas || cargandoMas) return
        val f = filtro
        val gen = generacion
        cargandoMas = true
        falloMas = false
        try {
            val p = api.ordenes(f, cursor)
            if (gen != generacion) return
            val vistos = ordenes.mapTo(HashSet()) { it.id }
            ordenes = ordenes + p.ordenes.filter { it.id !in vistos }
            siguiente = p.siguiente
            hayMas = p.hayMas
        } catch (e: CancellationException) {
            throw e
        } catch (e: Throwable) {
            if (clasificarError(e) is ErrorEquipo.SinSesion) alSinSesion()
            if (gen == generacion) falloMas = true
        } finally {
            cargandoMas = false
        }
    }
}

/**
 * Órdenes: abre con «Últimas órdenes», sin pedir que escribas nada. Arriba el buscador (folio, nombre o
 * correo) y los filtros (estado, canal, evento, fecha). Cada orden se abre con su detalle y sus acciones.
 * Diseño v4 en `ui/v4/V4AdminOrdenes.kt`; la lista, los filtros y la paginación son `ListaOrdenes`.
 */
@Composable
internal fun OrdenesPantalla(
    lista: ListaOrdenes,
    eventos: List<EventoLista>,
    rol: String?,
    /** Tableta: la lista a la izquierda y la orden elegida como panel a la derecha (capataz r3, A3-G2). */
    enPanel: Boolean = false,
    /** El encabezado de la pestaña (título y secciones Órdenes · Reembolsos · Compradores); null = solo el título «Órdenes». */
    cabecera: (@Composable () -> Unit)? = null,
) {
    OrdenesV4(lista, eventos, rol, enPanel, cabecera)
}

/** Lo que dice la lista cuando no hay órdenes: nunca culpa a «los filtros» cuando lo que no apareció fue un texto. */
/** «Borrar búsqueda» cuando lo único aplicado es el texto; «Quitar filtros» si hay algún filtro (ADM-A4-15). */
internal fun textoParaQuitarFiltros(f: FiltroOrdenes): String =
    if (f.texto.isNotBlank() && f.copy(texto = "").hayFiltros.not()) "Borrar búsqueda" else "Quitar filtros"

internal fun mensajeDeOrdenesVacias(f: FiltroOrdenes): Pair<String, String> {
    if (!f.hayFiltros) return "Todavía no hay órdenes" to "Cuando alguien compre, su orden aparecerá aquí."
    val texto = f.texto.trim()
    if (texto.isNotEmpty()) {
        val otros = f.estado != null || f.canal != null || f.eventoId != null || f.zonaId != null
        val conFecha = f.desdeMs != null || f.hastaMs != null
        val frase = when {
            otros -> "Buscamos ese texto en folio, correo y nombre. Prueba con otra palabra o quita alguno de los filtros."
            conFecha -> "Buscamos ese texto en folio, correo y nombre. Revisa cómo está escrito o cambia la fecha."
            else -> "Buscamos ese texto en folio y correo, y en el nombre de los últimos 90 días. Revisa cómo está escrito."
        }
        return "Nada con «$texto»" to frase
    }
    return "No hay órdenes así" to "Con esos filtros no apareció nada. Prueba quitando alguno."
}

/** «2 boletos»; null cuando la orden no trae partidas (órdenes sembradas o importadas): no se dice «0 boletos» de una orden cobrada. */
internal fun textoBoletosDeOrden(boletos: Int): String? = if (boletos > 0) FormatoEquipo.boletos(boletos) else null

/** Reglas del bloque de búsqueda y filtros de Órdenes (puras, para probarlas sin pantalla). */
internal object BuscadorFijo {
    /** Alto mínimo (dp) para que el bloque de dos renglones se quede fijo arriba; más bajo se desplaza con la lista. */
    const val ALTO_MINIMO_DP = 700

    fun sePuedeFijar(altoDp: Int): Boolean = altoDp >= ALTO_MINIMO_DP

    /** El renglón no repite el estado cuando el filtro ya lo fija (mismo estado, sin importar mayúsculas). */
    fun estadoRepetido(filtrado: String?, deLaOrden: String): Boolean =
        !filtrado.isNullOrBlank() && filtrado.equals(deLaOrden, ignoreCase = true)
}

@Composable
internal fun colorDeEstadoOrden(estado: String, devuelta: Boolean = false): Color {
    val piel = LocalPiel.current
    if (devuelta) return piel.tintaSuave
    return when (estado) {
        "COMPLETED" -> piel.exito
        "PENDING", "PARTIALLY_REFUNDED" -> piel.aviso
        "PENDING_REFUND", "FAILED", "CANCELLED" -> piel.peligro
        else -> piel.tintaSuave
    }
}
