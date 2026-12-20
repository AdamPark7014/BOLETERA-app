package mx.boletera.mobile.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Calendar
import java.util.TimeZone

class CuentaTest {
    private val compraJson = """
        [{"publicId":"ORD-AAA","status":"COMPLETED","totalAmount":"1841.4","currency":"MXN","paymentMethod":"OXXO",
          "createdAt":"2026-12-10T10:00:00.000Z","expiresAt":null,"settlementBusinessDays":5,"bankBusinessDays":10,
          "event":{"id":"e1","title":"Clásico Regio","slug":"clasico-regio","startsAt":"2026-12-21T02:00:00.000Z","status":"CANCELLED",
                   "cancellationReason":"Clima","venue":{"name":"Arena Monterrey","city":"Monterrey"}},
          "items":[{"quantity":2,"tickets":[]},{"quantity":1,"tickets":[]}],
          "refunds":[{"id":"r1","amount":"1841.4","status":"PENDING","reason":"CANCELLED","requestedAt":"2026-12-11T10:00:00.000Z",
                      "processedAt":null,"payoutClabe":null,"payoutAccountHolder":null}]},
         {"publicId":"ORD-BBB","status":"FAILED","totalAmount":"500","paymentMethod":"CARD","items":[],"refunds":[],
          "event":{"id":"e2","title":"Otro","startsAt":null,"status":"SCHEDULED"}},
         {"publicId":"ORD-CCC","status":"PENDING","totalAmount":"700","paymentMethod":"SPEI","items":[],"refunds":[]}]
    """.trimIndent()

    @Test
    fun leeLasComprasConSuEventoYSuReembolso() {
        val l = parseCompras(compraJson)
        assertEquals(3, l.size)
        val a = l[0]
        assertEquals("ORD-AAA", a.folio)
        assertEquals(1841.4, a.total, 0.001)
        assertEquals(3, a.boletos)
        assertTrue(a.evento!!.cancelado)
        assertEquals("Clima", a.evento!!.motivoDeCancelacion)
        assertEquals("Arena Monterrey", a.evento!!.recinto)
        assertEquals(EstadoDeCompra.Pagada, a.estado)
        assertTrue(a.sePuedeFacturar)
        assertEquals(1, a.reembolsos.size)
    }

    @Test
    fun unaCompraEnEfectivoConReembolsoPendientePideLaCuenta() {
        val a = parseCompras(compraJson)[0]
        assertNotNull(a.reembolsoQuePideCuenta)
        assertEquals("r1", a.reembolsoQuePideCuenta!!.id)
        // Con tarjeta el dinero vuelve solo a la tarjeta: nunca se pide CLABE.
        assertNull(a.copy(metodo = "CARD").reembolsoQuePideCuenta)
        // Ya dio su cuenta: ya no se vuelve a pedir.
        val conCuenta = a.copy(reembolsos = a.reembolsos.map { it.copy(clabe = "••••••••••••1234", titular = "Ana") })
        assertNull(conCuenta.reembolsoQuePideCuenta)
    }

    @Test
    fun soloLaTarjetaPuedeReintentarElPago() {
        val l = parseCompras(compraJson)
        assertTrue(l[1].sePuedeReintentarElPago) // FAILED con tarjeta
        assertFalse(l[2].sePuedeReintentarElPago) // PENDING con SPEI
        assertFalse(l[0].sePuedeReintentarElPago) // COMPLETED
        assertFalse(l[1].sePuedeFacturar)
    }

    @Test
    fun losEstadosSeTraducenAPalabrasDeLaPersona() {
        assertEquals(EstadoDeCompra.Fallida, estadoDeCompra("FAILED", emptyList()))
        assertEquals(EstadoDeCompra.Cancelada, estadoDeCompra("CANCELLED", emptyList()))
        assertEquals(EstadoDeCompra.Reembolsada, estadoDeCompra("REFUNDED", emptyList()))
        // Con el dinero recibido tarde y aún sin devolver, es «en curso».
        assertEquals(EstadoDeCompra.ReembolsoEnCurso, estadoDeCompra("PENDING_REFUND", emptyList()))
        assertEquals("Pago rechazado", titularDeEstado(EstadoDeCompra.Fallida))
        assertTrue(esVigente(parseCompras(compraJson)[0])) // reembolso pendiente
        assertTrue(esVigente(parseCompras(compraJson)[2])) // por pagar
    }

    @Test
    fun elTextoDelReembolsoDiceQueFaltaYCuando() {
        val t = textoDeReembolso("PENDING", medioDeReembolso("OXXO"), "lun 21 dic", "lun 4 ene")
        assertFalse(t.alerta)
        assertTrue(t.detalle.contains("a más tardar el lun 21 dic"))
        assertTrue(t.detalle.contains("transferencia SPEI a la cuenta bancaria que nos indiques"))
        assertTrue(textoDeReembolso("FAILED", "x", "a", "b").alerta)
        assertTrue(textoDeReembolso("COMPLETED", "x", "a", "b").listo)
        // «Pendiente» solo no informa: nunca es el titular.
        assertFalse(t.titular.contains("endiente", ignoreCase = true))
    }

