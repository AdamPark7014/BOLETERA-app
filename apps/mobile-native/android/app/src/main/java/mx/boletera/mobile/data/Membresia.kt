package mx.boletera.mobile.data

import org.json.JSONObject
import java.net.URLEncoder
import java.text.Normalizer

/*
 * Membresía del comprador: los planes de la organización, la compra y su pago (paridad con /membresias de la web). El precio, el cupo, si
 * se puede renovar y el importe los decide el API; aquí se leen y se dicen en palabras. El pago tiene la misma forma que el de un abono
 * (`CompraAbono`), con «una membresía» en lugar de «N abonos». Lo puro se prueba en la JVM (`MembresiaTest`).
 */

/** Un beneficio del plan; `tipo` es el texto libre que escribió el organizador. */
data class BeneficioDePlan(val id: String, val nombre: String, val tipo: String, val descripcion: String?, val limite: Int?)

data class PlanDeMembresia(
    val id: String,
    val nombre: String,
    val descripcion: String?,
    val precio: Double,
    val moneda: String,
    /** `MONTHLY`, `ANNUAL` o `SEASON`. */
    val periodo: String,
    val sinCupo: Boolean,
    val beneficios: List<BeneficioDePlan>,
)

/** Qué puede hacer esta cuenta con un plan. */
enum class SituacionDePlan {
    Disponible,

    /** Ya la tiene (o ya venció) y el API la deja renovar. */
    PorRenovar,

    /** La tiene y todavía no toca renovar. */
    Vigente,
    SinCupo,

    /** El organizador la canceló: el API no la vende de nuevo. */
    Cancelada,
}

fun sePuedePagar(s: SituacionDePlan): Boolean = s == SituacionDePlan.Disponible || s == SituacionDePlan.PorRenovar

private fun JSONObject.texto(clave: String): String? =
    if (isNull(clave)) null else optString(clave).trim().takeIf { it.isNotEmpty() && it != "null" }

/** `GET memberships/public/:orgSlug/plans`. Un plan sin `id` o sin precio legible no se puede vender: se salta. */
fun parsePlanesDeMembresia(raw: String): List<PlanDeMembresia> {
    val arr = JSONObject(raw).optJSONArray("plans") ?: return emptyList()
    return (0 until arr.length()).mapNotNull { i ->
        val p = arr.optJSONObject(i) ?: return@mapNotNull null
        val bs = p.optJSONArray("benefits")
        PlanDeMembresia(
            id = p.texto("id") ?: return@mapNotNull null,
            nombre = p.texto("name") ?: "Membresía",
            descripcion = p.texto("description"),
            precio = p.texto("price")?.toDoubleOrNull() ?: return@mapNotNull null,
            moneda = p.texto("currency") ?: "MXN",
            periodo = p.texto("billingPeriod") ?: "ANNUAL",
            sinCupo = p.optBoolean("soldOut", false),
            beneficios = if (bs == null) emptyList() else (0 until bs.length()).mapNotNull { j ->
                val b = bs.optJSONObject(j) ?: return@mapNotNull null
                val nombre = b.texto("name") ?: return@mapNotNull null
                BeneficioDePlan(
                    id = b.texto("id") ?: "$j",
                    nombre = nombre,
                    tipo = b.texto("type").orEmpty(),
                    descripcion = b.texto("description"),
                    limite = if (b.isNull("redemptionLimit")) null else b.optInt("redemptionLimit").takeIf { it > 0 },
                )
            },
        )
    }
}

/** `POST memberships/checkout` y `GET memberships/checkout/:publicId` (el segundo no trae la dirección del banco). */
fun parseCompraDeMembresia(raw: String): CompraAbono =
    parseCompraAbono(raw).copy(nombre = JSONObject(raw).texto("planName") ?: "Membresía", cantidad = 1)

/** «Al mes», «Al año», «Por temporada». */
fun cadaCuantoDeMembresia(periodo: String): String = when (periodo) {
    "MONTHLY" -> "Al mes"
    "SEASON" -> "Por temporada"
    else -> "Al año"
}

fun membresiaDelPlan(plan: PlanDeMembresia, mias: MisMembresias?): MembresiaPropia? =
    mias?.membresias?.firstOrNull { it.planId == plan.id }

/** Lo mismo que hace valer el API al comprar: cancelada, vigente, por renovar o sin cupo (quien ya está dentro no ocupa otro lugar). */
fun situacionDePlan(plan: PlanDeMembresia, mias: MisMembresias?): SituacionDePlan {
    val mia = membresiaDelPlan(plan, mias)
    return when {
        mia?.estado == "CANCELLED" -> SituacionDePlan.Cancelada
        mia != null && mia.activa -> if (mia.puedeRenovar) SituacionDePlan.PorRenovar else SituacionDePlan.Vigente
        plan.sinCupo -> SituacionDePlan.SinCupo
        mia != null -> SituacionDePlan.PorRenovar
        else -> SituacionDePlan.Disponible
    }
}

