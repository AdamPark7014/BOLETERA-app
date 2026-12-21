package mx.boletera.mobile.ui

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import mx.boletera.mobile.ui.comprador.contrasteRelativo
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Fase 0 del rediseño v2: lo que prometen los tokens generados (`BtTokens.kt`, de `bt-mobile.tokens.json`).
 * El generador ya verifica estas reglas al escribir; aquí se comprueba que lo que quedó en el teléfono las cumple.
 */
class BtTokensTest {

    @Test
    fun noche_esElTemaDeOmisionYMarfilElClaro() {
        assertTrue(BtTemas.de(oscuro = true) === BtTemas.Noche)
        assertTrue(BtTemas.de(oscuro = false) === BtTemas.Marfil)
        assertTrue(BtTemas.Noche.oscuro)
        assertFalse(BtTemas.Marfil.oscuro)
        assertTrue(BtTemas.Noche.canvas.luminance() < BtTemas.Marfil.canvas.luminance())
    }

    @Test
    fun elOroDeAccionEsElDeLaWebEnLosDosTemas() {
        assertEquals(Color(0xFFD6B27A), BtTemas.Noche.gold)
        assertEquals(Color(0xFFD6B27A), BtTemas.Marfil.gold)
    }

    @Test
    fun elTextoSeLeeEnAmbosTemas() {
        for (t in listOf(BtTemas.Noche, BtTemas.Marfil)) {
            assertTrue(contrasteRelativo(t.text1, t.canvas) >= 7.0)
            assertTrue(contrasteRelativo(t.text2, t.surface2) >= 4.5)
            assertTrue(contrasteRelativo(t.text3, t.canvas) >= 4.5)
            assertTrue(contrasteRelativo(t.goldText, t.canvas) >= 4.5)
            assertTrue(contrasteRelativo(t.danger, t.surface2) >= 4.5)
        }
    }

    @Test
    fun enMarfilElBotonPrincipalEsTintaConLetraDorada() {
        // En Marfil el principal no es dorado sobre crema (daba menos de 2:1): es tinta con letra gold-soft.
        assertEquals(Color(0xFFE7C993), BtTemas.Marfil.onPrimary)
        assertEquals(Color(0xFF120E08), BtTemas.Noche.onPrimary)
    }

    @Test
    fun veredicto_losClarosDejanPasarYLosOscurosNo() {
        val claros = listOf(BtVeredicto.Pase, BtVeredicto.PideId)
        val oscuros = listOf(BtVeredicto.Rechazo, BtVeredicto.Repite)
        claros.forEach { assertTrue("luminancia ${it.fondo.luminance()}", it.fondo.luminance() >= 0.30f) }
        oscuros.forEach { assertTrue("luminancia ${it.fondo.luminance()}", it.fondo.luminance() <= 0.15f) }
        // Aun en escala de grises, todo claro es más claro que todo oscuro.
        assertTrue(claros.minOf { it.fondo.luminance() } > oscuros.maxOf { it.fondo.luminance() })
    }

    @Test
    fun veredicto_laLetraSeLeeSobreCadaFondo() {
        for (v in listOf(BtVeredicto.Pase, BtVeredicto.PideId, BtVeredicto.Rechazo, BtVeredicto.Repite, BtVeredicto.Franja)) {
            assertTrue(contrasteRelativo(v.letra, v.fondo) >= 4.5)
        }
    }

    @Test
    fun veredicto_elRechazoEsRojoOscuroConLetraBlancaALoMenosA7a1() {
        // #991B1B (antes #B91C1C, 6.47:1): el rechazo de la puerta se lee a un metro y con sol sin quedarse en el mínimo AA.
        assertEquals(Color(0xFF991B1B), BtVeredicto.Rechazo.fondo)
        assertTrue(contrasteRelativo(BtVeredicto.Rechazo.letra, BtVeredicto.Rechazo.fondo) >= 7.0)
    }

    @Test
    fun mapa_laRampaDoradaSubeDeClaridadConElPrecio() {
        val l = BtMapa.Rampa.map { it.luminance() }
        assertEquals(5, l.size)
        assertEquals(l, l.sorted())
        assertEquals(l.distinct(), l)
    }

