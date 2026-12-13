package mx.boletera.mobile.data

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.math.BigDecimal
import java.math.RoundingMode
import java.text.NumberFormat
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone

/*
 * Taquilla en el teléfono: turno, venta, entrega y corte.
 * Las reglas de dinero (precio, cargos, IVA, descuentos) las calcula el API; aquí solo se
 * leen las respuestas, se arma lo que se envía y se calcula el cambio del efectivo.
 * Rutas reales en apps/api/src/modules/taquilla-pos/taquilla-pos.controller.ts.
 */

// ───────────────────────── Errores en palabras de la operación ─────────────────────────

enum class TipoErrorPersonal { SIN_SENAL, SESION_VENCIDA, SIN_PERMISO, OTRO }

/** Lo que se le enseña a la persona: nunca un código ni un mensaje técnico en inglés. */
data class ErrorPersonal(val tipo: TipoErrorPersonal, val mensaje: String) {
    val sinSenal: Boolean get() = tipo == TipoErrorPersonal.SIN_SENAL
}

const val MENSAJE_SIN_PERMISO = "Tu cuenta no tiene permiso para esto."
const val MENSAJE_SIN_SENAL = "Sin señal. Revisa tu conexión e inténtalo de nuevo."
const val MENSAJE_SESION_VENCIDA = "Tu sesión venció. Vuelve a entrar."

private val PALABRAS_EN_ESPANOL = Regex(
    "[áéíóúñ¿¡]|\\b(el|la|los|las|de|del|no|sin|que|para|ya|un|una|turno|boleto|orden|caja|pin|función)\\b",
    RegexOption.IGNORE_CASE,
)

/** Los mensajes del API a veces vienen en inglés ("Session not found"): esos no se enseñan. */
internal fun parecenEspanol(texto: String?): Boolean =
    !texto.isNullOrBlank() && PALABRAS_EN_ESPANOL.containsMatchIn(texto)

/**
 * Convierte cualquier falla en un aviso para el personal. 401 = sesión vencida, 403 = sin permiso,
 * IOException = sin señal. El mensaje del servidor solo se usa si ya viene en español.
 */
fun errorParaPersonal(e: Throwable, porOmision: String = "No se pudo completar. Inténtalo de nuevo."): ErrorPersonal {
    if (e is ApiException) {
        return when {
            e.code == 401 -> ErrorPersonal(TipoErrorPersonal.SESION_VENCIDA, MENSAJE_SESION_VENCIDA)
            e.code == 403 -> ErrorPersonal(TipoErrorPersonal.SIN_PERMISO, MENSAJE_SIN_PERMISO)
            e.code == 0 -> ErrorPersonal(TipoErrorPersonal.SIN_SENAL, MENSAJE_SIN_SENAL)
            e.code == 429 -> ErrorPersonal(TipoErrorPersonal.OTRO, "Demasiados intentos. Espera un momento.")
            e.code >= 500 -> ErrorPersonal(
                TipoErrorPersonal.OTRO,
                "El servidor no responde. Inténtalo en un momento.",
            )
            parecenEspanol(e.message) && !e.message.startsWith("HTTP") ->
                ErrorPersonal(TipoErrorPersonal.OTRO, e.message)
            else -> ErrorPersonal(TipoErrorPersonal.OTRO, porOmision)
        }
    }
    if (e is IOException) return ErrorPersonal(TipoErrorPersonal.SIN_SENAL, MENSAJE_SIN_SENAL)
    return ErrorPersonal(TipoErrorPersonal.OTRO, porOmision)
}

/** Estado de una pantalla que carga datos del API: cargando, lista o con falla (con su aviso en español). */
sealed interface CargaPersonal<out T> {
    data object Cargando : CargaPersonal<Nothing>
    data class Listo<T>(val datos: T) : CargaPersonal<T>
    data class Falla(val error: ErrorPersonal) : CargaPersonal<Nothing>
}

