package mx.boletera.mobile.data

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.math.BigDecimal
import java.math.RoundingMode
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
            e.esSesionVencida -> ErrorPersonal(TipoErrorPersonal.SESION_VENCIDA, MENSAJE_SESION_VENCIDA)
            e.esSinPermiso -> ErrorPersonal(TipoErrorPersonal.SIN_PERMISO, MENSAJE_SIN_PERMISO)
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

/** «$1,234.50»: dos decimales, para totales y desgloses. Un solo formateador: `Dinero`. */
fun dinero(n: Double): String = Dinero.pesos(redondear2(n), 2)

/**
 * Un retiro de caja no puede ser mayor que el efectivo que debe haber: sacar más dejaría el corte en negativo. Null si está bien
 * (o si todavía no se sabe cuánto hay: el servidor sigue siendo quien decide).
 */
fun errorDeRetiro(monto: Double?, efectivoEsperado: Double?): String? {
    if (monto == null || efectivoEsperado == null || monto <= 0) return null
    return if (redondear2(monto) > redondear2(efectivoEsperado)) "En caja debe haber ${dinero(efectivoEsperado)}. No se puede retirar más." else null
}

/** «$500» o «$1,000»: para los botones de billete (sin centavos si son pesos exactos). */
fun billete(n: Double): String = Dinero.pesosAuto(n)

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

/**
 * Accesos rápidos: importe exacto, siguiente múltiplo de 50 y 100, y billetes comunes que alcanzan. Máximo 6.
 * Desde un total de $1,000 ya no hay billete chico que lo cubra: se ofrece el exacto y los redondeos de la caja, el siguiente
 * múltiplo de 500 y el de 1,000 («$1,260» → $1,260, $1,500, $2,000; «$1,000» → $1,000, $1,500, $2,000; «$3,500» → $3,500, $4,000, $5,000).
 * Son tres como máximo para que, con «Otro monto», queden dos filas visibles sin desplazar en el teléfono.
 * Solo cambia cuáles botones se ofrecen: el cambio y el cobro se calculan igual con cualquier monto recibido.
 */
fun opcionesEfectivoRapido(total: Double): List<Double> {
    val monto = redondear2(total)
    if (!(monto > 0)) return emptyList()
    if (monto >= 1000.0) {
        val sig500 = Math.floor(monto / 500) * 500 + 500
        val sig1000 = Math.floor(monto / 1000) * 1000 + 1000
        return sortedSetOf(monto, sig500, sig1000, sig1000 + 1000).take(3)
    }
    val candidatos = sortedSetOf(monto)
    val de50 = Math.ceil(monto / 50) * 50
    val de100 = Math.ceil(monto / 100) * 100
    if (de50 > monto) candidatos.add(de50)
    if (de100 > monto) candidatos.add(de100)
    for (b in listOf(50.0, 100.0, 200.0, 500.0, 1000.0)) if (b >= monto) candidatos.add(b)
    return candidatos.take(6)
}

/**
 * Atajos del efectivo de un pago mixto (TQ-G3): billetes comunes que dejan algo para la tarjeta, de menor a mayor,
 * máximo cuatro. Un total chico no ofrece atajos (solo «Otro monto»).
 */
fun opcionesEfectivoMixto(total: Double): List<Double> {
    val monto = redondear2(total)
    return listOf(100.0, 200.0, 500.0, 1000.0).filter { it < monto - 0.005 }.take(4)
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
    val dia = SimpleDateFormat("EEE d MMM ·", Locale("es", "MX"))
        .apply { timeZone = ZONA_MX }
        .format(java.util.Date(ms))
        .replace(".", "")
    return "$dia ${Hora12.formato(ms, ZONA_MX)}"
}

/** «18:42» en hora de México. */
fun horaCorta(iso: String?): String {
    val ms = milisDeIso(iso) ?: return ""
    return Hora12.formato(ms, ZONA_MX)
}

/** «18:42» en hora de México a partir de milisegundos. */
fun horaDeMs(ms: Long): String = Hora12.formato(ms, ZONA_MX)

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
    /** `zone` del API: con ella el plano del recinto une cada sección con su zona (`section.slug == zone`). */
    val zona: String? = null,
    /** Cuántos boletos tuvo la zona (`totalQuantity`), si el servidor lo manda: la barra de disponibles de Vender. */
    val total: Int? = null,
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
    /** El arte del evento (`image`), si `taquilla/events` lo manda: la miniatura de «Elegir función». Hoy el servidor no lo manda. */
    val imagen: String? = null,
    /**
     * Zona horaria de la función (`timezone` del evento; si no, `venue.timezone`): la hora se dice en la de su recinto y «Hoy» es su
     * día. Null (API anterior o un teléfono sin señal que no la recuerda) = Ciudad de México, como hasta ahora.
     */
    val zona: String? = null,
)

data class PosTerminal(val id: String, val nombre: String)

data class PosTurnoAbierto(
    val sessionId: String,
    val fondo: Double,
    val retomado: Boolean,
    /** Cuándo se abrió el turno en el servidor (ISO). En un turno retomado es el de hace horas o días. */
    val inicio: String? = null,
)

/** La respuesta del ensayo: la cuenta y, en mixto con partes, lo que queda en efectivo y si las partes suman. */
data class EnsayoDelServidor(val cuenta: CartQuote, val cashDue: Double?, val partsMatch: Boolean)

data class PosCobro(
    val orderId: String,
    val folio: String,
    val total: Double,
    val boletos: Int,
    val metodo: String,
    val recibido: Double?,
    val cambio: Double?,
    /** `cashDue`: lo que la orden pide en efectivo (total − tarjeta). Null en una API anterior. */
    val cashDue: Double? = null,
    /** Partes del pago que quedaron en la orden (el mixto ajustado trae el efectivo nuevo). */
    val partes: List<Pair<String, Double>> = emptyList(),
    /** `status` de la orden («COMPLETED»…), si el servidor lo manda. */
    val estado: String? = null,
    /** `shareUrl`: el enlace de la compra para WhatsApp o correo. Null si el cobro fue una repetición o la API es anterior. */
    val enlace: String? = null,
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
    /**
     * Partes del pago (`paymentParts` del API, 21-12-2026): método y monto. Una venta normal trae una sola parte con todo el total, la
     * mixta dos (efectivo y tarjeta) y la cortesía ninguna. Vacío también si el API es anterior: ahí solo vale la marca local.
     */
    val partes: List<Pair<String, Double>> = emptyList(),
    /** Correo real del comprador (`buyerEmail`); null si la venta se hizo sin correo o el API es anterior. */
    val correo: String? = null,
    /**
     * Zonas de la venta (`zones` del API, 21-12-2026): nombre y boletos, la de más boletos primero. Vacío si el API es anterior o la
     * venta no trae nombre: la fila se ve como siempre («2 boletos»).
     */
    val zonas: List<Pair<String, Int>> = emptyList(),
)

/**
 * Título de una venta del Corte (diseño 54): «2 × Platea baja» con una sola zona. Con varias zonas queda «3 boletos» y los nombres van en
 * el detalle ([zonasDeVenta]); sin zonas, «2 boletos» como siempre.
 */