    @Test
    fun losDiasHabilesSaltanElFinDeSemana() {
        val mx = TimeZone.getTimeZone("America/Mexico_City")
        val viernes = Calendar.getInstance(mx).apply { clear(); set(2026, Calendar.DECEMBER, 18, 12, 0) }.timeInMillis
        val sig = Calendar.getInstance(mx).also { it.timeInMillis = sumarDiasHabiles(viernes, 1, mx) }
        assertEquals(Calendar.MONDAY, sig.get(Calendar.DAY_OF_WEEK))
        val cinco = Calendar.getInstance(mx).also { it.timeInMillis = sumarDiasHabiles(viernes, 5, mx) }
        assertEquals(Calendar.FRIDAY, cinco.get(Calendar.DAY_OF_WEEK))
        assertEquals(viernes, sumarDiasHabiles(viernes, 0, mx))
    }

    @Test
    fun laClabeSeValidaConSuDigitoDeControl() {
        assertTrue(clabeValida("032180000118359719"))
        assertTrue(clabeValida("0321 8000 0118 3597 19"))
        assertFalse(clabeValida("032180000118359718")) // dígito de control mal
        assertFalse(clabeValida("03218000011835971")) // 17 dígitos
        assertFalse(clabeValida("03218000011835971A"))
    }

    @Test
    fun elRfcAceptaPersonaFisicaYMoral() {
        assertTrue(rfcValido("XAXX010101000"))
        assertTrue(rfcValido("xaxx010101000"))
        assertTrue(rfcValido("ABC850101AB1")) // moral: 12
        assertFalse(rfcValido("XAXX0101"))
        assertFalse(rfcValido("12345678901234"))
    }

    @Test
    fun laFacturaPedidaDistingueLaDePruebas() {
        val f = parseFacturaPedida("""{"uuid":"ABC-1","sandbox":true}""")
        assertEquals("ABC-1", f.uuid)
        assertTrue(f.pruebas)
        assertFalse(parseFacturaPedida("""{"uuid":"X"}""").pruebas)
        assertNull(parseFacturaPedida("no es json").uuid)
    }

    // ── Transferencias ──

    @Test
    fun leeLasTransferenciasEnviadasYRecibidas() {
        val raw = """
            {"sent":[{"id":"t1","transferCode":"TRF-1A2B3C4D","status":"PENDING","toEmail":"ana@correo.com","message":"Disfrútalo",
                      "expiresAt":"2026-12-25T00:00:00.000Z","createdAt":"2026-12-20T00:00:00.000Z",
                      "ticket":{"section":"Pista","event":{"title":"Open Air Fest","startsAt":"2027-01-01T02:00:00.000Z"}}}],
             "received":[{"id":"t2","transferCode":"TRF-FFFFFFFF","status":"ACCEPTED","toEmail":"yo@correo.com","ticket":{"event":{"title":"X"}}},
                         {"id":"t3","transferCode":"TRF-00000000","status":"PENDING","toEmail":"yo@correo.com"}]}
        """.trimIndent()
        val t = parseTransferencias(raw)
        assertEquals(1, t.enviadas.size)
        assertEquals("Open Air Fest", t.enviadas[0].evento)
        assertEquals("Pista", t.enviadas[0].zona)
        assertEquals("Esperando a que la acepte", textoDeEstadoDeTransferencia(t.enviadas[0].estado, enviada = true))
        assertEquals(1, t.pendientesPorAceptar.size)
        assertEquals("t3", t.pendientesPorAceptar[0].id)
        assertEquals(EstadoDeTransferencia.Aceptada, t.recibidas[0].estado)
        assertEquals(0, parseTransferencias("basura").enviadas.size)
    }

    @Test
    fun elCodigoDeTransferenciaSeAcomodaAunqueLoPeguenSucio() {
        assertEquals("TRF-1A2B3C4D", normalizarCodigoDeTransferencia("trf-1a2b3c4d"))
        assertEquals("TRF-1A2B3C4D", normalizarCodigoDeTransferencia("  TRF 1A2B 3C4D "))
        assertEquals("TRF-1A2B3C4D", normalizarCodigoDeTransferencia("1A2B3C4D"))
        assertEquals("TRF-1A2B3C4D", normalizarCodigoDeTransferencia("https://boletera.mx/cuenta?transfer=TRF-1A2B3C4D"))
        assertNull(normalizarCodigoDeTransferencia("TRF-123"))
        assertNull(normalizarCodigoDeTransferencia("TRF-ZZZZZZZZ"))
        assertNull(normalizarCodigoDeTransferencia(""))
    }