// ───────────────────────── Dinero ─────────────────────────

/** Redondeo a centavos: 0.1 + 0.2 no puede acabar en un faltante de caja. */
fun redondear2(n: Double): Double =
    if (n.isNaN() || n.isInfinite()) 0.0
    else BigDecimal.valueOf(n).setScale(2, RoundingMode.HALF_UP).toDouble()

/** «$1,234.50» (es-MX). */
fun dinero(n: Double): String {
    val f = NumberFormat.getCurrencyInstance(Locale("es", "MX"))
    f.maximumFractionDigits = 2
    f.minimumFractionDigits = 2
    return f.format(redondear2(n))
}

/** «$500» o «$1,000»: para los botones de billete. */
fun billete(n: Double): String {
    val f = NumberFormat.getNumberInstance(Locale("es", "MX"))
    f.maximumFractionDigits = if (n == Math.floor(n)) 0 else 2
    return "$" + f.format(n)
}

data class CambioEfectivo(
    val total: Double,
    val recibido: Double,
    val cambio: Double,
    val falta: Double,
) {
    val suficiente: Boolean get() = falta <= 0.0
}

/**
 * Cambio del efectivo. Un campo vacío significa «importe exacto»: pedir que teclee el total otra vez
 * cuesta segundos en cada venta (igual que la taquilla web).
 */
fun calcularCambio(total: Double, recibidoTexto: String): CambioEfectivo {
    val t = redondear2(total)
    val tecleado = montoDeTexto(recibidoTexto)
    val recibido = if (recibidoTexto.isBlank() || tecleado == null) t else redondear2(tecleado)
    return CambioEfectivo(
        total = t,
        recibido = recibido,
        cambio = redondear2(maxOf(0.0, recibido - t)),
        falta = redondear2(maxOf(0.0, t - recibido)),
    )
}

/** Accesos rápidos: importe exacto, siguiente múltiplo de 50 y 100, y billetes comunes que alcanzan. Máximo 6. */
fun opcionesEfectivoRapido(total: Double): List<Double> {
    val monto = redondear2(total)
    if (!(monto > 0)) return emptyList()
    val candidatos = sortedSetOf(monto)
    val de50 = Math.ceil(monto / 50) * 50
    val de100 = Math.ceil(monto / 100) * 100
    if (de50 > monto) candidatos.add(de50)
    if (de100 > monto) candidatos.add(de100)
    for (b in listOf(50.0, 100.0, 200.0, 500.0, 1000.0)) if (b >= monto) candidatos.add(b)
    return candidatos.take(6)
}

/** «125.5» → 125.5; vacío o basura → null. */
fun montoDeTexto(texto: String): Double? {
    val limpio = texto.trim().removeSuffix(".")
    if (limpio.isEmpty()) return null
    return limpio.toDoubleOrNull()?.takeIf { it >= 0 && !it.isInfinite() }
}

/**
 * Teclado numérico grande: devuelve el texto nuevo al pulsar una tecla.
 * Teclas: «0»–«9», «.», «⌫» (borrar). Máximo 2 decimales y 7 enteros; sin ceros a la izquierda.
 */
fun teclear(actual: String, tecla: String): String {
    if (tecla == "⌫") return actual.dropLast(1)
    if (tecla == ".") {
        if (actual.contains('.')) return actual
        return if (actual.isEmpty()) "0." else "$actual."
    }
    if (tecla.length != 1 || !tecla[0].isDigit()) return actual
    val punto = actual.indexOf('.')
    if (punto >= 0) {
        return if (actual.length - punto - 1 >= 2) actual else actual + tecla
    }
    if (actual.length >= 7) return actual
    if (actual == "0") return tecla
    return actual + tecla
}

// ───────────────────────── Fechas ─────────────────────────

private val FECHA_ISO = Regex("""^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(Z|[+-]\d{2}:?\d{2})?$""")

