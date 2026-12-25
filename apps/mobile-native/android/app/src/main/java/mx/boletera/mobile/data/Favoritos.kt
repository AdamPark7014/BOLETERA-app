package mx.boletera.mobile.data

import org.json.JSONArray
import org.json.JSONObject

/*
 * Guardados con el corazón (API 6ca7af58, `me/favorites`). Antes vivían solo en el teléfono; ahora son de la cuenta y viajan
 * con ella. Este archivo es la parte pura: leer la lista, armar el cuerpo de la fusión inicial y llevar la cuenta de los
 * cambios que se hicieron sin señal (pendientes) para mandarlos cuando vuelva.
 */

/** Un evento guardado, con lo justo para enseñarlo sin pedir el catálogo completo. */
data class Guardado(
    val eventId: String,
    val slug: String,
    val titulo: String,
    val imagen: String?,
    val inicio: String?,
    /** Estado del evento en el API (PUBLISHED, CANCELLED…); null si no lo manda. */
    val estado: String?,
    val recinto: String?,
    val ciudad: String?,
    val guardadoEn: String?,
    /** `event.timezone` (IANA); null = Ciudad de México. */
    val timezone: String? = null,
    /** Lo que sirve para decidir, ya calculado por el API (servidores desde el 25-12-2026; antes, null y se pide la ficha). */
    val ventaAbre: String? = null,
    /** Precio final más bajo, cargos e IVA incluidos (`event.minPriceAllIn`); null sin zonas a la venta. */
    val precioDesde: Double? = null,
    /** `event.soldOut`; null si el servidor no lo manda. */
    val agotado: Boolean? = null,
) {
    /** ¿El API ya mandó lo necesario para el chip? Entonces no hace falta pedir la ficha (que trae el mapa del recinto). */
    val conDecision: Boolean get() = agotado != null
    val cancelado: Boolean get() = estado.equals("CANCELLED", ignoreCase = true)
}

/** `GET me/favorites` o `PUT me/favorites` → `{items:[{eventId,savedAt,event:{…}}]}`. Lo mal formado se omite, no rompe la lista. */
fun parseGuardados(raw: String): List<Guardado> {
    val items = runCatching { JSONObject(raw).optJSONArray("items") }.getOrNull() ?: return emptyList()
    return (0 until items.length()).mapNotNull { i ->
        val it = items.optJSONObject(i) ?: return@mapNotNull null
        val e = it.optJSONObject("event") ?: return@mapNotNull null
        val id = it.optString("eventId").takeIf { s -> s.isNotBlank() } ?: e.optStringOrNull("id") ?: return@mapNotNull null
        val titulo = e.optStringOrNull("title") ?: return@mapNotNull null
        Guardado(
            eventId = id,
            slug = e.optStringOrNull("slug") ?: id,
            titulo = titulo,
            imagen = e.optStringOrNull("image"),
            inicio = e.optStringOrNull("startsAt"),
            estado = e.optStringOrNull("status"),
            recinto = e.optStringOrNull("venue"),
            ciudad = e.optStringOrNull("city"),
            guardadoEn = it.optStringOrNull("savedAt"),
            timezone = e.optStringOrNull("timezone"),
            ventaAbre = e.optStringOrNull("salesStartAt"),
            precioDesde = e.optDoubleOrNull("minPriceAllIn"),
            agotado = if (e.has("soldOut") && !e.isNull("soldOut")) e.optBoolean("soldOut") else null,
        )
    }
}

/** Tope del API para la fusión inicial (`PUT me/favorites`). */
const val TOPE_DE_FAVORITOS = 200

/** Cuerpo de la fusión que se manda UNA vez al entrar: lo que ya se había guardado en este teléfono. */
fun cuerpoDeFusion(ids: Collection<String>): String =
    JSONObject().put("eventIds", JSONArray(ids.filter { it.isNotBlank() }.distinct().take(TOPE_DE_FAVORITOS))).toString()

/**
 * Pendientes sin señal: «+id» = falta guardarlo en la cuenta, «-id» = falta quitarlo. Un cambio nuevo del mismo evento cancela
 * al anterior (guardar y quitar sin señal no manda nada).
 */
fun pendientesTras(pendientes: Set<String>, eventId: String, guardar: Boolean): Set<String> {
    val contrario = (if (guardar) "-" else "+") + eventId
    val propio = (if (guardar) "+" else "-") + eventId
    return if (contrario in pendientes) pendientes - contrario else pendientes + propio
}

/** Lo que muestra el corazón mientras hay cambios sin mandar: la lista de la cuenta con los pendientes encima. */
fun idsConPendientes(delServidor: Collection<String>, pendientes: Set<String>): Set<String> {
    val ids = delServidor.toMutableSet()
    pendientes.forEach { p ->
        val id = p.drop(1)
        if (p.startsWith("+")) ids += id else if (p.startsWith("-")) ids -= id
    }
    return ids
}

/** Etiqueta de la fila: «Cancelado», «Ya pasó» o la fecha. Una sola, para que lo importante se lea primero. */
fun estadoDeGuardado(g: Guardado, ahoraMs: Long, inicioMs: Long?): String? = when {
    g.cancelado -> "Cancelado"
    inicioMs != null && inicioMs < ahoraMs -> "Ya pasó"
    else -> null
}
