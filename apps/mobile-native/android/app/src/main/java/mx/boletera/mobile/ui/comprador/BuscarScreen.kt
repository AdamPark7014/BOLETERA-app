package mx.boletera.mobile.ui.comprador

import androidx.compose.runtime.saveable.Saver
import mx.boletera.mobile.data.CausaDeFalla

/*
 * Buscar: el estado que enseña la pantalla y lo que no depende de cómo se ve. La pantalla (diseño v4, maquetas 10 y 11) vive en
 * `ui/v4/V4Buscar.kt`; la búsqueda inteligente con su caída a la normal, los recientes y los chips que se quitan los decide el
 * `MainViewModel`, y los filtros de fecha, precio y ciudad están en `LogicaComprador.kt`.
 */

/** Lo que enseña la pantalla Buscar: lo escrito, lo que entendió el buscador y lo que encontró. */
data class BuscarState(
    val consulta: String = "",
    val cargando: Boolean = false,
    /** Ya se corrió alguna búsqueda con el texto actual (para distinguir «aún no» de «nada»). */
    val buscado: Boolean = false,
    val entendido: String? = null,
    val chips: List<String> = emptyList(),
    val inteligente: Boolean = false,
    val resultados: List<EventoCard> = emptyList(),
    val parecidos: List<EventoCard> = emptyList(),
    val error: String? = null,
    /** Por qué falló: sin señal y error del servidor tienen título propio, cada uno con «Reintentar» (COMP-A4-01). */
    val causa: CausaDeFalla? = null,
)

/** Cuántos resultados hacen falta para que la pantalla no se sienta vacía; con menos se agrega un carril. */
const val MINIMO_PARA_NO_RELLENAR = 4

/** Qué dice la lista de «Próximos eventos» cuando no trae ninguno (A6-COMP-01). */
enum class EstadoProximos { CARGANDO, FALLA, VACIO }

/** Con falla se dice la falla aunque el catálogo siga reintentando; el esqueleto es solo para cuando de verdad carga. */
fun estadoDeProximos(cargando: Boolean, error: String?): EstadoProximos = when {
    error != null && !cargando -> EstadoProximos.FALLA
    cargando -> EstadoProximos.CARGANDO
    error != null -> EstadoProximos.FALLA
    else -> EstadoProximos.VACIO
}

/** Los filtros sobreviven a girar el teléfono: se guardan como tres textos (fecha, precio y ciudad). */
val FiltrosSaver = Saver<FiltrosBusqueda, List<String>>(
    save = { listOf(it.fecha.name, it.precio.name, it.ciudad.orEmpty()) },
    restore = {
        FiltrosBusqueda(
            fecha = FiltroFecha.valueOf(it[0]),
            precio = FiltroPrecio.valueOf(it[1]),
            ciudad = it[2].ifBlank { null },
        )
    },
)
