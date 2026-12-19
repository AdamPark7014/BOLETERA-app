package mx.boletera.mobile.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Ronda 7 del capataz, Puerta: la hoja «Confirma quién es» (A6-PUERTA-01), el «ya entró» con hora y puerta del lookup nuevo
 * del API (19-12-2026), el correo enmascarado, `ticketCode` como texto y los textos del veredicto sin señal (A6-PUERTA-02).
 */
class PuertaRonda7Test {

    private fun boleto(
        id: String = "t1",
        tipo: String? = "General",
        seccion: String? = "General",
        fila: String? = "GA",
        asiento: String? = "2",
        estado: String = "SOLD",
        entroEn: String? = null,
        puerta: String? = null,
        ultimo: MovimientoDeBoleto? = null,
    ) = PuertaBoletoBuscado(id, "BT-$id", "Ana López", "a***@mail.com", seccion, fila, asiento, estado, tipo, null, entroEn, puerta, ultimo)

    // ── Lookup: enteredAt, enteredGate y lastScan ──

    @Test
    fun laBusquedaDecodificaCuandoYPorDondeEntro() {
        val lista = parsePuertaBusqueda(
            """{"tickets":[{"id":"t1","code":"BT-AAA111","buyerName":"Ana López","buyerEmail":"a***@mail.com","status":"USED",
               "section":"Cielo","row":"C","seatNumber":"14","ticketType":"General","holderName":"Ana López",
               "enteredAt":"2026-12-19T19:42:00.000Z","enteredGate":"Puerta Norte",
               "lastScan":{"action":"ENTRY","at":"2026-12-19T19:42:00.000Z","gate":"Puerta Norte"}}]}""",
        )
        val b = lista.single()
        assertEquals("a***@mail.com", b.correo)
        assertEquals("2026-12-19T19:42:00.000Z", b.entroEn)
        assertEquals("Puerta Norte", b.puertaDeEntrada)
        assertEquals("ENTRY", b.ultimoMovimiento!!.accion)
        assertEquals("Entró a las 1:42 p. m. por Puerta Norte", b.movimiento)
    }

    @Test
    fun unBoletoSinUsarNoTieneMovimientoYUnaApiAnteriorSigueFuncionando() {
        val b = parsePuertaBusqueda("""{"tickets":[{"id":"t1","code":"BT-1","status":"SOLD"}]}""").single()
        assertNull(b.entroEn)
        assertNull(b.ultimoMovimiento)
        assertNull(b.movimiento)
        // Usado pero sin datos nuevos del servidor: la pastilla «Ya entró» ya lo dice; no se inventa hora ni puerta.
        assertNull(boleto(estado = "USED").movimiento)
    }

    @Test
    fun siElUltimoMovimientoFueUnaSalidaSeDiceQueSalio() {
        val b = boleto(
            estado = "USED",
            entroEn = "2026-12-19T19:42:00.000Z",
            puerta = "Puerta Norte",
            ultimo = MovimientoDeBoleto("EXIT", "2026-12-20T03:10:00.000Z", "Puerta Sur"),
        )
        assertEquals("Salió a las 9:10 p. m. por Puerta Sur", b.movimiento)
    }

    @Test
    fun sinNombreDePuertaSoloDiceLaHoraYSinHoraSoloLaPuerta() {
        assertEquals("Entró a las 1:42 p. m.", boleto(estado = "USED", entroEn = "2026-12-19T19:42:00Z").movimiento)
        assertEquals("Entró por Puerta 3", boleto(estado = "USED", puerta = "Puerta 3").movimiento)
    }

    // ── Hoja de admisión: etiqueta del botón y resumen de boletos ──

    @Test
    fun elBotonApagadoDiceQueFalta() {
        assertEquals("Marca «Vi su identificación»", ReglasAdmision.etiquetaDelBoton("Dejar pasar", 1, "Ana", false, false))
        assertEquals("Escribe el nombre del titular", ReglasAdmision.etiquetaDelBoton("Dejar pasar", 1, "  ", true, false))
        assertEquals("Falta el nombre y la identificación", ReglasAdmision.etiquetaDelBoton("Dejar pasar", 3, "", false, false))
    }

    @Test
    fun conTodoListoElBotonDiceElVerboYCuantos() {
        assertEquals("Dejar pasar", ReglasAdmision.etiquetaDelBoton("Dejar pasar", 1, "Ana", true, false))
        assertEquals("Dejar pasar a los 3", ReglasAdmision.etiquetaDelBoton("Dejar pasar", 3, "Ana", true, false))
        assertEquals("Registrar salida a los 2", ReglasAdmision.etiquetaDelBoton("Registrar salida", 2, "Ana", true, false))
    }

