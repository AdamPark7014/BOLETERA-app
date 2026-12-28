package mx.boletera.mobile.data

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.coroutineScope
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.net.URLEncoder
import java.text.Normalizer

/*
 * Llamadas de la interfaz de admin. Cada forma de respuesta se leyó del servicio real:
 *  - GET  metrics/executive            → metrics.service.ts `executive()` (kpis, series)
 *  - GET  metrics/events/sales-pace    → metrics.service.ts `salesPace()` (events[])
 *  - GET  promoter/events              → promoter-portal.service.ts `listEvents()`
 *  - GET  promoter/events/:id/summary  → promoter-portal.service.ts `summary()`
 *  - GET  admin/orders                 → admin.service.ts `listOrders()` (sobre paginado con filtros)
 *  - GET  admin/orders/:id             → admin.service.ts `getOrder()`
 *  - POST admin/orders/:id/resend-email y /refund
 */

/**
 * Lo vendido en un corte de otro día, hasta la misma hora de hoy. «Ayer a esta hora» o «el sábado
 * pasado a esta hora»: se compara medio día contra medio día, nunca contra un día completo.
 */
data class Comparativo(
    /** «ayer» o «el sábado pasado»: se escribe después de «vs.». */
    val nombre: String,
    val ventas: Double,
    val boletos: Int,
    /** Cambio en %; null cuando no hay con qué comparar o es muy temprano para que diga algo. */
    val variacionVentas: Double?,
    val variacionBoletos: Double?,
)

/** Ventas de hoy (de las 00:00 de México a ahora) y su comparación a la misma hora. */
data class HoyAdmin(
    val ventasHoy: Double,
    val boletosHoy: Int,
    val ordenesHoy: Int,
    /** 24 cifras, una por hora del día de México (0 a 23). */
    val ventasPorHora: List<Double>,
    /** Hora de México en que se armó la respuesta: la gráfica llega hasta aquí. */
    val horaActual: Int,
    /** Ayer hasta esta misma hora; null si no se pudo leer. */
    val ayer: Comparativo? = null,
    /** El mismo día de la semana pasada hasta esta misma hora; null si no se pudo leer. */
    val semanaPasada: Comparativo? = null,
) {
    val hayVentasEnLaGrafica: Boolean
        get() = ventasPorHora.any { it > 0.0 }
}

enum class Riesgo(val etiqueta: String) {
    AL_CORRIENTE("Al corriente"),
    VIGILAR("Vigilar"),
    EN_RIESGO("Atrasado"),
}

/** Una fila de `events/sales-pace`: qué tan avanzada va la venta de un evento. */
data class RitmoEvento(
    val id: String,
    val titulo: String,
    val estado: String,
    val empieza: String?,
    /** Bloques de 24 h que le faltan: sirve para el riesgo, NO para decir «hoy» o «mañana» (eso es de calendario). */
    val diasParaEvento: Int,
    val capacidad: Int,
    val vendidos: Int,
    /** 0 a 100, ya calculado por el API. */
    val ocupacionPct: Double,
    val ingreso: Double,
    /** Fracción del aforo vendida (0 a 1). */
    val ritmoReal: Double,
    /** Fracción del aforo que ya debería estar vendida por la fecha (0 a 1). */
    val ritmoEsperado: Double,
    val riesgo: Riesgo,
) {
    val enAlerta: Boolean
        get() = riesgo == Riesgo.EN_RIESGO

    val avance: Float
        get() = (ocupacionPct / 100.0).toFloat().coerceIn(0f, 1f)

    val terminado: Boolean
        get() = estado == "COMPLETED" || estado == "CANCELLED"

    /** Puntos de aforo que lleva de atraso contra el ritmo esperado (positivo = atrasado). */
    val puntosDeAtraso: Int
        get() = FormatoEquipo.porcentaje(((ritmoEsperado - ritmoReal) * 100.0).coerceAtLeast(0.0))
}

/**
 * ¿Tiene sentido decir el ritmo («Esperado 40 %», «Al corriente»)? Solo si compara algo: el evento sigue en venta, aún no se agota
 * y la fecha ya pide al menos 1 % del aforo. Sin eso es «Esperado 0 %» y un semáforo verde de relleno.
 */
fun ritmoSeDice(esperado: Double, terminado: Boolean, vendidos: Int, capacidad: Int): Boolean =
    !terminado && capacidad > 0 && vendidos < capacidad && FormatoEquipo.porcentaje(esperado * 100.0) > 0

/** `codigo` es null cuando el API no lo manda (Finanzas ve la orden sin el código de cada boleto). */
data class TicketOrden(val codigo: String?, val estado: String, val lugar: String)

