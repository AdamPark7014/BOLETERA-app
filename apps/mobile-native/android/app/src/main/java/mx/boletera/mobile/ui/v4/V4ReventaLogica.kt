package mx.boletera.mobile.ui.v4

import java.util.Locale

/** El color del chip de estado de una venta. */
enum class V4TonoDeVenta { Ok, Info, Atencion, Neutro }

/** Cómo terminó (o va) el pago de una compra de reventa, según lo que contesta `GET resale/checkouts/:publicId`. */
enum class V4ResultadoDePago { Pagada, Fallida, Devolucion, Pendiente }

/** En qué paso va la hoja de comprar un boleto de reventa. */
enum class V4PasoDeCompra { Confirmar, Iniciando, Esperando, SinRespuesta, Pagada, Fallo, Devolucion }

/**
 * Lógica pura de la Reventa v4 (la misma de iPhone, `V4ReventaLogica` y `CompradorBoletosLogica`): qué dice cada estado, de qué color
 * es, cuándo se muestra el depósito, cómo se limpia el precio y la CLABE, y qué paso de la compra toca. Nada de dinero se calcula con
 * lo que no manda el servidor; se prueba en la JVM.
 */
object V4ReventaLogica {

    /** Cada cuántos segundos se pregunta si ya se pagó y cuánto se espera antes de pedirle a la persona que revise. */
    const val SEGUNDOS_ENTRE_REVISIONES = 3
    const val ESPERA_MAXIMA_DE_PAGO_SEGUNDOS = 120

    /**
     * Lo que se suma de lo que manda el API: el precio que pide quien vende más el `fee` del anuncio. Sin `fee` (o con uno que no tiene
     * sentido) no hay total que enseñar: el servidor lo calcula al empezar el pago.
     */
    fun totalAPagar(precio: Double, cargo: Double?): Double? {
        if (cargo == null || cargo.isNaN() || cargo.isInfinite() || cargo < 0) return null
        return precio + cargo
    }

    /** El anuncio sigue publicado (se puede quitar). */
    fun estaActiva(estado: String?): Boolean = estado.orEmpty().trim().uppercase(Locale.ROOT) in ESTADOS_ACTIVOS

    private val ESTADOS_ACTIVOS = setOf("ACTIVE", "LISTED", "OPEN", "")

    /** El estado del anuncio propio, en español sencillo (el API manda ACTIVE, SOLD…). */
    fun etiquetaDeEstado(estado: String?): String = when (estado.orEmpty().trim().uppercase(Locale.ROOT)) {
        "ACTIVE", "LISTED", "OPEN" -> "En venta"
        "SOLD", "COMPLETED" -> "Vendido"
        "PENDING", "RESERVED" -> "En proceso de compra"
        "CANCELLED", "CANCELED" -> "Quitado de la venta"
        "DELISTED" -> "Retirado"
        "EXPIRED" -> "Venció"
        "" -> "En venta"
        else -> capital(estado.orEmpty())
    }

    /** En venta (verde), vendido (azul), en proceso (ámbar) y lo demás (neutro). */
    fun tonoDeEstado(estado: String?): V4TonoDeVenta = when (estado.orEmpty().trim().uppercase(Locale.ROOT)) {
        "ACTIVE", "LISTED", "OPEN", "" -> V4TonoDeVenta.Ok
        "SOLD", "COMPLETED" -> V4TonoDeVenta.Info
        "PENDING", "RESERVED" -> V4TonoDeVenta.Atencion
        else -> V4TonoDeVenta.Neutro
    }

    /** El estado del depósito al vendedor; null mientras no hay depósito (no se inventa una fila). */
    fun etiquetaDeDeposito(estadoDeposito: String?): String? = when (estadoDeposito.orEmpty().trim().uppercase(Locale.ROOT)) {
        "PAID" -> "Depositado"
        "PENDING" -> "Depósito en proceso"
        "FAILED" -> "Depósito con problema: escríbenos"
        "" -> null
        else -> capital(estadoDeposito.orEmpty())
    }

    /** El depósito ya llegó a la CLABE. */
    fun depositado(estadoDeposito: String?): Boolean = estadoDeposito.orEmpty().trim().uppercase(Locale.ROOT) == "PAID"