    @Test
    fun espacio_todoEsMultiploDeCuatro() {
        val pasos = listOf(
            BtEspacio.S0, BtEspacio.S1, BtEspacio.S2, BtEspacio.S3, BtEspacio.S4, BtEspacio.S5,
            BtEspacio.S6, BtEspacio.S7, BtEspacio.S8, BtEspacio.S9, BtEspacio.S10,
        )
        pasos.forEach { assertEquals(0f, it.value % 4f, 0f) }
        assertEquals(pasos.sortedBy { it.value }, pasos)
    }

    @Test
    fun tamanos_nadaTocableDeMenosDe48() {
        assertTrue(BtTamano.TactilMinimo.value >= 48f)
        listOf(BtTamano.Boton, BtTamano.BotonQuiosco, BtTamano.Buscador).forEach { assertTrue(it.value >= 48f) }
        assertTrue(BtTamano.BotonQuiosco.value > BtTamano.Boton.value)
    }

    @Test
    fun radios_sonLosAcordados() {
        assertEquals(
            listOf(8f, 12f, 16f, 24f, 28f),
            listOf(BtRadio.Xs, BtRadio.Sm, BtRadio.Md, BtRadio.Lg, BtRadio.Xl).map { it.value },
        )
        assertTrue(BtRadio.Pill.value >= 999f)
    }

    @Test
    fun letra_nadaDeMenosDe12YLasCifrasSonTabulares() {
        val roles = listOf(
            BtLetra.MoneyXL, BtLetra.Display, BtLetra.Hero, BtLetra.Money, BtLetra.Title, BtLetra.Figure,
            BtLetra.Headline, BtLetra.Subhead, BtLetra.Body, BtLetra.BodyStrong, BtLetra.Callout, BtLetra.Caption, BtLetra.Overline,
        )
        roles.forEach { assertTrue(it.nombre, it.estilo.fontSize.value >= 12f) }
        listOf(BtLetra.MoneyXL, BtLetra.Money, BtLetra.Figure).forEach { assertEquals("tnum", it.estilo.fontFeatureSettings) }
        assertEquals(16f, BtLetra.Body.estilo.fontSize.value)
        assertEquals(88f, BtLetra.Veredicto.estilo.fontSize.value)
        assertEquals(160f, BtLetra.Veredicto.tamanoMax.value)
    }

    @Test
    fun letra_soloVeredictoDisplayHeroYOverlineVanEnMayusculas() {
        val enMayusculas = listOf(
            BtLetra.Veredicto, BtLetra.MoneyXL, BtLetra.Display, BtLetra.Hero, BtLetra.Money, BtLetra.Title, BtLetra.Figure,
            BtLetra.Headline, BtLetra.Subhead, BtLetra.Body, BtLetra.BodyStrong, BtLetra.Callout, BtLetra.Caption, BtLetra.Overline,
        ).filter { it.mayusculas }.map { it.nombre }
        assertEquals(listOf("veredicto", "display", "hero", "overline"), enMayusculas)
    }

    @Test
    fun quiosco_sumaDosYNadaBajaDeCatorce() {
        assertEquals(2, BtLetra.QuioscoDelta)
        assertEquals(14, BtLetra.QuioscoMinimo)
        listOf(BtLetra.Body, BtLetra.BodyStrong, BtLetra.Callout, BtLetra.Caption).forEach {
            assertTrue(BtLetra.QuioscoRoles.contains(it.nombre))
            assertTrue(it.estilo.fontSize.value + BtLetra.QuioscoDelta >= BtLetra.QuioscoMinimo)
        }
    }

    @Test
    fun movimiento_cuatroDuracionesEnOrden() {
        assertTrue(BtMov.Press < BtMov.Fast && BtMov.Fast < BtMov.Base && BtMov.Base < BtMov.Slow)
        assertEquals(0.97f, BtMov.PresionEscala)
    }

    @Test
    fun cadaPerfilTieneUnMatizDeLaListaDeModulos() {
        val modulos = setOf(BtModulos.Oro, BtModulos.Azul, BtModulos.Verde, BtModulos.Violeta, BtModulos.Coral, BtModulos.Turquesa)
        listOf(BtPerfiles.Comprador, BtPerfiles.Admin, BtPerfiles.Promotor, BtPerfiles.Taquilla, BtPerfiles.Puerta)
            .forEach { assertTrue(modulos.contains(it)) }
        // Cinco perfiles, cinco matices distintos.
        assertEquals(
            5,
            setOf(BtPerfiles.Comprador, BtPerfiles.Admin, BtPerfiles.Promotor, BtPerfiles.Taquilla, BtPerfiles.Puerta).size,
        )
    }
}