/** Estado de la orden en palabras de la operación. */
fun etiquetaEstadoOrden(estado: String): String = when (estado) {
    "COMPLETED" -> "Completada"
    "PENDING" -> "Pendiente de pago"
    "FAILED" -> "Pago fallido"
    "REFUNDED" -> "Reembolsada"
    "PARTIALLY_REFUNDED" -> "Reembolso parcial"
    // Como la web (`orderModel.ts`): el cobro entró y no salieron boletos; hay que devolver el dinero.
    "PENDING_REFUND" -> "Cobrado sin boleto, por reembolsar"
    "CANCELLED" -> "Cancelada"
    else -> "Sin estado"
}

/** La forma corta, para el botón y la lista del filtro; la fila y el detalle dicen la frase completa (como la web). */
fun etiquetaCortaEstadoOrden(estado: String): String =
    if (estado == "PENDING_REFUND") "Sin boleto" else etiquetaEstadoOrden(estado)

/** Los estados que sirven de filtro, en el orden en que se enseñan. */
val ESTADOS_DE_ORDEN: List<String> =
    listOf("COMPLETED", "PENDING", "REFUNDED", "PARTIALLY_REFUNDED", "PENDING_REFUND", "CANCELLED", "FAILED")

/** Los canales que sirven de filtro. */
val CANALES_DE_ORDEN: List<String> =
    listOf("WEB", "MOBILE", "TAQUILLA", "PROMOTER", "COURTESY", "ADMIN", "PHONE", "CORPORATE", "INVITATION", "AFFILIATE", "VIP", "RESALE", "API")

/** Método de pago en palabras. */
fun etiquetaMetodoPago(metodo: String?): String = when (metodo) {
    "CARD" -> "Tarjeta"
    "BANK_TRANSFER" -> "Transferencia"
    "SPEI" -> "SPEI"
    "PAYPAL" -> "PayPal"
    "APPLE_PAY" -> "Apple Pay"
    "GOOGLE_PAY" -> "Google Pay"
    "CRYPTO" -> "Cripto"
    "LOCAL_PAYMENT" -> "Pago local"
    "CASH" -> "Efectivo"
    "OXXO" -> "OXXO"
    "CLIP" -> "Clip"
    null, "" -> "Sin dato"
    else -> metodo
}

/** Estado del boleto en palabras de la operación. */
fun etiquetaEstadoBoleto(estado: String): String = when (estado) {
    "SOLD" -> "Válido"
    "USED" -> "Ya entró"
    "TRANSFERRED" -> "Transferido"
    "RESOLD" -> "Revendido"
    "REFUNDED" -> "Reembolsado"
    "EXPIRED" -> "Vencido"
    "HELD" -> "Apartado"
    "BLOCKED" -> "Bloqueado"
    else -> "Sin estado"
}

fun etiquetaCanal(canal: String?): String = when (canal) {
    "WEB" -> "Web"
    "TAQUILLA" -> "Taquilla"
    "MOBILE" -> "App"
    "PROMOTER" -> "Promotor"
    "COURTESY" -> "Cortesía"
    "ADMIN" -> "Administración"
    "PHONE" -> "Teléfono"
    "CORPORATE" -> "Corporativo"
    "INVITATION" -> "Invitación"
    "AFFILIATE" -> "Afiliado"
    "VIP" -> "VIP"
    "RESALE" -> "Reventa"
    "API" -> "Integración"
    else -> canal.orEmpty()
}

/** Una fila de `GET admin/orders`. */
data class OrdenAdmin(
    val id: String,
    val folio: String,
    val estado: String,
    val canal: String?,
    val comprador: String?,
    val correo: String?,
    /** Cuándo se creó (ISO). */
    val creada: String?,
    val eventoId: String?,
    val evento: String,
    val boletos: Int,
    val total: Double,
    val reembolsos: Int,
    /** El API marca los correos de relleno de taquilla (`syntheticEmail`): no hay a quién escribirle. */
    val correoDeRelleno: Boolean = false,
    /** Cancelada con el dinero ya devuelto; null en todas las demás. */
    val devolucion: Devolucion? = null,
    /** Lo que el banco cobró (`chargedAmount`); null si no hay pago. */
    val cobrado: Double? = null,
) {
    /** ¿El correo no es de una persona? Lo dice el API; con un servidor viejo se deduce del dominio. */
    val sinCorreoReal: Boolean
        get() = correoDeRelleno || esCorreoInterno(correo)

    /** Lo que se enseña como título de la fila: nombre, o el correo si no hay nombre; nunca el correo de relleno. */
    val titulo: String
        get() = comprador?.takeIf { it.isNotBlank() } ?: correo?.takeIf { !sinCorreoReal } ?: folio
}

