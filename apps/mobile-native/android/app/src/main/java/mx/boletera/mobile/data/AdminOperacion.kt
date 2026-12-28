package mx.boletera.mobile.data

import org.json.JSONArray
import org.json.JSONObject

/*
 * Ola 3 · Admin y Promotor (Android). Modelos y lectores de lo que el API ya manda:
 *  - GET   metrics/today?eventId=             tablero «Hoy»: hoy contra ayer por hora, ticket promedio, «por atender»
 *  - GET   metrics/pending                    solo los contadores de «por atender»
 *  - GET   metrics/alerts                     alertas operativas (inventario bajo, ritmo)
 *  - GET   admin/events/:id/onsale-ops        operación en vivo: fila, cierre de venta
 *  - PATCH admin/events/:id/onsale-ops        {pauseAdmission?, closeSale?}
 *  - GET   metrics/events/:id/analytics       meta de ventas (goal.ticketsTarget / revenueTarget)
 *  - PATCH metrics/events/:id/sales-goal      {tickets?, revenue?}
 *  - GET   waitlist/event/:id/stats           {total, byStatus:[{status,_count}]}
 *  - POST  waitlist/event/:id/notify          {notified, total}
 *  - GET   campaigns/list/:eventId            campañas del evento (cupones)
 *  - POST  campaigns/create/:orgId/:eventId · :id/publish · :id/pause · :id/resume · :id/end
 *  - GET   organization/:orgId/team           equipo; PATCH team/:userId {active}
 *  - POST  auth/invitations · DELETE auth/invitations/:id
 *  - GET   promoter/events/:id/statement      estado de cuenta (zonas, renglones, reserva y neto)
 * Todo lo que es una cifra o una decisión sale de funciones puras de este archivo, con sus pruebas.
 */

// ───────────────────────── Hoy ─────────────────────────

/** Lo que alguien del equipo tiene que mover (`metrics/pending`). */
data class PorAtender(
    val reembolsos: Int,
    val pagadasSinEmitir: Int,
    val disputas: Int,
    val pagosTrabados: Int,
    val total: Int,
)

/** El tablero «Hoy»: hoy contra ayer a la misma hora, hora por hora. */
data class TableroHoy(
    val horaActual: Int,
    val ventasHoy: Double,
    val boletosHoy: Int,
    val ordenesHoy: Int,
    val ticketPromedio: Double,
    /** 24 cifras (hora de México). */
    val hoyPorHora: List<Double>,
    /** 24 cifras de ayer; null si el servidor es de antes de existir `metrics/today`. */
    val ayerPorHora: List<Double>?,
    /** Ayer hasta esta misma hora: con lo que se compara. null = no se pudo leer. */
    val ayerALaHora: Double?,
    val ayerTodoElDia: Double?,
    val pendientes: PorAtender?,
    /** Ventas menos comisión y reembolsos de hoy; null si el servidor es de antes de calcularlo. */
    val neto: Double? = null,
    val comision: Double? = null,
    val reembolsos: Double? = null,
    /** Hoy por canal (web, app, taquilla, otros), en ese orden; vacío si el servidor no lo manda. */
    val canales: List<CanalDeVenta> = emptyList(),
) {
    val sinVentas: Boolean
        get() = ventasHoy <= 0.0 && ordenesHoy == 0 && hoyPorHora.none { it > 0.0 }
}

/** Lo vendido hoy por un canal: web, app, taquilla u otros (cortesías, API, corporativo…). */
data class CanalDeVenta(val clave: String, val etiqueta: String, val importe: Double, val boletos: Int, val ordenes: Int)

private val CANALES_DE_HOY = listOf("web" to "Web", "app" to "App", "taquilla" to "Taquilla", "other" to "Otros")

/** Los canales con ventas, del que más deja al que menos; vacío si no hay ninguna (no se pinta una barra de ceros). */
internal fun parseCanales(o: JSONObject?): List<CanalDeVenta> {
    o ?: return emptyList()
    return CANALES_DE_HOY.mapNotNull { (clave, etiqueta) ->
        val c = o.optJSONObject(clave) ?: return@mapNotNull null
        CanalDeVenta(clave, etiqueta, c.optDouble("amount", 0.0), c.optInt("tickets"), c.optInt("orders"))
    }.filter { it.importe > 0.0 || it.ordenes > 0 }.sortedByDescending { it.importe }
}

/** Porción de cada canal en el total (0 a 1); suman 1. Sin ventas, lista vacía. */
fun porcionesDeCanales(canales: List<CanalDeVenta>): List<Float> {
    val total = canales.sumOf { it.importe.coerceAtLeast(0.0) }
    if (total <= 0.0) return emptyList()
    return canales.map { (it.importe.coerceAtLeast(0.0) / total).toFloat() }
}

private fun JSONObject.doubles24(nombre: String): List<Double> {
    val a = optJSONArray(nombre) ?: return List(24) { 0.0 }
    return List(24) { i -> a.optDouble(i, 0.0) }
}

internal fun parsePorAtender(o: JSONObject?): PorAtender? {
    o ?: return null
    return PorAtender(
        reembolsos = o.optInt("refundRequests"),
        pagadasSinEmitir = o.optInt("paidNotIssued"),
        disputas = o.optInt("disputes"),
        pagosTrabados = o.optInt("stuckPayments"),
        total = o.optInt("total"),
    )
}

/** `GET metrics/today`. */
internal fun parseTableroHoy(raw: String): TableroHoy {
    val o = JSONObject(raw)
    val hoy = o.getJSONObject("today")
    val ayer = o.optJSONObject("yesterday")
    return TableroHoy(
        horaActual = o.optInt("currentHour").coerceIn(0, 23),
        ventasHoy = hoy.optDouble("amount", 0.0),
        boletosHoy = hoy.optInt("tickets"),
        ordenesHoy = hoy.optInt("orders"),
        ticketPromedio = hoy.optDouble("avgOrder", 0.0),
        hoyPorHora = hoy.optJSONObject("byHour")?.doubles24("amount") ?: List(24) { 0.0 },
        ayerPorHora = ayer?.optJSONObject("byHour")?.doubles24("amount"),
        ayerALaHora = ayer?.let { if (it.has("amountSoFar")) it.optDouble("amountSoFar", 0.0) else null },
        ayerTodoElDia = ayer?.let { if (it.has("amountFullDay")) it.optDouble("amountFullDay", 0.0) else null },
        pendientes = parsePorAtender(o.optJSONObject("pending")),
        neto = if (hoy.has("net") && !hoy.isNull("net")) hoy.optDouble("net", 0.0) else null,
        comision = if (hoy.has("commission") && !hoy.isNull("commission")) hoy.optDouble("commission", 0.0) else null,
        reembolsos = if (hoy.has("refunds") && !hoy.isNull("refunds")) hoy.optDouble("refunds", 0.0) else null,
        canales = parseCanales(hoy.optJSONObject("byChannel")),
    )
}

