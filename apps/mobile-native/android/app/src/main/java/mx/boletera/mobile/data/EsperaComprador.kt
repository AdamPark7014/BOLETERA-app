package mx.boletera.mobile.data

/*
 * Lista de espera del comprador: el aviso «se liberó tu lugar» (`GET waitlist/claim/:token`).
 *
 * El aviso NO cobra por su cuenta: dice qué evento, cuántos boletos y cuánto tiempo hay, y lleva a la ficha del
 * evento con esa zona y esa cantidad ya elegidas. Ahí corre la compra de siempre (apartar → pago), la misma de la
 * web: con «¿Quiénes van?» (adulto, niño, INAPAM…) y el precio que cotiza el API para cada tipo. Antes la app
 * intentaba cobrar el aviso directo y salía todo como «general».
 */

/**
 * `GET waitlist/claim/:token`: `{ id, status, quantity, offerId, facePrice, claimExpiresAt, email,
 * event: { id, title, slug, startsAt, image } }`. El API no manda apartados (`holdIds`): los hace la compra normal.
 * Se siguen leyendo `holdIds`/`holds` por si un API futuro los trae.
 */
internal fun parseWaitlistClaim(token: String, raw: String): WaitlistClaim {
    val o = org.json.JSONObject(raw)
    val ev = o.optJSONObject("event")
    val holds = o.optJSONArray("holdIds") ?: o.optJSONArray("holds")
    val holdIds = if (holds == null) emptyList()
    else (0 until holds.length()).mapNotNull {
        when (val v = holds.get(it)) {
            is String -> v
            is org.json.JSONObject -> v.optString("id").takeIf { id -> id.isNotBlank() }
            else -> null
        }
    }
    return WaitlistClaim(
        token = token,
        eventTitle = ev?.optStringOrNull("title") ?: o.optStringOrNull("eventTitle"),
        expiresAt = o.optStringOrNull("expiresAt") ?: o.optStringOrNull("claimExpiresAt"),
        status = o.optStringOrNull("status"),
        holdIds = holdIds,
        offerId = o.optStringOrNull("offerId"),
        eventId = o.optStringOrNull("eventId") ?: ev?.optStringOrNull("id"),
        eventSlug = ev?.optStringOrNull("slug"),
        quantity = o.optIntOrNull("quantity")?.coerceAtLeast(1) ?: 1,
        eventImage = ev?.optStringOrNull("image"),
        eventStartsAt = ev?.optStringOrNull("startsAt"),
        facePrice = o.optDoubleOrNull("facePrice"),
    )
}

/** Por qué no se pudo abrir el aviso, en lo que importa para decirlo con palabras claras. */
enum class FallaEspera { NoEncontrada, Vencida, SinSenal, Otra }

/** 404 = el enlace ya se usó o está mal copiado; 400 = se acabó el tiempo del turno. */
fun fallaDeEspera(e: Throwable): FallaEspera = when {
    e is ApiException && e.code == 404 -> FallaEspera.NoEncontrada
    e is ApiException && e.code == 400 -> FallaEspera.Vencida
    clasificarError(e) is ErrorEquipo.SinSenal -> FallaEspera.SinSenal
    else -> FallaEspera.Otra
}

/** Con qué se abre la ficha del evento: el slug, o el id si el API no manda slug. null = no hay a dónde ir. */
fun destinoDeEspera(c: WaitlistClaim): String? = (c.eventSlug ?: c.eventId)?.takeIf { it.isNotBlank() }

/** La zona que se ofreció, si todavía se puede comprar; si ya se agotó, la ficha deja la de siempre. */
fun ofertaDeEspera(ofertas: List<OfferCard>, ofertaId: String?): OfferCard? =
    if (ofertaId.isNullOrBlank()) null else ofertas.firstOrNull { it.id == ofertaId && !it.agotada }

/** Cuántos boletos se ofrecieron (mínimo 1). */
fun cantidadDeEspera(cantidad: Int?): Int = (cantidad ?: 1).coerceAtLeast(1)

/** Segundos que quedan hasta `venceIso`; null si el API no manda fecha o no se entiende. Nunca negativo. */
fun segundosRestantes(venceIso: String?, ahoraMs: Long): Int? {
    val fin = FormatoEquipo.parseInstante(venceIso) ?: return null
    return ((fin - ahoraMs) / 1000L).coerceIn(0L, Int.MAX_VALUE.toLong()).toInt()
}

/** «59:07», «0:45». Una hora o más sale como «1:02:03». */
fun tiempoRestanteTexto(segundos: Int): String {
    val s = segundos.coerceAtLeast(0)
    val h = s / 3600
    val m = (s % 3600) / 60
    val r = s % 60
    return if (h > 0) String.format(java.util.Locale.ROOT, "%d:%02d:%02d", h, m, r) else String.format(java.util.Locale.ROOT, "%d:%02d", m, r)
}
