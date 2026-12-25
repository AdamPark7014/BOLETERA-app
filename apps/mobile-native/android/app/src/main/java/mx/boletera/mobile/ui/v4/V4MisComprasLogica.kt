package mx.boletera.mobile.ui.v4

import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Locale
import java.util.TimeZone
import mx.boletera.mobile.data.ArteEvento
import mx.boletera.mobile.data.CANCELADA_Y_DEVUELTA
import mx.boletera.mobile.data.Compra
import mx.boletera.mobile.data.EstadoDeCompra
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.ReembolsoDeCompra
import mx.boletera.mobile.data.ZonaDelEvento
import mx.boletera.mobile.data.agruparIntentos
import mx.boletera.mobile.data.esVigente
import mx.boletera.mobile.data.estadoEn
import mx.boletera.mobile.data.fraseDevolucionDelComprador
import mx.boletera.mobile.data.optStringOrNull
import mx.boletera.mobile.data.parseArteEvento
import mx.boletera.mobile.data.puedeReintentarElPago
import mx.boletera.mobile.data.sigueApartada
import mx.boletera.mobile.ui.comprador.eventoYaPaso
import mx.boletera.mobile.ui.comprador.precio
import org.json.JSONArray
import org.json.JSONObject

/*
 * Lógica pura de «Mis compras» (láminas 149 y 150): qué pide algo al comprador, qué va «En curso» y qué al «Historial», qué dice
 * cada fila y qué trae el recibo. Se prueba en la JVM. Las reglas de dinero (estados, reembolsos, apartado) siguen en
 * `data/MisCompras.kt` y en el API; los importes del desglose son los que manda el servidor, aquí no se suma ni se reparte nada.
 */

enum class V4SeccionDeCompra { EN_CURSO, HISTORIAL }

/** Qué le pide una compra a quien compró. */
enum class V4TipoDePendiente { DAR_CUENTA, TERMINAR_PAGO }

/** Un aviso de arriba: la compra, lo que se le dice y el texto de su botón. */
data class V4Pendiente(
    val compra: Compra,
    val tipo: V4TipoDePendiente,
    /** El reembolso que espera la CLABE (solo con [V4TipoDePendiente.DAR_CUENTA]). */
    val reembolso: ReembolsoDeCompra?,
    val titulo: String,
    val detalle: String,
    val boton: String,
)

/** Lo que dice la fila de una compra: el renglón bajo el título, la cifra de la derecha y el chip de estado. */
data class V4TextoDeFila(val detalle: String, val importe: Double, val estado: String, val tono: V4Tono)

/** Los importes del recibo, tal cual los manda el servidor. */
data class V4Desglose(val boletos: Double, val cargo: Double, val iva: Double, val descuento: Double)

/** Lo que `orders/mine` trae de más y el modelo `Compra` no lee: cartel, desglose y lugares. */
data class V4ExtraDeCompra(val imagen: String?, val arte: ArteEvento?, val desglose: V4Desglose?, val lugares: String?)

data class V4LineaDeRecibo(val concepto: String, val valor: String)

object V4MisComprasLogica {
    private val LOCALE_MX: Locale = Locale.forLanguageTag("es-MX")
    private val ZONA_MX: TimeZone = TimeZone.getTimeZone("America/Mexico_City")
    private const val CASI_UN_ANIO_MS = 330L * 24 * 60 * 60 * 1000

    fun boletos(n: Int): String? = when {
        n <= 0 -> null
        n == 1 -> "1 boleto"
        else -> "$n boletos"
    }

    private fun tituloDe(c: Compra): String = c.evento?.titulo?.ifBlank { null } ?: "Compra ${c.folio}"

