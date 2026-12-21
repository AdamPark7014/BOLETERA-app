package mx.boletera.mobile.ui.v4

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
    (nombre ?: "?").split(' ', '@').filter { it.isNotBlank() }.take(2).joinToString("") { it.first().uppercase() }.ifEmpty { "?" }
