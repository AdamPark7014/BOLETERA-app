package mx.boletera.mobile.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Ronda 2 de la taquilla: turno retomado, zonas por nivel, cobro mixto y cortesía, entregar y funciones. */
class TaquillaRonda2Test {

    // 13 dic 2026, 20:00 en México (UTC-6)
    private val ahora = milisDeIso("2026-12-14T02:00:00Z")!!

    // ── Turno retomado ──

    @Test
    fun turnoDeHoyDiceLaHoraYElDeOtroDiaDiceLaFecha() {
        assertEquals("Turno desde las 11:22 a. m.", etiquetaDeTurno("2026-12-13T17:22:00Z", ahora))
        val ayer = etiquetaDeTurno("2026-12-12T17:22:00Z", ahora)
        assertTrue(ayer, ayer.startsWith("Turno desde ") && !ayer.startsWith("Turno desde las"))
        assertTrue(ayer, ayer.contains("11:22"))
        assertEquals("Turno abierto", etiquetaDeTurno(null, ahora))
    }

    @Test
    fun masDeDoceHorasEsTurnoLargo() {
        assertTrue(turnoDemasiadoLargo("2026-12-13T05:00:00Z", ahora))
        assertFalse(turnoDemasiadoLargo("2026-12-13T20:00:00Z", ahora))
        assertFalse(turnoDemasiadoLargo(null, ahora))
    }

    // ── Zonas por nivel ──

    @Test
    fun partirZonaSeparaNivelYSeccion() {
        assertEquals(ZonaPartida("Cielo", "301"), partirZona("Cielo 301"))
        assertEquals(ZonaPartida("Nivel 300", "310"), partirZona("Nivel 300 · 310"))
        assertEquals(ZonaPartida("Palcos primeros", "Centro"), partirZona("Palcos primeros · Centro"))
        assertEquals(ZonaPartida("Platea · Visibilidad limitada", "101"), partirZona("Platea 101 · Visibilidad limitada"))
        assertEquals(ZonaPartida("Pista General", null), partirZona("Pista General"))
    }

    private fun oferta(id: String, nombre: String, precio: Double, libres: Int? = 10, disponible: Boolean = true) =
        PosOferta(id, nombre, precio, libres, disponible)

    @Test
    fun agruparPorNivelPoneElMasCaroPrimeroYCuentaLasSecciones() {
        val niveles = agruparPorNivel(
            listOf(
                oferta("1", "Cielo 302", 780.0),
                oferta("2", "Cielo 301", 780.0),
                oferta("3", "Platea 101", 1500.0, libres = 0),
                oferta("4", "Cielo 410", 600.0),
            ),
        )
        assertEquals(listOf("Platea", "Cielo", "Cielo"), niveles.map { it.nombre })
        assertEquals(listOf(1500.0, 780.0, 600.0), niveles.map { it.precio })
        val cielo = niveles[1]
        assertEquals(listOf("2", "1"), cielo.zonas.map { it.id })
        assertEquals(20, cielo.libres)
        assertFalse(cielo.agotado)
        assertTrue(niveles[0].agotado)
        assertEquals("Cielo $780.00 · 2 secciones", cielo.etiqueta("$780.00"))
        assertEquals("Platea $1,500.00", niveles[0].etiqueta("$1,500.00"))
    }

    @Test
    fun buscarZonasEncuentraPorNumeroSinAcentos() {
        val zonas = listOf(oferta("1", "Nivel 300 · 305", 500.0), oferta("2", "Nivel 300 · 310", 500.0), oferta("3", "Pista Élite", 900.0))
        assertEquals(listOf("1"), buscarZonas(zonas, "305").map { it.id })
        assertEquals(listOf("3"), buscarZonas(zonas, "elite").map { it.id })
        assertTrue(buscarZonas(zonas, "").isEmpty())
        assertEquals(2, buscarZonas(zonas, "nivel").size)
    }

    @Test
    fun sinAcentosIgualaMayusculasYAcentos() {
        assertEquals("jose perez", sinAcentos("  JOSÉ Pérez "))
    }

    // ── Entregar ──

