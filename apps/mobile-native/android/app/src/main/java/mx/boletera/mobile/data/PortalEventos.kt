package mx.boletera.mobile.data

import org.json.JSONArray
import org.json.JSONObject

/*
 * Forma de lo que responde el portal del promotor (`apps/api/src/modules/promoter-portal`).
 * Lo leen igual el admin (con el bloque `internal`) y el promotor (sin él), así que vive aquí
 * una sola vez. Solo se parsea lo que el servicio realmente manda.
 */

/** Un evento de `GET /promoter/events`. */
data class EventoLista(
    val id: String,
    val titulo: String,
    val estado: String,
    val empieza: String?,
    val sede: String?,
    val ciudad: String?,
    val capacidad: Int,
    val vendidos: Int,
    /** Foto del evento (la misma que la cartelera); null si no tiene. */
    val imagen: String? = null,
    /** Zona horaria del evento (`timezone`; si no, `venue.timezone`): su hora se dice en la de su recinto. Null = México. */
    val zona: String? = null,
) {
    /** 0 a 1, para la barra de avance. */
    val avance: Float
        get() = if (capacidad <= 0) 0f else (vendidos.toFloat() / capacidad).coerceIn(0f, 1f)

    val porcentaje: Int
        get() = FormatoEquipo.porcentaje(vendidos, capacidad)

    /** Ya pasó o se canceló: no cuenta como «próximo». */
    val terminado: Boolean
        get() = estado == "COMPLETED" || estado == "CANCELLED"

    /** «Auditorio Nacional · CDMX». */
    val lugar: String
        get() = listOfNotNull(sede, ciudad).filter { it.isNotBlank() }.joinToString(" · ")
}

data class ZonaResumen(
    val id: String,
    val nombre: String,
    val precio: Double,
    val capacidad: Int,
    val vendidos: Int,
    val retenidos: Int,
    val disponibles: Int,
    val ingreso: Double,
) {
    val avance: Float
        get() = if (capacidad <= 0) 0f else (vendidos.toFloat() / capacidad).coerceIn(0f, 1f)

    val porcentaje: Int
        get() = FormatoEquipo.porcentaje(vendidos, capacidad)

    /** «Cielo 302» y «Cielo 313» son del grupo «Cielo»: se quita el número o la clave final. */
    val grupo: String
        get() = grupoDeZona(nombre)
}

private val CLAVE_FINAL = Regex("""\s+[A-Za-z]?\d+[A-Za-z]?$""")

/** El nombre de la zona sin su número de sección («Platino 108» → «Platino»); sin número se queda igual. */
internal fun grupoDeZona(nombre: String): String {
    val limpio = nombre.trim().replace(CLAVE_FINAL, "").trim()
    return limpio.ifBlank { nombre.trim() }
}

/** Ventas de un día (día de México, «2026-12-12»). */
data class DiaVenta(val dia: String, val ordenes: Int, val boletos: Int, val ingreso: Double)

/** Boletos e importe vendidos en una hora de México (una fila de `hourly.rows` del resumen del promotor). */
data class HoraVenta(val dia: String, val hora: Int, val boletos: Int, val ingreso: Double)

/**
 * Las ventas por hora de México de hoy y los 7 días anteriores (`hourly` del resumen, 21-12-2026). `hoy` y `horaActual` son los del
 * servidor en hora de México: la curva no depende de la zona del teléfono. Solo trae las horas con venta.
 */
data class VentasPorHora(val hoy: String, val horaActual: Int, val filas: List<HoraVenta>)

/**
 * La puerta de un día (día de México, «2026-12-12»): cuántos entraron y cuántos salieron (`door` del resumen).
 * Solo lecturas válidas; el reingreso cuenta como entrada. «Adentro» es lo que queda: nunca baja de cero.
 */
data class DiaPuerta(val dia: String, val entradas: Int, val salidas: Int) {
    val adentro: Int
        get() = (entradas - salidas).coerceAtLeast(0)
}

data class TotalesEvento(
    val capacidad: Int,
    val vendidos: Int,
    val retenidos: Int,
    val disponibles: Int,
    val ordenes: Int,
    /** Subtotal de órdenes pagadas menos descuentos: lo que es de los boletos. */
    val ingresoBoletos: Double,
    /** Lo vendido a precio de lista, incluida la taquilla. */
    val valorVendido: Double,
    /** Boletos escaneados en la puerta. */
    val adentro: Int,
    val adentroUltimaHora: Int,
) {
    val porcentajeVendido: Int
        get() = FormatoEquipo.porcentaje(vendidos, capacidad)
}

