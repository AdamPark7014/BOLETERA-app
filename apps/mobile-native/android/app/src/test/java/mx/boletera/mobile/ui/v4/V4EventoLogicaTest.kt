package mx.boletera.mobile.ui.v4

import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.OfferCard
import mx.boletera.mobile.ui.comprador.agruparZonas
import mx.boletera.mobile.ui.mapa.AsientoElegido
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Lógica pura de la ficha v4: fecha larga, cuenta de días y la franja de precios con su disponibilidad. */
class V4EventoLogicaTest {
    // 20 de febrero de 2027, 12:00 en México (UTC-6 en invierno).
    private val ahora = FormatoEquipo.parseInstante("2027-02-20T18:00:00Z")!!

    private fun oferta(nombre: String, precio: Double, quedan: Int?, disponible: Boolean = true) =
        OfferCard("id-$nombre", nombre, null, precio - 100, precio, quedan, disponible)

    @Test
    fun laFechaSaleEnLetraLargaYElDiaDeMexico() {
        // 28 de febrero 03:00 UTC = sábado 27 a las 21:00 en México.
        assertEquals("Sábado 27 de febrero 2027", V4EventoLogica.fechaLarga("2027-02-28T03:00:00Z"))
        assertEquals("", V4EventoLogica.fechaLarga(null))
        assertEquals("", V4EventoLogica.fechaLarga("no es fecha"))
    }

    @Test
    fun laHoraLlevaCuantoFalta() {
        // La hora de toda la app va en 24 h (decisión del 21-12-2026), con «h» en la ficha.
        assertEquals("21:00 h", V4EventoLogica.horaYProximidad("2027-02-28T03:00:00Z", ahora))
        assertEquals("21:00 h · mañana", V4EventoLogica.horaYProximidad("2027-02-22T03:00:00Z", ahora))
        assertEquals("21:00 h · hoy", V4EventoLogica.horaYProximidad("2027-02-21T03:00:00Z", ahora))
        // Ya pasó: solo la hora, sin «hace…».
        assertEquals("21:00 h", V4EventoLogica.horaYProximidad("2027-02-10T03:00:00Z", ahora))
        assertEquals("", V4EventoLogica.horaYProximidad(null, ahora))
        // Madrugada y mediodía: dos dígitos, sin «a. m.» ni «p. m.».
        assertEquals("00:05", V4EventoLogica.hora24("2027-02-28T06:05:00Z"))
        assertEquals("12:30", V4EventoLogica.hora24("2027-02-28T18:30:00Z"))
        assertEquals("", V4EventoLogica.hora24(null))
        assertEquals("sáb 27 feb · 21:00", V4EventoLogica.diaYHora24("2027-02-28T03:00:00Z").lowercase(java.util.Locale.forLanguageTag("es-MX")))
    }

    @Test
    fun laFranjaVaDeLoMasCaroALoMasBaratoConSuDisponibilidad() {
        val niveles = agruparZonas(
            listOf(
                oferta("Balcón", 669.60, 89),
                oferta("Luneta", 3090.0, 4),
                oferta("Platea baja", 1674.0, 39),
                oferta("Platea alta", 1116.0, 71),
            ),
        )
        val franja = V4EventoLogica.nivelesDePrecio(niveles)
        assertEquals(listOf("Luneta", "Platea baja", "Platea alta", "Balcón"), franja.map { it.nombre })
        assertEquals(listOf(4, 39, 71, 89), franja.map { it.libres })
        // La barra más larga es la del nivel con más lugares; la de 4 libres, la más corta pero visible.
        assertEquals(1f, franja[3].proporcion, 0.001f)
        assertTrue(franja[0].proporcion in 0.04f..0.1f)
        // De lo más caro (0) a lo más barato (1): la rampa completa, como en el plano.
        assertEquals(listOf(0f, 1f / 3f, 2f / 3f, 1f), franja.map { it.posicionEnRampa })
        assertEquals("4 libres", V4EventoLogica.textoDeLibres(franja[0]))
        assertEquals("89 libres", V4EventoLogica.textoDeLibres(franja[3]))
        assertEquals("Quedan 89", V4EventoLogica.textoDeDisponibles(franja[3]))
    }

