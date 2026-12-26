package mx.boletera.mobile.ui.admin

import androidx.compose.foundation.ScrollState
import androidx.compose.runtime.Composable
import mx.boletera.mobile.data.AdminNegocioApi
import mx.boletera.mobile.data.AlertaOperativa
import mx.boletera.mobile.data.EventoLista
import mx.boletera.mobile.data.FiltroOrdenes
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.HoyAdmin
import mx.boletera.mobile.data.PendientesDeDecidir
import mx.boletera.mobile.data.RitmoEvento
import mx.boletera.mobile.data.TableroHoy
import mx.boletera.mobile.ui.v4.HoyV4

/** Si una línea de comparación es buena noticia, mala o solo un dato. */
internal enum class Tono { SUBE, BAJA, NEUTRO }

internal data class LineaComparacion(val texto: String, val tono: Tono)

/**
 * Lo que dice la tarjeta negra debajo de la cifra, siempre contra otro día A ESTA MISMA HORA y rotulado así.
 * Sin porcentaje cuando no hay con qué comparar o cuando hoy va en $0 de madrugada.
 * (Hoy el tablero usa `deltaDeHoy`, que además dice pesos en vez de porcentaje con pocas órdenes; esta función sigue
 * siendo la regla para la semana pasada y la que cubren sus pruebas.)
 */
internal fun lineasDeComparacion(d: HoyAdmin): List<LineaComparacion> {
    val l = mutableListOf<LineaComparacion>()
    val ayer = d.ayer
    if (ayer != null) {
        val v = ayer.variacionVentas
        when {
            v != null -> {
                l += LineaComparacion("${FormatoEquipo.variacion(v)} vs. ayer a esta hora", if (v >= 0) Tono.SUBE else Tono.BAJA)
                l += LineaComparacion("Ayer a esta hora: ${FormatoEquipo.pesos(ayer.ventas)}", Tono.NEUTRO)
            }
            ayer.ventas > 0.0 ->
                l += LineaComparacion("Ayer a esta hora llevaba ${FormatoEquipo.pesos(ayer.ventas)}", Tono.NEUTRO)
            // Con hoy también en cero «ayer no había ventas» solo repite el cero: se calla.
            d.ventasHoy > 0.0 -> l += LineaComparacion("Ayer a esta hora no había ventas", Tono.NEUTRO)
        }
    }
    val semana = d.semanaPasada
    if (semana != null) {
        val v = semana.variacionVentas
        if (v != null) {
            l += LineaComparacion("${FormatoEquipo.variacion(v)} vs. ${semana.nombre} a esta hora", if (v >= 0) Tono.SUBE else Tono.BAJA)
        } else if (semana.ventas > 0.0) {
            l += LineaComparacion("${semana.nombre.replaceFirstChar { it.uppercase() }} a esta hora: ${FormatoEquipo.pesos(semana.ventas)}", Tono.NEUTRO)
        }
    }
    return l
}

/** ¿Todavía no se vende nada hoy? Entonces la tarjeta no repite ceros ni dibuja una curva vacía. */
internal fun sinVentasHoy(d: HoyAdmin): Boolean = d.ventasHoy <= 0.0 && d.ordenesHoy == 0 && !d.hayVentasEnLaGrafica

/** Lo que dice la alerta: sin «va en 67 %.» huérfano (los números se quedan pegados a su palabra). */
internal fun textoDeAlerta(real: Int, esperado: Int, otras: Int): String =
    "Lleva $real\u00A0% vendido y por la fecha debería ir en\u00A0$esperado\u00A0%." +
        if (otras > 0) " Y $otras\u00A0más van igual." else ""

/** A dónde mandan los números de Hoy: cada uno abre su lista ya filtrada. */
internal class SalidasDeHoy(
    /** Abre la ficha del evento; null si el rol no ve los eventos. */
    val onAbrirEvento: ((String) -> Unit)?,
    val onVerEventos: (() -> Unit)?,
    val onVerAtrasados: (() -> Unit)?,
    /** Abre las ventas filtradas; null si el rol no las ve (entonces las cifras llevan a Reportes). */
    val onAbrirOrdenes: ((FiltroOrdenes) -> Unit)?,
    /** La lupa de órdenes; null si el rol no las ve. */
    val onBuscar: (() -> Unit)?,
    /** Abre Órdenes › Reembolsos; null si el rol no ve esa sección (la fila no promete lo que no puede abrir). */
    val onAbrirReembolsos: (() -> Unit)? = null,
    /** Abre una orden (id y folio); null si el rol no ve las órdenes. */
    val onAbrirOrden: ((id: String, folio: String) -> Unit)? = null,
    val onVerReportes: (() -> Unit)? = null,
    /** Abre lo que se paga a promotores; null si el rol no ve ese dinero. */
    val onVerCuentas: (() -> Unit)? = null,
    /** Abre «Cajas»; null si el rol no las supervisa. */
    val onVerCajas: (() -> Unit)? = null,
    /** ¿El servidor todavía puede dar los boletos de esta venta cobrada? */
    val puedeEntregar: suspend (id: String) -> Boolean = { false },
    val entregar: suspend (id: String, confirmado: Boolean) -> Unit = { _, _ -> },
) {
    /** A dónde lleva una cifra de ventas: a esas ventas o, si el rol no las ve, a Reportes. */
    fun alTocarVentas(filtro: FiltroOrdenes): (() -> Unit)? = onAbrirOrdenes?.let { abrir -> ({ abrir(filtro) }) } ?: onVerReportes
}

/**
 * Hoy: lo primero que ve el admin, en el orden en que se decide (diseño v4, `ui/v4/V4AdminHoy.kt`).
 *  1. Lo que espera tu decisión: lo más urgente con su botón y lo demás en lista (`armarDecisiones`, la misma regla del panel).
 *  2. Las ventas de hoy contra ayer a la misma hora.
 *  3. Los próximos eventos con su ritmo.
 * Se refresca solo cada 30 s. La lógica (deltas, pendientes, destinos) vive en `data`; la pantalla solo la presenta.
 */
@Composable
internal fun HoyPantalla(
    tablero: Carga<TableroHoy>,
    alertas: List<AlertaOperativa>,
    ritmo: Carga<List<RitmoEvento>>,
    eventos: List<EventoLista>,
    decisiones: Carga<PendientesDeDecidir>?,
    scroll: ScrollState,
    nombre: String?,
    organizacion: String?,
    salidas: SalidasDeHoy,
    negocio: AdminNegocioApi,
    alSinSesion: () -> Unit,
) {
    HoyV4(tablero, alertas, ritmo, eventos, decisiones, scroll, nombre, organizacion, salidas, negocio, alSinSesion)
}
