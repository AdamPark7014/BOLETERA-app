package mx.boletera.mobile.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.IOException

class PuertaApiTest {

    private fun error(code: Int, cuerpo: String, mensaje: String = "") =
        ApiException(code = code, message = mensaje, body = cuerpo)

    private val ahora = milisDeIso("2026-12-12T22:00:00Z")!!

    // ── Pase ──

    @Test
    fun entradaConTitularYLugar() {
        val r = interpretarEscaneo(
            """{"success":true,"action":"ENTRY","ticket":{"code":"BT-123","section":"A","row":"3","seatNumber":"12",
                "eventTitle":"Concierto","holderName":"Ana Pérez","ticketType":"Preferente · INAPAM",
                "buyerType":"INAPAM","doorNote":"Credencial INAPAM vigente"}}""",
        ) as ResultadoPuerta.Pase
        assertEquals(AccionPuerta.ENTRADA, r.accion)
        assertEquals("Ana Pérez", r.boleto.titular)
        assertEquals("Sección A · Fila 3 · Asiento 12", r.boleto.lugar)
        assertEquals("Credencial INAPAM vigente", r.boleto.nota)
    }

    @Test
    fun accionesDeSalidaYReingreso() {
        val salida = interpretarEscaneo("""{"success":true,"action":"EXIT","ticket":{"code":"X"}}""") as ResultadoPuerta.Pase
        assertEquals(AccionPuerta.SALIDA, salida.accion)
        val reingreso = interpretarEscaneo("""{"success":true,"action":"REENTRY","ticket":{"code":"X"}}""") as ResultadoPuerta.Pase
        assertEquals(AccionPuerta.REINGRESO, reingreso.accion)
    }

    @Test
    fun sinAsientoEsEntradaGeneral() {
        val r = interpretarEscaneo("""{"success":true,"action":"ENTRY","ticket":{"code":"X","section":null,"row":null,"seatNumber":null}}""") as ResultadoPuerta.Pase
        assertEquals("Entrada general", r.boleto.lugar)
        assertNull(r.boleto.titular)
        assertNull(r.boleto.nota)
    }

    // ── Rechazos en palabras ──

    @Test
    fun yaEntroDiceCuando() {
        val r = interpretarErrorEscaneo(
            error(409, """{"statusCode":409,"code":"TICKET_ALREADY_SCANNED","message":"Ticket already scanned","ticketCode":"BT-1","firstScanAt":"2026-12-12T21:55:00.000Z"}"""),
            ahora,
        ) as ResultadoPuerta.Rechazo
        assertEquals("YA ENTRÓ", r.titulo)
        assertTrue(r.detalle.contains("hace 5 min"))
        assertTrue(r.yaEntro)
        assertEquals("BT-1", r.codigo)
    }

    @Test
    fun otraFuncionNombraLaDelBoleto() {
        val r = interpretarErrorEscaneo(
            error(400, """{"statusCode":400,"code":"WRONG_EVENT","message":"x","ticketEventTitle":"Teatro"}"""),
            ahora,
        ) as ResultadoPuerta.Rechazo
        assertEquals("OTRA FUNCIÓN", r.titulo)
        assertTrue(r.detalle.contains("Teatro"))
    }

    @Test
    fun puertaIncorrectaYNoEstaDentro() {
        val p = interpretarErrorEscaneo(error(400, """{"code":"WRONG_GATE","correctGateLabel":"Norte"}"""), ahora) as ResultadoPuerta.Rechazo
        assertEquals("PUERTA EQUIVOCADA", p.titulo)
        assertTrue(p.detalle.contains("Norte"))
        val n = interpretarErrorEscaneo(error(400, """{"code":"NOT_INSIDE","message":"x"}"""), ahora) as ResultadoPuerta.Rechazo
        assertEquals("NO ESTÁ DENTRO", n.titulo)
    }

