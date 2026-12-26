package mx.boletera.mobile.ui.admin

import androidx.compose.ui.graphics.Color
import mx.boletera.mobile.data.EstadoSimulado
import mx.boletera.mobile.data.FiltroOrdenes
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.HoyAdmin
import mx.boletera.mobile.data.Riesgo
import mx.boletera.mobile.data.RitmoEvento
import mx.boletera.mobile.data.ZonaResumen
import mx.boletera.mobile.data.leerEstadoSimulado
import mx.boletera.mobile.ui.Pieles
import mx.boletera.mobile.ui.comun.alturaMaximaDeHoja
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.pow

/**
 * El acomodo, los textos y los conteos nuevos de la interfaz de admin (ronda 2 del capataz): todo lo que se puede
 * probar sin dibujar la pantalla.
 */
class AdminDisenoTest {

    private val nbsp = ' '

    // ───── Fixtures ─────

    private fun ritmo(vendidos: Int, capacidad: Int, esperado: Double, riesgo: Riesgo, estado: String = "SCHEDULED") = RitmoEvento(
        "e", "Evento", estado, "2026-12-20T02:00:00.000Z", 8, capacidad, vendidos,
        vendidos * 100.0 / capacidad, 0.0, vendidos.toDouble() / capacidad, esperado, riesgo,
    )

    private fun vista(
        vendidos: Int,
        capacidad: Int,
        estado: String = "SCHEDULED",
        ritmo: RitmoEvento? = null,
        empieza: String? = "2026-12-20T02:00:00.000Z",
        id: String = "e",
    ) = EventoVista(id, "Evento $id", null, empieza, estado, "Foro · CDMX", vendidos, capacidad, ritmo)

    // ───── G2 / G3: el acomodo de la tarjeta de evento ─────

    @Test
    fun conLetraNormalYAnchoDeSobraElPorcentajeVaALaDerecha() {
        assertFalse(tarjetaApilada(1.0f, 360f))
        assertFalse(tarjetaApilada(1.15f, 340f))
    }

    @Test
    fun conLetraGrandeElPorcentajeBajaParaDejarleElSitioAlTitulo() {
        assertTrue(tarjetaApilada(1.3f, 411f))
        assertTrue(tarjetaApilada(2.0f, 411f))
    }

    @Test
    fun unaTarjetaAngostaTambienSeApila() {
        // Un panel de tableta o un teléfono chico: aunque la letra sea normal, el título manda.
        assertTrue(tarjetaApilada(1.0f, 300f))
    }

    // ───── Menores 6, 7 y 8: la etiqueta de cada evento ─────

    @Test
    fun unBorradorDiceBorradorAunqueTengaRitmo() {
        val r = ritmo(0, 100, 0.2, Riesgo.AL_CORRIENTE, estado = "DRAFT")
        assertEquals("Borrador", etiquetaDeEvento(vista(0, 100, estado = "DRAFT", ritmo = r))!!.texto)
    }

    @Test
    fun unEventoLleno100PorCientoDiceAgotado() {
        val e = etiquetaDeEvento(vista(100, 100, ritmo = ritmo(100, 100, 0.6, Riesgo.AL_CORRIENTE)))!!
        assertEquals("Agotado", e.texto)
        assertEquals(TonoEtiqueta.EXITO, e.tono)
    }

    @Test
    fun cincoPuntosPorDelanteDelRitmoDiceAdelantado() {
        val e = etiquetaDeEvento(vista(55, 100, ritmo = ritmo(55, 100, 0.5, Riesgo.AL_CORRIENTE)))!!
        assertEquals("Adelantado", e.texto)
    }

    @Test
    fun alRitmoJustoSeQuedaEnAlCorriente() {
        val e = etiquetaDeEvento(vista(52, 100, ritmo = ritmo(52, 100, 0.5, Riesgo.AL_CORRIENTE)))!!
        assertEquals("Al corriente", e.texto)
    }

    @Test
    fun unAtrasadoNoSePintaDeVerdeNiDiceAdelantado() {
        val e = etiquetaDeEvento(vista(30, 100, ritmo = ritmo(30, 100, 0.6, Riesgo.EN_RIESGO)))!!
        assertEquals("Atrasado", e.texto)
        assertEquals(TonoEtiqueta.PELIGRO, e.tono)
    }

