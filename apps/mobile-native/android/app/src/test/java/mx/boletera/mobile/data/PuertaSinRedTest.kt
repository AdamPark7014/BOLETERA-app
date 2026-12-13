package mx.boletera.mobile.data

import mx.boletera.mobile.crypto.RotatingTicketCode
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

/** La puerta sin señal: lista descargada, validación en el teléfono, cola y sincronía. */
class PuertaSinRedTest {

    @get:Rule
    val carpeta = TemporaryFolder()

    private val evento = "ev1"
    private val ahora = 1_800_000_000_000L

    private fun qr(boleto: String, ev: String = evento) = """{"v":2,"t":"$boleto","e":"$ev","s":"v2.0123456789abcdef0123456789abcdef"}"""

    private fun validador(vararg entradas: EntradaManifiesto, zona: String? = null) =
        ValidadorLocal(evento, entradas.associateBy { it.id }, zona)

    private fun libre(id: String) = EntradaManifiesto(id, usado = false, huella = "h")
    private fun usado(id: String) = EntradaManifiesto(id, usado = true, huella = "h")

    // ── Lista ──

    @Test
    fun leeUnaPaginaDeLaLista() {
        val p = parsePaginaManifiesto(
            """{"v":1,"eventId":"ev1","issuedAt":"2026-12-12T20:00:00.000Z","count":2,"nextCursor":"abc",
                "entries":[{"id":"t1","st":"S","h":"aa"},{"id":"t2","st":"U","h":"bb"},{"st":"S"}],"signature":"sig"}""",
        )
        assertEquals("ev1", p.eventId)
        assertEquals(2, p.entradas.size)
        assertFalse(p.entradas[0].usado)
        assertTrue(p.entradas[1].usado)
        assertEquals("abc", p.siguiente)
        assertNull(p.entradas[0].claveFirma)
    }

    @Test
    fun laUltimaPaginaNoTraeSiguiente() {
        val p = parsePaginaManifiesto("""{"eventId":"ev1","entries":[],"nextCursor":null,"signature":"s"}""")
        assertNull(p.siguiente)
        assertTrue(p.entradas.isEmpty())
    }

    // ── Validación en el teléfono ──

    @Test
    fun boletoSinUsarEntraYQuedaEnLaCola() {
        val v = validador(libre("t1"))
        val r = v.validar(qr("t1"), ModoPuerta.ENTRADA, ahora)
        val pase = r.resultado as ResultadoPuerta.Pase
        assertEquals(AccionPuerta.ENTRADA, pase.accion)
        assertTrue(pase.sinRed)
        assertFalse("sin la clave del boleto la firma NO se comprueba", pase.firmaVerificada)
        assertEquals("t1", r.escaneo?.ticketId)
        assertEquals(ModoPuerta.ENTRADA, r.escaneo?.modo)
    }

    @Test
    fun elMismoBoletoDosVecesEsYaEntro() {
        val v = validador(libre("t1"))
        v.validar(qr("t1"), ModoPuerta.ENTRADA, ahora)
        val segundo = v.validar(qr("t1"), ModoPuerta.ENTRADA, ahora + 4 * 60_000)
        val rechazo = segundo.resultado as ResultadoPuerta.Rechazo
        assertTrue(rechazo.yaEntro)
        assertTrue(rechazo.sinRed)
        assertTrue(rechazo.detalle.contains("hace 4 min"))
        assertNull("un rechazo no entra a la cola", segundo.escaneo)
    }

    @Test
    fun unBoletoYaUsadoAlDescargarNoEntra() {
        val r = validador(usado("t1")).validar(qr("t1"), ModoPuerta.ENTRADA, ahora)
        assertTrue((r.resultado as ResultadoPuerta.Rechazo).yaEntro)
        assertNull(r.escaneo)
    }

    @Test
    fun salirDespuesDeEntrarAquiFunciona_ySiNoEstabaDentroSeRechaza() {
        val v = validador(libre("t1"), libre("t2"))
        v.validar(qr("t1"), ModoPuerta.ENTRADA, ahora)
        val sale = v.validar(qr("t1"), ModoPuerta.SALIDA, ahora + 1000)
        assertEquals(AccionPuerta.SALIDA, (sale.resultado as ResultadoPuerta.Pase).accion)
        val noEstaba = v.validar(qr("t2"), ModoPuerta.SALIDA, ahora + 2000)
        assertTrue(noEstaba.resultado is ResultadoPuerta.Rechazo)
    }

