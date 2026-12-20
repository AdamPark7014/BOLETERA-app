package mx.boletera.mobile.data

import org.json.JSONArray
import org.json.JSONObject
import java.net.URLEncoder
import java.text.Normalizer

// ───────────────────────── M-ADMIN-3 · Abonos y membresías (el lado de quien organiza) ─────────────────────────
//
// Abonos (pases de temporada): `GET/POST season/org/:orgId`, `PATCH season/org/:orgId/:passId` (ADMIN y SUPER_ADMIN escriben; la gerencia
// de recinto lee). El servidor casi no valida al crear (nombre, fechas y precio llegan tal cual), así que la app los revisa antes. El
// `slug` tiene que ser único: con uno repetido el alta falla en el servidor, por eso se saca del nombre y se avisa si choca con uno que
// ya está en la lista. `eventIds` REEMPLAZA todas las funciones del abono. No hay lista de quiénes lo compraron ni venta desde aquí: la
// venta en mostrador es de la taquilla.
// Membresías: `GET memberships/organization/:orgId/plans|metrics|benefits`, `POST …/plans` y `POST …/members` (ADMIN y SUPER_ADMIN escriben).
// Dar de alta a un socio NO cobra: deja constancia de un cobro hecho fuera y suma ese ingreso a las métricas; la pantalla lo dice antes.
// No hay ruta para pausar o editar un plan ni para listar socios.

private fun JSONObject.txt(k: String): String = if (isNull(k)) "" else optString(k, "").trim()

private fun JSONObject.entero(k: String): Int = if (isNull(k)) 0 else optInt(k, 0)

private fun JSONObject.numero(k: String): Double = if (isNull(k)) 0.0 else optString(k, "0").trim().toDoubleOrNull() ?: 0.0

private fun JSONObject.opcionalFraccion(k: String): Double? =
    if (!has(k) || isNull(k)) null else optDouble(k, Double.NaN).takeIf { !it.isNaN() }

private fun JSONArray?.objetos(): List<JSONObject> = if (this == null) emptyList() else (0 until length()).mapNotNull { optJSONObject(it) }

private fun arregloDe(raw: String): JSONArray {
    val t = raw.trim()
    if (t.startsWith("[")) return JSONArray(t)
    val o = JSONObject(t)
    return o.optJSONArray("data") ?: o.optJSONArray("items") ?: JSONArray()
}

private fun enc(s: String): String = URLEncoder.encode(s, "UTF-8")

/** `slug-de-un-nombre`: sin acentos, en minúsculas y con guiones. */
fun slugDeNombre(nombre: String): String =
    Normalizer.normalize(nombre.trim().lowercase(), Normalizer.Form.NFD)
        .replace(Regex("\\p{InCombiningDiacriticalMarks}+"), "")
        .replace(Regex("[^a-z0-9]+"), "-")
        .trim('-')
        .take(60)
        .trim('-')

private val FORMA_DE_SLUG = Regex("^[a-z0-9]+(?:-[a-z0-9]+)*$")
private val FORMA_DE_CORREO = Regex("^[^@\\s]+@[^@\\s]+\\.[^@\\s]{2,}$")

const val MAXIMO_DE_PRECIO = 10_000_000.0

// ───────────────────────── Abonos ─────────────────────────

data class FuncionDeAbono(val eventoId: String, val titulo: String, val empieza: String?)

data class AbonoAdmin(
    val id: String,
    val nombre: String,
    val slug: String,
    val descripcion: String,
    val temporada: String,
    val empieza: String?,
    val termina: String?,
    val precio: Double,
    val moneda: String,
    val cupo: Int,
    val vendidos: Int,
    val activo: Boolean,
    val funciones: List<FuncionDeAbono>,
) {
    val disponibles: Int get() = (cupo - vendidos).coerceAtLeast(0)

    val avance: Float get() = if (cupo <= 0) 0f else (vendidos.toFloat() / cupo).coerceIn(0f, 1f)

    val agotado: Boolean get() = cupo in 1..vendidos

    /** Lo que se dice de él en la lista: pausado, agotado o a la venta. */
    val estado: String get() = if (!activo) "Pausado" else if (agotado) "Agotado" else "A la venta"
}