    @Test
    fun elCorreoSeEnmascaraSinPerderLaPista() {
        assertEquals("an***@correo.com", correoEnmascarado("ana.lopez@correo.com"))
        assertEquals("a***@x.mx", correoEnmascarado("a@x.mx"))
        assertEquals("sin-arroba", correoEnmascarado("sin-arroba"))
        assertTrue(correoPlausible("ana@correo.com"))
        assertFalse(correoPlausible("ana@correo"))
    }

    // ── Perfil ──

    @Test
    fun elPerfilSeLeeYElCelularSeNormaliza() {
        val p = parsePerfilCuenta("""{"id":"u1","email":"a@b.mx","firstName":"Ana","lastName":"López Ruiz","phone":"+525512345678"}""")!!
        assertEquals("Ana López Ruiz", p.nombreCompleto)
        assertEquals("5512345678", celularNacional(p.celular))
        assertEquals("55 1234 5678", celularLegible(p.celular))
        assertEquals("5512345678", celularNacional("55 1234-5678"))
        assertNull(celularNacional("12345"))
        assertNull(parsePerfilCuenta("""{"email":"x"}"""))
    }

    @Test
    fun validaElPerfilAntesDeMandarlo() {
        assertEquals(ValidacionDePerfil.Ok, validarPerfil("Ana López", ""))
        assertEquals(ValidacionDePerfil.Ok, validarPerfil("Ana López", "55 1234 5678"))
        assertTrue(validarPerfil("  ", "") is ValidacionDePerfil.Error)
        val e = validarPerfil("Ana", "123") as ValidacionDePerfil.Error
        assertEquals("celular", e.campo)
    }

    @Test
    fun validaLaContrasenaNueva() {
        assertNull(validarContrasenaNueva("vieja-123", "nueva-1234", "nueva-1234", conCodigo = false, codigo = ""))
        assertEquals("Escribe tu contraseña actual.", validarContrasenaNueva("", "nueva-1234", "nueva-1234", false, ""))
        assertEquals("La contraseña nueva necesita 8 caracteres o más.", validarContrasenaNueva("x", "corta", "corta", false, ""))
        assertEquals("La contraseña nueva es igual a la actual.", validarContrasenaNueva("igual-1234", "igual-1234", "igual-1234", false, ""))
        assertEquals("Las dos contraseñas nuevas no coinciden.", validarContrasenaNueva("x", "nueva-1234", "nueva-12345", false, ""))
        assertNull(validarContrasenaNueva("", "nueva-1234", "nueva-1234", conCodigo = true, codigo = "123456"))
        assertEquals("Escribe el código de 6 dígitos que llegó a tu correo.", validarContrasenaNueva("", "nueva-1234", "nueva-1234", true, "12"))
    }

    @Test
    fun elReintentoDePagoTraeLaLigaDePago() {
        val r = parseReintentoDePago("""{"status":"PENDING","redirectUrl":"https://pago.example/abc","holdsUntil":"2026-12-20T10:00:00.000Z","retried":true}""")
        assertEquals("https://pago.example/abc", r.urlDePago)
        assertNull(parseReintentoDePago("{}").urlDePago)
    }

    @Test fun `el reparto lee lo que salio y lo que no`() {
        val raw = """{"sent":1,"failed":1,"results":[{"ticketId":"a","ok":true,"transferId":"x"},{"ticketId":"b","ok":false,"error":"Correo inválido"}]}"""
        val r = parseReparto(raw)
        assertEquals(1, r.enviados)
        assertEquals(1, r.fallidos)
        assertEquals("Correo inválido", r.resultados[1].error)
        assertEquals("Mandamos 1 y 1 no salieron. Revisa los correos marcados.", r.resumen)
        assertEquals("Mandamos 3 boletos. A cada quien le mandamos su correo con el código.", ResultadoDeReparto(3, 0, emptyList()).resumen)
        assertEquals("Mandamos 1 boleto. Le mandamos un correo con el código.", ResultadoDeReparto(1, 0, emptyList()).resumen)
        assertEquals("No pudimos mandar ningún boleto.", ResultadoDeReparto(0, 2, emptyList()).resumen)
        assertEquals(0, parseReparto("basura").enviados)
    }

    @Test fun `el titular pide nombre completo y los correos del reparto se revisan`() {
        assertEquals(null, validarTitular("  Ana   López "))
        assertEquals("Escribe el nombre completo de quien va a entrar.", validarTitular("A"))
        assertEquals("Escribe el nombre completo de quien va a entrar.", validarTitular("   "))
        val revisados = correosDeReparto(mapOf("a" to "ana@correo.com", "b" to "mal", "c" to "  "))
        assertEquals(setOf("a", "b"), revisados.keys)
        assertEquals(null, revisados["a"])
        assertEquals("Revisa este correo.", revisados["b"])
    }
}