fun tituloDeVentaReciente(v: PosVentaReciente): String {
    val una = v.zonas.singleOrNull()
    return if (una != null) "${una.second} × ${una.first}" else "${v.boletos} ${if (v.boletos == 1) "boleto" else "boletos"}"
}

/** Las zonas de una venta de varias zonas («Platea baja + Luneta») para el detalle de la fila; null si no hay o es una sola. */
fun zonasDeVenta(v: PosVentaReciente): String? = if (v.zonas.size >= 2) v.zonas.joinToString(" + ") { it.first } else null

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
    /** Efectivo de ventas sin boleto que ya cuenta en el esperado. */
    val efectivoSinBoleto: Double = 0.0,
    /** Lo que salió del cajón por devoluciones; ya está restado del esperado. */
    val devueltoEnCaja: Double = 0.0,
    /** Importe y ventas que un gerente todavía no registra. No cambian el esperado. */
    val devolucionesPorRegistrar: Double = 0.0,
    val devolucionesPorRegistrarCuantas: Int = 0,
    /** Cuántas se devolvieron con un toque, sin PIN. */
    val devolucionesSinPin: Int = 0,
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

    /** Parte en efectivo y parte con tarjeta: el API lo recibe como CASH con `paymentParts`. */
    MIXTO("CASH", "Mixto"),
}

/** Qué se está vendiendo ahora (para saber si un reintento es la misma venta). */
data class PosVenta(
    val eventId: String,
    val offerId: String,
    val cantidad: Int,
    val metodo: MetodoPago,
    val tipos: Map<String, Int>,
    /** Pago mixto: lo que se paga en efectivo (el resto va en tarjeta). */
    val efectivoMixto: Double? = null,
    /** Cortesía: total en cero, con motivo y PIN de gerente. */
    val cortesia: Boolean = false,
    val motivoCortesia: String = "",
    val pinGerente: String = "",
    /** Código de descuento ya autorizado por el gerente. */
    val codigoPromo: String = "",
    /** Nombre, correo y celular del comprador (opcionales). No entran en la firma: son la misma venta. */
    val comprador: PosComprador = PosComprador(),
    /**
     * Lugar exacto: los ids de asiento que se eligieron en el plano o en la lista. Vacío = se vende por zona y cantidad. Con
     * asientos, `cantidad` es la de asientos y el servidor los aparta o los consume de los apartados (`seatIds`).
     */
    val asientos: List<String> = emptyList(),
) {
    /** Dos ventas con la misma firma son la misma venta: reutilizan su `clientSaleId`. */
    fun firma(): String =
        "$eventId|$offerId|$cantidad|${metodo.name}|" +
            tipos.filterValues { it > 0 }.toSortedMap().entries.joinToString(",") { "${it.key}=${it.value}" } +
            "|mx=${efectivoMixto ?: ""}|c=$cortesia|p=$codigoPromo" +
            // Otros asientos son otra venta: no reutilizan el `clientSaleId` de la anterior.
            if (asientos.isEmpty()) "" else "|s=${asientos.sorted().joinToString(",")}"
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
                    zona = o.optStringOrNull("zone"),
                    total = o.optIntOrNull("totalQuantity"),
                )
            }.sortedWith(compareBy<PosOferta> { it.precio }.thenBy { it.nombre.lowercase() }),
            tipos = parseBuyerTypes(e.optJSONArray("buyerTypes")),
            imagen = e.optStringOrNull("image") ?: e.optStringOrNull("bannerImage"),
            zona = e.optStringOrNull("timezone") ?: e.optJSONObject("venue")?.optStringOrNull("timezone"),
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
        inicio = o.optStringOrNull("startedAt"),
    )
}

/** Un número del API que puede venir como número o como texto («450.00»); ausente o ilegible = null. */
internal fun JSONObject.optNumeroOrNull(clave: String): Double? {
    if (!has(clave) || isNull(clave)) return null
    val v = opt(clave)
    val n = when (v) {
        is Number -> v.toDouble()
        is String -> v.trim().toDoubleOrNull()
        else -> null
    }
    return n?.takeIf { !it.isNaN() && !it.isInfinite() }
}

internal fun parsePosCobro(raw: String): PosCobro {
    val o = JSONObject(raw)
    val publicId = o.optStringOrNull("publicId") ?: o.optStringOrNull("orderId") ?: ""
    return PosCobro(
        orderId = o.optStringOrNull("orderId") ?: "",
        folio = publicId,
        total = o.optNumeroOrNull("total") ?: 0.0,
        boletos = o.optInt("quantity", 0),
        metodo = o.optStringOrNull("paymentMethod") ?: "",
        recibido = o.optNumeroOrNull("cashReceived"),
        cambio = o.optNumeroOrNull("changeGiven"),
        cashDue = o.optNumeroOrNull("cashDue"),
        partes = o.optJSONArray("paymentParts")?.let { arr ->
            (0 until arr.length()).mapNotNull { j ->
                val p = arr.optJSONObject(j) ?: return@mapNotNull null
                val monto = p.optNumeroOrNull("amount") ?: return@mapNotNull null
                if (monto > 0) p.optString("method").uppercase() to monto else null
            }
        } ?: emptyList(),
        estado = o.optStringOrNull("status"),
        enlace = enlaceValido(o.optStringOrNull("shareUrl")),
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
                correo = correoReal(v.optStringOrNull("buyerEmail")),
                partes = v.optJSONArray("paymentParts")?.let { arr ->
                    (0 until arr.length()).mapNotNull { j ->
                        val p = arr.optJSONObject(j) ?: return@mapNotNull null
                        val monto = p.optDouble("amount", 0.0)
                        if (monto > 0) p.optString("method").uppercase() to monto else null
                    }
                } ?: emptyList(),
                zonas = parseZonasDeVenta(v),
            )
        },
        efectivoSinBoleto = o.optDouble("efectivoSinBoleto", 0.0),
        devueltoEnCaja = o.optDouble("devueltoEnCaja", 0.0),
        devolucionesPorRegistrar = o.optDouble("devolucionesPorRegistrar", 0.0),
        devolucionesPorRegistrarCuantas = o.optInt("devolucionesPorRegistrarCuantas", 0),
        devolucionesSinPin = o.optInt("devolucionesSinPin", 0),
    )
}

