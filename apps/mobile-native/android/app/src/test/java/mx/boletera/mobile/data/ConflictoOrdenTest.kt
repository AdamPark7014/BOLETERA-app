package mx.boletera.mobile.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ConflictoOrdenTest {
    private val conRetomar = """
        {"statusCode":409,"code":"HOLDS_IN_ANOTHER_ORDER","message":"Esos lugares ya están en otra compra en curso.",
         "resume":{"publicId":"BT-123","status":"PENDING","accessToken":"tok-nuevo",
         "paymentAction":{"gateway":"CENTUMPAY","redirectUrl":"https://pago.example/x","reference":"R-9","status":"PENDING",
         "metadata":{"clabe":"646180157000000004","concept":"BT123"}}}}
    """.trimIndent()

    @Test
    fun lugaresEnOtraOrdenConPruebaDeDuenoTraeLaOrdenPropia() {
        val c = interpretarConflictoDeOrden(409, conRetomar) as ConflictoDeOrden.LugaresEnOtraOrden
        val o = c.retomar!!
        assertEquals("BT-123", o.publicId)
        assertEquals("tok-nuevo", o.accessToken)
        assertEquals("https://pago.example/x", o.paymentAction?.redirectUrl)
        assertEquals("646180157000000004", o.paymentAction?.clabe)
        assertEquals("BT123", o.paymentAction?.concept)
        // Se retoma como si se acabara de crear: no hay total que enseñar.
        val creada = o.comoOrdenCreada()
        assertEquals("BT-123", creada.publicId)
        assertNull(creada.totalAmount)
    }

    @Test
    fun lugaresEnOtraOrdenSinPruebaNoTraeNadaDeLaOrdenAjena() {
        val c = interpretarConflictoDeOrden(409, """{"statusCode":409,"code":"HOLDS_IN_ANOTHER_ORDER","message":"x"}""")
        assertTrue(c is ConflictoDeOrden.LugaresEnOtraOrden)
        assertNull((c as ConflictoDeOrden.LugaresEnOtraOrden).retomar)
        // Un resume sin publicId tampoco sirve para retomar nada.
        val sinId = interpretarConflictoDeOrden(409, """{"code":"HOLDS_IN_ANOTHER_ORDER","resume":{"status":"PENDING"}}""")
        assertNull((sinId as ConflictoDeOrden.LugaresEnOtraOrden).retomar)
    }

    @Test
    fun elTotalCambioTraeAntesYAhora() {
        val c = interpretarConflictoDeOrden(409, """{"code":"ORDER_TOTAL_CHANGED","expectedTotal":558,"total":589.9,"currency":"MXN"}""")
        assertEquals(ConflictoDeOrden.TotalCambio(558.0, 589.9, "MXN"), c)
        // Los importes pueden llegar como texto.
        val t = interpretarConflictoDeOrden(409, """{"code":"ORDER_TOTAL_CHANGED","expectedTotal":"558.00","total":"589.90"}""")
        assertEquals(ConflictoDeOrden.TotalCambio(558.0, 589.9, null), t)
    }

    @Test
    fun sinLosDosImportesElTotalCambiadoSeQuedaEnErrorGenerico() {
        assertNull(interpretarConflictoDeOrden(409, """{"code":"ORDER_TOTAL_CHANGED","total":600}"""))
        assertNull(interpretarConflictoDeOrden(409, """{"code":"ORDER_TOTAL_CHANGED","expectedTotal":"","total":1}"""))
        assertNull(interpretarConflictoDeOrden(409, """{"code":"ORDER_TOTAL_CHANGED","expectedTotal":"x","total":1}"""))
        assertNull(interpretarConflictoDeOrden(409, """{"code":"ORDER_TOTAL_CHANGED","expectedTotal":null,"total":1}"""))
    }

    @Test
    fun loQueNoSonEstosDosCasosNoSeInterpreta() {
        assertNull(interpretarConflictoDeOrden(409, """{"code":"OTRA_COSA","total":1,"expectedTotal":2}"""))
        assertNull(interpretarConflictoDeOrden(409, """{"message":"Invalid or expired holds"}"""))
        // Solo un 409 cuenta, aunque el cuerpo traiga el código.
        assertNull(interpretarConflictoDeOrden(400, conRetomar))
        assertNull(interpretarConflictoDeOrden(409, null))
        assertNull(interpretarConflictoDeOrden(409, ""))
        assertNull(interpretarConflictoDeOrden(409, "no es json"))
    }

    private val pesos: (Double) -> String = { "$" + "%.2f".format(java.util.Locale.US, it) }

    @Test
    fun losTextosDeLosAvisosSonLosDeLaWeb() {
        val propia = avisoDeConflicto(interpretarConflictoDeOrden(409, conRetomar)!!, pesos)
        assertEquals("Ya tienes una compra en proceso", propia.titulo)
        assertEquals("Continúa con ella para no perder tus lugares.", propia.detalle)
        assertTrue(propia.continuarCompra)
        assertFalse(propia.elegirDeNuevo)

        val ajena = avisoDeConflicto(ConflictoDeOrden.LugaresEnOtraOrden(null), pesos)
        assertEquals("Alguien más está comprando estos lugares", ajena.titulo)
        assertEquals("Elige otros para continuar.", ajena.detalle)
        assertTrue(ajena.elegirDeNuevo)
        assertFalse(ajena.continuarCompra)
        assertEquals("Elegir otros lugares", ajena.etiquetaElegir)

        val total = avisoDeConflicto(ConflictoDeOrden.TotalCambio(558.0, 589.9, "MXN"), pesos)
        assertEquals("El total cambió", total.titulo)
        assertEquals("De $558.00 a $589.90. Toca Pagar otra vez para confirmar.", total.detalle)
        assertTrue(total.soloAviso)
        assertFalse(total.elegirDeNuevo)
        assertFalse(total.continuarCompra)
        assertNotNull(total.etiquetaElegir)
    }

    @Test
    fun ordenOcupadaSeReconocePorCodigoYNoPorTexto() {
        assertTrue(esOrdenOcupada(409, """{"statusCode":409,"code":"ORDER_ACCESS_BUSY","message":"Intenta de nuevo"}"""))
        assertFalse(esOrdenOcupada(409, """{"code":"HOLDS_IN_ANOTHER_ORDER"}"""))
        assertFalse(esOrdenOcupada(500, """{"code":"ORDER_ACCESS_BUSY"}"""))
        assertFalse(esOrdenOcupada(409, null))
        assertFalse(esOrdenOcupada(409, "no es json"))
        // No es de los dos conflictos que se le enseñan a la persona: el reintento lo resuelve sin ruido.
        assertNull(interpretarConflictoDeOrden(409, """{"code":"ORDER_ACCESS_BUSY"}"""))
    }

    @Test
    fun elViejoApartadoVencidoSigueIgual() {
        val v = avisoDeFalloDePago("Invalid or expired holds")!!
        assertEquals(CausaDePago.APARTADO_VENCIDO, v.causa)
        assertTrue(v.elegirDeNuevo)
        assertEquals("Elegir lugares de nuevo", v.etiquetaElegir)
        assertFalse(v.soloAviso)
    }
}