    @Test
    fun sinVentasSoloVaAtrasadoSiLaFuncionEsHoyOManana() {
        val sin = vista(0, 100, ritmo = ritmo(0, 100, 0.5, Riesgo.EN_RIESGO))
        // La función es el 19 de diciembre a las 20:00 en México.
        val dos = FormatoEquipo.parseInstante("2026-12-17T18:00:00.000Z")!!
        val uno = FormatoEquipo.parseInstante("2026-12-18T18:00:00.000Z")!!
        assertEquals("Sin ventas aún", etiquetaDeEvento(sin, dos)!!.texto)
        assertEquals("Atrasado", etiquetaDeEvento(sin, uno)!!.texto)
        assertEquals(TonoEtiqueta.PELIGRO, etiquetaDeEvento(sin, uno)!!.tono)
    }

    @Test
    fun conVentasYSinConQueCompararDiceEnVenta() {
        val e = etiquetaDeEvento(vista(10, 100, ritmo = ritmo(10, 100, 0.0, Riesgo.AL_CORRIENTE)))!!
        assertEquals("En venta", e.texto)
        assertEquals(TonoEtiqueta.SUAVE, e.tono)
    }

    @Test
    fun unEventoTerminadoDiceTerminado() {
        val e = etiquetaDeEvento(vista(50, 100, estado = "COMPLETED"))!!
        assertEquals("Terminado", e.texto)
    }

    @Test
    fun unEventoALaVentaSinRitmoNoLlevaEtiqueta() {
        assertNull(etiquetaDeEvento(vista(10, 100)))
    }

    // ───── Texto sin cortes feos (G2) ─────

    @Test
    fun laFechaSoloSePuedePartirEntreTrozosYNuncaDejaDiasHuerfano() {
        val t = unirSinPartir(listOf("dom 13 dic", "20:00", "en 5 días"))
        // Los únicos espacios que dejan partir el renglón son los de después de cada « · »: cada trozo viaja entero.
        assertEquals(
            listOf("dom${nbsp}13${nbsp}dic$nbsp·", "20:00$nbsp·", "en${nbsp}5${nbsp}días"),
            t.split(' '),
        )
    }

    @Test
    fun laUltimaPalabraSePegaALaAnteriorParaQueUnNumeroNoQuedeSolo() {
        val t = sinHuerfano("Residencia Drama — Función 2")
        assertTrue(t, t.endsWith("${nbsp}2"))
        assertEquals("Uno", sinHuerfano(" Uno "))
    }

    @Test
    fun lasSedesLargasSiPuedenPartirsePorSusEspacios() {
        val t = unirLugares(listOf("Arena Monterrey", "Monterrey"))
        assertTrue(t, t.contains("Arena Monterrey"))
    }

    // ───── G1: la barra de abajo ─────

    @Test
    fun laLetraDeLaBarraDeAbajoNoPasaDe1Punto3() {
        assertEquals(1.0f, escalaDeLetraEnBarra(1.0f), 0.0001f)
        assertEquals(1.3f, escalaDeLetraEnBarra(1.3f), 0.0001f)
        assertEquals(1.3f, escalaDeLetraEnBarra(2.0f), 0.0001f)
        assertEquals(0.85f, escalaDeLetraEnBarra(0.85f), 0.0001f)
    }

    // ───── G6: chips del detalle del evento ─────

    private val secciones = listOf(1, 2, 3, 4)

    @Test
    fun arribaDelTodoSePrendeLaPrimeraSeccion() {
        assertEquals(0, seccionActiva(secciones, listOf(0 to 0, 1 to 300, 2 to 900), 60))
        assertEquals(0, seccionActiva(secciones, emptyList(), 60))
    }

