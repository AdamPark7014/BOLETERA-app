package mx.boletera.mobile.ui.v4

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Los textos y el anillo del Boleto v4. */
class V4BoletoLogicaTest {
    @Test
    fun laUbicacionCortaLlevaZonaYFilaYCaeAlTextoDeSiempre() {
        assertEquals("Platea baja · Fila F", V4BoletoLogica.ubicacionCorta("Platea baja", "F", "Platea baja · Fila F · Asiento 11"))
        assertEquals("Platea baja", V4BoletoLogica.ubicacionCorta(" Platea baja ", null, "x"))
        assertEquals("Fila B", V4BoletoLogica.ubicacionCorta(null, "B", "x"))
        assertEquals("Admisión general", V4BoletoLogica.ubicacionCorta(null, " ", "Admisión general"))
    }

    @Test
    fun unBoletoDePisoDiceSoloAdmisionGeneralYNoFilaGeneralAsientoUno() {
        assertEquals("Admisión general", V4BoletoLogica.ubicacionCorta("General", "GENERAL", "General · Fila GENERAL · Asiento 1"))
        assertEquals("Pista · Admisión general", V4BoletoLogica.ubicacionCorta("Pista", "GA", "x"))
        assertEquals(listOf("Entrada" to "Admisión general"), V4BoletoLogica.celdas("General", "GENERAL", "1", null, null))
        assertEquals(
            listOf("Zona" to "Pista", "Acceso" to "Admisión general", "Puerta" to "3"),
            V4BoletoLogica.celdas("Pista", "GENERAL", "7", "3", null),
        )
        // Con butaca numerada sigue como siempre.
        assertEquals(
            listOf("Zona" to "Platea", "Fila" to "B", "Asiento" to "12"),
            V4BoletoLogica.celdas("Platea", "B", "12", "3", "Niño"),
        )
        // Sin fila (ni marca) tampoco se inventa nada: lo de siempre.
        assertEquals(listOf("Zona" to "General"), V4BoletoLogica.celdas(" ", "", null, null, null))
    }

    @Test
    fun elAnilloSeVaciaDeUnoACeroSinSalirseDeRango() {
        assertEquals(1f, V4BoletoLogica.avance(15_000, 15), 0.0001f)
        assertEquals(0.5f, V4BoletoLogica.avance(7_500, 15), 0.0001f)
        assertEquals(0f, V4BoletoLogica.avance(-20, 15), 0.0001f)
        assertEquals(1f, V4BoletoLogica.avance(99_000, 15), 0.0001f)
        assertEquals(0f, V4BoletoLogica.avance(5_000, 0), 0.0001f)
    }

    @Test
    fun losSegundosSeRedondeanHaciaArribaYNuncaDicenCero() {
        assertEquals(15, V4BoletoLogica.segundosQueFaltan(15_000))
        assertEquals(15, V4BoletoLogica.segundosQueFaltan(14_001))
        assertEquals(14, V4BoletoLogica.segundosQueFaltan(14_000))
        assertEquals(1, V4BoletoLogica.segundosQueFaltan(1))
        assertEquals(1, V4BoletoLogica.segundosQueFaltan(0))
    }

    @Test
    fun elAnilloPasaAAmbarEnLosUltimosTresSegundos() {
        assertTrue(V4BoletoLogica.porVencer(3))
        assertTrue(V4BoletoLogica.porVencer(1))
        assertFalse(V4BoletoLogica.porVencer(4))
    }

    @Test
    fun laLineaDeEstadoDiceLaVerdadDeLaConexion() {
        assertEquals("Listo para entrar, con o sin señal", V4BoletoLogica.listo(true))
        assertEquals("Sin conexión · copia guardada", V4BoletoLogica.listo(false))
        assertEquals("funciona sin internet", V4BoletoLogica.conexion(true))
        assertEquals("Sin conexión · copia guardada", V4BoletoLogica.conexion(false))
        assertEquals("En vivo. Se renueva en 9 segundos. Funciona sin internet.", V4BoletoLogica.vozDelEstado(9, true))
        assertEquals("En vivo. Se renueva en 9 segundos. Sin conexión, copia guardada.", V4BoletoLogica.vozDelEstado(9, false))
    }

    @Test
    fun elTitularCaeAlDeLaSesionYDespuesAlTextoGeneral() {
        assertEquals("Ana López", V4BoletoLogica.titular("Ana López", "Luis"))
        assertEquals("Luis", V4BoletoLogica.titular("  ", "Luis"))
        assertEquals("Luis", V4BoletoLogica.titular(null, " Luis "))
        assertEquals("Titular de la cuenta", V4BoletoLogica.titular(null, null))
    }

    @Test
    fun elNombreDelEventoSeParteEnTituloYSubtitulo() {
        assertEquals("Daniel Boaventura" to "En Casa Tour", V4BoletoLogica.partirTitulo("Daniel Boaventura · En Casa Tour"))
        assertEquals("Gala" to "Foro Central", V4BoletoLogica.partirTitulo("Gala — Foro Central"))
        assertEquals("Rock" to "Noche 2", V4BoletoLogica.partirTitulo("Rock - Noche 2"))
        val sinCorte = V4BoletoLogica.partirTitulo("  Solo un título ")
        assertEquals("Solo un título", sinCorte.first)
        assertNull(sinCorte.second)
        assertNull(V4BoletoLogica.partirTitulo("Evento · ").second)
    }

    @Test
    fun laPistaDeLosPuntosSoloHablaConVariosBoletos() {
        assertEquals("Boleto 1 de 2. Desliza para ver los demás.", V4BoletoLogica.pistaDeDeslizar(1, 2))
        assertEquals("Tu boleto", V4BoletoLogica.pistaDeDeslizar(1, 1))
    }

    @Test
    fun elTipoDeBoletoSoloSeEnseniaSiDiceAlgoNuevo() {
        assertNull(V4BoletoLogica.tipoVisible(null, "Platea"))
        assertNull(V4BoletoLogica.tipoVisible("  ", "Platea"))
        assertNull(V4BoletoLogica.tipoVisible("General", null))
        assertNull(V4BoletoLogica.tipoVisible("Admisión general", null))
        assertNull(V4BoletoLogica.tipoVisible("platea", "Platea"))
        assertEquals("VIP", V4BoletoLogica.tipoVisible(" VIP ", "Platea"))
    }
}
