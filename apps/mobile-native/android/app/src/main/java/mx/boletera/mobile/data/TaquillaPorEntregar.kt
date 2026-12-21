package mx.boletera.mobile.data

/*
 * Entregar abre con lo que falta por entregar (sin tener que buscar).
 *
 * `POST taquilla/willcall/lookup` con `q` vacío devuelve hasta 20 órdenes de compra en línea (no de taquilla) de las funciones de las
 * próximas horas que todavía no se entregan, las más próximas primero. Un servidor anterior exige un texto y responde 400 «Query
 * required»: entonces Entregar sigue con el buscador de siempre y no enseña ningún error.
 * Mismo contrato que la taquilla web (`apps/taquilla/app/willcall/page.tsx`).
 */
object PorEntregar {
    const val TITULO = "Por entregar"
    const val CARGANDO = "Buscando lo que falta por entregar…"
    const val VACIO_TITULO = "No hay nada por entregar"
    const val VACIO_TEXTO = "Cuando alguien compre en línea y pase por sus boletos, aparece aquí. También puedes buscar por folio, correo o nombre."
    const val FALLO = "No se pudo cargar lo que falta por entregar."

    /** Un servidor que aún no trae esta lista pide un texto de búsqueda: 400. Entregar cae al buscador de hoy. */
    fun servidorSinLista(e: Throwable): Boolean = e is ApiException && e.code == 400

    /** Las que de verdad faltan (las ya entregadas en esta sesión quedan en la lista, abajo, y no cuentan). */
    fun cuantasFaltan(ordenes: List<PosOrden>): Int = ordenes.count { !it.entregada }

    /** «Por entregar · 3»: el título de la lista con lo que falta. */
    fun encabezado(ordenes: List<PosOrden>): String {
        val n = cuantasFaltan(ordenes)
        return if (n <= 0) TITULO else "$TITULO · $n"
    }
}
