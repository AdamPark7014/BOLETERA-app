package mx.boletera.mobile.ui.taquilla

import mx.boletera.mobile.data.AsientosMapa
import mx.boletera.mobile.data.EstadoAsiento
import mx.boletera.mobile.data.LimitesMapa
import mx.boletera.mobile.data.PosOferta
import mx.boletera.mobile.data.SeccionMapa
import mx.boletera.mobile.ui.mapa.AsientoElegido
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Lugar exacto en la taquilla: la lógica sin pantalla (qué asientos valen, cuáles ganó otro, la lista accesible). */
class TaquillaLugarTest {

    private fun elegido(id: String, oferta: String = "o1", fila: String = "A", numero: String = id) =
        AsientoElegido(id, oferta, "Platea", fila, numero, 0, 0f, 0f)

    /** Una sección con las filas dadas: cada par es (fila, número) y el id es «fila-número». */
    private fun seccion(vararg lugares: Pair<String, String>): SeccionMapa {
        val n = lugares.size
        val a = AsientosMapa(
            ids = Array(n) { "${lugares[it].first}-${lugares[it].second}" },
            xs = FloatArray(n) { it * 10f },
            ys = FloatArray(n) { 5f },
            filas = Array(n) { lugares[it].first },
            numeros = Array(n) { lugares[it].second },
            palcos = IntArray(n),
            restringido = BooleanArray(n),
            letrerosDeFila = emptyList(),
        )
        val poligono = floatArrayOf(0f, 0f, 100f, 0f, 100f, 10f, 0f, 10f)
        return SeccionMapa("s1", "platea", "Platea", null, 0, poligono, LimitesMapa(0f, 0f, 100f, 10f), 50f, 5f, null, a)
    }

    // ── Reglas de la venta ──

    @Test
    fun elMaximoEsLoQueQuedaLibreHastaNoventaYNueve() {
        assertEquals(12, LugarExacto.maximo(12))
        assertEquals(99, LugarExacto.maximo(500))
        assertEquals(99, LugarExacto.maximo(null))
        assertEquals(0, LugarExacto.maximo(-3))
    }

    @Test
    fun losIdsSeMandanSinRepetirYEnElOrdenEnQueSeEligieron() {
        val lista = listOf(elegido("c"), elegido("a"), elegido("c"), elegido("b"))
        assertEquals(listOf("c", "a", "b"), LugarExacto.ids(lista))
    }

    @Test
    fun alCambiarDeZonaSoloQuedanLosAsientosDeEsaZona() {
        val lista = listOf(elegido("1", "o1"), elegido("2", "o2"), elegido("3", "o1"))
        assertEquals(listOf("1", "3"), LugarExacto.deLaZona(lista, "o1").map { it.id })
        assertTrue(LugarExacto.deLaZona(lista, "o9").isEmpty())
    }

    @Test
    fun laZonaDelPlanoSaleDeLaZonaDeLaVentaConElPrecioDeLista() {
        val o = LugarExacto.ofertaParaElPlano(PosOferta("o1", "Platea 102", 850.0, 40, true, zona = "platea-102"))
        assertEquals("platea-102", o.zone)
        assertEquals(850.0, o.basePrice, 0.0)
        // En taquilla no hay cargos aparte: el precio con todo es el de lista.
        assertEquals(850.0, o.allInPrice, 0.0)
        assertEquals(40, o.remainingQuantity)
        assertTrue(o.isAvailable)
    }

    // ── Asiento ganado por otro ──

    @Test
    fun loElegidoQueOtroAparatoYaTomoSaleDeLaSeleccion() {
        val lista = listOf(elegido("A-1"), elegido("A-2"), elegido("A-3"))
        val estados = mapOf(
            "A-1" to EstadoAsiento.DISPONIBLE,
            "A-2" to EstadoAsiento.APARTADO,
            "A-3" to EstadoAsiento.VENDIDO,
        )
        val (libres, perdidos) = LugarExacto.separarNoLibres(lista, estados)
        assertEquals(listOf("A-1"), libres.map { it.id })
        assertEquals(listOf("A-2", "A-3"), perdidos.map { it.id })
    }

