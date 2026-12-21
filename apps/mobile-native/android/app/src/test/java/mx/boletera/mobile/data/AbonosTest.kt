package mx.boletera.mobile.data

import org.json.JSONArray
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Formas de respuesta copiadas de season-buyer.controller.ts y season-checkout.service.ts (API de abonos). */
class AbonosTest {

    private val publico = """
        {"organization":{"name":"Demo Boletera"},
         "passes":[
          {"id":"p1","slug":"temporada-2027-demo","name":"Abono Temporada 2027","description":"Un lugar fijo para toda la temporada.",
           "seasonLabel":"2027","startsAt":"2026-12-14T18:00:00.000Z","endsAt":"2027-01-10T18:00:00.000Z","price":"4800","currency":"MXN",
           "benefits":["Acceso preferente",{"name":"Estacionamiento"},{"x":1},"  "],
           "venue":{"name":"Arena Ciudad de México","city":"Ciudad de México"},"soldOut":false,"eventCount":3,
           "events":[{"slug":"noche-indie-cdmx","title":"Noche Indie CDMX","startsAt":"2026-12-15T02:00:00.000Z","image":"/demo/portadas/noche-indie.jpg"},
                     {"slug":"ballet-gdl","title":"Ballet Contemporáneo","startsAt":"2026-12-16T02:00:00.000Z","image":null}]},
          {"id":"p2","slug":"abono-temporada-2027","name":"Abono Temporada 2027","description":null,
           "seasonLabel":"2027","startsAt":"2027-01-10T00:00:00.000Z","endsAt":"2027-06-30T00:00:00.000Z","price":"3499","currency":"MXN",
           "benefits":[],"venue":null,"soldOut":true,"eventCount":0,"events":[]}
         ]}
    """.trimIndent()

    @Test
    fun catalogoLeeLosAbonosDeLaOrganizacion() {
        val c = parseCatalogoAbonos(publico)
        assertEquals("Demo Boletera", c.organizacion)
        assertEquals(2, c.abonos.size)
        val a = c.abonos[0]
        assertEquals("p1", a.id)
        assertEquals("Abono Temporada 2027", a.nombre)
        assertEquals("2027", a.temporada)
        // El precio llega como texto decimal.
        assertEquals(4800.0, a.precio, 0.0)
        assertEquals("MXN", a.moneda)
        assertFalse(a.agotado)
        assertEquals(3, a.numEventos)
        assertEquals(2, a.eventos.size)
        assertEquals("noche-indie-cdmx", a.eventos[0].slug)
        assertNull(a.eventos[1].imagen)
        // «Arena Ciudad de México» ya dice la ciudad: no se repite.
        assertEquals("Arena Ciudad de México", a.sede)
        assertTrue(c.abonos[1].agotado)
        assertNull(c.abonos[1].sede)
        assertNull(c.abonos[1].descripcion)
    }

    @Test
    fun beneficiosAceptanTextoYObjetoYTiranLoDemas() {
        val a = parseCatalogoAbonos(publico).abonos[0]
        assertEquals(listOf("Acceso preferente", "Estacionamiento"), a.beneficios)
        assertEquals(emptyList<String>(), etiquetasDeBeneficios(null))
        assertEquals(listOf("a"), etiquetasDeBeneficios(JSONArray("""["a", 5, null]""")))
    }

    @Test
    fun sinAbonosNoTruena() {
        assertEquals(emptyList<Abono>(), parseCatalogoAbonos("""{"organization":{"name":"X"},"passes":[]}""").abonos)
        assertEquals(emptyList<Abono>(), parseCatalogoAbonos("""{}""").abonos)
    }

    @Test
    fun alAbrirQuedaElegidoElPrimeroQueSePuedeComprar() {
        val l = parseCatalogoAbonos(publico).abonos
        assertEquals("p1", abonoInicial(l)?.id)
        // El primero agotado se salta, igual que en la web.
        assertEquals("p1", abonoInicial(listOf(l[1], l[0]))?.id)
        assertNull(abonoInicial(listOf(l[1])))
        assertNull(abonoInicial(emptyList()))
    }

    @Test
    fun laCantidadSeAcotaDeUnoADiez() {
        assertEquals(1, acotarCantidadAbonos(0))
        assertEquals(1, acotarCantidadAbonos(-4))
        assertEquals(5, acotarCantidadAbonos(5))
        assertEquals(10, acotarCantidadAbonos(11))
        assertEquals(1, ABONOS_CANTIDAD_MIN)
        assertEquals(10, ABONOS_CANTIDAD_MAX)
    }

