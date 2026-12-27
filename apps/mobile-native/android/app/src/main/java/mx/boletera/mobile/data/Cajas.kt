package mx.boletera.mobile.data

import org.json.JSONArray
import org.json.JSONObject
import java.net.URLEncoder

/*
 * Cajas: lo que ve quien supervisa la taquilla. Las cajas abiertas, los cortes ya cerrados, las ventas sin red que esperan decisión y las
 * reglas del corte. Gemelo de `Cajas.swift` de iPhone y del módulo Taquilla del panel. Las cuentas las hace el API.
 */

/** Los mismos roles que el API deja leer `taquilla/sessions/open` y `taquilla/pendientes`. */
fun puedeVerCajas(rol: String?): Boolean =
    rol?.trim()?.uppercase() in setOf("TAQUILLA_SUPERVISOR", "TAQUILLA_ADMIN", "VENUE_MANAGER", "ADMIN", "SUPER_ADMIN")

/** El corte ciego vigila también a quien supervisa: solo administración lo prende o lo apaga. */
fun puedeCambiarCorteCiego(rol: String?): Boolean = rol?.trim()?.uppercase() in setOf("ADMIN", "SUPER_ADMIN")

data class CajaAbierta(
    val id: String,
    val caja: String,
    val cajero: String,
    val inicio: String?,
    val fondo: Double,
    val ventas: Int,
    val vendido: Double,
)

/** Un turno cerrado. `diferencia` null = se cerró sin contar el efectivo. */
data class CorteDeCaja(
    val id: String,
    val caja: String,
    val cajero: String,
    val inicio: String?,
    val fin: String?,
    val vendido: Double?,
    val operaciones: Int?,
    val fondo: Double?,
    val efectivo: Double?,
    val retiros: Double?,
    val esperado: Double?,
    val contado: Double?,
    val diferencia: Double?,
    val porMetodo: List<Pair<String, Double>>,
    val sinRegistrar: Pair<Int, Double>?,
    val motivo: String?,
    val subieronDespues: Pair<Int, Double>?,
    val devueltas: Pair<Int, Double>?,
)

data class VentaSinRed(
    val id: String,
    val total: Double,
    val forma: String,
    val creada: String?,
    val cliente: String?,
    val detalle: String?,
    val razon: String?,
    val caja: String?,
    val cajero: String?,
)

data class ReglasDelCorte(val umbral: Double, val horas: Int, val ciego: Boolean)

data class CajasLeidas(
    val abiertas: List<CajaAbierta>,
    val cortes: List<CorteDeCaja>,
    val sinRed: List<VentaSinRed>,
    val reglas: ReglasDelCorte,
) {
    val vendido: Double get() = abiertas.sumOf { it.vendido }
    val ventas: Int get() = abiertas.sumOf { it.ventas }
}

// ───────────────────────── Lectura ─────────────────────────

private fun JSONObject.cadena(clave: String): String? =
    if (isNull(clave)) null else optString(clave).trim().takeIf { it.isNotEmpty() && it != "null" }

private fun JSONObject.numero(clave: String): Double? = cadena(clave)?.toDoubleOrNull()?.takeIf { it.isFinite() }

private fun JSONObject.par(clave: String, monto: String): Pair<Int, Double>? =
    optJSONObject(clave)?.let { (it.numero("cuantas") ?: 0.0).toInt() to (it.numero(monto) ?: 0.0) }?.takeIf { it.first > 0 }

private fun <T> filas(raw: String, leer: (JSONObject) -> T?): List<T> {
    val arr = JSONArray(raw)
    return (0 until arr.length()).mapNotNull { i -> arr.optJSONObject(i)?.let(leer) }
}

fun parseCajasAbiertas(raw: String): List<CajaAbierta> = filas(raw) { o ->
    CajaAbierta(
        id = o.cadena("sessionId") ?: return@filas null,
        caja = o.cadena("terminalName") ?: "Caja",
        cajero = o.cadena("cashierName") ?: "Sin nombre",
        inicio = o.cadena("startedAt"),
        fondo = o.numero("openingCash") ?: 0.0,
        ventas = (o.numero("salesCount") ?: 0.0).toInt(),
        vendido = o.numero("salesTotal") ?: 0.0,
    )
}

