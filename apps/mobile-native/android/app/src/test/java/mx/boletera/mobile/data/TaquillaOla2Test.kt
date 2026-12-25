package mx.boletera.mobile.data

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Ola 2 de la taquilla Android: comprador (T2), recibo y boletos para compartir (T1, T4), anular (T3), lugares apartados
 * (T8) y cola sin señal (T5). Todo es lógica pura de la capa de datos.
 */
class TaquillaOla2Test {

    private fun ventaBasica(comprador: PosComprador = PosComprador()) = PosVenta(
        eventId = "e1", offerId = "o1", cantidad = 2, metodo = MetodoPago.EFECTIVO, tipos = emptyMap(), comprador = comprador,
    )

    // ── T2: comprador ──

    @Test
    fun sinComprador_elCobroNoManda_nombreCorreoNiCelular() {
        val d = cuerpoDeCobro("t1", "s1", "u1", ventaBasica(), "id-1", 500.0, 0.0).getJSONObject("checkoutData")
        assertFalse(d.has("buyerName"))
        assertFalse(d.has("buyerEmail"))
        assertFalse(d.has("buyerPhone"))
    }

    @Test
    fun conComprador_elCobroLoMandaLimpio() {
        val c = PosComprador(nombre = "  Ana   Ruiz ", correo = " ana@correo.com ", celular = "(55) 1234-5678")
        val d = cuerpoDeCobro("t1", "s1", "u1", ventaBasica(c), "id-1", 500.0, 0.0).getJSONObject("checkoutData")
        assertEquals("Ana Ruiz", d.getString("buyerName"))
        assertEquals("ana@correo.com", d.getString("buyerEmail"))
        assertEquals("5512345678", d.getString("buyerPhone"))
    }

    @Test
    fun correoOCelularMalEscritos_noViajan_perdonandoElNombre() {
        val c = PosComprador(nombre = "Luis", correo = "luis@", celular = "123")
        val d = cuerpoDeCobro("t1", "s1", "u1", ventaBasica(c), "id-1", 500.0, 0.0).getJSONObject("checkoutData")
        assertEquals("Luis", d.getString("buyerName"))
        assertFalse(d.has("buyerEmail"))
        assertFalse(d.has("buyerPhone"))
        assertNotNull(c.errorCorreo)
        assertNotNull(c.errorCelular)
        assertFalse(c.valido)
    }

    @Test
    fun compradorVacioEsValido_yAdmiteCelularConLada() {
        assertTrue(PosComprador().valido)
        assertEquals("525512345678", celularParaWhatsApp("55 1234 5678"))
        assertEquals("525512345678", celularParaWhatsApp("+52 55 1234 5678"))
        assertEquals("525512345678", celularParaWhatsApp("52 1 55 1234 5678"))
        assertNull(celularParaWhatsApp("1234"))
    }

    @Test
    fun elCompradorNoCambiaLaFirmaDeLaVenta() {
        val a = ventaBasica()
        val b = ventaBasica(PosComprador(nombre = "Ana"))
        assertEquals(a.firma(), b.firma())
    }

    // ── T8: lugares apartados ──

    @Test
    fun cobroConLugaresApartados_mandaHoldIds() {
        val d = cuerpoDeCobro("t1", "s1", "u1", ventaBasica(), "id-1", 500.0, 0.0, holdIds = listOf("h1", "h2"))
            .getJSONObject("checkoutData")
        val arr = d.getJSONArray("holdIds")
        assertEquals(2, arr.length())
        assertEquals("h1", arr.getString(0))
    }

    @Test
    fun sinApartados_mandaLaListaVacia() {
        // La lista vacía le dice al servidor «no sueltes nada»; si falta, suelta por cantidad apartados que pueden ser de otra venta.
        val d = cuerpoDeCobro("t1", "s1", "u1", ventaBasica(), "id-1", 500.0, 0.0).getJSONObject("checkoutData")
        assertEquals(0, d.getJSONArray("holdIds").length())
    }