    private fun orden(id: String, funcion: String, entregada: Boolean, boletos: List<PosBoletoOrden> = emptyList()) = PosOrden(
        orderId = id, folio = "F$id", comprador = "Ana", correo = null, total = 100.0, funcion = funcion,
        entregadaEn = if (entregada) "2026-12-13T18:00:00Z" else null, entregadaPor = null, boletos = boletos,
    )

    @Test
    fun entregarMuestraPrimeroLoPendienteYSoloDeLaFuncion() {
        val todas = listOf(orden("1", "Final", true), orden("2", "Final", false), orden("3", "Otra", false), orden("4", "Final", false))
        assertEquals(listOf("2", "3", "4", "1"), ordenesSinEntregarPrimero(todas).map { it.orderId })
        assertEquals(listOf("1", "2", "4"), ordenesDeLaFuncion(todas, "FINAL").map { it.orderId })
        assertEquals(4, ordenesDeLaFuncion(todas, null).size)
    }

    @Test
    fun resumenDeBoletosJuntaIguales() {
        val b = { lugar: String -> PosBoletoOrden("c", "SOLD", lugar) }
        assertEquals("2 × Entrada general", resumenDeBoletos(listOf(b("GA"), b("GA"))))
        assertEquals("Sección A · Fila 3 · Asiento 12, 2 × Entrada general", resumenDeBoletos(listOf(b("Sección A · Fila 3 · Asiento 12"), b("GA"), b("GA"))))
        assertEquals("Sin boletos", resumenDeBoletos(emptyList()))
    }

    // ── Cobro ──

    @Test
    fun desgloseNombraSoloLoQueHay() {
        assertEquals("${dinero(780.0)} + cargo por servicio ${dinero(120.0)} + IVA ${dinero(82.8)}", desgloseDeTotal(780.0, 120.0, 82.8))
        assertEquals(dinero(100.0), desgloseDeTotal(100.0, 0.0, 0.0))
        assertTrue(desgloseDeTotal(100.0, 10.0, 0.0, descuento = 20.0).endsWith("− descuento ${dinero(20.0)}"))
    }

    @Test
    fun efectivoDelMixtoNoPasaDelTotalNiBajaDeCero() {
        assertEquals(300.0, efectivoDeMixto(1000.0, "300"), 0.001)
        assertEquals(1000.0, efectivoDeMixto(1000.0, "5000"), 0.001)
        assertEquals(0.0, efectivoDeMixto(1000.0, ""), 0.001)
        assertEquals(0.0, efectivoDeMixto(-5.0, "10"), 0.001)
    }

    @Test
    fun denominacionesSuman() {
        assertEquals(1000.0 * 2 + 500 + 5 * 3 + 1, totalDeDenominaciones(mapOf(1000.0 to 2, 500.0 to 1, 5.0 to 3, 1.0 to 1)), 0.001)
        assertEquals(0.0, totalDeDenominaciones(mapOf(100.0 to -3)), 0.001)
        assertEquals(10, DENOMINACIONES.size)
    }

    @Test
    fun cobroMixtoManda_efectivoYTarjeta_ySuma_elTotal() {
        val venta = PosVenta("ev1", "o1", 2, MetodoPago.MIXTO, emptyMap(), efectivoMixto = 300.0)
        val cuerpo = cuerpoDeCobro("t1", "s1", "u1", venta, "uuid", recibido = 300.0, cambio = 0.0, total = 1000.0)
        val d = cuerpo.getJSONObject("checkoutData")
        assertEquals("CASH", d.getString("paymentMethod"))
        val partes = d.getJSONArray("paymentParts")
        assertEquals(2, partes.length())
        assertEquals("CASH", partes.getJSONObject(0).getString("method"))
        assertEquals(300.0, partes.getJSONObject(0).getDouble("amount"), 0.001)
        assertEquals("CARD", partes.getJSONObject(1).getString("method"))
        assertEquals(700.0, partes.getJSONObject(1).getDouble("amount"), 0.001)
    }

    @Test
    fun cobroConTarjetaNoLlevaPartesNiEfectivo() {
        val venta = PosVenta("ev1", "o1", 1, MetodoPago.TARJETA, emptyMap())
        val d = cuerpoDeCobro("t1", "s1", null, venta, "uuid", recibido = null, cambio = null, total = 500.0).getJSONObject("checkoutData")
        assertFalse(d.has("paymentParts"))
        assertFalse(d.has("cashReceived"))
        assertEquals("CARD", d.getString("paymentMethod"))
    }