    /**
     * «En curso»: lo que todavía se puede pagar, lo que está en reembolso y lo pagado de eventos que no han pasado. El resto es
     * «Historial», incluida la compra a la que le falta la cuenta: lo que hay que hacer ya sale arriba, en su aviso.
     */
    fun seccion(c: Compra, ahora: Long): V4SeccionDeCompra = when {
        c.reembolsoQuePideCuenta != null -> V4SeccionDeCompra.HISTORIAL
        esVigente(c, ahora) -> V4SeccionDeCompra.EN_CURSO
        c.estadoEn(ahora) == EstadoDeCompra.Pagada && c.evento?.cancelado != true && !eventoYaPaso(c.evento?.inicio, ahora) ->
            V4SeccionDeCompra.EN_CURSO
        else -> V4SeccionDeCompra.HISTORIAL
    }

    /** Solo lo que pide algo al comprador: primero las cuentas que faltan, luego los pagos con tarjeta que aún se pueden terminar. */
    fun pendientes(lista: List<Compra>, ahora: Long): List<V4Pendiente> {
        val cuentas = lista.mapNotNull { c ->
            val r = c.reembolsoQuePideCuenta ?: return@mapNotNull null
            val pide = "anos una CLABE a tu nombre y te devolvemos ${precio(r.monto)}."
            V4Pendiente(
                compra = c,
                tipo = V4TipoDePendiente.DAR_CUENTA,
                reembolso = r,
                titulo = "Falta tu cuenta para devolverte el dinero",
                detalle = if (c.evento?.cancelado == true) "«${tituloDe(c)}» se canceló. D$pide" else "«${tituloDe(c)}»: d$pide",
                boton = "Dar mi cuenta",
            )
        }
        // De varios intentos sin pagar del mismo evento solo avisa el más reciente.
        val pagos = agruparIntentos(lista, ahora).map { it.principal }
            .filter { it.puedeReintentarElPago(ahora) && it.evento?.cancelado != true }
            .map { c ->
                V4Pendiente(
                    compra = c,
                    tipo = V4TipoDePendiente.TERMINAR_PAGO,
                    reembolso = null,
                    titulo = if (c.estado == EstadoDeCompra.Fallida) "El banco rechazó el pago" else "Termina tu pago",
                    detalle = "«${tituloDe(c)}»: tus lugares siguen apartados. Si pasa el tiempo, tendrás que elegirlos de nuevo.",
                    boton = "Terminar mi pago",
                )
            }
        return cuentas + pagos
    }

    /** `intentoAnterior`: la fila es un intento viejo del mismo evento y se distingue por su día y hora. */
    fun fila(c: Compra, ahora: Long, intentoAnterior: Boolean = false): V4TextoDeFila {
        val estado = c.estadoEn(ahora)
        val liberadaSinCobro = estado == EstadoDeCompra.Fallida && !c.sigueApartada(ahora)
        val devuelta = fraseDeDevolucion(c, ahora)
        val motivo = when {
            devuelta != null -> devuelta
            intentoAnterior -> intentoDel(c.creadaEn, ahora)
            c.evento?.cancelado == true -> "El evento se canceló"
            estado == EstadoDeCompra.Fallida -> "El banco rechazó el pago"
            estado == EstadoDeCompra.Vencida -> "Se liberaron tus lugares"
            estado == EstadoDeCompra.PorPagar -> "Esperando tu pago"
            else -> c.reembolsos.firstOrNull { it.estado.equals("PENDING", ignoreCase = true) }
                ?.let { "Reembolso de ${precio(it.monto)} en camino" }
                ?: fechaCorta(c.evento?.inicio, c.evento?.timezone, ahora)
        }
        val (chip, tono) = when {
            c.devolucion != null -> CANCELADA_Y_DEVUELTA to V4Tono.Neutro
            c.reembolsoQuePideCuenta != null -> "Falta tu cuenta" to V4Tono.Atencion
            liberadaSinCobro -> "No te cobramos" to V4Tono.Neutro
            estado == EstadoDeCompra.Fallida -> "Pago rechazado" to V4Tono.Error
            estado == EstadoDeCompra.PorPagar -> "Por pagar" to V4Tono.Atencion
            estado == EstadoDeCompra.Vencida -> "Venció" to V4Tono.Neutro
            estado == EstadoDeCompra.Cancelada -> "Cancelada" to V4Tono.Neutro
            estado == EstadoDeCompra.ReembolsoEnCurso -> "En reembolso" to V4Tono.Info
            estado == EstadoDeCompra.Reembolsada -> "Reembolsada" to V4Tono.Ok
            else -> "Pagada" to V4Tono.Ok
        }
        return V4TextoDeFila(
            detalle = listOfNotNull(boletos(c.boletos), motivo.takeIf { it.isNotEmpty() }).joinToString(" · "),
            // Solo si el servidor dijo FAILED y los lugares ya se soltaron se sabe que no se cobró nada.
            importe = if (liberadaSinCobro) 0.0 else c.total,
            estado = chip,
            tono = tono,
        )
    }

