package mx.boletera.mobile.ui.taquilla

import mx.boletera.mobile.data.AsientosMapa
import mx.boletera.mobile.data.EstadoAsiento
import mx.boletera.mobile.data.OfferCard
import mx.boletera.mobile.data.PosOferta
import mx.boletera.mobile.data.SeccionMapa
import mx.boletera.mobile.ui.mapa.AsientoElegido
import mx.boletera.mobile.ui.mapa.ResultadoAlternar
import mx.boletera.mobile.ui.mapa.alternarAsiento
import mx.boletera.mobile.ui.mapa.asientosDeZona
import mx.boletera.mobile.ui.mapa.resumenDeAsientos

/*
 * Lugar exacto en la taquilla: la lógica sin pantalla.
 *
 * El cajero elige en el plano (o en la lista) los asientos que se le venden al cliente. Aquí vive todo lo que se puede probar sin
 * Android: qué asientos valen, cuáles ya no están libres, cómo se arma la lista accesible (sección → fila → asiento) y qué se dice.
 * El precio y el total no se calculan: los cotiza el servidor por cantidad, igual que en la venta por zona. La pantalla
 * (`TaquillaLugarUi.kt`) solo dibuja lo que este archivo y `LugarEstado` le dan, para que cambiar el aspecto no toque la regla.
 *
 * Mismo contrato que iPhone (`Data/TaquillaAsientos.swift`) y la taquilla web (`apps/taquilla/app/venta/page.tsx`, `seatMode`):
 *   · `GET inventory/{eventId}/map`   el plano (público).
 *   · `GET inventory/{eventId}/seats` el estado de cada asiento, por páginas (público).
 *   · `POST taquilla/holds`           aparta `seatIds` con la caja y el turno; `POST taquilla/holds/release` los suelta.
 *   · `POST taquilla/checkout`        la orden consume esos `holdIds` y manda `seatIds` por si ya vencieron.
 */
object LugarExacto {

    /** Sin señal no hay plano ni estado de los lugares: se vende por zona y cantidad. */
    const val SIN_SENAL = "Elegir el asiento necesita señal. Sin ella se vende por zona y cantidad."
    const val SIN_PLANO = "Este evento no tiene plano de asientos. Se vende por zona y cantidad."
    const val FALLO_AL_LEER = "No pudimos leer el plano. Revisa la señal e inténtalo de nuevo."
    const val SIN_ESTADOS = "No pudimos ver qué lugares siguen libres. Revisa la señal e inténtalo de nuevo."
    const val REVISANDO = "Revisando qué lugares están libres…"
    const val AVISO_GANADO_POR_OTRO = "Otro aparato ya tomó uno de esos asientos. Elige de nuevo."

    /** Tope por compra cuando el servidor no dice cuántos quedan. */
    const val TOPE = 99

    /** Una compra no trae más asientos que boletos libres de la zona. */
    fun maximo(libres: Int?): Int = if (libres == null) TOPE else libres.coerceIn(0, TOPE)

    /** Los ids que se mandan al apartar y al cobrar: sin repetir y en el orden en que se eligieron. */
    fun ids(elegidos: List<AsientoElegido>): List<String> = elegidos.map { it.id }.distinct()

    /** «1 asiento» / «3 asientos». */
    fun titulo(cantidad: Int): String = if (cantidad == 1) "1 asiento" else "$cantidad asientos"

    /** «Fila A: 1–3, 5 · Fila B: 7»: lo elegido, completo y en poco espacio. */
    fun resumen(elegidos: List<AsientoElegido>): String = resumenDeAsientos(elegidos)

    /** Los asientos de la selección que siguen siendo de la zona (al cambiar de zona se sueltan). */
    fun deLaZona(elegidos: List<AsientoElegido>, ofertaId: String?): List<AsientoElegido> = asientosDeZona(elegidos, ofertaId)

    /** La zona como la lee el plano del comprador: el plano une cada sección con su oferta por `zone`. En taquilla no hay cargos aparte. */
    fun ofertaParaElPlano(o: PosOferta): OfferCard = OfferCard(
        id = o.id,
        name = o.nombre,
        zone = o.zona,
        basePrice = o.precio,
        allInPrice = o.precio,
        remainingQuantity = o.libres,
        isAvailable = o.disponible,
    )

    /** ¿El asiento se puede tocar? Solo uno que el servidor dice libre (mientras no se sabe, no). */
    fun sePuedeElegir(estado: EstadoAsiento?): Boolean = estado == EstadoAsiento.DISPONIBLE

    /**
     * Separa lo elegido en lo que sigue libre y lo que otro aparato ya apartó o vendió. Sin estados leídos todavía no se suelta
     * nada (no se sabe); un asiento que el servidor no lista tampoco está libre.
     */
    fun separarNoLibres(
        elegidos: List<AsientoElegido>,
        estados: Map<String, EstadoAsiento>,
    ): Pair<List<AsientoElegido>, List<AsientoElegido>> {
        if (estados.isEmpty() || elegidos.isEmpty()) return elegidos to emptyList()
        val (libres, perdidos) = elegidos.partition { estados[it.id] == EstadoAsiento.DISPONIBLE }
        return libres to perdidos
    }

    /** Lo que se dice cuando al revisar los lugares algunos ya no están libres. */
    fun avisoDePerdidos(perdidos: Int): String? = when {
        perdidos <= 0 -> null
        perdidos == 1 -> "Otro aparato ya tomó 1 de tus asientos. Elige otro."
        else -> "Otro aparato ya tomó $perdidos de tus asientos. Elige otros."
    }

    /** Lo que se dice al tocar un asiento de más. */
    fun avisoLleno(maximo: Int): String =
        if (maximo == 1) "Esta zona solo tiene 1 lugar libre." else "Máximo $maximo asientos por compra."