    @Test
    fun sePrendeLaUltimaSeccionQueYaLlegoArriba() {
        // Resumen salió por arriba; Zonas está a 50 px del borde: ya es la activa.
        assertEquals(1, seccionActiva(secciones, listOf(1 to -400, 2 to 50, 3 to 700), 60))
        // Dentro de una sección larga (su inicio ya pasó) sigue activa.
        assertEquals(1, seccionActiva(secciones, listOf(2 to -300, 3 to 500), 60))
        // La siguiente todavía no llega arriba: no se adelanta.
        assertEquals(1, seccionActiva(secciones, listOf(2 to 0, 3 to 400), 60))
    }

    @Test
    fun lasSeccionesCortasDelFinalSePuedenPrender() {
        assertEquals(3, seccionActiva(secciones, listOf(4 to 0), 60))
        assertEquals(2, seccionActiva(secciones, listOf(3 to -10, 4 to 300), 60))
    }

    @Test
    fun siUnaSeccionYaPasoPorArribaSinVerseCuentaComoPasada() {
        // Solo se ve Dinero (índice 4) con desfase positivo grande: lo que quedó arriba es Días.
        assertEquals(2, seccionActiva(secciones, listOf(4 to 800), 60))
    }

    @Test
    fun elHuecoDelFinalDejaSubirLaUltimaSeccionHastaElBordeDeArriba() {
        assertEquals(652, huecoFinalPx(alturaVista = 1000, alturaUltima = 300, relleno = 48))
        assertEquals(0, huecoFinalPx(alturaVista = 400, alturaUltima = 600, relleno = 48))
    }

    // ───── G5: tableta ─────

    @Test
    fun laClaseDeAnchoSeparaTelefonoTabletaYTabletaGrande() {
        assertEquals(ClaseDeAncho.COMPACTA, claseDeAncho(360))
        assertEquals(ClaseDeAncho.COMPACTA, claseDeAncho(411))
        assertEquals(ClaseDeAncho.COMPACTA, claseDeAncho(599))
        assertEquals(ClaseDeAncho.MEDIA, claseDeAncho(600))
        assertEquals(ClaseDeAncho.MEDIA, claseDeAncho(839))
        assertEquals(ClaseDeAncho.EXPANDIDA, claseDeAncho(840))
        assertEquals(ClaseDeAncho.EXPANDIDA, claseDeAncho(1280))
    }

    @Test
    fun listaYDetalleJuntosSoloEnEventosYConAnchoYAltoDeSobra() {
        assertTrue(usaDosPaneles(ClaseDeAncho.EXPANDIDA, 1, altoDp = 800))
        // Otras pestañas: una sola columna centrada.
        assertFalse(usaDosPaneles(ClaseDeAncho.EXPANDIDA, 0, altoDp = 800))
        assertFalse(usaDosPaneles(ClaseDeAncho.EXPANDIDA, 2, altoDp = 800))
        // Ancho medio (tableta vertical): lista y luego detalle, no juntos.
        assertFalse(usaDosPaneles(ClaseDeAncho.MEDIA, 1, altoDp = 1200))
        // Teléfono acostado (844 × 390): el alto no alcanza para dos paneles.
        assertFalse(usaDosPaneles(ClaseDeAncho.EXPANDIDA, 1, altoDp = 390))
    }

    // ───── G8 / menor 17: la hoja ─────

    @Test
    fun laHojaNuncaPasaDeLaPantallaMenosLaBarraDeEstadoYLaManija() {
        assertEquals(716f, alturaMaximaDeHoja(800f, 24f), 0.001f)
        assertEquals(240f, alturaMaximaDeHoja(300f, 24f), 0.001f)
    }

    // ───── G9: estados simulados (solo depuración) ─────

    @Test
    fun elArchivoDeSimulacionSeEntiendeAunqueTraigaMayusculasOSaltos() {
        assertEquals(EstadoSimulado.CARGANDO, leerEstadoSimulado("cargando\n"))
        assertEquals(EstadoSimulado.SIN_SENAL, leerEstadoSimulado("Sin-Senal"))
        assertEquals(EstadoSimulado.SIN_SENAL, leerEstadoSimulado("sin_senal"))
        assertEquals(EstadoSimulado.SESION_VENCIDA, leerEstadoSimulado("sesion"))
        assertEquals(EstadoSimulado.SIN_PERMISO, leerEstadoSimulado("permiso"))
        assertEquals(EstadoSimulado.ERROR, leerEstadoSimulado(" error "))
    }