    /** «Devueltos $X el jue 18 feb por el organizador.»; null si la compra no es una cancelada ya devuelta. */
    fun fraseDeDevolucion(c: Compra, ahora: Long): String? = c.devolucion?.let {
        fraseDevolucionDelComprador(precio(it.monto), fechaCorta(it.fecha, null, ahora))
    }

    /** «sáb 27 feb»; con el año si es de un año anterior o falta casi un año. Vacío sin fecha. */
    fun fechaCorta(iso: String?, zona: String?, ahora: Long): String {
        val ms = FormatoEquipo.parseInstante(iso) ?: return ""
        val huso = ZonaDelEvento.zona(zona)
        fun anio(t: Long) = Calendar.getInstance(huso, Locale.US).also { it.timeInMillis = t }.get(Calendar.YEAR)
        val conAnio = anio(ms) < anio(ahora) || ms - ahora > CASI_UN_ANIO_MS
        val patron = if (conAnio) "EEE d MMM yyyy" else "EEE d MMM"
        return SimpleDateFormat(patron, LOCALE_MX).also { it.timeZone = huso }.format(ms).lowercase(LOCALE_MX).replace(".", "").replace(",", "")
    }

    private fun intentoDel(iso: String?, ahora: Long): String {
        val dia = fechaCorta(iso, null, ahora)
        if (dia.isEmpty()) return "Intento sin pagar"
        val hora = SimpleDateFormat("HH:mm", LOCALE_MX).also { it.timeZone = ZONA_MX }.format(FormatoEquipo.parseInstante(iso))
        return "Intento del $dia · $hora"
    }

    fun metodoLegible(m: String?): String = when (m?.uppercase()) {
        "CARD", "CLIP", null -> "Tarjeta"
        "APPLE_PAY" -> "Apple Pay"
        "GOOGLE_PAY" -> "Google Pay"
        "SPEI", "BANK_TRANSFER" -> "Transferencia SPEI"
        "OXXO" -> "Pago en OXXO"
        "CASH" -> "Efectivo"
        "PAYPAL" -> "PayPal"
        else -> "Otro medio"
    }

    /** «Comprada el jue 18 feb · Tarjeta»; sin pagar es un «Intento del…», no una compra. */
    fun subtituloDelDetalle(c: Compra, ahora: Long): String {
        val sinPagar = c.estado == EstadoDeCompra.PorPagar || c.estado == EstadoDeCompra.Fallida
        val dia = fechaCorta(c.creadaEn, null, ahora)
        val cuando = if (dia.isEmpty()) null else if (sinPagar) "Intento del $dia" else "Comprada el $dia"
        return listOfNotNull(cuando, metodoLegible(c.metodo)).joinToString(" · ")
    }

