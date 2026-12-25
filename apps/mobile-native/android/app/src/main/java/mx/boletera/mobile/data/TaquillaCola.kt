package mx.boletera.mobile.data

import android.content.Context
import java.net.ConnectException
import java.net.NoRouteToHostException
import java.net.SocketTimeoutException
import java.net.UnknownHostException
import javax.net.ssl.SSLHandshakeException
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
    /**
     * Por qué el servidor no la registró, tal como lo dijo (código, folio, cifras). Con esto la venta está «por revisar»: se queda en
     * la cola hasta que el cajero la resuelva y NUNCA se reintenta sola. Null en una venta que solo espera señal; las guardadas por
     * una versión anterior no lo traen (su `error` basta).
     */
    val revision: RevisionDeVenta? = null,
    /**
     * Solo en una venta «en proceso» (`ORDER_PENDING`): cuándo empezó, cuántas veces volvió a contestar lo mismo y cuándo toca el
     * siguiente reintento. Null en cualquier otra.
     */
    val seguimiento: SeguimientoDeVenta? = null,
) {
    /** ¿El servidor la rechazó y espera una acción del cajero? Cuenta también el `error` que dejaba la versión anterior. */
    val porRevisar: Boolean get() = revision != null || error != null

    /**
     * ¿El servidor todavía la está terminando (`ORDER_PENDING`)? No es un rechazo: se reenvía sola, espaciada y con la misma
     * `clientSaleId`, y el cajero no la puede dar por resuelta (puede completarse en el servidor).
     */
    val enProceso: Boolean get() = revision?.codigo == CodigosDeCobro.EN_PROCESO

    /** «Por revisar» que SÍ pide una acción del cajero (devolver, confirmar el total, resolver): las «en proceso» no. */
    val porRevisarConAccion: Boolean get() = porRevisar && !enProceso

    /** La revisión de esta venta; una venta marcada por la versión anterior se lee como «otro» motivo con su `error`. */
    fun revisionEfectiva(): RevisionDeVenta? = revision ?: error?.let { RevisionDeVenta(codigo = null, mensaje = it) }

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
            if (revision != null) j.put("revision", revision.aJson())
            if (seguimiento != null) j.put("seguimiento", seguimiento.aJson())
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
                revision = RevisionDeVenta.deJson(j.optJSONObject("revision")),
                seguimiento = SeguimientoDeVenta.deJson(j.optJSONObject("seguimiento")),
            )
        }
    }
}

/**
 * El rastro de una venta que el servidor todavía está terminando (`ORDER_PENDING`), igual que en el iPhone (`TaquillaSeguimiento`).
 * Todo en milisegundos del reloj del teléfono.
 */
data class SeguimientoDeVenta(
    /** Cuándo contestó «sigue en proceso» por primera vez. */
    val desdeMs: Long,
    /** Cuántas veces volvió a contestar lo mismo después de la primera. */
    val reintentos: Int,
    /** El último envío (o su respuesta): de aquí cuentan los 5 s entre envíos y la espera del siguiente. */
    val ultimaMs: Long,
    /** Antes de esto no se reenvía sola. */
    val proximoMs: Long,
) {
    /** ¿Toca el reintento automático? También si el reloj se atrasó (el `proximo` quedó más lejos que cualquier espera). */
    fun tocaReintentar(ahoraMs: Long): Boolean = ahoraMs >= proximoMs || proximoMs - ahoraMs > ESPERAS_MS.last()

    /** «Reintentar ahora»: sin esperar al plazo, pero con 5 s entre envíos de la misma venta (y con el reloj atrasado, sí). */
    fun puedeReintentarYa(ahoraMs: Long): Boolean = ahoraMs < ultimaMs || ahoraMs - ultimaMs >= ESPERA_MINIMA_MS

    /**
     * Se acaba de mandar la venta (sea cual sea la respuesta, incluso un fallo de red o un 5xx): cuentan los 5 s y vuelve a esperar
     * su turno. Si la respuesta es otra vez «en proceso», [despuesDeOtraRespuesta] recalcula con un reintento más.
     */
    fun anotarEnvio(ahoraMs: Long): SeguimientoDeVenta = copy(ultimaMs = ahoraMs, proximoMs = ahoraMs + espera(reintentos))

    /** ¿Ya pasaron los plazos para que un supervisor cierre la caja con esta venta todavía en proceso? */
    fun plazoCumplido(ahoraMs: Long): Boolean = ahoraMs - desdeMs > PLAZO_PARA_CERRAR_MS && reintentos >= REINTENTOS_PARA_CERRAR

    fun aJson(): JSONObject = JSONObject()
        .put("desdeMs", desdeMs)
        .put("reintentos", reintentos)
        .put("ultimaMs", ultimaMs)
        .put("proximoMs", proximoMs)

    companion object {
        /** Espera entre reintentos automáticos: 15 s, 30 s, 1 min, 2 min y luego cada 5 min. */
        val ESPERAS_MS: List<Long> = listOf(15_000L, 30_000L, 60_000L, 120_000L, 300_000L)

        /** Entre dos envíos de la misma venta (incluido «Reintentar ahora») pasan al menos 5 s. */
        const val ESPERA_MINIMA_MS = 5_000L

        /** Para que un supervisor cierre con la venta todavía en proceso: más de 15 minutos y al menos 3 reintentos. */
        const val PLAZO_PARA_CERRAR_MS = 15 * 60_000L
        const val REINTENTOS_PARA_CERRAR = 3

        fun espera(reintentos: Int): Long = ESPERAS_MS[reintentos.coerceIn(0, ESPERAS_MS.lastIndex)]

        /** El seguimiento después de una respuesta más de «sigue en proceso» (la primera arranca en 0 reintentos). */
        fun despuesDeOtraRespuesta(anterior: SeguimientoDeVenta?, ahoraMs: Long): SeguimientoDeVenta {
            val reintentos = anterior?.let { it.reintentos + 1 } ?: 0
            return SeguimientoDeVenta(
                desdeMs = anterior?.desdeMs ?: ahoraMs,
                reintentos = reintentos,
                ultimaMs = ahoraMs,
                proximoMs = ahoraMs + espera(reintentos),
            )
        }

        fun deJson(j: JSONObject?): SeguimientoDeVenta? {
            if (j == null || !j.has("desdeMs")) return null
            return SeguimientoDeVenta(
                desdeMs = j.optLong("desdeMs", 0L),
                reintentos = j.optInt("reintentos", 0),
                ultimaMs = j.optLong("ultimaMs", 0L),
                proximoMs = j.optLong("proximoMs", 0L),
            )
        }
    }
}