    @Test
    fun elTotalEsPrecioPorCantidadAcotada() {
        assertEquals(14400.0, totalDeAbonos(4800.0, 3), 0.0)
        assertEquals(4800.0, totalDeAbonos(4800.0, 0), 0.0)
        assertEquals(48000.0, totalDeAbonos(4800.0, 99), 0.0)
        assertEquals(3499.0 * 2, totalDeAbonos(3499.0, 2), 0.0)
    }

    @Test
    fun losMetodosSonLosEncendidosQueAceptanLosAbonos() {
        val todos = listOf("CARD", "SPEI", "OXXO")
        assertEquals(todos, metodosDeAbono(null))
        assertEquals(todos, metodosDeAbono(emptyList()))
        assertEquals(todos, metodosDeAbono(listOf("OXXO", "SPEI", "CARD", "PAYPAL")))
        assertEquals(listOf("CARD", "OXXO"), metodosDeAbono(listOf("oxxo", "paypal", "card")))
        // Si el cobro solo ofrece algo que los abonos no aceptan, no se deja la pantalla sin forma de pagar.
        assertEquals(todos, metodosDeAbono(listOf("PAYPAL")))
    }

    @Test
    fun lasEtiquetasDeMetodoSonLasDelPagoDeBoletos() {
        assertEquals("Tarjeta", etiquetaMetodoAbono("CARD"))
        assertEquals("Transferencia SPEI", etiquetaMetodoAbono("SPEI"))
        assertEquals("Efectivo en OXXO", etiquetaMetodoAbono("oxxo"))
        assertEquals("OTRO", etiquetaMetodoAbono("OTRO"))
        assertTrue(detalleMetodoAbono("CARD").isNotEmpty())
        assertEquals("", detalleMetodoAbono("OTRO"))
    }

    private val inicio = """
        {"id":"c1","publicId":"ABO-7K2Q","status":"PENDING","passName":"Abono Temporada 2027","quantity":2,
         "amount":"9600","currency":"MXN","paymentMethod":"CARD","expiresAt":"2026-12-14T19:00:00.000Z",
         "payment":{"redirectUrl":"https://banco.example/pagar/123","reference":null,"clabe":null,"concept":null,"demo":false}}
    """.trimIndent()

    private val lectura = """
        {"id":"c1","publicId":"ABO-7K2Q","status":"COMPLETED","passName":"Abono Temporada 2027","quantity":2,
         "amount":"9600","currency":"MXN","paymentMethod":"SPEI","expiresAt":"2026-12-14T19:00:00.000Z","completedAt":"2026-12-14T18:30:00.000Z",
         "payment":{"reference":"REF-1","clabe":"012345678901234567","concept":"ABO-7K2Q","demo":true}}
    """.trimIndent()

    @Test
    fun laCompraRecienCreadaTraeLaDireccionDelBanco() {
        val c = parseCompraAbono(inicio)
        assertEquals("ABO-7K2Q", c.publicId)
        assertEquals(EstadoCompraAbono.Pendiente, c.estado)
        assertEquals(2, c.cantidad)
        assertEquals(9600.0, c.monto, 0.0)
        assertEquals("CARD", c.metodo)
        assertEquals("https://banco.example/pagar/123", c.redirectUrl)
        assertFalse(c.demo)
        assertTrue(debeAbrirBanco(c))
        assertNull(c.completadaEn)
    }

    @Test
    fun laLecturaDeEstadoTraeClabeYReferencia() {
        val c = parseCompraAbono(lectura)
        assertEquals(EstadoCompraAbono.Pagada, c.estado)
        assertEquals("012345678901234567", c.clabe)
        assertEquals("ABO-7K2Q", c.concepto)
        assertEquals("REF-1", c.referencia)
        assertTrue(c.demo)
        assertNull(c.redirectUrl)
        assertEquals("2026-12-14T18:30:00.000Z", c.completadaEn)
    }

    @Test
    fun soloConTarjetaRealSeAbreElBanco() {
        val real = parseCompraAbono(inicio)
        assertTrue(debeAbrirBanco(real))
        assertFalse(debeAbrirBanco(real.copy(demo = true)))
        assertFalse(debeAbrirBanco(real.copy(redirectUrl = null)))
        assertFalse(debeAbrirBanco(real.copy(redirectUrl = "  ")))
    }

