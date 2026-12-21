package mx.boletera.mobile.data

import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone

/*
 * Abonos de temporada (comprador). Mismo contrato que la web (`/abonos`):
 *   GET  season/public/:orgSlug          → abonos a la venta de la organización (sin sesión)
 *   POST season/checkout                 → { seasonPassId, quantity 1–10, paymentMethod } (con sesión)
 *   GET  season/checkout/:publicId       → estado del pago (con sesión, solo el propio)
 *   POST season/checkout/:publicId/demo-confirm → solo en modo demo
 *   GET  season/mine                     → «Mis abonos» (solo pagados)
 *
 * La regla de negocio (precio, existencias, ventana de pago) vive en el API. Aquí solo se traduce a modelos y se
 * dicen en español claro los estados. Todo lo puro vive aquí para probarlo en la JVM sin red.
 */

/** Cuántos abonos se pueden comprar en un pago: el límite del API (`quantity` 1–10). */
const val ABONOS_CANTIDAD_MIN = 1
const val ABONOS_CANTIDAD_MAX = 10

/** Cada cuánto se vuelve a preguntar si el banco ya acreditó el pago (igual que la web: 4 s). */
const val ABONOS_SONDEO_MS = 4_000L

data class AbonoEvento(
    val slug: String?,
    val titulo: String,
    val empieza: String?,
    val imagen: String?,
    /** `timezone` (IANA) del evento; si no la trae, la del recinto del abono. Null = Ciudad de México. */
    val zona: String? = null,
)

data class Abono(
    val id: String,
    val slug: String?,
    val nombre: String,
    val descripcion: String?,
    /** «Temporada 2027». */
    val temporada: String?,
    val empieza: String?,
    val termina: String?,
    /** Precio de UN abono, tal como lo manda el API (string decimal). Es lo único que la app muestra por sí misma. */
    val precio: Double,
    val moneda: String,
    val beneficios: List<String>,
    val sede: String?,
    val agotado: Boolean,
    val numEventos: Int,
    val eventos: List<AbonoEvento>,
    /** `venue.timezone` (IANA): el día en que empieza y termina la temporada es el de su recinto. Null = Ciudad de México. */
    val zona: String? = null,
)

data class CatalogoAbonos(val organizacion: String?, val abonos: List<Abono>)

/** Una compra de abonos en curso o terminada (`season/checkout`). */
data class CompraAbono(
    val publicId: String,
    val estado: EstadoCompraAbono,
    val nombre: String,
    val cantidad: Int,
    /** Importe EXACTO que cobra el API; es el que se enseña en la pantalla de pago. */
    val monto: Double,
    val moneda: String,
    val metodo: String,
    val venceEn: String?,
    val completadaEn: String?,
    /** Solo viene al crear la compra y solo con tarjeta real. */
    val redirectUrl: String?,
    val referencia: String?,
    val clabe: String?,
    val concepto: String?,
    val demo: Boolean,
)

/** Lo que importa para la pantalla: qué decirle a la persona y si se sigue esperando al banco. */
enum class EstadoCompraAbono { Pendiente, Pagada, Rechazada, EnDevolucion, Cerrada }

/** Un renglón de «Mis abonos» (`season/mine`): compras ya pagadas. */
data class AbonoComprado(
    val id: String,
    val cantidad: Int,
    val total: Double,
    val comprado: String?,
    val nombre: String,
    val temporada: String?,
    val empieza: String?,
    val termina: String?,
    val sede: String?,
)

// ───────────────────────── Reglas puras ─────────────────────────

/** La cantidad siempre dentro de lo que el API acepta. */
fun acotarCantidadAbonos(n: Int): Int = n.coerceIn(ABONOS_CANTIDAD_MIN, ABONOS_CANTIDAD_MAX)

/**
 * Total que se enseña ANTES de pagar: precio de un abono × cantidad. El API cobra exactamente eso (sin cargos
 * extra para abonos) y es lo mismo que muestra la web; el importe que vale es el que devuelve `season/checkout`
 * y es el único que se enseña en la pantalla de pago.
 */
