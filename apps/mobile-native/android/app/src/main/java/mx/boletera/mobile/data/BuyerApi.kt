package mx.boletera.mobile.data

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import mx.boletera.mobile.BuildConfig
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID

/* ── Modelos del comprador (espejo de lo que ya da el API) ── */

data class CatalogEvent(
    val id: String,
    val slug: String,
    val title: String,
    val startsAt: String?,
    val venueName: String?,
    val city: String?,
    val image: String?,
    val minPriceAllIn: Double,
    val currency: String,
    val offers: List<OfferCard>,
    val venueAddress: String? = null,
    /** Para seguir el recinto (se busca su id en `discovery/venues/:slug`). */
    val venueSlug: String? = null,
    /** Id del recinto cuando el API ya lo manda en `venue` (con él no hace falta la segunda llamada). */
    val venueId: String? = null,
    /** Frase de edad que arma el API, igual que en la web. */
    val ageSummary: String? = null,
    val eventMinAge: Int? = null,
    /** Condiciones de reembolso que escribió el organizador; null = no escribió (o el servidor aún no las manda). */
    val condicionesDeReembolso: String? = null,
    /** Dígitos para wa.me; null = sin botón de WhatsApp. */
    val supportWhatsapp: String? = null,
    /** Horario de taquilla del recinto; null = solo venta en línea. */
    val boxOfficeHours: String? = null,
    /** Quién se presenta, en el orden del cartel. */
    val artists: List<ArtistRef> = emptyList(),
    /** Tipos de comprador activos (Niño, INAPAM…). Vacío = solo boleto general. */
    val buyerTypes: List<BuyerType> = emptyList(),
    /** Categoría del API (MUSIC, SPORTS, THEATER…): de aquí salen los filtros de Inicio. */
    val category: String? = null,
    val genre: String? = null,
    /** Cuándo abre la venta (solo viene en la ficha, no en la lista). */
    val salesStartAt: String? = null,
    /** El organizador permite revender boletos de este evento. */
    val allowResale: Boolean = true,
    /** Coordenadas del recinto (si el API las manda): «Cómo llegar» abre el mapa en el punto exacto. */
    val venueLat: Double? = null,
    val venueLng: Double? = null,
    /** Todas las fechas próximas del mismo evento, incluida esta; vacío si es una sola. */
    val fechas: List<FechaEvento> = emptyList(),
    /** Evento con varias fechas (serie del API); null si es una sola función. */
    val seriesId: String? = null,
    /** Cuántas fechas tiene el evento, según el API (`series.dateCount`). */
    val seriesDateCount: Int? = null,
    /** Fechas que representa esta tarjeta en la cartelera; lo pone [unoPorEvento]. */
    val fechasTotal: Int = 1,
    /** Arte del evento (siete recortes con punto focal, matiz y crédito); null = respaldo con `image`. */
    val arte: ArteEvento? = null,
    /** Zona horaria del recinto (`America/Mexico_City`…); null = Ciudad de México. Con ella «hoy» y la cuenta regresiva cuadran en el recinto. */
    val timezone: String? = null,
)

/** Una fecha del evento: abre su propia ficha, con su recinto y sus precios. */
data class FechaEvento(
    val id: String,
    val slug: String,
    val inicio: String?,
    val recinto: String?,
    val ciudad: String?,
    /** «Nueva fecha», «Última fecha»…; null = sin marca. */
    val marca: String?,
    val agotada: Boolean,
    /** Zona horaria del recinto de esa fecha; null = Ciudad de México (cada fecha puede estar en otra ciudad). */
    val timezone: String? = null,
)

data class OfferCard(
    val id: String,
    val name: String,
    val zone: String?,
    val basePrice: Double,
    val allInPrice: Double,
    val remainingQuantity: Int?,
    val isAvailable: Boolean,
    /** Edad mínima de la zona; se avisa si es más estricta que la del evento. */
    val minAge: Int? = null,
    /** Precio final por tipo de comprador en esta zona («Niño $630»). */
    val buyerTypePrices: List<BuyerTypePrice> = emptyList(),
    /** Cómo se arma el precio final de un boleto: base, cargos e impuestos (solo viene en la ficha). */
    val desglose: DesgloseOferta? = null,
    /** Tope y mínimo de boletos por compra en esta zona (solo viene en la ficha). */
    val maxPerOrder: Int? = null,
    val minPerOrder: Int? = null,
) {
    val agotada: Boolean
        get() = !isAvailable || (remainingQuantity != null && remainingQuantity <= 0)
}

/** La ficha del evento y el mapa del recinto tal como lo manda el API (null si el evento no tiene mapa). */
class EventoConMapa(val evento: CatalogEvent, val snapshot: JSONObject?)

/** Un boleto, de lo que cuesta a lo que se paga: `total` ya trae cargos e impuestos. */
data class DesgloseOferta(val base: Double, val fees: Double, val taxes: Double, val total: Double)

data class HoldResult(
    val holdIds: List<String>,
    val expiresAt: String?,
    val seatLabels: List<String>,
    /** «Mejor lugar»: false = el servidor no halló lugares juntos y dio los más cercanos; null = no lo dijo (zona general, asientos elegidos). */
    val together: Boolean? = null,
    /** La sesión de invitado con la que se apartó: la misma va al soltar y al crear la orden. */
    val sesion: String? = null,
)

