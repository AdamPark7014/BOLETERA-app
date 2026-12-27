package mx.boletera.mobile.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Los mismos casos que `apps/admin/lib/sistema-hoy.test.ts`. */
class AdminDecisionesTest {

    private val ahora = FormatoEquipo.parseInstante("2026-12-25T18:00:00Z")!!

    private fun orden(id: String, quien: String?, monto: Double, desde: String, cobrado: Double? = null, boletos: Int = 1) = OrdenAdmin(
        id = id, folio = "ORD-$id", estado = "PENDING", canal = "WEB", comprador = quien, correo = null, creada = desde,
        eventoId = "e1", evento = "Jazz", boletos = boletos, total = monto, reembolsos = 0, cobrado = cobrado,
    )

    private fun alerta(id: String, etiqueta: String, dominio: String = "inventory", severidad: String = "warning", entidad: String = "e1") =
        AlertaOperativa(id, dominio, severidad, "Inventario bajo — $etiqueta", "Quedan 3 de 40 en $etiqueta", "", "event", entidad, etiqueta)

    private val reembolsos = parsePaginaDeReembolsos(
        """{"hasMore":false,"data":[
            {"id":"r2","amount":"10","requestedAt":"2026-12-24T00:00:00Z","order":{"id":"o3","buyerName":"Raúl","event":{"title":"Comedia"}}},
            {"id":"r1","amount":"20","requestedAt":"2026-12-20T00:00:00Z","order":{"id":"o2","buyerName":"Lucía"}}]}""",
    )

    @Test
    fun primeroLoCobradoSinBoletoYLosTotalesCuentanLoQueNoCabe() {
        val lista = armarDecisiones(
            PendientesDeDecidir(
                porReembolsar = listOf(orden("o1", "Jorge", 1.0, "2026-12-25T16:00:00Z", cobrado = 3348.0, boletos = 2)),
                totalPorReembolsar = 3,
                reembolsos = reembolsos.reembolsos,
                sinRed = 1,
                sinConfirmar = listOf(
                    orden("p2", "Karla", 50.0, "2026-12-25T17:15:00Z"),
                    orden("p1", "Diego", 100.0, "2026-12-25T17:00:00Z"),
                ),
            ),
            contracargos = 0,
            alertas = listOf(alerta("z1", "Balcón"), alerta("z2", "Luneta", entidad = "e2")),
        )
        assertEquals(
            listOf("sb-o1", "sb-mas", "re-r1", "re-r2", "sin-red", "pagos", "aviso-Inventario bajo"),
            lista.filas.map { it.clave },
        )
        assertEquals(3 + 2 + 1 + 2 + 1, lista.total)
        assertEquals("Jorge pagó y no recibió boletos", lista.filas[0].titulo)
        assertEquals("2 boletos de Jazz · comprados en la web", lista.filas[0].detalle)
        assertEquals(3348.0, lista.filas[0].monto!!, 0.001)
        assertEquals(DestinoAtencion.Orden("o1", "ORD-o1"), lista.filas[0].destino)
        val pagos = lista.filas.first { it.clave == "pagos" }
        assertEquals("2 pagos sin confirmar", pagos.titulo)
        assertEquals("Karla y Diego", pagos.detalle)
        assertEquals(150.0, pagos.monto!!, 0.001)
        assertEquals("2026-12-25T17:00:00Z", pagos.desde)
        assertEquals("Inventario bajo · 2", lista.filas.last().titulo)
        assertEquals("Balcón y Luneta", lista.filas.last().detalle)
    }

    @Test
    fun unSoloPagoDiceDeQuienEsYSiFaltanFilasNoInventaLaSuma() {
        val uno = armarDecisiones(PendientesDeDecidir(sinConfirmar = listOf(orden("p", "Diego", 100.0, "2026-12-25T17:00:00Z"))), 0, emptyList())
        assertEquals("Pago de Diego sin confirmar", uno.filas.single().titulo)
        assertEquals("Jazz", uno.filas.single().detalle)
        val muchos = armarDecisiones(
            PendientesDeDecidir(sinConfirmar = listOf(orden("p", null, 100.0, "2026-12-25T17:00:00Z")), totalSinConfirmar = 9), 0, emptyList(),
        )
        assertNull(muchos.filas.single().monto)
        assertEquals("Comprador sin nombre y 8 más", muchos.filas.single().detalle)
        assertEquals(9, muchos.total)
    }