/**
 * ¿Esta venta debe salir en este envío?
 *  - «Por revisar» con acción (total cambiado, por devolver, venta fallida, otro rechazo): nunca sola.
 *  - «En proceso»: sola cuando toca su turno; con [manual] («Reintentar ahora») sin esperar al plazo, pero con 5 s entre envíos de
 *    la misma venta (un doble toque no manda dos).
 *  - Sin respuesta todavía (esperando señal o un error técnico): sí.
 */
fun puedeEnviarse(venta: VentaEnCola, ahoraMs: Long, manual: Boolean = false): Boolean = when {
    venta.enProceso -> {
        val s = venta.seguimiento
        s == null || (if (manual) s.puedeReintentarYa(ahoraMs) else s.tocaReintentar(ahoraMs))
    }
    venta.porRevisar -> false
    else -> true
}

/**
 * Un supervisor puede cerrar la caja (con su PIN de gerente) solo si TODO lo que bloquea el cierre son ventas «en proceso» que ya
 * pasaron los plazos. Una venta sin enviar, una «por revisar» con acción o una en proceso reciente siguen bloqueando.
 */
fun puedeCerrarConSupervisor(ventas: List<VentaEnCola>, ahoraMs: Long): Boolean =
    ventas.isNotEmpty() && ventas.all { it.enProceso && it.seguimiento?.plazoCumplido(ahoraMs) == true }

/**
 * Por qué una venta guardada sin señal quedó «por revisar»: lo que dijo el servidor, con las mismas llaves del API (`code`,
 * `message`, `publicId`, `refundAmount`, `expectedTotal`, `total`, `currency`, `paymentMethod`) para leerlo con el mismo contrato
 * que el cobro directo. El cliente ya pagó en efectivo: esta venta nunca se descarta sola.
 */