    @Test
    fun unAsientoQueElServidorNoListaNoEstaLibre() {
        val (libres, perdidos) = LugarExacto.separarNoLibres(listOf(elegido("A-1"), elegido("Z-9")), mapOf("A-1" to EstadoAsiento.DISPONIBLE))
        assertEquals(listOf("A-1"), libres.map { it.id })
        assertEquals(listOf("Z-9"), perdidos.map { it.id })
    }

    @Test
    fun mientrasNoSeSabeElEstadoNoSeSueltaNada() {
        val lista = listOf(elegido("A-1"), elegido("A-2"))
        val (libres, perdidos) = LugarExacto.separarNoLibres(lista, emptyMap())
        assertEquals(2, libres.size)
        assertTrue(perdidos.isEmpty())
    }

    @Test
    fun elAvisoDicePorQueYQueHacer() {
        assertNull(LugarExacto.avisoDePerdidos(0))
        assertEquals("Otro aparato ya tomó 1 de tus asientos. Elige otro.", LugarExacto.avisoDePerdidos(1))
        assertEquals("Otro aparato ya tomó 3 de tus asientos. Elige otros.", LugarExacto.avisoDePerdidos(3))
        assertTrue(LugarExacto.AVISO_GANADO_POR_OTRO.contains("Elige de nuevo"))
    }

    // ── Tocar asientos en la lista ──

    @Test
    fun tocarUnAsientoLoAgregaYTocarloOtraVezLoQuita() {
        val (uno, aviso1) = LugarExacto.alternar(emptyList(), elegido("A-1"), 4)
        assertEquals(listOf("A-1"), uno.map { it.id })
        assertNull(aviso1)
        val (ninguno, aviso2) = LugarExacto.alternar(uno, elegido("A-1"), 4)
        assertTrue(ninguno.isEmpty())
        assertNull(aviso2)
    }

    @Test
    fun alPasarDelMaximoNoAgregaYDiceElTope() {
        val lista = listOf(elegido("A-1"), elegido("A-2"))
        val (igual, aviso) = LugarExacto.alternar(lista, elegido("A-3"), 2)
        assertEquals(lista, igual)
        assertEquals("Máximo 2 asientos por compra.", aviso)
        assertEquals("Esta zona solo tiene 1 lugar libre.", LugarExacto.alternar(listOf(elegido("A-1")), elegido("A-2"), 1).second)
    }

    @Test
    fun unAsientoDeOtraZonaEmpiezaUnaSeleccionNueva() {
        val (nueva, aviso) = LugarExacto.alternar(listOf(elegido("A-1", "o1")), elegido("B-1", "o2"), 4)
        assertEquals(listOf("B-1"), nueva.map { it.id })
        assertNull(aviso)
    }

    // ── Textos ──

    @Test
    fun losTextosDelBotonYDelResumen() {
        assertEquals("Elige un asiento", LugarExacto.textoDelBoton(0))
        assertEquals("Usar 1 asiento", LugarExacto.textoDelBoton(1))
        assertEquals("Usar 3 asientos", LugarExacto.textoDelBoton(3))
        assertEquals("1 asiento", LugarExacto.titulo(1))
        assertEquals("Fila A: 1–3 · Fila B: 7", LugarExacto.resumen(listOf(elegido("1", numero = "1"), elegido("2", numero = "2"), elegido("3", numero = "3"), elegido("7", fila = "B", numero = "7"))))
        assertEquals("12 libres de 40", LugarExacto.textoDeLibres(12, 40))
        assertEquals("1 libre de 40", LugarExacto.textoDeLibres(1, 40))
        assertEquals("Sin lugares libres", LugarExacto.textoDeLibres(0, 40))
    }

    @Test
    fun cadaAsientoSeLeeCompletoYDiceSuEstadoConPalabras() {
        assertEquals("Fila A, asiento 12, libre", LugarExacto.descripcionDeLugar("A", "12", 0, EstadoAsiento.DISPONIBLE, false))
        assertEquals("Fila A, asiento 12, elegido", LugarExacto.descripcionDeLugar("A", "12", 0, EstadoAsiento.DISPONIBLE, true))
        assertEquals("Fila A, asiento 12, ocupado", LugarExacto.descripcionDeLugar("A", "12", 0, EstadoAsiento.VENDIDO, false))
        assertEquals("Fila A, asiento 12, apartado por otra persona", LugarExacto.descripcionDeLugar("A", "12", 0, EstadoAsiento.APARTADO, false))
        assertEquals("Fila A, asiento 12, revisando", LugarExacto.descripcionDeLugar("A", "12", 0, null, false))
        assertEquals("Palco 3, Fila A, asiento 2, libre", LugarExacto.descripcionDeLugar("A", "2", 3, EstadoAsiento.DISPONIBLE, false))
    }