/** `GET metrics/pending`. */
internal fun parsePendientes(raw: String): PorAtender? = parsePorAtender(JSONObject(raw))

/**
 * El tablero armado con lo que ya leía Hoy cuando el servidor todavía no tiene `metrics/today` (ayer solo a la
 * misma hora, sin curva de ayer ni «por atender»). Así una versión vieja del servidor no deja a Hoy sin cifras.
 */
internal fun tableroDeRespaldo(h: HoyAdmin): TableroHoy = TableroHoy(
    horaActual = h.horaActual,
    ventasHoy = h.ventasHoy,
    boletosHoy = h.boletosHoy,
    ordenesHoy = h.ordenesHoy,
    ticketPromedio = if (h.ordenesHoy > 0) h.ventasHoy / h.ordenesHoy else 0.0,
    hoyPorHora = h.ventasPorHora,
    ayerPorHora = null,
    ayerALaHora = h.ayer?.ventas,
    ayerTodoElDia = null,
    pendientes = null,
)

/** Acumulado hora por hora: la curva que sube. */
fun acumulado(valores: List<Double>): List<Double> {
    var suma = 0.0
    return valores.map { v -> suma += v; suma }
}

enum class SentidoDelta { SUBE, BAJA, IGUAL }

/**
 * El cambio contra ayer a esta misma hora, dicho con honestidad (SISTEMA-V2 §5.8): con 10 órdenes o más va el
 * porcentaje; con menos, un porcentaje engaña («+100 %» sobre dos órdenes) y se dice en pesos. `valor` lleva su signo («+», «−»);
 * la flecha es un ícono aparte (la letra de la marca no trae «▲»).
 */
data class DeltaHoy(val sentido: SentidoDelta, val valor: String, val contexto: String) {
    /** El texto de la píldora: «+$1,500 vs. ayer a esta hora»; sin valor, solo el contexto. */
    val texto: String get() = listOf(valor, contexto).filter { it.isNotBlank() }.joinToString(" ")
}

/** Desde cuántas órdenes un porcentaje ya dice algo. */
const val ORDENES_PARA_PORCENTAJE = 10

fun deltaDeHoy(t: TableroHoy): DeltaHoy? {
    val ayer = t.ayerALaHora ?: return null
    val dif = t.ventasHoy - ayer
    if (t.ventasHoy <= 0.0 && ayer <= 0.0) return null
    // De madrugada «hoy $0» contra un ayer con ventas no es una caída: nadie ha tenido tiempo de vender.
    if (t.ventasHoy <= 0.0 && t.horaActual < 12) return null
    // Sin ventas ayer a esta hora no hay contra qué medir: se dice tal cual, sin una cifra suelta que no se entiende.
    if (ayer <= 0.0) return DeltaHoy(SentidoDelta.SUBE, "", "Ayer a esta hora no había ventas")
    val sentido = when {
        Math.abs(dif) < 0.5 -> SentidoDelta.IGUAL
        dif > 0 -> SentidoDelta.SUBE
        else -> SentidoDelta.BAJA
    }
    if (sentido == SentidoDelta.IGUAL) return DeltaHoy(sentido, "Igual", "que ayer a esta hora")
    val signo = if (dif >= 0) "+" else "−"
    val valor = if (t.ordenesHoy >= ORDENES_PARA_PORCENTAJE) {
        signo + FormatoEquipo.pctTexto(Math.round(Math.abs(dif) / ayer * 100.0).toInt())
    } else {
        signo + FormatoEquipo.pesos(Math.abs(dif))
    }
    return DeltaHoy(sentido, valor, "vs. ayer a esta hora")
}

// ───────────────────────── Alertas y «Por atender» ─────────────────────────

/** Una alerta de `metrics/alerts`. */
data class AlertaOperativa(
    val id: String,
    /** «events» o «inventory». */
    val dominio: String,
    /** «info», «warning» o «critical». */
    val severidad: String,
    val titulo: String,
    val explicacion: String,
    val accion: String,
    val entidadTipo: String,
    val entidadId: String,
    val etiqueta: String,
) {
    val critica: Boolean
        get() = severidad == "critical"
}

internal fun parseAlertas(raw: String): List<AlertaOperativa> {
    val a = JSONObject(raw).optJSONArray("alerts") ?: return emptyList()
    return (0 until a.length()).map { i ->
        val o = a.getJSONObject(i)
        AlertaOperativa(
            id = o.optString("id"),
            dominio = o.optString("domain"),
            severidad = o.optString("severity"),
            titulo = o.optString("title"),
            explicacion = o.optString("explanation"),
            accion = o.optString("suggestedAction"),
            entidadTipo = o.optString("entityType"),
            entidadId = o.optString("entityId"),
            etiqueta = o.optString("entityLabel"),
        )
    }
}

/** A dónde lleva una fila de «Por atender»: siempre a una lista ya filtrada. */
sealed interface DestinoAtencion {
    /** Órdenes con ese estado. */
    data class Ordenes(val estado: String) : DestinoAtencion

    /** La sección «Reembolsos» de Órdenes (solicitudes por aprobar): no es una lista de órdenes con ese estado. */
    data object Reembolsos : DestinoAtencion

    /** Los eventos que van atrasados. */
    data object EventosAtrasados : DestinoAtencion

    /** Un evento en particular. */
    data class Evento(val id: String) : DestinoAtencion

    /** Una orden en particular (cobro repetido): se abre su detalle. */
    data class Orden(val id: String, val folio: String) : DestinoAtencion

    /** Eventos, sin filtro (una zona se agota: se abre la lista de eventos). */
    data object Eventos : DestinoAtencion