    @Test
    fun apartarLeeLosIds_yElTiempoQueDiceElServidor() {
        val raw = """{"holdIds":["a","b"],"expiresAt":"2026-12-20T20:00:00Z","ttlSeconds":120}"""
        val a = TaquillaApartados.apartadoDe(raw, ahoraMs = 1_000_000L)!!
        assertEquals(listOf("a", "b"), a.holdIds)
        assertEquals(1_120_000L, a.venceMs)
        assertEquals(120, a.segundosRestantes(1_000_000L))
        assertTrue(a.vencido(1_120_000L))
    }

    @Test
    fun apartarSinTtl_usaCincoMinutos_ySinIds_noHayApartado() {
        val a = TaquillaApartados.apartadoDe("""{"holdIds":["a"]}""", 0L)!!
        assertEquals(300, a.segundosRestantes(0L))
        assertNull(TaquillaApartados.apartadoDe("""{"holdIds":[]}""", 0L))
        assertNull(TaquillaApartados.apartadoDe("no es json", 0L))
    }

    @Test
    fun apartadoSeRenuevaConMenosDeNoventaSegundos() {
        val a = PosApartado(listOf("a"), venceMs = 300_000L)
        assertFalse(TaquillaApartados.debeRenovar(a, ahoraMs = 0L))
        assertFalse(TaquillaApartados.debeRenovar(a, ahoraMs = 200_000L)) // faltan 100 s
        assertTrue(TaquillaApartados.debeRenovar(a, ahoraMs = 211_000L)) // faltan 89 s
        assertTrue(TaquillaApartados.debeRenovar(a, ahoraMs = 400_000L)) // ya venció
    }

    @Test
    fun contadorDeApartadoConSegundosDeDosDigitos() {
        assertEquals("Lugares apartados · 4:32", TaquillaApartados.etiqueta(272))
        assertEquals("Lugares apartados · 0:05", TaquillaApartados.etiqueta(5))
        assertEquals("Lugares apartados · 0:00", TaquillaApartados.etiqueta(-3))
        assertTrue(TaquillaApartados.enUltimoMinuto(60))
        assertFalse(TaquillaApartados.enUltimoMinuto(61))
    }

    @Test
    fun cuerpoDeApartarYLiberar() {
        val c = TaquillaApartados.cuerpoApartar("t1", "s1", "e1", "o1", 3)
        assertEquals(3, c.getInt("quantity"))
        assertEquals("o1", c.getString("offerId"))
        assertEquals("s1", c.getString("sessionId"))
        val l = TaquillaApartados.cuerpoLiberar(listOf("a", "b"))
        assertEquals(2, l.getJSONArray("holdIds").length())
    }

    @Test
    fun errores409EsOcupado_y400ConHoldEsVencido() {
        assertTrue(TaquillaApartados.esOcupado(ApiException(409, "Seat held by another user")))
        assertFalse(TaquillaApartados.esOcupado(ApiException(500, "x")))
        assertTrue(TaquillaApartados.esApartadoVencido(ApiException(400, "Some holds expired or missing")))
        assertFalse(TaquillaApartados.esApartadoVencido(ApiException(400, "Otra cosa")))
        assertFalse(TaquillaApartados.esApartadoVencido(ApiException(409, "hold")))
    }

    @Test
    fun textoDeOcupadoEnSingularYPlural() {
        assertTrue(TaquillaApartados.textoOcupado(1).contains("ese lugar"))
        assertTrue(TaquillaApartados.textoOcupado(3).contains("esos lugares"))
    }

    // ── T1 / T4: recibo y mensaje ──

    private val reciboJson = """
        {"receiptNumber":"RCP-ORD-77","orderId":"ord1","publicId":"ORD-77","eventName":"Gran Concierto","quantity":2,
         "total":1260.5,"paymentMethod":"CASH",
         "ticketCodes":[{"barcode":"TKT-AAA","seatInfo":"GA"},{"barcode":"TKT-BBB","seatInfo":"Platea 104-C-3 · Estudiante"}]}
    """.trimIndent()

