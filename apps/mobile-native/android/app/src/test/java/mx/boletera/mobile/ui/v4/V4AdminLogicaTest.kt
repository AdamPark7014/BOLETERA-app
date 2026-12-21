package mx.boletera.mobile.ui.v4

import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.Riesgo
import mx.boletera.mobile.data.SeccionDeOrdenes
import mx.boletera.mobile.data.SentidoDelta
import mx.boletera.mobile.ui.admin.EtiquetaEvento
import mx.boletera.mobile.ui.admin.TonoEtiqueta
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Lógica pura del admin v4: lo que dicen las cabeceras, los tonos, las cifras compactas y las proporciones del embudo. */
class V4AdminLogicaTest {
    @Test
    fun elSaludoUsaElPrimerNombreYSinNombreDiceHoy() {
        assertEquals("Hola, Mariana", v4TituloDeHoy("Mariana López"))
        assertEquals("Hola, Mariana", v4TituloDeHoy("  Mariana  "))
        assertEquals("Hoy", v4TituloDeHoy(null))
        assertEquals("Hoy", v4TituloDeHoy("   "))
    }

    @Test
    fun elSubtituloJuntaOrganizacionYFechaSinSobrantes() {
        assertEquals("Black Ticket · sábado 20 de febrero", v4SubtituloDeHoy("Black Ticket", "sábado 20 de febrero"))
        assertEquals("sábado 20 de febrero", v4SubtituloDeHoy(null, "sábado 20 de febrero"))
        assertEquals("sábado 20 de febrero", v4SubtituloDeHoy("  ", "sábado 20 de febrero"))
    }

    @Test
    fun cadaEtiquetaDeEventoTieneSuTono() {
        assertEquals(V4Tono.Info, v4TonoDeEtiqueta(EtiquetaEvento(Riesgo.AL_CORRIENTE.etiqueta, TonoEtiqueta.EXITO)))
        assertEquals(V4Tono.Ok, v4TonoDeEtiqueta(EtiquetaEvento("Adelantado", TonoEtiqueta.EXITO)))
        assertEquals(V4Tono.Ok, v4TonoDeEtiqueta(EtiquetaEvento("Agotado", TonoEtiqueta.EXITO)))
        assertEquals(V4Tono.Atencion, v4TonoDeEtiqueta(EtiquetaEvento("Vigilar", TonoEtiqueta.AVISO)))
        assertEquals(V4Tono.Error, v4TonoDeEtiqueta(EtiquetaEvento("Atrasado", TonoEtiqueta.PELIGRO)))
        assertEquals(V4Tono.Neutro, v4TonoDeEtiqueta(EtiquetaEvento("Borrador", TonoEtiqueta.SUAVE)))
    }

    @Test
    fun elMatizDeUnaClaveEsEstableYCaeEnElCirculo() {
        val a = v4MatizDe("evt-1")
        assertEquals(a, v4MatizDe("evt-1"), 0f)
        assertTrue(a in 0f..359f)
        assertNotEquals(v4MatizDe("evt-1"), v4MatizDe("evt-2"))
        assertTrue(v4MatizDe("") in 0f..359f)
    }

    @Test
    fun elDineroCompactoNoPierdeLaEscala() {
        assertEquals("$0", v4DineroCompacto(0.0))
        assertEquals("$850", v4DineroCompacto(850.0))
        assertEquals("$12.5 k", v4DineroCompacto(12_500.0))
        assertEquals("$242 k", v4DineroCompacto(242_000.0))
        assertEquals("$3 k", v4DineroCompacto(3_000.0))
        assertEquals("$1.3 M", v4DineroCompacto(1_300_000.0))
        assertEquals("−$12.5 k", v4DineroCompacto(-12_500.0))
        assertEquals("$0", v4DineroCompacto(Double.NaN))
    }

    @Test
    fun elPorcentajeDelEmbudoLlevaUnDecimalSoloSiEsChico() {
        assertEquals("7.1 %", v4PorcentajeDe(71, 1000))
        assertEquals("64 %", v4PorcentajeDe(64, 100))
        assertEquals("91 %", v4PorcentajeDe(91, 100))
        assertEquals("100 %", v4PorcentajeDe(5, 5))
        assertNull(v4PorcentajeDe(5, 0))
    }

    @Test
    fun lasBarrasDelEmbudoNuncaDesaparecenSiTienenDatos() {
        assertEquals(1f, v4AnchoDeEmbudo(900, 900), 0f)
        assertEquals(0.5f, v4AnchoDeEmbudo(450, 900), 0.0001f)
        assertEquals(0.06f, v4AnchoDeEmbudo(1, 10_000), 0f)
        assertEquals(0f, v4AnchoDeEmbudo(0, 900), 0f)
        assertEquals(0f, v4AnchoDeEmbudo(10, 0), 0f)
        assertEquals(1f, v4AnchoDeEmbudo(2_000, 900), 0f)
    }