    /** Los renglones del recibo sobre el total. Sin desglose del servidor se dice solo lo que se sabe: cuántos y cómo se pagó. */
    fun lineasDelRecibo(c: Compra, extra: V4ExtraDeCompra?): List<V4LineaDeRecibo> {
        val d = extra?.desglose ?: return listOfNotNull(
            c.boletos.takeIf { it > 0 }?.let { V4LineaDeRecibo("Boletos", it.toString()) },
            V4LineaDeRecibo("Pago", metodoLegible(c.metodo)),
        )
        return listOfNotNull(
            V4LineaDeRecibo(extra.lugares ?: boletos(c.boletos) ?: "Precio de los boletos", precio(d.boletos)),
            V4LineaDeRecibo("Cargo por servicio", precio(d.cargo)),
            V4LineaDeRecibo("IVA", precio(d.iva)),
            d.descuento.takeIf { it > 0 }?.let { V4LineaDeRecibo("Descuento", "−${precio(it)}") },
        )
    }

    fun rotuloDelTotal(c: Compra, ahora: Long): String = when {
        c.estado == EstadoDeCompra.Pagada -> "Total pagado"
        (c.estado == EstadoDeCompra.PorPagar || c.estado == EstadoDeCompra.Fallida) && c.sigueApartada(ahora) -> "Total a pagar"
        else -> "Total"
    }

    /**
     * Los extras de `GET orders/mine`, por folio. El desglose solo existe si vienen `subtotal`, `fees` y `taxAmount` (el mismo
     * criterio que la tienda web); lo mal formado se omite y la compra se sigue viendo.
     */
    fun extras(raw: String): Map<String, V4ExtraDeCompra> {
        val arr = runCatching { JSONArray(raw) }.getOrNull() ?: return emptyMap()
        return (0 until arr.length()).mapNotNull { i ->
            val o = arr.optJSONObject(i) ?: return@mapNotNull null
            val folio = o.optString("publicId").takeIf { it.isNotBlank() } ?: return@mapNotNull null
            val evento = o.optJSONObject("event")
            folio to V4ExtraDeCompra(
                imagen = evento?.optStringOrNull("image"),
                arte = parseArteEvento(evento?.optJSONObject("artwork")),
                desglose = desglose(o),
                lugares = lugares(o.optJSONArray("items")),
            )
        }.toMap()
    }

    private fun desglose(o: JSONObject): V4Desglose? {
        fun importe(clave: String): Double? = if (o.isNull(clave)) null else o.optString(clave).toDoubleOrNull()
        return V4Desglose(
            boletos = importe("subtotal") ?: return null,
            cargo = importe("fees") ?: return null,
            iva = importe("taxAmount") ?: return null,
            descuento = importe("discountAmount") ?: 0.0,
        )
    }

    /**
     * «2 × Platea baja · Fila F · 11 y 12» con los boletos de la orden. Sin una sola zona, o si no cuadran con la cantidad, null (la
     * pantalla dice solo cuántos son).
     */
    fun lugares(items: JSONArray?): String? {
        if (items == null) return null
        val partidas = (0 until items.length()).mapNotNull { items.optJSONObject(it) }
        val cantidad = partidas.sumOf { it.optInt("quantity", 0) }
        val tickets = partidas.flatMap { p ->
            val t = p.optJSONArray("tickets") ?: JSONArray()
            (0 until t.length()).mapNotNull { t.optJSONObject(it) }
        }
        if (cantidad <= 0 || tickets.size != cantidad) return null
        val zonas = tickets.map { it.optStringOrNull("section")?.trim().orEmpty() }.toSet()
        val zona = zonas.singleOrNull()?.takeIf { it.isNotEmpty() } ?: return null
        val base = "$cantidad × $zona"
        val fila = tickets.map { it.optStringOrNull("row")?.trim().orEmpty() }.toSet().singleOrNull() ?: return base
        if (V4InicioLogica.esFilaDeAdmisionGeneral(fila)) return base
        val numeros = tickets.mapNotNull { it.optStringOrNull("seatNumber")?.trim()?.takeIf { n -> n.isNotEmpty() } }
        if (numeros.size != cantidad) return base
        val ordenados = if (numeros.all { it.toIntOrNull() != null }) numeros.sortedBy { it.toInt() } else numeros.sorted()
        return "$base · Fila $fila · ${V4InicioBoletoLogica.listaConY(ordenados)}"
    }
}
