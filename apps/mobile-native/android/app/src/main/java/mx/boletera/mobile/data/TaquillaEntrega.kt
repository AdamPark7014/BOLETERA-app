package mx.boletera.mobile.data

import org.json.JSONArray
import org.json.JSONObject

// Ola 2 de la taquilla Android: dar el boleto en la mano (T1, T4), capturar al comprador (T2) y anular con el PIN del
// gerente (T3). Todo es lógica pura: la pantalla solo la dibuja y el servidor sigue siendo quien decide.

// ───────────────────────── Comprador (T2) ─────────────────────────

/**
 * Nombre, correo y celular del comprador. Los tres son opcionales: sin datos la orden sale como «Taquilla» (el servidor
 * pone su correo interno). Con ellos se puede buscar la orden en «Entregar» y mandarle sus boletos.
 */
data class PosComprador(
    val nombre: String = "",
    val correo: String = "",
    val celular: String = "",
) {
    val vacio: Boolean get() = nombre.isBlank() && correo.isBlank() && celular.isBlank()

    /** Nombre sin espacios de más: «  Ana   Ruiz » → «Ana Ruiz». */
    fun nombreLimpio(): String = nombre.trim().replace(Regex("\\s+"), " ")

    fun correoLimpio(): String = correo.trim()

    /** Solo los dígitos del celular (sin espacios, guiones ni paréntesis). */
    fun celularDigitos(): String = celular.filter(Char::isDigit)

    /** Texto de error del correo, o null si está vacío o bien escrito. */
    val errorCorreo: String?
        get() = if (correo.isBlank() || correoValido(correoLimpio())) null else "Revisa el correo: falta algo."

    /** Texto de error del celular, o null si está vacío o es un celular de México (10 dígitos, con o sin 52). */
    val errorCelular: String?
        get() = if (celular.isBlank() || celularParaWhatsApp(celular) != null) null else "El celular lleva 10 dígitos."

    val valido: Boolean get() = errorCorreo == null && errorCelular == null

    /** Resumen de una línea para el botón del cobro: «Ana Ruiz · ana@correo.com». Vacío si no hay datos. */
    fun resumen(): String = listOf(nombreLimpio(), correoLimpio().ifBlank { celularDigitos() }).filter { it.isNotBlank() }.joinToString(" · ")
}

private val PATRON_CORREO = Regex("^[^\\s@]+@[^\\s@]+\\.[^\\s@]{2,}$")

fun correoValido(texto: String): Boolean = PATRON_CORREO.matches(texto.trim())

/**
 * El celular como lo pide WhatsApp: código de país y 10 dígitos («525512345678»). Acepta 10 dígitos, con 52 al inicio
 * (12) o con 521 (13, el formato viejo de celulares). Null si no es un celular de México.
 */
fun celularParaWhatsApp(texto: String): String? {
    val d = texto.filter(Char::isDigit)
    return when {
        d.length == 10 -> "52$d"
        d.length == 12 && d.startsWith("52") -> d
        d.length == 13 && d.startsWith("521") -> "52" + d.takeLast(10)
        else -> null
    }
}

/** Agrega al cuerpo del cobro lo que haya del comprador: lo vacío no se manda (el servidor trae su propio relleno). */
internal fun agregarComprador(datos: JSONObject, comprador: PosComprador) {
    if (comprador.nombreLimpio().isNotBlank()) datos.put("buyerName", comprador.nombreLimpio())
    if (comprador.correoLimpio().isNotBlank() && correoValido(comprador.correoLimpio())) datos.put("buyerEmail", comprador.correoLimpio())
    val celular = comprador.celularDigitos()
    if (celular.isNotBlank() && celularParaWhatsApp(celular) != null) datos.put("buyerPhone", celular)
}

// ───────────────────────── Recibo con boletos (T1, T4) ─────────────────────────

data class PosBoletoRecibo(val codigo: String, val lugar: String)