    /** «Cajas»: las ventas sin red esperan ahí. */
    data object Cajas : DestinoAtencion

    /** Algo que no se resuelve desde el teléfono. */
    data object Ninguno : DestinoAtencion
}

enum class Gravedad { CRITICA, AVISO }

/** Una fila de «Por atender»: qué pasa, cuántos y a dónde ir. */
data class ItemPorAtender(
    val clave: String,
    val titulo: String,
    val detalle: String?,
    val cantidad: Int,
    val gravedad: Gravedad,
    val destino: DestinoAtencion,
)

/** El id con el que el servidor marca un segundo cobro de la misma orden (`cobro-duplicado:<orden>:<cobro>`). */
internal const val PREFIJO_COBRO_DUPLICADO = "cobro-duplicado:"

/**
 * Lo que alguien del equipo tiene que mover, de lo más urgente a lo menos: dinero en el aire, eventos atrasados y
 * zonas por agotarse. Nada de «todo bien» disfrazado de alerta: sin pendientes, la lista queda vacía.
 */
fun itemsPorAtender(
    pendientes: PorAtender?,
    alertas: List<AlertaOperativa>,
    atrasados: List<RitmoEvento>,
): List<ItemPorAtender> = buildList {
    if (pendientes != null) {
        if (pendientes.pagadasSinEmitir > 0) add(
            ItemPorAtender(
                "sin-emitir",
                cuantosTexto(pendientes.pagadasSinEmitir, "orden cobrada sin boletos", "órdenes cobradas sin boletos"),
                "El dinero entró y no se pudieron emitir: hay que devolverlo.",
                pendientes.pagadasSinEmitir, Gravedad.CRITICA, DestinoAtencion.Ordenes("PENDING_REFUND"),
            ),
        )
        if (pendientes.disputas > 0) add(
            ItemPorAtender(
                "disputas",
                cuantosTexto(pendientes.disputas, "disputa de pago", "disputas de pago"),
                "Se resuelven en el panel de pagos, en la web.",
                pendientes.disputas, Gravedad.CRITICA, DestinoAtencion.Ninguno,
            ),
        )
        if (pendientes.reembolsos > 0) add(
            ItemPorAtender(
                "reembolsos",
                cuantosTexto(pendientes.reembolsos, "reembolso por aprobar", "reembolsos por aprobar"),
                null,
                pendientes.reembolsos, Gravedad.AVISO, DestinoAtencion.Reembolsos,
            ),
        )
        if (pendientes.pagosTrabados > 0) add(
            ItemPorAtender(
                "trabados",
                cuantosTexto(pendientes.pagosTrabados, "pago sin terminar", "pagos sin terminar"),
                "Llevan más de 30 minutos pendientes.",
                pendientes.pagosTrabados, Gravedad.AVISO, DestinoAtencion.Ordenes("PENDING"),
            ),
        )
    }
    if (atrasados.isNotEmpty()) {
        val peor = atrasados.first()
        add(
            ItemPorAtender(
                "atrasados",
                cuantosTexto(atrasados.size, "evento atrasado", "eventos atrasados"),
                "El peor: ${peor.titulo}",
                atrasados.size,
                Gravedad.AVISO,
                DestinoAtencion.EventosAtrasados,
            ),
        )
    }
    // Dinero de más en la tarjeta de alguien: una fila por aviso del servidor, y abre esa orden.
    alertas.filter { it.id.startsWith(PREFIJO_COBRO_DUPLICADO) }.forEach { a ->
        add(
            ItemPorAtender(
                a.id, "Cobro repetido por devolver", a.explicacion.ifBlank { a.etiqueta }, 1,
                Gravedad.CRITICA, DestinoAtencion.Orden(a.entidadId, a.etiqueta),
            ),
        )
    }
    // Las de ritmo ya van en la fila de «eventos atrasados»: aquí solo las de inventario.
    alertas.filter { it.dominio == "inventory" }.take(2).forEach { a ->
        val (titulo, detalle) = textoDeAlertaDeInventario(a)
        add(
            ItemPorAtender(
                a.id, titulo, detalle, 1,
                if (a.critica) Gravedad.CRITICA else Gravedad.AVISO, DestinoAtencion.Eventos,
            ),
        )
    }
}.sortedBy { if (it.gravedad == Gravedad.CRITICA) 0 else 1 }

private val QUEDAN_DE = Regex("""Quedan\s+(\d+)\s+de\s+(\d+)(?:\s+en\s+(.+?))?\.?\s*$""")

/**
 * «Inventario bajo» con 0 por vender no es «bajo»: es agotado (en iOS la alerta decía «Quedan 0 de 40» bajo el título de bajo).
 * El servidor manda el mismo título para todo lo que baja de 10 %; aquí se dice lo que de verdad pasa.
 */
fun textoDeAlertaDeInventario(a: AlertaOperativa): Pair<String, String?> {
    val m = QUEDAN_DE.find(a.explicacion.trim())
    if (m != null && m.groupValues[1] == "0") {
        val zona = a.etiqueta.ifBlank { "una zona" }
        val total = m.groupValues[2]
        val evento = m.groupValues.getOrNull(3).orEmpty().ifBlank { null }
        return "Agotado — $zona" to ("Se vendieron los $total" + (evento?.let { " de $it" } ?: "") + ".")
    }
    return a.titulo to a.explicacion.ifBlank { null }
}

private fun cuantosTexto(n: Int, uno: String, varios: String): String = if (n == 1) "1 $uno" else "${FormatoEquipo.entero(n)} $varios"

// ───────────────────────── Operación de venta (M1) ─────────────────────────

/** `GET admin/events/:id/onsale-ops`. */
data class OperacionVenta(
    val ventaCerrada: Boolean,
    val filaActiva: Boolean,
    val filaPausada: Boolean,
    val enFila: Int,
    val apartados: Int,
    val ordenesUltimos30: Int,
    val boletosUltimos30: Int,
    val ingresoUltimos30: Double,
    /** 0 a 1 de los pagos que se decidieron en los últimos 30 minutos. */
    val pagosAprobados: Double,
)