    @Test
    fun cortesiaMandaMotivoYPinYNoCobra() {
        val venta = PosVenta("ev1", "o1", 1, MetodoPago.EFECTIVO, emptyMap(), cortesia = true, motivoCortesia = "Prensa", pinGerente = "1234")
        val d = cuerpoDeCobro("t1", "s1", "u1", venta, "uuid", recibido = 500.0, cambio = 0.0).getJSONObject("checkoutData")
        assertTrue(d.getBoolean("isComp"))
        assertEquals("Prensa", d.getString("compReason"))
        assertEquals("1234", d.getString("managerPin"))
        assertEquals("COMP", d.getString("paymentMethod"))
        assertFalse(d.has("cashReceived"))
    }

    @Test
    fun cortesiaSinMotivoUsaElMotivoDeLaCasa() {
        val venta = PosVenta("ev1", "o1", 1, MetodoPago.EFECTIVO, emptyMap(), cortesia = true, motivoCortesia = "  ", pinGerente = "1234")
        val d = cuerpoDeCobro("t1", "s1", null, venta, "uuid", null, null).getJSONObject("checkoutData")
        assertEquals("house", d.getString("compReason"))
    }

    @Test
    fun codigoDeDescuentoViajaEnElCobro() {
        val venta = PosVenta("ev1", "o1", 1, MetodoPago.EFECTIVO, emptyMap(), codigoPromo = " PROMO10 ")
        val d = cuerpoDeCobro("t1", "s1", null, venta, "uuid", 500.0, 0.0).getJSONObject("checkoutData")
        assertEquals("PROMO10", d.getString("discountCode"))
    }

    @Test
    fun laFirmaDeLaVentaCambiaConElPagoMixtoLaCortesiaYElCodigo() {
        val base = PosVenta("ev1", "o1", 2, MetodoPago.EFECTIVO, emptyMap())
        assertFalse(base.firma() == base.copy(efectivoMixto = 50.0).firma())
        assertFalse(base.firma() == base.copy(cortesia = true).firma())
        assertFalse(base.firma() == base.copy(codigoPromo = "X").firma())
        assertEquals(base.firma(), base.copy().firma())
    }

    // ── Funciones ──

    private fun funcion(id: String, inicio: String?) = PosFuncion(id, "F$id", inicio, null, emptyList(), emptyList())

    @Test
    fun laFuncionEnCursoVaPrimeraLuegoHoyLuegoProximasYAlFinalPasadas() {
        // Ahora: 13 dic 20:00 MX
        val enCurso = funcion("curso", "2026-12-14T00:30:00Z") // empezó 19:30 MX
        val hoyMasTarde = funcion("hoy", "2026-12-14T04:00:00Z") // 22:00 MX de hoy
        val manana = funcion("manana", "2026-12-15T02:00:00Z")
        val ayer = funcion("ayer", "2026-12-12T02:00:00Z")
        val orden = ordenarFuncionesParaElegir(listOf(ayer, manana, hoyMasTarde, enCurso), ahora).map { it.id }
        assertEquals(listOf("curso", "hoy", "manana", "ayer"), orden)
        assertEquals(MomentoFuncion.EN_CURSO, momentoDeFuncion(enCurso.inicio, ahora))
        assertEquals(MomentoFuncion.HOY, momentoDeFuncion(hoyMasTarde.inicio, ahora))
        assertEquals(MomentoFuncion.PROXIMA, momentoDeFuncion(manana.inicio, ahora))
        assertEquals(MomentoFuncion.PASADA, momentoDeFuncion(ayer.inicio, ahora))
        assertEquals("En curso", MomentoFuncion.EN_CURSO.etiqueta)
        assertNull(MomentoFuncion.PASADA.etiqueta)
    }

    @Test
    fun unaFuncionQueEmpezoHaceMasDeSeisHorasYaNoEstaEnCurso() {
        assertEquals(MomentoFuncion.PASADA, momentoDeFuncion("2026-12-13T14:00:00Z", ahora + 7 * 3600_000L))
    }
}