/** Lo que solo ve el equipo de la boletera (el API no lo manda al promotor). */
data class InternoEvento(
    val cobrado: Double,
    val cargosPorServicio: Double,
    val comision: Double,
    val impuestos: Double,
    val descuentos: Double,
    val ingresoBoletos: Double,
    val margenNuestro: Double,
    val netoPromotor: Double,
)

data class ResumenEvento(
    val id: String,
    val titulo: String,
    val slug: String?,
    val estado: String,
    val empieza: String?,
    val sede: String?,
    val ciudad: String?,
    val imagen: String?,
    val totales: TotalesEvento,
    val zonas: List<ZonaResumen>,
    val dias: List<DiaVenta>,
    val interno: InternoEvento?,
    /** Entradas y salidas por día; vacío si no hubo lecturas (o si el API es de antes de que existiera). */
    val puerta: List<DiaPuerta> = emptyList(),
    /** Ventas por hora para «Ritmo de venta»; null si el API es de antes de que existiera (la app se queda como siempre). */
    val porHora: VentasPorHora? = null,
    /** Zona horaria del evento (`event.timezone`; si no, `venue.timezone`): su hora se dice en la de su recinto. Null = México. */
    val zona: String? = null,
) {
    val lugar: String
        get() = listOfNotNull(sede, ciudad).filter { it.isNotBlank() }.joinToString(" · ")
}

/** Texto del estado del evento, en palabras de la operación. */
fun etiquetaEstadoEvento(estado: String): String = when (estado) {
    "DRAFT" -> "Borrador"
    "SCHEDULED" -> "En venta"
    "LIVE" -> "En vivo"
    "COMPLETED" -> "Terminado"
    "CANCELLED" -> "Cancelado"
    "RESCHEDULED" -> "Reprogramado"
    else -> "Sin estado"
}

/** `GET /promoter/events` (hasta 200, por fecha) o `GET /admin/events` (todos; su aforo es `totalCapacity` y sus ventas, `soldQuantity`). */
internal fun parseEventos(raw: String): List<EventoLista> {
    val arr = JSONArray(raw)
    return (0 until arr.length()).map { i ->
        val o = arr.getJSONObject(i)
        val venue = o.optJSONObject("venue")
        EventoLista(
            id = o.getString("id"),
            titulo = o.optString("title"),
            estado = o.optString("status"),
            empieza = o.optStringOrNull("startsAt"),
            sede = venue?.optStringOrNull("name"),
            ciudad = venue?.optStringOrNull("city"),
            capacidad = o.optInt("capacity", o.optInt("totalCapacity", 0)),
            vendidos = o.optInt("sold", o.optInt("soldQuantity", 0)),
            imagen = o.optStringOrNull("image"),
            zona = o.optStringOrNull("timezone") ?: venue?.optStringOrNull("timezone"),
        )
    }
}