fun totalDeAbonos(precioUnitario: Double, cantidad: Int): Double =
    precioUnitario * acotarCantidadAbonos(cantidad)

/** El abono que queda elegido al abrir: el primero que aún se puede comprar (como la web). */
fun abonoInicial(abonos: List<Abono>): Abono? = abonos.firstOrNull { !it.agotado }

/** Los métodos que el API de abonos acepta, en el orden de la web. */
private val METODOS_ABONO = listOf("CARD", "SPEI", "OXXO")

/**
 * Métodos que se ofrecen: los que el cobro tiene encendidos (`payments/config`), solo entre los que aceptan los
 * abonos. Sin configuración legible se ofrecen los tres; si el filtro dejara cero, también los tres.
 */
fun metodosDeAbono(configurados: List<String>?): List<String> {
    if (configurados.isNullOrEmpty()) return METODOS_ABONO
    val ok = METODOS_ABONO.filter { m -> configurados.any { it.equals(m, ignoreCase = true) } }
    return ok.ifEmpty { METODOS_ABONO }
}

/** Mismas palabras que el pago de boletos. */
fun etiquetaMetodoAbono(metodo: String): String = when (metodo.uppercase()) {
    "CARD" -> "Tarjeta"
    "SPEI" -> "Transferencia SPEI"
    "OXXO" -> "Efectivo en OXXO"
    else -> metodo
}

/** Una línea debajo de cada método. */
fun detalleMetodoAbono(metodo: String): String = when (metodo.uppercase()) {
    "CARD" -> "Se abre el banco para pagar"
    "SPEI" -> "Transfieres desde tu banco"
    "OXXO" -> "Pagas en cualquier tienda"
    else -> ""
}

fun estadoDeCompraAbono(crudo: String?): EstadoCompraAbono = when (crudo?.trim()?.uppercase()) {
    "PENDING" -> EstadoCompraAbono.Pendiente
    "COMPLETED" -> EstadoCompraAbono.Pagada
    "FAILED" -> EstadoCompraAbono.Rechazada
    "PENDING_REFUND" -> EstadoCompraAbono.EnDevolucion
    else -> EstadoCompraAbono.Cerrada
}

/** Mientras esté pendiente se sigue preguntando al API; en cualquier otro estado ya no hay nada que esperar. */
fun seguirEsperandoPago(estado: EstadoCompraAbono): Boolean = estado == EstadoCompraAbono.Pendiente

/** Con tarjeta real el API manda la dirección del banco; en demo no hay banco al que ir. */
fun debeAbrirBanco(compra: CompraAbono): Boolean =
    !compra.demo && !compra.redirectUrl.isNullOrBlank()

/** Título corto del estado (insignia). */
fun tituloEstadoAbono(estado: EstadoCompraAbono): String = when (estado) {
    EstadoCompraAbono.Pendiente -> "Esperando el pago"
    EstadoCompraAbono.Pagada -> "Pagado"
    EstadoCompraAbono.Rechazada -> "Pago rechazado"
    EstadoCompraAbono.EnDevolucion -> "Te devolvemos tu dinero"
    EstadoCompraAbono.Cerrada -> "Pago cerrado"
}

/** La frase que explica qué sigue, según estado y método. */
fun mensajeEstadoAbono(compra: CompraAbono): String = when (compra.estado) {
    EstadoCompraAbono.Pagada -> "Listo, tu abono quedó pagado. Lo ves en «Mis abonos»."
    EstadoCompraAbono.Rechazada -> "El banco rechazó el pago. No se hizo ningún cargo."
    EstadoCompraAbono.EnDevolucion ->
        "El cobro entró pero no pudimos activar el abono (se agotó mientras pagabas). Te devolvemos el dinero; te escribimos por correo."
    EstadoCompraAbono.Cerrada -> "Este pago ya no está activo. Si todavía quieres el abono, compra de nuevo."
    EstadoCompraAbono.Pendiente -> when (compra.metodo.uppercase()) {
        "SPEI" ->
            "Transfiere el importe exacto desde la app de tu banco con esta CLABE y concepto. El abono se activa solo cuando el banco acredita el pago."
        "OXXO" ->
            "Paga el importe exacto en cualquier OXXO con esta referencia. El abono se activa solo cuando se acredita el pago."
        else ->
            "Esperando la confirmación del banco. No vuelvas a pagar: en cuanto llegue te avisamos aquí."
    }
}

