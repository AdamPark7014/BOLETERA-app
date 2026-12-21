package mx.boletera.mobile.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * M-ADMIN-2 · compradores y calendario. El calendario usa la forma que contestó `GET events/manage/calendar/:mes/:año`;
 * los compradores se arman con las órdenes de `admin/orders`, igual que el CRM del panel web.
 */
class AdminClientesTest {

    private fun orden(
        id: String,
        comprador: String?,
        correo: String?,
        estado: String = "COMPLETED",
        total: Double = 100.0,
        boletos: Int = 2,
        creada: String = "2026-12-10T12:00:00.000Z",
        relleno: Boolean = false,
    ) = OrdenAdmin(
        id = id, folio = "AN-$id", estado = estado, canal = "WEB", comprador = comprador, correo = correo, creada = creada,
        eventoId = "e1", evento = "Liga Norte", boletos = boletos, total = total, reembolsos = 0, correoDeRelleno = relleno,
    )

    // ── Compradores ──

    @Test
    fun `las ordenes del mismo correo son un solo comprador sin importar mayusculas`() {
        val d = agruparCompradores(
            listOf(
                orden("1", "Ana Pérez", "ana@example.com", total = 300.0, boletos = 3),
                orden("2", "ana perez", "ANA@Example.com", total = 200.0, boletos = 2, creada = "2026-12-15T12:00:00.000Z"),
                orden("3", "Luis Soto", "luis@example.com", total = 50.0, boletos = 1),
            ),
        )
        assertEquals(2, d.compradores.size)
        val ana = d.compradores.first { it.correo?.contains("ana", ignoreCase = true) == true }
        assertEquals(2, ana.ordenes.size)
        assertEquals(500.0, ana.gastado, 0.001)
        assertEquals(5, ana.boletos)
        assertEquals("2026-12-15T12:00:00.000Z", ana.ultimaCompra)
        assertEquals("Ana Pérez", ana.titulo)
        assertEquals("2", ana.ordenesRecientes.first().id)
    }

    @Test
    fun `solo lo cobrado cuenta como gasto`() {
        val d = agruparCompradores(
            listOf(
                orden("1", "Ana", "ana@example.com", "COMPLETED", 300.0, 3),
                orden("2", "Ana", "ana@example.com", "PARTIALLY_REFUNDED", 100.0, 1),
                orden("3", "Ana", "ana@example.com", "CANCELLED", 999.0, 9),
                orden("4", "Ana", "ana@example.com", "PENDING", 888.0, 8),
                orden("5", "Ana", "ana@example.com", "REFUNDED", 777.0, 7),
            ),
        )
        val ana = d.compradores.single()
        assertEquals(400.0, ana.gastado, 0.001)
        assertEquals(4, ana.boletos)
        assertEquals(5, ana.ordenes.size)
        // La orden con reembolso parcial suma completa: la pantalla lo avisa en vez de dar la cifra como neta.
        assertEquals(1, ana.ordenesConReembolsoParcial)
    }

    @Test
    fun `un correo de relleno de taquilla agrupa por nombre y no ofrece escribir`() {
        val d = agruparCompradores(
            listOf(
                orden("1", "Mostrador", "taquilla+1@boletera.local", relleno = true),
                orden("2", "mostrador", "taquilla+2@boletera.local", relleno = true),
                orden("3", "Pedro", "pedro@x.test"),
            ),
        )
        val mostrador = d.compradores.first { it.nombre.equals("Mostrador", ignoreCase = true) }
        assertEquals(2, mostrador.ordenes.size)
        assertNull("el correo de relleno no es de una persona", mostrador.correo)
        assertFalse(mostrador.sePuedeEscribir)
        // `.test` también es un dominio de relleno.
        assertFalse(d.compradores.first { it.nombre == "Pedro" }.sePuedeEscribir)
    }

    @Test
    fun `una orden sin nombre ni correo se cuenta aparte y no inventa a nadie`() {
        val d = agruparCompradores(listOf(orden("1", null, null), orden("2", " ", " "), orden("3", "Ana", "ana@example.com")))
        assertEquals(1, d.compradores.size)
        assertEquals(2, d.sinIdentificar)
    }

    @Test
    fun `se puede ordenar por gasto o por la compra mas reciente`() {
        val ordenes = listOf(
            orden("1", "Ana", "ana@example.com", total = 100.0, creada = "2026-12-01T00:00:00.000Z"),
            orden("2", "Beto", "beto@example.com", total = 900.0, creada = "2026-11-01T00:00:00.000Z"),
            orden("3", "Carla", "carla@example.com", total = 500.0, creada = "2026-12-18T00:00:00.000Z"),
        )
        assertEquals(listOf("Carla", "Ana", "Beto"), agruparCompradores(ordenes, OrdenDeCompradores.RECIENTES).compradores.map { it.titulo })
        assertEquals(listOf("Beto", "Carla", "Ana"), agruparCompradores(ordenes, OrdenDeCompradores.GASTO).compradores.map { it.titulo })
    }

    @Test
    fun `un comprador sin nombre se muestra con su correo`() {
        val c = agruparCompradores(listOf(orden("1", null, "ana@example.com"))).compradores.single()
        assertEquals("ana@example.com", c.titulo)
        assertTrue(c.sePuedeEscribir)
    }