    @Test
    fun elRechazoTraeDeQuienEsElBoletoSiElServidorLoManda() {
        val ticket = """{"code":"BT-AB12CD","holderName":"Laura Mendez","section":"Platea baja","row":"F","seatNumber":"11","ticketType":"General"}"""
        val equivocada = interpretarErrorEscaneo(
            error(400, """{"code":"WRONG_GATE","correctGateLabel":"Norte","ticketCode":"BT-AB12CD","ticket":$ticket}"""),
            ahora,
        ) as ResultadoPuerta.Rechazo
        assertEquals("Laura Mendez", equivocada.boleto?.titular)
        assertEquals("Platea baja", equivocada.boleto?.seccion)
        val yaEntro = interpretarErrorEscaneo(
            error(409, """{"code":"TICKET_ALREADY_SCANNED","firstScanAt":"2026-12-20T03:00:00Z","ticket":$ticket}"""),
            ahora,
        ) as ResultadoPuerta.Rechazo
        assertTrue(yaEntro.yaEntro)
        assertEquals("F", yaEntro.boleto?.fila)
        // Lo que dice el veredicto: nombre, lugar y tipo del boleto, además del motivo.
        val datos = datosDeVeredicto(equivocada, ahora)
        assertEquals("Laura Mendez", datos.nombre)
        assertEquals("Platea baja", datos.seccion)
        assertEquals("Fila\u00A0F · Asiento\u00A011", datos.filaAsiento)
        assertEquals("General", datos.tipoDeBoleto)
        assertEquals("Norte", datos.puertaCorrecta)
    }

    @Test
    fun unServidorSinElTicketEnElRechazoSigueDiciendoSoloElMotivo() {
        val r = interpretarErrorEscaneo(error(400, """{"code":"WRONG_GATE","correctGateLabel":"Norte","ticketCode":"BT-AB12CD"}"""), ahora) as ResultadoPuerta.Rechazo
        assertNull(r.boleto)
        val datos = datosDeVeredicto(r, ahora)
        assertNull(datos.nombre)
        assertNull(datos.seccion)
        assertNull(datos.filaAsiento)
        assertNull(datos.tipoDeBoleto)
        assertEquals("BT-AB12CD", datos.codigo)
    }

    @Test
    fun qrFalsoVencidoOInexistente() {
        val vencido = interpretarErrorEscaneo(error(400, """{"statusCode":400,"message":"Invalid or expired QR","error":"Bad Request"}""", "Invalid or expired QR"), ahora) as ResultadoPuerta.Rechazo
        assertEquals("QR VENCIDO O FALSO", vencido.titulo)
        val noExiste = interpretarErrorEscaneo(error(404, """{"statusCode":404,"message":"Ticket not found"}""", "Ticket not found"), ahora) as ResultadoPuerta.Rechazo
        assertEquals("NO EXISTE", noExiste.titulo)
        val cancelado = interpretarErrorEscaneo(error(400, """{"statusCode":400,"message":"Ticket not valid for entry"}""", "Ticket not valid for entry"), ahora) as ResultadoPuerta.Rechazo
        assertEquals("BOLETO NO VÁLIDO", cancelado.titulo)
        val raro = interpretarErrorEscaneo(error(400, """{"message":"Malformed QR payload"}""", "Malformed QR payload"), ahora) as ResultadoPuerta.Rechazo
        assertEquals("NO ES UN BOLETO", raro.titulo)
    }

    @Test
    fun nombreQueNoCoincide() {
        val r = interpretarErrorEscaneo(error(400, """{"code":"CONFIRMED_NAME_MISMATCH","message":"El nombre no coincide con el titular del boleto"}"""), ahora) as ResultadoPuerta.Rechazo
        assertEquals("NO COINCIDE", r.titulo)
    }

    // ── Fallas que no son del boleto ──

    @Test
    fun sinSenalNoMarcaElBoleto() {
        val r = interpretarErrorEscaneo(IOException("Unable to resolve host"), ahora) as ResultadoPuerta.Aviso
        assertEquals(TipoErrorPersonal.SIN_SENAL, r.tipo)
        assertTrue(r.detalle.contains("no se marcó", ignoreCase = true))
    }

    @Test
    fun sinPermisoYSesionVencida() {
        val p = interpretarErrorEscaneo(error(403, """{"statusCode":403,"message":"Forbidden resource"}"""), ahora) as ResultadoPuerta.Aviso
        assertEquals(MENSAJE_SIN_PERMISO, p.detalle)
        val s = interpretarErrorEscaneo(error(401, """{"statusCode":401,"message":"Unauthorized"}"""), ahora) as ResultadoPuerta.Aviso
        assertEquals(TipoErrorPersonal.SESION_VENCIDA, s.tipo)
        val servidor = interpretarErrorEscaneo(error(502, "<html>"), ahora) as ResultadoPuerta.Aviso
        assertEquals(TipoErrorPersonal.OTRO, servidor.tipo)
    }