fun parseAbonosAdmin(raw: String): List<AbonoAdmin> = arregloDe(raw).objetos().mapNotNull { p ->
    val id = p.txt("id").ifBlank { return@mapNotNull null }
    val funciones = p.optJSONArray("events").objetos().mapNotNull { e ->
        val ev = e.optJSONObject("event") ?: return@mapNotNull null
        FuncionDeAbono(ev.txt("id").ifBlank { e.txt("eventId") }, ev.txt("title"), ev.txt("startsAt").ifBlank { null })
    }
    AbonoAdmin(
        id = id,
        nombre = p.txt("name"),
        slug = p.txt("slug"),
        descripcion = p.txt("description"),
        temporada = p.txt("seasonLabel"),
        empieza = p.txt("startsAt").ifBlank { null },
        termina = p.txt("endsAt").ifBlank { null },
        precio = p.numero("price"),
        moneda = p.txt("currency").ifBlank { "MXN" },
        cupo = p.entero("maxQuantity"),
        vendidos = p.entero("soldQuantity"),
        activo = if (p.has("active") && !p.isNull("active")) p.optBoolean("active", true) else true,
        funciones = funciones,
    )
}

/** Lo que se escribe para crear o cambiar un abono; las fechas son «AAAA-MM-DDTHH:mm» en la hora de la organización. */
data class FormaDeAbono(
    val nombre: String = "",
    val temporada: String = "",
    val descripcion: String = "",
    val precio: String = "",
    val cupo: String = "100",
    val empieza: String = "",
    val termina: String = "",
    val eventos: Set<String> = emptySet(),
)

fun formaDeAbono(a: AbonoAdmin, zona: String? = null) = FormaDeAbono(
    nombre = a.nombre,
    temporada = a.temporada,
    descripcion = a.descripcion,
    precio = quitarCeros(a.precio),
    cupo = a.cupo.toString(),
    empieza = FechaLocal.deIsoUtc(a.empieza, zona).orEmpty(),
    termina = FechaLocal.deIsoUtc(a.termina, zona).orEmpty(),
    eventos = a.funciones.map { it.eventoId }.toSet(),
)

/** «1500.0» → «1500»; «99.5» → «99.5». */
fun quitarCeros(valor: Double): String = if (valor == Math.floor(valor)) valor.toLong().toString() else valor.toString()

private fun numeroDe(texto: String): Double? = texto.trim().replace(",", "").toDoubleOrNull()?.takeIf { !it.isNaN() && !it.isInfinite() }

/**
 * Errores por campo. `existentes` son los otros abonos de la organización (para que el nombre no choque con el enlace de uno que ya está);
 * `editando` es el que se está cambiando, que no cuenta como repetido consigo mismo.
 */
fun validarAbono(f: FormaDeAbono, existentes: List<AbonoAdmin> = emptyList(), editando: AbonoAdmin? = null, vendidos: Int = editando?.vendidos ?: 0): Map<String, String> = buildMap {
    val nombre = f.nombre.trim()
    if (nombre.length < 3) put("nombre", "Pon un nombre de al menos 3 letras.")
    else if (nombre.length > 120) put("nombre", "Cabe en 120 letras.")
    else if (editando == null) {
        val slug = slugDeNombre(nombre)
        if (!FORMA_DE_SLUG.matches(slug)) put("nombre", "Usa letras o números en el nombre.")
        else if (existentes.any { it.slug == slug }) put("nombre", "Ya hay un abono con un nombre muy parecido: cámbialo un poco.")
    }
    if (f.temporada.trim().isEmpty()) put("temporada", "Escribe la temporada, por ejemplo «2027».")
    else if (f.temporada.trim().length > 60) put("temporada", "Cabe en 60 letras.")
    if (f.descripcion.trim().length > 1000) put("descripcion", "Cabe en 1,000 letras.")
    val precio = numeroDe(f.precio)
    if (precio == null || precio <= 0.0) put("precio", "Escribe cuánto cuesta el abono.")
    else if (precio > MAXIMO_DE_PRECIO) put("precio", "Es demasiado alto.")
    else if (Math.round(precio * 100) / 100.0 != precio) put("precio", "Solo dos decimales.")
    val cupo = f.cupo.trim().toIntOrNull()
    if (cupo == null || cupo < 1 || cupo > 1_000_000) put("cupo", "Escribe cuántos abonos se venden.")
    else if (cupo < vendidos) put("cupo", "Ya se vendieron $vendidos: el cupo no puede quedar abajo.")
    val ini = FechaLocal.partes(f.empieza)
    val fin = FechaLocal.partes(f.termina)
    if (ini == null) put("empieza", "Elige cuándo empieza.")
    if (fin == null) put("termina", "Elige cuándo termina.")
    if (ini != null && fin != null && f.termina <= f.empieza) put("termina", "Tiene que terminar después de empezar.")
}

/** `POST season/org/:orgId`. */
fun cuerpoDeAbonoNuevo(f: FormaDeAbono, zona: String? = null): JSONObject {
    val cuerpo = JSONObject()
        .put("name", f.nombre.trim())
        .put("slug", slugDeNombre(f.nombre))
        .put("seasonLabel", f.temporada.trim())
        .put("startsAt", FechaLocal.aIsoUtc(f.empieza, zona))
        .put("endsAt", FechaLocal.aIsoUtc(f.termina, zona))
        .put("price", numeroDe(f.precio) ?: 0.0)
        .put("maxQuantity", f.cupo.trim().toInt())
    if (f.descripcion.isNotBlank()) cuerpo.put("description", f.descripcion.trim())
    if (f.eventos.isNotEmpty()) cuerpo.put("eventIds", JSONArray(f.eventos.toList()))
    return cuerpo
}