    @Test
    fun unArchivoVacioOConTextoRaroNoSimulaNada() {
        assertNull(leerEstadoSimulado(null))
        assertNull(leerEstadoSimulado(""))
        assertNull(leerEstadoSimulado("hola"))
    }

    // ───── Menor 9: eventos agrupados ─────

    private val ahora = FormatoEquipo.parseInstante("2026-12-13T18:00:00.000Z")!! // 12:00 en México

    private fun evento(id: String, iso: String?) = vista(0, 100, empieza = iso, id = id)

    @Test
    fun conPocosEventosNoSeAgrupa() {
        val g = agruparProximos(listOf(evento("a", "2026-12-20T02:00:00.000Z"), evento("b", "2027-02-01T02:00:00.000Z")), ahora)
        assertEquals(1, g.size)
        assertEquals("Próximos", g[0].titulo)
        assertEquals(2, g[0].eventos.size)
    }

    @Test
    fun conMuchosEventosVanLosSieteDiasYUnGrupoPorMes() {
        val lista = listOf(
            evento("hoy", "2026-12-14T02:00:00.000Z"), // hoy 20:00
            evento("en3", "2026-12-17T02:00:00.000Z"), // en 3 días
            evento("en10", "2026-12-24T02:00:00.000Z"), // 23-dic
            evento("en12", "2026-12-26T02:00:00.000Z"),
            evento("ene1", "2027-01-10T02:00:00.000Z"),
            evento("ene2", "2027-01-20T02:00:00.000Z"),
            evento("feb", "2027-02-10T02:00:00.000Z"),
        )
        val g = agruparProximos(lista, ahora)
        assertEquals(listOf("Próximos 7 días", "Diciembre 2026", "Enero 2027", "Febrero 2027"), g.map { it.titulo })
        assertEquals(listOf("hoy", "en3"), g[0].eventos.map { it.id })
        assertEquals(listOf("en10", "en12"), g[1].eventos.map { it.id })
        assertEquals(7, g.sumOf { it.eventos.size })
    }

    @Test
    fun losEventosSinFechaVanAlFinalYNoSePierden() {
        val lista = List(6) { evento("e$it", "2027-03-0${it + 1}T02:00:00.000Z") } + evento("sin", null)
        val g = agruparProximos(lista, ahora)
        assertEquals("Sin fecha", g.last().titulo)
        assertEquals(listOf("sin"), g.last().eventos.map { it.id })
        assertEquals(7, g.sumOf { it.eventos.size })
    }

    @Test
    fun sinEventosNoHayGrupos() {
        assertTrue(agruparProximos(emptyList(), ahora).isEmpty())
    }

    @Test
    fun elMesSeEscribeConMayuscula() {
        assertEquals("Diciembre 2026", FormatoEquipo.mesYAnio("2026-12-15T18:00:00.000Z"))
        assertEquals("", FormatoEquipo.mesYAnio(null))
    }

    // ───── G4: el dinero sin repetir ni adivinar ─────

    private fun zona(vendidos: Int, ingreso: Double) = ZonaResumen("z", "Zona", 100.0, 50, vendidos, 0, 50 - vendidos, ingreso)

    @Test
    fun sinOrdenesLasZonasNoLlevanCifraDeDineroNiDicenSinOrdenes() {
        assertNull(textoDeIngreso(zona(10, 0.0), mostrarIngreso = false))
        assertNull(textoDeIngreso(zona(0, 0.0), mostrarIngreso = false))
    }

    @Test
    fun conOrdenesUnaZonaSinVentaPonerGuionYUnaConVentaSuDinero() {
        assertEquals("–", textoDeIngreso(zona(0, 0.0), mostrarIngreso = true))
        assertEquals("$1,000", textoDeIngreso(zona(10, 1000.0), mostrarIngreso = true))
        assertFalse(textoDeIngreso(zona(10, 0.0), mostrarIngreso = true)!!.contains("órdenes"))
    }

    // ───── G7: boletos en las órdenes ─────