    @Test
    fun volverAEntrarTrasSalirEsReingresoYNoDuplicado() {
        val v = validador(libre("t1"))
        v.validar(qr("t1"), ModoPuerta.ENTRADA, ahora)
        v.validar(qr("t1"), ModoPuerta.SALIDA, ahora + 1000)
        val de_nuevo = v.validar(qr("t1"), ModoPuerta.ENTRADA, ahora + 2000)
        assertEquals(AccionPuerta.REINGRESO, (de_nuevo.resultado as ResultadoPuerta.Pase).accion)
    }

    @Test
    fun unBoletoUsadoAlDescargarPuedeSalirYVolverAEntrar() {
        val v = validador(usado("t1"))
        assertTrue(v.validar(qr("t1"), ModoPuerta.SALIDA, ahora).resultado is ResultadoPuerta.Pase)
        assertTrue(v.validar(qr("t1"), ModoPuerta.ENTRADA, ahora + 1000).resultado is ResultadoPuerta.Pase)
    }

    @Test
    fun boletoDeOtraFuncionOFueraDeLaLista() {
        val v = validador(libre("t1"))
        val otra = v.validar(qr("t1", "otro-evento"), ModoPuerta.ENTRADA, ahora).resultado as ResultadoPuerta.Rechazo
        assertEquals("OTRA FUNCIÓN", otra.titulo)
        val fuera = v.validar(qr("zzz"), ModoPuerta.ENTRADA, ahora).resultado as ResultadoPuerta.Rechazo
        assertEquals("NO ESTÁ EN LA LISTA", fuera.titulo)
    }

    @Test
    fun codigoEscritoSinSenalEsUnAvisoNoUnRechazo() {
        val r = validador(libre("t1")).validar("BT-12345", ModoPuerta.ENTRADA, ahora)
        val aviso = r.resultado as ResultadoPuerta.Aviso
        assertEquals(TipoErrorPersonal.SIN_SENAL, aviso.tipo)
        assertNull(r.escaneo)
    }

    @Test
    fun lasEntradasDeEstaSesionSeRecuerdanAlReabrirLaApp() {
        val v = validador(libre("t1"))
        v.aplicar(listOf(EscaneoLocal(ahora, "t1", ModoPuerta.ENTRADA)))
        assertTrue(v.validar(qr("t1"), ModoPuerta.ENTRADA, ahora + 1000).resultado is ResultadoPuerta.Rechazo)
    }

    // ── Firma (solo si el servidor algún día entrega la clave del boleto) ──

    @Test
    fun conClaveDeFirmaSeVerificaElQrEnLaVentanaActualYLaAnterior() {
        val clave = "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff"
        val v = ValidadorLocal(evento, mapOf("t1" to EntradaManifiesto("t1", false, "h", clave)))
        val valido = RotatingTicketCode.payload(clave, "t1", evento, ahora)
        val pase = v.validar(valido, ModoPuerta.ENTRADA, ahora).resultado as ResultadoPuerta.Pase
        assertTrue(pase.firmaVerificada)

        // El QR de hace 15 s (ventana anterior) todavía vale, igual que en el servidor.
        val v2 = ValidadorLocal(evento, mapOf("t1" to EntradaManifiesto("t1", false, "h", clave)))
        val anterior = RotatingTicketCode.payload(clave, "t1", evento, ahora - 15_000)
        assertTrue(v2.validar(anterior, ModoPuerta.ENTRADA, ahora).resultado is ResultadoPuerta.Pase)

        // Uno de hace 45 s, no.
        val v3 = ValidadorLocal(evento, mapOf("t1" to EntradaManifiesto("t1", false, "h", clave)))
        val viejo = RotatingTicketCode.payload(clave, "t1", evento, ahora - 45_000)
        assertTrue(v3.validar(viejo, ModoPuerta.ENTRADA, ahora).resultado is ResultadoPuerta.Rechazo)

        // Una firma inventada, tampoco.
        val v4 = ValidadorLocal(evento, mapOf("t1" to EntradaManifiesto("t1", false, "h", clave)))
        assertTrue(v4.validar(qr("t1"), ModoPuerta.ENTRADA, ahora).resultado is ResultadoPuerta.Rechazo)
    }

    // ── Cola y sincronía ──