/** Lo que filtra la lista de órdenes. Todo es opcional; sin nada son «Últimas órdenes». */
data class FiltroOrdenes(
    val texto: String = "",
    val estado: String? = null,
    val canal: String? = null,
    val eventoId: String? = null,
    /** Zona (oferta): solo órdenes con al menos una partida de ella. */
    val zonaId: String? = null,
    val desdeMs: Long? = null,
    val hastaMs: Long? = null,
) {
    val hayFiltros: Boolean
        get() = texto.isNotBlank() || estado != null || canal != null || eventoId != null ||
            zonaId != null || desdeMs != null || hastaMs != null
}

/**
 * Una página de órdenes. `aplicados` son los filtros que el servidor dijo haber aplicado: los demás se
 * aplican en el teléfono (un servidor viejo que no entiende los filtros devuelve las últimas 50 sin filtrar).
 */
data class PaginaOrdenes(
    val ordenes: List<OrdenAdmin>,
    val siguiente: String?,
    val hayMas: Boolean,
    val aplicados: Set<String>,
    /** Cuántas cumplen el filtro en total, no solo las de esta página; null si el servidor no lo dice. */
    val totalDeFilas: Int? = null,
)

/** Un reembolso dentro del detalle de una orden. */
data class ReembolsoDeOrden(val id: String, val estado: String, val importe: Double, val solicitado: String?, val notas: String?)

/** El detalle de una orden (`GET admin/orders/:id`). */
data class OrdenDetalle(
    val id: String,
    val folio: String,
    val estado: String,
    val canal: String?,
    val metodo: String?,
    val comprador: String?,
    val correo: String?,
    val telefono: String?,
    val creada: String?,
    val completada: String?,
    val evento: String,
    val boletosComprados: Int,
    val boletos: List<TicketOrden>,
    val subtotal: Double,
    val cargos: Double,
    val descuento: Double,
    /** Lo que trae el servidor en `taxAmount`; null si la respuesta no lo manda (se deduce con [impuestosDeOrden]). */
    val impuestosDeclarados: Double? = null,
    val total: Double,
    val reembolsado: Double,
    /** Lo cobrado en la pasarela (`payment.amount`); null si la orden no tiene cobro. Sobre esto se calcula lo que falta por devolver. */
    val cobrado: Double? = null,
    /** Reembolsos pedidos que siguen abiertos (pendientes de cerrar o en disputa): ya están en camino, no se pueden volver a pedir. */
    val reembolsosAbiertos: List<ReembolsoDeOrden> = emptyList(),
    /** Cancelada con el dinero ya devuelto; null en todas las demás. */
    val devolucion: Devolucion? = null,
) {
    /**
     * Lo que todavía se puede devolver: lo cobrado menos lo ya devuelto y lo que está en camino. Una orden sin cobro registrado
     * no se puede reembolsar (el API contesta «No payment found»): ahí no hay nada por devolver.
     */
    val porDevolver: Double
        get() = if (cobrado == null) 0.0 else restanteParaReembolsar(cobrado, reembolsado, reembolsosAbiertos.sumOf { it.importe })

    val titulo: String
        get() = comprador?.takeIf { it.isNotBlank() } ?: correo ?: folio

    /** Impuestos que se enseñan: los del servidor o, si no vienen, lo que falta para que la suma cuadre (A6-ADM-02). */
    val impuestos: Double
        get() = impuestosDeOrden(subtotal, cargos, descuento, total, impuestosDeclarados)

    /** Una venta de Taquilla: efectivo, sin comprador que atender y sin cobro en línea que devolver. */
    val esDeTaquilla: Boolean
        get() = canal.equals("POS", ignoreCase = true) || canal.equals("BOX_OFFICE", ignoreCase = true) ||
            canal.equals("TAQUILLA", ignoreCase = true)
}

/**
 * Los impuestos de una orden para el renglón «Impuestos». Si el servidor los manda (y son mayores que cero) se usan tal cual;
 * si no, son lo que falta para que `subtotal + cargos + impuestos − descuento == total`. Nunca negativos ni de centavos sueltos.
 */
fun impuestosDeOrden(subtotal: Double, cargos: Double, descuento: Double, total: Double, declarados: Double?): Double {
    if (declarados != null && declarados > 0.004) return declarados
    val faltante = Math.round((total - subtotal - cargos + descuento) * 100.0) / 100.0
    return if (faltante > 0.004) faltante else 0.0
}

/** El correo interno de una venta de Taquilla (`taquilla+…@pos.boletera.local`) o cualquier dominio `.local` no es del comprador. */
fun esCorreoInterno(correo: String?): Boolean {
    val dominio = correo?.substringAfterLast('@', "")?.trim()?.lowercase().orEmpty()
    return dominio.endsWith(".local") || dominio.endsWith(".invalid") || dominio.endsWith(".test")
}

