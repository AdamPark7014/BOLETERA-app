package mx.boletera.mobile.data

import java.net.URLEncoder

/*
 * Llamadas de la interfaz de promotor. Forma de respuesta leída de
 * `apps/api/src/modules/promoter-portal`:
 *  - GET promoter/events                → arreglo de eventos que le dieron (promoter-portal.service.ts `listEvents`)
 *  - GET promoter/events/:id/summary    → ventas, zonas, aforo, entradas y ventas por día (`summary`)
 *  - GET promoter/events/:id/buyer-types → ventas por tipo de comprador y por zona (`buyerTypeSales`)
 *  - GET promoter/events/:id/sales-matrix → ventas cruzadas por zona, día, canal y tipo de comprador (`salesMatrix`)
 *  - GET promoter/events/:id/sales.csv  → CSV con BOM, solo importe de boletos, sin cargos ni comisión (`salesCsv`)
 * El promotor nunca recibe el bloque `internal`: el API no lo arma para su rol.
 */
class PromotorApi(private val api: ApiClient) {

    private fun enc(s: String): String = URLEncoder.encode(s, "UTF-8")

    suspend fun eventos(): List<EventoLista> = parseEventos(api.get("promoter/events"))

    suspend fun resumen(eventId: String): ResumenEvento =
        parseResumen(api.get("promoter/events/${enc(eventId)}/summary"))

    suspend fun tiposDeComprador(eventId: String): VentasPorTipo =
        parseVentasPorTipo(api.get("promoter/events/${enc(eventId)}/buyer-types"))

    suspend fun matrizDeVentas(eventId: String): MatrizDeVentas =
        parseMatrizDeVentas(api.get("promoter/events/${enc(eventId)}/sales-matrix"))

    /** El CSV tal cual (con su BOM para que Excel lea bien los acentos). */
    suspend fun ventasCsv(eventId: String): ByteArray =
        api.getBytes("promoter/events/${enc(eventId)}/sales.csv")
}

/** Nombre del archivo de «Ventas en Excel»: solo letras, números y guiones, con la fecha de hoy. */
fun nombreArchivoVentas(slug: String?, ahora: Long): String {
    // Sin acentos antes de limpiar: «Función de Hoy» es «funcion-de-hoy», no «funci-n-de-hoy».
    val limpio = sinAcentos(slug ?: "evento")
        .lowercase()
        .replace(Regex("[^a-z0-9]+"), "-")
        .trim('-')
        .take(48)
        .ifBlank { "evento" }
    // El día de México, no el de UTC: a las 7 p. m. allá ya es «mañana» en UTC.
    val fecha = FormatoEquipo.fechaIsoDelDiaMx(ahora)
    return "ventas-$limpio-$fecha.csv"
}

/**
 * El ritmo de venta de un evento para el promotor, calculado de las ventas por día que ya manda el API
 * (no hay otra llamada). Hoy y ayer son boletos por orden del día de México; hoy es parcial y por eso NO
 * se compara en porcentaje contra un ayer completo: se enseñan los dos números y el promedio.
 */
data class RitmoPromotor(
    val boletosHoy: Int,
    val boletosAyer: Int,
    /** Boletos por día en los 7 días anteriores a hoy (los días sin venta cuentan cero). */
    val promedioSemana: Double,
    /** Días que tardaría en vender lo que falta si sigue el promedio; null si no hay promedio o no falta nada. */
    val diasParaAgotar: Int?,
)

fun ritmoPromotor(r: ResumenEvento, ahora: Long): RitmoPromotor {
    val hoy = FormatoEquipo.fechaIsoDelDiaMx(ahora)
    val ayer = FormatoEquipo.fechaIsoDelDiaMx(FormatoEquipo.mismaHoraHaceMx(ahora, 1))
    val semana = (1..7).map { FormatoEquipo.fechaIsoDelDiaMx(FormatoEquipo.mismaHoraHaceMx(ahora, it)) }.toSet()
    val porDia = r.dias.associateBy { it.dia.take(10) }
    val promedio = semana.sumOf { porDia[it]?.boletos ?: 0 } / 7.0
    val faltan = r.totales.disponibles
    val dias = if (promedio > 0.0 && faltan > 0) Math.ceil(faltan / promedio).toInt() else null
    return RitmoPromotor(porDia[hoy]?.boletos ?: 0, porDia[ayer]?.boletos ?: 0, promedio, dias)
}

/** Cómo va hoy contra lo esperado a esta hora. */
enum class EstadoDeRitmo(val etiqueta: String) {
    ADELANTADO("Adelantado"),
    EN_RITMO("En ritmo"),
    ATRASADO("Atrasado"),
}

/**
 * La curva de «Ritmo de venta» (diseño 55): boletos acumulados de HOY hora por hora (`real`, de las 0 a la hora actual) contra lo
 * esperado (`esperado`, las 24 horas): el promedio por hora de los 7 días anteriores, acumulado. Los días sin venta cuentan cero,
 * igual que «Promedio de los últimos 7 días». `estado` compara hasta la última hora COMPLETA (la actual va a medias); null si todavía
 * no hay un esperado con qué comparar (menos de un boleto) o si es la primera hora del día.
 */
data class CurvaDeRitmo(
    val horaActual: Int,
    /** Acumulado de hoy: `real[h]` = boletos vendidos de las 0:00 al final de la hora `h`; tamaño `horaActual + 1`. */
    val real: List<Int>,
    /** Acumulado esperado, 24 valores. */
    val esperado: List<Double>,
    val estado: EstadoDeRitmo?,
)

private const val DIAS_DE_REFERENCIA = 7
private const val MARGEN_DE_RITMO = 0.10

