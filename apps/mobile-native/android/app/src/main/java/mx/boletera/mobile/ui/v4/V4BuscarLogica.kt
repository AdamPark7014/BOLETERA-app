package mx.boletera.mobile.ui.v4

import mx.boletera.mobile.ui.comprador.EventoCard
import mx.boletera.mobile.ui.comprador.FiltroFecha
import mx.boletera.mobile.ui.comprador.FiltroPrecio
import mx.boletera.mobile.ui.comprador.FiltrosBusqueda

/**
 * Buscar (diseño v4, maquetas 10 y 11): los textos y las cuentas de la pantalla, sin Compose, para poder probarlos. Los mismos
 * nombres, orden y frases que el iPhone (`BuscarLogica`). La búsqueda en sí (inteligente con caída a la normal) y los filtros
 * los sigue decidiendo `BuscarScreen`/`MainViewModel`; aquí solo se dice lo que se ve.
 */
object V4BuscarLogica {
    const val PLACEHOLDER = "Busca eventos, artistas o frases"

    /** El marcador de letra grande: cabe completo en una línea. */
    const val PLACEHOLDER_CORTO = "Buscar eventos"

    /** La pista de arriba, en dos renglones: enseña que se puede escribir como se habla. */
    const val PISTA_TITULO = "Escribe como hablas:"
    const val PISTA_EJEMPLO = "rock este fin en CDMX, menos de \$800"

    /** Búsquedas que se ofrecen con el buscador vacío (palabras que de verdad salen en título, recinto, ciudad o género). */
    val POPULARES: List<String> = listOf("Rock", "Pop", "Reggaetón", "Stand up", "Fútbol", "Teatro")

    /** «Prueba buscando»: frases completas, como las diría una persona. */
    val EJEMPLOS: List<String> = listOf(
        "rock este sábado en CDMX por menos de 800",
        "para ir con niños el domingo",
        "teatro mañana en Puebla",
    )

    /** Las categorías que se ofrecen como atajo, en este orden (las mismas ocho de Inicio). */
    val CATEGORIAS: List<String> = V4Mod.CATEGORIAS_INICIO

    /** «1 resultado», «12 resultados». */
    fun textoResultados(cantidad: Int): String = if (cantidad == 1) "1 resultado" else "$cantidad resultados"

    /** Lo que se buscó, entre comillas, para el encabezado de los resultados; vacío si no hay texto. */
    fun tituloResultados(consulta: String): String = consulta.trim().let { if (it.isEmpty()) "" else "«$it»" }

    fun mensajeSinResultados(consulta: String): String =
        consulta.trim().let { if (it.isNotEmpty()) "No encontramos «$it»" else "Sin resultados" }

    /** Cuando no hay nada exacto pero sí parecidos: no se dice «No encontramos» y luego se enseña algo. */
    fun mensajeSoloParecidos(consulta: String): String =
        consulta.trim().let { if (it.isEmpty()) "Sin coincidencias exactas" else "Sin coincidencias exactas para «$it»" }

    /** Los eventos con boletos primero y los agotados al final (el orden de cada grupo no cambia). */
    fun agotadosAlFinal(eventos: List<EventoCard>): List<EventoCard> = eventos.sortedBy { it.agotado }

    /** El nombre de la categoría como se dice en pantalla («Música», «Deportes»…); lo que no se conoce es «Otros». */
    fun categoria(e: EventoCard): String = V4Mod.categoria(e.categoria).nombre

    /** «Sáb 27 feb · 21:00», en 24 h y en la hora del evento. */
    fun fechaYHora(e: EventoCard): String = V4EventoLogica.diaYHora24(e.inicio, e.zonaHoraria)

    /** Un filtro puesto (fecha, precio o ciudad) para pintarlo como chip que se quita. */
    class FiltroPuesto(val clave: String, val texto: String)

    const val CLAVE_FECHA = "fecha"
    const val CLAVE_PRECIO = "precio"
    const val CLAVE_CIUDAD = "ciudad"

    /** Cada filtro que no está en «cualquiera», en el orden fecha, precio, ciudad. */
    fun filtrosPuestos(f: FiltrosBusqueda): List<FiltroPuesto> = buildList {
        if (f.fecha != FiltroFecha.CUALQUIERA) add(FiltroPuesto(CLAVE_FECHA, f.fecha.etiqueta))
        if (f.precio != FiltroPrecio.CUALQUIERA) add(FiltroPuesto(CLAVE_PRECIO, f.precio.etiqueta))
        f.ciudad?.takeIf { it.isNotBlank() }?.let { add(FiltroPuesto(CLAVE_CIUDAD, it)) }
    }

    /** Los mismos filtros sin el de `clave`. */
    fun sinFiltro(f: FiltrosBusqueda, clave: String): FiltrosBusqueda = when (clave) {
        CLAVE_FECHA -> f.copy(fecha = FiltroFecha.CUALQUIERA)
        CLAVE_PRECIO -> f.copy(precio = FiltroPrecio.CUALQUIERA)
        CLAVE_CIUDAD -> f.copy(ciudad = null)
        else -> f
    }

    /** El número de «Filtros · N»: los puestos a mano más lo que la búsqueda entendió de la frase (cada chip se puede quitar). */
    fun cantidadDeFiltros(f: FiltrosBusqueda, entendidos: Int): Int = filtrosPuestos(f).size + entendidos.coerceAtLeast(0)

    /** «Filtros» o «Filtros · 2». */
    fun textoFiltros(cantidad: Int): String = if (cantidad > 0) "Filtros · $cantidad" else "Filtros"

    /** El botón de la hoja de filtros: dice cuántos resultados quedan, y con cero no promete nada. */
    fun textoVerResultados(cuantos: Int): String = when (cuantos) {
        0 -> "Ver resultados"
        1 -> "Ver 1 resultado"
        else -> "Ver $cuantos resultados"
    }
}