private fun enc(s: String): String = URLEncoder.encode(s, "UTF-8")

/** Cuánto vive en memoria lo que se compara contra otros días: cambia poco y cada lectura pesa en el servidor. */
private const val VIGENCIA_COMPARATIVOS_MS = 5 * 60 * 1000L

class AdminApi(
    private val api: ApiClient,
    /** Solo en depuración: un estado a forzar en cada lectura (ver [EstadoSimulado]); en la tienda siempre es null. */
    private val simulado: () -> EstadoSimulado? = { null },
) {
    /** Las llamadas de la ola 3 (operación de venta, cupones, equipo, estado de cuenta…): el mismo cliente, otra clase. */
    val operaciones: AdminOperacionApi by lazy { AdminOperacionApi(api) }

    /** Crear, editar, publicar, duplicar y cancelar eventos (M-EVENTOS). */
    val eventosAdmin: AdminEventosApi by lazy { AdminEventosApi(api) }

    /** Reportes, reembolsos, liquidaciones, conciliación y calendario (M-ADMIN-2). */
    val negocio: AdminNegocioApi by lazy { AdminNegocioApi(api) }

    /** Marca y tienda, artistas, promotores de un evento, abonos y membresías (M-ADMIN-3). */
    val organizacion: AdminOrganizacionApi by lazy { AdminOrganizacionApi(api) }

    /** Conceptos de cobro, simulador y tasas (Comisiones e IVA). */
    val cobros: CobrosApi by lazy { CobrosApi(api) }

    /** Cajas abiertas, cortes, ventas sin red y reglas del corte. */
    val cajas: CajasApi by lazy { CajasApi(api) }

    /** Lo que se le paga a los organizadores y a quien revende. */
    val pagos: PagosApi by lazy { PagosApi(api) }

    /** Conversaciones con los organizadores, de todos los eventos. */
    val mensajes: PromotorSalaApi by lazy { PromotorSalaApi(api) }

    /** Datos fiscales, comprobantes y timbrado. */
    val facturacion: FacturacionApi by lazy { FacturacionApi(api) }

    private var comparativosGuardados: Triple<Long, Corte?, Corte?>? = null

    /** Si se pidió simular un estado, lo provoca como lo haría la red real; si no, no hace nada. */
    private suspend fun simular() {
        when (simulado()) {
            null -> Unit
            EstadoSimulado.CARGANDO -> awaitCancellation()
            EstadoSimulado.SIN_SENAL -> throw IOException("Sin señal (simulado)")
            EstadoSimulado.SESION_VENCIDA -> throw ApiException(401, "Sesión vencida (simulada)")
            EstadoSimulado.SIN_PERMISO -> throw ApiException(403, "Sin permiso (simulado)")
            EstadoSimulado.ERROR -> throw ApiException(500, "Error del servidor (simulado)")
        }
    }

    /**
     * Ventas y boletos de hoy y su comparación contra ayer y contra el mismo día de la semana pasada,
     * los dos hasta la misma hora de hoy (`metrics/executive` leído tres veces, las dos de comparación
     * guardadas 5 minutos). Si una comparación falla, Hoy se enseña igual, sin ella.
     */
    suspend fun hoy(ahora: Long = System.currentTimeMillis()): HoyAdmin = coroutineScope {
        simular()
        val base = async { parseHoyAdmin(api.get(rutaEjecutivo(FormatoEquipo.inicioDelDiaMxMs(ahora), ahora)), ahora) }
        val guardado = comparativosGuardados
        val comparativos = if (guardado != null && ahora - guardado.first in 0 until VIGENCIA_COMPARATIVOS_MS) {
            guardado
        } else {
            val ayer = async { leerCorte(ahora, 1) }
            val semana = async { leerCorte(ahora, 7) }
            Triple(ahora, ayer.await(), semana.await()).also {
                // Un fallo no se guarda: el siguiente refresco lo vuelve a intentar.
                if (it.second != null || it.third != null) comparativosGuardados = it
            }
        }
        val hoy = base.await()
        hoy.copy(
            ayer = comparativos.second?.let { armarComparativo("ayer", it, hoy) },
            semanaPasada = comparativos.third?.let { armarComparativo("el ${FormatoEquipo.nombreDiaMx(FormatoEquipo.mismaHoraHaceMx(ahora, 7))} pasado", it, hoy) },
        )
    }

    private fun rutaEjecutivo(desdeMs: Long, hastaMs: Long): String =
        "metrics/executive?from=${enc(FormatoEquipo.isoUtc(desdeMs))}&to=${enc(FormatoEquipo.isoUtc(hastaMs))}"

    /** Lo vendido hace `diasAtras` días, de las 00:00 a esta misma hora; null si no se pudo leer. */
    private suspend fun leerCorte(ahora: Long, diasAtras: Int): Corte? = try {
        parseCorte(
            api.get(
                rutaEjecutivo(
                    FormatoEquipo.inicioDelDiaMxMs(ahora, diasAtras),
                    FormatoEquipo.mismaHoraHaceMx(ahora, diasAtras),
                ),
            ),
        )
    } catch (e: CancellationException) {
        throw e
    } catch (_: Throwable) {
        null
    }

    /** Lo que espera una decisión en Hoy, según lo que el rol puede ver (ver [armarDecisiones]). */
    suspend fun pendientesDeDecidir(rol: String?, ahora: Long = System.currentTimeMillis()): PendientesDeDecidir {
        simular()
        return leerPendientesDeDecidir(api, rol, ahora)
    }

    /** Avance y riesgo de los eventos que aún no empiezan (`metrics/events/sales-pace`). */
    suspend fun ritmo(ahora: Long = System.currentTimeMillis()): List<RitmoEvento> {
        simular()
        val desde = FormatoEquipo.inicioDelDiaMx(ahora)
        return parseRitmo(api.get("metrics/events/sales-pace?from=${enc(desde)}"))
    }

    /**
     * Todos los eventos de la organización, por fecha. Sale de `admin/events`, igual que en iPhone y en la web: `promoter/events` manda
     * solo los 200 más viejos, y a una organización con historia le dejaba fuera los próximos.
     */
    suspend fun eventos(): List<EventoLista> {
        simular()
        return parseEventos(api.get("admin/events")).sortedBy { it.empieza.orEmpty() }
    }

    suspend fun resumen(eventId: String): ResumenEvento {
        simular()
        return parseResumen(api.get("promoter/events/${enc(eventId)}/summary"))
    }

    /**
     * Una página de órdenes con filtros. El servidor filtra y pagina; lo que un servidor viejo no entiende
     * se filtra aquí (ver [aplicarFiltrosLocales]).
     */
    suspend fun ordenes(filtro: FiltroOrdenes, cursor: String? = null): PaginaOrdenes {
        simular()
        val pagina = parsePaginaOrdenes(api.get(rutaOrdenes(filtro, cursor)))
        return pagina.copy(ordenes = aplicarFiltrosLocales(pagina.ordenes, filtro, pagina.aplicados))
    }

    suspend fun orden(id: String): OrdenDetalle {
        simular()
        return parseOrdenDetalle(api.get("admin/orders/${enc(id)}"))
    }

    /**
     * ¿Una venta cobrada sin boletos todavía puede recibirlos? Si la ruta no existe, el rol no pasa o no hay red, la respuesta es no:
     * el botón no se ofrece y queda «Ver venta».
     */
    suspend fun puedeEntregarBoletos(id: String): Boolean = try {
        JSONObject(api.get("admin/orders/${enc(id)}/entrega")).optBoolean("puedeEntregar", false)
    } catch (e: CancellationException) {
        throw e
    } catch (_: Throwable) {
        false
    }

    /** Da los boletos de una venta ya cobrada (no cobra). El API contesta `CONFIRMAR` si hay algo que la persona debe aceptar antes. */
    suspend fun entregarBoletos(id: String, confirmado: Boolean) {
        api.post("admin/orders/${enc(id)}/entrega", JSONObject().put("confirmado", confirmado))
    }

    /** Manda otra vez el correo con los boletos al comprador. */
    suspend fun reenviarBoletos(id: String) {
        api.post("admin/orders/${enc(id)}/resend-email", JSONObject())
    }

    /**
     * Registra el reembolso completo de la orden. El dinero se devuelve después, en el portal de pagos:
     * aquí solo se deja la solicitud (igual que el panel web). `llave` va como `Idempotency-Key`: repetir el envío con la misma
     * no devuelve dos veces (el API contesta `replayed: true`). La hoja de reembolsos usa [AdminNegocioApi.reembolsar].
     */
    suspend fun solicitarReembolso(id: String, llave: String) {
        require(llave.isNotBlank()) { "Falta la llave del reembolso." }
        val body = JSONObject()
            .put("reason", "CUSTOMER_REQUEST")
            .put("notes", "Solicitado desde la app del equipo")
        api.post("admin/orders/${enc(id)}/refund", body, idempotencyKey = llave)
    }
}

