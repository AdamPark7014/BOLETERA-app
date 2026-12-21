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
    /**
     * Por qué el servidor no la registró, tal como lo dijo (código, folio, cifras). Con esto la venta está «por revisar»: se queda en
     * la cola hasta que el cajero la resuelva y NUNCA se reintenta sola. Null en una venta que solo espera señal; las guardadas por
     * una versión anterior no lo traen (su `error` basta).
     */
    val revision: RevisionDeVenta? = null,
) {
    /** ¿El servidor la rechazó y espera una acción del cajero? Cuenta también el `error` que dejaba la versión anterior. */
    val porRevisar: Boolean get() = revision != null || error != null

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
            )
        }
    }
}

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

    /** Las que el servidor rechazó: solo el cajero las resuelve (nunca se reintentan solas ni se reenvían con otra clave). */
    fun porRevisar(): List<VentaEnCola> = todas().filter { it.porRevisar }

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
    fun marcarPorRevisar(clientSaleId: String, revision: RevisionDeVenta) {
        guardar(
            todas().map {
                if (it.clientSaleId == clientSaleId) it.copy(intentos = it.intentos + 1, error = revision.mensaje, revision = revision) else it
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

    /** El servidor sigue con ella (`ORDER_PENDING`) o no se supo qué pasó: se queda y se reintenta sola. */
    data object SigueEnProceso : DestinoDeEnvio

    /** El servidor la rechazó: se queda en la cola marcada «Por revisar» y espera al cajero. */
    data class PorRevisar(val revision: RevisionDeVenta) : DestinoDeEnvio
}

/**
 * Una venta se quita de la cola SOLO si el servidor la contó como subida. Cualquier otro rechazo (por devolver, venta fallida, total
 * cambiado, un 4xx, un texto desconocido) la deja marcada con su motivo: ya está cobrada al cliente y no se descarta en silencio.
 */
fun destinoDeEnvio(r: ResultadoEnvioCola, clientSaleId: String, ahoraMs: Long): DestinoDeEnvio {
    if (!r.legible) return DestinoDeEnvio.SigueEnProceso
    if (r.enviadas >= 1 && r.rechazadas == 0 && r.fallas.isEmpty()) return DestinoDeEnvio.Subida
    val falla = r.fallas.firstOrNull { it.clientSaleId == clientSaleId } ?: r.fallas.firstOrNull()
    if (falla?.codigo == CodigosDeCobro.EN_PROCESO) return DestinoDeEnvio.SigueEnProceso
    val texto = falla?.mensaje?.takeIf { it.isNotBlank() } ?: r.errores.firstOrNull().orEmpty()
    return DestinoDeEnvio.PorRevisar(
        RevisionDeVenta(
            codigo = falla?.codigo,
            mensaje = motivoDeRechazoSync(listOf(texto)),
            publicId = falla?.publicId,
            montoADevolver = falla?.montoADevolver,
            totalEsperado = falla?.totalEsperado,
            total = falla?.total,
            moneda = falla?.moneda,
            metodoDePago = falla?.metodoDePago,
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

// ───────────────────────── «Por revisar» en el Corte ─────────────────────────

enum class AccionPorRevisar {
    /** Había que devolver dinero y ya se devolvió. */
    YA_DEVOLVI,

    /** El total cambió: se confirma el nuevo con el cliente y se reenvía la MISMA venta. */
    CONFIRMAR_Y_ENVIAR,

    /** Cualquier otro caso: el cajero lo resolvió con el cliente. */
    YA_LA_RESOLVI,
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
)

fun filaPorRevisar(v: VentaEnCola, formato: (Double) -> String = ::dinero): FilaPorRevisar {
    val conflicto = v.revisionEfectiva()?.conflicto()
    val accion = when (conflicto) {
        is ConflictoDeCobro.PorDevolver -> AccionPorRevisar.YA_DEVOLVI
        is ConflictoDeCobro.TotalCambiado -> AccionPorRevisar.CONFIRMAR_Y_ENVIAR
        else -> AccionPorRevisar.YA_LA_RESOLVI
    }
    val pregunta = when (conflicto) {
        is ConflictoDeCobro.PorDevolver -> "¿Ya le devolviste ${formato(conflicto.monto)} al cliente?"
        is ConflictoDeCobro.TotalCambiado -> null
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
    )
}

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
}

data class EstimadoSinSenal(val total: Double, val aproximado: Boolean)