/** `PATCH season/org/:orgId/:passId`: solo lo que cambió. El enlace (slug) no se cambia desde aquí. null = nada que mandar. */
fun cuerpoDeAbonoEditado(original: AbonoAdmin, f: FormaDeAbono, zona: String? = null): JSONObject? {
    val cuerpo = JSONObject()
    if (f.nombre.trim() != original.nombre) cuerpo.put("name", f.nombre.trim())
    if (f.temporada.trim() != original.temporada) cuerpo.put("seasonLabel", f.temporada.trim())
    if (f.descripcion.trim() != original.descripcion) cuerpo.put("description", f.descripcion.trim())
    val precio = numeroDe(f.precio)
    if (precio != null && precio != original.precio) cuerpo.put("price", precio)
    val cupo = f.cupo.trim().toIntOrNull()
    if (cupo != null && cupo != original.cupo) cuerpo.put("maxQuantity", cupo)
    val ini = FechaLocal.aIsoUtc(f.empieza, zona)
    val fin = FechaLocal.aIsoUtc(f.termina, zona)
    val iniAntes = FechaLocal.aIsoUtc(FechaLocal.deIsoUtc(original.empieza, zona), zona)
    val finAntes = FechaLocal.aIsoUtc(FechaLocal.deIsoUtc(original.termina, zona), zona)
    if (ini != null && ini != iniAntes) cuerpo.put("startsAt", ini)
    if (fin != null && fin != finAntes) cuerpo.put("endsAt", fin)
    if (f.eventos != original.funciones.map { it.eventoId }.toSet()) cuerpo.put("eventIds", JSONArray(f.eventos.toList()))
    return cuerpo.takeIf { it.length() > 0 }
}

/** `PATCH season/org/:orgId/:passId` para pausar o reanudar la venta. */
fun cuerpoDeAbonoActivo(activo: Boolean): JSONObject = JSONObject().put("active", activo)

/** Un abono con ventas no se cambia a ciegas: lo que ya se vendió se vendió al precio de entonces. */
fun avisoDeCambioDeAbono(original: AbonoAdmin, cuerpo: JSONObject): String? = when {
    original.vendidos > 0 && cuerpo.has("price") -> "Ya se vendieron ${original.vendidos}: el precio nuevo vale solo para lo que se venda desde ahora."
    original.vendidos > 0 && (cuerpo.has("eventIds") || cuerpo.has("startsAt") || cuerpo.has("endsAt")) ->
        "Ya se vendieron ${original.vendidos}: cambiar las funciones o las fechas cambia lo que compraron."
    else -> null
}

// ───────────────────────── Membresías ─────────────────────────

enum class PeriodoDePlan(val api: String, val etiqueta: String) {
    MENSUAL("MONTHLY", "Mensual"),
    ANUAL("ANNUAL", "Anual"),
    TEMPORADA("SEASON", "Por temporada"),
}

fun etiquetaDePeriodo(api: String): String = PeriodoDePlan.entries.firstOrNull { it.api == api.uppercase() }?.etiqueta ?: api

data class PlanDeMembresia(
    val id: String,
    val nombre: String,
    val slug: String,
    val nivel: String,
    val descripcion: String,
    val precio: Double,
    val periodo: String,
    val activo: Boolean,
    val socios: Int,
    val cupo: Int?,
    val beneficios: Int,
    val renovacion: Double?,
) {
    val lleno: Boolean get() = cupo != null && socios >= cupo
}

fun parsePlanesDeMembresia(raw: String): List<PlanDeMembresia> = arregloDe(raw).objetos().mapNotNull { p ->
    val id = p.txt("id").ifBlank { return@mapNotNull null }
    PlanDeMembresia(
        id = id,
        nombre = p.txt("name"),
        slug = p.txt("slug"),
        nivel = p.txt("tier"),
        descripcion = p.txt("description"),
        precio = p.numero("price"),
        periodo = p.txt("billingPeriod"),
        activo = if (p.has("active") && !p.isNull("active")) p.optBoolean("active", true) else true,
        socios = p.entero("memberCount"),
        cupo = if (p.isNull("maxMembers") || !p.has("maxMembers")) null else p.optInt("maxMembers").takeIf { it > 0 },
        beneficios = p.entero("benefitCount"),
        renovacion = p.opcionalFraccion("renewalRate"),
    )
}