data class PaymentAction(
    val gateway: String?,
    val intentId: String?,
    val redirectUrl: String?,
    val reference: String?,
    val clabe: String?,
    val concept: String?,
    val status: String?,
)

data class CreatedOrder(
    val publicId: String,
    val accessToken: String?,
    val totalAmount: String?,
    val paymentAction: PaymentAction?,
)

data class PaymentConfig(
    val methods: List<String>,
    val demo: Boolean,
    val msiMinTotal: Double,
    val plans: List<Int> = listOf(1, 3, 6, 9, 12),
)

data class MsiConfig(
    val minTotal: Double,
    val plans: List<Int>,
)

data class ResaleListing(
    val id: String,
    val askingPrice: Double,
    val currency: String,
    val eventTitle: String?,
    val seatLabel: String?,
    val status: String?,
    /** El API no manda el título, solo el id del evento del boleto; el título se resuelve con el catálogo. */
    val eventId: String? = null,
    /** Cargo por servicio que calcula el API (número o texto). El total lo da el API: el teléfono nunca lo calcula. */
    val fee: Double? = null,
    /** Precio de lista del boleto (`priceComparison.originalPrice`), para enseñar «Original $x». */
    val precioOriginal: Double? = null,
    /** Cuándo empieza el evento (ISO), para la línea de fecha de la tarjeta. */
    val eventoInicio: String? = null,
    /** `event.timezone` (IANA) del anuncio; null = Ciudad de México. */
    val eventoZona: String? = null,
)

data class ResaleCheckout(
    val publicId: String,
    val status: String,
    val redirectUrl: String?,
    val reference: String?,
    /** Cargo por servicio y monto a pagar tal como los manda el API; null si no vienen. Nunca se calculan en el teléfono. */
    val fee: Double? = null,
    val amount: Double? = null,
)

data class WaitlistClaim(
    val token: String,
    val eventTitle: String?,
    val expiresAt: String?,
    val status: String?,
    val holdIds: List<String>,
    val offerId: String?,
    val eventId: String?,
    /** Para abrir la ficha del evento y comprar con el flujo normal (con «¿Quiénes van?»). */
    val eventSlug: String? = null,
    /** Cuántos boletos le ofrecieron. */
    val quantity: Int = 1,
    val eventImage: String? = null,
    val eventStartsAt: String? = null,
    /** Precio original de cada boleto, si el API lo manda. */
    val facePrice: Double? = null,
)

data class WaitingRoomConfig(
    val enabled: Boolean,
    val opensAt: String? = null,
)

data class QueueStatus(
    val eventId: String,
    val position: Int?,
    val ahead: Int,
    val total: Int,
    val admitted: Boolean,
    val estimatedWaitSeconds: Int,
    val opensAt: String?,
    val pass: String?,
)

data class SellerClabe(
    val clabe: String?,
)

/**
 * Todas las rutas del comprador que la web ya usa. La regla de negocio vive
 * en el API; aquí solo se consume y se traduce a modelos.
 */
