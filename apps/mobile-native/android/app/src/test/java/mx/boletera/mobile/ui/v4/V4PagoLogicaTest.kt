package mx.boletera.mobile.ui.v4

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class V4PagoLogicaTest {

    private val pesos: (Double) -> String = { mx.boletera.mobile.data.Dinero.pesosAuto(it) }

    @Test
    fun inicialesDelNombreOdelCorreo() {
        assertEquals("AL", V4PagoLogica.iniciales("Ana López Pérez", "ana@correo.com"))
        assertEquals("CP", V4PagoLogica.iniciales("Comprador de Prueba", ""))
        assertEquals("A", V4PagoLogica.iniciales("ana", "x@y.com"))
        assertEquals("M", V4PagoLogica.iniciales("   ", "mario@correo.com"))
        assertEquals("", V4PagoLogica.iniciales("", ""))
    }

    @Test
    fun elAnilloSeVaciaSinSalirseDeCeroAUno() {
        assertEquals(1f, V4PagoLogica.fraccion(600, 600), 0.0001f)
        assertEquals(0.5f, V4PagoLogica.fraccion(300, 600), 0.0001f)
        assertEquals(0f, V4PagoLogica.fraccion(0, 600), 0.0001f)
        assertEquals(0f, V4PagoLogica.fraccion(30, 0), 0.0001f)
        assertEquals(1f, V4PagoLogica.fraccion(900, 600), 0.0001f)
    }

    @Test
    fun conMenosDeDosMinutosVaARojo() {
        assertTrue(V4PagoLogica.porVencer(119))
        assertFalse(V4PagoLogica.porVencer(120))
    }

    @Test
    fun elRelojOcultaVenceOCorre() {
        assertEquals(V4PagoReloj.Oculto, V4PagoLogica.reloj(null, vencido = false))
        assertEquals(V4PagoReloj.Corriendo(580), V4PagoLogica.reloj(580, vencido = false))
        assertEquals(V4PagoReloj.Vencido, V4PagoLogica.reloj(0, vencido = true))
        assertEquals(V4PagoReloj.Vencido, V4PagoLogica.reloj(null, vencido = true))
    }

    @Test
    fun segundosHastaLeeLaHoraDelApartado() {
        val ahora = java.time.Instant.parse("2026-12-21T12:00:00Z").toEpochMilli()
        assertEquals(580, V4PagoLogica.segundosHasta("2026-12-21T12:09:40Z", ahora))
        assertEquals(0, V4PagoLogica.segundosHasta("2026-12-21T11:00:00Z", ahora))
        assertNull(V4PagoLogica.segundosHasta(null, ahora))
        assertNull(V4PagoLogica.segundosHasta("  ", ahora))
        assertNull(V4PagoLogica.segundosHasta("no es fecha", ahora))
    }

    @Test
    fun mmSsSiempreConDosDigitosDeSegundos() {
        assertEquals("9:40", V4PagoLogica.mmSs(580))
        assertEquals("0:05", V4PagoLogica.mmSs(5))
        assertEquals("15:00", V4PagoLogica.mmSs(900))
        assertEquals("0:00", V4PagoLogica.mmSs(-3))
    }

    @Test
    fun losPlanesSiempreEmpiezanEnUnPagoYSinRepetir() {
        assertEquals(listOf(1, 3, 6, 9, 12), V4PagoLogica.planes(listOf(12, 3, 9, 6, 1)))
        assertEquals(listOf(1, 3, 6), V4PagoLogica.planes(listOf(3, 3, 6)))
        assertEquals(listOf(1), V4PagoLogica.planes(emptyList()))
        assertEquals(listOf(1, 6), V4PagoLogica.planes(listOf(0, 6, 1)))
    }

    @Test
    fun etiquetasYCuotas() {
        assertEquals("1 pago", V4PagoLogica.etiquetaDePlan(1))
        assertEquals("3 meses", V4PagoLogica.etiquetaDePlan(3))
        assertEquals(3348.0, V4PagoLogica.cuota(3348.0, 1), 0.001)
        assertEquals(1116.0, V4PagoLogica.cuota(3348.0, 3), 0.001)
        assertEquals(558.0, V4PagoLogica.cuota(3348.0, 6), 0.001)
    }

    @Test
    fun losMetodosHablanComoLaPersona() {
        assertEquals("Tarjeta", V4PagoLogica.nombreDeMetodo("CARD"))
        assertEquals("Transferencia SPEI", V4PagoLogica.nombreDeMetodo("spei"))
        assertEquals("Efectivo en OXXO", V4PagoLogica.nombreDeMetodo("OXXO"))
        assertEquals("PAYPAL", V4PagoLogica.nombreDeMetodo("PAYPAL"))
        assertEquals("Pagas en la página de tu banco", V4PagoLogica.detalleDeMetodo("CARD"))
        assertEquals("Te damos una referencia", V4PagoLogica.detalleDeMetodo("SPEI"))
        assertEquals("tarjeta", V4PagoLogica.claveDeIcono("CARD"))
        assertEquals("spei", V4PagoLogica.claveDeIcono("SPEI"))
        assertEquals("oxxo", V4PagoLogica.claveDeIcono("OXXO"))
        assertEquals("tarjeta", V4PagoLogica.claveDeIcono("OTRO"))
    }

    @Test
    fun resumenDeBoletos() {
        assertEquals("1 boleto · General", V4PagoLogica.resumenDeBoletos(1, "General"))
        assertEquals("2 boletos · Platea baja", V4PagoLogica.resumenDeBoletos(2, " Platea baja "))
        assertEquals("3 boletos", V4PagoLogica.resumenDeBoletos(3, ""))
        assertEquals("1 boleto", V4PagoLogica.resumenDeBoletos(0, ""))
    }

    @Test
    fun elDesgloseOmiteLasLineasEnCero() {
        val completo = V4PagoLogica.desglose("2 boletos · Platea baja", 3000.0, 300.0, 48.0, 0.0, pesos)
        assertEquals(listOf("2 boletos · Platea baja", "Cargo por servicio", "IVA"), completo.map { it.titulo })
        assertEquals(listOf("$3,000", "$300", "$48"), completo.map { it.valor })
        assertTrue(completo.none { it.descuento })

        val conDescuento = V4PagoLogica.desglose("1 boleto", 1500.0, 0.0, 0.0, 150.0, pesos)
        assertEquals(listOf("1 boleto", "Descuento aplicado"), conDescuento.map { it.titulo })
        assertEquals("−$150", conDescuento.last().valor)
        assertTrue(conDescuento.last().descuento)
    }

    @Test
    fun elBotonDiceLoQuePasa() {
        assertEquals("Procesando…", V4PagoLogica.textoDelBoton(true, false, false, "CARD", "$100.00"))
        assertEquals("Calculando el total…", V4PagoLogica.textoDelBoton(false, true, false, "CARD", "$100.00"))
        assertEquals("El apartado venció", V4PagoLogica.textoDelBoton(false, false, true, "CARD", "$100.00"))
        assertEquals("Pagar $3,348.00", V4PagoLogica.textoDelBoton(false, false, false, "CARD", "$3,348.00"))
        assertEquals("Generar referencia", V4PagoLogica.textoDelBoton(false, false, false, "SPEI", "$3,348.00"))
        assertEquals("Generar referencia", V4PagoLogica.textoDelBoton(false, false, false, "OXXO", "$3,348.00"))
    }

    @Test
    fun elMotivoDelBloqueoSoloSaleCuandoNoSeVeEnOtraParte() {
        assertEquals("El apartado venció. Vuelve al evento para elegir otra vez.", V4PagoLogica.motivoDelBloqueo(true, false, false))
        assertNull(V4PagoLogica.motivoDelBloqueo(false, true, true))
        assertEquals("Escribe tu nombre y un correo válido para continuar.", V4PagoLogica.motivoDelBloqueo(false, false, true))
        assertNull(V4PagoLogica.motivoDelBloqueo(false, false, false))
    }

    @Test
    fun resumenDePago() {
        assertEquals("Pagas con tarjeta", V4PagoLogica.resumenDePago("CARD", 1))
        assertEquals("Pagas con tarjeta · 6 meses sin intereses", V4PagoLogica.resumenDePago("CARD", 6))
        assertEquals("Pagas con transferencia SPEI", V4PagoLogica.resumenDePago("SPEI", 1))
        assertEquals("Pagas en efectivo en OXXO", V4PagoLogica.resumenDePago("OXXO", 1))
    }
}
