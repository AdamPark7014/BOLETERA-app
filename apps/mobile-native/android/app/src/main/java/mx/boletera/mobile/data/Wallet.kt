package mx.boletera.mobile.data

import org.json.JSONArray
import org.json.JSONObject

/**
 * Modelo de la cartera. Refleja `GET /orders/:publicId/wallet` y
 * `GET /orders/mine/wallet` (agrupado por evento).
 */

data class WalletTicket(
    val id: String,
    val code: String,
    val section: String?,
    val row: String?,
    val seatNumber: String?,
    val status: String,
    /**
     * Clave por boleto con la que se firma el QR rotativo.
     * ES LA CREDENCIAL DE ENTRADA. Solo en almacenamiento cifrado.
     */
    val signingKey: String,
    /** Titular si el API lo manda; si no, la UI usa el nombre de sesión. */
    val holderName: String? = null,
    /** Puerta o acceso asignado cuando el API lo incluye. */
    val gate: String? = null,
    val ticketType: String? = null,
    val orderPublicId: String? = null,
    /** Tipo de comprador («Niño», «INAPAM»); null = boleto general. */
    val buyerType: String? = null,
) {
    /**
     * "Platea · Fila B · Asiento 12", saltando lo que no aplique. Un boleto de piso (fila «GENERAL», «GA», «-»…) no tiene
     * butaca: «Fila GENERAL · Asiento 1» no dice nada, así que dice solo «Admisión general» (con su zona si la zona dice algo).
     */
    val ubicacion: String
        get() {
            val zona = section?.trim()?.takeIf { it.isNotEmpty() }
            val fila = row?.trim()?.takeIf { it.isNotEmpty() }
            if (fila != null && esMarcaDeAdmisionGeneral(fila)) {
                return if (zona != null && !esMarcaDeAdmisionGeneral(zona)) "$zona · Admisión general" else "Admisión general"
            }
            return listOfNotNull(
                zona,
                fila?.let { "Fila $it" },
                seatNumber?.takeIf { it.isNotBlank() }?.let { "Asiento $it" },
            ).joinToString(" · ").ifBlank { "Admisión general" }
        }

    val esUtilizable: Boolean
        get() = status.equals("SOLD", ignoreCase = true)
}

/** Las marcas con que el API nombra el piso en la fila o en la zona: «GENERAL», «GA», «-», «N/A», «Admisión general». */
internal fun esMarcaDeAdmisionGeneral(texto: String?): Boolean {
    val t = texto?.trim()?.lowercase(java.util.Locale.forLanguageTag("es-MX")).orEmpty()
    return t == "general" || t == "ga" || t == "-" || t == "n/a" || t == "admisión general" || t == "admision general"
}

data class WalletEvent(
    val id: String,
    val title: String,
    val startsAt: String?,
    val venue: String?,
    /** Apertura de puertas, si el API la manda. */
    val doorsAt: String? = null,
    /** Estado del evento en el API (PUBLISHED, CANCELLED…). */
    val status: String? = null,
    /** Aviso listo para mostrar (API 6ca7af58): «CANCELLED», «RESCHEDULED» o null = sin cambios. */
    val notice: String? = null,
    /** Motivo que escribió el organizador al cancelar. */
    val cancellationReason: String? = null,
    /** Fecha anterior, si el evento se reprogramó. */
    val rescheduledFrom: String? = null,
    /** Imagen de siempre del evento, si el API la manda con la cartera. */
    val image: String? = null,
    /** El `artwork` del API tal como llegó (texto JSON): se guarda con la cartera para que el Inicio tenga foto aun sin señal. */
    val artworkJson: String? = null,
    /** Zona horaria del recinto (`America/Cancun`…); null = Ciudad de México. La hora del boleto es la de ese recinto. */
    val timezone: String? = null,
) {
    /** Arte por pantalla (recortes con punto focal y crédito); null si la cartera no lo trae o no se puede leer. */
    val arte: ArteEvento? by lazy {
        artworkJson?.let { runCatching { parseArteEvento(JSONObject(it)) }.getOrNull() }
    }

    /** El evento se canceló: el QR ya no sirve para entrar. Se toma de `notice` y, en copias viejas, del estado. */
    val cancelado: Boolean get() = notice.equals("CANCELLED", ignoreCase = true) || status.equals("CANCELLED", ignoreCase = true)

    /** Cambió de fecha (y sigue en pie): el boleto vale para la nueva. */
    val reprogramado: Boolean get() = !cancelado && notice.equals("RESCHEDULED", ignoreCase = true)
}