    @Test
    fun alLeerElEstadoSeConservaLaDireccionDelBanco() {
        val creada = parseCompraAbono(inicio)
        val leida = parseCompraAbono(lectura).copy(estado = EstadoCompraAbono.Pendiente)
        assertEquals(creada.redirectUrl, combinarCompraAbono(creada, leida).redirectUrl)
        // Otra compra no hereda la dirección de la anterior.
        assertNull(combinarCompraAbono(creada, leida.copy(publicId = "ABO-OTRA")).redirectUrl)
        // Una dirección nueva manda sobre la vieja.
        assertEquals("https://nuevo", combinarCompraAbono(creada, creada.copy(redirectUrl = "https://nuevo")).redirectUrl)
        assertNull(combinarCompraAbono(null, leida).redirectUrl)
    }

    @Test
    fun losEstadosDelApiSeVuelvenLosDeLaPantalla() {
        assertEquals(EstadoCompraAbono.Pendiente, estadoDeCompraAbono("PENDING"))
        assertEquals(EstadoCompraAbono.Pagada, estadoDeCompraAbono("COMPLETED"))
        assertEquals(EstadoCompraAbono.Rechazada, estadoDeCompraAbono("FAILED"))
        assertEquals(EstadoCompraAbono.EnDevolucion, estadoDeCompraAbono("PENDING_REFUND"))
        assertEquals(EstadoCompraAbono.Cerrada, estadoDeCompraAbono("CANCELLED"))
        assertEquals(EstadoCompraAbono.Cerrada, estadoDeCompraAbono("REFUNDED"))
        assertEquals(EstadoCompraAbono.Cerrada, estadoDeCompraAbono(null))
        assertEquals(EstadoCompraAbono.Pagada, estadoDeCompraAbono(" completed "))
    }

    @Test
    fun soloSeSigueEsperandoMientrasEstaPendiente() {
        assertTrue(seguirEsperandoPago(EstadoCompraAbono.Pendiente))
        EstadoCompraAbono.values().filter { it != EstadoCompraAbono.Pendiente }.forEach {
            assertFalse("$it ya no espera nada", seguirEsperandoPago(it))
        }
        assertEquals(4_000L, ABONOS_SONDEO_MS)
    }

    @Test
    fun cadaEstadoDiceQueSigueEnPalabrasClaras() {
        val base = parseCompraAbono(inicio)
        assertTrue(mensajeEstadoAbono(base.copy(estado = EstadoCompraAbono.Pagada)).contains("Mis abonos"))
        assertTrue(mensajeEstadoAbono(base.copy(estado = EstadoCompraAbono.Rechazada)).contains("No se hizo ningún cargo"))
        assertTrue(mensajeEstadoAbono(base.copy(estado = EstadoCompraAbono.EnDevolucion)).contains("devolvemos el dinero"))
        assertTrue(mensajeEstadoAbono(base.copy(estado = EstadoCompraAbono.Cerrada)).contains("compra de nuevo"))
        assertTrue(mensajeEstadoAbono(base.copy(metodo = "SPEI")).contains("CLABE"))
        assertTrue(mensajeEstadoAbono(base.copy(metodo = "OXXO")).contains("OXXO"))
        assertTrue(mensajeEstadoAbono(base).contains("No vuelvas a pagar"))
        // Ninguna frase habla de códigos del API.
        EstadoCompraAbono.values().forEach {
            val t = mensajeEstadoAbono(base.copy(estado = it)) + tituloEstadoAbono(it)
            assertFalse(t.contains("PENDING") || t.contains("FAILED") || t.contains("COMPLETED"))
        }
    }

    @Test
    fun misAbonosLeeSoloLoPagadoQueManda_elApi() {
        val raw = """
            {"purchases":[
              {"id":"m1","quantity":2,"totalAmount":"9600","createdAt":"2026-12-14T18:30:00.000Z",
               "pass":{"name":"Abono Temporada 2027","seasonLabel":"2027","startsAt":"2026-12-14T18:00:00.000Z","endsAt":"2027-01-10T18:00:00.000Z",
                       "venue":{"name":"Arena CDMX","city":"CDMX"}}},
              {"id":"m2","quantity":1,"totalAmount":"3499","createdAt":null,"pass":{"name":"Otro","venue":null}}
            ]}
        """.trimIndent()
        val l = parseMisAbonos(raw)
        assertEquals(2, l.size)
        assertEquals(2, l[0].cantidad)
        assertEquals(9600.0, l[0].total, 0.0)
        assertEquals("Abono Temporada 2027", l[0].nombre)
        assertEquals("Arena CDMX", l[0].sede)
        assertNull(l[1].sede)
        assertNull(l[1].comprado)
        assertEquals(emptyList<AbonoComprado>(), parseMisAbonos("""{"purchases":[]}"""))
        assertEquals(emptyList<AbonoComprado>(), parseMisAbonos("{}"))
    }

