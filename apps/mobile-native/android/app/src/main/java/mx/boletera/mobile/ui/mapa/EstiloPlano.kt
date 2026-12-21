package mx.boletera.mobile.ui.mapa

import androidx.compose.runtime.Immutable

/**
 * Qué se ve en el plano: el precio de cada zona (la rampa del color del evento) o cuánto se ha llenado (verde, ámbar, rojo).
 * Es la pareja «Precio | Ocupación» del mapa de Elegir lugares (maqueta 03).
 */
enum class CapaPlano { PRECIO, OCUPACION }

/**
 * La piel del plano (diseño v4). Con `null` el plano se ve como siempre (negro con rampa dorada); con una piel, el plano toma el
 * fondo de la pantalla v4 (Marfil o Noche), la rampa del color del evento y asientos con volumen, como teclas.
 *
 * Todos los colores son ARGB en `Long` (opacos, salvo el cristal de los botones), igual que el resto de `MapaZonas.kt`. Quien la arma (`ui/v4/V4EstiloPlano.kt`)
 * los saca de los tokens v4: aquí no se escribe ningún color a mano.
 */
@Immutable
class EstiloPlano(
    val oscuro: Boolean,
    val capa: CapaPlano,
    /** Lienzo del plano y brillo suave del centro (para que el recinto «flote» sin un negro plano). */
    val fondo: Long,
    val fondoSuave: Long,
    /** De la zona más cara a la más barata (luneta, platea baja, platea alta, balcón). */
    val rampa: List<Long>,
    /** Capa «Ocupación»: de lo que sobra a lo que ya casi no queda. */
    val hayLugares: Long,
    val quedanPocos: Long,
    val casiLleno: Long,
    /** Zona cuyo aforo no se conoce: gris neutro, no un color que diga algo falso. */
    val sinDato: Long,
    val agotada: Long,
    val agotadaBorde: Long,
    val sinVenta: Long,
    /** Cara del asiento ocupado y su marca ⊘. */
    val ocupado: Long,
    val ocupadoMarca: Long,
    val apartado: Long,
    /** El aro de lo elegido (champaña) y la cara negra del asiento elegido con su número. */
    val aro: Long,
    val elegidoCara: Long,
    val elegidoTinta: Long,
    /** Letra de fila. */
    val fila: Long,
    /** Letrero de zona: oscuro con letra clara; el de la zona elegida, champaña. */
    val pildora: Long,
    val pildoraTinta: Long,
    val pildoraElegida: Long,
    val pildoraElegidaTinta: Long,
    /** Los botones flotantes del plano (acercar, alejar, «Ver todo»): cristal, su filo y la tinta del glifo. Con alfa. */
    val vidrio: Long,
    val vidrioLinea: Long,
    val tintaControl: Long,
    /** Alfa de las sombras (más suave en Marfil). */
    val sombra: Float,
    /** Cuánto del color de la zona se mezcla con el fondo al rellenarla. */
    val mezcla: Float,
) {
    /**
     * El color del tramo `i` de `n` (0 = el más barato): del más caro al más barato de la rampa, y entre dos pasos una mezcla. Con un
     * solo tramo, el color de en medio. Mismo reparto que el de los niveles de la ficha, para que el color de «Luneta» sea el mismo
     * en la franja de precios y en el plano.
     */
    fun colorDeTramo(i: Int, n: Int): Long {
        val pasos = rampa.size - 1
        val pos = if (n <= 1) pasos / 2f else (n - 1 - i).toFloat() / (n - 1) * pasos
        val k = pos.toInt().coerceIn(0, pasos - 1)
        return mezclar(rampa[k + 1], (pos - k).coerceIn(0f, 1f), rampa[k])
    }

    /**
     * El color de una zona en la capa «Ocupación»: cuánto del aforo ya no está libre. Sin aforo o sin disponibles conocidos, gris.
     * Menos de la mitad ocupado: hay lugares; hasta el 85 %: quedan pocos; más: casi lleno.
     */
    fun colorDeOcupacion(libres: Int?, aforo: Int?): Long {
        if (libres == null || aforo == null || aforo <= 0) return sinDato
        val ocupacion = 1f - (libres.toFloat() / aforo).coerceIn(0f, 1f)
        return when {
            ocupacion < 0.5f -> hayLugares
            ocupacion < 0.85f -> quedanPocos
            else -> casiLleno
        }
    }
}
