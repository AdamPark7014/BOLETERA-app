package mx.boletera.mobile.ui.mapa

import mx.boletera.mobile.data.EstadoAsiento
import mx.boletera.mobile.data.descripcionDeAsiento

/*
 * Asientos elegidos en el mapa. Una compra es de una sola zona (el cobro y el desglose son por oferta), así que
 * tocar un asiento de otra zona empieza una selección nueva en esa zona. Lo que se manda al API son los ids de
 * asiento; el precio y el cobro los calcula el servidor.
 */

data class AsientoElegido(
    val id: String,
    /** Oferta (zona) a la que pertenece: el hold se pide con ella. */
    val ofertaId: String,
    val zona: String,
    val fila: String,
    val numero: String,
    val palco: Int,
    /** Posición en el mapa: así se dibuja siempre, aun con el mapa alejado. */
    val x: Float,
    val y: Float,
) {
    val descripcion: String get() = descripcionDeAsiento(palco, fila, numero)
}

sealed interface ResultadoAlternar {
    data class Cambio(val lista: List<AsientoElegido>, val cambioDeZona: Boolean) : ResultadoAlternar
    data class Lleno(val maximo: Int) : ResultadoAlternar
}

/** Toca un asiento: lo quita si ya estaba, lo agrega si hay lugar, o empieza de nuevo si es de otra zona. */
fun alternarAsiento(actual: List<AsientoElegido>, nuevo: AsientoElegido, maximo: Int): ResultadoAlternar {
    if (actual.any { it.id == nuevo.id }) return ResultadoAlternar.Cambio(actual.filter { it.id != nuevo.id }, false)
    if (actual.isNotEmpty() && actual.first().ofertaId != nuevo.ofertaId) return ResultadoAlternar.Cambio(listOf(nuevo), true)
    if (actual.size >= maximo) return ResultadoAlternar.Lleno(maximo)
    return ResultadoAlternar.Cambio(actual + nuevo, false)
}

/** Deja solo los asientos de la zona elegida (al cambiar de zona desde la lista). */
fun asientosDeZona(actual: List<AsientoElegido>, ofertaId: String?): List<AsientoElegido> =
    actual.filter { it.ofertaId == ofertaId }

/** «1–3, 5, 8–9»: los números de una fila, juntando los que van seguidos. Los que no son números se dejan tal cual. */
fun compactarNumeros(numeros: List<String>): String {
    if (numeros.isEmpty()) return ""
    val enteros = numeros.mapNotNull { it.toIntOrNull() }
    if (enteros.size != numeros.size) return numeros.joinToString(", ")
    val orden = enteros.distinct().sorted()
    val tramos = ArrayList<String>()
    var i = 0
    while (i < orden.size) {
        var j = i
        while (j + 1 < orden.size && orden[j + 1] == orden[j] + 1) j++
        tramos += when {
            j - i >= 2 -> "${orden[i]}–${orden[j]}"
            j - i == 1 -> "${orden[i]}, ${orden[j]}"
            else -> "${orden[i]}"
        }
        i = j + 1
    }
    return tramos.joinToString(", ")
}

/** «Fila A: 1–3, 5 · Fila B: 7»: los asientos elegidos en el menor espacio, siempre completos. */
fun resumenDeAsientos(asientos: List<AsientoElegido>): String {
    if (asientos.isEmpty()) return ""
    return asientos.groupBy { it.palco to it.fila }.entries.joinToString(" · ") { (clave, lista) ->
        val (palco, fila) = clave
        val numeros = compactarNumeros(lista.map { it.numero })
        val cabeza = listOfNotNull(
            palco.takeIf { it > 0 }?.let { "Palco $it" },
            fila.takeIf { it.isNotBlank() }?.let { "fila $it" },
        ).joinToString(", ").replaceFirstChar { it.uppercase() }
        if (cabeza.isBlank()) numeros else "$cabeza: $numeros"
    }
}

/** Lo que dice la pastilla de un asiento tocado, según su estado. */
fun textoDeEstadoAsiento(estado: EstadoAsiento?, elegido: Boolean): String = when {
    elegido -> "Elegido"
    estado == null -> "Verificando…"
    estado == EstadoAsiento.DISPONIBLE -> "Libre"
    estado == EstadoAsiento.APARTADO -> "Apartado por otra persona"
    else -> "Ocupado"
}

/** «Fila K · 8, 9, 10»: los asientos elegidos como lista, uno por uno (con varias filas: «Fila K · 8, 9 · Fila L · 3»). */
fun listaDeAsientos(asientos: List<AsientoElegido>): String {
    if (asientos.isEmpty()) return ""
    return asientos.groupBy { it.palco to it.fila }.entries.joinToString(" · ") { (clave, lista) ->
        val (palco, fila) = clave
        val cabeza = listOfNotNull(
            palco.takeIf { it > 0 }?.let { "Palco $it" },
            fila.takeIf { it.isNotBlank() }?.let { "Fila $it" },
        ).joinToString(" · ")
        val numeros = lista.map { it.numero }.sortedWith(compareBy({ it.toIntOrNull() ?: Int.MAX_VALUE }, { it })).joinToString(", ")
        if (cabeza.isBlank()) numeros else "$cabeza · $numeros"
    }
}
