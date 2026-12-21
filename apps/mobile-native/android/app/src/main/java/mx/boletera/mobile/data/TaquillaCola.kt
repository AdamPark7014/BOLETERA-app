package mx.boletera.mobile.data

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

// T5: vender sin señal. Una venta en EFECTIVO que no pudo llegar al servidor se guarda en el teléfono con su
// `clientSaleId` y se manda sola cuando vuelve la señal (`offline/sync`). El servidor no cobra dos veces la misma venta:
// es idempotente por (organización, clientSaleId), así que un reintento, un doble envío o un corte a medias no duplican nada.
//
// Lo que NO se vende sin señal: tarjeta y mixto (la cifra de la terminal del banco no se deshace y el total lo confirma el
// servidor), cortesías y códigos de descuento (piden el PIN del gerente, que se comprueba en el servidor) y boletos con tipo
// de comprador (su descuento lo calcula el servidor).

/** Una venta guardada en el teléfono a la espera de señal. */
data class VentaEnCola(
    val clientSaleId: String,
    val terminalId: String,
    val sessionId: String,
    /** `checkoutData` tal como lo manda el cobro normal (JSON en texto). */
    val checkoutData: String,
    /** Lo que se le dijo al cliente en pantalla. El servidor fija el total final al registrar la venta. */
    val total: Double,
    /** ¿El total salió de una cuenta del teléfono (no de una cotización del servidor)? Se rotula «estimado». */
    val estimado: Boolean,
    val boletos: Int,
    /** «2 × Pista General»: para reconocer la venta en la lista de pendientes. */
    val resumen: String,
    val creadaMs: Long,
    val intentos: Int = 0,
    /** Por qué el servidor no la aceptó la última vez (en español). Null si aún no se intentó o solo faltó señal. */
    val error: String? = null,
    /** Cuánto dinero se recibió y el cambio que se dio (para poder reconstruir el recibo si hace falta). */
    val recibido: Double? = null,
    val cambio: Double? = null,
) {
    /** Cuerpo de una transacción de `offline/sync`. */
    fun transaccion(): JSONObject = JSONObject()
        .put("checkoutData", JSONObject(checkoutData))
        .put("sessionId", sessionId)
        .put("clientSaleId", clientSaleId)

    fun aJson(): JSONObject = JSONObject()
        .put("clientSaleId", clientSaleId)
        .put("terminalId", terminalId)
        .put("sessionId", sessionId)
        .put("checkoutData", checkoutData)
        .put("total", total)
        .put("estimado", estimado)
        .put("boletos", boletos)
        .put("resumen", resumen)
        .put("creadaMs", creadaMs)
        .put("intentos", intentos)
        .also { j ->
            if (error != null) j.put("error", error)
            if (recibido != null) j.put("recibido", recibido)
            if (cambio != null) j.put("cambio", cambio)
        }

    companion object {
        fun deJson(j: JSONObject): VentaEnCola? {
            val id = j.optString("clientSaleId").takeIf { it.isNotBlank() } ?: return null
            val checkout = j.optString("checkoutData").takeIf { it.isNotBlank() } ?: return null
            return VentaEnCola(
                clientSaleId = id,
                terminalId = j.optString("terminalId"),
                sessionId = j.optString("sessionId"),
                checkoutData = checkout,
                total = j.optDouble("total", 0.0),
                estimado = j.optBoolean("estimado", false),
                boletos = j.optInt("boletos", 1),
                resumen = j.optString("resumen"),
                creadaMs = j.optLong("creadaMs", 0L),
                intentos = j.optInt("intentos", 0),
                error = j.optString("error").takeIf { it.isNotBlank() },
                recibido = if (j.has("recibido")) j.optDouble("recibido") else null,
                cambio = if (j.has("cambio")) j.optDouble("cambio") else null,
            )
        }
    }
}

/** Dónde se guarda la cola: SharedPreferences en el teléfono; en memoria en las pruebas. */
interface AlmacenDeCola {
    fun leer(): String?
    fun escribir(json: String)
}

class AlmacenEnMemoria(private var texto: String? = null) : AlmacenDeCola {
    override fun leer(): String? = texto
    override fun escribir(json: String) {
        texto = json
    }
}

/** La cola de ventas sin señal de UN cajero en este teléfono. Se guarda entera en cada cambio: son pocas ventas. */
class AlmacenPrefsDeCola(context: Context, userId: String) : AlmacenDeCola {
    private val prefs = context.applicationContext.getSharedPreferences("boletera_taquilla_cola", Context.MODE_PRIVATE)
    private val llave = "cola:$userId"
    override fun leer(): String? = prefs.getString(llave, null)
    override fun escribir(json: String) {
        prefs.edit().putString(llave, json).apply()
    }
}

class ColaOffline(private val almacen: AlmacenDeCola) {

    fun todas(): List<VentaEnCola> {
        val raw = almacen.leer() ?: return emptyList()
        val arr = runCatching { JSONArray(raw) }.getOrNull() ?: return emptyList()
        return (0 until arr.length()).mapNotNull { i -> arr.optJSONObject(i)?.let { VentaEnCola.deJson(it) } }
            .sortedBy { it.creadaMs }
    }

    val cantidad: Int get() = todas().size

    /** Agrega la venta; si ya había una con el mismo `clientSaleId` se queda la primera (no se duplica). */
    fun agregar(venta: VentaEnCola): Boolean {
        val actual = todas()
        if (actual.any { it.clientSaleId == venta.clientSaleId }) return false
        guardar(actual + venta)
        return true
    }

    fun quitar(clientSaleId: String) {
        guardar(todas().filterNot { it.clientSaleId == clientSaleId })
    }