    @Test
    fun reciboSeLeeConFolioYBoletos() {
        val r = parsePosRecibo(reciboJson, "ord1")!!
        assertEquals("RCP-ORD-77", r.folio)
        assertEquals("Gran Concierto", r.evento)
        assertEquals(2, r.boletos.size)
        assertEquals("Entrada general", r.boletos[0].lugar)
        assertEquals("TKT-AAA", r.boletos[0].codigo)
        assertTrue(r.boletos[1].lugar.startsWith("Platea 104"))
        assertTrue(r.boletos[1].lugar.endsWith("· Estudiante"))
        assertTrue(r.tieneBoletos)
    }

    @Test
    fun reciboIlegibleOVacio_esNulo() {
        assertNull(parsePosRecibo("no es json", "x"))
        assertNull(parsePosRecibo("{}", "x"))
    }

    @Test
    fun mensajeDeBoletosTraeNombreFolioYCodigos_sinDinero() {
        val r = parsePosRecibo(reciboJson, "ord1")!!
        val t = textoDeBoletos(r, PosComprador(nombre = "Ana Ruiz"))
        assertTrue(t.startsWith("Hola Ana Ruiz, estos son tus boletos para Gran Concierto."))
        assertTrue(t.contains("Folio: RCP-ORD-77"))
        assertTrue(t.contains("código TKT-AAA"))
        assertTrue(t.contains("código TKT-BBB"))
        assertFalse(t.contains("1260"))
        assertEquals("Tus boletos · Gran Concierto", asuntoDeBoletos(r))
    }

    @Test
    fun mensajeSinNombreSaludaSinNombre_yElFolioSeAcorta() {
        val r = parsePosRecibo(reciboJson, "ord1")!!
        assertTrue(textoDeBoletos(r).startsWith("Hola, estos son tus boletos"))
        assertEquals("ORD-77", folioCorto("RCP-ORD-77"))
    }

    // ── T3: anular ──

    @Test
    fun cuerpoDeAnulacionLlevaOrdenTurnoMotivoYPin() {
        val c = cuerpoDeAnulacion("ord1", "s1", "Error al cobrar", "2468")
        assertEquals("ord1", c.getString("orderId"))
        assertEquals("s1", c.getString("sessionId"))
        assertEquals("Error al cobrar", c.getString("reason"))
        assertEquals("2468", c.getString("managerPin"))
    }

    @Test
    fun cuerpoDeAnulacionSinTurnoNiMotivoOmiteEsosCampos() {
        val c = cuerpoDeAnulacion("ord1", null, "  ", "1357")
        assertFalse(c.has("sessionId"))
        assertFalse(c.has("reason"))
    }

    @Test
    fun anularPideUnPinDeCuatroDigitosOMas() {
        assertFalse(puedeAnular("123"))
        assertTrue(puedeAnular("1234"))
    }

    @Test
    fun avisoDeAnulacionDiceCuantoDevolver() {
        assertEquals("Venta anulada. Devuelve $630.00 al cliente.", avisoDeAnulacion("REFUNDED", 630.0, efectivo = true))
        assertEquals("Venta anulada. El reembolso lo ve el cliente en su tarjeta.", avisoDeAnulacion("REFUNDED", 630.0, efectivo = false))
        assertEquals("Venta anulada.", avisoDeAnulacion("CANCELLED", 630.0, efectivo = true))
    }

    @Test
    fun soloSePuedeAnularLoDelTurno() {
        assertNull(anulableEnElTurno(true))
        assertNotNull(anulableEnElTurno(false))
    }

    // ── T5: cola sin señal ──

    private fun venta(id: String, creada: Long = 1L) = VentaEnCola(
        clientSaleId = id,
        terminalId = "t1",
        sessionId = "s1",
        checkoutData = """{"eventId":"e1","offerId":"o1","quantity":2,"paymentMethod":"CASH","clientSaleId":"$id"}""",
        total = 630.0,
        estimado = true,
        boletos = 2,
        resumen = "2 × Pista",
        creadaMs = creada,
        recibido = 700.0,
        cambio = 70.0,
    )

    @Test
    fun colaGuardaYLeeLasVentasEnOrden() {
        val cola = ColaOffline(AlmacenEnMemoria())
        assertEquals(0, cola.cantidad)
        assertTrue(cola.agregar(venta("b", creada = 20L)))
        assertTrue(cola.agregar(venta("a", creada = 10L)))
        assertEquals(listOf("a", "b"), cola.todas().map { it.clientSaleId })
        assertEquals(1260.0, cola.totalPendiente(), 0.001)
    }