    /** El depósito falló: se pinta en rojo y se dice qué hacer. */
    fun depositoConProblema(estadoDeposito: String?): Boolean = estadoDeposito.orEmpty().trim().uppercase(Locale.ROOT) == "FAILED"

    /** «Depositado · Recibes $850»: lo que se lee en la fila del depósito. */
    fun lineaDeRecibes(neto: Double?, precio: (Double) -> String): String? =
        neto?.takeIf { !it.isNaN() && !it.isInfinite() && it > 0 }?.let { "Recibes ${precio(it)}" }

    /** Quien ya vendió y aún no recibe su depósito necesita tener guardada su CLABE. */
    fun requiereClabe(ventas: List<Pair<String?, String?>>, clabeGuardada: Boolean): Boolean {
        if (clabeGuardada) return false
        return ventas.any { (estado, deposito) ->
            val e = estado.orEmpty().trim().uppercase(Locale.ROOT)
            val d = deposito.orEmpty().trim().uppercase(Locale.ROOT).ifEmpty { "PENDING" }
            (e == "SOLD" || e == "COMPLETED") && d != "PAID"
        }
    }

    // ── Pago ───────────────────────────────────────────────────────────────────────────────────────────────────────────────

    /** Qué significa el estado de la orden que devuelve el servidor mientras se paga una compra de reventa. */
    fun resultadoDePago(estado: String?): V4ResultadoDePago = when (estado.orEmpty().trim().uppercase(Locale.ROOT)) {
        "COMPLETED" -> V4ResultadoDePago.Pagada
        "FAILED", "CANCELLED", "EXPIRED" -> V4ResultadoDePago.Fallida
        "PENDING_REFUND", "REFUNDED", "PARTIALLY_REFUNDED" -> V4ResultadoDePago.Devolucion
        else -> V4ResultadoDePago.Pendiente
    }

    /**
     * El paso de la hoja de comprar: lo que está pasando ahora sale del estado de la compra y del tiempo que lleva esperando.
     * `error` es el mensaje del servidor al intentar empezar el pago (se enseña tal cual).
     */
    fun paso(
        comprando: Boolean,
        error: String?,
        estadoDelPago: String?,
        hayCompra: Boolean,
        esperandoSegundos: Int,
    ): V4PasoDeCompra {
        if (comprando) return V4PasoDeCompra.Iniciando
        if (error != null) return V4PasoDeCompra.Fallo
        if (!hayCompra) return V4PasoDeCompra.Confirmar
        return when (resultadoDePago(estadoDelPago)) {
            V4ResultadoDePago.Pagada -> V4PasoDeCompra.Pagada
            V4ResultadoDePago.Fallida -> V4PasoDeCompra.Fallo
            V4ResultadoDePago.Devolucion -> V4PasoDeCompra.Devolucion
            V4ResultadoDePago.Pendiente ->
                if (esperandoSegundos >= ESPERA_MAXIMA_DE_PAGO_SEGUNDOS) V4PasoDeCompra.SinRespuesta else V4PasoDeCompra.Esperando
        }
    }

    /** El mensaje de un pago que no se completó, cuando el servidor no mandó uno propio. */
    const val MENSAJE_PAGO_FALLIDO = "El pago no se completó. No se cobró nada. Puedes intentarlo de nuevo."

    /** Sin confirmación del servidor (ni FAILED ni CANCELLED) no se promete nada del dinero. */
    const val MENSAJE_PAGO_SIN_CONFIRMAR = "El pago no se completó. Revisa Mis boletos antes de volver a pagar."

    /** «No se cobró nada» solo cuando el servidor lo confirma: la orden quedó FAILED o CANCELLED. */
    fun mensajeDePagoFallido(estadoDelPago: String?): String = when (estadoDelPago.orEmpty().trim().uppercase(Locale.ROOT)) {
        "FAILED", "CANCELLED" -> MENSAJE_PAGO_FALLIDO
        else -> MENSAJE_PAGO_SIN_CONFIRMAR
    }

    /** Lo que se dice cuando el servidor empezó la compra pero no mandó la página de pago. */
    const val MENSAJE_SIN_PAGINA_DE_PAGO = "El servidor no mandó la página de pago. Inténtalo de nuevo en un momento."

    /** La compra quedó pendiente y no hay a dónde mandar a pagar: no hay nada que esperar. */
    fun faltaLaPaginaDePago(estadoDelPago: String?, urlDePago: String?): Boolean =
        urlDePago.isNullOrBlank() && resultadoDePago(estadoDelPago) == V4ResultadoDePago.Pendiente