class BuyerApi(
    private val api: ApiClient,
    private val session: SessionStore,
) {

    suspend fun listEvents(query: String? = null, limit: Int = 40): List<CatalogEvent> {
        val q = buildString {
            append("discovery/events?limit=$limit")
            if (!query.isNullOrBlank()) append("&q=${java.net.URLEncoder.encode(query.trim(), "UTF-8")}")
        }
        val raw = api.get(q, auth = false)
        val arr = JSONArray(raw)
        // Un evento con varias fechas sale una sola vez, como en la web («4 fechas»).
        return unoPorEvento((0 until arr.length()).map { parseCatalogEvent(arr.getJSONObject(it)) })
    }

    suspend fun eventBySlug(slug: String): CatalogEvent {
        val raw = api.get("discovery/events/${slug.trim()}", auth = false)
        return parseCatalogEvent(JSONObject(raw))
    }

    /**
     * La ficha del evento y, aparte, el `seatMap.snapshotData` que el API ya manda en la misma respuesta (hasta
     * 6 MB en un recinto grande): así el mapa no pide otra descarga. El JSON se lee fuera del hilo principal.
     */
    suspend fun eventBySlugConMapa(slug: String): EventoConMapa {
        val raw = api.get("discovery/events/${slug.trim()}", auth = false)
        return withContext(Dispatchers.Default) {
            val o = JSONObject(raw)
            EventoConMapa(parseCatalogEvent(o), o.optJSONObject("seatMap")?.optJSONObject("snapshotData"))
        }
    }

    /** Una página de estados de asiento (`GET inventory/{eventId}/seats`, hasta 5,000 por página). */
    suspend fun paginaDeAsientos(eventId: String, cursor: String? = null, limite: Int = 5000): PaginaAsientos {
        val q = buildString {
            append("inventory/${java.net.URLEncoder.encode(eventId, "UTF-8")}/seats?limit=$limite")
            if (!cursor.isNullOrBlank()) append("&cursor=${java.net.URLEncoder.encode(cursor, "UTF-8")}")
        }
        val raw = api.get(q, auth = false)
        return withContext(Dispatchers.Default) { parsePaginaAsientos(raw) }
    }

    /**
     * `GET 3d/events/{id}/interactive`: el estado vivo de cada asiento (`statusBySeat`) para el visor 3D, como texto crudo.
     * Es opcional: sin señal o con un error responde null y el 3D se dibuja igual, sin vendidos ni apartados.
     */
    suspend fun estadosParaVisor3D(eventId: String): String? = try {
        api.get("3d/events/${java.net.URLEncoder.encode(eventId, "UTF-8")}/interactive", auth = false)
    } catch (e: kotlinx.coroutines.CancellationException) {
        throw e
    } catch (e: Exception) {
        null
    }

    /** Aparta los asientos elegidos en el mapa: el servidor revisa cada uno y responde 409 si alguien se adelantó. */
    suspend fun createSeatHold(
        eventId: String,
        offerId: String,
        seatIds: List<String>,
        accessCode: String?,
        queuePass: String? = null,
        clearanceToken: String? = null,
        /** Una llave por intento de apartar (no por toque): repetir el mismo intento devuelve el mismo apartado en vez de quitar otros lugares. */
        llaveDeApartado: String = UUID.randomUUID().toString(),
    ): HoldResult {
        val guest = session.ensureGuestSession(api)
        val body = JSONObject()
            .put("eventId", eventId)
            .put("offerId", offerId)
            .put("seatIds", JSONArray(seatIds))
            .put("sessionId", guest)
        if (!accessCode.isNullOrBlank()) body.put("accessCode", accessCode.trim())
        if (!queuePass.isNullOrBlank()) body.put("queuePass", queuePass)
        if (!clearanceToken.isNullOrBlank()) body.put("clearanceToken", clearanceToken)
        val raw = api.post(
            "inventory/holds",
            body,
            auth = session.isLoggedIn(),
            idempotencyKey = llaveDeApartado,
            sessionId = guest,
        )
        return parseHold(raw).copy(sesion = guest)
    }

    /** Página del artista con sus fechas públicas próximas. */
    suspend fun artistBySlug(slug: String): ArtistProfile =
        parseArtistProfile(api.get(artistPath(slug), auth = false))

    /**
     * Total que cobrará el servidor para una zona, con los boletos de cada tipo de comprador.
     * Con una combinación que no vale responde 400 con el motivo en español (ApiException).
     */
    suspend fun calculateCart(
        eventId: String,
        offerId: String,
        quantity: Int,
        seleccion: Map<String, Int> = emptyMap(),
        promotionCode: String? = null,
        paymentMethod: String? = null,
        installments: Int? = null,
        holdIds: List<String> = emptyList(),
        /** La sesión con la que se apartó: prueba que `holdIds` son de esta persona. Sin ella se cotiza el precio de hoy. */
        sesionDelApartado: String? = null,
    ): CartQuote = parseCartQuote(
        api.post(
            "pricing/calculate-cart",
            cartQuoteBody(eventId, offerId, quantity, seleccion, promotionCode, paymentMethod, installments, holdIds),
            auth = holdIds.isNotEmpty() && session.isLoggedIn(),
            sessionId = sesionDelApartado.takeIf { holdIds.isNotEmpty() },
        ),
    )

    /**
     * ¿Aplica este cupón a esta función? (`POST campaigns/validate-code`). El servidor contesta 200 con `valid:false` cuando el código
     * no existe, venció o no aplica; eso es [ResultadoDeCodigo.NoAplica], no «aplicado». Sin señal sube la excepción.
     */
    suspend fun validarCodigo(codigo: String, eventId: String, correo: String): ResultadoDeCodigo {
        val body = JSONObject().put("code", codigo.trim()).put("eventId", eventId).put("userId", correo.trim().ifEmpty { "guest" })
        return try {
            leerValidacionDeCodigo(codigo, true, api.post("campaigns/validate-code", body, auth = false))
        } catch (e: ApiException) {
            if (e.code in 400..499 && e.code != 401 && e.code != 429) leerValidacionDeCodigo(codigo, false, e.body) else throw e
        }
    }

    /** Cómo va un pedido (`GET orders/:publicId/status`, público): la confirmación lo pregunta al volver del banco. */
    suspend fun estadoDePedido(publicId: String): EstadoDePedido =
        parseEstadoDePedido(api.get("orders/${java.net.URLEncoder.encode(publicId, "UTF-8")}/status", auth = false))

    /** Otra venta de tarjeta para un pedido rechazado (`POST orders/:id/retry-payment`) mientras los lugares sigan apartados. */
    suspend fun reintentarTarjeta(publicId: String, accessToken: String?): ReintentoDePago {
        val q = if (!accessToken.isNullOrBlank()) "?accessToken=" + java.net.URLEncoder.encode(accessToken, "UTF-8") else ""
        return parseReintentoDePago(
            api.post("orders/${java.net.URLEncoder.encode(publicId, "UTF-8")}/retry-payment$q", JSONObject(), auth = session.isLoggedIn()),
        )
    }

    suspend fun createBestAvailableHold(
        eventId: String,
        offerId: String,
        quantity: Int,
        accessCode: String?,
        queuePass: String? = null,
        clearanceToken: String? = null,
        /** Una llave por intento de apartar (no por toque): repetir el mismo intento devuelve el mismo apartado en vez de quitar otros lugares. */
        llaveDeApartado: String = UUID.randomUUID().toString(),
    ): HoldResult {
        val guest = session.ensureGuestSession(api)
        val body = JSONObject()
            .put("eventId", eventId)
            .put("offerId", offerId)
            .put("quantity", quantity)
            .put("contiguous", true)
            .put("sessionId", guest)
        if (!accessCode.isNullOrBlank()) body.put("accessCode", accessCode.trim())
        if (!queuePass.isNullOrBlank()) body.put("queuePass", queuePass)
        if (!clearanceToken.isNullOrBlank()) body.put("clearanceToken", clearanceToken)
        val raw = api.post(
            "inventory/holds/best-available",
            body,
            auth = session.isLoggedIn(),
            idempotencyKey = llaveDeApartado,
            sessionId = guest,
        )
        return parseHold(raw).copy(sesion = guest)
    }

    suspend fun createGaHold(
        eventId: String,
        offerId: String,
        quantity: Int,
        accessCode: String?,
        queuePass: String? = null,
        clearanceToken: String? = null,
        /** Una llave por intento de apartar (no por toque): repetir el mismo intento devuelve el mismo apartado en vez de quitar otros lugares. */
        llaveDeApartado: String = UUID.randomUUID().toString(),
    ): HoldResult {
        val guest = session.ensureGuestSession(api)
        val body = JSONObject()
            .put("eventId", eventId)
            .put("offerId", offerId)
            .put("quantity", quantity)
            .put("sessionId", guest)
        if (!accessCode.isNullOrBlank()) body.put("accessCode", accessCode.trim())
        if (!queuePass.isNullOrBlank()) body.put("queuePass", queuePass)
        if (!clearanceToken.isNullOrBlank()) body.put("clearanceToken", clearanceToken)
        val raw = api.post(
            "inventory/holds",
            body,
            auth = session.isLoggedIn(),
            idempotencyKey = llaveDeApartado,
            sessionId = guest,
        )
        return parseHold(raw).copy(sesion = guest)
    }

    suspend fun msiConfig(eventId: String?): MsiConfig {
        val path = if (eventId.isNullOrBlank()) "payments/msi"
        else "payments/msi?eventId=${java.net.URLEncoder.encode(eventId, "UTF-8")}"
        val raw = runCatching { api.get(path, auth = false) }.getOrNull()
        if (raw.isNullOrBlank()) {
            return MsiConfig(minTotal = 1500.0, plans = listOf(1, 3, 6, 9, 12))
        }
        val o = JSONObject(raw)
        val plansArr = o.optJSONArray("plans")
        val plans = if (plansArr == null) listOf(1, 3, 6, 9, 12)
        else (0 until plansArr.length()).mapNotNull {
            plansArr.optInt(it).takeIf { n -> n in listOf(1, 3, 6, 9, 12) }
        }.ifEmpty { listOf(1, 3, 6, 9, 12) }
        val min = o.optDouble("minTotal", 1500.0).takeIf { it > 0 } ?: 1500.0
        return MsiConfig(minTotal = min, plans = plans)
    }

    suspend fun paymentConfig(eventId: String?): PaymentConfig {
        val path = if (eventId.isNullOrBlank()) "payments/config"
        else "payments/config?eventId=$eventId"
        val raw = runCatching { api.get(path, auth = false) }.getOrNull()
        val msi = runCatching { msiConfig(eventId) }.getOrNull()
            ?: MsiConfig(1500.0, listOf(1, 3, 6, 9, 12))
        if (raw.isNullOrBlank()) {
            return PaymentConfig(
                methods = listOf("CARD", "SPEI", "OXXO"),
                demo = true,
                msiMinTotal = msi.minTotal,
                plans = msi.plans,
            )
        }
        val o = JSONObject(raw)
        val methods = o.optJSONArray("methods")?.let { arr ->
            (0 until arr.length()).mapNotNull { arr.optString(it).takeIf { m -> m.isNotBlank() } }
        } ?: listOf("CARD", "SPEI", "OXXO")
        return PaymentConfig(
            methods = methods,
            demo = o.optBoolean("demo", false),
            msiMinTotal = msi.minTotal,
            plans = msi.plans,
        )
    }

    suspend fun waitingRoomConfig(eventId: String): WaitingRoomConfig {
        val raw = api.get("waiting-room/$eventId", auth = false)
        val o = JSONObject(raw)
        return WaitingRoomConfig(
            enabled = o.optBoolean("enabled", false),
            opensAt = o.optStringOrNull("opensAt"),
        )
    }

    suspend fun joinWaitingRoom(eventId: String, sessionId: String): QueueStatus {
        val body = JSONObject().put("sessionId", sessionId).put("memberId", sessionId)
        val raw = api.post("waiting-room/$eventId/join", body, auth = false)
        return parseQueueStatus(raw, eventId)
    }

    suspend fun waitingRoomStatus(eventId: String, sessionId: String): QueueStatus {
        val q = java.net.URLEncoder.encode(sessionId, "UTF-8")
        val raw = api.get(
            "waiting-room/$eventId/status?sessionId=$q&memberId=$q",
            auth = false,
        )
        return parseQueueStatus(raw, eventId)
    }

    suspend fun createOrder(
        eventId: String,
        holdIds: List<String>,
        offerId: String?,
        buyerName: String,
        buyerEmail: String,
        buyerPhone: String?,
        paymentMethod: String,
        installments: Int?,
        buyerTypes: List<BuyerTypeLine> = emptyList(),
        /** Cupón ya validado con [validarCodigo]; el servidor lo vuelve a revisar al crear la orden. */
        promotionCode: String? = null,
        /** El total que la persona está viendo y aprobó: si el real es mayor, el servidor responde 409 `ORDER_TOTAL_CHANGED` y no cobra. */
        expectedTotal: Double? = null,
        /** La sesión de invitado con la que se apartaron estos lugares ([HoldResult.sesion]). */
        sesionDelApartado: String? = null,
    ): CreatedOrder {
        val body = JSONObject()
            .put("eventId", eventId)
            .put("buyerName", buyerName.trim())
            .put("buyerEmail", buyerEmail.trim())
            .put("paymentMethod", paymentMethod)
            .put("holdIds", JSONArray(holdIds))
        if (!offerId.isNullOrBlank()) body.put("offerId", offerId)
        // Lo que no se indica es boleto general; el servidor valida zona, máximo y «con un general».
        if (buyerTypes.isNotEmpty()) body.put("buyerTypes", buyerTypesJson(buyerTypes))
        if (!buyerPhone.isNullOrBlank()) body.put("buyerPhone", buyerPhone.trim())
        if (!promotionCode.isNullOrBlank()) body.put("promotionCode", promotionCode.trim())
        if (expectedTotal != null && expectedTotal > 0.0) body.put("expectedTotal", expectedTotal)
        if (paymentMethod == "CARD" && installments != null && installments > 1) {
            body.put("installments", installments)
        }
        // Una llave por intento, no por toque: tras una falla de señal a medio cobro, el reintento devuelve la orden ya creada
        // en vez de crear (y cobrar) otra. Cambia solo si cambia lo que se compra (lugares, método, cupón, tipos o correo).
        val llave = llaveDePedido(
            huellaDePedido(eventId, holdIds, paymentMethod, installments, promotionCode, buyerTypes, buyerEmail),
        )
        // La sesión de invitado con la que se apartaron los lugares prueba que son de quien compra (y retoma su compra en curso).
        val raw = pedirConSuApartado(
            conCuenta = session.isLoggedIn(),
            sesionDelApartado = sesionDelApartado,
            tocarCuenta = { api.get("auth/me") },
            sesionVigente = { runCatching { session.ensureGuestSession(api) }.getOrNull() },
        ) { sesion ->
            api.post("orders", body, auth = session.isLoggedIn(), idempotencyKey = llave, sessionId = sesion)
        }
        val o = JSONObject(raw)
        val action = o.optJSONObject("paymentAction")
        val meta = action?.optJSONObject("metadata")
        return CreatedOrder(
            publicId = o.getString("publicId"),
            accessToken = o.optStringOrNull("accessToken"),
            totalAmount = o.optStringOrNull("totalAmount"),
            paymentAction = action?.let {
                PaymentAction(
                    gateway = it.optStringOrNull("gateway"),
                    intentId = it.optStringOrNull("intentId"),
                    redirectUrl = it.optStringOrNull("redirectUrl"),
                    reference = it.optStringOrNull("reference"),
                    clabe = meta?.optStringOrNull("clabe"),
                    concept = meta?.optStringOrNull("concept"),
                    status = it.optStringOrNull("status"),
                )
            },
        )
    }

    /** Anuncios de reventa; con `eventId` solo los de ese evento (ficha del evento → «Comprar en reventa»). */
    suspend fun listResale(limit: Int = 40, eventId: String? = null): List<ResaleListing> {
        val filtro = if (eventId.isNullOrBlank()) "" else "&eventId=${java.net.URLEncoder.encode(eventId, "UTF-8")}"
        val raw = api.get("resale/listings?limit=$limit$filtro", auth = false)
        return parseResaleListings(raw)
    }

    suspend fun buyResale(listingId: String): ResaleCheckout {
        val raw = api.post("resale/listings/$listingId/buy", JSONObject())
        return parseResaleCheckout(raw)
    }

    suspend fun resaleCheckoutStatus(publicId: String): ResaleCheckout {
        val raw = api.get("resale/checkouts/$publicId")
        return parseResaleCheckout(raw, publicIdPorOmision = publicId)
    }

    suspend fun myResaleSales(): JSONArray {
        val raw = api.get("resale/mine")
        return runCatching { JSONArray(raw) }.getOrElse {
            JSONObject(raw).optJSONArray("items") ?: JSONArray()
        }
    }

    suspend fun getResaleClabe(): SellerClabe {
        val raw = api.get("resale/mine/clabe")
        val o = JSONObject(raw)
        return SellerClabe(clabe = o.optStringOrNull("clabe"))
    }

    suspend fun saveResaleClabe(clabe: String): SellerClabe {
        val raw = api.post("resale/mine/clabe", JSONObject().put("clabe", clabe.trim()))
        val o = JSONObject(raw)
        return SellerClabe(clabe = o.optStringOrNull("clabe"))
    }

    /** Quita un anuncio propio de la reventa (`POST resale/listings/:id/cancel`); el boleto vuelve a ser suyo. */
    suspend fun cancelResaleListing(listingId: String) {
        api.post("resale/listings/${java.net.URLEncoder.encode(listingId, "UTF-8")}/cancel", JSONObject())
    }

    suspend fun createResaleListing(ticketId: String, askingPrice: Double): JSONObject {
        val body = JSONObject()
            .put("ticketId", ticketId)
            .put("askingPrice", askingPrice)
        return JSONObject(api.post("resale/listings", body))
    }

    suspend fun joinWaitlist(eventId: String, email: String, offerId: String?, quantity: Int): JSONObject {
        val body = JSONObject()
            .put("eventId", eventId)
            .put("email", email.trim())
            .put("quantity", quantity)
        if (!offerId.isNullOrBlank()) body.put("offerId", offerId)
        return JSONObject(api.post("waitlist/join", body, auth = false))
    }

    suspend fun waitlistClaim(token: String): WaitlistClaim =
        parseWaitlistClaim(token, api.get("waitlist/claim/$token", auth = false))

    suspend fun convertWaitlistClaim(token: String): WaitlistClaim {
        api.post("waitlist/claim/$token/convert", JSONObject(), auth = false)
        return waitlistClaim(token)
    }

    // ── Abonos de temporada ──

    /**
     * Slug de la organización para pedir sus abonos. Primero `tenant/current` (lo que hace la web); si no responde,
     * la organización del primer evento del catálogo. null = el API respondió pero no dice cuál es; si las dos
     * llamadas fallan por red, se lanza el error (así la pantalla dice «sin señal» y no «no hay abonos»).
     */
    suspend fun slugDeOrganizacion(): String? {
        var fallo: Exception? = null
        val tenant = try {
            api.get("tenant/current", auth = false)
        } catch (e: kotlinx.coroutines.CancellationException) {
            throw e
        } catch (e: Exception) {
            fallo = e
            null
        }
        slugDeTenant(tenant)?.let { return it }
        val eventos = try {
            api.get("discovery/events?limit=1", auth = false)
        } catch (e: kotlinx.coroutines.CancellationException) {
            throw e
        } catch (e: Exception) {
            fallo = fallo ?: e
            null
        }
        slugDeEventos(eventos)?.let { return it }
        if (tenant == null && eventos == null && fallo != null) throw fallo
        return null
    }

    suspend fun abonosPublicos(orgSlug: String): CatalogoAbonos =
        parseCatalogoAbonos(api.get("season/public/${java.net.URLEncoder.encode(orgSlug, "UTF-8")}", auth = false))

    suspend fun comprarAbono(abonoId: String, cantidad: Int, metodo: String): CompraAbono {
        val body = JSONObject()
            .put("seasonPassId", abonoId)
            .put("quantity", acotarCantidadAbonos(cantidad))
            .put("paymentMethod", metodo)
        return parseCompraAbono(api.post("season/checkout", body))
    }

    suspend fun compraDeAbono(publicId: String): CompraAbono =
        parseCompraAbono(api.get("season/checkout/${java.net.URLEncoder.encode(publicId, "UTF-8")}"))

    /** Solo existe en modo demo; fuera de demo el API responde 404. */
    suspend fun simularPagoDeAbono(publicId: String) {
        api.post("season/checkout/${java.net.URLEncoder.encode(publicId, "UTF-8")}/demo-confirm", JSONObject())
    }

    suspend fun misAbonos(): List<AbonoComprado> = parseMisAbonos(api.get("season/mine"))

    suspend fun transferTicket(ticketId: String, toEmail: String, message: String?) {
        val body = JSONObject()
            .put("ticketId", ticketId)
            .put("toEmail", toEmail.trim())
        if (!message.isNullOrBlank()) body.put("message", message.trim())
        api.post("tickets/transfer", body)
    }

    suspend fun resendTickets(publicId: String, accessToken: String?) {
        val path = buildString {
            append("orders/$publicId/resend")
            if (!accessToken.isNullOrBlank()) {
                append("?accessToken=")
                append(java.net.URLEncoder.encode(accessToken, "UTF-8"))
            }
        }
        api.post(path, JSONObject())
    }

    /** PDF de boletos de la orden (mismo endpoint que la web). */
    suspend fun ticketsPdfBytes(publicId: String, accessToken: String?): ByteArray {
        val path = buildString {
            append("orders/$publicId/tickets.pdf")
            if (!accessToken.isNullOrBlank()) {
                append("?accessToken=")
                append(java.net.URLEncoder.encode(accessToken, "UTF-8"))
            }
        }
        return api.getBytes(path, auth = session.isLoggedIn() || accessToken.isNullOrBlank())
    }

    fun ticketsPdfUrl(publicId: String, accessToken: String?): String {
        val base = BuildConfig.API_BASE_URL.trimEnd('/')
        return buildString {
            append("$base/orders/$publicId/tickets.pdf")
            if (!accessToken.isNullOrBlank()) {
                append("?accessToken=")
                append(java.net.URLEncoder.encode(accessToken, "UTF-8"))
            }
        }
    }

    private fun parseQueueStatus(raw: String, fallbackEventId: String): QueueStatus {
        val o = JSONObject(raw)
        return QueueStatus(
            eventId = o.optString("eventId", fallbackEventId),
            position = if (o.has("position") && !o.isNull("position")) o.optInt("position") else null,
            ahead = o.optInt("ahead", 0),
            total = o.optInt("total", 0),
            admitted = o.optBoolean("admitted", false),
            estimatedWaitSeconds = o.optInt("estimatedWaitSeconds", 0),
            opensAt = o.optStringOrNull("opensAt"),
            pass = o.optStringOrNull("pass"),
        )
    }

    /**
     * Devuelve los lugares apartados a la venta (best-effort, como la web: si falla, el apartado caduca solo). La sesión con la que
     * se apartaron va en el cuerpo y en `x-session-id`: es la prueba de que el apartado es de esta persona.
     */
    suspend fun soltarApartados(holdIds: List<String>, sesionDelApartado: String? = null) {
        if (holdIds.isEmpty()) return
        val guest = sesionDelApartado ?: runCatching { session.ensureGuestSession(api) }.getOrNull()
        for (id in holdIds) {
            runCatching {
                api.delete(
                    "inventory/holds/${java.net.URLEncoder.encode(id, "UTF-8")}",
                    JSONObject().apply { if (guest != null) put("sessionId", guest) },
                    auth = session.isLoggedIn(),
                    reintentar503 = false,
                    sessionId = guest,
                )
            }
        }
    }

    /** Alarga el MISMO apartado propio y devuelve los segundos que le quedan (404 = API anterior). */
    suspend fun renovarApartado(holdIds: List<String>, sesionDelApartado: String?): Int {
        val raw = api.post(
            "inventory/holds/renew",
            JSONObject().put("holdIds", JSONArray(holdIds)),
            auth = session.isLoggedIn(),
            sessionId = sesionDelApartado,
        )
        val o = JSONObject(raw)
        if (!o.has("ttlSeconds")) throw ApiException(0, "El servidor no dijo cuánto queda.")
        return o.getInt("ttlSeconds")
    }

    /** Segundos que le quedan al apartado propio, según el servidor (404 = API anterior). */
    suspend fun segundosDelApartado(holdIds: List<String>, sesionDelApartado: String?): Int {
        val ids = java.net.URLEncoder.encode(holdIds.joinToString(","), "UTF-8")
        val raw = api.get("inventory/holds/status?ids=$ids", auth = session.isLoggedIn(), sessionId = sesionDelApartado)
        val o = JSONObject(raw)
        if (!o.has("ttlSeconds")) throw ApiException(0, "El servidor no dijo cuánto queda.")
        return o.getInt("ttlSeconds")
    }

    private fun parseHold(raw: String): HoldResult {
        val o = JSONObject(raw)
        val holds = o.optJSONArray("holds")
        val holdIds = when {
            holds != null -> (0 until holds.length()).map { holds.getJSONObject(it).getString("id") }
            o.has("holdIds") -> {
                val a = o.getJSONArray("holdIds")
                (0 until a.length()).map { a.getString(it) }
            }
            o.has("id") -> listOf(o.getString("id"))
            else -> emptyList()
        }
        val seats = o.optJSONArray("seats")
        val labels = if (seats == null) emptyList()
        else (0 until seats.length()).map { i ->
            val s = seats.getJSONObject(i)
            // «Sección · Fila A · Asiento 3» antes que la etiqueta corta del servidor («106 · A · 3»).
            listOfNotNull(
                s.optStringOrNull("section"),
                s.optStringOrNull("row")?.let { "Fila $it" },
                s.optStringOrNull("seatNumber")?.let { "Asiento $it" },
            ).joinToString(" · ").ifBlank { s.optStringOrNull("label") ?: "Lugar ${i + 1}" }
        }
        return HoldResult(
            holdIds = holdIds,
            expiresAt = o.optStringOrNull("expiresAt"),
            seatLabels = labels,
            together = if (o.has("together") && !o.isNull("together")) o.optBoolean("together") else null,
        )
    }

    /** Taquillas con horario y eventos próximos, agrupadas por ciudad. */
    suspend fun pointsOfSale(): List<CiudadPuntos> =
        parsePuntosVenta(api.get("discovery/points-of-sale", auth = false))
}