/** `zones` de una venta reciente (`[{ name, quantity }]`); sin ese arreglo, `zoneName` si es una sola zona. Vacío si no hay nombre. */
internal fun parseZonasDeVenta(v: JSONObject): List<Pair<String, Int>> {
    val arr = v.optJSONArray("zones")
    if (arr != null) {
        return (0 until arr.length()).mapNotNull { i ->
            val z = arr.optJSONObject(i) ?: return@mapNotNull null
            val nombre = z.optStringOrNull("name")?.trim()?.takeIf { it.isNotEmpty() } ?: return@mapNotNull null
            nombre to z.optInt("quantity", 0)
        }
    }
    val nombre = v.optStringOrNull("zoneName")?.trim()?.takeIf { it.isNotEmpty() && !it.contains(" + ") } ?: return emptyList()
    return listOf(nombre to v.optInt("quantity", 0))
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

/**
 * Cuerpo de `POST taquilla/checkout`. El efectivo recibido y el cambio solo viajan en cobros con efectivo.
 * Mixto: `paymentMethod` CASH y `paymentParts` con lo de efectivo y lo de tarjeta (igual que la taquilla web).
 * Cortesía: `isComp`, motivo y PIN de gerente; no lleva partes ni efectivo.
 */
internal fun cuerpoDeCobro(
    terminalId: String,
    sessionId: String,
    cashierId: String?,
    venta: PosVenta,
    clientSaleId: String,
    recibido: Double?,
    cambio: Double?,
    total: Double? = null,
    holdIds: List<String> = emptyList(),
    /**
     * Lo que el cajero tenía en pantalla (en pago mixto, el total completo). Si el total real es MAYOR el servidor no cobra ni crea la
     * orden: contesta 409 `ORDER_TOTAL_CHANGED` y se confirma antes. Una cortesía no cobra: no lo lleva. Sin él (ventas ya guardadas
     * por una versión anterior) el servidor no compara nada. Un total en pantalla de $0 (descuento total) SÍ se manda: el API acepta 0
     * (`@Min(0)` y `totalExceedsExpected(total, 0)`), y omitirlo dejaba esa venta sin protección si el total real resulta mayor.
     */
    expectedTotal: Double? = null,
    /**
     * El total del ensayo (con los lugares apartados): la orden tiene que dar ESE total, ni más ni menos (409 `ORDER_TOTAL_CHANGED`).
     * La venta sin señal y la cortesía nunca lo llevan.
     */
    totalEnsayado: Double? = null,
    /** Cobros anteriores sin respuesta: el servidor los aclara antes de cobrar este (ver `TaquillaVentaAnterior.kt`). */
    ventasSinRespuesta: List<String> = emptyList(),
): JSONObject {
    val datos = JSONObject()
        .put("eventId", venta.eventId)
        .put("offerId", venta.offerId)
        .put("quantity", venta.cantidad)
        .put("paymentMethod", if (venta.cortesia) "COMP" else venta.metodo.api)
        .put("clientSaleId", clientSaleId)
        // Esta caja anota cada salida de efectivo: lo cobrado sin boletos entra a su corte.
        .put("registraDevoluciones", true)
    if (!cashierId.isNullOrBlank()) datos.put("cashierId", cashierId)
    if (venta.cortesia) {
        datos.put("isComp", true)
        datos.put("compReason", venta.motivoCortesia.trim().ifBlank { "house" })
        datos.put("managerPin", venta.pinGerente)
    } else {
        val usaEfectivo = venta.metodo == MetodoPago.EFECTIVO || venta.metodo == MetodoPago.MIXTO
        if (usaEfectivo && recibido != null) {
            datos.put("cashReceived", recibido)
            datos.put("changeGiven", cambio ?: 0.0)
        }
        if (venta.metodo == MetodoPago.MIXTO && total != null) {
            val efectivo = redondear2((venta.efectivoMixto ?: 0.0).coerceIn(0.0, total))
            val tarjeta = redondear2(total - efectivo)
            // Una parte en $0 ya no es mixto: va solo la que lleva dinero y la venta se cobra con esa forma.
            val partes = listOf("CASH" to efectivo, "CARD" to tarjeta).filter { it.second > 0.004 }
            if (partes.size == 1) {
                datos.put("paymentMethod", partes[0].first)
                if (partes[0].first == "CARD") {
                    datos.remove("cashReceived")
                    datos.remove("changeGiven")
                }
            }
            val arreglo = JSONArray()
            partes.forEach { (forma, monto) -> arreglo.put(JSONObject().put("method", forma).put("amount", monto)) }
            if (partes.isNotEmpty()) datos.put("paymentParts", arreglo)
            // La misma marca que lleva el ensayo, solo cuando de verdad son dos formas.
            if (partes.size == 2) datos.put("mixed", true)
        }
        if (venta.codigoPromo.isNotBlank()) datos.put("discountCode", venta.codigoPromo.trim())
        if (expectedTotal != null && expectedTotal >= 0.0) datos.put("expectedTotal", redondear2(expectedTotal))
        if (totalEnsayado != null && totalEnsayado >= 0.0) datos.put("totalEnsayado", redondear2(totalEnsayado))
    }
    if (ventasSinRespuesta.isNotEmpty()) datos.put("ventasSinRespuesta", JSONArray(ventasSinRespuesta))
    val tipos = tiposDeCobroJson(venta.tipos)
    if (tipos.length() > 0) datos.put("buyerTypes", tipos)
    // T8: los lugares que se apartaron al abrir el cobro; la orden los consume en vez de apartar otros.
    // Va SIEMPRE, también vacía: sin la lista, al subir una venta guardada el servidor suelta apartados de la caja que pueden ser de otra venta.
    datos.put("holdIds", JSONArray(holdIds))
    // Lugar exacto: los asientos elegidos; si los apartados ya vencieron, el servidor aparta estos mismos y no otros.
    if (venta.asientos.isNotEmpty()) datos.put("seatIds", JSONArray(venta.asientos))
    // T2: el comprador, si lo dieron. Lo vacío no se manda.
    agregarComprador(datos, venta.comprador)
    return JSONObject()
        .put("terminalId", terminalId)
        .put("sessionId", sessionId)
        .put("checkoutData", datos)
}

// ───────────────────────── Llamadas ─────────────────────────

class TaquillaApi(private val api: ApiClient) {

    suspend fun funciones(): List<PosFuncion> = funcionesParaHoy(parsePosFunciones(api.get("taquilla/events")))

    /** Total real (cargos, IVA y descuentos) que cobrará el servidor, como en la taquilla web. */
    suspend fun cotizar(
        eventId: String,
        offerId: String,
        cantidad: Int,
        tipos: Map<String, Int>,
        codigoPromo: String = "",
        metodo: MetodoPago = MetodoPago.EFECTIVO,
    ): CartQuote {
        // Canal de la taquilla y forma de pago de la orden: sin ellos el servidor cotizaba con los cargos de la web.
        val cuerpo = cuerpoDeCotizacion(eventId, offerId, cantidad, tipos, codigoPromo, metodo)
        return parseCartQuote(api.post("pricing/calculate-cart", cuerpo, plazoCorto = true))
    }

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

    /** Registra una venta ya cobrada en la terminal, con el cuerpo tal como se guardó (misma `clientSaleId`). */
    suspend fun registrar(cuerpo: JSONObject): PosCobro = parsePosCobro(api.post("taquilla/checkout", cuerpo, plazoCorto = true))

    /** El cobro con terminal que el aparato ya hizo: el servidor queda sabiendo de la venta antes del checkout. */
    suspend fun anotarVenta(clientSaleId: String, cuerpo: JSONObject): VentaDeCaja? {
        val raw = api.post("taquilla/ventas/${urlSegura(clientSaleId)}/anotar", cuerpo, plazoCorto = true)
        return runCatching {
            parseVentasDeCaja(JSONObject().put("ventas", JSONArray().put(JSONObject(raw))).toString()).firstOrNull()
        }.getOrNull()
    }

    /** La devolución de una venta de caja: la deja DEVUELTA. */
    suspend fun devolverVenta(clientSaleId: String, cuerpo: JSONObject): RespuestaDevolucion =
        parseRespuestaDevolucion(api.post("taquilla/ventas/${urlSegura(clientSaleId)}/devolver", cuerpo, plazoCorto = true))

    /** El gerente registra lo que se devolvió sin conexión: no asienta dinero nuevo. */
    suspend fun registrarDevolucion(clientSaleId: String, terminalId: String, motivo: String, pin: String): VentaDeCaja? {
        val cuerpo = JSONObject().put("terminalId", terminalId).put("motivo", motivo).put("managerPin", pin)
        val raw = api.post("taquilla/ventas/${urlSegura(clientSaleId)}/registrar", cuerpo, plazoCorto = true)
        return runCatching {
            parseVentasDeCaja(JSONObject().put("ventas", JSONArray().put(JSONObject(raw))).toString()).firstOrNull()
        }.getOrNull()
    }

    /** Una venta de caja como la tiene el servidor ahora mismo. Null si la respuesta no se entiende. */
    suspend fun ventaDeCaja(clientSaleId: String, terminalId: String): VentaDeCaja? {
        val raw = api.get("taquilla/ventas/${urlSegura(clientSaleId)}?terminalId=${urlSegura(terminalId)}", plazoCorto = true)
        return runCatching {
            parseVentasDeCaja(JSONObject().put("ventas", JSONArray().put(JSONObject(raw))).toString()).firstOrNull()
        }.getOrNull()
    }

    /** Las ventas de caja del turno con su estado (lo usa el corte). */
    suspend fun ventasDelTurno(sessionId: String): List<VentaDeCaja> =
        parseVentasDeCaja(api.get("taquilla/ventas?sessionId=${urlSegura(sessionId)}", plazoCorto = true))

    suspend fun cobrar(
        terminalId: String,
        sessionId: String,
        cashierId: String?,
        venta: PosVenta,
        clientSaleId: String,
        recibido: Double?,
        cambio: Double?,
        total: Double? = null,
        holdIds: List<String> = emptyList(),
        expectedTotal: Double? = null,
        totalEnsayado: Double? = null,
        ventasSinRespuesta: List<String> = emptyList(),
    ): PosCobro {
        val cuerpo = cuerpoDeCobro(
            terminalId, sessionId, cashierId, venta, clientSaleId, recibido, cambio, total, holdIds, expectedTotal, totalEnsayado,
            ventasSinRespuesta,
        )
        val cobro = parsePosCobro(api.post("taquilla/checkout", cuerpo))
        // Si el servidor no repite lo recibido, se conserva lo que se tecleó en pantalla. El cambio NO se rellena con el de
        // la pantalla: lo calcula el servidor con el total real de la orden y, si no lo manda, `cierreDeVenta` lo calcula.
        return cobro.copy(recibido = cobro.recibido ?: recibido)
    }

    /** Lo que cobraría ESTA venta con sus lugares apartados, sin crear nada. Null = API anterior (404). */
    suspend fun ensayar(
        terminalId: String,
        sessionId: String,
        cashierId: String?,
        venta: PosVenta,
        holdIds: List<String>,
        total: Double? = null,
        ventasSinRespuesta: List<String> = emptyList(),
    ): EnsayoDelServidor? = try {
        val cuerpo = EnsayoDeCobro.cuerpo(terminalId, sessionId, cashierId, venta, holdIds, total, ventasSinRespuesta)
        val r = api.post(EnsayoDeCobro.RUTA, cuerpo, plazoCorto = true)
        val o = JSONObject(r)
        EnsayoDelServidor(parseCartQuote(r), o.optNumeroOrNull("cashDue"), o.optBoolean("partsMatch", true))
    } catch (e: ApiException) {
        // Solo un API sin la ruta deja caer a la cotización del carrito; un 404 de negocio no abre la terminal.
        if (rutaInexistente(e)) null else throw e
    }

    suspend fun resumen(sessionId: String): PosResumen =
        parsePosResumen(api.get("taquilla/session/summary?sessionId=${urlSegura(sessionId)}"))

    suspend fun cerrarTurno(
        sessionId: String,
        cashierId: String?,
        contado: Double,
        pin: String?,
        /** Cobros de terminal sin registrar (ver [ventasParaElCorte]): con ellos el servidor pide PIN y motivo. */
        pendientes: JSONArray? = null,
        /** No se pudieron leer las ventas del turno: el API pide motivo y PIN. */
        sinLeer: Boolean = false,
    ): PosCierre {
        val cuerpo = JSONObject().put("sessionId", sessionId).put("closingCashCounted", contado)
        if (!cashierId.isNullOrBlank()) cuerpo.put("cashierId", cashierId)
        if (!pin.isNullOrBlank()) cuerpo.put("managerPin", pin)
        if (pendientes != null && pendientes.length() > 0) {
            cuerpo.put("pendientes", pendientes).put("motivo", CobroConTerminal.MOTIVO_DEL_CIERRE)
        }
        if (sinLeer) {
            cuerpo.put("sinLeer", true)
            if (!cuerpo.has("motivo")) cuerpo.put("motivo", CobroConTerminal.MOTIVO_SIN_LEER)
        }
        return parsePosCierre(api.post("taquilla/session/end", cuerpo, plazoCorto = true))
    }

    suspend fun buscarOrdenes(q: String, organizationId: String?): List<PosOrden> {
        val cuerpo = JSONObject().put("q", q.trim())
        if (!organizationId.isNullOrBlank()) cuerpo.put("organizationId", organizationId)
        return parsePosOrdenes(api.post("taquilla/willcall/lookup", cuerpo))
    }

    /** Lo que falta por entregar de las próximas funciones (`q` vacío). Un servidor anterior responde 400: ver [PorEntregar]. */
    suspend fun ordenesPorEntregar(organizationId: String?): List<PosOrden> = buscarOrdenes("", organizationId)

    /** Retiro de efectivo a media jornada. Siempre pide el PIN del gerente. Devuelve el corte al día. */
    suspend fun retirar(sessionId: String, cashierId: String?, monto: Double, nota: String, pin: String): PosResumen {
        val cuerpo = JSONObject()
            .put("sessionId", sessionId)
            .put("amount", monto)
            .put("managerPin", pin)
        if (!cashierId.isNullOrBlank()) cuerpo.put("cashierId", cashierId)
        if (nota.isNotBlank()) cuerpo.put("note", nota.trim())
        return parsePosResumen(api.post("taquilla/session/cash-drop", cuerpo))
    }

    /** ¿El PIN es del gerente de la organización? Para cortesías y códigos de descuento. */
    suspend fun verificarPin(organizationId: String, pin: String) {
        api.post(
            "taquilla/manager-pin/verify",
            JSONObject().put("organizationId", organizationId).put("pin", pin),
        )
    }

    suspend fun entregar(orderId: String, cashierId: String, terminalId: String?) {
        val cuerpo = JSONObject().put("orderId", orderId).put("cashierId", cashierId)
        if (!terminalId.isNullOrBlank()) cuerpo.put("terminalId", terminalId)
        api.post("taquilla/willcall/fulfill", cuerpo)
    }

    // ── Ola 2: boleto en la mano, anular, apartar y vender sin señal ──

    /** T1/T4: el recibo con el código de cada boleto, para compartirlo o reenviarlo. */
    suspend fun recibo(orderId: String, terminalId: String): PosRecibo {
        val raw = api.get("taquilla/receipt/${urlSegura(orderId)}?terminalId=${urlSegura(terminalId)}")
        return parsePosRecibo(raw, orderId) ?: throw ApiException(0, "No pudimos leer el recibo.")
    }

    /** Enlace nuevo de la compra (`POST taquilla/orders/:id/share-link`): rota el token, el anterior vale 24 h más. Null si falla. */
    suspend fun enlaceDeOrden(orderId: String): String? =
        try {
            parseEnlaceDeOrden(api.post("taquilla/orders/${urlSegura(orderId)}/share-link", JSONObject()))
        } catch (e: kotlinx.coroutines.CancellationException) {
            throw e
        } catch (_: Exception) {
            null
        }

    /**
     * Pone o corrige el correo del comprador de una venta ya cobrada (`PATCH taquilla/orders/:id/buyer`): ahí le llega el código de 6
     * dígitos del enlace. Falla con `ApiException` si el correo no vale o la venta no es de taquilla ni está cobrada.
     */
    suspend fun guardarComprador(orderId: String, correo: String, nombre: String? = null, celular: String? = null): PosCompradorGuardado {
        val raw = api.patch("taquilla/orders/${urlSegura(orderId)}/buyer", cuerpoDeComprador(correo, nombre, celular))
        return parseCompradorGuardado(raw) ?: throw ApiException(0, "No pudimos guardar el correo.")
    }

    /** T3: anula la venta con el PIN del gerente. Devuelve el estado que dejó el servidor (REFUNDED, CANCELLED…). */
    suspend fun anular(orderId: String, sessionId: String?, motivo: String, pin: String): String? {
        val raw = api.post("taquilla/void", cuerpoDeAnulacion(orderId, sessionId, motivo, pin))
        return runCatching { JSONObject(raw).optStringOrNull("status") }.getOrNull()
    }

    /**
     * Cambio de boletos (`POST taquilla/exchange`): anula la venta del turno y emite otra con la diferencia en efectivo. NO se
     * reintenta solo si se corta la conexión: el servidor pudo haberlo hecho y repetirlo cobraría dos veces (cada intento es
     * una venta nueva); la pantalla manda a revisar las últimas ventas.
     */
    suspend fun cambiar(
        orderId: String,
        sessionId: String,
        terminalId: String,
        ofertaNuevaId: String?,
        cantidad: Int,
        pin: String,
    ): ResultadoDeCambio {
        val raw = api.post(
            "taquilla/exchange",
            cuerpoDeCambio(orderId, sessionId, terminalId, ofertaNuevaId, cantidad, pin),
            reintentar503 = false,
            sinReintentoDeRed = true,
        )
        return parseCambio(raw) ?: throw ApiException(0, "El servidor no dijo cómo quedó el cambio. Revisa las últimas ventas.")
    }

    /** T8: aparta los lugares de la venta. 409 si otro aparato ya los tiene. */
    suspend fun apartar(
        terminalId: String,
        sessionId: String,
        eventId: String,
        offerId: String,
        cantidad: Int,
        asientos: List<String> = emptyList(),
        heredaDe: List<String> = emptyList(),
    ): PosApartado {
        val raw = api.post(
            "taquilla/holds",
            TaquillaApartados.cuerpoApartar(terminalId, sessionId, eventId, offerId, cantidad, asientos, heredaDe),
            plazoCorto = true,
        )
        return TaquillaApartados.apartadoDe(raw, System.currentTimeMillis())
            ?: throw ApiException(0, "El servidor no apartó los lugares.")
    }

    /**
     * `GET inventory/{eventId}/map`: el `snapshotData` del plano tal como llega (puede pesar varios MB; se lee fuera del hilo
     * principal con `parseMapaRecinto`). Un evento sin plano responde 404. Es público: no lleva sesión.
     */
    suspend fun planoDelEvento(eventId: String): String = api.get("inventory/${urlSegura(eventId)}/map", auth = false)

    /** Una página del estado de los asientos (`GET inventory/{eventId}/seats`, hasta 5,000 por página). */
    suspend fun paginaDeAsientos(eventId: String, cursor: String? = null, limite: Int = 5000): PaginaAsientos {
        val q = buildString {
            append("inventory/${urlSegura(eventId)}/seats?limit=$limite")
            if (!cursor.isNullOrBlank()) append("&cursor=${urlSegura(cursor)}")
        }
        return parsePaginaAsientos(api.get(q, auth = false))
    }

    /**
     * Devuelve los lugares apartados (sin motivo: el servidor anota «Quitado de la venta»). Si no se puede, lanza: quien llama
     * lo dice en pantalla (ver `TaquillaApartados.devolver`).
     */
    suspend fun liberar(holdIds: List<String>) {
        if (holdIds.isEmpty()) return
        api.post("taquilla/holds/release", TaquillaApartados.cuerpoLiberar(holdIds), plazoCorto = true)
    }

    /**
     * Alarga el MISMO apartado (sin soltarlo). 404 = API anterior; 409 con su código (vencido, de otra caja, tope).
     * `paraCobrar`: la terminal está a punto de abrirse; el servidor deja al menos el plazo de un cobro.
     */
    suspend fun renovarApartado(sessionId: String, holdIds: List<String>, paraCobrar: Boolean = false): PosApartado =
        apartadoConSegundos(
            api.post(TaquillaApartados.RUTA_RENOVAR, TaquillaApartados.cuerpoRenovar(sessionId, holdIds, paraCobrar), plazoCorto = true),
        )

    /** Cuánto le queda al apartado de esta caja, sin alargarlo. */
    suspend fun estadoApartado(sessionId: String, holdIds: List<String>): PosApartado =
        apartadoConSegundos(api.get(TaquillaApartados.rutaEstado(sessionId, holdIds), plazoCorto = true))

    private fun apartadoConSegundos(raw: String): PosApartado =
        TaquillaApartados.apartadoConTiempo(raw, System.currentTimeMillis()) ?: throw ApiException(0, "El servidor no dijo cuánto queda.")

    /** T5: marca la caja como «sin señal» antes de enviar lo guardado (el servidor la vuelve a poner en línea al sincronizar). */
    suspend fun habilitarSinSenal(terminalId: String) {
        runCatching { api.post("taquilla/offline/enable/${urlSegura(terminalId)}", JSONObject()) }
    }

    /** T5: manda UNA venta guardada. De una en una se sabe cuál aceptó el servidor y cuál no (el API solo cuenta). */
    suspend fun enviarVentaGuardada(terminalId: String, venta: VentaEnCola): ResultadoEnvioCola {
        val cuerpo = JSONObject().put("transactions", JSONArray().put(venta.transaccion()))
        return parseResultadoEnvioCola(api.post("taquilla/offline/sync/${urlSegura(terminalId)}", cuerpo))
    }
}

internal fun urlSegura(texto: String): String = java.net.URLEncoder.encode(texto, "UTF-8")

// ───────────────────────── Lo que guarda el teléfono (sin secretos) ─────────────────────────

data class PosTurnoLocal(val sessionId: String, val fondo: Double, val inicio: String? = null)

/**
 * Terminal y turno de este teléfono. Son identificadores, no secretos: van en SharedPreferences normales.
 * El turno se guarda por cuenta: dos cajeros en el mismo teléfono no comparten turno.
 */
class TaquillaLocal(context: Context) {
    private val prefs = context.applicationContext.getSharedPreferences("boletera_taquilla", Context.MODE_PRIVATE)

    /** La impresora que usa este teléfono. */
    fun impresora(): String? = prefs.getString("impresora", null)

    fun guardarImpresora(id: String) = prefs.edit().putString("impresora", id).apply()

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
        return PosTurnoLocal(
            id,
            prefs.getFloat("fondo:$userId", 0f).toDouble(),
            prefs.getString("inicio:$userId", null)?.takeIf { it.isNotBlank() },
        )
    }

    fun guardarTurno(userId: String, turno: PosTurnoLocal) {
        prefs.edit()
            .putString("sessionId:$userId", turno.sessionId)
            .putFloat("fondo:$userId", turno.fondo.toFloat())
            .apply { if (turno.inicio != null) putString("inicio:$userId", turno.inicio) else remove("inicio:$userId") }
            .apply()
    }

    /** Con cuánto abrió este cajero su última caja: «Abrir con $500» a un toque. Es una cifra de caja, no un secreto. */
    fun ultimoFondo(userId: String): Double? =
        if (prefs.contains("ultimoFondo:$userId")) prefs.getFloat("ultimoFondo:$userId", 0f).toDouble() else null

    fun guardarUltimoFondo(userId: String, fondo: Double) {
        prefs.edit().putFloat("ultimoFondo:$userId", fondo.toFloat()).apply()
    }

    fun borrarTerminal(organizationId: String) {
        prefs.edit().remove("terminalId:$organizationId").remove("terminalNombre:$organizationId").apply()
    }

    fun borrarTurno(userId: String) {
        prefs.edit().remove("sessionId:$userId").remove("fondo:$userId").remove("inicio:$userId").apply()
    }

    /** Referencia de tarjeta (últimos 4 o autorización) por orden: solo en este teléfono, el API no la guarda. */
    fun guardarReferencia(orderId: String, referencia: String) {
        prefs.edit().putString("ref:$orderId", referencia.take(24)).apply()
    }

    fun referencia(orderId: String): String? = prefs.getString("ref:$orderId", null)?.takeIf { it.isNotBlank() }

    /**
     * Cuánto fue en efectivo y cuánto con tarjeta en una venta mixta de este teléfono. El API de «Últimas ventas» marca
     * la orden como CASH aunque parte sea tarjeta; con `paymentParts` manda el servidor ([mixtoDeVenta]) y esta marca solo
     * vale cuando no hay partes del servidor (sin señal o un API anterior).
     */
    fun guardarMixto(orderId: String, efectivo: Double, tarjeta: Double) {
        prefs.edit().putString("mixto:$orderId", "$efectivo|$tarjeta").apply()
    }

    fun mixto(orderId: String): Pair<Double, Double>? {
        val partes = prefs.getString("mixto:$orderId", null)?.split("|") ?: return null
        val e = partes.getOrNull(0)?.toDoubleOrNull() ?: return null
        val t = partes.getOrNull(1)?.toDoubleOrNull() ?: return null
        return e to t
    }
}