    @Test
    fun noInventaCuentasNiBarrasCuandoElApiNoLasManda() {
        val franja = V4EventoLogica.nivelesDePrecio(
            agruparZonas(listOf(oferta("General", 500.0, null), oferta("VIP", 900.0, 1), oferta("Palco", 1500.0, 0, disponible = false))),
        )
        val general = franja.first { it.nombre == "General" }
        assertNull(general.libres)
        assertEquals(0f, general.proporcion, 0f)
        assertEquals("", V4EventoLogica.textoDeLibres(general))
        assertEquals("1 libre", V4EventoLogica.textoDeLibres(franja.first { it.nombre == "VIP" }))
        val palco = franja.first { it.nombre == "Palco" }
        assertTrue(palco.agotado)
        assertEquals("Agotado", V4EventoLogica.textoDeLibres(palco))
        assertEquals("Agotado", V4EventoLogica.textoDeDisponibles(palco))
    }

    @Test
    fun unaZonaAgotadaNoCorreElColorDeLasDemas() {
        // El plano reparte su rampa solo entre lo que se vende: con VIP agotado, Platea es lo más caro que se pinta.
        val franja = V4EventoLogica.nivelesDePrecio(
            agruparZonas(listOf(oferta("VIP", 2000.0, 0, disponible = false), oferta("Platea", 1200.0, 60), oferta("Balcón", 700.0, 80))),
        )
        assertEquals(0f, franja.first { it.nombre == "Platea" }.posicionEnRampa, 0f)
        assertEquals(1f, franja.first { it.nombre == "Balcón" }.posicionEnRampa, 0f)
    }

    @Test
    fun unSoloNivelQuedaALaMitadDeLaRampaYSinNivelesNoHayFranja() {
        val uno = V4EventoLogica.nivelesDePrecio(agruparZonas(listOf(oferta("General", 500.0, 120))))
        assertEquals(1, uno.size)
        assertEquals(0.5f, uno[0].posicionEnRampa, 0f)
        assertTrue(V4EventoLogica.nivelesDePrecio(emptyList()).isEmpty())
    }

    private fun asiento(fila: String, numero: String, palco: Int = 0) =
        AsientoElegido("a-$fila-$numero", "of", "Platea baja", fila, numero, palco, 0f, 0f)

    @Test
    fun losAsientosElegidosSeDicenCompletosYEnOrden() {
        assertEquals("", V4EventoLogica.textoDeAsientos(emptyList()))
        assertEquals("Fila F · Asiento 11", V4EventoLogica.textoDeAsientos(listOf(asiento("F", "11"))))
        assertEquals("Fila F · Asientos 11 y 12", V4EventoLogica.textoDeAsientos(listOf(asiento("F", "12"), asiento("F", "11"))))
        assertEquals("Fila A · Asientos 2, 9 y 10", V4EventoLogica.textoDeAsientos(listOf(asiento("A", "10"), asiento("A", "2"), asiento("A", "9"))))
        assertEquals("Palco 3 · Fila B · Asiento 7", V4EventoLogica.textoDeAsientos(listOf(asiento("B", "7", palco = 3))))
        // Dos filas: cada una con los suyos.
        assertEquals("Fila F · Asiento 11 · Fila G · Asiento 3", V4EventoLogica.textoDeAsientos(listOf(asiento("F", "11"), asiento("G", "3"))))
        // Sin fila ni palco (zona de pista numerada): solo los números.
        assertEquals("Asientos 1 y 2", V4EventoLogica.textoDeAsientos(listOf(asiento("", "1"), asiento("", "2"))))
    }
}
