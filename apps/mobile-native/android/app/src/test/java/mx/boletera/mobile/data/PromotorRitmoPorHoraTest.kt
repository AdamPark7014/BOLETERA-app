package mx.boletera.mobile.data

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * «Ritmo de venta» por hora (21-12-2026): el API manda `hourly` (hoy y los 7 días anteriores, hora de México) y la app dibuja la curva de
 * hoy contra el promedio por hora de esos días. Con un API que todavía no lo manda, todo queda como siempre.
 */
class PromotorRitmoPorHoraTest {

    private fun h(dia: String, hora: Int, boletos: Int) = HoraVenta(dia, hora, boletos, boletos * 100.0)

    @Test
    fun sinHourlyNoHayCurva() {
        assertNull(curvaDeRitmo(null))
        // Con el campo pero sin ventas de ningún día: tampoco hay nada que dibujar.
        assertNull(curvaDeRitmo(VentasPorHora("2026-12-21", 14, emptyList())))
    }

    @Test
    fun elRealEsElAcumuladoDeHoyHastaLaHoraActual() {
        val c = curvaDeRitmo(
            VentasPorHora(
                "2026-12-21", 3,
                listOf(h("2026-12-21", 0, 2), h("2026-12-21", 2, 5), h("2026-12-21", 3, 1), h("2026-12-21", 9, 99)),
            ),
        )!!
        // Las horas después de «ahora» no cuentan; una hora sin venta repite el acumulado.
        assertEquals(listOf(2, 2, 7, 8), c.real)
        assertEquals(3, c.horaActual)
    }

    @Test
    fun loEsperadoEsElPromedioPorHoraDeLosSieteDiasAnterioresAcumulado() {
        val filas = buildList {
            // 7 días con 7 boletos a las 10:00 cada uno => 1 por día a las 10:00 en promedio.
            for (d in 14..20) add(h("2026-12-$d", 10, 7))
            // 14 boletos a las 18:00 en un solo día => 2 al día en promedio.
            add(h("2026-12-19", 18, 14))
        }
        val c = curvaDeRitmo(VentasPorHora("2026-12-21", 23, filas))!!
        assertEquals(24, c.esperado.size)
        assertEquals(0.0, c.esperado[9], 1e-9)
        assertEquals(7.0, c.esperado[10], 1e-9)
        assertEquals(7.0, c.esperado[17], 1e-9)
        assertEquals(9.0, c.esperado[18], 1e-9)
        assertEquals(9.0, c.esperado[23], 1e-9)
    }

    @Test
    fun hoyNoEntraEnElPromedioYSoloSeCuentanSieteDias() {
        val filas = buildList {
            for (d in 10..20) add(h("2026-12-$d", 12, 7)) // 11 días: solo los 7 más recientes (14 a 20).
            add(h("2026-12-21", 12, 70)) // hoy
        }
        val c = curvaDeRitmo(VentasPorHora("2026-12-21", 12, filas))!!
        assertEquals(7.0, c.esperado[12], 1e-9)
        assertEquals(70, c.real[12])
    }

    @Test
    fun elEstadoCompaneHastaLaUltimaHoraCompleta() {
        // Esperado: 10 boletos por hora de las 0 a las 9 (70 al día en 7 días => 10 por hora cada día).
        fun filasPrevias() = buildList {
            for (d in 14..20) for (hr in 0..9) add(h("2026-12-$d", hr, 10))
        }
        fun curva(horaActual: Int, hoy: List<HoraVenta>) =
            curvaDeRitmo(VentasPorHora("2026-12-21", horaActual, filasPrevias() + hoy))!!

        // A las 5:30 (hora 5) la última completa es la 4: esperado acumulado = 50.
        assertEquals(EstadoDeRitmo.ADELANTADO, curva(5, listOf(h("2026-12-21", 2, 60))).estado)
        assertEquals(EstadoDeRitmo.ATRASADO, curva(5, listOf(h("2026-12-21", 2, 40))).estado)
        // Dentro de ±10 %: en ritmo (50 contra 50 y contra 54).
        assertEquals(EstadoDeRitmo.EN_RITMO, curva(5, listOf(h("2026-12-21", 2, 50))).estado)
        assertEquals(EstadoDeRitmo.EN_RITMO, curva(5, listOf(h("2026-12-21", 2, 54))).estado)
        // Pasado el margen del 10 % por cada lado ya no es «en ritmo».
        assertEquals(EstadoDeRitmo.ADELANTADO, curva(5, listOf(h("2026-12-21", 2, 56))).estado)
        assertEquals(EstadoDeRitmo.ATRASADO, curva(5, listOf(h("2026-12-21", 2, 44))).estado)
    }