/**
 * Cuánto fue en efectivo y cuánto con tarjeta de una venta mixta; null si no lo es. Manda el servidor: si trae partes
 * (`paymentParts`) ellas dicen si es mixta y la marca de este teléfono se ignora, también cuando dice otra cosa. La marca
 * local solo vale cuando el servidor no mandó partes (sin señal, o un API anterior que marca la mixta como CASH).
 */
fun mixtoDeVenta(v: PosVentaReciente, mixtoLocal: Pair<Double, Double>? = null): Pair<Double, Double>? {
    if (v.cortesia) return null
    val efectivo = v.partes.filter { it.first == "CASH" }.sumOf { it.second }
    val tarjeta = v.partes.filter { it.first == "CARD" }.sumOf { it.second }
    if (efectivo > 0.004 && tarjeta > 0.004) return efectivo to tarjeta
    if (v.partes.isNotEmpty()) return null
    return mixtoLocal?.takeIf { it.first > 0.004 && it.second > 0.004 }
}

/**
 * Cómo se rotula una venta en «Últimas ventas» (TQ-G4): su método REAL, con el mixto como mixto («Mixto · $100 ef. + $467
 * tj.»). Primero lo que diga el API (`paymentParts`); si no lo manda, lo que anotó este teléfono al cobrar ([mixtoDeVenta]).
 */