// ───────────────────────── Hoy ─────────────────────────

internal data class Corte(val ventas: Double, val boletos: Int)

/** Hasta qué hora de la mañana un «hoy $0» no se compara en %: -100 % a la 1 a. m. no dice nada. */
private const val HORA_DESDE_QUE_SE_COMPARA = 12

/**
 * Cambio de hoy contra otro día a la misma hora, en %. null si no hay con qué comparar (el otro día
 * va en $0) o si hoy va en $0 de madrugada, cuando todavía nadie tuvo tiempo de vender.
 */
internal fun variacionDeHoy(hoy: Double, antes: Double, hora: Int): Double? {
    if (antes <= 0.0) return null
    if (hoy <= 0.0 && hora < HORA_DESDE_QUE_SE_COMPARA) return null
    return (hoy - antes) / antes * 100.0
}

internal fun armarComparativo(nombre: String, corte: Corte, hoy: HoyAdmin): Comparativo = Comparativo(
    nombre = nombre,
    ventas = corte.ventas,
    boletos = corte.boletos,
    variacionVentas = variacionDeHoy(hoy.ventasHoy, corte.ventas, hoy.horaActual),
    variacionBoletos = variacionDeHoy(hoy.boletosHoy.toDouble(), corte.boletos.toDouble(), hoy.horaActual),
)