internal fun parseOperacionVenta(raw: String): OperacionVenta {
    val o = JSONObject(raw)
    val fila = o.optJSONObject("waitingRoom") ?: JSONObject()
    val r = o.optJSONObject("last30Min") ?: JSONObject()
    return OperacionVenta(
        ventaCerrada = o.optBoolean("saleClosed", false),
        filaActiva = fila.optBoolean("enabled", false),
        filaPausada = fila.optBoolean("paused", false),
        enFila = fila.optInt("queueSize"),
        apartados = o.optInt("activeHolds"),
        ordenesUltimos30 = r.optInt("orders"),
        boletosUltimos30 = r.optInt("tickets"),
        ingresoUltimos30 = r.optDouble("revenue", 0.0),
        pagosAprobados = r.optDouble("paymentSuccessRate", 1.0),
    )
}

/** Una de las dos decisiones del tablero de operación. */
enum class AccionVenta { PAUSAR_FILA, REANUDAR_FILA, CERRAR_VENTA, REABRIR_VENTA }

internal fun cuerpoDeAccionVenta(a: AccionVenta): JSONObject = when (a) {
    AccionVenta.PAUSAR_FILA -> JSONObject().put("pauseAdmission", true)
    AccionVenta.REANUDAR_FILA -> JSONObject().put("pauseAdmission", false)
    AccionVenta.CERRAR_VENTA -> JSONObject().put("closeSale", true)
    AccionVenta.REABRIR_VENTA -> JSONObject().put("closeSale", false)
}

/** Lo que se le explica a quien va a confirmar: qué pasa y si se puede deshacer. */
data class TextoDeConfirmacion(val titulo: String, val mensaje: String, val boton: String, val peligro: Boolean)

fun confirmacionDeAccionVenta(a: AccionVenta, evento: String, enFila: Int): TextoDeConfirmacion = when (a) {
    AccionVenta.PAUSAR_FILA -> TextoDeConfirmacion(
        "¿Pausar la fila?",
        "Nadie nuevo pasa de la fila a comprar «$evento» hasta que la reanudes." +
            (if (enFila > 0) " Hay ${FormatoEquipo.entero(enFila)} personas esperando; conservan su lugar." else "") +
            " Quien ya está pagando termina su compra.",
        "Sí, pausar la fila", false,
    )
    AccionVenta.REANUDAR_FILA -> TextoDeConfirmacion(
        "¿Reanudar la fila?", "La gente en espera vuelve a pasar a comprar «$evento».", "Sí, reanudar", false,
    )
    AccionVenta.CERRAR_VENTA -> TextoDeConfirmacion(
        "¿Cerrar la venta?",
        "«$evento» deja de vender boletos en todos los canales hasta que la reabras. Lo ya vendido no cambia.",
        "Sí, cerrar la venta", true,
    )
    AccionVenta.REABRIR_VENTA -> TextoDeConfirmacion(
        "¿Reabrir la venta?", "«$evento» vuelve a vender boletos.", "Sí, reabrir la venta", false,
    )
}

// ───────────────────────── Meta de ventas (M6) ─────────────────────────

/** Metas del evento; null = sin meta en esa cifra. */
data class MetaVentas(val boletos: Int?, val ingreso: Double?) {
    val hayMeta: Boolean
        get() = boletos != null || ingreso != null
}

internal fun parseMetaVentas(raw: String): MetaVentas {
    val g = JSONObject(raw).optJSONObject("goal") ?: return MetaVentas(null, null)
    fun numero(k: String): Double? = if (g.has(k) && !g.isNull(k)) g.optDouble(k).takeIf { !it.isNaN() } else null
    return MetaVentas(numero("ticketsTarget")?.toInt(), numero("revenueTarget"))
}

/** El cuerpo del PATCH: lo que se deja vacío se manda `null` (quita esa meta). */
internal fun cuerpoDeMeta(boletos: Int?, ingreso: Double?): JSONObject = JSONObject()
    .put("tickets", boletos ?: JSONObject.NULL)
    .put("revenue", ingreso ?: JSONObject.NULL)

/** Avance de una meta, 0 a 1 (sin tope hacia arriba para decir «pasaste la meta» con el 1.0 como piso). */
fun avanceDeMeta(actual: Double, meta: Double?): Float? =
    if (meta == null || meta <= 0.0) null else (actual / meta).toFloat().coerceIn(0f, 1f)

/** Lee lo que se escribe en un campo de meta: vacío = sin meta, algo que no es número = null con error. */
fun leerNumeroDeMeta(texto: String): Result<Double?> {
    val limpio = texto.trim().replace(",", "").replace("$", "").replace(" ", "")
    if (limpio.isEmpty()) return Result.success(null)
    val n = limpio.toDoubleOrNull() ?: return Result.failure(IllegalArgumentException("Escribe solo números."))
    if (n < 0.0) return Result.failure(IllegalArgumentException("La meta no puede ser negativa."))
    return Result.success(n)
}

// ───────────────────────── Lista de espera (M11) ─────────────────────────

data class EsperaStats(val total: Int, val esperando: Int, val avisados: Int, val compraron: Int)

internal fun parseEsperaStats(raw: String): EsperaStats {
    val o = JSONObject(raw)
    val g = o.optJSONArray("byStatus") ?: JSONArray()
    var esperando = 0
    var avisados = 0
    var compraron = 0
    for (i in 0 until g.length()) {
        val f = g.getJSONObject(i)
        val n = f.optInt("_count")
        when (f.optString("status")) {
            "PENDING" -> esperando += n
            "NOTIFIED" -> avisados += n
            "CONVERTED" -> compraron += n
        }
    }
    return EsperaStats(o.optInt("total"), esperando, avisados, compraron)
}

/** `{notified, total}` de `POST waitlist/event/:id/notify`: cuántas personas recibieron el aviso. */
internal fun parseAvisoDeEspera(raw: String): Int = JSONObject(raw).optInt("notified")

// ───────────────────────── Cupones (M2) ─────────────────────────

enum class EstadoCupon(val etiqueta: String) {
    BORRADOR("Sin publicar"),
    ACTIVO("Activo"),
    PAUSADO("Pausado"),
    TERMINADO("Terminado"),
}