fun etiquetaDeMetodoDeVenta(v: PosVentaReciente, mixtoLocal: Pair<Double, Double>? = null): String? {
    if (v.cortesia) return "Cortesía"
    val mixto = mixtoDeVenta(v, mixtoLocal)
    if (mixto != null) return "Mixto · ${billete(mixto.first)} ef. + ${billete(mixto.second)} tj."
    return when (v.metodo) {
        "CARD" -> "Tarjeta"
        "CASH" -> "Efectivo"
        else -> null
    }
}

// ───────────────────────── Etiqueta del turno ─────────────────────────

/** Un turno con más de 12 h abierto casi seguro se quedó de otro día: se pinta en ámbar. */
const val HORAS_TURNO_LARGO = 12

/** «vie 11 dic 11:22»: fecha y hora de México (el día completo, para turnos que no son de hoy). */
fun fechaHoraTurno(iso: String?): String = fechaCorta(iso).replace(" · ", " ")

/** ¿La fecha ISO cae en el mismo día de México que `ahoraMs`? */
fun esDeHoyEnMexico(iso: String?, ahoraMs: Long = System.currentTimeMillis()): Boolean {
    val ms = milisDeIso(iso) ?: return true
    val f = SimpleDateFormat("yyyy-MM-dd", Locale.US).apply { timeZone = TimeZone.getTimeZone("America/Mexico_City") }
    return f.format(java.util.Date(ms)) == f.format(java.util.Date(ahoraMs))
}

