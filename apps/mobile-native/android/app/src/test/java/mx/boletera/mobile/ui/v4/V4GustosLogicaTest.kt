package mx.boletera.mobile.ui.v4

import mx.boletera.mobile.ui.comprador.EventoCard
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class V4GustosLogicaTest {
    private val ahora = 1_798_000_000_000L // 22-12-2026

    private fun evento(id: String, genero: String? = null, categoria: String? = "MUSIC", dia: String = "2027-02-10", agotado: Boolean = false, imagen: String? = "https://x.mx/$id.jpg") =
        EventoCard(id, id, "Evento $id", "${dia}T20:00:00.000Z", null, "Puebla", imagen, categoria, 500.0, agotado = agotado, genero = genero)

    @Test
    fun elGustoEsElGeneroYSiNoHayLaCategoria() {
        assertEquals("Jazz", V4GustosLogica.gustoDe(evento("a", " jazz ")))
        assertEquals("Conciertos", V4GustosLogica.gustoDe(evento("a")))
        assertEquals(null, V4GustosLogica.gustoDe(evento("a", categoria = "OTHER")))
        assertEquals(V4GustosLogica.clave("Electrónica"), V4GustosLogica.clave("ELECTRONICA "))
    }

    @Test
    fun sinSenalesNoSeRecomiendaNadaNiSeInventaUnMotivo() {
        assertTrue(V4GustosLogica.paraTi(listOf(evento("a", "Jazz"), evento("b", "Rock")), V4Gustos(), V4SenalesDeGusto(), ahora).isEmpty())
    }

    @Test
    fun loQueLaPersonaDijoPesaMasQueLoQueHizoYCadaUnoDiceSuMotivo() {
        val lista = listOf(evento("g", "Rock"), evento("m", "Jazz"), evento("s", "Ballet"), evento("c", "Comedia"), evento("x", "Danza"))
        val s = V4SenalesDeGusto(
            compras = listOf(V4Antecedente("c0", "Noche de Risa", "Comedia")),
            guardados = listOf(V4Antecedente("g0", "Trueno Rojo", "Rock")),
            deSeguidos = mapOf("s" to "Porque sigues a Teatro Central"),
        )
        val r = V4GustosLogica.paraTi(lista, V4Gustos(mas = listOf("jazz")), s, ahora)
        assertEquals(listOf("s", "m", "c", "g"), r.map { it.evento.id })
        assertEquals(
            listOf("Porque sigues a Teatro Central", "Te gusta: Jazz", "Compraste Noche de Risa", "Guardaste Trueno Rojo"),
            r.map { it.porque },
        )
    }

    @Test
    fun menosDeEstoMandaYNoSalenAgotadosPasadosNiLosQueYaTiene() {
        val lista = listOf(
            evento("a", "Jazz"), evento("b", "Jazz"), evento("agotado", "Jazz", agotado = true), evento("pasado", "Jazz", dia = "2026-01-10"),
            evento("mio", "Jazz"), evento("lucha", "Lucha libre"),
        )
        val g = V4Gustos(mas = listOf("Jazz"), menos = listOf("lucha LIBRE"))
        val s = V4SenalesDeGusto(guardados = listOf(V4Antecedente("mio", "Mío", "Jazz")), deSeguidos = mapOf("lucha" to "Porque sigues a X"))
        assertEquals(listOf("a", "b"), V4GustosLogica.paraTi(lista, g, s, ahora).map { it.evento.id })
    }

    @Test
    fun apagarUnaFuenteOTodoSeRespeta() {
        val lista = listOf(evento("a", "Jazz"), evento("b", "Jazz"))
        val s = V4SenalesDeGusto(compras = listOf(V4Antecedente("c0", "X", "Jazz")))
        assertEquals(2, V4GustosLogica.paraTi(lista, V4Gustos(), s, ahora).size)
        assertTrue(V4GustosLogica.paraTi(lista, V4Gustos(apagadas = setOf(V4FuenteDeGusto.COMPRAS)), s, ahora).isEmpty())
        assertTrue(V4GustosLogica.paraTi(lista, V4Gustos(encendidas = false, mas = listOf("Jazz")), s, ahora).isEmpty())
    }

    @Test
    fun laFilaNoSaleTodaDelMismoGusto() {
        val lista = (1..6).map { evento("j$it", "Jazz") } + evento("r", "Rock", dia = "2027-05-01")
        val r = V4GustosLogica.paraTi(lista, V4Gustos(mas = listOf("Jazz", "Rock")), V4SenalesDeGusto(), ahora)
        assertEquals(listOf("j1", "j2", "j3", "r"), r.map { it.evento.id })
    }

    @Test
    fun abrirUnaFichaNoBastaPeroDosSiYLoViejoSeOlvida() {
        val lista = listOf(evento("a", "Jazz"), evento("b", "Jazz"))
        val una = V4GustosLogica.conVisto(V4Gustos(), evento("v1", "Jazz"), ahora)
        assertTrue(V4GustosLogica.paraTi(lista, una, V4SenalesDeGusto(), ahora).isEmpty())
        val repetida = V4GustosLogica.conVisto(una, evento("v1", "Jazz"), ahora + 1)
        assertEquals(1, repetida.vistos.size)
        val dos = V4GustosLogica.conVisto(una, evento("v2", "Jazz"), ahora)
        assertEquals(2, V4GustosLogica.paraTi(lista, dos, V4SenalesDeGusto(), ahora).size)
        val cienDias = ahora + 100L * 24 * 60 * 60 * 1000
        assertTrue(V4GustosLogica.vigentes(dos, cienDias).isEmpty())
        val apagada = V4Gustos(apagadas = setOf(V4FuenteDeGusto.VISTOS))
        assertTrue(V4GustosLogica.conVisto(apagada, evento("v1", "Jazz"), ahora).vistos.isEmpty())
    }

    @Test
    fun elGustoDeUnaCompraSaleDeLaCarteleraODeLaFichaVista() {
        val g = V4Gustos(vistos = listOf(V4Visto("viejo", "Ballet", ahora)))
        val r = V4GustosLogica.antecedentes(listOf("a" to "A", "viejo" to "V", "a" to "A", "nadie" to "N"), listOf(evento("a", "Jazz")), g)
        assertEquals(listOf("Jazz", "Ballet", null), r.map { it.gusto })
    }

    @Test
    fun masYMenosNoSeContradicen() {
        val g = V4GustosLogica.conMenos(V4GustosLogica.conMas(V4Gustos(), "Jazz"), "jazz")
        assertTrue(g.mas.isEmpty())
        assertEquals(listOf("jazz"), g.menos)
    }

    @Test
    fun laPrimeraVezSoloPreguntaUnaVezYRespetaLoDemas() {
        val cartelera = listOf(evento("a", "Jazz"), evento("b", "Rock"), evento("c", "Ballet"))
        assertTrue(V4GustosLogica.tocaPreguntar(V4Gustos(), cartelera))
        assertFalse(V4GustosLogica.tocaPreguntar(V4Gustos(), cartelera.take(2)))
        val g = V4GustosLogica.conElegidos(V4Gustos(mas = listOf("Danza", "Rock")), listOf("Jazz", "Rock"), setOf("Jazz"))
        assertEquals(listOf("Danza", "Jazz"), g.mas)
        assertFalse(V4GustosLogica.tocaPreguntar(g, cartelera))
        assertFalse(V4GustosLogica.tocaPreguntar(V4Gustos(preguntado = true), cartelera))
    }

    @Test
    fun cadaGustoTraeFotoYLosQueNoTienenNoSeOfrecen() {
        val cartelera = listOf(evento("a", "Jazz"), evento("b", "Rock"), evento("c", "Rock"), evento("d", "Ballet", imagen = null))
        assertEquals(listOf("Rock", "Jazz"), V4GustosLogica.gustosDeLaCartelera(cartelera).map { it.first })
    }

    @Test
    fun seGuardaYSeLeeIgualYUnTextoRotoNoTiraNada() {
        val g = V4Gustos(false, setOf(V4FuenteDeGusto.VISTOS), listOf("Jazz"), listOf("Rock"), listOf(V4Visto("a", "Jazz", 5L)), true)
        assertEquals(g, V4GustosLogica.deTexto(V4GustosLogica.aTexto(g)))
        assertEquals(V4Gustos(), V4GustosLogica.deTexto("{roto"))
        assertEquals(V4Gustos(), V4GustosLogica.deTexto(null))
    }
}
