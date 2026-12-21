package mx.boletera.mobile.data

import org.json.JSONArray
import org.json.JSONObject

/*
 * Transferencias de boletos: las que mandé y las que me mandaron (`GET tickets/transfer/mine` → `{ sent, received }`).
 * Aceptar una pide el código del correo (`TRF-` y 8 caracteres hexadecimales) y solo funciona con el correo de la cuenta
 * al que se mandó: el API lo valida, aquí solo se ayuda a escribirlo bien.
 */

enum class EstadoDeTransferencia { Pendiente, Aceptada, Cancelada, Vencida }

data class Transferencia(
    val id: String,
    val codigo: String,
    val estado: EstadoDeTransferencia,
    val correo: String,
    val mensaje: String?,
    val venceEn: String?,
    val creadaEn: String?,
    val evento: String?,
    val inicio: String?,
    val zona: String?,
    /** `ticket.event.timezone` (IANA); null = Ciudad de México. */
    val timezone: String? = null,
)

data class Transferencias(val enviadas: List<Transferencia>, val recibidas: List<Transferencia>) {
    val pendientesPorAceptar: List<Transferencia> get() = recibidas.filter { it.estado == EstadoDeTransferencia.Pendiente }
}

fun parseTransferencias(raw: String): Transferencias {
    val o = runCatching { JSONObject(raw) }.getOrNull() ?: return Transferencias(emptyList(), emptyList())
    return Transferencias(lista(o.optJSONArray("sent")), lista(o.optJSONArray("received")))
}

private fun lista(a: JSONArray?): List<Transferencia> =
    a?.let { arr -> (0 until arr.length()).mapNotNull { parseTransferencia(arr.optJSONObject(it)) } }.orEmpty()

fun parseTransferencia(o: JSONObject?): Transferencia? {
    o ?: return null
    val id = o.optString("id").takeIf { it.isNotBlank() } ?: return null
    val ticket = o.optJSONObject("ticket")
    val evento = ticket?.optJSONObject("event")
    return Transferencia(
        id = id,
        codigo = o.optString("transferCode"),
        estado = estadoDeTransferencia(o.optString("status")),
        correo = o.optString("toEmail"),
        mensaje = o.optStringOrNull("message"),
        venceEn = o.optStringOrNull("expiresAt"),
        creadaEn = o.optStringOrNull("createdAt"),
        evento = evento?.optStringOrNull("title"),
        inicio = evento?.optStringOrNull("startsAt"),
        zona = ticket?.optStringOrNull("section"),
        timezone = evento?.optStringOrNull("timezone"),
    )
}

fun estadoDeTransferencia(crudo: String?): EstadoDeTransferencia = when (crudo?.uppercase()) {
    "ACCEPTED" -> EstadoDeTransferencia.Aceptada
    "CANCELLED", "CANCELED", "REJECTED" -> EstadoDeTransferencia.Cancelada
    "EXPIRED" -> EstadoDeTransferencia.Vencida
    else -> EstadoDeTransferencia.Pendiente
}

fun textoDeEstadoDeTransferencia(e: EstadoDeTransferencia, enviada: Boolean): String = when (e) {
    EstadoDeTransferencia.Pendiente -> if (enviada) "Esperando a que la acepte" else "Por aceptar"
    EstadoDeTransferencia.Aceptada -> "Aceptada"
    EstadoDeTransferencia.Cancelada -> "Cancelada"
    EstadoDeTransferencia.Vencida -> "Venció"
}

/**
 * Lo que la persona escribió o pegó → el código como lo guarda el servidor («TRF-1A2B3C4D»). Acepta minúsculas, espacios, guiones
 * de más y también la liga completa del correo (`…/cuenta?transfer=TRF-…`). Devuelve null si no tiene la forma de un código.
 */
fun normalizarCodigoDeTransferencia(texto: String): String? {
    val t = texto.trim()
    val deLiga = Regex("transfer=([A-Za-z0-9-]+)").find(t)?.groupValues?.get(1)
    val limpio = (deLiga ?: t).uppercase().filter { it.isLetterOrDigit() }
    val cuerpo = limpio.removePrefix("TRF")
    if (cuerpo.length != 8 || !cuerpo.all { it in '0'..'9' || it in 'A'..'F' }) return null
    return "TRF-$cuerpo"
}

/** «ju***@gmail.com»: se reconoce a quién se mandó sin dejar el correo entero en una captura. */
fun correoEnmascarado(correo: String): String {
    val i = correo.indexOf('@')
    if (i <= 0) return correo
    val usuario = correo.substring(0, i)
    val visibles = if (usuario.length <= 2) 1 else 2
    return usuario.take(visibles) + "***" + correo.substring(i)
}

/** ¿El texto parece un correo? (la regla fina es del servidor). */
fun correoPlausible(t: String): Boolean = Regex("^[^@\\s]+@[^@\\s]+\\.[^@\\s]{2,}$").matches(t.trim())