    @Test
    fun colaNoDuplicaLaMismaVenta() {
        val cola = ColaOffline(AlmacenEnMemoria())
        assertTrue(cola.agregar(venta("a")))
        assertFalse(cola.agregar(venta("a")))
        assertEquals(1, cola.cantidad)
    }

    @Test
    fun colaSobreviveAReabrirse() {
        val almacen = AlmacenEnMemoria()
        ColaOffline(almacen).agregar(venta("a"))
        val reabierta = ColaOffline(almacen).todas()
        assertEquals(1, reabierta.size)
        assertEquals("a", reabierta[0].clientSaleId)
        assertEquals(700.0, reabierta[0].recibido!!, 0.001)
        assertEquals(70.0, reabierta[0].cambio!!, 0.001)
        assertTrue(reabierta[0].estimado)
    }

    @Test
    fun colaQuitaMarcaRechazoYMarcaIntento() {
        val cola = ColaOffline(AlmacenEnMemoria())
        cola.agregar(venta("a"))
        cola.agregar(venta("b", creada = 2L))
        cola.marcarIntento("a")
        assertEquals(1, cola.todas().first { it.clientSaleId == "a" }.intentos)
        assertNull(cola.todas().first { it.clientSaleId == "a" }.error)
        cola.marcarRechazo("b", "El turno ya no existe")
        assertEquals("El turno ya no existe", cola.todas().first { it.clientSaleId == "b" }.error)
        cola.quitar("a")
        assertEquals(listOf("b"), cola.todas().map { it.clientSaleId })
    }

    @Test
    fun colaConJsonDanadoNoRompe() {
        assertTrue(ColaOffline(AlmacenEnMemoria("esto no es json")).todas().isEmpty())
        assertTrue(ColaOffline(AlmacenEnMemoria("[{\"x\":1}]")).todas().isEmpty())
    }

    @Test
    fun transaccionDelSyncLlevaTurnoYClientSaleId() {
        val t = venta("a").transaccion()
        assertEquals("s1", t.getString("sessionId"))
        assertEquals("a", t.getString("clientSaleId"))
        assertEquals("a", t.getJSONObject("checkoutData").getString("clientSaleId"))
    }

    @Test
    fun resultadoDelSyncSeLee_aceptadaORechazada() {
        val ok = parseResultadoEnvioCola("""{"synced":1,"failed":0,"errors":[],"mode":"ONLINE"}""")
        assertTrue(ok.aceptada)
        val mal = parseResultadoEnvioCola("""{"synced":0,"failed":1,"errors":["Session not found"],"mode":"ONLINE"}""")
        assertFalse(mal.aceptada)
        assertEquals(listOf("Session not found"), mal.errores)
        assertFalse(parseResultadoEnvioCola("basura").aceptada)
    }

    @Test
    fun motivoDeRechazoEnPalabrasDeVentanilla() {
        assertTrue(motivoDeRechazoSync(listOf("Session not found")).contains("turno"))
        assertTrue(motivoDeRechazoSync(listOf("Only 1 of 2 tickets available")).contains("lugares"))
        assertTrue(motivoDeRechazoSync(emptyList()).contains("supervisor"))
        assertEquals("No hay turno activo", motivoDeRechazoSync(listOf("No hay turno activo")).take(19))
    }

    @Test
    fun sinSenalSoloSeVendeEnEfectivoSinDescuentosNiCortesia() {
        assertNull(VentaSinSenal.razonQueNoPuede(ventaBasica()))
        assertNotNull(VentaSinSenal.razonQueNoPuede(ventaBasica().copy(metodo = MetodoPago.TARJETA)))
        assertNotNull(VentaSinSenal.razonQueNoPuede(ventaBasica().copy(metodo = MetodoPago.MIXTO)))
        assertNotNull(VentaSinSenal.razonQueNoPuede(ventaBasica().copy(cortesia = true)))
        assertNotNull(VentaSinSenal.razonQueNoPuede(ventaBasica().copy(codigoPromo = "PROMO")))
        assertNotNull(VentaSinSenal.razonQueNoPuede(ventaBasica().copy(tipos = mapOf("estudiante" to 1))))
    }