/** ¿La fecha ISO cae en el mismo día que `ahoraMs` en la zona del recinto de la función? Sin zona, el día de México. */
fun esDeHoyEnZona(iso: String?, zona: String?, ahoraMs: Long = System.currentTimeMillis()): Boolean {
    val ms = milisDeIso(iso) ?: return true
    return ZonaDelEvento.diaIso(ms, zona) == ZonaDelEvento.diaIso(ahoraMs, zona)
}

/** «Turno desde las 11:22» (24 h, como el diseño v4) si es de hoy; «Turno desde vie 11 dic 11:22» si no. */
fun etiquetaDeTurno(iso: String?, ahoraMs: Long = System.currentTimeMillis()): String {
    val ms = milisDeIso(iso) ?: return "Turno abierto"
    return if (esDeHoyEnMexico(iso, ahoraMs)) "Turno desde las ${FormatoEquipo.horaMx24(ms)}" else "Turno desde ${fechaHoraTurno(iso)}"
}

fun turnoDemasiadoLargo(iso: String?, ahoraMs: Long = System.currentTimeMillis()): Boolean {
    val ms = milisDeIso(iso) ?: return false
    return ahoraMs - ms > HORAS_TURNO_LARGO * 3600_000L
}

/**
 * Cuánto lleva abierto un turno, en palabras reales: «14 horas», «1 día», «7 días». Null si es de menos de 12 horas o no
 * se sabe (TQ-A4-15: antes decía «más de 12 h» aunque llevara una semana).
 */