/** Un número que el API manda como número o como texto («12.50»); null si falta, es null o no es un número. */
fun numeroOpcional(o: JSONObject, clave: String): Double? {
    if (!o.has(clave) || o.isNull(clave)) return null
    val d = o.optDouble(clave, Double.NaN)
    return d.takeIf { !it.isNaN() && !it.isInfinite() }
}

/**
 * La respuesta de comprar en reventa o de consultar su pago. El pago llega en `paymentAction` o en `payment` (el iPhone acepta
 * los dos); `fee` y `amount` los pone el API y se muestran tal cual.
 */
fun parseResaleCheckout(raw: String, publicIdPorOmision: String? = null): ResaleCheckout {
    val o = JSONObject(raw)
    val action = o.optJSONObject("paymentAction") ?: o.optJSONObject("payment")
    return ResaleCheckout(
        publicId = if (publicIdPorOmision != null) o.optString("publicId", publicIdPorOmision) else o.optString("publicId", o.optString("id")),
        status = o.optString("status", "PENDING"),
        redirectUrl = action?.optStringOrNull("redirectUrl"),
        reference = action?.optStringOrNull("reference"),
        fee = numeroOpcional(o, "fee"),
        amount = numeroOpcional(o, "amount"),
    )
}

/**
 * `GET resale/listings`: el API manda un arreglo pelón (`[]`); antes `JSONObject(raw)` tronaba
 * y la reventa siempre decía «No se pudo cargar». También se acepta `{items}` y `{listings}`.
 */