    @Test
    fun totalSinSenal_prefiereLaCotizacion_luegoElPrecioPorBoleto_luegoElDeLista() {
        assertEquals(EstimadoSinSenal(630.0, false), VentaSinSenal.estimar(630.0, 500.0, 100.0, 2))
        assertEquals(EstimadoSinSenal(1050.0, true), VentaSinSenal.estimar(null, 525.0, 100.0, 2))
        assertEquals(EstimadoSinSenal(200.0, true), VentaSinSenal.estimar(null, null, 100.0, 2))
        assertEquals(315.0, VentaSinSenal.porBoleto(630.0, 2)!!, 0.001)
        assertNull(VentaSinSenal.porBoleto(0.0, 2))
        assertNull(VentaSinSenal.porBoleto(630.0, 0))
    }

    @Test
    fun textosDeLaColaSinSenal() {
        assertEquals("3 por enviar", VentaSinSenal.textoPendientes(3))
        assertTrue(VentaSinSenal.textoNoCerrar(1).contains("1 venta sin enviar"))
        assertTrue(VentaSinSenal.textoNoCerrar(2).contains("2 ventas sin enviar"))
    }

    @Test
    fun laVentaGuardadaSinSenalLlevaElMismoCuerpoQueElCobroNormal() {
        val cobro = cuerpoDeCobro("t1", "s1", "u1", ventaBasica(PosComprador(nombre = "Ana")), "id-9", 700.0, 70.0, 630.0)
        val datos = cobro.getJSONObject("checkoutData")
        val guardada = venta("id-9").copy(checkoutData = datos.toString())
        val devuelta = JSONObject(guardada.transaccion().getJSONObject("checkoutData").toString())
        assertEquals("id-9", devuelta.getString("clientSaleId"))
        assertEquals("Ana", devuelta.getString("buyerName"))
        assertEquals(700.0, devuelta.getDouble("cashReceived"), 0.001)
        assertTrue(JSONArray().put(guardada.transaccion()).length() == 1)
    }

    // ── T4: reenviar desde «Entregar» ──

    private fun orden(nombre: String, correo: String?) = PosOrden(
        orderId = "o1", folio = "ORD-1", comprador = nombre, correo = correo, total = 100.0, funcion = "Show",
        entregadaEn = null, entregadaPor = null, boletos = listOf(PosBoletoOrden("TKT-1", "VALID", "GA")),
    )

    @Test
    fun compradorDeOrden_usaNombreYCorreoReales() {
        val c = compradorDeOrden(orden("Ana Ruiz", "ana@correo.com"))
        assertEquals("Ana Ruiz", c.nombre)
        assertEquals("ana@correo.com", c.correo)
        assertEquals("", c.celular)
    }

    @Test
    fun compradorDeOrden_noPrellenaLosRellenosDelSistema() {
        val c = compradorDeOrden(orden("Sin nombre", "taquilla+t1@pos.boletera.local"))
        assertTrue(c.vacio)
        assertTrue(compradorDeOrden(orden("Taquilla", null)).vacio)
    }

    // ── T9: lectura de la cámara ──

    @Test
    fun codigoParaBuscar_reduceEnlacesYRecorta() {
        assertEquals("ORD-77", codigoParaBuscar("https://boletera.mx/orders/ORD-77?t=abc"))
        assertEquals("ORD-77", codigoParaBuscar("https://boletera.mx/orders/ORD-77/"))
        assertEquals("TKT-AAA", codigoParaBuscar("  TKT-AAA \n segunda línea"))
        assertEquals("RCP-ORD-77", codigoParaBuscar("RCP-ORD-77"))
        assertEquals("", codigoParaBuscar("   "))
    }

    // ── Enlace de la compra (shareUrl del cobro y de orders/:id/share-link) ──

    private val ENLACE = "https://blackticketapp.com/orders/ORD-9K2?t=AbC_123"