fun duracionDeTurnoLargo(iso: String?, ahoraMs: Long = System.currentTimeMillis()): String? {
    val ms = milisDeIso(iso) ?: return null
    val horas = (ahoraMs - ms) / 3_600_000L
    if (horas < HORAS_TURNO_LARGO) return null
    if (horas < 48) return "$horas horas"
    val dias = horas / 24
    return "$dias días"
}

/**
 * Cuánto lleva abierto el turno, para el chip del Corte (diseño 54): «45 min», «3 h 41 min», «1 día», «7 días». Null si no se sabe
 * la hora de apertura o el reloj del teléfono va atrasado.
 */
fun duracionDeTurno(iso: String?, ahoraMs: Long = System.currentTimeMillis()): String? {
    val ms = milisDeIso(iso) ?: return null
    val minutos = (ahoraMs - ms) / 60_000L
    if (minutos < 0) return null
    if (minutos < 60) return "$minutos min"
    val horas = minutos / 60
    if (horas < 24) return if (minutos % 60 == 0L) "$horas h" else "$horas h ${minutos % 60} min"
    val dias = horas / 24
    return if (dias == 1L) "1 día" else "$dias días"
}

// ───────────────────────── Zonas por nivel ─────────────────────────

/** Texto sin acentos ni mayúsculas, para comparar lo que teclea la persona con lo que dice el API. */
fun sinAcentos(texto: String): String =
    java.text.Normalizer.normalize(texto, java.text.Normalizer.Form.NFD)
        .replace(Regex("\\p{Mn}+"), "")
        .lowercase(Locale.ROOT)
        .trim()

/** Una zona partida en su nivel («Cielo») y su sección («301»). */
data class ZonaPartida(val nivel: String, val seccion: String?)

private val SECCION_CORTA = Regex("^[0-9]{1,4}[A-Za-z]?$|^[A-Za-z]$")
private val NUMERO_AL_FINAL = Regex("^(.*?)[\\s]+([0-9]{1,4}[A-Za-z]?)$")

/**
 * «Cielo 301» → Cielo / 301 · «Nivel 300 · 310» → Nivel 300 / 310 · «Palcos primeros · Centro» → Palcos primeros / Centro
 * «Platea 101 · Visibilidad limitada» → Platea · Visibilidad limitada / 101 · «Pista General» → Pista General / —.
 */
fun partirZona(nombre: String): ZonaPartida {
    val limpio = nombre.trim()
    val i = limpio.indexOf(" · ")
    if (i > 0) {
        val izq = limpio.substring(0, i).trim()
        val der = limpio.substring(i + 3).trim()
        if (SECCION_CORTA.matches(der)) return ZonaPartida(izq, der)
        NUMERO_AL_FINAL.matchEntire(izq)?.let { m ->
            return ZonaPartida("${m.groupValues[1].trim()} · $der", m.groupValues[2])
        }
        return ZonaPartida(izq, der)
    }
    NUMERO_AL_FINAL.matchEntire(limpio)?.let { m ->
        return ZonaPartida(m.groupValues[1].trim(), m.groupValues[2])
    }
    return ZonaPartida(limpio, null)
}

/** Las zonas de un mismo nivel y precio: «Cielo $780 · 6 secciones». */
data class NivelDeZonas(
    val clave: String,
    val nombre: String,
    val precio: Double,
    val zonas: List<PosOferta>,
) {
    val libres: Int? get() = if (zonas.any { it.libres == null }) null else zonas.sumOf { it.libres ?: 0 }
    val agotado: Boolean get() = zonas.all { it.agotada }

    /** Una sola zona: el chip la elige directo. */
    val esUnaZona: Boolean get() = zonas.size == 1

    fun etiqueta(precioTexto: String): String =
        if (zonas.size == 1) "$nombre $precioTexto" else "$nombre $precioTexto · ${zonas.size} secciones"
}

/** Niveles ordenados de más caro a más barato (el VIP no se pierde al fondo de la lista). */
fun agruparPorNivel(ofertas: List<PosOferta>): List<NivelDeZonas> =
    ofertas
        .groupBy { partirZona(it.nombre).nivel to it.precio }
        .map { (k, zonas) ->
            NivelDeZonas(
                clave = "${k.first}|${k.second}",
                nombre = k.first,
                precio = k.second,
                zonas = zonas.sortedWith(compareBy({ seccionOrdenable(it.nombre) }, { it.nombre })),
            )
        }
        .sortedWith(compareByDescending<NivelDeZonas> { it.precio }.thenBy { it.nombre.lowercase() })

private fun seccionOrdenable(nombre: String): String {
    val s = partirZona(nombre).seccion ?: return nombre
    return if (s.all { it.isDigit() }) s.padStart(6, '0') else s
}

/** Zonas cuyo nombre contiene lo escrito («305» encuentra «Nivel 300 · 305»). */
fun buscarZonas(ofertas: List<PosOferta>, consulta: String): List<PosOferta> {
    val q = sinAcentos(consulta)
    if (q.isEmpty()) return emptyList()
    return ofertas.filter { sinAcentos(it.nombre).contains(q) }
}

// ───────────────────────── Boletos de una orden ─────────────────────────

private val LUGAR_CRUDO = Regex("^(.+)-([^-\\s]+)-([^-\\s]+)$")

/**
 * El lugar de un boleto como se dice en voz alta, igual que en Puerta: «General-GA-8» → «General · Fila GA · Asiento 8»,
 * «Platea 104-C-3» → «Platea 104 · Fila C · Asiento 3». «GA» o vacío → «Entrada general». Un texto que ya viene legible
 * («Sección A · Fila 3 · Asiento 12») no se toca (A6-TAQUILLA-25). «Fila» y «Asiento» llevan un espacio de no separación
 * con su valor para que «Fila / GA» no se parta entre renglones.
 */
fun lugarLegible(crudo: String): String {
    val t = crudo.trim()
    if (t.isEmpty() || t.equals("GA", ignoreCase = true)) return "Entrada general"
    val m = LUGAR_CRUDO.matchEntire(t) ?: return t
    val (zona, fila, asiento) = m.destructured
    return "${zona.trim()} · Fila\u00A0$fila · Asiento\u00A0$asiento"
}

