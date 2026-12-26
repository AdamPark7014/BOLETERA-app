package mx.boletera.mobile.data

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Comisiones e IVA: formas de `charge-rules.controller.ts` y reglas de `dinero/_ticket/charges.ts` del panel. */
class CobrosTest {

    private fun regla(
        porcentaje: String = "0.1", fijo: String = "0", min: String = "null", max: String = "null", escalones: String = "null",
        unidad: String = "TICKET", paga: String = "BUYER", absorbe: Boolean = false, opcional: Boolean = false,
    ) = """{"id":null,"source":"PLATFORM","percent":$porcentaje,"fixedAmount":$fijo,"minAmount":$min,"maxAmount":$max,"tiers":$escalones,
        "perUnit":"$unidad","payer":"$paga","absorbedByPromoter":$absorbe,"beneficiary":"PLATFORM","vatRate":0.16,"refundable":true,"optional":$opcional}"""

    private fun concepto(vigente: String, clave: String = "SERVICE_FEE", taquilla: String = "null") =
        parseConceptosDeCobro("""{"concepts":[{"concept":"$clave","label":"Cargo por servicio","effective":$vigente,"taquilla":$taquilla}],"rules":[]}""").conceptos[0]

    private fun guardada(id: String, nivel: String, canal: String? = null, pago: String? = null, encendida: Boolean = true, clave: String = "SERVICE_FEE", fijo: Double = 12.0) =
        ReglaGuardada(id, clave, nivel, canal, pago, encendida, ReglaDeCobro("", 0.0, fijo, null, null, emptyList(), false, "BUYER", false, "PLATFORM", 0.16, true, false))

    @Test
    fun `el valor se dice como en el panel`() {
        assertEquals("10 % · mín $15 · máx $250", valorDeRegla(concepto(regla(min = "15", max = "250")).vigente))
        assertEquals("$150 por orden", valorDeRegla(concepto(regla(porcentaje = "0", fijo = "150", unidad = "ORDER")).vigente))
        assertEquals("2.9 % + $2.50", valorDeRegla(concepto(regla(porcentaje = "0.029", fijo = "2.5")).vigente))
        assertEquals("2 escalones", valorDeRegla(concepto(regla(escalones = """[{"upTo":500,"percent":0.1,"fixedAmount":0},{"upTo":null,"percent":0.08,"fixedAmount":0}]""")).vigente))
        assertEquals("Sin cargo", valorDeRegla(concepto(regla(porcentaje = "0")).vigente))
        assertEquals("Sin cargo", valorDeRegla(null))
    }

    @Test
    fun `quien paga`() {
        assertEquals("Paga el comprador", quienPaga(concepto(regla())))
        assertEquals("Paga el comprador, si lo elige", quienPaga(concepto(regla(opcional = true))))
        assertEquals("Lo absorbe el promotor", quienPaga(concepto(regla(paga = "PROMOTER", absorbe = true))))
        assertEquals("Paga el promotor", quienPaga(concepto(regla(paga = "PROMOTER"), "PROMOTER_COMMISSION")))
        assertEquals("Paga quien revende", quienPaga(concepto(regla(paga = "PROMOTER"), "RESALE_SELLER_FEE")))
    }

    @Test
    fun `las excepciones prefieren la de la organizacion y callan las apagadas`() {
        val c = concepto(regla(), taquilla = regla(porcentaje = "0.05"))
        val reglas = listOf(
            guardada("1", "PLATFORM", pago = "OXXO", fijo = 20.0),
            guardada("2", "ORGANIZATION", pago = "OXXO"),
            guardada("3", "ORGANIZATION", pago = "SPEI", encendida = false),
            guardada("4", "EVENT", pago = "CARD"),
        )
        assertEquals(listOf("Taquilla: 5 %", "OXXO: $12"), excepcionesDe(c, reglas))
        assertEquals(emptyList<String>(), excepcionesDe(concepto(regla(), taquilla = regla()), emptyList()))
    }

    @Test
    fun `lo que recibe el promotor descuenta comision e iva pero no el boleto`() {
        val s = parseSimulacion(
            """{"subtotal":500,"fees":50,"taxes":8,"total":558,"absorbedByPromoter":0,
            "buyerLines":[{"concept":"TICKET","label":"Boleto","quantity":1,"amount":500,"vat":0},{"concept":"SERVICE_FEE","label":"Cargo por servicio","quantity":1,"amount":50,"vat":8}],
            "promoterLines":[{"concept":"TICKET","label":"Boleto","quantity":1,"amount":500,"vat":0},{"concept":"PROMOTER_COMMISSION","label":"Comisión","quantity":1,"amount":25,"vat":4}]}""",
        )
        assertEquals(558.0, s.total, 0.001)
        assertEquals(471.0, s.recibeElPromotor, 0.001)
        assertEquals(2, s.delComprador.size)
    }