    @Test
    fun cobro_traeElEnlaceDeLaCompra() {
        val raw = """{"orderId":"o1","publicId":"ORD-9K2","shareUrl":"$ENLACE","total":900,"subtotal":800,"fees":100,"quantity":2,"paymentMethod":"CASH","cashReceived":1000,"changeGiven":100}"""
        val cobro = parsePosCobro(raw)
        assertEquals(ENLACE, cobro.enlace)
        assertEquals("ORD-9K2", cobro.folio)
    }

    @Test
    fun cobroRepetido_noTraeEnlace() {
        // Una repetición del cobro (mismo clientSaleId) responde `shareUrl: null`: se pedirá uno con share-link.
        val raw = """{"orderId":"o1","publicId":"ORD-9K2","shareUrl":null,"total":900,"quantity":2,"paymentMethod":"CASH"}"""
        assertNull(parsePosCobro(raw).enlace)
        assertNull(parsePosCobro("""{"orderId":"o1","publicId":"ORD-9K2","total":900}""").enlace)
    }

    @Test
    fun enlaceDeOrden_leeElShareUrlYSoloAceptaDireccionesWeb() {
        assertEquals(ENLACE, parseEnlaceDeOrden("""{"orderId":"o1","shareUrl":"$ENLACE"}"""))
        assertNull(parseEnlaceDeOrden("""{"orderId":"o1","shareUrl":"javascript:alert(1)"}"""))
        assertNull(parseEnlaceDeOrden("""{"orderId":"o1"}"""))
        assertNull(parseEnlaceDeOrden("no es json"))
    }

    @Test
    fun enlaceParaMensaje_soloConCorreoRealDeLaOrden() {
        assertEquals(ENLACE, enlaceParaMensaje(ENLACE, "ana@correo.com"))
        assertNull(enlaceParaMensaje(ENLACE, ""))
        assertNull(enlaceParaMensaje(ENLACE, "taquilla+t1@pos.boletera.local"))
        assertNull(enlaceParaMensaje(null, "ana@correo.com"))
    }

    @Test
    fun mensaje_llevaElEnlaceYDiceDondeLlegaElCodigo() {
        val recibo = PosRecibo("o1", "RCP-ORD-9K2", "Final Regional", 1, 450.0, "CASH", listOf(PosBoletoRecibo("TKT-1", "Cielo · 305")))
        val con = textoDeBoletos(recibo, PosComprador("Ana", "ana@correo.com", ""), ENLACE, "ana@correo.com")
        assertTrue(con.contains("Tu compra: $ENLACE"))
        assertTrue(con.contains("código de 6 dígitos a ana@correo.com"))
        assertTrue(con.contains("TKT-1"))
        val sin = textoDeBoletos(recibo, PosComprador("Ana", "", ""))
        assertFalse(sin.contains("Tu compra"))
        assertFalse(sin.contains("6 dígitos"))
    }

    @Test
    fun nota_dicePorQueVaONoVaElEnlace() {
        assertTrue(notaDelEnlace("ana@correo.com", true).contains("ana@correo.com"))
        assertTrue(notaDelEnlace("", false).contains("Sin correo"))
        assertTrue(notaDelEnlace("ana@correo.com", false).contains("No pudimos crear el enlace"))
    }

    // ── Correo de la venta: `buyerEmail` del corte y PATCH taquilla/orders/:id/buyer ──

    @Test
    fun nota_sinCorreoDiceQueSeEscribeAbajoYSeGuarda() {
        val nota = notaDelEnlace("", false)
        assertTrue(nota.contains("Escribe su correo abajo"))
        assertTrue(nota.contains("QR sirve en la entrada"))
    }

    @Test
    fun correoReal_descartaVacioYElDeRellenoDeLaTaquilla() {
        assertEquals("ana@correo.com", correoReal("  ana@correo.com "))
        assertNull(correoReal(null))
        assertNull(correoReal("   "))
        assertNull(correoReal("taquilla+t1@pos.boletera.local"))
        assertNull(correoReal("TAQUILLA+T1@POS.BOLETERA.LOCAL"))
        assertTrue(tieneCorreoReal("ana@correo.com"))
        assertFalse(tieneCorreoReal("taquilla+t1@pos.boletera.local"))
        assertFalse(tieneCorreoReal("no-es-correo"))
        assertFalse(tieneCorreoReal(null))
    }