    @Test
    fun unaOrdenSinPartidasNoDiceCeroBoletos() {
        assertNull(textoBoletosDeOrden(0))
        assertEquals("1 boleto", textoBoletosDeOrden(1))
        assertEquals("3 boletos", textoBoletosDeOrden(3))
    }

    // ───── B1 en la pantalla: lo que dice una búsqueda sin resultados ─────

    @Test
    fun unaBusquedaSinResultadosDiceQueNoSeEncontroEseTexto() {
        val (titulo, frase) = mensajeDeOrdenesVacias(FiltroOrdenes(texto = "demo"))
        assertEquals("Nada con «demo»", titulo)
        assertFalse(frase, frase.contains("filtros"))
        assertTrue(frase, frase.contains("folio"))
    }

    @Test
    fun unaBusquedaConOtrosFiltrosSugiereQuitarlos() {
        val (_, frase) = mensajeDeOrdenesVacias(FiltroOrdenes(texto = "ana", estado = "PENDING"))
        assertTrue(frase, frase.contains("quita alguno"))
    }

    @Test
    fun sinFiltrosNiTextoDiceQueTodaviaNoHayOrdenes() {
        assertEquals("Todavía no hay ventas", mensajeDeOrdenesVacias(FiltroOrdenes()).first)
        assertEquals("No hay ventas así", mensajeDeOrdenesVacias(FiltroOrdenes(estado = "PENDING")).first)
    }

    // ───── Hoy sin ventas ─────

    private fun hoy(ventas: Double, ordenes: Int, porHora: List<Double> = List(24) { 0.0 }) =
        HoyAdmin(ventas, 0, ordenes, porHora, 12)

    @Test
    fun sinVentasNiOrdenesNiBarrasLaTarjetaEsCompacta() {
        assertTrue(sinVentasHoy(hoy(0.0, 0)))
        assertFalse(sinVentasHoy(hoy(150.0, 1, List(24) { if (it == 9) 150.0 else 0.0 })))
        assertFalse(sinVentasHoy(hoy(0.0, 2)))
    }

    @Test
    fun laAlertaPegaLosNumerosASuSimboloYNoDejaPorcientoSolo() {
        val t = textoDeAlerta(67, 80, 2)
        assertEquals("Lleva 67 % vendido y por la fecha debería ir en 80 %. Y 2 más van igual.", t.replace(nbsp, ' '))
        assertTrue(t.contains("67$nbsp%"))
        assertFalse(textoDeAlerta(67, 80, 0).contains("Y 0"))
    }

    // ───── Menor 5: contraste del porcentaje grande ─────

    private fun canal(c: Float): Double = if (c <= 0.03928f) c / 12.92 else ((c + 0.055) / 1.055).pow(2.4)
    private fun luminancia(c: Color): Double = 0.2126 * canal(c.red) + 0.7152 * canal(c.green) + 0.0722 * canal(c.blue)
    private fun contraste(a: Color, b: Color): Double {
        val la = luminancia(a)
        val lb = luminancia(b)
        return (maxOf(la, lb) + 0.05) / (minOf(la, lb) + 0.05)
    }

    @Test
    fun elPorcentajeGrandeSeLeeSobreLaTarjetaEnCadaPiel() {
        for (piel in listOf(Pieles.Admin, Pieles.AdminOscuro)) {
            for ((nombre, color) in listOf("exito" to piel.exito, "aviso" to piel.aviso, "peligro" to piel.peligro)) {
                val texto = colorDeTextoSobreTinte(color, piel.oscura)
                val c = contraste(texto, piel.superficie)
                assertTrue("$nombre en piel oscura=${piel.oscura}: $c", c >= 4.5)
            }
        }
    }

    @Test
    fun laLetraDeLaAlertaSeLeeSobreSuFondoSuave() {
        for (piel in listOf(Pieles.Admin, Pieles.AdminOscuro)) {
            val fondo = tintaCompuesta(piel.aviso, piel.fondo, alfa = 0.12f)
            val c = contraste(colorDeTextoSobreTinte(piel.aviso, piel.oscura), fondo)
            assertTrue("aviso piel oscura=${piel.oscura}: $c", c >= 4.5)
            assertNotNull(fondo)
        }
    }
}