private fun JSONObject.valorDe(nombre: String, campo: String): Double =
    optJSONObject(nombre)?.optDouble(campo, 0.0) ?: 0.0

/** `metrics/executive` de un corte: solo el valor del periodo pedido (`value`), nunca su comparación del API. */
internal fun parseCorte(raw: String): Corte {
    val kpis = JSONObject(raw).getJSONObject("kpis")
    return Corte(
        ventas = kpis.valorDe("grossRevenue", "value"),
        boletos = kpis.valorDe("ticketsSold", "value").toInt(),
    )
}

/**
 * `metrics/executive`: `kpis.{grossRevenue,ticketsSold,ordersCompleted}` y la serie `revenue` por hora.
 * El `previousValue` del API NO se usa: compara contra un día completo anterior (mínimo 24 h), no contra
 * la misma hora. Las comparaciones salen de [AdminApi.hoy].
 */
internal fun parseHoyAdmin(raw: String, ahora: Long = System.currentTimeMillis()): HoyAdmin {
    val o = JSONObject(raw)
    val kpis = o.getJSONObject("kpis")

    val porHora = DoubleArray(24)
    val series = o.optJSONArray("series") ?: JSONArray()
    for (i in 0 until series.length()) {
        val s = series.getJSONObject(i)
        if (s.optString("key") != "revenue") continue
        val puntos = s.optJSONArray("points") ?: continue
        for (j in 0 until puntos.length()) {
            val p = puntos.getJSONObject(j)
            // «2026-12-12T14:00:00.000Z»: la hora ya viene en hora de México.
            val bucket = p.optString("bucket")
            val hora = if (bucket.length >= 13) bucket.substring(11, 13).toIntOrNull() else null
            if (hora != null && hora in 0..23) porHora[hora] += p.optDouble("value", 0.0)
        }
    }

    val referencia = FormatoEquipo.parseInstante(o.optStringOrNull("generatedAt")) ?: ahora
    return HoyAdmin(
        ventasHoy = kpis.valorDe("grossRevenue", "value"),
        boletosHoy = kpis.valorDe("ticketsSold", "value").toInt(),
        ordenesHoy = kpis.valorDe("ordersCompleted", "value").toInt(),
        ventasPorHora = porHora.toList(),
        horaActual = FormatoEquipo.horaDelDiaMx(referencia),
    )
}

/**
 * Manda la diferencia contra lo esperado, en puntos enteros y con los mismos cortes que el panel (`ritmoDe` de `sistema-hoy.ts`):
 * 30 o más abajo va atrasado; de 10 a 29, hay que vigilarlo. Sin ella, la palabra del servidor.
 */
internal fun riesgoDe(diferencia: Double, palabra: String): Riesgo {
    if (diferencia.isNaN()) return when (palabra) {
        "watch", "at_risk" -> Riesgo.VIGILAR
        "critical" -> Riesgo.EN_RIESGO
        else -> Riesgo.AL_CORRIENTE
    }
    val puntos = Math.round(diferencia * 100.0)
    return when {
        puntos <= -30 -> Riesgo.EN_RIESGO
        puntos <= -10 -> Riesgo.VIGILAR
        else -> Riesgo.AL_CORRIENTE
    }
}

