package mx.boletera.mobile.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Los planes de membresía, qué puede hacer la cuenta con cada uno y los textos del pago. */
class MembresiaTest {
    private val planes = parsePlanesDeMembresia(
        """{"organization":{"name":"Black"},"plans":[
        {"id":"a","name":"Black","price":"1499.00","currency":"MXN","billingPeriod":"ANNUAL","soldOut":false,"benefits":[
          {"id":"b1","name":"Preventa","type":"PRESALE","description":"24 horas antes","redemptionLimit":null},
          {"id":"b2","name":"Fila rápida","type":"ACCESO","description":null,"redemptionLimit":1},
          {"id":"b3","type":"SIN_NOMBRE"}]},
        {"id":"t","name":"Black temporada","price":"999","billingPeriod":"SEASON","soldOut":true,"benefits":[]},
        {"name":"Sin id","price":"1"},{"id":"x","name":"Sin precio","price":null}]}""",
    )

    private fun mia(estado: String, renovar: Boolean, plan: String = "a") = parseMisMembresias(
        """{"memberships":[{"id":"m","status":"$estado","organizationName":"Black","canRenew":$renovar,"expiresAt":"2027-12-12T18:00:00.000Z",
        "plan":{"id":"$plan","name":"Black","billingPeriod":"ANNUAL","price":"1499"}}],"pending":[]}""",
    )

    @Test
    fun `lee los planes y salta los que no se pueden vender`() {
        assertEquals(listOf("a", "t"), planes.map { it.id })
        assertEquals(1499.0, planes[0].precio, 0.0)
        assertEquals(listOf("Preventa", "Fila rápida"), planes[0].beneficios.map { it.nombre })
        assertNull(planes[0].beneficios[0].limite)
        assertTrue(planes[1].sinCupo)
    }

    @Test
    fun `la situacion sigue lo que hace valer el API`() {
        val a = planes[0]
        assertEquals(SituacionDePlan.Disponible, situacionDePlan(a, null))
        assertEquals(SituacionDePlan.Vigente, situacionDePlan(a, mia("ACTIVE", false)))
        assertEquals(SituacionDePlan.PorRenovar, situacionDePlan(a, mia("ACTIVE", true)))
        assertEquals(SituacionDePlan.PorRenovar, situacionDePlan(a, mia("EXPIRED", true)))
        assertEquals(SituacionDePlan.Cancelada, situacionDePlan(a, mia("CANCELLED", false)))
        assertEquals(SituacionDePlan.SinCupo, situacionDePlan(planes[1], null))
        // Quien ya está dentro renueva aunque el plan esté lleno; quien dejó vencer la suya, no.
        assertEquals(SituacionDePlan.PorRenovar, situacionDePlan(planes[1], mia("ACTIVE", true, "t")))
        assertEquals(SituacionDePlan.SinCupo, situacionDePlan(planes[1], mia("EXPIRED", true, "t")))
        assertFalse(sePuedePagar(SituacionDePlan.Vigente))
    }

    @Test
    fun `queda elegido el tocado, o el primero que se puede pagar`() {
        assertEquals("t", planElegido(planes, "t", null)?.id)
        assertEquals("a", planElegido(planes, null, null)?.id)
        assertEquals("a", planElegido(planes.reversed(), null, null)?.id)
        assertEquals("t", planElegido(planes.drop(1), null, null)?.id)
        assertNull(planElegido(emptyList(), "a", null))
    }

    @Test
    fun `la linea del plan dice cada cuando y hasta cuando`() {
        assertEquals("Al año", lineaDePlan(planes[0], null))
        assertEquals("Por temporada", lineaDePlan(planes[1], null))
        assertEquals("Al año · vence el 12 dic 2027", lineaDePlan(planes[0], mia("ACTIVE", false)))
        assertEquals("Al año · venció el 12 dic 2027", lineaDePlan(planes[0], mia("EXPIRED", true)))
    }

    @Test
    fun `cada beneficio con su icono y sus usos`() {
        val (preventa, fila) = planes[0].beneficios
        assertEquals("recordatorios", iconoDeBeneficio(preventa.tipo, preventa.nombre))
        assertEquals("puerta", iconoDeBeneficio(fila.tipo, fila.nombre))
        assertEquals("cupones", iconoDeBeneficio("", "10 % de descuento"))
        assertEquals("cortesia", iconoDeBeneficio("", "Cortesía de cumpleaños"))
        assertEquals("abonos", iconoDeBeneficio("OTRO", "Trato especial"))
        assertEquals("24 horas antes", detalleDeBeneficio(preventa))
        assertEquals("1 uso", detalleDeBeneficio(fila))
    }

    @Test
    fun `la compra se lee como un pago de una membresia`() {
        val c = parseCompraDeMembresia(
            """{"id":"1","publicId":"MEM-1","status":"PENDING","kind":"NEW","planName":"Black","amount":"1499","currency":"MXN",
            "paymentMethod":"SPEI","expiresAt":"2026-12-28T18:00:00.000Z","payment":{"redirectUrl":null,"reference":null,"clabe":"646","concept":"MEM1","demo":false}}""",
        )
        assertEquals("Black", c.nombre)
        assertEquals(1, c.cantidad)
        assertEquals("646", c.clabe)
        assertFalse(debeAbrirBanco(c))
        assertTrue(mensajeDePagoDeMembresia(c).contains("La membresía se activa sola"))
        assertTrue(mensajeDePagoDeMembresia(c.copy(estado = EstadoCompraAbono.Pagada)).contains("ya está activa"))
    }
}