/** Lo que devuelve `GET taquilla/receipt/:orderId`: el folio, la función y los códigos de cada boleto. */
data class PosRecibo(
    val orderId: String,
    val folio: String,
    val evento: String,
    val cantidad: Int,
    val total: Double,
    val metodo: String?,
    val boletos: List<PosBoletoRecibo>,
    /** `shareUrl` si el servidor lo manda en el recibo (hoy lo trae el cobro y `orders/:id/share-link`). */
    val enlace: String? = null,
) {
    val tieneBoletos: Boolean get() = boletos.isNotEmpty()
}

/** Lee el recibo; tolera campos que falten. Null si lo que llegó no es un recibo (sin folio ni boletos). */
internal fun parsePosRecibo(raw: String, orderId: String): PosRecibo? {
    val o = runCatching { JSONObject(raw) }.getOrNull() ?: return null
    val codigos: JSONArray = o.optJSONArray("ticketCodes") ?: JSONArray()
    val boletos = (0 until codigos.length()).mapNotNull { i ->
        val t = codigos.optJSONObject(i) ?: return@mapNotNull null
        val codigo = t.optStringOrNull("barcode") ?: return@mapNotNull null
        PosBoletoRecibo(codigo, lugarDeRecibo(t.optStringOrNull("seatInfo")))
    }
    val folio = o.optStringOrNull("receiptNumber") ?: o.optStringOrNull("publicId")?.let { "RCP-$it" }
    if (folio == null && boletos.isEmpty()) return null
    return PosRecibo(
        orderId = o.optStringOrNull("orderId") ?: orderId,
        folio = folio.orEmpty(),
        evento = o.optStringOrNull("eventName").orEmpty(),
        cantidad = o.optInt("quantity", boletos.size),
        total = o.optDouble("total", 0.0).let { if (it.isNaN()) 0.0 else it },
        metodo = o.optStringOrNull("paymentMethod"),
        boletos = boletos,
        enlace = enlaceValido(o.optStringOrNull("shareUrl")),
    )
}

/** El enlace de la compra solo vale si es una dirección web: nunca se manda a un cliente un texto cualquiera. */
fun enlaceValido(enlace: String?): String? =
    enlace?.trim()?.takeIf { it.startsWith("https://", ignoreCase = true) || it.startsWith("http://", ignoreCase = true) }

/** `POST taquilla/orders/:id/share-link` → `{ orderId, shareUrl }`. */
internal fun parseEnlaceDeOrden(raw: String): String? =
    runCatching { enlaceValido(JSONObject(raw).optStringOrNull("shareUrl")) }.getOrNull()

/**
 * ¿Va el enlace de la compra en el mensaje? Solo si la orden tiene el correo REAL del cliente: el enlace abre la compra, pero
 * para ver el QR pide un código de 6 dígitos que se manda a ese correo. Sin correo (o con el de relleno de la taquilla) el código
 * no le llega a nadie y el enlace solo confunde: se mandan las imágenes de los boletos, que sirven igual en la entrada.
 */
fun enlaceParaMensaje(enlace: String?, correoDeLaOrden: String): String? =
    enlaceValido(enlace)?.takeIf { correoValido(correoDeLaOrden) && !correoDeLaOrden.trim().endsWith("@pos.boletera.local", ignoreCase = true) }

/** Lo que se le explica a la persona de la taquilla, en una línea, sobre el enlace y el código del correo. */
fun notaDelEnlace(correoDeLaOrden: String, hayEnlace: Boolean): String {
    val correoReal = enlaceParaMensaje("https://x", correoDeLaOrden) != null
    return when {
        hayEnlace -> "El mensaje lleva el enlace de la compra. Para abrir el QR en el enlace, el cliente recibe un código de 6 dígitos en ${correoDeLaOrden.trim()}."
        correoReal -> "No pudimos crear el enlace de la compra. Se mandan las imágenes de los boletos; el QR sirve en la entrada."
        else -> "Sin correo en la venta no va el enlace: el código de 6 dígitos para abrirlo no le llegaría. Escribe su correo abajo y guárdalo para incluirlo; si no, se mandan solo las imágenes de los boletos (el QR sirve en la entrada)."
    }
}