    /**
     * Toca un asiento de la lista: lo quita si ya estaba, lo agrega si hay lugar o empieza una selección nueva si es de otra
     * zona. Devuelve la lista nueva y, si no se pudo, qué decir.
     */
    fun alternar(
        actual: List<AsientoElegido>,
        nuevo: AsientoElegido,
        maximo: Int,
    ): Pair<List<AsientoElegido>, String?> = when (val r = alternarAsiento(actual, nuevo, maximo)) {
        is ResultadoAlternar.Cambio -> r.lista to null
        is ResultadoAlternar.Lleno -> actual to avisoLleno(r.maximo)
    }

    /** «Usar 3 asientos» / «Elige un asiento». */
    fun textoDelBoton(cantidad: Int): String = if (cantidad <= 0) "Elige un asiento" else "Usar ${titulo(cantidad).lowercase()}"

    /** Lo que lee el lector de pantalla de un asiento de la lista: «Fila A, asiento 12, libre». */
    fun descripcionDeLugar(fila: String, numero: String, palco: Int, estado: EstadoAsiento?, elegido: Boolean): String {
        val lugar = listOfNotNull(
            palco.takeIf { it > 0 }?.let { "Palco $it" },
            fila.takeIf { it.isNotBlank() }?.let { "Fila $it" },
            numero.takeIf { it.isNotBlank() }?.let { "asiento $it" },
        ).joinToString(", ").replaceFirstChar { it.uppercase() }
        val dicho = when {
            elegido -> "elegido"
            estado == null -> "revisando"
            estado == EstadoAsiento.DISPONIBLE -> "libre"
            estado == EstadoAsiento.APARTADO -> "apartado por otra persona"
            else -> "ocupado"
        }
        return "$lugar, $dicho"
    }

    // ───────────── La lista accesible: sección → fila → asiento ─────────────

    /** Un asiento de la lista: su lugar en el arreglo de la sección y lo que el servidor dice de él. */
    data class LugarDeLista(
        val id: String,
        val indice: Int,
        val numero: String,
        val estado: EstadoAsiento?,
        val restringido: Boolean,
    )

    /** Una fila de la lista con todos sus asientos, de menor a mayor número. */
    data class FilaDeLista(val palco: Int, val etiqueta: String, val lugares: List<LugarDeLista>) {
        val libres: Int get() = lugares.count { it.estado == EstadoAsiento.DISPONIBLE }

        /** «Fila A», «Palco 3 · Fila A» o «Palco 3». */
        val titulo: String
            get() = listOfNotNull(
                palco.takeIf { it > 0 }?.let { "Palco $it" },
                etiqueta.takeIf { it.isNotBlank() }?.let { "Fila $it" },
            ).joinToString(" · ").ifBlank { "Asientos" }
    }

    /** Orden natural: 2 antes que 10, «A» antes que «B», «B» antes que «AA». */
    private val ordenNatural = Comparator<String> { a, b ->
        val na = a.toIntOrNull()
        val nb = b.toIntOrNull()
        when {
            na != null && nb != null -> na.compareTo(nb)
            na != null -> -1
            nb != null -> 1
            a.length != b.length -> a.length.compareTo(b.length)
            else -> a.compareTo(b, ignoreCase = true)
        }
    }

    /**
     * Las filas de una sección con sus asientos. `estados` null o vacío = todavía no se sabe: cada asiento sale con estado nulo
     * («revisando») y no se puede elegir.
     */
    fun filasDeLaSeccion(seccion: SeccionMapa, estados: Map<String, EstadoAsiento>?): List<FilaDeLista> {
        val a: AsientosMapa = seccion.asientos ?: return emptyList()
        val sabidos = estados?.takeIf { it.isNotEmpty() }
        val grupos = LinkedHashMap<Pair<Int, String>, MutableList<LugarDeLista>>()
        for (i in 0 until a.cantidad) {
            val clave = a.palcos[i] to a.filas[i]
            val lugar = LugarDeLista(
                id = a.ids[i],
                indice = i,
                numero = a.numeros[i],
                // Un asiento que el servidor no lista no está libre: se pinta como ocupado.
                estado = sabidos?.let { it[a.ids[i]] ?: EstadoAsiento.VENDIDO },
                restringido = a.restringido[i],
            )
            grupos.getOrPut(clave) { ArrayList() }.add(lugar)
        }
        return grupos.entries
            .map { (clave, lugares) -> FilaDeLista(clave.first, clave.second, lugares.sortedWith(compareBy(ordenNatural) { it.numero })) }
            .sortedWith(
                Comparator { a, b ->
                    if (a.palco != b.palco) a.palco.compareTo(b.palco) else ordenNatural.compare(a.etiqueta, b.etiqueta)
                },
            )
    }

    /** El asiento `indice` de la sección, listo para la selección (la misma que arma el plano al tocarlo). */
    fun elegido(seccion: SeccionMapa, indice: Int, ofertaId: String, zonaNombre: String): AsientoElegido? {
        val a = seccion.asientos ?: return null
        if (indice !in 0 until a.cantidad) return null
        return AsientoElegido(
            id = a.ids[indice],
            ofertaId = ofertaId,
            zona = zonaNombre,
            fila = a.filas[indice],
            numero = a.numeros[indice],
            palco = a.palcos[indice],
            x = a.xs[indice],
            y = a.ys[indice],
        )
    }

    /** «12 libres de 40» para la cabecera de una sección de la lista. */
    fun textoDeLibres(libres: Int, total: Int): String = when {
        total <= 0 -> ""
        libres <= 0 -> "Sin lugares libres"
        libres == 1 -> "1 libre de $total"
        else -> "$libres libres de $total"
    }
}
