package mx.boletera.mobile.data

import org.json.JSONObject

/**
 * `GET discovery/events` (lista) y `GET discovery/events/{slug}` (ficha) comparten forma.
 * Vive aparte de [BuyerApi] para poder probarlo en la JVM sin red.
 */
internal fun parseCatalogEvent(o: JSONObject): CatalogEvent {
    val venue = o.optJSONObject("venue")
    val offersArr = o.optJSONArray("offers")
    val offers = if (offersArr == null) emptyList()
    else (0 until offersArr.length()).map { i -> parseOfferCard(offersArr.getJSONObject(i)) }
    val policies = o.optJSONObject("policies")
    return CatalogEvent(
        id = o.getString("id"),
        slug = o.optString("slug", o.getString("id")),
        title = o.getString("title"),
        startsAt = o.optStringOrNull("startsAt"),
        venueName = venue?.optStringOrNull("name"),
        city = venue?.optStringOrNull("city"),
        image = o.optStringOrNull("image") ?: o.optStringOrNull("bannerImage"),
        minPriceAllIn = o.optDouble("minPriceAllIn", 0.0),
        currency = o.optString("currency", "MXN"),
        offers = offers,
        venueAddress = venue?.optStringOrNull("address"),
        venueSlug = venue?.optStringOrNull("slug"),
        venueId = venue?.optStringOrNull("id"),
        ageSummary = policies?.optStringOrNull("ageSummary"),
        eventMinAge = policies?.optIntOrNull("minAge"),
        condicionesDeReembolso = policies?.optStringOrNull("refundTerms")?.trim()?.ifEmpty { null },
        supportWhatsapp = o.optStringOrNull("supportWhatsapp"),
        boxOfficeHours = venue?.optStringOrNull("boxOfficeHours"),
        artists = parseArtistRefs(o.optJSONArray("artists")),
        buyerTypes = parseBuyerTypes(o.optJSONArray("buyerTypes")),
        category = o.optStringOrNull("category"),
        genre = o.optStringOrNull("genre"),
        salesStartAt = o.optStringOrNull("salesStartAt"),
        allowResale = o.optBoolean("allowResale", true),
        venueLat = venue?.optDoubleOrNull("latitude"),
        venueLng = venue?.optDoubleOrNull("longitude"),
        fechas = parseFechas(o.optJSONArray("dates")),
        seriesId = o.optJSONObject("series")?.optStringOrNull("id"),
        seriesDateCount = o.optJSONObject("series")?.optIntOrNull("dateCount"),
        arte = parseArteEvento(o.optJSONObject("artwork")),
        timezone = o.optStringOrNull("timezone") ?: venue?.optStringOrNull("timezone"),
    )
}

/**
 * Un evento con varias fechas sale una sola vez, en el lugar de su primera fecha y con cuántas
 * tiene. Si la primera se agotó, se enseña la siguiente con boletos. Igual que `onePerEvent` de la web.
 */
internal fun unoPorEvento(eventos: List<CatalogEvent>): List<CatalogEvent> {
    fun agotado(e: CatalogEvent) = e.offers.isNotEmpty() && e.offers.all { it.agotada }
    val lugar = HashMap<String, Int>()
    val cuantas = HashMap<String, Int>()
    val salida = ArrayList<CatalogEvent>()
    for (e in eventos) {
        val id = e.seriesId
        if (id == null) {
            salida.add(e)
            continue
        }
        cuantas[id] = (cuantas[id] ?: 0) + 1
        val en = lugar[id]
        if (en == null) {
            lugar[id] = salida.size
            salida.add(e)
        } else if (agotado(salida[en]) && !agotado(e)) {
            salida[en] = e
        }
    }
    return salida.map { e ->
        val id = e.seriesId ?: return@map e
        e.copy(fechasTotal = maxOf(e.seriesDateCount ?: 0, cuantas[id] ?: 1))
    }
}

internal fun parseFechas(arr: org.json.JSONArray?): List<FechaEvento> =
    if (arr == null) emptyList()
    else (0 until arr.length()).map { i ->
        val f = arr.getJSONObject(i)
        val recinto = f.optJSONObject("venue")
        FechaEvento(
            id = f.getString("id"),
            slug = f.optString("slug", f.getString("id")),
            inicio = f.optStringOrNull("startsAt"),
            recinto = recinto?.optStringOrNull("name"),
            ciudad = recinto?.optStringOrNull("city"),
            marca = f.optStringOrNull("mark"),
            agotada = f.optBoolean("soldOut", false),
            timezone = f.optStringOrNull("timezone") ?: recinto?.optStringOrNull("timezone"),
        )
    }

/** Número o null: un `null` de JSON no se vuelve 0 ni NaN. */
internal fun JSONObject.optDoubleOrNull(key: String): Double? {
    if (!has(key) || isNull(key)) return null
    val v = optDouble(key)
    return if (v.isNaN()) null else v
}

internal fun parseOfferCard(of: JSONObject): OfferCard = OfferCard(
    id = of.getString("id"),
    name = of.optString("name").ifBlank { of.optString("zone") },
    zone = of.optStringOrNull("zone"),
    basePrice = of.optDouble("basePrice", 0.0),
    allInPrice = of.optDouble("allInPrice", of.optDouble("basePrice", 0.0)),
    remainingQuantity = if (of.has("remainingQuantity") && !of.isNull("remainingQuantity"))
        of.optInt("remainingQuantity") else null,
    isAvailable = of.optBoolean("isAvailable", true),
    minAge = of.optIntOrNull("minAge"),
    buyerTypePrices = parseBuyerTypePrices(of.optJSONArray("buyerTypePrices")),
    desglose = of.optJSONObject("priceBreakdown")?.let { b ->
        val total = b.optDoubleOrNull("total") ?: return@let null
        DesgloseOferta(
            base = b.optDoubleOrNull("base") ?: 0.0,
            fees = b.optDoubleOrNull("fees") ?: 0.0,
            taxes = b.optDoubleOrNull("taxes") ?: 0.0,
            total = total,
        )
    },
    maxPerOrder = of.optIntOrNull("maxPerOrder")?.takeIf { it > 0 },
    minPerOrder = of.optIntOrNull("minPerOrder")?.takeIf { it > 0 },
)