/** Correo REAL del cliente: el vacío y el de relleno de la taquilla (`taquilla+…@pos.boletera.local`) no cuentan. */
fun correoReal(texto: String?): String? =
    texto?.trim()?.takeIf { it.isNotBlank() && !it.endsWith("@pos.boletera.local", ignoreCase = true) }

/** ¿La orden ya tiene el correo real del cliente (donde le llega el código de 6 dígitos del enlace)? */
fun tieneCorreoReal(correoDeLaOrden: String?): Boolean = correoReal(correoDeLaOrden)?.let(::correoValido) == true

/** Texto del botón que pone el correo en la venta y crea el enlace. */
const val TEXTO_GUARDAR_CORREO = "Guardar el correo y crear el enlace"

/** Texto del botón cuando la venta ya tiene correo pero el enlace no se pudo crear. */
const val TEXTO_CREAR_ENLACE = "Crear el enlace otra vez"

/** Lo que devuelve `PATCH taquilla/orders/:id/buyer`: la orden con el comprador como quedó guardado. */
data class PosCompradorGuardado(
    val orderId: String,
    val folio: String,
    /** Correo guardado (null si el servidor no lo devolvió o es el de relleno). */
    val correo: String?,
    val nombre: String?,
    val celular: String?,
)

/** Cuerpo del `PATCH taquilla/orders/:id/buyer`: solo el correo, y el nombre o el celular si los hay. */
internal fun cuerpoDeComprador(correo: String, nombre: String? = null, celular: String? = null): JSONObject {
    val cuerpo = JSONObject().put("email", correo.trim().lowercase())
    nombre?.trim()?.takeIf { it.isNotBlank() }?.let { cuerpo.put("name", it) }
    celular?.filter(Char::isDigit)?.takeIf { it.isNotBlank() }?.let { cuerpo.put("phone", it) }
    return cuerpo
}

/** Lee la respuesta del PATCH del comprador. Null si no es la respuesta esperada (sin orden). */
internal fun parseCompradorGuardado(raw: String): PosCompradorGuardado? {
    val o = runCatching { JSONObject(raw) }.getOrNull() ?: return null
    val id = o.optStringOrNull("orderId") ?: return null
    return PosCompradorGuardado(
        orderId = id,
        folio = o.optStringOrNull("publicId").orEmpty(),
        correo = correoReal(o.optStringOrNull("buyerEmail")),
        nombre = o.optStringOrNull("buyerName"),
        celular = o.optStringOrNull("buyerPhone"),
    )
}

/** Lo que se le dice al capturar el correo en el cobro. */
const val AYUDA_CORREO_DEL_COBRO = "Con su correo el cliente recibe el código de 6 dígitos para abrir sus boletos desde el enlace."

/**
 * Lugar legible de un boleto del recibo. El API manda «Zona-Fila-Asiento» o «GA», y a veces el tipo de comprador después
 * de « · » («GA · Estudiante»): el lugar se lee como en «Entregar» y el tipo se conserva.
 */
internal fun lugarDeRecibo(seatInfo: String?): String {
    val t = seatInfo?.trim().orEmpty()
    if (t.isEmpty()) return "Entrada general"
    val partes = t.split(" · ", limit = 2)
    val lugar = lugarLegible(partes[0])
    return if (partes.size > 1 && partes[1].isNotBlank()) "$lugar · ${partes[1].trim()}" else lugar
}

/** Texto del mensaje que acompaña los boletos (WhatsApp o correo). Sin cifras de dinero: es del cliente. */
fun textoDeBoletos(recibo: PosRecibo, comprador: PosComprador = PosComprador(), enlace: String? = null, correoDeLaOrden: String = ""): String {
    val saludo = comprador.nombreLimpio().ifBlank { null }?.let { "Hola $it, " } ?: "Hola, "
    val evento = recibo.evento.ifBlank { "tu evento" }
    val lineas = mutableListOf<String>()
    lineas += "${saludo}estos son tus boletos para $evento."
    if (recibo.folio.isNotBlank()) lineas += "Folio: ${recibo.folio}"
    recibo.boletos.forEachIndexed { i, b ->
        lineas += "Boleto ${i + 1}: ${b.lugar} · código ${b.codigo}"
    }
    lineas += "Muestra el código QR de cada boleto en la entrada."
    enlaceValido(enlace)?.let {
        lineas += "Tu compra: $it"
        if (correoValido(correoDeLaOrden)) lineas += "Para abrirla te llega un código de 6 dígitos a ${correoDeLaOrden.trim()}."
    }
    return lineas.joinToString("\n")
}