/** Lee el `event` de una cartera, con o sin los campos nuevos (servidores y copias guardadas anteriores no los traen). */
fun parseWalletEvent(e: JSONObject): WalletEvent = WalletEvent(
    id = e.getString("id"),
    title = e.getString("title"),
    startsAt = e.optStringOrNull("startsAt"),
    venue = e.optStringOrNull("venue"),
    doorsAt = e.optStringOrNull("doorsAt"),
    status = e.optStringOrNull("status"),
    notice = e.optStringOrNull("notice"),
    cancellationReason = e.optStringOrNull("cancellationReason"),
    rescheduledFrom = e.optStringOrNull("rescheduledFrom"),
    image = e.optStringOrNull("image"),
    artworkJson = e.optJSONObject("artwork")?.toString(),
    // El API la puede mandar en el evento o en su recinto; las copias guardadas antes no la traen (Ciudad de México).
    timezone = e.optStringOrNull("timezone") ?: e.optJSONObject("venue")?.optStringOrNull("timezone"),
)

data class Wallet(
    val publicId: String,
    val event: WalletEvent,
    val rotationSeconds: Int,
    val tickets: List<WalletTicket>,
) {
    fun toJson(): String = JSONObject().apply {
        put("publicId", publicId)
        put("rotationSeconds", rotationSeconds)
        put("event", JSONObject().apply {
            put("id", event.id)
            put("title", event.title)
            put("startsAt", event.startsAt ?: JSONObject.NULL)
            put("venue", event.venue ?: JSONObject.NULL)
            put("doorsAt", event.doorsAt ?: JSONObject.NULL)
            put("status", event.status ?: JSONObject.NULL)
            put("notice", event.notice ?: JSONObject.NULL)
            put("cancellationReason", event.cancellationReason ?: JSONObject.NULL)
            put("rescheduledFrom", event.rescheduledFrom ?: JSONObject.NULL)
            put("image", event.image ?: JSONObject.NULL)
            put("artwork", event.artworkJson?.let { runCatching { JSONObject(it) }.getOrNull() } ?: JSONObject.NULL)
            put("timezone", event.timezone ?: JSONObject.NULL)
        })
        put("tickets", JSONArray().apply {
            tickets.forEach { t ->
                put(JSONObject().apply {
                    put("id", t.id)
                    put("code", t.code)
                    put("section", t.section ?: JSONObject.NULL)
                    put("row", t.row ?: JSONObject.NULL)
                    put("seatNumber", t.seatNumber ?: JSONObject.NULL)
                    put("status", t.status)
                    put("signingKey", t.signingKey)
                    put("holderName", t.holderName ?: JSONObject.NULL)
                    put("gate", t.gate ?: JSONObject.NULL)
                    put("ticketType", t.ticketType ?: JSONObject.NULL)
                    put("orderPublicId", t.orderPublicId ?: JSONObject.NULL)
                    put("buyerType", t.buyerType ?: JSONObject.NULL)
                })
            }
        })
    }.toString()

    companion object {
        fun fromJson(raw: String): Wallet {
            val o = JSONObject(raw)
            val e = o.getJSONObject("event")
            val arr = o.getJSONArray("tickets")
            return Wallet(
                publicId = o.getString("publicId"),
                rotationSeconds = o.optInt("rotationSeconds", 15),
                event = parseWalletEvent(e),
                tickets = (0 until arr.length()).map { i -> parseTicket(arr.getJSONObject(i)) },
            )
        }

        fun parseTicket(t: JSONObject, orderPublicId: String? = null): WalletTicket =
            WalletTicket(
                id = t.getString("id"),
                code = t.getString("code"),
                section = t.optStringOrNull("section"),
                row = t.optStringOrNull("row"),
                seatNumber = t.optStringOrNull("seatNumber"),
                status = t.optString("status", "SOLD"),
                signingKey = t.getString("signingKey"),
                holderName = t.optStringOrNull("holderName") ?: t.optStringOrNull("buyerName"),
                gate = t.optStringOrNull("gate") ?: t.optStringOrNull("entryGate")
                    ?: t.optStringOrNull("door"),
                ticketType = t.optStringOrNull("ticketType") ?: t.optStringOrNull("offerName"),
                orderPublicId = orderPublicId ?: t.optStringOrNull("orderPublicId"),
                buyerType = t.optStringOrNull("buyerType"),
            )
    }
}

/** `optString` devuelve "null" como texto cuando el valor es JSON null. */
internal fun JSONObject.optStringOrNull(key: String): String? {
    if (!has(key) || isNull(key)) return null
    return optString(key).takeIf { it.isNotBlank() }
}