/** Una campaña de descuento del evento. */
data class Cupon(
    val id: String,
    val nombre: String,
    val tipo: String,
    val estado: EstadoCupon,
    val empieza: String?,
    val termina: String?,
    val usosMaximos: Int,
    val usados: Int,
    val porPersona: Int,
    val porcentaje: Boolean,
    val valor: Double,
    val codigos: List<String>,
) {
    /** El código que escribe el comprador: el de la promoción (`CAMP-` y el final del id) o, en preventa, los de la lista. */
    val codigo: String?
        get() = when (tipo) {
            "early_bird" -> "CAMP-" + id.takeLast(10).uppercase()
            else -> null
        }

    val descuento: String
        get() = if (porcentaje) "${valor.toInt()} %" else FormatoEquipo.pesos(valor)

    /** Los códigos de una preventa, uno por renglón, para abrirlos en una hoja de cálculo o pegarlos en un correo. */
    val csvDeCodigos: String get() = (listOf("codigo") + codigos.map { filaCsv(it) }).joinToString("\n") + "\n"

    val usosRestantes: Int
        get() = (usosMaximos - usados).coerceAtLeast(0)

    val avance: Float
        get() = if (usosMaximos <= 0) 0f else (usados.toFloat() / usosMaximos).coerceIn(0f, 1f)

    /** ¿Se puede pausar? Solo si está corriendo. */
    val sePuedePausar: Boolean
        get() = estado == EstadoCupon.ACTIVO

    /** ¿Se puede reanudar o publicar? */
    val sePuedeActivar: Boolean
        get() = estado == EstadoCupon.PAUSADO || estado == EstadoCupon.BORRADOR

    /**
     * ¿Se puede cambiar (`PATCH campaigns/:id`, API 4052255e)? Uno terminado no; los puntos de lealtad tampoco desde aquí: su descuento
     * no son pesos ni por ciento y se arma en el panel.
     */
    val sePuedeEditar: Boolean
        get() = estado != EstadoCupon.TERMINADO && tipo != "loyalty"

    /** Sin usos no hay nada que perder: el servidor solo deja borrar uno que nadie ha usado (si lo han usado, se termina). */
    val sePuedeBorrar: Boolean
        get() = usados == 0
}

/** Dónde está un cupón respecto de sus fechas: el código solo vale activo y dentro de ellas (API 4052255e). */
enum class VigenciaDeCupon(val etiqueta: String) {
    VIGENTE("Vigente"),
    PENDIENTE("Aún no empieza"),
    VENCIDO("Ya venció"),
    SIN_FECHAS(""),
}

fun vigenciaDeCupon(c: Cupon, ahoraMs: Long): VigenciaDeCupon {
    val ini = FormatoEquipo.parseInstante(c.empieza)
    val fin = FormatoEquipo.parseInstante(c.termina)
    return when {
        ini == null && fin == null -> VigenciaDeCupon.SIN_FECHAS
        ini != null && ahoraMs < ini -> VigenciaDeCupon.PENDIENTE
        fin != null && ahoraMs > fin -> VigenciaDeCupon.VENCIDO
        else -> VigenciaDeCupon.VIGENTE
    }
}

fun etiquetaTipoDeCupon(tipo: String): String = when (tipo) {
    "early_bird" -> "Cupón con código"
    "presale" -> "Preventa con códigos únicos"
    "loyalty" -> "Puntos de lealtad"
    else -> "Campaña"
}

internal fun parseCupones(raw: String): List<Cupon> {
    val a = JSONArray(raw)
    return (0 until a.length()).map { i ->
        val o = a.getJSONObject(i)
        val codigos = o.optJSONArray("codes")?.let { c -> (0 until c.length()).map { c.optString(it) } }.orEmpty()
        Cupon(
            id = o.optString("id"),
            nombre = o.optString("name"),
            tipo = o.optString("type"),
            estado = when (o.optString("status")) {
                "ACTIVE" -> EstadoCupon.ACTIVO
                "PAUSED" -> EstadoCupon.PAUSADO
                "ENDED" -> EstadoCupon.TERMINADO
                else -> EstadoCupon.BORRADOR
            },
            empieza = o.optString("startsAt").takeIf { it.isNotBlank() },
            termina = o.optString("endsAt").takeIf { it.isNotBlank() },
            usosMaximos = o.optInt("allocation"),
            usados = o.optInt("redeemed"),
            porPersona = o.optInt("quantityPerUser", 1),
            porcentaje = o.optString("discountType") == "percentage",
            valor = o.optDouble("discountValue", 0.0),
            codigos = codigos,
        )
    }
}

/** Lo que se escribe para crear un cupón. */
data class FormaDeCupon(
    val nombre: String,
    val porcentaje: Boolean,
    val valor: String,
    val usos: String,
    val porPersona: String,
    /** Días de vigencia desde hoy. */
    val dias: Int,
)

/** Errores por campo; vacío = se puede mandar. */
fun validarCupon(f: FormaDeCupon): Map<String, String> = buildMap {
    if (f.nombre.isBlank()) put("nombre", "Ponle un nombre al cupón.")
    val v = f.valor.trim().toDoubleOrNull()
    if (v == null || v <= 0.0) put("valor", "Escribe cuánto descuenta.")
    else if (f.porcentaje && v > 100.0) put("valor", "Un porcentaje no pasa de 100.")
    val u = f.usos.trim().toIntOrNull()
    if (u == null || u < 1 || u > 100) put("usos", "Entre 1 y 100 usos.")
    val p = f.porPersona.trim().toIntOrNull()
    if (p == null || p < 1) put("porPersona", "Al menos 1 boleto por persona.")
}

internal fun cuerpoDeCupon(f: FormaDeCupon, ahoraMs: Long): JSONObject = JSONObject()
    .put("name", f.nombre.trim())
    .put("type", "early_bird")
    .put("startsAt", FormatoEquipo.isoUtc(ahoraMs))
    .put("endsAt", FormatoEquipo.isoUtc(ahoraMs + f.dias.coerceAtLeast(1) * 86_400_000L))
    .put("allocation", f.usos.trim().toInt())
    .put("quantityPerUser", f.porPersona.trim().toInt())
    .put("discountType", if (f.porcentaje) "percentage" else "fixed")
    .put("discountValue", f.valor.trim().toDouble())

/** Lo que se escribe para cambiar un cupón. Las fechas son «AAAA-MM-DDTHH:mm» en la hora de México. */
data class FormaDeEdicionDeCupon(
    val nombre: String,
    val porcentaje: Boolean,
    val valor: String,
    val usos: String,
    val porPersona: String,
    val empieza: String,
    val termina: String,
)