/** `metrics/events/sales-pace` → `events[]` (hasta 50, por fecha). */
internal fun parseRitmo(raw: String): List<RitmoEvento> {
    val arr = JSONObject(raw).optJSONArray("events") ?: return emptyList()
    return (0 until arr.length()).map { i ->
        val e = arr.getJSONObject(i)
        RitmoEvento(
            id = e.getString("eventId"),
            titulo = e.optString("title"),
            estado = e.optString("status"),
            empieza = e.optStringOrNull("startsAt"),
            diasParaEvento = e.optInt("daysUntilEvent"),
            capacidad = e.optInt("totalCapacity"),
            vendidos = e.optInt("ticketsSold"),
            ocupacionPct = e.optDouble("occupancyPercent", 0.0),
            ingreso = e.optDouble("grossRevenue", 0.0),
            ritmoReal = e.optDouble("actualPace", 0.0),
            ritmoEsperado = e.optDouble("expectedPace", 0.0),
            riesgo = riesgoDe(e.optDouble("paceDelta", Double.NaN), e.optString("riskLevel")),
        )
    }
}

/**
 * Los eventos que hay que avisar en la alerta de «Hoy»: los que van abajo de su meta,
 * primero el que más se atrasó.
 */
internal fun eventosEnAlerta(lista: List<RitmoEvento>): List<RitmoEvento> =
    lista.filter { it.enAlerta && !it.terminado }
        .sortedBy { it.ritmoReal - it.ritmoEsperado }

// ───────────────────────── Órdenes ─────────────────────────

/** La URL de la lista con los filtros que el servidor sabe aplicar. */
internal fun rutaOrdenes(f: FiltroOrdenes, cursor: String?, limite: Int = 50): String {
    val q = mutableListOf("limit=$limite")
    f.texto.trim().takeIf { it.isNotEmpty() }?.let { q += "search=${enc(it)}" }
    f.estado?.let { q += "status=${enc(it)}" }
    f.canal?.let { q += "channel=${enc(it)}" }
    f.eventoId?.let { q += "eventId=${enc(it)}" }
    f.zonaId?.let { q += "offerId=${enc(it)}" }
    f.desdeMs?.let { q += "from=${enc(FormatoEquipo.isoUtc(it))}" }
    f.hastaMs?.let { q += "to=${enc(FormatoEquipo.isoUtc(it))}" }
    cursor?.let { q += "cursor=${enc(it)}" }
    return "admin/orders?" + q.joinToString("&")
}

/** `GET admin/orders` → `{ data, nextCursor, hasMore, filters }`. Un arreglo pelón (servidor muy viejo) también se acepta. */
internal fun parsePaginaOrdenes(raw: String): PaginaOrdenes {
    val tope = raw.trimStart()
    val arr: JSONArray
    var siguiente: String? = null
    var hayMas = false
    var total: Int? = null
    val aplicados = mutableSetOf<String>()
    if (tope.startsWith("[")) {
        arr = JSONArray(raw)
    } else {
        val o = JSONObject(raw)
        arr = o.optJSONArray("data") ?: JSONArray()
        siguiente = o.optStringOrNull("nextCursor")
        hayMas = o.optBoolean("hasMore", false) && siguiente != null
        total = if (o.has("total") && !o.isNull("total")) o.optInt("total") else null
        val eco = o.optJSONObject("filters")
        if (eco != null) {
            fun hay(k: String) = eco.has(k) && !eco.isNull(k)
            if (hay("search")) aplicados += "texto"
            if (hay("status")) aplicados += "estado"
            if (hay("channel")) aplicados += "canal"
            if (hay("eventId")) aplicados += "evento"
            if (hay("offerId")) aplicados += "zona"
            if (hay("from")) aplicados += "desde"
            if (hay("to")) aplicados += "hasta"
        }
    }
    val filas = (0 until arr.length()).map { i ->
        val o = arr.getJSONObject(i)
        val ev = o.optJSONObject("event")
        OrdenAdmin(
            id = o.optString("id"),
            folio = o.optString("publicId"),
            estado = o.optString("status"),
            canal = o.optStringOrNull("channel"),
            comprador = o.optStringOrNull("buyerName"),
            correo = o.optStringOrNull("buyerEmail"),
            creada = o.optStringOrNull("createdAt"),
            eventoId = ev?.optStringOrNull("id"),
            evento = ev?.optString("title").orEmpty(),
            boletos = o.optInt("ticketCount"),
            total = o.optString("expectedAmount").toDoubleOrNull() ?: o.optDouble("total", 0.0),
            reembolsos = o.optInt("refundCount"),
            correoDeRelleno = o.optBoolean("syntheticEmail", false),
            devolucion = parseDevolucion(o.optJSONObject("devolucion")),
            cobrado = o.optStringOrNull("chargedAmount")?.toDoubleOrNull(),
        )
    }
    return PaginaOrdenes(filas, siguiente, hayMas, aplicados, total)
}