    @Test
    fun `el borrador ida y vuelta conserva la regla`() {
        val c = concepto(regla(porcentaje = "0.105", min = "15", max = "250"))
        val b = borradorDeCobro(c.vigente)
        assertEquals("10.5", b.porcentaje)
        assertTrue(faltasDeCobro(b).isEmpty())
        val o = cuerpoDeCobro(c, b)
        assertEquals(0.105, o.getDouble("percent"), 0.00001)
        assertEquals(0.0, o.getDouble("fixedAmount"), 0.0)
        assertEquals(15.0, o.getDouble("minAmount"), 0.0)
        assertEquals("ORGANIZATION", o.getString("scope"))
        assertTrue(o.isNull("channel"))
        assertTrue(o.isNull("tiers"))
    }

    @Test
    fun `dejar de absorber regresa el cargo al comprador`() {
        val c = concepto(regla(paga = "PROMOTER", absorbe = true))
        assertTrue(esDelComprador(c))
        val o = cuerpoDeCobro(c, borradorDeCobro(c.vigente).copy(loAbsorbeElPromotor = false))
        assertEquals("BUYER", o.getString("payer"))
        assertFalse(o.getBoolean("absorbedByPromoter"))
        val comision = concepto(regla(paga = "PROMOTER"), "PROMOTER_COMMISSION")
        assertFalse(esDelComprador(comision))
        assertEquals("PROMOTER", cuerpoDeCobro(comision, borradorDeCobro(comision.vigente)).getString("payer"))
    }

    @Test
    fun `las faltas se dicen por campo`() {
        val b = borradorDeCobro(concepto(regla()).vigente)
        assertEquals(setOf("porcentaje"), faltasDeCobro(b.copy(porcentaje = "120")).keys)
        assertEquals(setOf("maximo"), faltasDeCobro(b.copy(minimo = "50", maximo = "20")).keys)
        assertEquals(setOf("iva"), faltasDeCobro(b.copy(iva = "")).keys)
        val porEscalones = b.copy(forma = FormaDeCobro.ESCALONES)
        assertEquals(setOf("escalones"), faltasDeCobro(porEscalones).keys)
        assertTrue(faltasDeCobro(porEscalones.copy(escalones = listOf(EscalonEscrito("500", "10", "0"), EscalonEscrito("", "8", "0")))).isEmpty())
        assertEquals(setOf("escalones"), faltasDeCobro(porEscalones.copy(escalones = listOf(EscalonEscrito("", "10", "0"), EscalonEscrito("500", "8", "0")))).keys)
        assertEquals(setOf("escalones"), faltasDeCobro(porEscalones.copy(escalones = listOf(EscalonEscrito("500", "10", "0"), EscalonEscrito("300", "8", "0")))).keys)
    }

    @Test
    fun `se cambia la regla del mismo nivel y canal, nunca la de una forma de pago`() {
        val b = borradorDeCobro(concepto(regla()).vigente)
        val reglas = listOf(guardada("pago", "ORGANIZATION", pago = "OXXO"), guardada("web", "ORGANIZATION", canal = "WEB"), guardada("todas", "PLATFORM"))
        assertNull(reglaQueSeCambia("SERVICE_FEE", b, reglas))
        assertEquals("web", reglaQueSeCambia("SERVICE_FEE", b.copy(canal = "WEB"), reglas)?.id)
        assertEquals("todas", reglaQueSeCambia("SERVICE_FEE", b.copy(enTodaLaPlataforma = true), reglas)?.id)
    }

    @Test
    fun `de las tasas solo viaja lo que cambio y lo que el rol puede`() {
        val t = tasasCon(parseIvaDeCargos("""{"taxRate":0.16}"""), """{"commissionRate":"0.05","resaleCommission":0.08,"allowResale":true}""")
        val e = tasasParaEditar(t)
        assertEquals("5", e.comision)
        assertNull(cuerpoDeIva(t, e))
        assertNull(cuerpoDeComisiones(t, e, true))
        val otra = e.copy(iva = "8", comision = "6", permiteReventa = false)
        assertEquals(0.08, cuerpoDeIva(t, otra)!!.getDouble("taxRate"), 0.0001)
        assertEquals(setOf("commissionRate", "allowResale"), cuerpoDeComisiones(t, otra, true)!!.llaves())
        assertEquals(setOf("allowResale"), cuerpoDeComisiones(t, otra, false)!!.llaves())
        assertNull(tasasCon(0.16, null).comision)
    }

    @Test
    fun `quien ve y quien cambia`() {
        assertTrue(puedeVerCobros("admin"))
        assertFalse(puedeVerCobros("PROMOTER"))
        assertTrue(puedeVerCobros("FINANCE"))
        assertFalse(puedeCambiarCobros("FINANCE"))
        assertFalse(puedeCambiarComisiones("ADMIN"))
        assertTrue(puedeCambiarComisiones("SUPER_ADMIN"))
        assertEquals("12.5", soloNumero("12,5"))
        assertEquals("1.23", soloNumero("1.2.3"))
    }

    private fun JSONObject.llaves(): Set<String> = keys().asSequence().toSet()
}
