package mx.boletera.mobile.data

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class BuyerTypesTest {

    private val fichaConTipos = """
        {"id":"ev1","slug":"gran-concierto","title":"Gran concierto","startsAt":"2026-12-12T21:00:00.000Z",
         "venue":{"name":"Auditorio","city":"Puebla"},"minPriceAllIn":360,
         "artists":[
           {"name":"Banda Uno","slug":"banda-uno","image":"https://img.test/uno.jpg","genre":"Rock","role":"HEADLINER"},
           {"name":"Dúo Dos","slug":"duo-dos","image":null,"genre":null,"role":"SUPPORT"}
         ],
         "buyerTypes":[
           {"id":"bt-nino","name":"Niño","discountPercent":50,"offerIds":[],"maxPerOrder":null,
            "requiresGeneral":true,"doorNote":null},
           {"id":"bt-inapam","name":"INAPAM","discountPercent":30,"offerIds":["of-platea"],"maxPerOrder":2,
            "requiresGeneral":false,"doorNote":"Credencial INAPAM vigente"}
         ],
         "offers":[
           {"id":"of-platea","name":"Platea","zone":"Platea","basePrice":600,"allInPrice":720,
            "remainingQuantity":10,"isAvailable":true,
            "buyerTypePrices":[
              {"buyerTypeId":"bt-nino","name":"Niño","discountPercent":50,"allInPrice":360},
              {"buyerTypeId":"bt-inapam","name":"INAPAM","discountPercent":30,"allInPrice":504}
            ]},
           {"id":"of-gen","name":"General","zone":null,"basePrice":300,"allInPrice":360,"isAvailable":true,
            "buyerTypePrices":[{"buyerTypeId":"bt-nino","name":"Niño","discountPercent":50,"allInPrice":180}]},
           {"id":"of-vip","name":"VIP","zone":"VIP","basePrice":900,"allInPrice":1080,"isAvailable":true}
         ]}
    """.trimIndent()

    private val nino = BuyerType("bt-nino", "Niño", 50, emptyList(), null, true, null)
    private val inapam = BuyerType("bt-inapam", "INAPAM", 30, listOf("of-platea"), 2, false, "Credencial INAPAM vigente")
    private val tipos = listOf(nino, inapam)

    /* ── Parseo de la ficha ── */

    @Test
    fun fichaTraeArtistasEnElOrdenDelCartel() {
        val ev = parseCatalogEvent(JSONObject(fichaConTipos))
        assertEquals(listOf("Banda Uno", "Dúo Dos"), ev.artists.map { it.name })
        assertEquals("banda-uno", ev.artists[0].slug)
        assertEquals("HEADLINER", ev.artists[0].role)
        assertEquals("Rock", ev.artists[0].genre)
        assertEquals("https://img.test/uno.jpg", ev.artists[0].image)
        // null del API es null, no el texto "null".
        assertNull(ev.artists[1].image)
        assertNull(ev.artists[1].genre)
        assertEquals("SUPPORT", ev.artists[1].role)
    }

    @Test
    fun fichaTraeTiposDeCompradorConSusReglas() {
        val ev = parseCatalogEvent(JSONObject(fichaConTipos))
        assertEquals(2, ev.buyerTypes.size)
        val n = ev.buyerTypes[0]
        assertEquals("bt-nino", n.id)
        assertEquals("Niño", n.name)
        assertEquals(50, n.discountPercent)
        assertTrue(n.offerIds.isEmpty())
        assertNull(n.maxPerOrder)
        assertTrue(n.requiresGeneral)
        assertNull(n.doorNote)
        val i = ev.buyerTypes[1]
        assertEquals(listOf("of-platea"), i.offerIds)
        assertEquals(2, i.maxPerOrder)
        assertFalse(i.requiresGeneral)
        assertEquals("Credencial INAPAM vigente", i.doorNote)
    }

    @Test
    fun cadaZonaTraeSusPreciosPorTipo() {
        val ev = parseCatalogEvent(JSONObject(fichaConTipos))
        val platea = ev.offers.first { it.id == "of-platea" }
        assertEquals(listOf("Niño", "INAPAM"), platea.buyerTypePrices.map { it.name })
        assertEquals("bt-inapam", platea.buyerTypePrices[1].buyerTypeId)
        assertEquals(30, platea.buyerTypePrices[1].discountPercent)
        assertEquals(504.0, platea.buyerTypePrices[1].allInPrice, 0.001)
        assertEquals(1, ev.offers.first { it.id == "of-gen" }.buyerTypePrices.size)
        // Una zona sin el campo (API viejo) no truena: solo no hay precios por tipo.
        assertTrue(ev.offers.first { it.id == "of-vip" }.buyerTypePrices.isEmpty())
    }

    @Test
    fun fichaSinArtistasNiTiposSigueFuncionando() {
        val ev = parseCatalogEvent(
            JSONObject("""{"id":"e","slug":"s","title":"Solo general","offers":[{"id":"o","name":"General","basePrice":100}]}"""),
        )
        assertTrue(ev.artists.isEmpty())
        assertTrue(ev.buyerTypes.isEmpty())
        assertTrue(ev.offers.single().buyerTypePrices.isEmpty())
        assertEquals(100.0, ev.offers.single().allInPrice, 0.001)
    }

    @Test
    fun entradasMalformadasSeSaltanSinRomperLaFicha() {
        val ev = parseCatalogEvent(
            JSONObject(
                """{"id":"e","slug":"s","title":"T",
                    "artists":[{"name":"Sin slug"},{"slug":"sin-nombre"},{"name":"Bien","slug":"bien"}],
                    "buyerTypes":[{"name":"Sin id"},{"id":"ok","name":"Ok","discountPercent":10}]}""",
            ),
        )
        assertEquals(listOf("Bien"), ev.artists.map { it.name })
        assertEquals(listOf("ok"), ev.buyerTypes.map { it.id })
    }

    /* ── Tipos aplicables y precios ── */

    @Test
    fun tipoSinZonasAplicaATodasYConZonasSoloAEsas() {
        assertTrue(nino.appliesTo("lo-que-sea"))
        assertTrue(inapam.appliesTo("of-platea"))
        assertFalse(inapam.appliesTo("of-gen"))
    }

    @Test
    fun tiposParaZonaFiltraYTraeElPrecioDeLaFicha() {
        val ev = parseCatalogEvent(JSONObject(fichaConTipos))
        val platea = tiposParaZona(ev, ev.offers.first { it.id == "of-platea" })
        assertEquals(listOf("Niño", "INAPAM"), platea.map { it.type.name })
        assertEquals(504.0, platea[1].allInPrice!!, 0.001)
        val general = tiposParaZona(ev, ev.offers.first { it.id == "of-gen" })
        assertEquals(listOf("Niño"), general.map { it.type.name })
        assertEquals(180.0, general[0].allInPrice!!, 0.001)
        assertEquals(listOf("Niño"), tiposParaZona(ev, ev.offers.first { it.id == "of-vip" }).map { it.type.name })
        // Sin precio anunciado para la zona el tipo se puede elegir igual (el total lo da el servidor).
        assertNull(tiposParaZona(ev, ev.offers.first { it.id == "of-vip" })[0].allInPrice)
    }

    @Test
    fun resumenDePreciosPorTipoSeLeeEnUnaLinea() {
        val ev = parseCatalogEvent(JSONObject(fichaConTipos))
        val prices = ev.offers.first { it.id == "of-platea" }.buyerTypePrices
        assertEquals(
            "Niño \$360 · INAPAM \$504",
            resumenPreciosPorTipo(prices) { "\$" + it.toInt() },
        )
        assertEquals("", resumenPreciosPorTipo(emptyList()) { it.toString() })
    }

    /* ── Reglas antes de enviar ── */

    @Test
    fun sinTiposElegidosNoHayAviso() {
        assertNull(validarTipos(3, tipos, emptyMap()))
        assertNull(validarTipos(3, tipos, mapOf("bt-nino" to 0)))
    }

    @Test
    fun ninoNecesitaAlMenosUnGeneral() {
        assertEquals(
            "«Niño» necesita al menos un boleto general en la misma compra.",
            validarTipos(3, tipos, mapOf("bt-nino" to 3)),
        )
        assertNull(validarTipos(3, tipos, mapOf("bt-nino" to 2)))
        // INAPAM no pide general: puede ir completo.
        assertNull(validarTipos(2, tipos, mapOf("bt-inapam" to 2)))
    }

    @Test
    fun maximoPorCompraSeAvisaEnSingularYPlural() {
        assertEquals(
            "«INAPAM»: máximo 2 boletos por compra.",
            validarTipos(5, tipos, mapOf("bt-inapam" to 3)),
        )
        val unico = inapam.copy(maxPerOrder = 1)
        assertEquals(
            "«INAPAM»: máximo 1 boleto por compra.",
            validarTipos(5, listOf(unico), mapOf("bt-inapam" to 2)),
        )
    }

    @Test
    fun noPuedeHaberMasConDescuentoQueApartados() {
        assertEquals(
            "Elegiste 4 boletos con descuento pero apartaste 3.",
            validarTipos(3, tipos, mapOf("bt-nino" to 2, "bt-inapam" to 2)),
        )
    }

    @Test
    fun tipoQueYaNoExisteSeAvisa() {
        assertNotNull(validarTipos(3, tipos, mapOf("bt-fantasma" to 1)))
    }

    @Test
    fun maximoParaTipoRespetaApartadoOtrosTiposYTopeDelTipo() {
        assertEquals(4, maximoParaTipo(4, nino, emptyMap()))
        assertEquals(3, maximoParaTipo(4, nino, mapOf("bt-inapam" to 1)))
        // Lo ya elegido de este mismo tipo no se resta de su propio tope.
        assertEquals(4, maximoParaTipo(4, nino, mapOf("bt-nino" to 2)))
        assertEquals(2, maximoParaTipo(6, inapam, emptyMap()))
        assertEquals(1, maximoParaTipo(2, inapam, mapOf("bt-nino" to 1)))
        assertEquals(0, maximoParaTipo(1, inapam, mapOf("bt-nino" to 1)))
    }

    /* ── Cuerpo de la cotización y de la orden ── */

    @Test
    fun partidasDeTiposSoloLasMayoresQueCeroYEnOrdenEstable() {
        val lineas = buyerTypeLines("of-platea", mapOf("bt-nino" to 1, "bt-inapam" to 2, "bt-otro" to 0))
        assertEquals(
            listOf(BuyerTypeLine("bt-inapam", "of-platea", 2), BuyerTypeLine("bt-nino", "of-platea", 1)),
            lineas,
        )
        assertTrue(buyerTypeLines(null, mapOf("bt-nino" to 1)).isEmpty())
        assertTrue(buyerTypeLines("of-platea", emptyMap()).isEmpty())
    }

    @Test
    fun cotizacionMandaLosApartadosSoloSiLosHay() {
        fun partida(body: JSONObject) = body.getJSONArray("items").getJSONObject(0)
        val con = partida(cartQuoteBody("ev1", "of-gen", 2, emptyMap(), holdIds = listOf("h1", "h2")))
        assertEquals(listOf("h1", "h2"), (0 until 2).map { con.getJSONArray("holdIds").getString(it) })
        assertFalse(partida(cartQuoteBody("ev1", "of-gen", 2, emptyMap())).has("holdIds"))
    }

    @Test
    fun cotizacionSinTiposNoMandaBuyerTypes() {
        val body = cartQuoteBody("ev1", "of-gen", 2, emptyMap())
        assertEquals("ev1", body.getString("eventId"))
        val item = body.getJSONArray("items").getJSONObject(0)
        assertEquals("of-gen", item.getString("offerId"))
        assertEquals(2, item.getInt("quantity"))
        assertFalse(body.has("buyerTypes"))
    }

    @Test
    fun cotizacionYOrdenMandanBuyerTypesConLosTresCampos() {
        val body = cartQuoteBody("ev1", "of-platea", 3, mapOf("bt-nino" to 1))
        val t = body.getJSONArray("buyerTypes")
        assertEquals(1, t.length())
        assertEquals("bt-nino", t.getJSONObject(0).getString("buyerTypeId"))
        assertEquals("of-platea", t.getJSONObject(0).getString("offerId"))
        assertEquals(1, t.getJSONObject(0).getInt("quantity"))

        val orden = buyerTypesJson(buyerTypeLines("of-platea", mapOf("bt-nino" to 1, "bt-inapam" to 2)))
        assertEquals(2, orden.length())
        assertEquals("bt-inapam", orden.getJSONObject(0).getString("buyerTypeId"))
        assertEquals(2, orden.getJSONObject(0).getInt("quantity"))
    }

    /* ── Respuesta de calculate-cart ── */

    @Test
    fun cotizacionDelServidorTraePartidasPorTipo() {
        val raw = """
            {"subtotal":"1050.00","fees":"157.50","taxes":"168.00","total":"1800.00","discount":"375.00",
             "lines":[{"offerId":"of-platea","quantity":3,"total":1800,"subtotal":1050,"fees":157.5,
               "slots":[
                 {"buyerTypeId":null,"buyerTypeName":null,"discountPercent":0,"quantity":2,
                  "unitTotal":720,"subtotal":1200,"fees":180,"taxes":192,"total":1440},
                 {"buyerTypeId":"bt-nino","buyerTypeName":"Niño","discountPercent":50,"quantity":1,
                  "unitTotal":360.0,"subtotal":300,"fees":45,"taxes":48,"total":"360.00"}
               ]}]}
        """.trimIndent()
        val q = parseCartQuote(raw)
        // Los importes de arriba llegan como texto; los de las líneas, como número.
        assertEquals(1800.0, q.total, 0.001)
        assertEquals(1050.0, q.subtotal, 0.001)
        assertEquals(375.0, q.discount, 0.001)
        val linea = q.lines.single()
        assertEquals("of-platea", linea.offerId)
        assertEquals(3, linea.quantity)
        assertEquals(2, linea.slots.size)
        val general = linea.slots[0]
        assertNull(general.buyerTypeId)
        assertNull(general.buyerTypeName)
        assertEquals(720.0, general.unitTotal, 0.001)
        val ninoSlot = linea.slots[1]
        assertEquals("bt-nino", ninoSlot.buyerTypeId)
        assertEquals("Niño", ninoSlot.buyerTypeName)
        assertEquals(50, ninoSlot.discountPercent)
        assertEquals(360.0, ninoSlot.total, 0.001)
        assertEquals(listOf("bt-nino"), q.partidasConTipo.map { it.buyerTypeId })
    }

    @Test
    fun cotizacionTraeElTotalDeCadaFormaDePago() {
        val q = parseCartQuote(
            """{"total":"558.00","lines":[],"methodTotals":{"CARD":"600.00","SPEI":"530.10","OXXO":"558.00"},"methodSavings":{"SPEI":"27.90"}}""",
        )
        assertEquals(530.10, q.methodTotals.getValue("SPEI"), 0.001)
        // El ahorro es el del servidor (contra tarjeta de contado), no la resta con una tarjeta a meses.
        assertEquals(27.90, q.ahorroCon("SPEI")!!, 0.001)
        assertNull(q.ahorroCon("OXXO"))
        assertNull(q.ahorroCon("CARD"))
    }

    @Test
    fun cotizacionSinPreciosDistintosNoMuestraTotalesPorForma() {
        val q = parseCartQuote("""{"total":"558.00","lines":[]}""")
        assertTrue(q.methodTotals.isEmpty())
        assertNull(q.ahorroCon("SPEI"))
    }

    @Test
    fun cotizacionVaciaNoTruena() {
        val q = parseCartQuote("""{"subtotal":"0","fees":"0","taxes":"0","total":"0","discount":"0","lines":[]}""")
        assertEquals(0.0, q.total, 0.001)
        assertTrue(q.lines.isEmpty())
        assertTrue(q.partidasConTipo.isEmpty())
    }
}