private fun sinAcentosEquipo(s: String): String =
    Normalizer.normalize(s, Normalizer.Form.NFD).replace(Regex("\\p{Mn}+"), "").lowercase()

/**
 * Aplica en el teléfono los filtros que el servidor no dijo haber aplicado. Con un servidor al día no
 * hace nada (todos vienen en `aplicados`). La zona no se puede filtrar aquí: la fila no trae sus partidas.
 */
internal fun aplicarFiltrosLocales(lista: List<OrdenAdmin>, f: FiltroOrdenes, aplicados: Set<String>): List<OrdenAdmin> {
    var r = lista
    if (f.estado != null && "estado" !in aplicados) r = r.filter { it.estado == f.estado }
    if (f.canal != null && "canal" !in aplicados) r = r.filter { it.canal == f.canal }
    if (f.eventoId != null && "evento" !in aplicados) r = r.filter { it.eventoId == f.eventoId }
    if (f.desdeMs != null && "desde" !in aplicados) {
        r = r.filter { (FormatoEquipo.parseInstante(it.creada) ?: Long.MIN_VALUE) >= f.desdeMs }
    }
    if (f.hastaMs != null && "hasta" !in aplicados) {
        r = r.filter { (FormatoEquipo.parseInstante(it.creada) ?: Long.MAX_VALUE) <= f.hastaMs }
    }
    val q = sinAcentosEquipo(f.texto.trim())
    if (q.isNotEmpty() && "texto" !in aplicados) {
        r = r.filter { o ->
            listOfNotNull(o.folio, o.correo, o.comprador).any { sinAcentosEquipo(it).contains(q) }
        }
    }
    return r
}

/** `GET admin/orders/:id`: la orden con sus partidas, boletos y pago. */
internal fun parseOrdenDetalle(raw: String): OrdenDetalle {
    val o = JSONObject(raw)
    val partidas = o.optJSONArray("items") ?: JSONArray()
    val boletos = mutableListOf<TicketOrden>()
    var comprados = 0
    for (i in 0 until partidas.length()) {
        val p = partidas.getJSONObject(i)
        comprados += p.optInt("quantity")
        val ts = p.optJSONArray("tickets") ?: continue
        for (j in 0 until ts.length()) {
            val t = ts.getJSONObject(j)
            val lugar = listOfNotNull(
                t.optStringOrNull("section")?.let { "Sección $it" },
                t.optStringOrNull("row")?.let { "Fila $it" },
                t.optStringOrNull("seatNumber")?.let { "Asiento $it" },
            ).joinToString(" · ")
            boletos += TicketOrden(
                codigo = t.optStringOrNull("code"),
                estado = t.optString("status"),
                lugar = lugar.ifBlank { "GA" },
            )
        }
    }
    val reembolsos = o.optJSONArray("refunds") ?: JSONArray()
    var reembolsado = 0.0
    val abiertos = mutableListOf<ReembolsoDeOrden>()
    for (i in 0 until reembolsos.length()) {
        val r = reembolsos.getJSONObject(i)
        val importe = r.optString("amount").toDoubleOrNull() ?: 0.0
        if (r.optString("status") == "COMPLETED") reembolsado += importe
        if (reembolsoAbierto(r.optString("status"))) {
            abiertos += ReembolsoDeOrden(r.optString("id"), r.optString("status"), importe, r.optStringOrNull("requestedAt"), r.optStringOrNull("notes"))
        }
    }
    fun dinero(k: String) = o.optString(k).toDoubleOrNull() ?: 0.0
    return OrdenDetalle(
        id = o.optString("id"),
        folio = o.optString("publicId"),
        estado = o.optString("status"),
        canal = o.optStringOrNull("channel"),
        metodo = o.optStringOrNull("paymentMethod"),
        comprador = o.optStringOrNull("buyerName"),
        correo = o.optStringOrNull("buyerEmail"),
        telefono = o.optStringOrNull("buyerPhone"),
        creada = o.optStringOrNull("createdAt"),
        completada = o.optStringOrNull("completedAt"),
        evento = o.optJSONObject("event")?.optString("title").orEmpty(),
        boletosComprados = comprados,
        boletos = boletos,
        subtotal = dinero("subtotal"),
        cargos = dinero("fees"),
        descuento = dinero("discountAmount"),
        impuestosDeclarados = o.optString("taxAmount").toDoubleOrNull(),
        total = dinero("totalAmount"),
        reembolsado = reembolsado,
        cobrado = o.optJSONObject("payment")?.optString("amount")?.toDoubleOrNull(),
        reembolsosAbiertos = abiertos,
        devolucion = parseDevolucion(o.optJSONObject("devolucion")),
    )
}