/** Fecha ISO del API a milisegundos. Sin `java.time`: la app corre desde Android 7. */
fun milisDeIso(iso: String?): Long? {
    val m = FECHA_ISO.matchEntire(iso?.trim().orEmpty()) ?: return null
    val (y, mo, d, h, mi, s) = m.destructured
    val cal = java.util.Calendar.getInstance(TimeZone.getTimeZone("UTC"))
    cal.clear()
    cal.set(y.toInt(), mo.toInt() - 1, d.toInt(), h.toInt(), mi.toInt(), s.toInt())
    var millis = cal.timeInMillis
    val zona = m.groupValues[7]
    if (zona.isNotEmpty() && zona != "Z") {
        val signo = if (zona[0] == '-') -1 else 1
        val dig = zona.drop(1).replace(":", "")
        val horas = dig.substring(0, 2).toInt()
        val minutos = dig.substring(2, 4).toInt()
        millis -= signo * (horas * 60L + minutos) * 60_000L
    }
    return millis
}

/**
 * Los eventos y los turnos son en México: se muestran en hora del Centro aunque el
 * teléfono (o el emulador, que viene en UTC) tenga otra zona. Antes un evento de las
 * 20:00 salía «02:00 del día siguiente» en un teléfono en UTC.
 */
private val ZONA_MX: TimeZone = TimeZone.getTimeZone("America/Mexico_City")

/** «vie 12 dic · 20:00» en hora de México. */
fun fechaCorta(iso: String?): String {
    val ms = milisDeIso(iso) ?: return ""
    return SimpleDateFormat("EEE d MMM · HH:mm", Locale("es", "MX"))
        .apply { timeZone = ZONA_MX }
        .format(java.util.Date(ms))
        .replace(".", "")
}

/** «18:42» en hora de México. */
fun horaCorta(iso: String?): String {
    val ms = milisDeIso(iso) ?: return ""
    return SimpleDateFormat("HH:mm", Locale("es", "MX")).apply { timeZone = ZONA_MX }.format(java.util.Date(ms))
}

/** «hace 5 min», «hace 2 h», «hace unos segundos». */
fun haceCuanto(iso: String?, ahoraMs: Long = System.currentTimeMillis()): String? {
    val ms = milisDeIso(iso) ?: return null
    val seg = ((ahoraMs - ms) / 1000).coerceAtLeast(0)
    return when {
        seg < 45 -> "hace unos segundos"
        seg < 90 * 60 -> "hace ${maxOf(1, (seg + 30) / 60)} min"
        seg < 36 * 3600 -> "hace ${(seg + 1800) / 3600} h"
        else -> "hace ${(seg + 43200) / 86400} días"
    }
}

// ───────────────────────── Modelos ─────────────────────────

data class PosOferta(
    val id: String,
    val nombre: String,
    val precio: Double,
    /** Boletos libres; null = el servidor no lo dijo. */
    val libres: Int?,
    val disponible: Boolean,
) {
    val agotada: Boolean get() = !disponible || (libres != null && libres <= 0)
}

data class PosFuncion(
    val id: String,
    val titulo: String,
    val inicio: String?,
    val recinto: String?,
    val ofertas: List<PosOferta>,
    val tipos: List<BuyerType>,
)

data class PosTerminal(val id: String, val nombre: String)

data class PosTurnoAbierto(val sessionId: String, val fondo: Double, val retomado: Boolean)

data class PosCobro(
    val orderId: String,
    val folio: String,
    val total: Double,
    val boletos: Int,
    val metodo: String,
    val recibido: Double?,
    val cambio: Double?,
)

data class PosVentaReciente(
    val orderId: String,
    val folio: String,
    val funcion: String,
    val total: Double,
    val metodo: String,
    val boletos: Int,
    val creada: String?,
    val cortesia: Boolean,
)