/** null si no hay nada que dibujar: ni ventas hoy ni historial. */
fun curvaDeRitmo(h: VentasPorHora?): CurvaDeRitmo? {
    if (h == null) return null
    val horaActual = h.horaActual.coerceIn(0, 23)
    val previos = h.filas.filter { it.dia < h.hoy }
    // Los 7 días anteriores más recientes; si el API mandara más, no se promedian de más.
    val dias = previos.map { it.dia }.distinct().sortedDescending().take(DIAS_DE_REFERENCIA).toSet()
    val porHoraEsperada = DoubleArray(24)
    previos.filter { it.dia in dias }.forEach { porHoraEsperada[it.hora] += it.boletos.toDouble() }
    val esperado = ArrayList<Double>(24)
    var corrido = 0.0
    for (i in 0 until 24) {
        corrido += porHoraEsperada[i] / DIAS_DE_REFERENCIA
        esperado += corrido
    }
    val hoyPorHora = IntArray(24)
    h.filas.filter { it.dia == h.hoy && it.hora <= horaActual }.forEach { hoyPorHora[it.hora] += it.boletos }
    val real = ArrayList<Int>(horaActual + 1)
    var acumulado = 0
    for (i in 0..horaActual) {
        acumulado += hoyPorHora[i]
        real += acumulado
    }
    if (real.last() == 0 && esperado.last() <= 0.0) return null

    val estado = if (horaActual == 0) null else {
        val k = horaActual - 1
        val esperadoK = esperado[k]
        if (esperadoK < 1.0) null else {
            val razon = real[k] / esperadoK
            when {
                razon >= 1.0 + MARGEN_DE_RITMO -> EstadoDeRitmo.ADELANTADO
                razon <= 1.0 - MARGEN_DE_RITMO -> EstadoDeRitmo.ATRASADO
                else -> EstadoDeRitmo.EN_RITMO
            }
        }
    }
    return CurvaDeRitmo(horaActual, real, esperado, estado)
}

/** Lo que lee TalkBack de la curva: lo vendido hoy, lo esperado a esta hora y cómo va. */
fun descripcionDeCurva(c: CurvaDeRitmo): String {
    val llevas = c.real.last()
    val esperado = Math.round(c.esperado[c.horaActual.coerceIn(0, 23)]).toInt()
    return "Gráfica de boletos vendidos hoy, acumulados por hora: llevas ${FormatoEquipo.boletos(llevas)}; " +
        "lo esperado a esta hora es ${FormatoEquipo.boletos(esperado)}." +
        (c.estado?.let { " Vas ${it.etiqueta.lowercase()}." } ?: "")
}

/**
 * La frase de «Ritmo de venta» (PR-A4-08): la proyección no puede pasar de la fecha del evento. Para un evento de hoy decía
 * «lo que falta se vende en 90 días». Ahora: hoy → cuánto falta; si no alcanza antes del evento → cuántos quedarían sin
 * vender; si alcanza → en cuántos días. `null` si no hay ritmo o el evento ya empezó.
 */
fun fraseDeRitmo(r: ResumenEvento, ritmo: RitmoPromotor, ahora: Long, cuando: String): String? {
    val dias = ritmo.diasParaAgotar ?: return null
    val faltan = r.totales.disponibles
    val inicio = FormatoEquipo.parseInstante(r.empieza) ?: return textoSinFecha(dias, cuando)
    val falta = inicio - ahora
    if (falta <= 0L) return null
    val diasHasta = (falta / (24L * 60 * 60 * 1000)).toInt()
    return when {
        diasHasta == 0 -> "El evento es hoy y todavía faltan ${FormatoEquipo.boletos(faltan)} por vender."
        dias <= diasHasta -> textoSinFecha(dias, cuando)
        else -> {
            val sinVender = Math.max(1, Math.round(faltan - ritmo.promedioSemana * diasHasta).toInt())
            "Si sigue este ritmo, para el evento (${if (diasHasta == 1) "mañana" else "en $diasHasta días"}) quedarán sin vender unos ${FormatoEquipo.boletos(sinVender)}."
        }
    }
}

private fun textoSinFecha(dias: Int, cuando: String): String =
    "Si sigue este ritmo, lo que falta se vende en ${if (dias == 1) "1 día" else "$dias días"}" +
        (if (cuando.isNotBlank()) " (el evento es $cuando)." else ".")

/** Las zonas del promotor: lo que más dinero deja primero; a igualdad, las más vendidas. */
fun zonasOrdenadas(zonas: List<ZonaResumen>): List<ZonaResumen> =
    zonas.sortedWith(compareByDescending<ZonaResumen> { it.ingreso }.thenByDescending { it.vendidos }.thenBy { it.nombre })

/**
 * Los rótulos de las cifras del Perfil del promotor dicen de qué están hechas (paridad con iOS b8a8d79, PR5-01): el Perfil
 * suma TODOS sus eventos y Ventas enseña el evento elegido; sin el rótulo, «29 vendidos» y «12 de 60» parecían no cuadrar.
 */
object RotulosPerfilPromotor {
    /** «Boletos en tus 3 eventos» / «Boletos en tu evento»; sin eventos todavía, el rótulo general. */
    fun boletos(eventos: Int): String = when {
        eventos <= 0 -> "Boletos vendidos"
        eventos == 1 -> "Boletos en tu evento"
        else -> "Boletos en tus ${FormatoEquipo.entero(eventos)} eventos"
    }

    /** «Del aforo de todos tus eventos» / «Del aforo de tu evento»; sin eventos todavía, el rótulo general. */
    fun aforo(eventos: Int): String = when {
        eventos <= 0 -> "Del aforo vendido"
        eventos == 1 -> "Del aforo de tu evento"
        else -> "Del aforo de todos tus eventos"
    }
}
