package mx.boletera.mobile.ui.v4

import mx.boletera.mobile.ui.comprador.EventoCard
import mx.boletera.mobile.ui.comprador.FiltroFecha
import mx.boletera.mobile.ui.comprador.FiltroPrecio
import mx.boletera.mobile.ui.comprador.FiltrosBusqueda
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** Los textos y las cuentas de Buscar v4: iguales a los del iPhone y sin trampas con 0, 1 o muchos. */
class V4BuscarLogicaTest {
    private fun evento(id: String, agotado: Boolean = false, categoria: String? = "MUSIC") = EventoCard(
        id = id, slug = id, titulo = "Evento $id", inicio = "2027-02-28T03:00:00Z", recinto = "Auditorio", ciudad = "Puebla",
        imagen = null, categoria = categoria, precioDesde = 100.0, agotado = agotado,
    )

    @Test
    fun cuentaDeResultadosEnSingularYPlural() {
        assertEquals("1 resultado", V4BuscarLogica.textoResultados(1))
        assertEquals("4 resultados", V4BuscarLogica.textoResultados(4))
        assertEquals("0 resultados", V4BuscarLogica.textoResultados(0))
    }

    @Test
    fun losEncabezadosLlevanLoQueSeBusco() {
        assertEquals("«música este fin de semana»", V4BuscarLogica.tituloResultados("  música este fin de semana "))
        assertEquals("", V4BuscarLogica.tituloResultados("   "))
        assertEquals("No encontramos «jazz»", V4BuscarLogica.mensajeSinResultados("jazz"))
        assertEquals("Sin resultados", V4BuscarLogica.mensajeSinResultados(""))
        assertEquals("Sin coincidencias exactas para «jazz»", V4BuscarLogica.mensajeSoloParecidos("jazz"))
        assertEquals("Sin coincidencias exactas", V4BuscarLogica.mensajeSoloParecidos(" "))
    }

    @Test
    fun losAgotadosVanAlFinalSinMoverElOrdenDeCadaGrupo() {
        val lista = listOf(evento("a", agotado = true), evento("b"), evento("c", agotado = true), evento("d"))
        assertEquals(listOf("b", "d", "a", "c"), V4BuscarLogica.agotadosAlFinal(lista).map { it.id })
    }

    @Test
    fun lasCategoriasSeDicenComoEnInicio() {
        assertEquals("Música", V4BuscarLogica.categoria(evento("a", categoria = "MUSIC")))
        assertEquals("Deportes", V4BuscarLogica.categoria(evento("a", categoria = "sports")))
        assertEquals("Otros", V4BuscarLogica.categoria(evento("a", categoria = null)))
        assertEquals("Otros", V4BuscarLogica.categoria(evento("a", categoria = "COSA RARA")))
        assertEquals(8, V4BuscarLogica.CATEGORIAS.size)
    }

    @Test
    fun laFechaVaEn24HorasYEnLaHoraDeMexico() {
        // 28 de febrero 03:00 UTC = sábado 27 a las 21:00 en México.
        assertEquals("Sáb 27 feb · 21:00", V4BuscarLogica.fechaYHora(evento("a")).replaceFirstChar { it.uppercase() })
    }

    @Test
    fun losFiltrosPuestosSeQuitanUnoPorUno() {
        val f = FiltrosBusqueda(fecha = FiltroFecha.FIN_DE_SEMANA, precio = FiltroPrecio.HASTA_500, ciudad = "Puebla")
        val puestos = V4BuscarLogica.filtrosPuestos(f)
        assertEquals(listOf("fecha", "precio", "ciudad"), puestos.map { it.clave })
        assertEquals(listOf("Este fin de semana", "Hasta \$500", "Puebla"), puestos.map { it.texto })

        val sinPrecio = V4BuscarLogica.sinFiltro(f, "precio")
        assertEquals(FiltroPrecio.CUALQUIERA, sinPrecio.precio)
        assertEquals(FiltroFecha.FIN_DE_SEMANA, sinPrecio.fecha)
        assertEquals("Puebla", sinPrecio.ciudad)
        assertEquals(null, V4BuscarLogica.sinFiltro(f, "ciudad").ciudad)
        assertEquals(f, V4BuscarLogica.sinFiltro(f, "no-existe"))
        assertTrue(V4BuscarLogica.filtrosPuestos(FiltrosBusqueda()).isEmpty())
    }

    @Test
    fun elNumeroDeFiltrosSumaLoPuestoYLoEntendido() {
        assertEquals(0, V4BuscarLogica.cantidadDeFiltros(FiltrosBusqueda(), 0))
        assertEquals(2, V4BuscarLogica.cantidadDeFiltros(FiltrosBusqueda(ciudad = "Puebla"), 1))
        assertEquals(1, V4BuscarLogica.cantidadDeFiltros(FiltrosBusqueda(), 1))
        assertEquals("Filtros", V4BuscarLogica.textoFiltros(0))
        assertEquals("Filtros · 2", V4BuscarLogica.textoFiltros(2))
    }

    @Test
    fun elBotonDeLaHojaDiceCuantosQuedan() {
        assertEquals("Ver resultados", V4BuscarLogica.textoVerResultados(0))
        assertEquals("Ver 1 resultado", V4BuscarLogica.textoVerResultados(1))
        assertEquals("Ver 12 resultados", V4BuscarLogica.textoVerResultados(12))
    }

    @Test
    fun laPistaYLasBusquedasSonLasDelIphone() {
        assertEquals("Escribe como hablas:", V4BuscarLogica.PISTA_TITULO)
        assertEquals("rock este fin en CDMX, menos de \$800", V4BuscarLogica.PISTA_EJEMPLO)
        assertEquals(listOf("Rock", "Pop", "Reggaetón", "Stand up", "Fútbol", "Teatro"), V4BuscarLogica.POPULARES)
        assertEquals(3, V4BuscarLogica.EJEMPLOS.size)
    }
}