    @Test
    fun laOrganizacionSaleDelTenantYSiNoDelCatalogo() {
        assertEquals("demo-boletera", slugDeTenant("""{"id":"x","name":"Demo Boletera","slug":"demo-boletera","theme":{}}"""))
        assertNull(slugDeTenant("""{"id":"x","slug":""}"""))
        assertNull(slugDeTenant("no es json"))
        assertNull(slugDeTenant(null))
        assertEquals(
            "demo-boletera",
            slugDeEventos("""[{"id":"e1","organization":{"name":"Demo Boletera","slug":"demo-boletera"}}]"""),
        )
        // El primero que la traiga.
        assertEquals("org-b", slugDeEventos("""[{"id":"e1"},{"id":"e2","organization":{"slug":"org-b"}}]"""))
        assertNull(slugDeEventos("[]"))
        assertNull(slugDeEventos("""{"no":"lista"}"""))
        assertNull(slugDeEventos(null))
    }

    @Test
    fun lasFechasSalenEnHoraDeMexicoConAnio() {
        assertEquals("14 dic 2026 al 10 ene 2027", rangoDeTemporada("2026-12-14T18:00:00.000Z", "2027-01-10T18:00:00.000Z"))
        assertNull(rangoDeTemporada(null, "2027-01-10T18:00:00.000Z"))
        assertNull(rangoDeTemporada("2026-12-14T18:00:00.000Z", "basura"))
        assertEquals("14 dic 2026", fechaDeCompraAbono("2026-12-14T18:00:00.000Z"))
        assertNull(fechaDeCompraAbono(null))
    }

    @Test
    fun laHoraDeCadaEventoDelAbonoEsLaDeSuRecinto() {
        val crudo = """
            {"organization":{"name":"Demo"},"passes":[
              {"id":"p1","name":"Abono Cancún","seasonLabel":"2027","startsAt":"2026-12-15T05:30:00.000Z","endsAt":"2027-01-10T18:00:00.000Z",
               "price":"1000","currency":"MXN","venue":{"name":"Foro Caribe","city":"Cancún","timezone":"America/Cancun"},"eventCount":3,
               "events":[{"slug":"a","title":"Con zona propia","startsAt":"2026-12-16T02:00:00.000Z","timezone":"America/Tijuana"},
                         {"slug":"b","title":"Sin zona propia","startsAt":"2026-12-17T02:00:00.000Z"}]},
              {"id":"p2","name":"Abono sin sede","price":"500","currency":"MXN","venue":null,"eventCount":1,
               "events":[{"slug":"c","title":"Sin nada","startsAt":"2026-12-17T02:00:00.000Z","timezone":null}]}
            ]}
        """.trimIndent()
        val abonos = parseCatalogoAbonos(crudo).abonos
        // El evento usa su propia zona; si no la trae, la del recinto del abono.
        assertEquals("America/Cancun", abonos[0].zona)
        assertEquals("America/Tijuana", abonos[0].eventos[0].zona)
        assertEquals("America/Cancun", abonos[0].eventos[1].zona)
        // Sin zona en ningún lado: nulo de verdad (= Ciudad de México), no el texto «null».
        assertNull(abonos[1].zona)
        assertNull(abonos[1].eventos[0].zona)
    }

    @Test
    fun elRangoDeLaTemporadaCuentaLosDiasEnLaZonaDelRecinto() {
        // 05:30 UTC: en Ciudad de México todavía es el 14 (23:30); en Cancún (UTC−5) ya es el 15 (00:30).
        val ini = "2026-12-15T05:30:00.000Z"
        val fin = "2027-01-10T18:00:00.000Z"
        assertEquals("14 dic 2026 al 10 ene 2027", rangoDeTemporada(ini, fin))
        assertEquals("14 dic 2026 al 10 ene 2027", rangoDeTemporada(ini, fin, null))
        assertEquals("14 dic 2026 al 10 ene 2027", rangoDeTemporada(ini, fin, "Zona/Inventada"))
        assertEquals("15 dic 2026 al 10 ene 2027", rangoDeTemporada(ini, fin, "America/Cancun"))
        // La fecha de una compra sigue siendo la de Ciudad de México.
        assertEquals("14 dic 2026", fechaDeCompraAbono(ini))
    }

    @Test
    fun laCantidadSeDiceEnSingularYPlural() {
        assertEquals("1 abono", textoCantidadAbonos(1))
        assertEquals("2 abonos", textoCantidadAbonos(2))
        assertEquals("10 abonos", textoCantidadAbonos(10))
    }
}