/**
 * La lectura de estado (`GET season/checkout/:id`) no trae la dirección del banco; la de la compra recién creada sí.
 * Se conserva para poder «Abrir el banco de nuevo» mientras el pago sigue pendiente.
 */
fun combinarCompraAbono(previa: CompraAbono?, nueva: CompraAbono): CompraAbono =
    if (previa != null && previa.publicId == nueva.publicId && nueva.redirectUrl.isNullOrBlank())
        nueva.copy(redirectUrl = previa.redirectUrl)
    else nueva

/** «2 abonos», «1 abono». */
fun textoCantidadAbonos(n: Int): String = if (n == 1) "1 abono" else "$n abonos"

private val LOCALE_MX: Locale = Locale.forLanguageTag("es-MX")

private fun fechaConAnio(iso: String?, zona: String? = null): String? {
    val ms = FormatoEquipo.parseInstante(iso) ?: return null
    val f = SimpleDateFormat("d MMM yyyy", LOCALE_MX)
    f.timeZone = ZonaDelEvento.zona(zona)
    return f.format(ms).replace(".", "")
}

/** «15 dic 2026 al 30 jun 2027» (los días de la zona del recinto; sin ella, Ciudad de México); null si el API no trae las dos fechas. */
fun rangoDeTemporada(empieza: String?, termina: String?, zona: String? = null): String? {
    val a = fechaConAnio(empieza, zona) ?: return null
    val b = fechaConAnio(termina, zona) ?: return null
    return "$a al $b"
}

/** «15 dic 2026»: fecha de una compra. */
fun fechaDeCompraAbono(iso: String?): String? = fechaConAnio(iso)

/** Un beneficio puede venir como texto o como `{ "name": … }`; lo demás se ignora. */
fun etiquetasDeBeneficios(arr: JSONArray?): List<String> {
    if (arr == null) return emptyList()
    return (0 until arr.length()).mapNotNull { i ->
        when (val v = arr.opt(i)) {
            is String -> v.trim()
            is JSONObject -> v.optString("name").trim()
            else -> null
        }?.takeIf { it.isNotEmpty() }
    }
}

// ───────────────────────── Lectura del API ─────────────────────────

private fun JSONObject.numero(key: String): Double =
    opt(key)?.toString()?.trim()?.toDoubleOrNull() ?: 0.0

private fun JSONObject.sede(): String? {
    val v = optJSONObject("venue") ?: return null
    val nombre = v.optStringOrNull("name")
    val ciudad = v.optStringOrNull("city")
    // «Arena Ciudad de México» ya dice la ciudad: no se repite.
    return listOfNotNull(nombre, ciudad?.takeIf { nombre == null || !nombre.contains(it, ignoreCase = true) })
        .joinToString(" · ").ifEmpty { null }
}