    @Test
    fun unEscaneoSeGuardaYSeLeeDeUnaLinea() {
        val e = EscaneoLocal(ahora, "t1", ModoPuerta.SALIDA, "z9")
        assertEquals(e, EscaneoLocal.deLinea(e.enLinea()))
        assertNull(EscaneoLocal.deLinea("basura"))
        assertNull(EscaneoLocal.deLinea("1|t|X|"))
    }

    @Test
    fun elCuerpoDeSincronizacionLlevaHoraRealModoYCanal() {
        val cuerpo = cuerpoDeSincronizacion(listOf(EscaneoLocal(ahora, "t1", ModoPuerta.ENTRADA, "z1")))
        assertEquals("MOBILE", cuerpo.getString("channel"))
        val s = cuerpo.getJSONArray("scans").getJSONObject(0)
        assertEquals("t1", s.getString("ticketId"))
        assertEquals("ENTRY", s.getString("mode"))
        assertEquals("z1", s.getString("zoneId"))
        assertEquals("2027-01-15T08:00:00.000Z", s.getString("scannedAt"))
    }

    @Test
    fun lasColasLargasSePartenEnLotesDe500() {
        val cola = (1..1203).map { EscaneoLocal(ahora + it, "t$it", ModoPuerta.ENTRADA) }
        val lotes = partirEnLotes(cola)
        assertEquals(listOf(500, 500, 203), lotes.map { it.size })
        assertEquals(cola, lotes.flatten())
    }

    @Test
    fun leeElResultadoDeLaSincronia() {
        val r = parseResultadoSync(
            """{"received":3,"accepted":["a","b"],"conflicts":[{"ticketId":"c","firstScanAt":"2026-12-12T20:00:00Z","firstScanBy":"u9"}],"rejected":[]}""",
        )
        assertEquals(2, r.aceptados)
        assertEquals(1, r.conflictos.size)
        assertEquals("c", r.conflictos[0].ticketId)
        assertEquals("u9", r.conflictos[0].primerEscaneoPor)
        assertEquals(0, r.rechazados)
    }

    // ── Archivos ──

    @Test
    fun laListaYLaColaSobrevivenAlCierreDeLaApp() {
        val almacen = AlmacenSinRed(carpeta.newFolder("puerta"))
        val meta = MetaManifiesto(evento, "2026-12-12T20:00:00Z", ahora, 2, completo = true)
        almacen.guardarLista(sequenceOf(libre("t1"), usado("t2")), meta)

        val otraVez = AlmacenSinRed(carpeta.root.resolve("puerta"))
        val lista = otraVez.cargarLista()
        assertEquals(2, lista.size)
        assertTrue(lista.getValue("t2").usado)
        assertEquals(meta, otraVez.meta())

        otraVez.anotar(EscaneoLocal(ahora, "t1", ModoPuerta.ENTRADA))
        otraVez.anotar(EscaneoLocal(ahora + 1, "t2", ModoPuerta.SALIDA))
        assertEquals(2, AlmacenSinRed(carpeta.root.resolve("puerta")).cola().size)

        otraVez.quitarDeCola(1)
        assertEquals(listOf("t2"), otraVez.cola().map { it.ticketId })
        // El registro (quién está dentro) no se borra al sincronizar.
        assertEquals(2, otraVez.registro().size)
        otraVez.quitarDeCola(1)
        assertTrue(otraVez.cola().isEmpty())
    }

    @Test
    fun unaListaNuevaReemplazaLaAnterior() {
        val almacen = AlmacenSinRed(carpeta.newFolder("p2"))
        almacen.guardarLista(sequenceOf(libre("t1")), MetaManifiesto(evento, null, ahora, 1, true))
        almacen.guardarLista(sequenceOf(libre("t9")), MetaManifiesto(evento, null, ahora + 1, 1, true))
        assertEquals(setOf("t9"), almacen.cargarLista().keys)
        assertNotNull(almacen.meta())
    }

    @Test
    fun loConflictivoSeGuardaHastaQueSupervisionLoVea() {
        val almacen = AlmacenSinRed(carpeta.newFolder("p3"))
        almacen.anotarConflictos(listOf(ConflictoSync("t1", "2026-12-12T20:00:00Z", "u9")))
        assertEquals("t1", almacen.conflictos().single().ticketId)
        almacen.limpiarConflictos()
        assertTrue(almacen.conflictos().isEmpty())
    }

    @Test
    fun milesLlevaComa() {
        assertEquals("12,345", miles(12345))
        assertEquals("0", miles(0))
        assertEquals("1,000,000", miles(1_000_000))
    }
}