data class PosResumen(
    val transacciones: Int,
    val ventaTotal: Double,
    val efectivo: Double,
    val tarjeta: Double,
    val cortesias: Int,
    val fondo: Double,
    val retiros: Double,
    val efectivoEsperado: Double,
    /** Descuadre (MXN) a partir del cual el cierre pide el PIN de gerente. */
    val umbralPin: Double,
    val inicio: String?,
    val recientes: List<PosVentaReciente>,
)

data class PosCierre(
    val esperado: Double,
    val contado: Double,
    val diferencia: Double,
    val ventaTotal: Double,
    val transacciones: Int,
)

data class PosBoletoOrden(val codigo: String, val estado: String, val lugar: String)

data class PosOrden(
    val orderId: String,
    val folio: String,
    val comprador: String,
    val correo: String?,
    val total: Double,
    val funcion: String,
    val entregadaEn: String?,
    val entregadaPor: String?,
    val boletos: List<PosBoletoOrden>,
) {
    val entregada: Boolean get() = !entregadaEn.isNullOrBlank()
}

enum class MetodoPago(val api: String, val etiqueta: String) {
    EFECTIVO("CASH", "Efectivo"),
    TARJETA("CARD", "Tarjeta"),
}

/** Qué se está vendiendo ahora (para saber si un reintento es la misma venta). */
data class PosVenta(
    val eventId: String,
    val offerId: String,
    val cantidad: Int,
    val metodo: MetodoPago,
    val tipos: Map<String, Int>,
) {
    /** Dos ventas con la misma firma son la misma venta: reutilizan su `clientSaleId`. */
    fun firma(): String =
        "$eventId|$offerId|$cantidad|${metodo.api}|" +
            tipos.filterValues { it > 0 }.toSortedMap().entries.joinToString(",") { "${it.key}=${it.value}" }
}

// ───────────────────────── Lectura de respuestas ─────────────────────────

/** `GET taquilla/events`: funciones a la venta con sus zonas y tipos de comprador. */
internal fun parsePosFunciones(raw: String): List<PosFuncion> {
    val arr = runCatching { JSONArray(raw) }.getOrNull() ?: return emptyList()
    return (0 until arr.length()).mapNotNull { i ->
        val e = arr.optJSONObject(i) ?: return@mapNotNull null
        val id = e.optStringOrNull("id") ?: return@mapNotNull null
        val ofertas = e.optJSONArray("offers")
        PosFuncion(
            id = id,
            titulo = e.optStringOrNull("title") ?: "Función",
            inicio = e.optStringOrNull("startsAt"),
            recinto = e.optJSONObject("venue")?.optStringOrNull("name"),
            ofertas = if (ofertas == null) emptyList()
            else (0 until ofertas.length()).mapNotNull { j ->
                val o = ofertas.optJSONObject(j) ?: return@mapNotNull null
                val oid = o.optStringOrNull("id") ?: return@mapNotNull null
                PosOferta(
                    id = oid,
                    nombre = o.optStringOrNull("name") ?: o.optStringOrNull("zone") ?: "General",
                    precio = o.optDouble("basePrice", 0.0).let { if (it.isNaN()) 0.0 else it },
                    libres = o.optIntOrNull("remainingQuantity"),
                    disponible = if (o.has("isAvailable") && !o.isNull("isAvailable")) o.optBoolean("isAvailable", true) else true,
                )
            }.sortedWith(compareBy<PosOferta> { it.precio }.thenBy { it.nombre.lowercase() }),
            tipos = parseBuyerTypes(e.optJSONArray("buyerTypes")),
        )
    }.sortedBy { milisDeIso(it.inicio) ?: Long.MAX_VALUE }
}

/**
 * Primero lo que se vende hoy: una función de dentro de tres meses no debe quedar arriba de la de esta noche.
 * (Misma regla que la taquilla web: se descartan las que empezaron hace más de 12 h, salvo que no quede ninguna.)
 */