data class MetricasDeMembresias(
    val activos: Int,
    val beneficiosCanjeados: Int,
    val renovacion: Double?,
    val retencion: Double?,
    val ingresos12m: Double,
    val mensual: Double,
)

fun parseMetricasDeMembresias(raw: String): MetricasDeMembresias {
    val o = JSONObject(raw)
    return MetricasDeMembresias(
        activos = o.entero("activeMembers"),
        beneficiosCanjeados = o.entero("benefitsRedeemed"),
        renovacion = o.opcionalFraccion("renewalRate"),
        retencion = o.opcionalFraccion("retention12m"),
        ingresos12m = o.numero("revenue"),
        mensual = o.numero("mrr"),
    )
}

/** 0.8125 → «81 %»; null → «—». */
fun porcentajeDeFraccion(fraccion: Double?): String = if (fraccion == null) "—" else "${Math.round(fraccion * 100)} %"

data class FormaDePlan(
    val nombre: String = "",
    val nivel: String = "",
    val precio: String = "",
    val periodo: PeriodoDePlan = PeriodoDePlan.ANUAL,
    val descripcion: String = "",
    val cupo: String = "",
)

fun validarPlan(f: FormaDePlan, existentes: List<PlanDeMembresia> = emptyList()): Map<String, String> = buildMap {
    val nombre = f.nombre.trim()
    if (nombre.isEmpty()) put("nombre", "Pon el nombre del plan.")
    else if (nombre.length > 120) put("nombre", "Cabe en 120 letras.")
    else {
        val slug = slugDeNombre(nombre)
        if (!FORMA_DE_SLUG.matches(slug)) put("nombre", "Usa letras o números en el nombre.")
        else if (existentes.any { it.slug == slug }) put("nombre", "Ya hay un plan con un nombre muy parecido: cámbialo un poco.")
    }
    if (f.nivel.trim().length > 60) put("nivel", "Cabe en 60 letras.")
    val precio = numeroDe(f.precio)
    if (precio == null || precio <= 0.0) put("precio", "El precio tiene que ser mayor a 0.")
    else if (precio > MAXIMO_DE_PRECIO) put("precio", "Es demasiado alto.")
    if (f.descripcion.trim().length > 1000) put("descripcion", "Cabe en 1,000 letras.")
    if (f.cupo.isNotBlank()) {
        val c = f.cupo.trim().toIntOrNull()
        if (c == null || c < 1) put("cupo", "Un número entero de 1 en adelante, o déjalo vacío si no hay tope.")
    }
}

/** `POST memberships/organization/:orgId/plans`. */
fun cuerpoDePlan(f: FormaDePlan): JSONObject {
    val cuerpo = JSONObject()
        .put("name", f.nombre.trim())
        .put("slug", slugDeNombre(f.nombre))
        .put("price", numeroDe(f.precio) ?: 0.0)
        .put("billingPeriod", f.periodo.api)
    if (f.nivel.isNotBlank()) cuerpo.put("tier", f.nivel.trim())
    if (f.descripcion.isNotBlank()) cuerpo.put("description", f.descripcion.trim())
    if (f.cupo.isNotBlank()) cuerpo.put("maxMembers", f.cupo.trim().toInt())
    return cuerpo
}

data class FormaDeSocio(val planId: String = "", val correo: String = "")

fun validarSocio(f: FormaDeSocio, plan: PlanDeMembresia?): Map<String, String> = buildMap {
    if (f.planId.isBlank() || plan == null) put("plan", "Elige el plan.")
    else if (!plan.activo) put("plan", "Ese plan está inactivo.")
    else if (plan.lleno) put("plan", "Ese plan ya no tiene cupo.")
    if (!FORMA_DE_CORREO.matches(f.correo.trim())) put("correo", "Escribe el correo con el que ya tiene cuenta.")
}

/** `POST memberships/organization/:orgId/members`: solo cuentas que ya existen. */
fun cuerpoDeSocio(f: FormaDeSocio): JSONObject = JSONObject().put("planId", f.planId).put("userEmail", f.correo.trim().lowercase())

/** Lo que se le dice a quien da de alta a un socio antes de confirmar: no se cobra nada aquí. */
fun avisoDeAltaDeSocio(plan: PlanDeMembresia): String =
    "Esto NO cobra nada: deja registrado que ya pagó ${FormatoEquipo.pesos(plan.precio)} (${etiquetaDePeriodo(plan.periodo).lowercase()}) " +
        "por fuera, y ese ingreso entra a las cifras. Solo funciona con quien ya tiene cuenta en Black Ticket."

// ───────────────────────── Rutas ─────────────────────────

fun rutaDeAbonos(orgId: String): String = "season/org/${enc(orgId)}"

fun rutaDeMembresias(orgId: String): String = "memberships/organization/${enc(orgId)}"