/** «2 × Pista General, Platea 104 · Fila C · Asiento 3»: iguales juntos. */
fun resumenDeBoletos(boletos: List<PosBoletoOrden>): String {
    if (boletos.isEmpty()) return "Sin boletos"
    val conteo = LinkedHashMap<String, Int>()
    for (b in boletos) {
        val lugar = lugarLegible(b.lugar)
        conteo[lugar] = (conteo[lugar] ?: 0) + 1
    }
    return conteo.entries.joinToString(", ") { (lugar, n) -> if (n > 1) "$n × $lugar" else lugar }
}

/** Primero las órdenes sin entregar; entre iguales, el orden que dio el servidor (las más nuevas arriba). */
fun ordenesSinEntregarPrimero(ordenes: List<PosOrden>): List<PosOrden> =
    ordenes.withIndex().sortedWith(compareBy({ it.value.entregada }, { it.index })).map { it.value }

/** Solo las del evento indicado (por título: el API no manda el id en la búsqueda de entregas). */
fun ordenesDeLaFuncion(ordenes: List<PosOrden>, titulo: String?): List<PosOrden> =
    if (titulo.isNullOrBlank()) ordenes else ordenes.filter { sinAcentos(it.funcion) == sinAcentos(titulo) }

// ───────────────────────── Desglose del total ─────────────────────────

/** «$780.00 + cargo $120.00 + IVA $82.80». Las partes en cero no se nombran. */
fun desgloseDeTotal(subtotal: Double, cargos: Double, impuestos: Double, descuento: Double = 0.0): String {
    val partes = mutableListOf(dinero(subtotal))
    if (cargos > 0.004) partes += "cargo por servicio ${dinero(cargos)}"
    if (impuestos > 0.004) partes += "IVA ${dinero(impuestos)}"
    val base = partes.joinToString(" + ")
    return if (descuento > 0.004) "$base − descuento ${dinero(descuento)}" else base
}

/**
 * Lo primero que se lee en la pantalla de éxito (TQ-B1). En efectivo o mixto con cambio, el cambio a entregar; en
 * cualquier otro caso (tarjeta, cortesía, pago exacto) el total cobrado.
 */
data class HeroDeExito(val etiqueta: String, val monto: Double, val esCambio: Boolean)

fun heroDeExito(metodo: MetodoPago, cortesia: Boolean, cambio: Double?, total: Double): HeroDeExito = when {
    cortesia -> HeroDeExito("Se cobró", 0.0, false)
    cambio != null && cambio > 0.004 && metodo != MetodoPago.TARJETA -> HeroDeExito("Entrega de cambio", redondear2(cambio), true)
    cambio != null && metodo == MetodoPago.EFECTIVO -> HeroDeExito("Pago exacto, sin cambio", redondear2(total), false)
    else -> HeroDeExito("Total cobrado", redondear2(total), false)
}

/** «Tu fondo de $500 no se aplicó: el turno ya tenía $0.» Null si el fondo tecleado coincide con el del turno retomado. */
fun textoFondoNoAplicado(pedido: Double, delTurno: Double): String? =
    if (Math.abs(pedido - delTurno) < 0.005) null
    else "Tu fondo de ${billete(pedido)} no se aplicó: el turno ya tenía ${billete(delTurno)}."

/** Una orden se puede entregar si no se entregó ya y trae boletos (TQ-G5: entregar nada es un error silencioso). */
fun puedeEntregarse(orden: PosOrden): Boolean = !orden.entregada && orden.boletos.isNotEmpty()

/** «BLT-591E3E3D19A1159E» → «••••1159»: se distingue un boleto de otro sin dictar un identificador técnico. */
fun codigoCorto(codigo: String): String = if (codigo.length <= 4) codigo else "••••" + codigo.takeLast(4)

/** Lo que dice el botón de la barra de cobro según el estado de la venta (una sola regla, probada en la JVM). */
fun textoDeCobrar(
    hayZona: Boolean,
    avisoDeTipos: Boolean,
    cotizando: Boolean,
    fallo: Boolean,
    cortesia: Boolean,
    total: Double?,
): String = when {
    !hayZona -> "Elige una zona"
    avisoDeTipos -> "Revisa los descuentos"
    cotizando -> "Calculando…"
    fallo -> "Calcular el total otra vez"
    cortesia && total != null -> "Registrar cortesía"
    total != null -> "Cobrar ${dinero(total)}"
    else -> "Cobrar"
}

/** Efectivo del mixto: lo tecleado, acotado entre 0 y el total. Vacío = 0. */
fun efectivoDeMixto(total: Double, tecleado: String): Double =
    redondear2((montoDeTexto(tecleado) ?: 0.0).coerceIn(0.0, maxOf(0.0, total)))

// ───────────────────────── Denominaciones del corte ─────────────────────────

/** Billetes y monedas que se cuentan al cerrar. */
val DENOMINACIONES: List<Double> = listOf(1000.0, 500.0, 200.0, 100.0, 50.0, 20.0, 10.0, 5.0, 2.0, 1.0)

fun totalDeDenominaciones(conteo: Map<Double, Int>): Double =
    redondear2(conteo.entries.sumOf { (valor, n) -> valor * n.coerceAtLeast(0) })

// ───────────────────────── Momento de una función ─────────────────────────

/** Cuánto dura «en curso» una función después de su hora de inicio (un concierto o partido típico). */
const val HORAS_FUNCION_EN_CURSO = 6

enum class MomentoFuncion(val etiqueta: String?) {
    EN_CURSO("En curso"),
    HOY("Hoy"),
    PROXIMA(null),
    PASADA(null),
}

/**
 * «En curso» si ya empezó hace menos de 6 h; «Hoy» si es del día de hoy en el recinto de la función (`zona`; sin ella, México);
 * si no, próxima o pasada. A las 23:00 en Tijuana la función de esa noche sigue siendo «Hoy» aunque en Ciudad de México ya sea mañana.
 */
fun momentoDeFuncion(inicioIso: String?, ahoraMs: Long = System.currentTimeMillis(), zona: String? = null): MomentoFuncion {
    val ms = milisDeIso(inicioIso) ?: return MomentoFuncion.PROXIMA
    return when {
        ms <= ahoraMs && ahoraMs - ms <= HORAS_FUNCION_EN_CURSO * 3600_000L -> MomentoFuncion.EN_CURSO
        esDeHoyEnZona(inicioIso, zona, ahoraMs) -> MomentoFuncion.HOY
        ms > ahoraMs -> MomentoFuncion.PROXIMA
        else -> MomentoFuncion.PASADA
    }
}

/** En curso primero, luego hoy, luego las próximas por fecha y al final las pasadas. */
fun ordenarFuncionesParaElegir(funciones: List<PosFuncion>, ahoraMs: Long = System.currentTimeMillis()): List<PosFuncion> =
    funciones.sortedWith(
        compareBy<PosFuncion> {
            when (momentoDeFuncion(it.inicio, ahoraMs, it.zona)) {
                MomentoFuncion.EN_CURSO -> 0
                MomentoFuncion.HOY -> 1
                MomentoFuncion.PROXIMA -> 2
                MomentoFuncion.PASADA -> 3
            }
        }.thenBy { milisDeIso(it.inicio) ?: Long.MAX_VALUE },
    )