    @Test
    fun `la busqueda ignora acentos mayusculas y encuentra por correo o folio`() {
        val c = agruparCompradores(listOf(orden("77", "José Peña", "jose@example.com"))).compradores.single()
        assertTrue(coincideConBusqueda(c, "jose pena"))
        assertTrue(coincideConBusqueda(c, "PEÑA"))
        assertTrue(coincideConBusqueda(c, "example.com"))
        assertTrue(coincideConBusqueda(c, "an-77"))
        assertTrue(coincideConBusqueda(c, "  "))
        assertFalse(coincideConBusqueda(c, "luis"))
    }

    @Test
    fun `el CSV de compradores lleva una fila por comprador y protege formulas`() {
        val c = agruparCompradores(
            listOf(orden("1", "=SUMA(1)", "ana@example.com", total = 300.5, boletos = 3), orden("2", "Luis, Jr.", "luis@example.com")),
        ).compradores
        val csv = csvDeCompradores(c)
        val lineas = csv.trim().lines()
        assertEquals("nombre,correo,ordenes,boletos,gastado,ultima_compra", lineas.first())
        assertEquals(3, lineas.size)
        assertTrue(lineas.any { it.startsWith("'=SUMA(1),ana@example.com,1,3,300.50") })
        assertTrue(lineas.any { it.startsWith("\"Luis, Jr.\",luis@example.com") })
    }

    // ── Calendario ──

    private val calendario = """
        {"month":12,"year":2026,"calendar":{
          "2026-12-05":[{"id":"e1","title":"Liga Norte — Jornada 12","startsAt":"2026-12-05T23:00:00.000Z","startTime":"17:00","venue":"Arena Norte","capacity":8000,"status":"PUBLISHED","kind":"single"}],
          "2026-12-20":[{"id":"e3","title":"Rock","startsAt":"2026-12-21T03:00:00.000Z","startTime":"21:00","venue":null,"capacity":0,"status":"DRAFT","kind":"series"},
                        {"id":"e2","title":"Brunch","startsAt":"2026-12-20T17:00:00.000Z","startTime":"11:00","venue":"Terraza","capacity":120,"status":"PUBLISHED","kind":"single"}],
          "2026-12-21":[]},
         "totalEvents":3}
    """.trimIndent()

    @Test
    fun `el calendario agrupa por dia y descarta dias vacios`() {
        val c = parseCalendario(calendario)
        assertEquals(2026, c.anio)
        assertEquals(12, c.mes)
        assertEquals(3, c.total)
        assertEquals(listOf("2026-12-05", "2026-12-20"), c.porDia.keys.toList())
        val dia = c.porDia.getValue("2026-12-20")
        assertEquals(2, dia.size)
        assertNull(dia.first { it.id == "e3" }.recinto)
        assertEquals("series", dia.first { it.id == "e3" }.tipo)
        assertEquals(8000, c.porDia.getValue("2026-12-05").single().aforo)
    }

    @Test
    fun `la agenda va en orden de fecha y de hora`() {
        val a = parseCalendario(calendario).agenda
        assertEquals(listOf("2026-12-05", "2026-12-20"), a.map { it.first })
        assertEquals(listOf("e2", "e3"), a[1].second.map { it.id })
    }

    @Test
    fun `un mes sin eventos o una respuesta rara no truena`() {
        val vacio = parseCalendario("""{"month":1,"year":2027,"calendar":{},"totalEvents":0}""")
        assertEquals(0, vacio.total)
        assertTrue(vacio.agenda.isEmpty())
        assertEquals(0, parseCalendario("""{"month":1,"year":2027}""").total)
    }

    @Test
    fun `el mes vecino cruza el cambio de ano`() {
        assertEquals(2027 to 1, mesVecino(2026, 12, 1))
        assertEquals(2026 to 12, mesVecino(2027, 1, -1))
        assertEquals(2026 to 11, mesVecino(2026, 12, -1))
        assertEquals(2026 to 12, mesVecino(2026, 12, 0))
        assertEquals(2025 to 12, mesVecino(2026, 12, -12))
    }

    @Test
    fun `los nombres de mes salen en espanol`() {
        assertEquals("diciembre", nombreDeMes(12))
        assertEquals("enero", nombreDeMes(1))
        assertEquals("", nombreDeMes(13))
        assertEquals("diciembre 2026", tituloDeMes(2026, 12))
    }

    @Test
    fun `el mes actual es el de Mexico aunque en UTC ya sea el siguiente`() {
        // 1-ene-2027 03:00 UTC = 31-dic-2026 21:00 en México.
        val ahora = FormatoEquipo.parseInstante("2027-01-01T03:00:00.000Z")!!
        assertEquals(2026 to 12, mesActualMx(ahora))
    }

    @Test
    fun `las casillas del mes empiezan en lunes y completan semanas de siete`() {
        // Diciembre 2026 empieza en martes y termina en jueves (31).
        val dic = casillasDelMes(2026, 12)
        assertEquals(0, dic.size % 7)
        assertNull(dic[0])
        assertEquals("2026-12-01", dic[1])
        assertEquals("2026-12-31", dic.last { it != null })
        assertEquals(31, dic.count { it != null })
        assertEquals(35, dic.size)
        // Febrero de 2027 empieza en lunes y tiene 28 días: cuatro semanas exactas, sin huecos.
        val feb = casillasDelMes(2027, 2)
        assertEquals(28, feb.size)
        assertEquals("2027-02-01", feb.first())
        assertEquals("2027-02-28", feb.last())
        // Un domingo como día 1 (noviembre de 2026) deja seis huecos.
        val nov = casillasDelMes(2026, 11)
        assertEquals(6, nov.takeWhile { it == null }.size)
        assertEquals("2026-11-30", nov.last { it != null })
        // Año bisiesto.
        assertEquals(29, casillasDelMes(2028, 2).count { it != null })
    }
}