    @Test
    fun mientrasSeEnviaElBotonConservaSuVerbo() {
        assertEquals("Dejar pasar", ReglasAdmision.etiquetaDelBoton("Dejar pasar", 1, "Ana", false, enviando = true))
    }

    @Test
    fun tresBoletosDeLaMismaFilaVanEnUnaSolaLinea() {
        val tres = listOf(boleto("a", asiento = "2"), boleto("b", asiento = "5"), boleto("c", asiento = "3"))
        val lineas = ReglasAdmision.resumenDeBoletos(tres)
        assertEquals(1, lineas.size)
        assertEquals("General · Fila\u00A0GA · Asientos\u00A02, 5, 3", lineas.single())
    }

    @Test
    fun unBoletoConservaSuDescripcionDeSiempre() {
        val uno = boleto("a", tipo = "General", seccion = "Cielo", fila = "C", asiento = "14")
        assertEquals(listOf(uno.descripcion), ReglasAdmision.resumenDeBoletos(listOf(uno)))
    }

    @Test
    fun boletosDeFilasDistintasSeAgrupanPorFila() {
        val lista = listOf(
            boleto("a", fila = "A", asiento = "1"), boleto("b", fila = "A", asiento = "2"), boleto("c", fila = "B", asiento = "7"),
        )
        val lineas = ReglasAdmision.resumenDeBoletos(lista)
        assertEquals(2, lineas.size)
        assertTrue(lineas[0], lineas[0].startsWith("2 × "))
        assertTrue(lineas[0], lineas[0].contains("Asientos\u00A01, 2"))
        assertTrue(lineas[1], lineas[1].contains("Asiento\u00A07"))
    }

    @Test
    fun elMotivoLargoSigueDisponibleParaLectoresDePantalla() {
        assertEquals(ReglasAdmision.MARCA_IDENTIFICACION, ReglasAdmision.motivoApagado("Ana", false, false))
        assertNull(ReglasAdmision.motivoApagado("Ana", true, false))
    }

    // ── ticketCode: solo texto y de 64 caracteres como mucho ──

    @Test
    fun elCodigoEscritoViajaComoTexto() {
        val cuerpo = cuerpoDeEscaneo("  BT-7K2M9  ", "ev1", ModoPuerta.ENTRADA)
        assertEquals("BT-7K2M9", cuerpo.get("ticketCode"))
        assertTrue(cuerpo.get("ticketCode") is String)
        assertFalse(cuerpo.has("qrPayload"))
    }

    @Test
    fun unCodigoDemasiadoLargoNoSeMandaYSeDiceEnLaPuerta() {
        assertEquals(64, LARGO_MAXIMO_CODIGO_ESCRITO)
        val r = codigoEscritoInvalido() as ResultadoPuerta.Rechazo
        assertEquals("NO ES UN BOLETO", r.titulo)
        assertNotNull(r.consejo)
    }

    @Test
    fun elRechazoDelServidorPorTicketCodeInvalidoSeDiceEnPalabrasDeLaPuerta() {
        val r = interpretarErrorEscaneo(ApiException(400, "{\"message\":\"ticketCode inválido\"}", "ticketCode inválido"))
        assertTrue(r is ResultadoPuerta.Rechazo)
        assertEquals("NO ES UN BOLETO", (r as ResultadoPuerta.Rechazo).titulo)
    }

    // ── Veredicto sin señal: un solo mensaje ──

    @Test
    fun sinVerificarNoRepiteSinSenalEnTodoLoDemas() {
        val r = ResultadoPuerta.Pase(AccionPuerta.ENTRADA, PuertaBoleto("BT-1", null, null, null, null, null, null, null, null), sinRed = true)
        val p = presentacionDePase(r)
        assertEquals("PASE", p.palabra)
        assertEquals("SIN VERIFICAR", p.subpalabra)
        assertFalse(p.completa.contains("SEÑAL"))
        assertTrue(p.explicacion!!.startsWith("Sin señal"))
    }

    @Test
    fun elAsientoNuncaQuedaHuerfanoEnSuLinea() {
        assertEquals("Sección\u00A0A · Fila\u00A03 · Asiento\u00A014", lugarSinPartir("Sección A · Fila 3 · Asiento 14"))
    }
}