private val METODOS = linkedMapOf(
    "CASH" to "Efectivo", "CARD" to "Tarjeta", "TRANSFER" to "Transferencia", "SPEI" to "Transferencia", "MIXED" to "Mixto", "COURTESY" to "Cortesía",
)

fun formaDePago(clave: String): String = METODOS[clave] ?: clave

fun parseCortesDeCaja(raw: String): List<CorteDeCaja> = filas(raw) { o ->
    val r = o.optJSONObject("report") ?: JSONObject()
    val porMetodo = r.optJSONObject("byMethod")
    val pendientes = r.optJSONObject("pendientes")
    CorteDeCaja(
        id = o.cadena("sessionId") ?: return@filas null,
        caja = o.cadena("terminalName") ?: "Caja",
        cajero = o.cadena("cashierName") ?: "Sin nombre",
        inicio = o.cadena("startedAt"),
        fin = o.cadena("endedAt"),
        vendido = r.numero("totalRevenue"),
        operaciones = r.numero("totalTransactions")?.toInt(),
        fondo = r.numero("openingCash"),
        efectivo = r.numero("cashSales"),
        retiros = r.numero("dropsTotal"),
        esperado = r.numero("expectedCash"),
        contado = r.numero("closingCashCounted"),
        diferencia = r.numero("variance"),
        porMetodo = porMetodo?.keys()?.asSequence()?.toList().orEmpty()
            .map { formaDePago(it) to (porMetodo?.numero(it) ?: 0.0) }.filter { it.second > 0 }.sortedByDescending { it.second },
        // Si el teléfono de la caja no pudo leer su cola, el número no dice nada: no se enseña como cero.
        sinRegistrar = if (pendientes?.optBoolean("sinLeer") == true) null else r.par("pendientes", "total"),
        motivo = pendientes?.cadena("motivo"),
        subieronDespues = o.par("registradasDespues", "efectivo"),
        devueltas = o.par("resueltas", "total"),
    )
}

fun parseVentasSinRed(raw: String): List<VentaSinRed> = filas(raw) { o ->
    VentaSinRed(
        id = o.cadena("clientSaleId") ?: return@filas null,
        total = o.numero("total") ?: 0.0,
        forma = formaDePago(o.cadena("forma") ?: "CASH"),
        creada = o.cadena("creada"),
        cliente = o.cadena("cliente"),
        detalle = o.cadena("detalle"),
        razon = o.cadena("razon"),
        caja = o.cadena("caja"),
        cajero = o.cadena("cajero"),
    )
}

fun parseReglasDelCorte(raw: String): ReglasDelCorte {
    val o = JSONObject(raw)
    return ReglasDelCorte(
        umbral = (o.numero("cashVariancePinThreshold") ?: 50.0).coerceAtLeast(0.0),
        horas = (o.numero("eventsLookbackHours") ?: 12.0).toInt().coerceIn(1, 168),
        ciego = o.optBoolean("blindCount", false),
    )
}

// ───────────────────────── Palabras ─────────────────────────

/** Más de 16 horas casi siempre es una caja que nadie cerró. */
fun cajaOlvidada(inicio: String?, ahora: Long): Boolean =
    FormatoEquipo.parseInstante(inicio)?.let { ahora - it > 16 * 3_600_000L } ?: false

/** «6 h 32 min», «45 min», «3 días». */
fun tiempoAbierta(inicio: String?, ahora: Long): String {
    val min = FormatoEquipo.parseInstante(inicio)?.let { ((ahora - it) / 60_000L).coerceAtLeast(0) } ?: return "Abierta"
    val h = min / 60
    return when {
        h >= 48 -> "${h / 24} días"
        h > 0 && min % 60 > 0 -> "$h h ${min % 60} min"
        h > 0 -> "$h h"
        else -> "$min min"
    }
}

/** «24 dic». */
fun diaDeCaja(iso: String?): String = FormatoEquipo.diaYMes(iso)?.let { (dia, mes) -> "$dia ${mes.lowercase()}" }.orEmpty()

/** «19:07», y con su día si no fue hoy: «24 dic, 19:07». */
fun momentoDeCaja(iso: String?, ahora: Long): String {
    val ms = FormatoEquipo.parseInstante(iso) ?: return ""
    val hora = FormatoEquipo.horaMx24(ms)
    return if (FormatoEquipo.diaDelCalendarioMx(ms) == FormatoEquipo.diaDelCalendarioMx(ahora)) hora else "${diaDeCaja(iso)}, $hora"
}