    /** Dirección para abrir el pago: una completa (https) o una ruta de la web («/pagar/…»); lo demás no se abre. */
    fun urlDePago(texto: String?, webBase: String): String? {
        val limpio = texto?.trim().orEmpty()
        return when {
            limpio.startsWith("https://") || limpio.startsWith("http://") -> limpio
            limpio.startsWith("/") && !limpio.startsWith("//") -> webBase.trimEnd('/') + limpio
            else -> null
        }
    }

    // ── Precio y CLABE ─────────────────────────────────────────────────────────────────────────────────────────────────────

    /**
     * Lo que se deja en el campo de precio: dígitos y un punto decimal, hasta 2 decimales y 7 enteros. Las comas de «1,200» son de
     * miles y se quitan; «850,50» (una coma y una o dos cifras después, sin punto) es una coma decimal de otro teclado y se vuelve punto.
     */
    fun precioLimpio(texto: String): String {
        val normal = normalizarSeparadores(texto)
        val salida = StringBuilder()
        var hayPunto = false
        var decimales = 0
        for (c in normal) {
            if (c in '0'..'9') {
                if (hayPunto) {
                    if (decimales >= 2) continue
                    decimales += 1
                } else if (salida.length >= 7) {
                    continue
                }
                salida.append(c)
            } else if (c == '.' && !hayPunto) {
                hayPunto = true
                if (salida.isEmpty()) salida.append('0')
                salida.append('.')
            }
        }
        return salida.toString()
    }

    private fun normalizarSeparadores(texto: String): String {
        if (texto.contains('.')) return texto.replace(",", "")
        val ultima = texto.lastIndexOf(',')
        if (ultima < 0) return texto
        val despues = texto.substring(ultima + 1)
        val unaSolaComa = texto.indexOf(',') == ultima
        return if (unaSolaComa && despues.length in 1..2 && despues.all { it in '0'..'9' }) {
            texto.substring(0, ultima).replace(",", "") + "." + despues
        } else {
            texto.replace(",", "")
        }
    }

    /** Precio pedido: positivo, o null. Los topes los valida el servidor (y su mensaje se muestra tal cual). */
    fun precio(texto: String): Double? = precioLimpio(texto).toDoubleOrNull()?.takeIf { it > 0 }

    /** Solo dígitos, hasta 18. */
    fun clabeLimpia(texto: String): String = texto.filter { it in '0'..'9' }.take(18)

    /** Dígito de control de la CLABE (Banxico): pesos 3, 7, 1 sobre los 17 primeros dígitos. El servidor es quien manda. */
    fun digitoDeControl(primeros17: String): Int? {
        if (primeros17.length != 17 || primeros17.any { it !in '0'..'9' }) return null
        val pesos = intArrayOf(3, 7, 1)
        var suma = 0
        primeros17.forEachIndexed { i, ch -> suma += ((ch - '0') * pesos[i % 3]) % 10 }
        return (10 - suma % 10) % 10
    }

    fun clabeValida(texto: String): Boolean {
        val limpia = clabeLimpia(texto)
        if (limpia.length != 18) return false
        return digitoDeControl(limpia.take(17)) == (limpia.last() - '0')
    }

    /** Lo que se dice bajo el campo de la CLABE: nada hasta que se intenta guardar o se llega a 18 dígitos. */
    fun errorDeClabe(texto: String, intentado: Boolean): String? {
        val limpia = clabeLimpia(texto)
        if (!intentado && limpia.length != 18) return null
        if (limpia.isEmpty()) return "Escribe tu CLABE de 18 dígitos."
        return mensajeDeClabe(limpia)
    }

    /** El aviso bajo el campo de la CLABE; null si está vacía o es válida. */
    fun mensajeDeClabe(texto: String): String? {
        val limpia = clabeLimpia(texto)
        if (limpia.isEmpty() || clabeValida(limpia)) return null
        if (limpia.length != 18) return "La CLABE tiene 18 dígitos (llevas ${limpia.length})."
        return "Esa CLABE no es válida: el dígito verificador no coincide. Revísala en tu app bancaria."
    }

    private fun capital(texto: String): String =
        texto.lowercase(Locale.ROOT).replaceFirstChar { it.uppercase() }
}