    /** Anota un intento que el servidor rechazó (con su motivo en español) sin sacar la venta de la cola. */
    fun marcarRechazo(clientSaleId: String, motivo: String) {
        guardar(todas().map { if (it.clientSaleId == clientSaleId) it.copy(intentos = it.intentos + 1, error = motivo) else it })
    }

    /** Anota un intento que no llegó (sin señal): no es un rechazo, la venta sigue igual de válida. */
    fun marcarIntento(clientSaleId: String) {
        guardar(todas().map { if (it.clientSaleId == clientSaleId) it.copy(intentos = it.intentos + 1) else it })
    }

    /** Lo vendido sin señal que el servidor aún no registró: se suma al corte para que el cajero vea cuánto efectivo lleva. */
    fun totalPendiente(): Double = redondear2(todas().sumOf { it.total })

    private fun guardar(lista: List<VentaEnCola>) {
        val arr = JSONArray()
        lista.forEach { arr.put(it.aJson()) }
        almacen.escribir(arr.toString())
    }
}

/** Lo que contestó `offline/sync` para una venta. */
data class ResultadoEnvioCola(val enviadas: Int, val rechazadas: Int, val errores: List<String>) {
    /** Se envió una sola venta: aceptada si el servidor la contó como sincronizada. */
    val aceptada: Boolean get() = enviadas >= 1 && rechazadas == 0
}

internal fun parseResultadoEnvioCola(raw: String): ResultadoEnvioCola {
    val o = runCatching { JSONObject(raw) }.getOrNull() ?: return ResultadoEnvioCola(0, 1, listOf("Respuesta ilegible"))
    val errores = o.optJSONArray("errors")?.let { a -> (0 until a.length()).map { a.optString(it) } }.orEmpty()
    // `failed` es un número en el API, pero tolera una lista por si cambia.
    val fallidas = if (o.opt("failed") is JSONArray) o.optJSONArray("failed")?.length() ?: 0 else o.optInt("failed", 0)
    return ResultadoEnvioCola(o.optInt("synced", 0), fallidas, errores)
}

/**
 * Los mensajes del servidor al rechazar una venta guardada, dichos para el cajero. Si el servidor ya habló en español se
 * respeta tal cual; los textos en inglés («Session not found», «held by another user») se traducen a lo que hay que hacer.
 */
fun motivoDeRechazoSync(errores: List<String>): String {
    val crudo = errores.firstOrNull().orEmpty().trim()
    if (crudo.isEmpty()) return "El servidor no aceptó la venta. Avisa a tu supervisor."
    if (parecenEspanol(crudo)) return crudo.take(140)
    val t = crudo.lowercase()
    return when {
        "session" in t -> "El turno de esa venta ya no existe en el servidor. Avisa a tu supervisor."
        "hold" in t || "held" in t || "available" in t || "sold out" in t -> "Los lugares ya no estaban disponibles. Avisa a tu supervisor."
        else -> "El servidor no aceptó la venta. Avisa a tu supervisor."
    }
}

// ───────────────────────── Qué se puede vender sin señal ─────────────────────────

object VentaSinSenal {
    const val PIE_REINTENTANDO = "Sin señal · reintentando…"
    const val SE_ENVIA_SOLA = "Se envía sola cuando vuelva la señal."
    const val TOTAL_ESTIMADO = "Total estimado: el servidor lo confirma al enviar la venta."
    const val SOLO_EFECTIVO = "Sin señal solo se vende en efectivo."

    /** Null si esta venta puede guardarse sin señal; si no, por qué no (en palabras de ventanilla). */
    fun razonQueNoPuede(venta: PosVenta): String? = when {
        // Un asiento exacto lo puede vender otro aparato mientras no hay señal: sin ella solo se vende por zona.
        venta.asientos.isNotEmpty() -> "Elegir el asiento necesita señal. Sin ella se vende por zona y cantidad."
        venta.cortesia -> "Las cortesías piden el PIN del gerente y necesitan señal."
        venta.codigoPromo.isNotBlank() -> "Los códigos de descuento necesitan señal."
        venta.metodo != MetodoPago.EFECTIVO -> SOLO_EFECTIVO
        venta.tipos.values.any { it > 0 } -> "Los boletos con descuento necesitan señal."
        else -> null
    }

    /**
     * El total que se le dice al cliente sin señal. Si hay una cotización del servidor para esta misma venta se usa tal cual
     * (`aproximado` falso); si no, el precio por boleto de la última cotización de la zona (cargos e IVA incluidos) y, a falta
     * de ella, el precio de lista (que puede no traer cargos).
     */
    fun estimar(totalCotizado: Double?, porBoletoUltimo: Double?, precioLista: Double, cantidad: Int): EstimadoSinSenal {
        if (totalCotizado != null) return EstimadoSinSenal(redondear2(totalCotizado), aproximado = false)
        val porBoleto = porBoletoUltimo ?: precioLista
        return EstimadoSinSenal(redondear2(porBoleto * cantidad), aproximado = true)
    }

    /** El «por boleto» de una cotización normal (una zona, sin descuentos): el total entre los boletos. */
    fun porBoleto(total: Double, cantidad: Int): Double? = if (cantidad > 0 && total > 0) total / cantidad else null

    /** «3 por enviar», «1 por enviar». */
    fun textoPendientes(n: Int): String = "$n por enviar"

    /** Con ventas sin enviar el corte no cuadra con el servidor: no se cierra el turno hasta que se envíen. */
    fun textoNoCerrar(n: Int): String =
        if (n == 1) "Hay 1 venta sin enviar. Espera a que se envíe antes de cerrar el turno."
        else "Hay $n ventas sin enviar. Espera a que se envíen antes de cerrar el turno."
}

data class EstimadoSinSenal(val total: Double, val aproximado: Boolean)