fun formaDeEdicionDeCupon(c: Cupon, zona: String? = null) = FormaDeEdicionDeCupon(
    nombre = c.nombre,
    porcentaje = c.porcentaje,
    valor = quitarCeros(c.valor),
    usos = c.usosMaximos.toString(),
    porPersona = c.porPersona.toString(),
    empieza = FechaLocal.deIsoUtc(c.empieza, zona).orEmpty(),
    termina = FechaLocal.deIsoUtc(c.termina, zona).orEmpty(),
)

/** Los mismos límites de crear, más: el cupo no baja de lo ya usado y el fin va después del inicio. */
fun validarEdicionDeCupon(f: FormaDeEdicionDeCupon, c: Cupon): Map<String, String> = buildMap {
    putAll(validarCupon(FormaDeCupon(f.nombre, f.porcentaje, f.valor, f.usos, f.porPersona, 7)))
    val u = f.usos.trim().toIntOrNull()
    if (u != null && u in 1..100 && u < c.usados) put("usos", "Ya se usó ${c.usados} ${if (c.usados == 1) "vez" else "veces"}: no puede quedar abajo.")
    val ini = FechaLocal.partes(f.empieza)
    val fin = FechaLocal.partes(f.termina)
    if (ini == null) put("empieza", "Elige cuándo empieza.")
    if (fin == null) put("termina", "Elige cuándo termina.")
    if (ini != null && fin != null && f.termina <= f.empieza) put("termina", "Tiene que terminar después de empezar.")
}

/** `PATCH campaigns/:id`: solo lo que cambió. null = nada que mandar. */
fun cuerpoDeEdicionDeCupon(c: Cupon, f: FormaDeEdicionDeCupon, zona: String? = null): JSONObject? {
    val cuerpo = JSONObject()
    if (f.nombre.trim() != c.nombre) cuerpo.put("name", f.nombre.trim())
    if (f.porcentaje != c.porcentaje) cuerpo.put("discountType", if (f.porcentaje) "percentage" else "fixed")
    val v = f.valor.trim().toDoubleOrNull()
    if (v != null && (v != c.valor || f.porcentaje != c.porcentaje)) cuerpo.put("discountValue", v)
    val u = f.usos.trim().toIntOrNull()
    if (u != null && u != c.usosMaximos) cuerpo.put("allocation", u)
    val p = f.porPersona.trim().toIntOrNull()
    if (p != null && p != c.porPersona) cuerpo.put("quantityPerUser", p)
    val ini = FechaLocal.aIsoUtc(f.empieza, zona)
    val fin = FechaLocal.aIsoUtc(f.termina, zona)
    val iniAntes = FechaLocal.aIsoUtc(FechaLocal.deIsoUtc(c.empieza, zona), zona)
    val finAntes = FechaLocal.aIsoUtc(FechaLocal.deIsoUtc(c.termina, zona), zona)
    if (ini != null && ini != iniAntes) cuerpo.put("startsAt", ini)
    if (fin != null && fin != finAntes) cuerpo.put("endsAt", fin)
    return cuerpo.takeIf { it.length() > 0 }
}

// ───────────────────────── Equipo (M9) ─────────────────────────

data class MiembroEquipo(
    val id: String,
    val nombre: String,
    val correo: String,
    val rol: String,
    val activo: Boolean,
    val ultimoAcceso: String?,
)

data class InvitacionEquipo(val id: String, val correo: String, val rol: String, val vence: String?, val aceptada: Boolean)

/** El rol en palabras de quien lo lee. */
fun etiquetaRolDeEquipo(rol: String): String = when (rol.uppercase()) {
    "SUPER_ADMIN" -> "Súper administrador"
    "ADMIN" -> "Administrador"
    "PROMOTER" -> "Promotor"
    "VENUE_MANAGER" -> "Gerente de recinto"
    "TAQUILLA" -> "Taquilla"
    "TAQUILLA_SUPERVISOR" -> "Supervisor de taquilla"
    "TAQUILLA_ADMIN" -> "Administrador de taquilla"
    "SUPPORT" -> "Soporte"
    "AFFILIATE" -> "Afiliado"
    "SCANNER" -> "Puerta"
    "FINANCE" -> "Finanzas"
    "MARKETING" -> "Mercadotecnia"
    "AUDITOR" -> "Auditoría"
    "ARTIST" -> "Artista"
    "CUSTOMER" -> "Comprador"
    else -> rol
}

/** Los roles que se pueden invitar desde el teléfono, el más común primero. */
val ROLES_QUE_SE_INVITAN: List<String> = listOf("TAQUILLA", "SCANNER", "PROMOTER", "VENUE_MANAGER", "ADMIN")

/** Rango de cada rol: el mismo orden que usa el API para decidir quién concede o cambia qué (`team-role.ts`). */
private val RANGO_DE_ROL = mapOf(
    "CUSTOMER" to 0, "AFFILIATE" to 1, "SCANNER" to 1, "TAQUILLA" to 2, "ARTIST" to 2, "SUPPORT" to 2,
    "TAQUILLA_SUPERVISOR" to 3, "TAQUILLA_ADMIN" to 3, "MARKETING" to 3, "AUDITOR" to 3, "VENUE_MANAGER" to 3,
    "FINANCE" to 4, "PROMOTER" to 4, "ADMIN" to 5, "SUPER_ADMIN" to 6,
)

fun rangoDeRol(rol: String?): Int = RANGO_DE_ROL[rol?.uppercase()] ?: 0

/**
 * Quién ve el equipo: lo mismo que `GET organizations/:id/team` (ADMIN, SUPER_ADMIN, PROMOTER y VENUE_MANAGER). Finanzas,
 * Mercadotecnia, Soporte y Auditoría entran a la app de administración pero ahí el API les da 403: la fila no se ofrece.
 */
fun puedeVerEquipo(rol: String?): Boolean = rol?.uppercase() in setOf("ADMIN", "SUPER_ADMIN", "VENUE_MANAGER")