/** `GET /promoter/events/:id/summary`. `internal` solo viene para el equipo, nunca para el promotor. */
internal fun parseResumen(raw: String): ResumenEvento {
    val o = JSONObject(raw)
    val ev = o.getJSONObject("event")
    val venue = ev.optJSONObject("venue")
    val t = o.getJSONObject("totals")
    val zonasArr = o.optJSONArray("zones") ?: JSONArray()
    val diasArr = o.optJSONArray("daily") ?: JSONArray()
    val interno = o.optJSONObject("internal")
    return ResumenEvento(
        id = ev.getString("id"),
        titulo = ev.optString("title"),
        slug = ev.optStringOrNull("slug"),
        estado = ev.optString("status"),
        empieza = ev.optStringOrNull("startsAt"),
        sede = venue?.optStringOrNull("name"),
        ciudad = venue?.optStringOrNull("city"),
        imagen = ev.optStringOrNull("image"),
        totales = TotalesEvento(
            capacidad = t.optInt("capacity"),
            vendidos = t.optInt("sold"),
            retenidos = t.optInt("held"),
            disponibles = t.optInt("available"),
            ordenes = t.optInt("orders"),
            ingresoBoletos = t.optDouble("ticketRevenue", 0.0),
            valorVendido = t.optDouble("soldValue", 0.0),
            adentro = t.optInt("checkedIn"),
            adentroUltimaHora = t.optInt("checkedInLastHour"),
        ),
        zonas = (0 until zonasArr.length()).map { i ->
            val z = zonasArr.getJSONObject(i)
            ZonaResumen(
                id = z.optString("offerId"),
                nombre = z.optString("name"),
                precio = z.optDouble("price", 0.0),
                capacidad = z.optInt("capacity"),
                vendidos = z.optInt("sold"),
                retenidos = z.optInt("held"),
                disponibles = z.optInt("available"),
                ingreso = z.optDouble("revenue", 0.0),
            )
        },
        dias = (0 until diasArr.length()).map { i ->
            val d = diasArr.getJSONObject(i)
            DiaVenta(
                dia = d.optString("day"),
                ordenes = d.optInt("orders"),
                boletos = d.optInt("tickets"),
                ingreso = d.optDouble("revenue", 0.0),
            )
        },
        interno = interno?.let {
            InternoEvento(
                cobrado = it.optDouble("collected", 0.0),
                cargosPorServicio = it.optDouble("serviceFees", 0.0),
                comision = it.optDouble("commission", 0.0),
                impuestos = it.optDouble("tax", 0.0),
                descuentos = it.optDouble("discounts", 0.0),
                ingresoBoletos = it.optDouble("ticketRevenue", 0.0),
                margenNuestro = it.optDouble("ourMargin", 0.0),
                netoPromotor = it.optDouble("promoterNet", 0.0),
            )
        },
        puerta = parsePuerta(o.optJSONArray("door")),
        porHora = parseVentasPorHora(o.optJSONObject("hourly")),
        zona = ev.optStringOrNull("timezone") ?: venue?.optStringOrNull("timezone"),
    )
}

/** `hourly` del resumen del promotor. null si no viene o no trae el día y la hora de «ahora» (sin eso no hay curva de hoy). */
internal fun parseVentasPorHora(o: JSONObject?): VentasPorHora? {
    if (o == null) return null
    val hoy = o.optStringOrNull("today") ?: return null
    if (!o.has("hour")) return null
    val hora = o.optInt("hour", -1)
    if (hora !in 0..23) return null
    val arr = o.optJSONArray("rows") ?: JSONArray()
    val filas = (0 until arr.length()).mapNotNull { i ->
        val f = arr.optJSONObject(i) ?: return@mapNotNull null
        val dia = f.optStringOrNull("day") ?: return@mapNotNull null
        val h = f.optInt("hour", -1)
        if (h !in 0..23) return@mapNotNull null
        HoraVenta(dia = dia.take(10), hora = h, boletos = f.optInt("tickets"), ingreso = f.optDouble("revenue", 0.0))
    }
    return VentasPorHora(hoy = hoy.take(10), horaActual = hora, filas = filas)
}

/** `door` del resumen: un renglón por día con lecturas, del más viejo al más nuevo (así lo manda el API). */
internal fun parsePuerta(arr: JSONArray?): List<DiaPuerta> {
    if (arr == null) return emptyList()
    return (0 until arr.length()).mapNotNull { i ->
        val d = arr.optJSONObject(i) ?: return@mapNotNull null
        val dia = d.optStringOrNull("day") ?: return@mapNotNull null
        DiaPuerta(dia = dia, entradas = d.optInt("entries"), salidas = d.optInt("exits"))
    }.sortedBy { it.dia }
}

private const val SEIS_HORAS_MS = 6 * 60 * 60 * 1000L

/**
 * Separa «próximos» (no terminados y que empezaron hace menos de 6 h o aún no empiezan)
 * de «pasados». Sin fecha entendible cuenta como próximo para no esconderlo.
 * Los próximos van del más cercano al más lejano; los pasados, del más reciente al más viejo.
 */
internal fun <T> separarPorFecha(
    lista: List<T>,
    ahora: Long,
    empieza: (T) -> String?,
    terminado: (T) -> Boolean,
): Pair<List<T>, List<T>> {
    val (proximos, pasados) = lista.partition { e ->
        val ms = FormatoEquipo.parseInstante(empieza(e))
        !terminado(e) && (ms == null || ms >= ahora - SEIS_HORAS_MS)
    }
    return proximos.sortedBy { FormatoEquipo.parseInstante(empieza(it)) ?: Long.MAX_VALUE } to
        pasados.sortedByDescending { FormatoEquipo.parseInstante(empieza(it)) ?: 0L }
}

internal fun separarProximos(lista: List<EventoLista>, ahora: Long): Pair<List<EventoLista>, List<EventoLista>> =
    separarPorFecha(lista, ahora, { it.empieza }, { it.terminado })