/** Asunto del correo: «Tus boletos · Nombre del evento». */
fun asuntoDeBoletos(recibo: PosRecibo): String = "Tus boletos" + recibo.evento.ifBlank { null }?.let { " · $it" }.orEmpty()

/** Cómo dice el folio para el cliente en voz baja: sin el prefijo «RCP-» no se lee tan largo («RCP-ORD-123» → «ORD-123»). */
fun folioCorto(folio: String): String = folio.removePrefix("RCP-")

/**
 * El comprador de una orden que ya existe (para reenviarle sus boletos desde «Entregar»). Los rellenos del sistema («Sin
 * nombre», «Taquilla» y el correo interno `taquilla+…@pos.boletera.local`) no son datos del cliente y no se prellenan.
 */
fun compradorDeOrden(orden: PosOrden): PosComprador {
    val nombre = orden.comprador.trim().takeIf { it.isNotBlank() && !it.equals("Sin nombre", true) && !it.equals("Taquilla", true) }
    val correo = correoReal(orden.correo)
    return PosComprador(nombre.orEmpty(), correo.orEmpty(), "")
}

/**
 * Lo que se busca a partir de lo que leyó la cámara en «Entregar» (T9): un enlace se reduce a su último tramo
 * (`https://…/orders/ORD-123?t=x` → `ORD-123`); lo demás se recorta a la primera línea. El servidor busca el folio, el correo,
 * el nombre y el código de cada boleto.
 */
fun codigoParaBuscar(lectura: String): String {
    val t = lectura.trim().lineSequence().firstOrNull()?.trim().orEmpty()
    if (t.startsWith("http://", ignoreCase = true) || t.startsWith("https://", ignoreCase = true)) {
        return t.substringBefore('?').substringBefore('#').trimEnd('/').substringAfterLast('/').take(80)
    }
    return t.take(120)
}

// ───────────────────────── Anular una venta (T3) ─────────────────────────

/** Motivos de anulación que se ofrecen con un toque; el servidor los guarda como texto. */
val MOTIVOS_DE_ANULACION = listOf("Error al cobrar", "El cliente se arrepintió", "Boleto equivocado", "Otro")

/** Cuerpo de `POST taquilla/void`. El PIN viaja en la petición y nunca se guarda. */
internal fun cuerpoDeAnulacion(orderId: String, sessionId: String?, motivo: String, pin: String): JSONObject {
    val c = JSONObject().put("orderId", orderId).put("managerPin", pin)
    if (!sessionId.isNullOrBlank()) c.put("sessionId", sessionId)
    if (motivo.isNotBlank()) c.put("reason", motivo.trim().take(120))
    return c
}

/** Lo que hace falta para poder mandar la anulación: venta elegida y PIN con al menos 4 dígitos. */
fun puedeAnular(pin: String): Boolean = pin.length >= 4

/** Texto de éxito: «Venta anulada». Si el servidor dijo REFUNDED (había pago) se dice que hay que devolver el dinero. */
fun avisoDeAnulacion(estadoServidor: String?, total: Double, efectivo: Boolean): String {
    val devolver = estadoServidor.equals("REFUNDED", ignoreCase = true) || estadoServidor == null
    return when {
        efectivo && devolver -> "Venta anulada. Devuelve ${dinero(total)} al cliente."
        devolver -> "Venta anulada. El reembolso lo ve el cliente en su tarjeta."
        else -> "Venta anulada."
    }
}

/** Una venta solo se puede anular dentro del turno que la hizo: el servidor lo exige y aquí se dice antes de pedir el PIN. */
fun anulableEnElTurno(ventaDelTurno: Boolean): String? =
    if (ventaDelTurno) null else "Solo se pueden anular ventas de este turno. Pide a tu supervisor que la anule desde el panel."