/** «Mariana Ortega · desde las 10:58» o «· desde el 24 dic, 10:58». */
fun quienYDesde(c: CajaAbierta, ahora: Long): String {
    val momento = momentoDeCaja(c.inicio, ahora)
    if (momento.isEmpty()) return c.cajero
    // Espacios que no se parten: la hora no se queda sola en otro renglón.
    return "${c.cajero} · " + "desde ${if (',' in momento) "el" else "las"} $momento".replace(' ', '\u00A0')
}

enum class ResultadoDeCorte { CUADRO, FALTAN, SOBRAN, SIN_CONTEO }

fun resultadoDe(c: CorteDeCaja): ResultadoDeCorte {
    val d = c.diferencia ?: return ResultadoDeCorte.SIN_CONTEO
    return when {
        d <= -0.005 -> ResultadoDeCorte.FALTAN
        d >= 0.005 -> ResultadoDeCorte.SOBRAN
        else -> ResultadoDeCorte.CUADRO
    }
}

fun textoDeResultado(c: CorteDeCaja): String {
    val monto = FormatoEquipo.pesos(kotlin.math.abs(c.diferencia ?: 0.0))
    return when (resultadoDe(c)) {
        ResultadoDeCorte.CUADRO -> "Cuadró"
        ResultadoDeCorte.FALTAN -> "Faltan $monto"
        ResultadoDeCorte.SOBRAN -> "Sobran $monto"
        ResultadoDeCorte.SIN_CONTEO -> "Sin conteo"
    }
}

fun ventasEnPalabras(n: Int): String = if (n == 1) "1 venta" else "${FormatoEquipo.entero(n)} ventas"

fun cajasEnPalabras(n: Int): String = if (n == 1) "Vendido en 1 caja abierta" else "Vendido en $n cajas abiertas"

/** Las cajas de donde vienen las ventas sin red, sin repetir. */
fun cajasDeSinRed(lista: List<VentaSinRed>): String = lista.mapNotNull { it.caja }.distinct().joinToString(" · ")

/** Letras mínimas de la nota (el API pide las mismas). */
const val LETRAS_DE_NOTA = 8

fun notaValida(nota: String): Boolean = nota.trim().length >= LETRAS_DE_NOTA

fun umbralEscrito(texto: String): Double? =
    texto.trim().replace("$", "").replace(",", "").toDoubleOrNull()?.takeIf { it.isFinite() && it in 0.0..1_000_000.0 }

fun horasEscritas(texto: String): Int? = texto.trim().toIntOrNull()?.takeIf { it in 1..168 }

/** Solo lo que cambió; null si no cambió nada. */
fun cuerpoDeReglas(antes: ReglasDelCorte, ahora: ReglasDelCorte): JSONObject? {
    val o = JSONObject()
    if (ahora.umbral != antes.umbral) o.put("posCashVariancePinThreshold", ahora.umbral)
    if (ahora.horas != antes.horas) o.put("posEventsLookbackHours", ahora.horas)
    if (ahora.ciego != antes.ciego) o.put("posBlindCount", ahora.ciego)
    return o.takeIf { it.length() > 0 }
}

class CajasApi(private val api: ApiClient) {
    private fun enc(s: String): String = URLEncoder.encode(s, "UTF-8").replace("+", "%20")

    suspend fun abiertas(org: String): List<CajaAbierta> = parseCajasAbiertas(api.get("taquilla/sessions/open?organizationId=${enc(org)}"))

    suspend fun cortes(org: String): List<CorteDeCaja> = parseCortesDeCaja(api.get("taquilla/z-reports?organizationId=${enc(org)}"))

    suspend fun sinRed(org: String): List<VentaSinRed> = parseVentasSinRed(api.get("taquilla/pendientes?organizationId=${enc(org)}"))

    suspend fun reglas(): ReglasDelCorte = parseReglasDelCorte(api.get("taquilla/settings"))

    suspend fun atender(org: String, ventaId: String, nota: String) {
        api.post("taquilla/pendientes/${enc(ventaId)}/atendida", JSONObject().put("organizationId", org).put("nota", nota.trim()))
    }

    suspend fun guardarReglas(cuerpo: JSONObject) {
        api.post("taquilla/settings", cuerpo)
    }
}
