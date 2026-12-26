package mx.boletera.mobile.data

import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone

/*
 * Mis membresías (paridad con la web: /membresias y `GET memberships/mine`). La regla de si una membresía está activa o se puede
 * renovar la calcula el API (`status`, `canRenew`); aquí solo se lee y se dice en palabras. Funciones puras, con prueba en la JVM.
 */

data class BeneficioDeMembresia(val nombre: String, val descripcion: String?, val limite: Int?)

data class MembresiaPropia(
    val id: String,
    /** `ACTIVE`, `EXPIRED` o `CANCELLED`, tal como lo manda el API. */
    val estado: String,
    val organizacion: String,
    val plan: String,
    val nivel: String?,
    /** `MONTHLY`, `ANNUAL` o `SEASON`. */
    val periodo: String,
    val precio: Double?,
    val moneda: String,
    val vence: String?,
    val puedeRenovar: Boolean,
    val beneficios: List<BeneficioDeMembresia>,
    val usos: Int,
    /** El plan al que pertenece; vacío si el API no lo dijo. */
    val planId: String = "",
) {
    val activa: Boolean get() = estado == "ACTIVE"
}

data class MembresiaPendiente(
    val publicId: String,
    val plan: String,
    val monto: Double?,
    val moneda: String,
    val vence: String?,
)

data class MisMembresias(
    val membresias: List<MembresiaPropia>,
    val pendientes: List<MembresiaPendiente>,
) {
    val vacio: Boolean get() = membresias.isEmpty() && pendientes.isEmpty()
}

private fun JSONObject.textoDeMembresia(clave: String): String? =
    if (isNull(clave)) null else optString(clave).trim().takeIf { it.isNotEmpty() && it != "null" }

private fun JSONArray?.objetos(): List<JSONObject> =
    if (this == null) emptyList() else (0 until length()).mapNotNull { optJSONObject(it) }

fun parseMisMembresias(raw: String): MisMembresias {
    val raiz = runCatching { JSONObject(raw) }.getOrNull() ?: return MisMembresias(emptyList(), emptyList())
    val membresias = raiz.optJSONArray("memberships").objetos().mapNotNull { m ->
        val id = m.textoDeMembresia("id") ?: return@mapNotNull null
        val plan = m.optJSONObject("plan") ?: return@mapNotNull null
        val nombre = plan.textoDeMembresia("name") ?: return@mapNotNull null
        MembresiaPropia(
            id = id,
            estado = m.textoDeMembresia("status") ?: "EXPIRED",
            organizacion = m.textoDeMembresia("organizationName").orEmpty(),
            plan = nombre,
            nivel = plan.textoDeMembresia("tier"),
            periodo = plan.textoDeMembresia("billingPeriod") ?: "ANNUAL",
            precio = plan.textoDeMembresia("price")?.toDoubleOrNull(),
            moneda = plan.textoDeMembresia("currency") ?: "MXN",
            vence = m.textoDeMembresia("expiresAt"),
            puedeRenovar = m.optBoolean("canRenew", false),
            beneficios = m.optJSONArray("benefits").objetos().mapNotNull { b ->
                val n = b.textoDeMembresia("name") ?: return@mapNotNull null
                BeneficioDeMembresia(n, b.textoDeMembresia("description"), if (b.isNull("redemptionLimit")) null else b.optInt("redemptionLimit").takeIf { it > 0 })
            },
            usos = m.optInt("redemptionsUsed", 0),
            planId = plan.textoDeMembresia("id").orEmpty(),
        )
    }
    val pendientes = raiz.optJSONArray("pending").objetos().mapNotNull { c ->
        val id = c.textoDeMembresia("publicId") ?: return@mapNotNull null
        MembresiaPendiente(id, c.textoDeMembresia("planName") ?: "Membresía", c.textoDeMembresia("amount")?.toDoubleOrNull(), c.textoDeMembresia("currency") ?: "MXN", c.textoDeMembresia("expiresAt"))
    }
    return MisMembresias(membresias, pendientes)
}

/** «Mensual», «Anual», «Temporada». */
fun etiquetaDePeriodoDeMembresia(periodo: String): String = when (periodo) {
    "MONTHLY" -> "Mensual"
    "SEASON" -> "Temporada"
    else -> "Anual"
}

/** La palabra del estado: «Activa», «Vencida», «Cancelada». */
fun etiquetaDeEstadoDeMembresia(estado: String): String = when (estado) {
    "ACTIVE" -> "Activa"
    "CANCELLED" -> "Cancelada"
    else -> "Vencida"
}

private val ZONA_MX: TimeZone = TimeZone.getTimeZone("America/Mexico_City")
private const val DIA_MS = 24 * 60 * 60 * 1000L

/** «12 dic 2027», en hora de México (el día cambia a la medianoche de allá, no a la del teléfono). */
fun fechaDeVencimiento(iso: String?): String {
    val ms = FormatoEquipo.parseInstante(iso) ?: return ""
    return SimpleDateFormat("d MMM yyyy", Locale("es", "MX")).apply { timeZone = ZONA_MX }.format(java.util.Date(ms)).replace(".", "")
}

/**
 * La línea de vigencia: «Vence el 12 dic 2027 · faltan 40 días», «Vence en menos de un día», «Venció el 3 ene 2026». Una membresía cancelada no
 * promete vigencia. Sin fecha no se inventa nada.
 */
fun lineaDeVigencia(m: MembresiaPropia, ahoraMs: Long): String {
    val fin = FormatoEquipo.parseInstante(m.vence) ?: return ""
    val fecha = fechaDeVencimiento(m.vence)
    if (m.estado == "CANCELLED") return "Cancelada · $fecha"
    if (!m.activa || fin <= ahoraMs) return "Venció el $fecha"
    val dias = ((fin - ahoraMs) / DIA_MS).toInt()
    return when {
        dias < 1 -> "Vence en menos de un día"
        dias == 1 -> "Vence el $fecha · falta 1 día"
        dias <= 45 -> "Vence el $fecha · faltan $dias días"
        else -> "Vence el $fecha"
    }
}

/** Una membresía que se puede renovar ya o que ya venció: el botón de la tarjeta dice «Renovar». */
fun ofreceRenovar(m: MembresiaPropia): Boolean = m.estado != "CANCELLED" && (m.puedeRenovar || m.estado == "EXPIRED")

/** Hasta tres beneficios en la tarjeta y «y N más»; sin beneficios no hay línea. */
fun resumenDeBeneficios(b: List<BeneficioDeMembresia>, visibles: Int = 3): Pair<List<String>, Int> =
    b.take(visibles).map { it.nombre } to (b.size - visibles).coerceAtLeast(0)
