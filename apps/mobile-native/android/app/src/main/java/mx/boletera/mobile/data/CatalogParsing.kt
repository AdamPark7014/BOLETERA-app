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
        ageSummary = policies?.optStringOrNull("ageSummary"),
        eventMinAge = policies?.optIntOrNull("minAge"),
        supportWhatsapp = o.optStringOrNull("supportWhatsapp"),
        boxOfficeHours = venue?.optStringOrNull("boxOfficeHours"),
        artists = parseArtistRefs(o.optJSONArray("artists")),
        buyerTypes = parseBuyerTypes(o.optJSONArray("buyerTypes")),
        category = o.optStringOrNull("category"),
        genre = o.optStringOrNull("genre"),
        salesStartAt = o.optStringOrNull("salesStartAt"),
        allowResale = o.optBoolean("allowResale", true),
    )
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
)
