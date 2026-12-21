package mx.boletera.mobile.ui.taquilla

import mx.boletera.mobile.data.DENOMINACIONES
import mx.boletera.mobile.data.montoDeTexto
import mx.boletera.mobile.data.totalDeDenominaciones
import mx.boletera.mobile.ui.v4.V4Paleta
import mx.boletera.mobile.ui.v4.pielDeV4
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Taquilla con el diseño v4 (21-12-2026): lo que se calcula sin pintar nada. */
class TaquillaV4Test {

    // ── Cierre: contar por billetes y «Teclear el total» dan el mismo resultado ──

    @Test
    fun elTotalPorBilletesSeConvierteEnUnMontoTecleableSinPerderCentavos() {
        assertEquals("1250", textoDeMontoContado(1250.0))
        assertEquals("1250.5", textoDeMontoContado(1250.5))
        assertEquals("9420", textoDeMontoContado(9420.0))
        assertEquals("0", textoDeMontoContado(0.0))
        assertEquals("0.3", textoDeMontoContado(0.1 + 0.2))
    }

    @Test
    fun pasarDeBilletesAlTotalTecleadoDaLaMismaCifra() {
        val conteo = mapOf(1000.0 to 9, 200.0 to 2, 10.0 to 2, 5.0 to 0)
        val porBilletes = totalDeDenominaciones(conteo)
        assertEquals(9420.0, porBilletes, 0.0)
        // Lo que queda tecleado se lee con las mismas reglas que el teclado de la caja y es la misma cantidad.
        assertEquals(porBilletes, montoDeTexto(textoDeMontoContado(porBilletes))!!, 0.0)
    }

    @Test
    fun cadaDenominacionAportaSuValor() {
        DENOMINACIONES.forEach { d ->
            assertEquals(d * 3, totalDeDenominaciones(mapOf(d to 3)), 0.0)
        }
    }

    // ── Cabecera: chip de caja abierta ──

    @Test
    fun elChipDiceLaHoraDeMexicoDelTurno() {
        // 00:00 UTC del 21 de diciembre = 18:00 del día 20 en Ciudad de México (sin horario de verano).
        assertEquals("Caja abierta · 18:00", chipDeTurno("2026-12-21T00:00:00.000Z"))
    }

    @Test
    fun sinLaHoraDelServidorElChipNoInventaUna() {
        assertEquals("Caja abierta", chipDeTurno(null))
        assertEquals("Caja abierta", chipDeTurno(""))
        assertEquals("Caja abierta", chipDeTurno("no es una fecha"))
    }

    // ── Puente de color: la piel de siempre con los colores del sistema nuevo ──

    @Test
    fun enMarfilLaTarjetaDeAccionEsNegraConLetraChampana() {
        val p = pielDeV4(V4Paleta.Marfil)
        assertFalse(p.oscura)
        assertEquals(V4Paleta.Marfil.bg, p.fondo)
        assertEquals(V4Paleta.Marfil.card, p.superficie)
        assertEquals(V4Paleta.Marfil.ink, p.destacado)
        assertEquals(V4Paleta.Marfil.onInk, p.sobreDestacado)
        assertEquals(V4Paleta.Marfil.goldText, p.acento)
    }

    @Test
    fun enNocheLoDestacadoSeLevantaYElAcentoEsElChampana() {
        val p = pielDeV4(V4Paleta.Noche)
        assertTrue(p.oscura)
        assertEquals(V4Paleta.Noche.card2, p.destacado)
        assertEquals(V4Paleta.Noche.ink, p.acento)
        assertEquals(V4Paleta.Noche.ok, p.exito)
        assertEquals(V4Paleta.Noche.bad, p.peligro)
    }

    @Test
    fun laTabletVerticalEsUnaColumnaYLaHorizontalDosPaneles() {
        // iPad/tablet 820x1180 en vertical: una sola columna ancha (diseño 94), aunque la regla vieja de dosPaneles diga que sí.
        assertTrue(Disposicion(820, 1180, false).tabletVertical)
        assertFalse(Disposicion(1180, 820, false).tabletVertical)
        assertTrue(Disposicion(1180, 820, false).dosPaneles)
        // Teléfono acostado: dos paneles, nunca tablet vertical.
        assertFalse(Disposicion(844, 390, false).tabletVertical)
        assertTrue(Disposicion(844, 390, false).dosPaneles)
        // Teléfono vertical: ni lo uno ni lo otro.
        assertFalse(Disposicion(390, 844, false).tabletVertical)
        assertFalse(Disposicion(390, 844, false).dosPaneles)
    }

    @Test
    fun elCorteLlevaDosPanelesSoloEnHorizontal() {
        // Tableta vertical (800x1280, 820x1180): una columna a todo el ancho con «Últimas ventas» debajo; antes eran dos de ~300 dp.
        assertFalse(Disposicion(800, 1280, false).corteDosPaneles)
        assertFalse(Disposicion(820, 1180, false).corteDosPaneles)
        // Tableta horizontal y teléfono acostado: dos paneles, cada uno con su desplazamiento.
        assertTrue(Disposicion(1180, 820, false).corteDosPaneles)
        assertTrue(Disposicion(1280, 800, false).corteDosPaneles)
        assertTrue(Disposicion(844, 390, false).corteDosPaneles)
        // Teléfono vertical: una columna, como siempre.
        assertFalse(Disposicion(390, 844, false).corteDosPaneles)
    }
}