/** «Al año», y si ya la tienes, hasta cuándo: «Al año · vence el 12 dic 2027». */
fun lineaDePlan(plan: PlanDeMembresia, mias: MisMembresias?): String {
    val cada = cadaCuantoDeMembresia(plan.periodo)
    val mia = membresiaDelPlan(plan, mias) ?: return cada
    val fecha = fechaDeVencimiento(mia.vence)
    if (fecha.isEmpty() || mia.estado == "CANCELLED") return cada
    return "$cada · ${if (mia.activa) "vence" else "venció"} el $fecha"
}

/** El plan elegido al abrir: el que se tocó si sigue ahí, el primero que se puede pagar o el primero de la lista. */
fun planElegido(planes: List<PlanDeMembresia>, elegidoId: String?, mias: MisMembresias?): PlanDeMembresia? =
    planes.firstOrNull { it.id == elegidoId }
        ?: planes.firstOrNull { sePuedePagar(situacionDePlan(it, mias)) }
        ?: planes.firstOrNull()

private fun sinAcentos(s: String): String =
    Normalizer.normalize(s.lowercase(), Normalizer.Form.NFD).replace(Regex("\\p{Mn}+"), "")

/** El ícono 3D de un beneficio según lo que dicen su tipo y su nombre; sin pista, el pase. */
fun iconoDeBeneficio(tipo: String, nombre: String): String {
    val t = sinAcentos("$tipo $nombre")
    fun dice(vararg p: String) = p.any { it in t }
    return when {
        dice("preventa", "presale", "early", "anticip") -> "recordatorios"
        dice("descuent", "discount", "%") -> "cupones"
        dice("fila", "acceso", "access", "entrada", "puerta") -> "puerta"
        dice("regalo", "cortesia", "gift", "mercan", "merch") -> "cortesia"
        dice("reembols", "cambio", "refund") -> "reembolsos"
        else -> "abonos"
    }
}

/** Lo que va debajo del beneficio: su descripción y cuántas veces se usa, si hay límite. */
fun detalleDeBeneficio(b: BeneficioDePlan): String {
    val usos = b.limite?.let { if (it == 1) "1 uso" else "$it usos" }
    return listOfNotNull(b.descripcion, usos).joinToString(" · ")
}

/** La frase que explica cómo va el pago de una membresía, según estado y método. */
fun mensajeDePagoDeMembresia(compra: CompraAbono): String = when (compra.estado) {
    EstadoCompraAbono.Pagada -> "Listo, tu membresía ya está activa. La ves en tu perfil."
    EstadoCompraAbono.Rechazada -> "El banco rechazó el pago. No se hizo ningún cargo."
    EstadoCompraAbono.EnDevolucion ->
        "El cobro entró pero no pudimos activar la membresía (el plan se llenó o cambió). Te devolvemos el dinero; te escribimos por correo."
    EstadoCompraAbono.Cerrada -> "Este pago ya no está activo. Si todavía quieres la membresía, compra de nuevo."
    EstadoCompraAbono.Pendiente -> when (compra.metodo.uppercase()) {
        "SPEI" ->
            "Transfiere el importe exacto desde la app de tu banco con esta CLABE y concepto. La membresía se activa sola cuando el banco acredita el pago."
        "OXXO" ->
            "Paga el importe exacto en cualquier OXXO con esta referencia. La membresía se activa sola cuando se acredita el pago."
        else -> "Esperando la confirmación del banco. No vuelvas a pagar: en cuanto llegue te avisamos aquí."
    }
}

/** Las llamadas de membresías del comprador. */
class MembresiaApi(private val api: ApiClient) {
    private fun seg(s: String): String = URLEncoder.encode(s, "UTF-8").replace("+", "%20")

    suspend fun planes(orgSlug: String): List<PlanDeMembresia> =
        parsePlanesDeMembresia(api.get("memberships/public/${seg(orgSlug)}/plans", auth = false))

    suspend fun mias(): MisMembresias = parseMisMembresias(api.get("memberships/mine"))

    suspend fun comprar(planId: String, metodo: String): CompraAbono =
        parseCompraDeMembresia(api.post("memberships/checkout", JSONObject().put("planId", planId).put("paymentMethod", metodo)))

    suspend fun compra(publicId: String): CompraAbono =
        parseCompraDeMembresia(api.get("memberships/checkout/${seg(publicId)}"))

    /** Solo existe en modo demo; fuera de demo el API responde 404. */
    suspend fun simularPago(publicId: String) {
        api.post("memberships/checkout/${seg(publicId)}/demo-confirm", JSONObject())
    }
}