/** `GET season/public/:orgSlug`. */
fun parseCatalogoAbonos(raw: String): CatalogoAbonos {
    val o = JSONObject(raw)
    val arr = o.optJSONArray("passes")
    val abonos = if (arr == null) emptyList() else (0 until arr.length()).mapNotNull { i ->
        val p = arr.optJSONObject(i) ?: return@mapNotNull null
        val id = p.optStringOrNull("id") ?: return@mapNotNull null
        val evs = p.optJSONArray("events")
        // La zona del recinto del abono: la de cada evento que no traiga la suya.
        val zonaDelRecinto = p.optJSONObject("venue")?.optStringOrNull("timezone")
        val eventos = if (evs == null) emptyList() else (0 until evs.length()).mapNotNull { j ->
            val e = evs.optJSONObject(j) ?: return@mapNotNull null
            AbonoEvento(
                slug = e.optStringOrNull("slug"),
                titulo = e.optStringOrNull("title") ?: return@mapNotNull null,
                empieza = e.optStringOrNull("startsAt"),
                imagen = e.optStringOrNull("image"),
                zona = e.optStringOrNull("timezone") ?: zonaDelRecinto,
            )
        }
        Abono(
            id = id,
            slug = p.optStringOrNull("slug"),
            nombre = p.optStringOrNull("name") ?: "Abono",
            descripcion = p.optStringOrNull("description"),
            temporada = p.optStringOrNull("seasonLabel"),
            empieza = p.optStringOrNull("startsAt"),
            termina = p.optStringOrNull("endsAt"),
            precio = p.numero("price"),
            moneda = p.optStringOrNull("currency") ?: "MXN",
            beneficios = etiquetasDeBeneficios(p.optJSONArray("benefits")),
            sede = p.sede(),
            agotado = p.optBoolean("soldOut", false),
            numEventos = if (p.has("eventCount") && !p.isNull("eventCount")) p.optInt("eventCount") else eventos.size,
            eventos = eventos,
            zona = zonaDelRecinto,
        )
    }
    return CatalogoAbonos(
        organizacion = o.optJSONObject("organization")?.optStringOrNull("name"),
        abonos = abonos,
    )
}

/** `POST season/checkout` y `GET season/checkout/:publicId` comparten forma (el segundo no trae `redirectUrl`). */
fun parseCompraAbono(raw: String): CompraAbono {
    val o = JSONObject(raw)
    val pago = o.optJSONObject("payment")
    return CompraAbono(
        publicId = o.getString("publicId"),
        estado = estadoDeCompraAbono(o.optStringOrNull("status")),
        nombre = o.optStringOrNull("passName") ?: "Abono",
        cantidad = if (o.has("quantity") && !o.isNull("quantity")) o.optInt("quantity", 1) else 1,
        monto = o.numero("amount"),
        moneda = o.optStringOrNull("currency") ?: "MXN",
        metodo = o.optStringOrNull("paymentMethod") ?: "CARD",
        venceEn = o.optStringOrNull("expiresAt"),
        completadaEn = o.optStringOrNull("completedAt"),
        redirectUrl = pago?.optStringOrNull("redirectUrl"),
        referencia = pago?.optStringOrNull("reference"),
        clabe = pago?.optStringOrNull("clabe"),
        concepto = pago?.optStringOrNull("concept"),
        demo = pago?.optBoolean("demo", false) ?: false,
    )
}

/** `GET season/mine`. */
fun parseMisAbonos(raw: String): List<AbonoComprado> {
    val arr = JSONObject(raw).optJSONArray("purchases") ?: return emptyList()
    return (0 until arr.length()).mapNotNull { i ->
        val p = arr.optJSONObject(i) ?: return@mapNotNull null
        val pase = p.optJSONObject("pass")
        AbonoComprado(
            id = p.optStringOrNull("id") ?: return@mapNotNull null,
            cantidad = if (p.has("quantity") && !p.isNull("quantity")) p.optInt("quantity", 1) else 1,
            total = p.numero("totalAmount"),
            comprado = p.optStringOrNull("createdAt"),
            nombre = pase?.optStringOrNull("name") ?: "Abono",
            temporada = pase?.optStringOrNull("seasonLabel"),
            empieza = pase?.optStringOrNull("startsAt"),
            termina = pase?.optStringOrNull("endsAt"),
            sede = pase?.sede(),
        )
    }
}

// ───────────────────────── Organización ─────────────────────────

/**
 * La organización cuyos abonos se enseñan. La web la saca de `GET tenant/current` (la organización de ese dominio);
 * la app llama al mismo API, así que usa esa misma respuesta. Si no responde, la organización de un evento del
 * catálogo (`discovery/events` trae `organization.slug`).
 */
fun slugDeTenant(raw: String?): String? = runCatching {
    JSONObject(raw ?: return null).optStringOrNull("slug")
}.getOrNull()

fun slugDeEventos(raw: String?): String? = runCatching {
    val arr = JSONArray(raw ?: return null)
    (0 until arr.length()).firstNotNullOfOrNull { i ->
        arr.optJSONObject(i)?.optJSONObject("organization")?.optStringOrNull("slug")
    }
}.getOrNull()