fun funcionesParaHoy(todas: List<PosFuncion>, ahoraMs: Long = System.currentTimeMillis()): List<PosFuncion> {
    val vigentes = todas.filter { (milisDeIso(it.inicio) ?: Long.MAX_VALUE) >= ahoraMs - 12 * 3600_000L }
    return vigentes.ifEmpty { todas }
}

internal fun parsePosTerminal(raw: String): PosTerminal {
    val o = JSONObject(raw)
    return PosTerminal(id = o.getString("id"), nombre = o.optStringOrNull("name") ?: "Caja 1")
}

internal fun parsePosTurno(raw: String): PosTurnoAbierto {
    val o = JSONObject(raw)
    return PosTurnoAbierto(
        sessionId = o.getString("sessionId"),
        fondo = o.optDouble("openingCash", 0.0).let { if (it.isNaN()) 0.0 else it },
        retomado = o.optBoolean("resumed", false),
    )
}

internal fun parsePosCobro(raw: String): PosCobro {
    val o = JSONObject(raw)
    val publicId = o.optStringOrNull("publicId") ?: o.optStringOrNull("orderId") ?: ""
    return PosCobro(
        orderId = o.optStringOrNull("orderId") ?: "",
        folio = publicId,
        total = o.optDouble("total", 0.0),
        boletos = o.optInt("quantity", 0),
        metodo = o.optStringOrNull("paymentMethod") ?: "",
        recibido = if (o.has("cashReceived") && !o.isNull("cashReceived")) o.optDouble("cashReceived") else null,
        cambio = if (o.has("changeGiven") && !o.isNull("changeGiven")) o.optDouble("changeGiven") else null,
    )
}

internal fun parsePosResumen(raw: String): PosResumen {
    val o = JSONObject(raw)
    val ventas = o.optJSONArray("recentSales")
    return PosResumen(
        transacciones = o.optInt("totalTransactions", 0),
        ventaTotal = o.optDouble("totalRevenue", 0.0),
        efectivo = o.optDouble("cashSales", 0.0),
        tarjeta = o.optDouble("cardSales", 0.0),
        cortesias = o.optInt("compCount", 0),
        fondo = o.optDouble("openingCash", 0.0),
        retiros = o.optDouble("dropsTotal", 0.0),
        efectivoEsperado = o.optDouble("expectedCash", 0.0),
        umbralPin = o.optDouble("cashVariancePinThreshold", 50.0),
        inicio = o.optStringOrNull("startTime"),
        recientes = if (ventas == null) emptyList()
        else (0 until ventas.length()).mapNotNull { i ->
            val v = ventas.optJSONObject(i) ?: return@mapNotNull null
            PosVentaReciente(
                orderId = v.optString("orderId"),
                folio = v.optString("publicId"),
                funcion = v.optString("eventTitle"),
                total = v.optDouble("total", 0.0),
                metodo = v.optString("paymentMethod"),
                boletos = v.optInt("quantity", 0),
                creada = v.optStringOrNull("createdAt"),
                cortesia = v.optBoolean("isComp", false),
            )
        },
    )
}

internal fun parsePosCierre(raw: String): PosCierre {
    val o = JSONObject(raw)
    return PosCierre(
        esperado = o.optDouble("expectedCash", 0.0),
        contado = o.optDouble("closingCashCounted", 0.0),
        diferencia = o.optDouble("variance", 0.0),
        ventaTotal = o.optDouble("totalRevenue", 0.0),
        transacciones = o.optInt("totalTransactions", 0),
    )
}