    @Test
    fun sinConQueCompararNoHayEstado() {
        // Hay ventas hoy pero ningún día anterior: la curva se dibuja, sin «Adelantado/Atrasado» inventado.
        val sin = curvaDeRitmo(VentasPorHora("2026-12-21", 14, listOf(h("2026-12-21", 9, 5))))!!
        assertNull(sin.estado)
        assertEquals(5, sin.real.last())
        // La primera hora del día (0): la hora actual va a medias y no hay hora completa.
        val previas = (14..20).map { h("2026-12-$it", 0, 70) }
        assertNull(curvaDeRitmo(VentasPorHora("2026-12-21", 0, previas + h("2026-12-21", 0, 3)))!!.estado)
        // Menos de un boleto esperado hasta la última hora completa: no se compara.
        assertNull(curvaDeRitmo(VentasPorHora("2026-12-21", 5, listOf(h("2026-12-20", 22, 1), h("2026-12-21", 1, 4))))!!.estado)
    }

    @Test
    fun laDescripcionDeLaCurvaDiceLoVendidoLoEsperadoYComoVa() {
        val previas = (14..20).map { h("2026-12-$it", 1, 1) }
        val c = curvaDeRitmo(VentasPorHora("2026-12-21", 2, previas + h("2026-12-21", 1, 3)))!!
        val d = descripcionDeCurva(c)
        assertTrue(d, d.contains("llevas 3 boletos"))
        assertTrue(d, d.contains("lo esperado a esta hora es 1 boleto"))
        assertTrue(d, d.contains("Vas adelantado"))
    }

    // ── Lectura del API ──

    private val base = """
        {"event":{"id":"e1","title":"Rock","slug":"rock","status":"LIVE","startsAt":"2026-12-12T02:00:00.000Z","venue":{"name":"Foro","city":"CDMX"}},
         "totals":{"capacity":100,"sold":50,"held":0,"available":50,"orders":10,"ticketRevenue":1000,"soldValue":1000,"checkedIn":20,"checkedInLastHour":5},
         "zones":[],"daily":[]
    """.trimIndent()

    @Test
    fun elResumenTraeLasVentasPorHoraSiElApiLasManda() {
        val r = parseResumen(
            base + ""","hourly":{"timezone":"America/Mexico_City","today":"2026-12-21","hour":14,
                "rows":[{"day":"2026-12-20","hour":9,"orders":2,"tickets":5,"revenue":4000},
                        {"day":"2026-12-21","hour":10,"orders":1,"tickets":2,"revenue":1500.5},
                        {"day":"2026-12-21","hour":99,"orders":1,"tickets":2,"revenue":1},
                        {"hour":3,"tickets":1}]}}""",
        )
        val p = r.porHora
        assertNotNull(p)
        assertEquals("2026-12-21", p!!.hoy)
        assertEquals(14, p.horaActual)
        // Las filas rotas (hora fuera de 0 a 23, sin día) se descartan; las buenas se leen tal cual.
        assertEquals(listOf(HoraVenta("2026-12-20", 9, 5, 4000.0), HoraVenta("2026-12-21", 10, 2, 1500.5)), p.filas)
    }

    @Test
    fun conUnApiAnteriorNoHayPorHoraYTodoSigueIgual() {
        assertNull(parseResumen("$base}").porHora)
        // Sin el día o la hora de «ahora» no hay forma de cortar la curva de hoy: tampoco se inventa.
        assertNull(parseVentasPorHora(JSONObject("""{"rows":[]}""")))
        assertNull(parseVentasPorHora(JSONObject("""{"today":"2026-12-21","rows":[]}""")))
        assertNull(parseVentasPorHora(JSONObject("""{"today":"2026-12-21","hour":24,"rows":[]}""")))
        assertNull(parseVentasPorHora(null))
        // Con el día y la hora pero sin ventas: se lee vacío (la curva no se dibuja, ver `sinHourlyNoHayCurva`).
        assertEquals(emptyList<HoraVenta>(), parseVentasPorHora(JSONObject("""{"today":"2026-12-21","hour":0}"""))!!.filas)
    }
}