    @Test
    fun elRitmoYLosAvisosInformativosNoPidenDecision() {
        val lista = armarDecisiones(
            PendientesDeDecidir(), 0,
            listOf(alerta("a", "x", dominio = "events"), alerta("b", "y", severidad = "info")),
        )
        assertTrue(lista.filas.isEmpty())
        assertEquals("Nada espera tu decisión", tituloDeDecisiones(lista.total))
    }

    @Test
    fun unSoloAvisoAbreSuEventoYElContracargoNoPrometeUnToque() {
        val lista = armarDecisiones(PendientesDeDecidir(), 2, listOf(alerta("a", "VIP")))
        assertEquals("2 contracargos abiertos", lista.filas[0].titulo)
        assertEquals(DestinoAtencion.Ninguno, lista.filas[0].destino)
        assertEquals("Inventario bajo: VIP", lista.filas[1].titulo)
        assertEquals(DestinoAtencion.Evento("e1"), lista.filas[1].destino)
        assertEquals("3 cosas esperan tu decisión", tituloDeDecisiones(lista.total))
        assertEquals("1 cosa espera tu decisión", tituloDeDecisiones(1))
    }

    @Test
    fun soloVePendientesQuienPuedeDecidirlos() {
        listOf("ADMIN", "SUPER_ADMIN", "FINANCE", "VENUE_MANAGER").forEach { assertTrue(it, tieneDecisiones(it)) }
        listOf("MARKETING", "AUDITOR", "SUPPORT").forEach { assertFalse(it, tieneDecisiones(it)) }
    }

    @Test
    fun haceCuantoYCuandoYaEsViejo() {
        assertEquals("ahora", haceCuantoEspera("2026-12-25T18:00:00Z", ahora))
        assertEquals("hace 45 min", haceCuantoEspera("2026-12-25T17:15:00Z", ahora))
        assertEquals("hace 2 h", haceCuantoEspera("2026-12-25T16:00:00Z", ahora))
        assertEquals("hace 1 día", haceCuantoEspera("2026-12-24T18:00:00Z", ahora))
        assertEquals("hace 3 días", haceCuantoEspera("2026-12-22T18:00:00Z", ahora))
        assertEquals("", haceCuantoEspera(null, ahora))
        assertTrue(yaEsViejo("2026-12-23T18:00:00Z", ahora))
        assertFalse(yaEsViejo("2026-12-24T18:00:00Z", ahora))
    }

    @Test
    fun laZonaDiceSuEventoEntreParentesis() {
        assertEquals("General (Gala en el Foro)", zonaConEvento("General — Gala en el Foro"))
        assertEquals("VIP", zonaConEvento("VIP"))
    }

    @Test
    fun laPaginaDeOrdenesTraeElTotalYLoCobrado() {
        val p = parsePaginaOrdenes("""{"total":7,"data":[{"id":"a","chargedAmount":"3348","expectedAmount":"1"},{"id":"b","chargedAmount":null,"expectedAmount":"5"}]}""")
        assertEquals(7, p.totalDeFilas)
        assertEquals(3348.0, p.ordenes[0].cobrado!!, 0.001)
        assertNull(p.ordenes[1].cobrado)
    }

    @Test
    fun porDevolverNoSumaMonedasYEnCeroNoSeEnsena() {
        val p = parsePorDevolver("""{"count":3,"amounts":[{"currency":"MXN","amount":3348},{"currency":"USD","amount":50}],"since":"2026-12-23T18:00:00Z"}""")!!
        assertEquals(listOf("$3,348.00", "US$50.00"), p.cifras)
        assertEquals("3 cobros · el más viejo hace 2 días", p.detalle(ahora))
        val uno = parsePorDevolver("""{"count":1,"amounts":[],"since":null}""")!!
        assertEquals("1 cobro", uno.detalle(ahora))
        assertTrue(uno.cifras.isEmpty())
        assertNull(parsePorDevolver("""{"count":0,"amounts":[],"since":null}"""))
    }
}
