package mx.boletera.mobile.ui.v4

import mx.boletera.mobile.ui.comun.sinConectores

/*
 * Lógica pura (sin Compose) de las pantallas v4 de Puerta: armar en renglones lo que el veredicto ya trae en una sola frase.
 * No decide nada del boleto: solo parte y rotula texto que `datosDeVeredicto` ya armó.
 */

/**
 * «Entró a las 9:37 p. m. · hace 4 min · Puerta Norte» → («Entró a las 9:37 p. m. · hace 4 min», «Puerta Norte»). La puerta va en
 * su propio renglón, en negritas, como en el diseño. Si la frase no trae puerta, todo queda en el primer renglón.
 */
fun partirEntradaPrevia(texto: String): Pair<String, String?> {
    val partes = texto.split(" · ").map { it.trim() }.filter { it.isNotEmpty() }
    return when {
        partes.size >= 3 -> partes.dropLast(1).joinToString(" · ") to partes.last()
        partes.size == 2 && !partes[1].startsWith("hace ", ignoreCase = true) && !partes[1].startsWith("Entró", ignoreCase = true) ->
            partes[0] to partes[1]
        else -> texto.trim() to null
    }
}

/** El nombre de la puerta para el cartel de «PUERTA EQUIVOCADA»: «Sur» → «Puerta Sur»; «puerta Sur» → «Puerta Sur». */
fun rotuloDePuerta(puerta: String): String {
    val limpio = puerta.trim()
    if (limpio.isEmpty()) return limpio
    return if (limpio.startsWith("puerta", ignoreCase = true)) {
        limpio.replaceFirstChar { it.uppercase() }
    } else {
        "Puerta $limpio"
    }
}

/** Las iniciales del avatar: dos letras como mucho, en mayúsculas («Luis Martínez» → «LM»). */
fun inicialesDeAvatar(nombre: String?): String =
    sinConectores((nombre ?: "?").split(' ', '@').filter { it.isNotBlank() }).take(2).joinToString("") { it.first().uppercase() }.ifEmpty { "?" }

/**
 * ¿El nombre del veredicto ya ES el folio? Sin nombre en el boleto y sin señal, el veredicto pone «Boleto BT-X9K2P7» como nombre; el
 * folio chiquito de abajo diría lo mismo otra vez. Con esto la pantalla enseña un solo folio, grande.
 */
fun nombreEsElFolio(nombre: String?, codigo: String?): Boolean {
    val n = nombre?.trim().orEmpty()
    val c = codigo?.trim().orEmpty()
    return c.isNotEmpty() && n.equals("Boleto $c", ignoreCase = true)
}

/** La hora en 24 h («04:25», «21:30») para los renglones de la función: más corta que «4:25 a. m.» y como el resto de v4. */
fun hora24(ms: Long, zona: java.util.TimeZone): String {
    val c = java.util.Calendar.getInstance(zona, java.util.Locale.US)
    c.timeInMillis = ms
    return String.format(java.util.Locale.US, "%02d:%02d", c.get(java.util.Calendar.HOUR_OF_DAY), c.get(java.util.Calendar.MINUTE))
}

/** «04:25» en hora de México (24 h), o en la zona del recinto de la función (`zonaId`); vacío si el texto no es una fecha. */
fun horaCorta24(iso: String?, zonaId: String? = null): String {
    val ms = mx.boletera.mobile.data.milisDeIso(iso) ?: return ""
    return hora24(ms, mx.boletera.mobile.data.ZonaDelEvento.zona(zonaId))
}

/** «hora de Cancún» si el reloj del recinto de la función no es el de Ciudad de México; null si lo es (Monterrey, Mérida…). */
fun notaDeZonaDeFuncion(iso: String?, zonaId: String?): String? =
    mx.boletera.mobile.data.milisDeIso(iso)?.let { mx.boletera.mobile.data.ZonaDelEvento.etiqueta(zonaId, it) }

/** «lun 21 dic · 04:25» en hora de México (24 h), o en la zona del recinto (`zonaId`); vacío si el texto no es una fecha. */
fun fechaCorta24(iso: String?, zonaId: String? = null): String {
    val ms = mx.boletera.mobile.data.milisDeIso(iso) ?: return ""
    val zona = mx.boletera.mobile.data.ZonaDelEvento.zona(zonaId)
    val dia = java.text.SimpleDateFormat("EEE d MMM", java.util.Locale("es", "MX"))
        .apply { timeZone = zona }
        .format(java.util.Date(ms))
        .replace(".", "")
    return "$dia · ${hora24(ms, zona)}"
}

/** «lun 21 dic · 21:00 · hora de Cancún»: la fecha del recinto y, solo fuera de la hora de Ciudad de México, la nota. */
fun fechaCorta24ConNota(iso: String?, zonaId: String?): String {
    val base = fechaCorta24(iso, zonaId)
    val nota = notaDeZonaDeFuncion(iso, zonaId)
    return if (base.isBlank() || nota == null) base else "$base · $nota"
}

/**
 * «Elegir función»: la de hoy (en curso u hoy) va destacada arriba y las demás, más compactas. Sin función de hoy no hay destacada y
 * todas van compactas. `ordenadas` ya viene en el orden de [mx.boletera.mobile.data.ordenarFuncionesParaElegir].
 */
fun partirFuncionesParaElegir(
    ordenadas: List<mx.boletera.mobile.data.PosFuncion>,
    ahoraMs: Long = System.currentTimeMillis(),
): Pair<mx.boletera.mobile.data.PosFuncion?, List<mx.boletera.mobile.data.PosFuncion>> {
    val primera = ordenadas.firstOrNull() ?: return null to emptyList()
    val momento = mx.boletera.mobile.data.momentoDeFuncion(primera.inicio, ahoraMs, primera.zona)
    val esDeHoy = momento == mx.boletera.mobile.data.MomentoFuncion.EN_CURSO || momento == mx.boletera.mobile.data.MomentoFuncion.HOY
    return if (esDeHoy) primera to ordenadas.drop(1) else null to ordenadas
}