    @Test
    fun cuandoFueUnaOrdenDiceHoyAyerOLaFecha() {
        // 20 de febrero de 2027, 21:41 en México (UTC-6) = 21 de febrero 03:41 UTC.
        val ahora = FormatoEquipo.parseInstante("2027-02-21T03:41:00Z")!!
        assertTrue(v4CuandoDeOrden("2027-02-21T03:36:00Z", ahora).startsWith("hoy "))
        assertTrue(v4CuandoDeOrden("2027-02-20T03:36:00Z", ahora).startsWith("ayer "))
        assertTrue(v4CuandoDeOrden("2027-02-10T18:00:00Z", ahora).contains("feb"))
        assertEquals("", v4CuandoDeOrden(null, ahora))
        assertEquals("", v4CuandoDeOrden("no es fecha", ahora))
    }

    @Test
    fun elAnilloSeLeeConSuRotuloYElRitmoEsperado() {
        assertEquals("72 % vendido, esperado por la fecha 68 %", v4DescripcionDeAnillo(72, "vendido", 68))
        assertEquals("72 % vendido", v4DescripcionDeAnillo(72, "vendido", null))
    }

    @Test
    fun elSegmentadoDeOrdenesSoloTraeLasSeccionesDelRol() {
        assertEquals(listOf("Órdenes"), v4EtiquetasDeSecciones(listOf(SeccionDeOrdenes.ORDENES)))
        assertEquals(
            listOf("Órdenes", "Reembolsos", "Compradores"),
            v4EtiquetasDeSecciones(listOf(SeccionDeOrdenes.ORDENES, SeccionDeOrdenes.REEMBOLSOS, SeccionDeOrdenes.COMPRADORES)),
        )
    }

    @Test
    fun lasCifrasDeHoyVanEnTresColumnasSoloSiCaben() {
        assertEquals(3, v4ColumnasDeCifras(390, letraGrande = false))
        assertEquals(3, v4ColumnasDeCifras(360, letraGrande = false))
        assertEquals(1, v4ColumnasDeCifras(320, letraGrande = false))
        assertEquals(1, v4ColumnasDeCifras(390, letraGrande = true))
    }

    @Test
    fun elCambioSeSeparaDeSuFlecha() {
        assertEquals(SentidoDelta.SUBE to "12 %", v4SeparaCambio("▲ 12 %"))
        assertEquals(SentidoDelta.BAJA to "8 %", v4SeparaCambio("▼ 8 %"))
        assertEquals(SentidoDelta.IGUAL to "Antes: $60", v4SeparaCambio("Antes: $60"))
        assertEquals(SentidoDelta.IGUAL to "Sin ventas antes", v4SeparaCambio("Sin ventas antes"))
    }

    @Test
    fun laCuentaDeUnaFilaPasaALaInsigniaYElTituloQuedaLimpio() {
        assertEquals("Reembolsos por aprobar" to 3, v4TituloSinCuenta("3 reembolsos por aprobar", 3))
        assertEquals("Orden cobrada sin boletos" to 1, v4TituloSinCuenta("1 orden cobrada sin boletos", 1))
        // Si el título no empieza con la cuenta (una alerta de inventario) se deja igual.
        assertEquals("Zona Luneta por agotarse" to null, v4TituloSinCuenta("Zona Luneta por agotarse", 2))
        assertEquals("Todo bien" to null, v4TituloSinCuenta("Todo bien", 0))
    }

    @Test
    fun cadaFilaDePorAtenderTieneSuModuloYLasAlertasCaenEnEventos() {
        assertEquals("a_sinboletos", v4ModuloDeAtencion("sin-emitir"))
        assertEquals("a_contracargos", v4ModuloDeAtencion("disputas"))
        assertEquals("a_reembolsos", v4ModuloDeAtencion("reembolsos"))
        assertEquals("a_atorados", v4ModuloDeAtencion("trabados"))
        assertEquals("eventos", v4ModuloDeAtencion("atrasados"))
        assertEquals("eventos", v4ModuloDeAtencion("inv-123"))
    }

    @Test
    fun soloWebAppYTaquillaAbrenSuListaDeOrdenes() {
        assertEquals("WEB", v4CanalDeOrden("web"))
        assertEquals("MOBILE", v4CanalDeOrden("app"))
        assertEquals("TAQUILLA", v4CanalDeOrden("taquilla"))
        assertNull(v4CanalDeOrden("other"))
    }
}