/**
 * Quién invita, da de alta o de baja: lo mismo que `POST` y `PATCH organizations/:id/team` (sin el gerente de recinto, que
 * solo mira). El promotor no entra: `roles.guard.ts` le niega toda ruta fuera de su portal. A quien solo mira no se le ofrece «Invitar», ni «Dar de baja», ni cancelar invitaciones.
 */
fun puedeGestionarEquipo(rol: String?): Boolean = rol?.uppercase() in setOf("ADMIN", "SUPER_ADMIN")

const val EQUIPO_SOLO_LECTURA = "Tu rol puede ver al equipo, pero solo quien administra la organización invita o da de baja."

/** Nadie concede un rol por encima del suyo (el API lo rechaza igual): no se ofrece. */
fun rolesQueSePuedenInvitar(rolDeQuienInvita: String?): List<String> =
    if (rolDeQuienInvita?.uppercase() == "SUPER_ADMIN") ROLES_QUE_SE_INVITAN
    else ROLES_QUE_SE_INVITAN.filter { rangoDeRol(it) <= rangoDeRol(rolDeQuienInvita) }

/**
 * Por qué NO se puede dar de baja (o de alta) a esa persona; null si se puede. Las mismas reglas que el API: nadie se
 * desactiva a sí mismo, solo un súper administrador toca a otro y nadie modifica a alguien de su rango o más alto.
 */
fun motivoSinCambiarMiembro(rolActor: String?, idActor: String?, m: MiembroEquipo): String? {
    if (idActor != null && idActor == m.id) return "No puedes dar de baja tu propia cuenta."
    if (rolActor?.uppercase() == "SUPER_ADMIN") return null
    if (m.rol.uppercase() == "SUPER_ADMIN") return "Solo un súper administrador modifica a otro."
    if (rangoDeRol(m.rol) >= rangoDeRol(rolActor)) return "No puedes modificar a alguien de tu mismo rango o superior."
    return null
}

internal fun parseEquipo(raw: String): List<MiembroEquipo> {
    val a = JSONArray(raw)
    return (0 until a.length()).map { i ->
        val o = a.getJSONObject(i)
        val nombre = listOf(o.optString("firstName"), o.optString("lastName")).filter { it.isNotBlank() }.joinToString(" ")
        MiembroEquipo(
            id = o.optString("id"),
            nombre = nombre.ifBlank { o.optString("email") },
            correo = o.optString("email"),
            rol = o.optString("role"),
            activo = o.optBoolean("active", true),
            ultimoAcceso = o.optString("lastLogin").takeIf { it.isNotBlank() && it != "null" },
        )
    }
}

internal fun parseInvitaciones(raw: String): List<InvitacionEquipo> {
    val tope = raw.trimStart()
    val a = if (tope.startsWith("[")) JSONArray(raw) else (JSONObject(raw).optJSONArray("data") ?: JSONArray())
    return (0 until a.length()).map { i ->
        val o = a.getJSONObject(i)
        InvitacionEquipo(
            id = o.optString("id"),
            correo = o.optString("email"),
            rol = o.optString("role"),
            vence = o.optString("expiresAt").takeIf { it.isNotBlank() && it != "null" },
            aceptada = o.has("acceptedAt") && !o.isNull("acceptedAt"),
        )
    }
}

internal fun cuerpoDeInvitacion(organizacion: String, correo: String, rol: String): JSONObject = JSONObject()
    .put("organizationId", organizacion)
    .put("email", correo.trim().lowercase())
    .put("role", rol)

/** Un correo con forma de correo para invitar al equipo; el API valida el resto. (Con nombre propio: `correoValido` ya existe en Taquilla.) */
fun correoDeInvitacionValido(texto: String): Boolean = Regex("^[^@\\s]+@[^@\\s]+\\.[^@\\s]{2,}$").matches(texto.trim())

// ───────────────────────── Estado de cuenta (M5) ─────────────────────────

data class RenglonCuenta(val clave: String, val etiqueta: String, val importe: Double, val iva: Double, val cantidad: Int?, val informativo: Boolean, val detalle: String?)

data class ZonaCuenta(val zona: String, val canal: String, val boletos: Int, val importe: Double)

/** `GET promoter/events/:id/statement`. */
data class EstadoDeCuenta(
    val evento: String,
    val bruto: Double,
    val neto: Double,
    val boletosVendidos: Int,
    val cortesias: Int,
    val reserva: Double,
    val reservaSeLibera: String?,
    val zonas: List<ZonaCuenta>,
    val renglones: List<RenglonCuenta>,
) {
    /** Los renglones que suman o restan al neto (sin los informativos). */
    val queSuman: List<RenglonCuenta>
        get() = renglones.filter { !it.informativo }
}

internal fun parseEstadoDeCuenta(raw: String): EstadoDeCuenta {
    val o = JSONObject(raw)
    val zs = o.optJSONArray("zones") ?: JSONArray()
    val rs = o.optJSONArray("rows") ?: JSONArray()
    val reserva = o.optJSONObject("reserve")
    return EstadoDeCuenta(
        evento = o.optString("eventTitle"),
        bruto = o.optDouble("gross", 0.0),
        neto = o.optDouble("net", 0.0),
        boletosVendidos = o.optInt("ticketsSold"),
        cortesias = o.optInt("courtesies"),
        reserva = reserva?.optDouble("amount", 0.0) ?: 0.0,
        reservaSeLibera = reserva?.optString("releaseAt")?.takeIf { it.isNotBlank() },
        zonas = (0 until zs.length()).map { i ->
            val z = zs.getJSONObject(i)
            ZonaCuenta(z.optString("zone"), z.optString("channel"), z.optInt("tickets"), z.optDouble("amount", 0.0))
        },
        renglones = (0 until rs.length()).map { i ->
            val r = rs.getJSONObject(i)
            RenglonCuenta(
                clave = r.optString("key"),
                etiqueta = r.optString("label"),
                importe = r.optDouble("amount", 0.0),
                iva = r.optDouble("vat", 0.0),
                cantidad = if (r.has("count") && !r.isNull("count")) r.optInt("count") else null,
                informativo = r.optBoolean("info", false),
                detalle = r.optString("detail").takeIf { it.isNotBlank() },
            )
        },
    )
}

/** Nombre del archivo del estado de cuenta: «estado-de-cuenta-funcion-de-hoy-2026-12-20.csv». */
fun nombreArchivoEstadoDeCuenta(titulo: String?, ahora: Long): String =
    nombreArchivoVentas(titulo, ahora).replaceFirst("ventas-", "estado-de-cuenta-")