data class RevisionDeVenta(
    val codigo: String?,
    val mensaje: String,
    val publicId: String? = null,
    val montoADevolver: Double? = null,
    val totalEsperado: Double? = null,
    val total: Double? = null,
    val moneda: String? = null,
    val metodoDePago: String? = null,
    val marcadaMs: Long = 0L,
) {
    fun aJson(): JSONObject = JSONObject().put("message", mensaje).also { j ->
        if (codigo != null) j.put("code", codigo)
        if (publicId != null) j.put("publicId", publicId)
        if (montoADevolver != null) j.put("refundAmount", montoADevolver)
        if (totalEsperado != null) j.put("expectedTotal", totalEsperado)
        if (total != null) j.put("total", total)
        if (moneda != null) j.put("currency", moneda)
        if (metodoDePago != null) j.put("paymentMethod", metodoDePago)
        if (marcadaMs != 0L) j.put("markedMs", marcadaMs)
    }

    /** El conflicto que describe (null si el servidor no dio un código conocido ni cifras válidas): decide consejo y botón. */
    fun conflicto(): ConflictoDeCobro? = conflictoDeCobroDeCuerpo(aJson())

    companion object {
        fun deJson(j: JSONObject?): RevisionDeVenta? {
            if (j == null) return null
            val mensaje = j.textoDeCobro("message") ?: return null
            return RevisionDeVenta(
                codigo = j.textoDeCobro("code"),
                mensaje = mensaje,
                publicId = j.textoDeCobro("publicId"),
                montoADevolver = j.numeroDeCobro("refundAmount"),
                totalEsperado = j.numeroDeCobro("expectedTotal"),
                total = j.numeroDeCobro("total"),
                moneda = j.textoDeCobro("currency"),
                metodoDePago = j.textoDeCobro("paymentMethod"),
                marcadaMs = if (j.has("markedMs")) j.optLong("markedMs", 0L) else 0L,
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

    /** Las que siguen en camino: esperan señal o al servidor y se reenvían solas. */
    fun enCamino(): List<VentaEnCola> = todas().filterNot { it.porRevisar }

    /** Las que el servidor rechazó o todavía está terminando: salen de aquí solo con la acción del cajero o cuando el servidor las acepta. */
    fun porRevisar(): List<VentaEnCola> = todas().filter { it.porRevisar }

    /** Las que el servidor todavía está terminando (`ORDER_PENDING`): salen solas, espaciadas, con la misma clave. */
    fun enProceso(): List<VentaEnCola> = todas().filter { it.enProceso }

    /** Las «por revisar» que piden una acción del cajero: las «en proceso» no se resuelven a mano. */
    fun porRevisarConAccion(): List<VentaEnCola> = todas().filter { it.porRevisarConAccion }

    /** Lo que el envío automático tiene que atender: lo que espera señal y lo que está en proceso. */
    fun hayQueEnviar(): Boolean = todas().any { !it.porRevisar || it.enProceso }

    /** Las que salen en este envío (ver [puedeEnviarse]); con [soloId] solo esa venta. */
    fun paraEnviar(ahoraMs: Long, soloId: String? = null, manual: Boolean = false): List<VentaEnCola> =
        todas().filter { (soloId == null || it.clientSaleId == soloId) && puedeEnviarse(it, ahoraMs, manual) }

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
        marcarPorRevisar(clientSaleId, RevisionDeVenta(codigo = null, mensaje = motivo))
    }

    /** La marca «Por revisar» con el motivo estructurado del servidor. La venta sigue guardada, intacta, con su `clientSaleId`. */
    fun marcarPorRevisar(clientSaleId: String, revision: RevisionDeVenta, ahoraMs: Long = System.currentTimeMillis()) {
        // «En proceso» no es un rechazo: lleva su propio rastro (cuándo empezó y cuándo toca reintentar).
        if (revision.codigo == CodigosDeCobro.EN_PROCESO) {
            marcarEnProceso(clientSaleId, revision, ahoraMs)
            return
        }
        guardar(
            todas().map {
                // Otra causa de rechazo: ya no está «en proceso».
                if (it.clientSaleId == clientSaleId) {
                    it.copy(intentos = it.intentos + 1, error = revision.mensaje, revision = revision, seguimiento = null)
                } else {
                    it
                }
            },
        )
    }

    /**
     * `ORDER_PENDING`: el servidor todavía puede completar la venta. Se anota cuándo empezó a estar en proceso, cuántas veces volvió
     * a contestar lo mismo y cuándo toca el siguiente envío; la venta sigue en la cola con su misma `clientSaleId`. [reemplazo] es la
     * misma venta con el total ya confirmado (se guarda para que los reintentos lleven el total nuevo).
     */
    fun marcarEnProceso(clientSaleId: String, revision: RevisionDeVenta, ahoraMs: Long, reemplazo: VentaEnCola? = null) {
        guardar(
            todas().map {
                if (it.clientSaleId != clientSaleId) {
                    it
                } else {
                    val base = reemplazo?.takeIf { r -> r.clientSaleId == clientSaleId } ?: it
                    base.copy(
                        intentos = it.intentos + 1,
                        error = null,
                        revision = revision,
                        seguimiento = SeguimientoDeVenta.despuesDeOtraRespuesta(if (it.enProceso) it.seguimiento else null, ahoraMs),
                    )
                }
            },
        )
    }

    /** Una venta «en proceso» se acaba de mandar: cuentan los 5 s y su espera (ver [SeguimientoDeVenta.anotarEnvio]). */
    fun anotarEnvio(clientSaleId: String, ahoraMs: Long) {
        guardar(
            todas().map { v ->
                val s = v.seguimiento
                if (v.clientSaleId == clientSaleId && s != null) v.copy(seguimiento = s.anotarEnvio(ahoraMs)) else v
            },
        )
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

/** Una venta que `offline/sync` no subió (`failures[]`): el código y las cifras del 409 de esa venta. */
data class FallaDeEnvio(
    val clientSaleId: String?,
    /** `SETTLEMENT_REFUND_REQUIRED`, `ORDER_FAILED`, `ORDER_PENDING`, `ORDER_TOTAL_CHANGED`… si el servidor lo mandó. */
    val codigo: String?,
    val mensaje: String,
    val publicId: String?,
    val montoADevolver: Double?,
    val moneda: String?,
    val metodoDePago: String?,
    val totalEsperado: Double?,
    val total: Double?,
)

/**
 * Lo que contestó `offline/sync` para una venta. `fallas` es aditivo: un API anterior solo trae `errors` (texto) y entonces cada
 * texto es una venta que no subió. `legible` es falso si la respuesta no era un JSON (un portal de red, un proxy): no se sabe qué
 * pasó con la venta y se reintenta.
 */
data class ResultadoEnvioCola(
    val enviadas: Int,
    val rechazadas: Int,
    val errores: List<String>,
    val fallas: List<FallaDeEnvio> = emptyList(),
    val legible: Boolean = true,
) {
    /** Se envió una sola venta: aceptada si el servidor la contó como sincronizada. */
    val aceptada: Boolean get() = enviadas >= 1 && rechazadas == 0
}

internal fun fallaDeJson(o: JSONObject): FallaDeEnvio = FallaDeEnvio(
    clientSaleId = o.textoDeCobro("clientSaleId"),
    codigo = o.textoDeCobro("code"),
    mensaje = o.textoDeCobro("message").orEmpty(),
    publicId = o.textoDeCobro("publicId"),
    montoADevolver = o.numeroDeCobro("refundAmount"),
    moneda = o.textoDeCobro("currency"),
    metodoDePago = o.textoDeCobro("paymentMethod"),
    totalEsperado = o.numeroDeCobro("expectedTotal"),
    total = o.numeroDeCobro("total"),
)

internal fun parseResultadoEnvioCola(raw: String): ResultadoEnvioCola {
    val o = runCatching { JSONObject(raw) }.getOrNull()
        ?: return ResultadoEnvioCola(0, 1, listOf("Respuesta ilegible"), emptyList(), legible = false)
    val errores = o.optJSONArray("errors")?.let { a -> (0 until a.length()).map { a.optString(it) } }.orEmpty()
    val fallas = o.optJSONArray("failures")?.let { a -> (0 until a.length()).mapNotNull { i -> a.optJSONObject(i)?.let(::fallaDeJson) } }.orEmpty()
    // `failed` es un número en el API, pero tolera una lista por si cambia.
    val fallidas = if (o.opt("failed") is JSONArray) o.optJSONArray("failed")?.length() ?: 0 else o.optInt("failed", 0)
    return ResultadoEnvioCola(o.optInt("synced", 0), fallidas, errores, fallas)
}

/** Qué hacer con una venta guardada según lo que contestó el servidor. */
sealed interface DestinoDeEnvio {
    /** Subió de verdad (la orden salió): se quita de la cola. */
    data object Subida : DestinoDeEnvio

    /**
     * Un error técnico que consta que no llegó al servidor (la respuesta no es suya: un portal de red, un proxy caído): la venta no se
     * registró. Se queda en la cola SIN marcar y se reintenta sola con la misma `clientSaleId`; nunca se le ofrece «Ya la resolví».
     */
    data object ErrorTecnico : DestinoDeEnvio

    /** El servidor todavía la está terminando (`ORDER_PENDING`): «en proceso», se reenvía sola, espaciada, con la misma clave. */
    data class EnProceso(val revision: RevisionDeVenta) : DestinoDeEnvio

    /** El servidor la rechazó con un código de negocio: se queda en la cola marcada «Por revisar» y espera al cajero. */
    data class PorRevisar(val revision: RevisionDeVenta) : DestinoDeEnvio
}

private val FOLIO_EN_PROCESO = Regex("""venta\s+([A-Za-z0-9-]+)\s+sigue en proceso""", RegexOption.IGNORE_CASE)

/** La revisión «en proceso» de una venta (`ORDER_PENDING`): el aviso lo pone [consejoPorRevisar]; aquí va el folio si el servidor lo dio. */
private fun revisionEnProceso(falla: FallaDeEnvio?, ahoraMs: Long): RevisionDeVenta {
    val folio = falla?.publicId ?: falla?.mensaje?.let { FOLIO_EN_PROCESO.find(it)?.groupValues?.get(1) }
    return RevisionDeVenta(
        codigo = CodigosDeCobro.EN_PROCESO,
        mensaje = falla?.mensaje?.takeIf { it.isNotBlank() } ?: ORDER_PENDING_ADVICE,
        publicId = folio,
        marcadaMs = ahoraMs,
    )
}

private fun FallaDeEnvio.diceQueSigueEnProceso(): Boolean =
    codigo == CodigosDeCobro.EN_PROCESO || (codigo == null && FOLIO_EN_PROCESO.containsMatchIn(mensaje))

/**
 * Una venta se quita de la cola SOLO si el servidor la contó como subida. Regla de Adam (25-12-2026): si no se sabe qué pasó con la
 * venta queda «por revisar»; «error técnico» (se reintenta sola, sin marcar) solo si consta que no llegó al servidor.
 *  - Respuesta ilegible: no se sabe si llegó (un proxy pudo contestar después de que el API cobró) → «en proceso» sin confirmar,
 *    con la misma clave. El portal de wifi que redirige a otro dominio ya llega como falla sin conexión (ApiClient).
 *  - `ORDER_PENDING`: el servidor todavía la puede completar → «en proceso» (se reenvía sola, espaciada, con la misma clave).
 *  - Cualquier otra respuesta del API que no es una subida (un rechazo con `code`, una falla sin `code`, solo `errors` de texto o
 *    nada que decir): no consta que no se registró → «por revisar» con su motivo. Ya está cobrada al cliente: nunca se descarta.
 */
fun destinoDeEnvio(r: ResultadoEnvioCola, clientSaleId: String, ahoraMs: Long): DestinoDeEnvio {
    if (!r.legible) return destinoSinConfirmar("la respuesta no se pudo leer", ahoraMs)
    if (r.enviadas >= 1 && r.rechazadas == 0 && r.fallas.isEmpty()) return DestinoDeEnvio.Subida
    val falla = r.fallas.firstOrNull { it.clientSaleId == clientSaleId } ?: r.fallas.firstOrNull()
    if (falla == null) {
        // Un API anterior solo trae `errors` (texto). «sigue en proceso» con folio es `ORDER_PENDING`; lo demás, «por revisar».
        val folio = r.errores.firstOrNull()?.let { FOLIO_EN_PROCESO.find(it) }
        return if (folio != null) {
            DestinoDeEnvio.EnProceso(
                RevisionDeVenta(CodigosDeCobro.EN_PROCESO, r.errores.first(), publicId = folio.groupValues[1], marcadaMs = ahoraMs),
            )
        } else {
            DestinoDeEnvio.PorRevisar(RevisionDeVenta(codigo = null, mensaje = motivoDeRechazoSync(r.errores), marcadaMs = ahoraMs))
        }
    }
    if (falla.diceQueSigueEnProceso()) return DestinoDeEnvio.EnProceso(revisionEnProceso(falla, ahoraMs))
    // Con o sin `code`: no consta que no se registró. «Por revisar» con su motivo (sin `code` no hay conflicto que resolver).
    val texto = falla.mensaje.takeIf { it.isNotBlank() } ?: r.errores.firstOrNull().orEmpty()
    return DestinoDeEnvio.PorRevisar(
        RevisionDeVenta(
            codigo = falla.codigo,
            mensaje = motivoDeRechazoSync(listOf(texto)),
            publicId = falla.publicId,
            montoADevolver = falla.montoADevolver,
            totalEsperado = falla.totalEsperado,
            total = falla.total,
            moneda = falla.moneda,
            metodoDePago = falla.metodoDePago,
            marcadaMs = ahoraMs,
        ),
    )
}

/** La revisión de un rechazo HTTP del `offline/sync` (un 4xx): el cuerpo, si trae un código conocido, y el mensaje en español. */
fun revisionDeRechazoHttp(cuerpo: String?, mensaje: String, ahoraMs: Long): RevisionDeVenta {
    val falla = cuerpo?.let { runCatching { JSONObject(it) }.getOrNull() }?.let(::fallaDeJson)
    return RevisionDeVenta(
        codigo = falla?.codigo,
        mensaje = mensaje,
        publicId = falla?.publicId,
        montoADevolver = falla?.montoADevolver,
        totalEsperado = falla?.totalEsperado,
        total = falla?.total,
        moneda = falla?.moneda,
        metodoDePago = falla?.metodoDePago,
        marcadaMs = ahoraMs,
    )
}

/**
 * Un 4xx definitivo del `offline/sync` (no un 5xx, 408 ni 429, que son técnicos): «por revisar», salvo que el cuerpo diga
 * `ORDER_PENDING` (entonces la venta sigue «en proceso»).
 */
fun destinoDeRechazoHttp(cuerpo: String?, mensaje: String, ahoraMs: Long): DestinoDeEnvio {
    val revision = revisionDeRechazoHttp(cuerpo, mensaje, ahoraMs)
    return if (revision.codigo == CodigosDeCobro.EN_PROCESO) {
        DestinoDeEnvio.EnProceso(revision.copy(publicId = revision.publicId ?: FOLIO_EN_PROCESO.find(mensaje)?.groupValues?.get(1)))
    } else {
        DestinoDeEnvio.PorRevisar(revision)
    }
}

// ───────────────────────── «Por revisar» en el Corte ─────────────────────────

enum class AccionPorRevisar {
    /** Había que devolver dinero y ya se devolvió. */
    YA_DEVOLVI,

    /** El total cambió: se confirma el nuevo con el cliente y se reenvía la MISMA venta. */
    CONFIRMAR_Y_ENVIAR,

    /** Cualquier otro caso: el cajero lo resolvió con el cliente. */
    YA_LA_RESOLVI,

    /** El servidor todavía la está terminando (`ORDER_PENDING`): solo se puede volver a enviar; nunca se da por resuelta. */
    REINTENTAR_AHORA,
}

/** Lo que enseña la tarjeta de una venta por revisar. */
data class FilaPorRevisar(
    val clientSaleId: String,
    /** Nombre o correo del comprador; «Sin nombre» si la venta no lo trae. */
    val cliente: String,
    /** Qué se vendió («2 × Platea baja»); vacío si la venta no lo trae. */
    val resumen: String,
    val monto: Double,
    val horaMs: Long,
    /** Qué hacer (`consejoPorRevisar`). */
    val consejo: String,
    /** El botón (`etiquetaPorRevisar`). */
    val etiqueta: String,
    val accion: AccionPorRevisar,
    /** La pregunta de una línea antes de quitar la venta de la lista; null si la acción reenvía (el botón ya dice qué pasa). */
    val pregunta: String?,
    val conflicto: ConflictoDeCobro?,
    /** El folio que dio el servidor (`BT-12`), si lo dio. */
    val folio: String? = null,
    /** ¿Sigue «en proceso» en el servidor? Tarjeta neutral «En proceso»: sin ícono de error ni «avisa a tu supervisor». */
    val enProceso: Boolean = false,
)

fun filaPorRevisar(v: VentaEnCola, formato: (Double) -> String = ::dinero): FilaPorRevisar {
    val conflicto = v.revisionEfectiva()?.conflicto()
    val accion = when (conflicto) {
        is ConflictoDeCobro.PorDevolver -> AccionPorRevisar.YA_DEVOLVI
        is ConflictoDeCobro.TotalCambiado -> AccionPorRevisar.CONFIRMAR_Y_ENVIAR
        is ConflictoDeCobro.EnProceso -> AccionPorRevisar.REINTENTAR_AHORA
        else -> AccionPorRevisar.YA_LA_RESOLVI
    }
    val pregunta = when (conflicto) {
        is ConflictoDeCobro.PorDevolver -> "¿Ya le devolviste ${formato(conflicto.monto)} al cliente?"
        is ConflictoDeCobro.TotalCambiado -> null
        // Una venta en proceso no se da por resuelta: no hay pregunta ni «Ya la resolví».
        is ConflictoDeCobro.EnProceso -> null
        else -> "¿Ya resolviste esta venta con el cliente?"
    }
    val datos = runCatching { JSONObject(v.checkoutData) }.getOrNull()
    val cliente = datos?.textoDeCobro("buyerName") ?: datos?.textoDeCobro("buyerEmail") ?: "Sin nombre"
    return FilaPorRevisar(
        clientSaleId = v.clientSaleId,
        cliente = cliente,
        resumen = v.resumen,
        monto = v.total,
        horaMs = v.creadaMs,
        consejo = consejoPorRevisar(conflicto, v.total, formato),
        etiqueta = etiquetaPorRevisar(conflicto, formato),
        accion = accion,
        pregunta = pregunta,
        conflicto = conflicto,
        folio = v.revisionEfectiva()?.publicId,
        enProceso = conflicto is ConflictoDeCobro.EnProceso,
    )
}

/** «Ana Pérez · $500.00 · 16:05 · BT-12»: quién, cuánto, a qué hora y el folio (si el servidor lo dio) de una venta por revisar. */
fun lineaPorRevisar(fila: FilaPorRevisar, formato: (Double) -> String = ::dinero, hora: (Long) -> String = FormatoEquipo::horaMx24): String =
    listOfNotNull(
        fila.cliente.takeIf { it.isNotBlank() },
        formato(fila.monto),
        if (fila.horaMs > 0L) hora(fila.horaMs) else null,
        fila.folio?.takeIf { it.isNotBlank() },
    ).joinToString(" · ")

/**
 * La misma venta con el total nuevo ya confirmado con el cliente: `expectedTotal` = el total que pide ahora el servidor, el efectivo
 * recibido sube lo que haga falta y el cambio se recalcula. La `clientSaleId` no cambia: es la misma venta, no una nueva.
 */
fun VentaEnCola.conTotalConfirmado(conflicto: ConflictoDeCobro.TotalCambiado): VentaEnCola {
    val r = reenvioTrasConfirmar(InstantaneaDeVenta(MetodoPago.EFECTIVO, conflicto.esperado, efectivoRecibido = recibido), conflicto)
    val nuevoRecibido = r.efectivoRecibido
    val nuevoCambio = nuevoRecibido?.let { redondear2(maxOf(0.0, it - r.totalEsperado)) }
    val datos = JSONObject(checkoutData).put("expectedTotal", r.totalEsperado)
    if (nuevoRecibido != null) {
        datos.put("cashReceived", nuevoRecibido)
        datos.put("changeGiven", nuevoCambio ?: 0.0)
    }
    return copy(
        checkoutData = datos.toString(),
        total = r.totalEsperado,
        estimado = false,
        recibido = nuevoRecibido,
        cambio = nuevoCambio,
        error = null,
        revision = null,
        seguimiento = null,
    )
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
    const val GUARDADA_TITULO = "Venta guardada"

    /** Los boletos no se dan hasta que el servidor confirme la venta (mismo texto que iOS). */
    const val GUARDADA_DETALLE =
        "Sin señal: la venta quedó en este teléfono y se envía sola cuando vuelva. Los boletos se entregan después."

    /** El encabezado al terminar la venta: sin enviar todavía no es un cobro confirmado (como iOS). */
    fun encabezado(sinEnviar: Boolean, cortesia: Boolean): String = when {
        sinEnviar -> GUARDADA_TITULO
        cortesia -> "CORTESÍA"
        else -> "COBRADO"
    }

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

    /** «2 por revisar»: las que el servidor rechazó y esperan al cajero. */
    fun textoPorRevisar(n: Int): String = "$n por revisar"

    /** Con ventas sin enviar el corte no cuadra con el servidor: no se cierra el turno hasta que se envíen. */
    fun textoNoCerrar(n: Int): String =
        if (n == 1) "Hay 1 venta sin enviar. Espera a que se envíe antes de cerrar el turno."
        else "Hay $n ventas sin enviar. Espera a que se envíen antes de cerrar el turno."

    /** Una venta por revisar ya está cobrada al cliente: el efectivo del corte no cuadra hasta resolverla. */
    fun textoNoCerrarPorRevisar(n: Int): String =
        if (n == 1) "Hay 1 venta por revisar. Resuélvela aquí antes de cerrar el turno."
        else "Hay $n ventas por revisar. Resuélvelas aquí antes de cerrar el turno."

    /** «2 en proceso»: las que el servidor todavía está terminando. */
    fun textoEnProceso(n: Int): String = "$n en proceso"

    /** Lo que se le explica a quien tiene SOLO ventas en proceso (si hay otras por revisar manda [AYUDA_POR_REVISAR] o [AYUDA_MEZCLADA]). */
    const val AYUDA_EN_PROCESO =
        "El servidor todavía está terminando estas ventas. Se envían solas; no devuelvas ni cobres otra vez. Mientras estén aquí no se puede cerrar la caja; si pasan 15 minutos, un supervisor puede cerrar con su PIN."

    /** Con una mezcla (algunas en proceso y otras que piden al cajero) la ayuda lo dice: las primeras se envían solas. */
    const val AYUDA_MEZCLADA =
        "El cliente ya pagó y el servidor no registró estas ventas. No se borran: resuelve cada una (las que siguen en proceso se envían solas; no devuelvas ni cobres otra vez). Mientras estén aquí no se puede cerrar la caja."

    const val AYUDA_POR_REVISAR =
        "El cliente ya pagó y el servidor no registró estas ventas. No se borran ni se envían solas: resuélvelas una por una. Mientras estén aquí no se puede cerrar la caja."

    fun ayudaDelCortePorRevisar(enProceso: Int, total: Int): String = when {
        total > 0 && enProceso >= total -> AYUDA_EN_PROCESO
        enProceso > 0 -> AYUDA_MEZCLADA
        else -> AYUDA_POR_REVISAR
    }

    fun tituloDelCortePorRevisar(n: Int): String = if (n == 1) "1 venta por revisar" else "$n ventas por revisar"

    // ── Cerrar la caja con ventas todavía en proceso (un supervisor, con su PIN de gerente) ──

    /** El aviso de «Cerrar turno» cuando lo único que lo bloquea son ventas todavía en proceso y ya pasaron los plazos. */
    fun avisoCierreConSupervisor(n: Int): String {
        val cuantas = if (n == 1) "1 venta todavía en proceso" else "$n ventas todavía en proceso"
        return "Hay $cuantas en el servidor. Un supervisor puede cerrar con su PIN: quedan «Por revisar»."
    }

    const val BOTON_CERRAR_CON_SUPERVISOR = "Cerrar con supervisor"

    const val CAMPO_PIN_SUPERVISOR =
        "Un supervisor autoriza este cierre con su PIN de gerente. Las ventas en proceso quedan «Por revisar»: no se borran ni se dan por vendidas o devueltas."

    const val ERROR_PIN_SUPERVISOR_VACIO = "Un supervisor tiene que escribir su PIN de gerente para cerrar con ventas en proceso."
    const val ERROR_PIN_SUPERVISOR_INCORRECTO = "PIN de gerente incorrecto. Pídeselo al supervisor e inténtalo otra vez."
    const val ERROR_ENVIO_EN_CURSO = "Se está enviando una venta. Espera un momento e inténtalo otra vez."
    const val ERROR_COLA_CAMBIO = "La cola de ventas cambió. Revisa el corte e inténtalo de nuevo."
}

data class EstimadoSinSenal(val total: Double, val aproximado: Boolean)

// ───────────── Cuando el envío falla: ¿consta que no llegó? (coordinador, 25-12-2026) ─────────────
//
// Que la respuesta no venga de nuestro servidor NO prueba que la venta no llegó: un 502/504 de Cloudflare o del proxy, o un tiempo
// de lectura agotado, pueden salir después de que la API ya la registró. Solo cuenta como «no llegó» (error técnico, reintento
// silencioso) si no hubo conexión o fue un portal de wifi. Todo lo demás queda «en proceso» sin confirmar, en «Por revisar», con la
// misma `clientSaleId`: se reenvía sola y con «Reintentar ahora», nunca se da por resuelta a mano y el servidor no la cobra dos veces.

/** Consta que la venta no llegó al servidor: no hubo conexión (nombre, conexión, plazo de CONECTAR, TLS interceptado) o un portal. */
fun noLlegoAlServidor(e: Throwable): Boolean = when (e) {
    // `code == 0`: el ApiClient vio un portal de red (redirección a otro dominio) o una falla antes de mandar nada.
    is ApiException -> e.code == 0
    is UnknownHostException, is ConnectException, is NoRouteToHostException, is SSLHandshakeException -> true
    // OkHttp: «failed to connect to …» / «connect timed out» = nunca se conectó; «timeout» / «Read timed out» = ya se mandó.
    is SocketTimeoutException -> e.message.orEmpty().contains("connect", ignoreCase = true)
    else -> false
}

/** «En proceso» sin confirmar: no se sabe si llegó; se reenvía con la misma clave hasta que el servidor conteste algo claro. */
fun destinoSinConfirmar(motivo: String, ahoraMs: Long): DestinoDeEnvio.EnProceso = DestinoDeEnvio.EnProceso(
    RevisionDeVenta(
        codigo = CodigosDeCobro.EN_PROCESO,
        mensaje = "No sabemos si la venta llegó al servidor ($motivo). Se vuelve a enviar sola con la misma clave: no se cobra dos veces.",
        marcadaMs = ahoraMs,
    ),
)

/**
 * El destino de una venta cuyo envío lanzó una excepción. `null` = un rechazo del servidor (4xx con cuerpo) que se trata con
 * [destinoDeRechazoHttp]. Un 429 es el límite de ritmo: el servidor no la procesó, así que se reintenta como error técnico.
 */
fun destinoDeFallaDeEnvio(e: Throwable, ahoraMs: Long): DestinoDeEnvio? = when {
    noLlegoAlServidor(e) -> DestinoDeEnvio.ErrorTecnico
    e is ApiException && e.code == 429 -> DestinoDeEnvio.ErrorTecnico
    e is ApiException && (e.code >= 500 || e.code == 408) -> destinoSinConfirmar("el servidor contestó ${e.code}", ahoraMs)
    e is ApiException -> null
    e is SocketTimeoutException -> destinoSinConfirmar("se agotó el tiempo de respuesta", ahoraMs)
    else -> destinoSinConfirmar("se cortó la conexión a medio envío", ahoraMs)
}