    // ── Lo que se envía ──

    @Test
    fun elQrViajaComoQrYElCodigoEscritoComoCodigo() {
        val qr = cuerpoDeEscaneo("""{"v":1,"t":"tk1","e":"123","s":"abc"}""", "ev1", ModoPuerta.ENTRADA)
        assertTrue(qr.has("qrPayload"))
        assertFalse(qr.has("ticketCode"))
        assertEquals("ev1", qr.getString("eventId"))
        assertEquals("ENTRY", qr.getString("mode"))
        assertEquals("MOBILE", qr.getString("channel"))

        val texto = cuerpoDeEscaneo("  BT-ABC123 ", "ev1", ModoPuerta.SALIDA)
        assertEquals("BT-ABC123", texto.getString("ticketCode"))
        assertFalse(texto.has("qrPayload"))
        assertEquals("EXIT", texto.getString("mode"))
    }

    // ── En vivo y búsqueda ──

    @Test
    fun leeElEnVivo() {
        val v = parsePuertaEnVivo(
            """{"eventId":"ev1","admitted":412,"expected":900,"remaining":488,"insideNow":397,"exited":15,
                "lastTenMinutes":38,"perMinute":[1,2,3,4,5,6,7,4,3,3],
                "byGate":[{"zoneId":"z1","name":"Norte","admitted":300,"exited":10,"inside":290},
                          {"zoneId":null,"name":"Sin puerta asignada","admitted":112,"exited":5,"inside":107}],
                "at":"2026-12-12T22:00:00.000Z"}""",
        )
        assertEquals(397, v.dentro)
        assertEquals(488, v.faltan)
        assertEquals(10, v.porMinuto.size)
        assertEquals("Norte", v.porPuerta.first().nombre)
        assertEquals(107, v.porPuerta[1].dentro)
    }

    @Test
    fun leeLaBusquedaManual() {
        val lista = parsePuertaBusqueda(
            """{"tickets":[{"id":"t1","code":"BT-1","buyerName":"Ana Pérez","buyerEmail":"a@x.mx","section":null,"row":null,
                "seatNumber":null,"status":"SOLD","holderName":"Ana Pérez","ticketType":"General","doorNote":null},
                {"id":"t2","code":"BT-2","buyerName":"Luis","status":"USED","holderName":null,"ticketType":"Niño","doorNote":"Menor de 12"}]}""",
        )
        assertEquals(2, lista.size)
        assertEquals("Sin usar", lista[0].estadoLegible)
        assertEquals("Ana Pérez", lista[0].nombreParaConfirmar)
        assertEquals("Ya entró", lista[1].estadoLegible)
        assertEquals("Luis", lista[1].titular)
        assertEquals("Menor de 12", lista[1].nota)
        assertTrue(parsePuertaBusqueda("basura").isEmpty())
    }
}

class AntirrebotePuertaTest {
    @Test
    fun elMismoCodigoNoSeRepiteEnTresSegundos() {
        val a = AntirrebotePuerta()
        assertTrue(a.permite("QR-1", 1_000))
        assertFalse(a.permite("QR-1", 2_000))
        assertFalse(a.permite("QR-1", 3_999))
        assertTrue(a.permite("QR-1", 4_000)) // pasaron 3 s
    }

    @Test
    fun otroCodigoPasaDeInmediato() {
        val a = AntirrebotePuerta()
        assertTrue(a.permite("QR-1", 1_000))
        assertTrue(a.permite("QR-2", 1_100))
        // Volver al primero ya cuenta como otro: el último fue QR-2.
        assertTrue(a.permite("QR-1", 1_200))
    }

    @Test
    fun trasUnaFallaDeSenalSePuedeReintentarYa() {
        val a = AntirrebotePuerta()
        assertTrue(a.permite("QR-1", 1_000))
        a.olvidar()
        assertTrue(a.permite("QR-1", 1_050))
    }
}