/** `POST taquilla/willcall/lookup` → lista de órdenes (hasta 20). */
internal fun parsePosOrdenes(raw: String): List<PosOrden> {
    val arr = runCatching { JSONArray(raw) }.getOrNull() ?: return emptyList()
    return (0 until arr.length()).mapNotNull { i ->
        val o = arr.optJSONObject(i) ?: return@mapNotNull null
        val id = o.optStringOrNull("orderId") ?: return@mapNotNull null
        val boletos = o.optJSONArray("tickets")
        PosOrden(
            orderId = id,
            folio = o.optString("publicId"),
            comprador = o.optStringOrNull("buyerName") ?: "Sin nombre",
            correo = o.optStringOrNull("buyerEmail"),
            total = o.optDouble("total", 0.0),
            funcion = o.optString("eventTitle"),
            entregadaEn = o.optStringOrNull("pickedUpAt"),
            entregadaPor = o.optStringOrNull("pickedUpBy"),
            boletos = if (boletos == null) emptyList()
            else (0 until boletos.length()).mapNotNull { j ->
                val t = boletos.optJSONObject(j) ?: return@mapNotNull null
                PosBoletoOrden(
                    codigo = t.optString("code"),
                    estado = t.optString("status"),
                    lugar = t.optStringOrNull("seatInfo") ?: "GA",
                )
            },
        )
    }
}

// ───────────────────────── Lo que se envía ─────────────────────────

/** Boletos con descuento: `checkoutData.buyerTypes` lleva `{ buyerTypeId, quantity }` (sin zona). */
internal fun tiposDeCobroJson(tipos: Map<String, Int>): JSONArray = JSONArray().apply {
    tipos.filterValues { it > 0 }.toSortedMap().forEach { (id, n) ->
        put(JSONObject().put("buyerTypeId", id).put("quantity", n))
    }
}

/** Cuerpo de `POST taquilla/checkout`. El efectivo recibido y el cambio solo viajan en cobros en efectivo. */
internal fun cuerpoDeCobro(
    terminalId: String,
    sessionId: String,
    cashierId: String?,
    venta: PosVenta,
    clientSaleId: String,
    recibido: Double?,
    cambio: Double?,
): JSONObject {
    val datos = JSONObject()
        .put("eventId", venta.eventId)
        .put("offerId", venta.offerId)
        .put("quantity", venta.cantidad)
        .put("paymentMethod", venta.metodo.api)
        .put("clientSaleId", clientSaleId)
    if (!cashierId.isNullOrBlank()) datos.put("cashierId", cashierId)
    if (venta.metodo == MetodoPago.EFECTIVO && recibido != null) {
        datos.put("cashReceived", recibido)
        datos.put("changeGiven", cambio ?: 0.0)
    }
    val tipos = tiposDeCobroJson(venta.tipos)
    if (tipos.length() > 0) datos.put("buyerTypes", tipos)
    return JSONObject()
        .put("terminalId", terminalId)
        .put("sessionId", sessionId)
        .put("checkoutData", datos)
}

// ───────────────────────── Llamadas ─────────────────────────

class TaquillaApi(private val api: ApiClient) {

    suspend fun funciones(): List<PosFuncion> = funcionesParaHoy(parsePosFunciones(api.get("taquilla/events")))

    /** Total real (cargos, IVA y descuentos) que cobrará el servidor, como en la taquilla web. */
    suspend fun cotizar(eventId: String, offerId: String, cantidad: Int, tipos: Map<String, Int>): CartQuote =
        parseCartQuote(api.post("pricing/calculate-cart", cartQuoteBody(eventId, offerId, cantidad, tipos)))

    /** Una vez por teléfono: el API reutiliza la terminal de la organización si ya existe. */
    suspend fun abrirTerminal(organizationId: String): PosTerminal = parsePosTerminal(
        api.post(
            "taquilla/terminal/init-org",
            JSONObject()
                .put("organizationId", organizationId)
                .put("locationName", "Mostrador principal")
                .put("terminalName", "Caja 1"),
        ),
    )

    suspend fun abrirTurno(terminalId: String, cashierId: String?, fondo: Double): PosTurnoAbierto {
        val cuerpo = JSONObject().put("terminalId", terminalId).put("openingCash", fondo)
        if (!cashierId.isNullOrBlank()) cuerpo.put("cashierId", cashierId)
        return parsePosTurno(api.post("taquilla/session/start", cuerpo))
    }