fun parseResaleListings(raw: String): List<ResaleListing> {
    val texto = raw.trim()
    val arr = if (texto.startsWith("[")) {
        JSONArray(texto)
    } else {
        val root = JSONObject(texto)
        when {
            root.has("items") -> root.getJSONArray("items")
            root.has("listings") -> root.getJSONArray("listings")
            else -> JSONArray()
        }
    }
    return (0 until arr.length()).map { i ->
        val o = arr.getJSONObject(i)
        val event = o.optJSONObject("event")
        val ticket = o.optJSONObject("ticket")
        ResaleListing(
            id = o.getString("id"),
            askingPrice = o.optDouble("askingPrice", 0.0),
            currency = o.optString("currency", "MXN"),
            eventTitle = event?.optStringOrNull("title") ?: o.optStringOrNull("eventTitle"),
            seatLabel = listOfNotNull(
                ticket?.optStringOrNull("section"),
                ticket?.optStringOrNull("row")?.let { "Fila $it" },
                ticket?.optStringOrNull("seatNumber")?.let { "Asiento $it" },
            ).joinToString(" · ").ifBlank { o.optStringOrNull("seatLabel") },
            status = o.optStringOrNull("status"),
            eventId = ticket?.optStringOrNull("eventId") ?: o.optStringOrNull("eventId"),
            fee = numeroOpcional(o, "fee"),
            precioOriginal = o.optJSONObject("priceComparison")?.let { numeroOpcional(it, "originalPrice") },
            eventoInicio = (event ?: ticket?.optJSONObject("event"))?.optStringOrNull("startsAt"),
            eventoZona = (event ?: ticket?.optJSONObject("event"))?.optStringOrNull("timezone"),
        )
    }
}