/** Nombre del archivo de la analítica del evento. */
fun nombreArchivoAnalitica(titulo: String?, ahora: Long): String =
    nombreArchivoVentas(titulo, ahora).replaceFirst("ventas-", "analitica-")

// ───────────────────────── «Avísame cuando abra la venta» (ola 4) ─────────────────────────

/** `GET admin/events/:id/sale-alerts`: cuántas personas esperan y si el correo está encendido. */
data class AvisosDeVenta(val esperan: Int, val envioActivo: Boolean)

internal fun parseAvisosDeVenta(raw: String): AvisosDeVenta {
    val o = JSONObject(raw)
    return AvisosDeVenta(o.optInt("waiting"), o.optBoolean("sendingEnabled", false))
}

/** Por qué un aviso no salió. */
enum class MotivoSinAviso { VENTA_CERRADA, ENVIO_APAGADO, VISTA_PREVIA }

/** `POST admin/events/:id/sale-alerts/notify`: lo que pasó (o lo que pasaría, en vista previa). */
data class ResultadoAvisoDeVenta(
    val enviado: Boolean,
    val motivo: MotivoSinAviso?,
    val entregados: Int,
    val esperan: Int,
    /** Los que tienen correo real y cuenta activa: a ellos sí llegaría. */
    val alcanzables: Int,
)

internal fun parseResultadoAvisoDeVenta(raw: String): ResultadoAvisoDeVenta {
    val o = JSONObject(raw)
    return ResultadoAvisoDeVenta(
        enviado = o.optBoolean("sent", false),
        motivo = when (o.optString("reason")) {
            "SALE_NOT_OPEN" -> MotivoSinAviso.VENTA_CERRADA
            "SENDING_DISABLED" -> MotivoSinAviso.ENVIO_APAGADO
            "PREVIEW" -> MotivoSinAviso.VISTA_PREVIA
            else -> null
        },
        entregados = o.optInt("delivered"),
        esperan = o.optInt("waiting"),
        alcanzables = o.optInt("reachable"),
    )
}

/** «12 esperan que abra la venta» / «1 espera…» / null si nadie. */
fun fraseDeEspera(n: Int): String? = when {
    n <= 0 -> null
    n == 1 -> "1 persona espera que abra la venta"
    else -> "${FormatoEquipo.entero(n)} personas esperan que abra la venta"
}

/** Lo que se le dice a quien toca «Avisar»: qué pasó, sin esconder que el correo está apagado. */
fun mensajeDeAvisoDeVenta(r: ResultadoAvisoDeVenta): String = when {
    r.enviado -> "Aviso enviado a ${FormatoEquipo.entero(r.entregados)} ${if (r.entregados == 1) "persona" else "personas"}."
    r.motivo == MotivoSinAviso.VENTA_CERRADA -> "La venta todavía no está abierta: abre la venta y vuelve a intentar."
    r.motivo == MotivoSinAviso.ENVIO_APAGADO ->
        "El envío de correos está apagado: no salió ningún aviso. Llegarían a ${FormatoEquipo.entero(r.alcanzables)} de ${FormatoEquipo.entero(r.esperan)}."
    else -> "Vista previa: el aviso llegaría a ${FormatoEquipo.entero(r.alcanzables)} de ${FormatoEquipo.entero(r.esperan)} personas. Todavía no sale nada."
}

// ───────────────────────── Cancelar una orden (M7) ─────────────────────────

/** Quién puede cancelar una orden (los mismos roles del API). */
val ROLES_QUE_CANCELAN = setOf("ADMIN", "SUPER_ADMIN", "PROMOTER", "TAQUILLA_SUPERVISOR")

/**
 * Solo una orden que no cobró se cancela: pendiente de pago o con pago fallido. Una cobrada se reembolsa (el API la
 * rechaza con «Use refund»), y una cancelada o reembolsada ya no tiene nada que cancelar.
 */
fun puedeCancelarOrden(rol: String?, estado: String): Boolean =
    rol?.uppercase() in ROLES_QUE_CANCELAN && (estado == "PENDING" || estado == "FAILED")

fun confirmacionDeCancelarOrden(folio: String, estado: String): TextoDeConfirmacion = TextoDeConfirmacion(
    titulo = "¿Cancelar la orden $folio?",
    mensaje = (if (estado == "PENDING") "No se cobró: el comprador no pagó." else "El pago falló y no se cobró nada.") +
        " Los lugares que tenía apartados se liberan para otros compradores. La orden queda cancelada y no se puede reabrir: " +
        "si la persona quiere comprar, tendrá que hacer otra orden.",
    boton = "Sí, cancelar la orden",
    peligro = true,
)

/** `{id, publicId, status, holdsReleased}` de `POST admin/orders/:id/cancel`: cuántos lugares apartados se liberaron. */
internal fun parseCancelacion(raw: String): Int = JSONObject(raw).optInt("holdsReleased")

/** Lo que se le dice a quien canceló: la orden y, si los hubo, cuántos lugares volvieron a venta. */
fun mensajeDeOrdenCancelada(lugaresLiberados: Int): String = when {
    lugaresLiberados <= 0 -> "Orden cancelada."
    lugaresLiberados == 1 -> "Orden cancelada. Se liberó 1 lugar."
    else -> "Orden cancelada. Se liberaron $lugaresLiberados lugares."
}

/** `emailed` de `POST auth/invitations`: true solo si el servidor mandó el correo (viene apagado por omisión). */
internal fun parseInvitacionEnviada(raw: String): Boolean =
    runCatching { JSONObject(raw).optBoolean("emailed", false) }.getOrDefault(false)

/** El resultado de invitar, sin prometer un correo que no salió. */
fun mensajeDeInvitacion(correo: String, rol: String, correoEnviado: Boolean): String {
    val comoQue = etiquetaRolDeEquipo(rol).lowercase()
    return if (correoEnviado) {
        "Invitación enviada a $correo. Entra como $comoQue cuando cree su cuenta con ese correo."
    } else {
        "Invitación guardada para $correo, pero el correo no salió: avísale tú. Entra como $comoQue cuando cree su cuenta con ese correo."
    }
}
