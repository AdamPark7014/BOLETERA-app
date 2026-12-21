package mx.boletera.mobile.ui.puerta

import androidx.compose.ui.graphics.toArgb
import mx.boletera.mobile.data.AccionPuerta
import mx.boletera.mobile.data.PuertaBoleto
import mx.boletera.mobile.data.ReglasVeredicto
import mx.boletera.mobile.data.ResultadoPuerta
import mx.boletera.mobile.data.TipoErrorPersonal
import mx.boletera.mobile.data.TipoVeredicto
import mx.boletera.mobile.data.contrasteWcag
import mx.boletera.mobile.data.luminanciaRelativa
import mx.boletera.mobile.data.tipoDeVeredicto
import mx.boletera.mobile.ui.BtVeredicto
import mx.boletera.mobile.ui.taquilla.generarMuestras
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Puerta v2 (SISTEMA-V2 §5.6): el color manda por LUMINANCIA (se distingue en blanco y negro) y cada veredicto suena y vibra
 * distinto, para reconocerlo sin mirar la pantalla.
 */
class PuertaVeredictoUiTest {
    private fun lum(c: androidx.compose.ui.graphics.Color) = luminanciaRelativa(c.toArgb())

    @Test fun losQueDejanPasarSonClarosYLosQueNoSonOscuros() {
        // Claro = pasa (PASE, PIDE ID). Oscuro = no pases (RECHAZO, REPITE). Con una separación grande entre los dos grupos.
        assertTrue("PASE claro", lum(BtVeredicto.Pase.fondo) >= 0.30)
        assertTrue("PIDE ID claro", lum(BtVeredicto.PideId.fondo) >= 0.30)
        assertTrue("RECHAZO oscuro", lum(BtVeredicto.Rechazo.fondo) <= 0.15)
        assertTrue("REPITE oscuro", lum(BtVeredicto.Repite.fondo) <= 0.15)
        val claroMasOscuro = minOf(lum(BtVeredicto.Pase.fondo), lum(BtVeredicto.PideId.fondo))
        val oscuroMasClaro = maxOf(lum(BtVeredicto.Rechazo.fondo), lum(BtVeredicto.Repite.fondo))
        assertTrue("Los dos grupos no se tocan", claroMasOscuro - oscuroMasClaro >= 0.25)
    }

    @Test fun laLetraSeLeeSobreCadaFondoConAlMenos45a1() {
        listOf(BtVeredicto.Pase, BtVeredicto.PideId, BtVeredicto.Rechazo, BtVeredicto.Repite, BtVeredicto.Franja).forEach {
            assertTrue("contraste ${contrasteWcag(it.fondo.toArgb(), it.letra.toArgb())}", contrasteWcag(it.fondo.toArgb(), it.letra.toArgb()) >= 4.5)
        }
    }

    @Test fun enBlancoYNegroPaseYRechazoNoSeConfunden() {
        // Escala de grises (luminancia): PASE y RECHAZO deben distinguirse por lo claro y lo oscuro, no solo por matiz.
        val gris = { c: androidx.compose.ui.graphics.Color -> lum(c) }
        assertTrue(contrasteDeGris(gris(BtVeredicto.Pase.fondo), gris(BtVeredicto.Rechazo.fondo)) >= 2.5)
        assertTrue(contrasteDeGris(gris(BtVeredicto.PideId.fondo), gris(BtVeredicto.Repite.fondo)) >= 2.5)
        assertTrue(contrasteDeGris(gris(BtVeredicto.Pase.fondo), gris(BtVeredicto.Repite.fondo)) >= 2.5)
    }

    private fun contrasteDeGris(a: Double, b: Double) = (maxOf(a, b) + 0.05) / (minOf(a, b) + 0.05)

    @Test fun cadaTipoUsaSuPropioColor() {
        val colores = TipoVeredicto.entries.map { coloresDeVeredicto(it).fondo.toArgb() }
        assertEquals(TipoVeredicto.entries.size, colores.toSet().size)
        assertEquals(BtVeredicto.Pase, coloresDeVeredicto(TipoVeredicto.PASE))
        assertEquals(BtVeredicto.Rechazo, coloresDeVeredicto(TipoVeredicto.RECHAZO))
    }

    @Test fun losCuatroTiposSuenanDistinto() {
        val huellas = TipoVeredicto.entries.map { trozosDeVeredicto(it) }
        assertEquals("Cuatro firmas de sonido", TipoVeredicto.entries.size, huellas.toSet().size)
        // El tono grave y áspero del rechazo (cuadrada) no aparece en ningún otro.
        TipoVeredicto.entries.filter { it != TipoVeredicto.RECHAZO }.forEach { tipo ->
            assertFalse("$tipo no debe sonar áspero", trozosDeVeredicto(tipo).any { it.cuadrada })
        }
        assertTrue(trozosDeVeredicto(TipoVeredicto.RECHAZO).any { it.cuadrada && it.hz < 250 })
        // El pase es agudo y sube.
        val pase = trozosDeVeredicto(TipoVeredicto.PASE).filter { it.hz > 0 }
        assertTrue(pase.all { it.hz >= 1000 })
        assertTrue(pase.first().hz < pase.last().hz)
    }