    suspend fun cobrar(
        terminalId: String,
        sessionId: String,
        cashierId: String?,
        venta: PosVenta,
        clientSaleId: String,
        recibido: Double?,
        cambio: Double?,
    ): PosCobro {
        val cuerpo = cuerpoDeCobro(terminalId, sessionId, cashierId, venta, clientSaleId, recibido, cambio)
        val cobro = parsePosCobro(api.post("taquilla/checkout", cuerpo))
        // Si el servidor no repite lo recibido, se conserva lo que se tecleó en pantalla.
        return cobro.copy(recibido = cobro.recibido ?: recibido, cambio = cobro.cambio ?: cambio)
    }

    suspend fun resumen(sessionId: String): PosResumen =
        parsePosResumen(api.get("taquilla/session/summary?sessionId=${urlSegura(sessionId)}"))

    suspend fun cerrarTurno(sessionId: String, cashierId: String?, contado: Double, pin: String?): PosCierre {
        val cuerpo = JSONObject().put("sessionId", sessionId).put("closingCashCounted", contado)
        if (!cashierId.isNullOrBlank()) cuerpo.put("cashierId", cashierId)
        if (!pin.isNullOrBlank()) cuerpo.put("managerPin", pin)
        return parsePosCierre(api.post("taquilla/session/end", cuerpo))
    }

    suspend fun buscarOrdenes(q: String, organizationId: String?): List<PosOrden> {
        val cuerpo = JSONObject().put("q", q.trim())
        if (!organizationId.isNullOrBlank()) cuerpo.put("organizationId", organizationId)
        return parsePosOrdenes(api.post("taquilla/willcall/lookup", cuerpo))
    }

    suspend fun entregar(orderId: String, cashierId: String, terminalId: String?) {
        val cuerpo = JSONObject().put("orderId", orderId).put("cashierId", cashierId)
        if (!terminalId.isNullOrBlank()) cuerpo.put("terminalId", terminalId)
        api.post("taquilla/willcall/fulfill", cuerpo)
    }
}

internal fun urlSegura(texto: String): String = java.net.URLEncoder.encode(texto, "UTF-8")

// ───────────────────────── Lo que guarda el teléfono (sin secretos) ─────────────────────────

data class PosTurnoLocal(val sessionId: String, val fondo: Double)

/**
 * Terminal y turno de este teléfono. Son identificadores, no secretos: van en SharedPreferences normales.
 * El turno se guarda por cuenta: dos cajeros en el mismo teléfono no comparten turno.
 */
class TaquillaLocal(context: Context) {
    private val prefs = context.applicationContext.getSharedPreferences("boletera_taquilla", Context.MODE_PRIVATE)

    fun terminal(organizationId: String): PosTerminal? {
        val id = prefs.getString("terminalId:$organizationId", null)?.takeIf { it.isNotBlank() } ?: return null
        return PosTerminal(id, prefs.getString("terminalNombre:$organizationId", null) ?: "Caja 1")
    }

    fun guardarTerminal(organizationId: String, terminal: PosTerminal) {
        prefs.edit()
            .putString("terminalId:$organizationId", terminal.id)
            .putString("terminalNombre:$organizationId", terminal.nombre)
            .apply()
    }

    fun turno(userId: String): PosTurnoLocal? {
        val id = prefs.getString("sessionId:$userId", null)?.takeIf { it.isNotBlank() } ?: return null
        return PosTurnoLocal(id, prefs.getFloat("fondo:$userId", 0f).toDouble())
    }

    fun guardarTurno(userId: String, turno: PosTurnoLocal) {
        prefs.edit()
            .putString("sessionId:$userId", turno.sessionId)
            .putFloat("fondo:$userId", turno.fondo.toFloat())
            .apply()
    }

    fun borrarTurno(userId: String) {
        prefs.edit().remove("sessionId:$userId").remove("fondo:$userId").apply()
    }
}
