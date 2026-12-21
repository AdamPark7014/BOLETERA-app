package mx.boletera.mobile.ui.v4

import mx.boletera.mobile.data.EstadoCompraAbono
import mx.boletera.mobile.data.fechaDeCompraAbono
import mx.boletera.mobile.data.rangoDeTemporada
import mx.boletera.mobile.data.textoCantidadAbonos

/** Lógica pura de las pantallas de abonos v4 (60 y 61): textos que se arman con lo que manda el API. Se prueba en la JVM. */
object V4AbonosLogica {
    /** Cuántos carteles de eventos caben en la tira de la tarjeta de un abono. */
    const val CARTELES_MAX = 4

    /** «Incluye 4 eventos»; null si el API no dice cuántos. */
    fun incluye(numEventos: Int): String? = when {
        numEventos <= 0 -> null
        numEventos == 1 -> "Incluye 1 evento"
        else -> "Incluye $numEventos eventos"
    }

    /** «y 2 eventos más» cuando el abono tiene más eventos de los que trae la lista; null si no falta ninguno. */
    fun eventosQueFaltan(total: Int, mostrados: Int): String? = when (val faltan = total - mostrados) {
        in Int.MIN_VALUE..0 -> null
        1 -> "y 1 evento más"
        else -> "y $faltan eventos más"
    }

    /** «Temporada 2027», salvo que el nombre del abono ya lo diga (no se repite). */
    fun lineaDeTemporada(nombre: String, temporada: String?): String? =
        temporada?.takeIf { it.isNotBlank() && !nombre.contains(it, ignoreCase = true) }

    /** «26 feb 2027 al 13 mar 2027 · Puebla»: las fechas y la sede (si el nombre ya la dice, no se repite). */
    fun lineaDeFechas(empieza: String?, termina: String?, sede: String?, nombre: String, zona: String? = null): String? =
        listOfNotNull(
            rangoDeTemporada(empieza, termina, zona),
            sede?.takeIf { it.isNotBlank() && !nombre.contains(it, ignoreCase = true) },
        ).joinToString(" · ").ifEmpty { null }

    /** «2 abonos · Temporada 2027 · Puebla» en «Mis abonos». */
    fun lineaDeAbonoComprado(cantidad: Int, temporada: String?, sede: String?): String =
        listOfNotNull(textoCantidadAbonos(cantidad), temporada?.takeIf { it.isNotBlank() }, sede?.takeIf { it.isNotBlank() }).joinToString(" · ")

    /** «Recibo · comprado el 15 dic 2026». */
    fun recibo(comprado: String?): String =
        listOfNotNull("Recibo", fechaDeCompraAbono(comprado)?.let { "comprado el $it" }).joinToString(" · ")

    /** Cómo se ve cada estado de la compra: el tono del aviso. */
    fun tono(estado: EstadoCompraAbono): V4Tono = when (estado) {
        EstadoCompraAbono.Pagada -> V4Tono.Ok
        EstadoCompraAbono.Pendiente, EstadoCompraAbono.EnDevolucion -> V4Tono.Atencion
        EstadoCompraAbono.Rechazada -> V4Tono.Error
        EstadoCompraAbono.Cerrada -> V4Tono.Neutro
    }
}