/** Una venta propia de `GET resale/mine`, lista para pintar como tarjeta de boleto. */
data class VentaReventa(
    val id: String,
    /** Estado crudo del anuncio (ACTIVE, SOLD…); la pantalla lo dice en español con `etiquetaAnuncio`. */
    val estado: String,
    val estadoPago: String?,
    /** Lo que cuesta el boleto en reventa, o lo depositado cuando ya se vendió. */
    val precio: Double,
    val eventoTitulo: String?,
    val eventoSlug: String?,
    val eventoInicio: String?,
    val lugar: String?,
    /** Lo que pidió quien vende (`askingPrice`); `precio` es lo depositado cuando ya se vendió. */
    val precioPedido: Double? = null,
    /** Lo que recibe quien vende (`payout.amount`), si ya hay depósito. */
    val neto: Double? = null,
    /** `event.timezone` (IANA); null = Ciudad de México. */
    val eventoZona: String? = null,
)

/** `GET resale/mine`: arreglo pelón de anuncios con `event`, `seat` y `payout`. */
fun parseVentasReventa(arr: JSONArray?): List<VentaReventa> {
    if (arr == null) return emptyList()
    return (0 until arr.length()).mapNotNull { i ->
        val o = arr.optJSONObject(i) ?: return@mapNotNull null
        val id = o.optStringOrNull("id") ?: return@mapNotNull null
        val payout = o.optJSONObject("payout")
        val evento = o.optJSONObject("event")
        val precio = when {
            payout != null && payout.has("amount") -> payout.optDouble("amount", 0.0)
            o.has("askingPrice") -> o.optDouble("askingPrice", 0.0)
            else -> o.optDouble("sellerPayout", 0.0)
        }
        VentaReventa(
            id = id,
            estado = o.optString("status", ""),
            estadoPago = payout?.optStringOrNull("status") ?: o.optStringOrNull("payoutStatus"),
            precio = if (precio.isNaN()) 0.0 else precio,
            eventoTitulo = evento?.optStringOrNull("title") ?: o.optStringOrNull("eventTitle"),
            eventoSlug = evento?.optStringOrNull("slug"),
            eventoInicio = evento?.optStringOrNull("startsAt"),
            lugar = o.optStringOrNull("seat"),
            precioPedido = if (o.has("askingPrice")) o.optDouble("askingPrice").takeIf { !it.isNaN() } else null,
            neto = payout?.let { numeroOpcional(it, "amount") },
            eventoZona = evento?.optStringOrNull("timezone"),
        )
    }
}