    @Test
    fun soloUnAsientoLibreSePuedeElegir() {
        assertTrue(LugarExacto.sePuedeElegir(EstadoAsiento.DISPONIBLE))
        assertFalse(LugarExacto.sePuedeElegir(EstadoAsiento.APARTADO))
        assertFalse(LugarExacto.sePuedeElegir(EstadoAsiento.VENDIDO))
        assertFalse(LugarExacto.sePuedeElegir(null))
    }

    // ── La lista accesible ──

    @Test
    fun lasFilasSeOrdenanComoSeLeenYLosAsientosPorNumero() {
        val s = seccion("B" to "1", "A" to "10", "A" to "2", "AA" to "1", "A" to "1")
        val estados = s.asientos!!.ids.associateWith { EstadoAsiento.DISPONIBLE }
        val filas = LugarExacto.filasDeLaSeccion(s, estados)
        // A, B y después AA (más larga); dentro de A, 1, 2, 10.
        assertEquals(listOf("A", "B", "AA"), filas.map { it.etiqueta })
        assertEquals(listOf("1", "2", "10"), filas[0].lugares.map { it.numero })
        assertEquals("Fila A", filas[0].titulo)
        assertEquals(3, filas[0].libres)
    }

    @Test
    fun cuentaLosLibresYMarcaOcupadosYLosQueElServidorNoLista() {
        val s = seccion("A" to "1", "A" to "2", "A" to "3")
        val fila = LugarExacto.filasDeLaSeccion(
            s,
            mapOf("A-1" to EstadoAsiento.DISPONIBLE, "A-2" to EstadoAsiento.APARTADO),
        ).single()
        assertEquals(1, fila.libres)
        assertEquals(EstadoAsiento.DISPONIBLE, fila.lugares[0].estado)
        assertEquals(EstadoAsiento.APARTADO, fila.lugares[1].estado)
        // El que el servidor no menciona no está libre.
        assertEquals(EstadoAsiento.VENDIDO, fila.lugares[2].estado)
    }

    @Test
    fun sinEstadosTodaviaNingunAsientoSePuedeElegir() {
        val s = seccion("A" to "1", "A" to "2")
        val sinLeer = LugarExacto.filasDeLaSeccion(s, null).single()
        assertTrue(sinLeer.lugares.all { it.estado == null })
        assertEquals(0, sinLeer.libres)
        assertTrue(LugarExacto.filasDeLaSeccion(s, emptyMap()).single().lugares.all { it.estado == null })
    }

    @Test
    fun unaSeccionSinAsientosNoTieneFilas() {
        val poligono = floatArrayOf(0f, 0f, 4f, 0f, 4f, 4f, 0f, 4f)
        val pista = SeccionMapa("p", "pista", "Pista", null, 0, poligono, LimitesMapa(0f, 0f, 4f, 4f), 2f, 2f, 500, null)
        assertTrue(LugarExacto.filasDeLaSeccion(pista, emptyMap()).isEmpty())
    }

    @Test
    fun elAsientoDeLaListaSeArmaComoElQueArmaElPlano() {
        val s = seccion("A" to "1", "A" to "2")
        val e = LugarExacto.elegido(s, 1, "o1", "Platea 102")
        assertNotNull(e)
        assertEquals("A-2", e!!.id)
        assertEquals("o1", e.ofertaId)
        assertEquals("Platea 102", e.zona)
        assertEquals("A", e.fila)
        assertEquals("2", e.numero)
        assertEquals(10f, e.x, 0f)
        assertNull(LugarExacto.elegido(s, 5, "o1", "Platea 102"))
        assertNull(LugarExacto.elegido(s, -1, "o1", "Platea 102"))
    }
}