    @Test fun losSonidosSeGeneranConSustancia() {
        TipoVeredicto.entries.forEach { tipo ->
            val muestras = generarMuestras(trozosDeVeredicto(tipo))
            assertTrue("$tipo sin audio", muestras.size > 3000)
            assertTrue("$tipo en silencio", muestras.any { it.toInt() != 0 })
        }
    }

    @Test fun cadaTipoVibraConSuPropioPatron() {
        val patrones = TipoVeredicto.entries.map { patronDeVibracion(it).toList() }
        assertEquals("Cuatro patrones de vibración", TipoVeredicto.entries.size, patrones.toSet().size)
        // El pase es un toque seco y corto; el rechazo, tres toques largos; PIDE ID, uno largo.
        assertTrue(patronDeVibracion(TipoVeredicto.PASE).sum() <= 60)
        assertEquals(3, patronDeVibracion(TipoVeredicto.RECHAZO).filterIndexed { i, _ -> i % 2 == 1 }.size)
        assertTrue(patronDeVibracion(TipoVeredicto.PIDE_ID)[1] >= 200)
        patrones.forEach { p -> assertEquals("empieza con pausa 0", 0L, p.first()) }
    }

    @Test fun elTipoSaleDelResultado() {
        val b = PuertaBoleto("BT-1", "A", "3", "12", "Rock", "Ana", "General", null, null)
        assertEquals(TipoVeredicto.PASE, tipoDeVeredicto(ResultadoPuerta.Pase(AccionPuerta.ENTRADA, b)))
        assertEquals(
            TipoVeredicto.PIDE_ID,
            tipoDeVeredicto(ResultadoPuerta.Pase(AccionPuerta.ENTRADA, b, sinRed = true, firmaVerificada = false, listaMs = 1L)),
        )
        assertEquals(TipoVeredicto.RECHAZO, tipoDeVeredicto(ResultadoPuerta.Rechazo("YA ENTRÓ", "x", "y", "BT-1", yaEntro = true)))
        assertEquals(TipoVeredicto.REPITE, tipoDeVeredicto(ResultadoPuerta.Aviso("SIN SEÑAL", "No se marcó.", TipoErrorPersonal.entries.first())))
    }

    @Test fun escanerContinuoNoPisaLoQuePideEntendido() {
        val b = PuertaBoleto("BT-1", "A", "3", "12", "Rock", "Ana", "General", null, null)
        // Pase limpio y REPITE: el siguiente boleto lo reemplaza.
        assertTrue(ReglasVeredicto.permiteLeerOtro(ResultadoPuerta.Pase(AccionPuerta.ENTRADA, b)))
        assertTrue(ReglasVeredicto.permiteLeerOtro(ResultadoPuerta.Aviso("SIN SEÑAL", "No se marcó.", TipoErrorPersonal.entries.first())))
        assertTrue(ReglasVeredicto.permiteLeerOtro(null))
        // Rechazo, PIDE ID y pase con algo que revisar: no se pasan de largo.
        assertFalse(ReglasVeredicto.permiteLeerOtro(ResultadoPuerta.Rechazo("YA ENTRÓ", "x", "y", "BT-1", yaEntro = true)))
        assertFalse(ReglasVeredicto.permiteLeerOtro(ResultadoPuerta.Pase(AccionPuerta.ENTRADA, b, sinRed = true, firmaVerificada = false, listaMs = 1L)))
        assertFalse(ReglasVeredicto.permiteLeerOtro(ResultadoPuerta.Pase(AccionPuerta.ENTRADA, b.copy(nota = "Credencial"))))
    }

    @Test fun laLuminanciaDeCadaTokenCoincideConSuComentario() {
        // Los comentarios de BtTokens dicen 0.41 / 0.58 / 0.08 / 0.05: si el token cambia, esta prueba lo avisa.
        assertEquals(0.41, lum(BtVeredicto.Pase.fondo), 0.02)
        assertEquals(0.58, lum(BtVeredicto.PideId.fondo), 0.02)
        assertEquals(0.08, lum(BtVeredicto.Rechazo.fondo), 0.02) // #991B1B: ≈0.076 (antes #B91C1C, 0.11)
        assertEquals(0.05, lum(BtVeredicto.Repite.fondo), 0.02)
        assertNotEquals(lum(BtVeredicto.Pase.fondo), lum(BtVeredicto.PideId.fondo))
    }
}