    @Test
    fun resumen_leeElCorreoDeCadaVentaYNullSinCorreo() {
        val raw = JSONObject()
            .put(
                "recentSales",
                JSONArray()
                    .put(JSONObject().put("orderId", "o1").put("publicId", "ORD-1").put("total", 450.0).put("buyerEmail", "ana@correo.com"))
                    .put(JSONObject().put("orderId", "o2").put("publicId", "ORD-2").put("total", 100.0).put("buyerEmail", JSONObject.NULL))
                    .put(JSONObject().put("orderId", "o3").put("publicId", "ORD-3").put("total", 80.0).put("buyerEmail", "taquilla+t1@pos.boletera.local"))
                    .put(JSONObject().put("orderId", "o4").put("publicId", "ORD-4").put("total", 60.0)),
            )
            .toString()
        val ventas = parsePosResumen(raw).recientes
        assertEquals("ana@correo.com", ventas[0].correo)
        assertNull(ventas[1].correo)
        assertNull(ventas[2].correo)
        assertNull(ventas[3].correo)
    }

    @Test
    fun cuerpoDeComprador_mandaElCorreoEnMinusculasYLoOpcionalSoloSiHay() {
        val solo = cuerpoDeComprador("  Ana@Correo.COM ")
        assertEquals("ana@correo.com", solo.getString("email"))
        assertFalse(solo.has("name"))
        assertFalse(solo.has("phone"))
        val todo = cuerpoDeComprador("ana@correo.com", " Ana Ruiz ", "55 1234 5678")
        assertEquals("Ana Ruiz", todo.getString("name"))
        assertEquals("5512345678", todo.getString("phone"))
        assertFalse(cuerpoDeComprador("ana@correo.com", "  ", "").let { it.has("name") || it.has("phone") })
    }

    @Test
    fun compradorGuardado_leeLaRespuestaDelPatch() {
        val raw = JSONObject()
            .put("orderId", "o1").put("publicId", "ORD-9K2").put("buyerEmail", "ana@correo.com")
            .put("buyerName", "Ana Ruiz").put("buyerPhone", "+525512345678")
            .toString()
        val g = parseCompradorGuardado(raw)!!
        assertEquals("o1", g.orderId)
        assertEquals("ORD-9K2", g.folio)
        assertEquals("ana@correo.com", g.correo)
        assertEquals("Ana Ruiz", g.nombre)
        assertEquals("+525512345678", g.celular)
    }

    @Test
    fun compradorGuardado_conRellenoOSinOrdenNoSirve() {
        val relleno = JSONObject().put("orderId", "o1").put("buyerEmail", "taquilla+t1@pos.boletera.local").toString()
        assertNull(parseCompradorGuardado(relleno)!!.correo)
        assertNull(parseCompradorGuardado("""{"buyerEmail":"ana@correo.com"}"""))
        assertNull(parseCompradorGuardado("no es json"))
    }

    @Test
    fun flujo_conElCorreoGuardadoElMensajeYaLlevaElEnlace() {
        val recibo = PosRecibo("o1", "RCP-ORD-9K2", "Final Regional", 1, 450.0, "CASH", listOf(PosBoletoRecibo("TKT-1", "Cielo · 305")))
        // Antes de guardar el correo: la venta no tiene correo real, el enlace no va.
        assertNull(enlaceParaMensaje(ENLACE, ""))
        assertFalse(textoDeBoletos(recibo, PosComprador(), enlaceParaMensaje(ENLACE, ""), "").contains("Tu compra"))
        // Después del PATCH la venta tiene el correo y el enlace nuevo va con la línea del código de 6 dígitos.
        val guardado = parseCompradorGuardado(JSONObject().put("orderId", "o1").put("buyerEmail", "ana@correo.com").toString())!!
        val enlace = enlaceParaMensaje(ENLACE, guardado.correo.orEmpty())
        val texto = textoDeBoletos(recibo, PosComprador(correo = guardado.correo.orEmpty()), enlace, guardado.correo.orEmpty())
        assertTrue(texto.contains("Tu compra: $ENLACE"))
        assertTrue(texto.contains("código de 6 dígitos a ana@correo.com"))
    }
}
