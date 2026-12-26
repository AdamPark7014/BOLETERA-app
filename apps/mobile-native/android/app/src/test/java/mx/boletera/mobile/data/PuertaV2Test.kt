package mx.boletera.mobile.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.util.TimeZone

/**
 * Puerta v2 (20-12-2026): mi puerta y `zoneId` (P1), lector de teclado (P2), código a mano (P3), deshacer una entrada (P4)
 * y las reglas del veredicto a pantalla completa. Todo en JVM: las pantallas solo dibujan lo que estas reglas deciden.
 */
class PuertaV2Test {

    @get:Rule
    val carpeta = TemporaryFolder()

    private fun error(code: Int, cuerpo: String, mensaje: String = "") = ApiException(code = code, message = mensaje, body = cuerpo)
    private val ahora = milisDeIso("2026-12-12T22:00:00Z")!!
    private val mexico = TimeZone.getTimeZone("America/Mexico_City")

    // ───────────── P1 · mi puerta y zoneId ─────────────

    @Test
    fun elEscaneoLlevaLaPuertaQueEligioQuienEscanea() {
        val con = cuerpoDeEscaneo("BLT-0123456789ABCDEF", "ev1", ModoPuerta.ENTRADA, "zona-norte")
        assertEquals("zona-norte", con.getString("zoneId"))
        assertEquals("BLT-0123456789ABCDEF", con.getString("ticketCode"))
        // Sin puerta elegida (o en blanco) NO se manda `zoneId`: el API lo toma como «sin puerta», no como una puerta vacía.
        assertFalse(cuerpoDeEscaneo("BLT-0123456789ABCDEF", "ev1", ModoPuerta.ENTRADA).has("zoneId"))
        assertFalse(cuerpoDeEscaneo("BLT-0123456789ABCDEF", "ev1", ModoPuerta.ENTRADA, "  ").has("zoneId"))
        // El QR también.
        assertEquals("z9", cuerpoDeEscaneo("""{"v":2,"t":"t1","e":"ev1","s":"x"}""", "ev1", ModoPuerta.SALIDA, "z9").getString("zoneId"))
    }

    @Test
    fun puertaEquivocadaEsUnVeredictoQueMandaALaPuertaCorrecta() {
        val r = interpretarErrorEscaneo(
            error(400, """{"statusCode":400,"code":"WRONG_GATE","message":"x","correctGateLabel":"Puerta Norte","ticketCode":"BLT-0123456789ABCDEF"}"""),
            ahora,
        ) as ResultadoPuerta.Rechazo
        assertEquals("PUERTA EQUIVOCADA", r.titulo)
        assertEquals("Puerta Norte", r.puertaCorrecta)
        assertTrue(r.detalle.contains("Puerta Norte"))
        assertTrue(r.consejo!!.contains("No se marcó"))
        assertFalse("el boleto es bueno: no es «YA ENTRÓ»", r.yaEntro)
        // La pantalla le dice a quién tocó «Puerta Norte» y que no se usó el boleto.
        val v = datosDeVeredicto(r, ahora, mexico)
        assertEquals(TipoVeredicto.RECHAZO, v.tipo)
        assertEquals("PUERTA EQUIVOCADA", v.palabra)
        assertEquals("Puerta Norte", v.puertaCorrecta)
    }

    @Test
    fun puertaEquivocadaSinNombreDeLaCorrectaSigueDiciendoQueNoSeMarco() {
        val r = interpretarErrorEscaneo(error(400, """{"code":"WRONG_GATE"}"""), ahora) as ResultadoPuerta.Rechazo
        assertEquals("PUERTA EQUIVOCADA", r.titulo)
        assertNull(r.puertaCorrecta)
        assertTrue(r.consejo!!.contains("No se marcó"))
    }

    @Test
    fun leeLasPuertasDeLaFuncion() {
        val p = parsePuertas(
            """{"eventId":"ev1","gateRules":true,"gates":[
              {"id":"z1","name":"Puerta 1","slug":"p1","capacity":800,"label":"Norte","allowedZones":["Oro","Platino"],"allowedTicketTypes":[],"allowedSections":["A"]},
              {"id":"z2","name":"Puerta 2","label":"Sur","allowedZones":[],"allowedTicketTypes":["General"],"allowedSections":[]},
              {"name":"sin id"}]}""",
        )
        assertTrue(p.hayReglas)
        assertEquals(2, p.puertas.size)
        val norte = p.puertas[0]
        assertEquals("z1", norte.id)
        assertEquals("Norte", norte.titulo)
        assertEquals(800, norte.capacidad)
        assertEquals("Oro · Platino · A", norte.reglaEnPalabras)
        assertEquals("General", p.puertas[1].reglaEnPalabras)
        assertEquals("Norte", p.nombreDe("z1"))
        assertNull(p.nombreDe("z-que-no-existe"))
        // Algo roto no tumba la pantalla: sin puertas.
        assertTrue(parsePuertas("no es json").puertas.isEmpty())
    }

    @Test
    fun laPuertaSePreguntaUnaVezYSoloSiHayQueElegir() {
        val dos = PuertasDelEvento(true, listOf(PuertaDeEntrada("a", "A", "A"), PuertaDeEntrada("b", "B", "B")))
        val una = PuertasDelEvento(true, listOf(PuertaDeEntrada("a", "A", "Puerta única")))
        val ninguna = PuertasDelEvento(false, emptyList())

        assertTrue(ReglasMiPuerta.debePreguntar(dos, null))
        assertFalse("ya la eligió", ReglasMiPuerta.debePreguntar(dos, PuertaElegida("a", "A")))
        assertFalse("con una sola puerta no hay nada que preguntar", ReglasMiPuerta.debePreguntar(una, null))
        assertFalse(ReglasMiPuerta.debePreguntar(ninguna, null))

        assertEquals(PuertaElegida("a", "Puerta única"), ReglasMiPuerta.automatica(una))
        assertNull(ReglasMiPuerta.automatica(dos))

        // Con reglas por puerta no se puede omitir: dejaría pasar boletos de otra puerta sin avisar.
        assertFalse(ReglasMiPuerta.sePuedeOmitir(dos))
        assertTrue(ReglasMiPuerta.sePuedeOmitir(dos.copy(hayReglas = false)))
    }

    @Test
    fun laPuertaGuardadaQueYaNoExisteSeVuelveAPreguntar() {
        val p = PuertasDelEvento(true, listOf(PuertaDeEntrada("a", "A", "Norte"), PuertaDeEntrada("b", "B", "Sur")))
        assertEquals(PuertaElegida("a", "Norte"), ReglasMiPuerta.vigente(p, PuertaElegida("a", "nombre viejo")))
        assertNull(ReglasMiPuerta.vigente(p, PuertaElegida("z", "Se quitó")))
        assertEquals(PuertaElegida.SinPuerta, ReglasMiPuerta.vigente(p, PuertaElegida.SinPuerta))
        // Sin la lista (sin señal) se confía en lo guardado.
        assertEquals(PuertaElegida("a", "Norte"), ReglasMiPuerta.vigente(PuertasDelEvento(false, emptyList()), PuertaElegida("a", "Norte")))
    }

    @Test
    fun laPuertaElegidaSeGuardaYSeLee() {
        val p = PuertaElegida("z1", "Puerta Norte")
        assertEquals(p, PuertaElegida.deLinea(p.enLinea()))
        assertEquals(PuertaElegida(null, "Sin puerta"), PuertaElegida.deLinea(PuertaElegida.SinPuerta.enLinea()))
        assertNull(PuertaElegida.deLinea(null))
        assertNull(PuertaElegida.deLinea("basura"))
    }

    @Test
    fun enVivoTraeLasPuertasConSuIdYLosRebotes() {
        val v = parsePuertaEnVivo(
            """{"eventId":"ev1","admitted":10,"expected":50,"remaining":40,"insideNow":8,"exited":2,"lastTenMinutes":3,"wrongGateTotal":5,
              "perMinute":[0,0,0,0,0,0,0,1,1,1],
              "byGate":[{"zoneId":"z1","name":"Puerta 1","admitted":6,"exited":1,"inside":5,"wrongGate":4},
                        {"zoneId":"z2","name":"Puerta 2","admitted":4,"exited":1,"inside":3,"wrongGate":1},
                        {"zoneId":null,"name":"Sin puerta asignada","admitted":0,"exited":0,"inside":0,"wrongGate":0}],
              "at":"2026-12-12T22:00:00Z"}""",
        )
        assertEquals(5, v.rebotesTotal)
        assertEquals("z1", v.porPuerta[0].id)
        assertEquals(4, v.porPuerta[0].rebotes)
        assertNull(v.porPuerta[2].id)
    }

    @Test
    fun enVivoPoneMiPuertaPrimeroYSumaLosRebotes() {
        val v = parsePuertaEnVivo(
            """{"eventId":"ev1","admitted":10,"expected":50,"remaining":40,"insideNow":8,"exited":2,"wrongGateTotal":5,
              "byGate":[{"zoneId":"z1","name":"Puerta 1","admitted":6,"exited":1,"inside":5,"wrongGate":4},
                        {"zoneId":"z2","name":"Puerta 2","admitted":4,"exited":1,"inside":3,"wrongGate":1}]}""",
        )
        val sin = cifrasEnVivo(v, ConteoDeCola())
        assertNull("sin elegir puerta no hay «tu puerta»", sin.miPuerta)
        assertEquals(listOf("Puerta 1", "Puerta 2"), sin.filas.map { it.nombre })

        val con = cifrasEnVivo(v, ConteoDeCola(entradas = 1), miPuertaId = "z2")
        assertEquals("Puerta 2", con.miPuerta?.nombre)
        assertEquals(listOf("Puerta 2", "Puerta 1", "Este aparato · sin confirmar"), con.filas.map { it.nombre })
        assertEquals(5, con.rebotesTotal)
        assertEquals(1, con.miPuerta?.rebotes)
        assertTrue(renglonDePuerta(con.filas[1]).endsWith("Puerta equivocada 4"))
        assertFalse(renglonDePuerta(con.filas[0]).contains("Entraron 0 ·"))
    }

    @Test
    fun laColaSinSenalLlevaLaPuertaYSeMandaAlSincronizar() {
        val v = ValidadorLocal("ev1", mapOf("t1" to EntradaManifiesto("t1", false, "h")), zoneId = "zona-por-omision")
        val qr = """{"v":2,"t":"t1","e":"ev1","s":"v2.0123456789abcdef0123456789abcdef"}"""
        val r = v.validar(qr, ModoPuerta.ENTRADA, ahora)
        assertEquals("zona-por-omision", r.escaneo?.zoneId)

        val v2 = ValidadorLocal("ev1", mapOf("t1" to EntradaManifiesto("t1", false, "h")))
        val elegida = v2.validar(qr, ModoPuerta.ENTRADA, ahora, puertaId = "z7")
        assertEquals("z7", elegida.escaneo?.zoneId)
        val lote = cuerpoDeSincronizacion(listOf(elegida.escaneo!!))
        assertEquals("z7", lote.getJSONArray("scans").getJSONObject(0).getString("zoneId"))
    }

    // ───────────── YA ENTRÓ con hora y puerta ─────────────

    @Test
    fun yaEntroTraeElPrimerEscaneoYLaPuerta() {
        val r = interpretarErrorEscaneo(
            error(409, """{"code":"TICKET_ALREADY_SCANNED","firstScanAt":"2026-12-12T21:56:00Z","firstScanZoneId":"z1","firstScanBy":"u1"}"""),
            ahora,
        ) as ResultadoPuerta.Rechazo
        assertTrue(r.yaEntro)
        assertEquals("2026-12-12T21:56:00Z", r.primerEscaneoIso)
        assertEquals("z1", r.primeraPuertaId)
    }

    @Test
    fun yaEntroDiceLaHoraExactaElTiempoYLaPuerta() {
        // 21:56 UTC = 15:56 en México (UTC-6, sin horario de verano en diciembre).
        val texto = textoDeEntradaPrevia("2026-12-12T21:56:00Z", "Puerta Norte", ahora, mexico)
        assertEquals("Entró a las 15:56 · hace 4 min · Puerta Norte", texto)
        assertEquals("Entró a las 15:56 · hace 4 min", textoDeEntradaPrevia("2026-12-12T21:56:00Z", null, ahora, mexico))
        assertEquals("Entró por Puerta Sur", textoDeEntradaPrevia(null, "Puerta Sur", ahora, mexico))
        assertNull(textoDeEntradaPrevia(null, "  ", ahora, mexico))
    }

    @Test
    fun yaEntroSinSenalSabeCuandoSiEntroEnEsteTelefono() {
        val v = ValidadorLocal("ev1", mapOf("t1" to EntradaManifiesto("t1", false, "h")))
        val qr = """{"v":2,"t":"t1","e":"ev1","s":"v2.0123456789abcdef0123456789abcdef"}"""
        v.validar(qr, ModoPuerta.ENTRADA, ahora, puertaId = "z1")
        val segundo = v.validar(qr, ModoPuerta.ENTRADA, ahora + 4 * 60_000L, puertaId = "z1").resultado as ResultadoPuerta.Rechazo
        assertTrue(segundo.yaEntro)
        assertEquals(isoDeMs(ahora), segundo.primerEscaneoIso)
        assertEquals("z1", segundo.primeraPuertaId)
    }

    // ───────────── P3 · escribir el código a mano ─────────────

    @Test
    fun elCodigoEscritoSeDejaComoLoImprimeElBoleto() {
        assertEquals("BLT-0123456789ABCDEF", CodigoEscrito.normalizar("  blt-0123456789abcdef "))
        assertEquals("BLT-0123456789ABCDEF", CodigoEscrito.normalizar("0123456789abcdef"))
        assertEquals("BLT-0123456789ABCDEF", CodigoEscrito.normalizar("BLT-0123 4567 89AB CDEF"))
        assertEquals("BLT-0123456789ABCDEF", CodigoEscrito.normalizar("BLT0123456789ABCDEF"))
        // Guion largo del teclado del teléfono y espacios de no separación.
        assertEquals("BLT-0123456789ABCDEF", CodigoEscrito.normalizar("BLT\u2013\u00A00123456789ABCDEF"))
        // Lo que no tiene la forma de un código de boleto se manda como lo escribió (en mayúsculas); el API dirá si existe.
        assertEquals("BT-ABC123", CodigoEscrito.normalizar(" bt-abc123 "))
    }

    @Test
    fun elCodigoEscritoSeRevisaAntesDeMandarlo() {
        assertNotNull(CodigoEscrito.motivoInvalido(""))
        assertNotNull(CodigoEscrito.motivoInvalido("   "))
        assertNotNull(CodigoEscrito.motivoInvalido("AB"))
        assertTrue(CodigoEscrito.motivoInvalido("""{"v":2,"t":"x"}""")!!.contains("QR"))
        assertNotNull(CodigoEscrito.motivoInvalido("A".repeat(65)))
        assertNull(CodigoEscrito.motivoInvalido("BLT-0123456789ABCDEF"))
        assertNull(CodigoEscrito.motivoInvalido("A".repeat(64)))
        assertTrue(CodigoEscrito.esValido("ABCD"))
        assertEquals(64, CodigoEscrito.LARGO_MAXIMO)
    }

    @Test
    fun elCodigoEscritoViajaComoTicketCodeYNoComoQr() {
        val c = cuerpoDeEscaneo(CodigoEscrito.normalizar("blt-0123456789abcdef"), "ev1", ModoPuerta.ENTRADA, "z1")
        assertEquals("BLT-0123456789ABCDEF", c.getString("ticketCode"))
        assertFalse(c.has("qrPayload"))
    }

    // ───────────── P2 · lector externo / teclado ─────────────

    @Test
    fun elLectorDeTecladoEntregaElCodigoAlLlegarEnter() {
        val l = LectorDeTeclado()
        var t = 1_000L
        var salida: String? = null
        for (c in "BLT-0123456789ABCDEF") {
            assertNull(l.tecla(c, fin = false, ahoraMs = t))
            t += 8 // un lector manda una tecla cada pocos milisegundos
        }
        salida = l.tecla(null, fin = true, ahoraMs = t)
        assertEquals("BLT-0123456789ABCDEF", salida)
        assertFalse("quedó en blanco para el siguiente boleto", l.enCurso)
    }

    @Test
    fun elLectorCierraTambienConTabYIgnoraTeclasQueNoEscriben() {
        val l = LectorDeTeclado()
        var t = 0L
        l.tecla(null, fin = false, ahoraMs = t) // Shift
        for (c in "ABCD1234") l.tecla(c, false, ++t)
        l.tecla('\n', false, ++t) // un salto de línea suelto no se arma
        assertEquals("ABCD1234", l.tecla(null, true, ++t))
    }

    @Test
    fun unaPausaLargaReiniciaLoArmado() {
        val l = LectorDeTeclado(pausaMaxMs = 250)
        l.tecla('X', false, 0)
        l.tecla('Y', false, 10)
        // Alguien tecleó a mano: pasó más de 250 ms entre teclas. Lo anterior ya no vale.
        for ((i, c) in "BLT-0123456789ABCDEF".withIndex()) l.tecla(c, false, 5_000L + i)
        assertEquals("BLT-0123456789ABCDEF", l.tecla(null, true, 5_100))
    }

    @Test
    fun unEnterSinCodigoNoDisparaNada() {
        val l = LectorDeTeclado()
        assertNull(l.tecla(null, true, 0))
        l.tecla('A', false, 1)
        assertNull("muy corto para ser un código", l.tecla(null, true, 2))
    }

    @Test
    fun unLectorSinEnterSeVaciaCuandoDejaDeMandarTeclas() {
        val l = LectorDeTeclado()
        var t = 0L
        for (c in "BLT-0123456789ABCDEF") l.tecla(c, false, t++)
        assertNull("todavía está llegando", l.vaciarSiQuieto(t + 10))
        assertEquals("BLT-0123456789ABCDEF", l.vaciarSiQuieto(t + 200))
        assertNull(l.vaciarSiQuieto(t + 400))
    }

    // ───────────── P4 · deshacer una entrada por error ─────────────

    @Test
    fun deshacerMandaElBoletoYElMotivo() {
        val c = cuerpoDeDeshacer("t-1", " Era otra persona ")
        assertEquals("t-1", c.getString("ticketId"))
        assertEquals("Era otra persona", c.getString("reason"))
        assertFalse(cuerpoDeDeshacer("t-1").has("reason"))
        assertFalse(cuerpoDeDeshacer("t-1", "  ").has("reason"))
    }

    @Test
    fun deshacerLeeLaRespuestaDelServidor() {
        val primera = interpretarDeshacer("""{"ok":true,"ticketId":"t-1","ticketCode":"BLT-0123456789ABCDEF","status":"SOLD","undone":"ENTRY"}""") as ResultadoDeshacer.Hecho
        assertEquals("t-1", primera.ticketId)
        assertEquals("SOLD", primera.estado)
        assertFalse(primera.eraReingreso)
        val reingreso = interpretarDeshacer("""{"ok":true,"ticketId":"t-1","status":"USED","undone":"REENTRY"}""") as ResultadoDeshacer.Hecho
        assertTrue(reingreso.eraReingreso)
        assertTrue(interpretarDeshacer("{\"ok\":false}") is ResultadoDeshacer.NoSePuede)
        assertTrue(interpretarDeshacer("<html>") is ResultadoDeshacer.Aviso)
    }

    @Test
    fun deshacerDiceConSusPalabrasPorQueNoSePuede() {
        val diezMin = interpretarErrorDeshacer(
            error(409, """{"statusCode":409,"message":"Solo se puede deshacer en los primeros 10 minutos de la entrada."}""", "x"),
        ) as ResultadoDeshacer.NoSePuede
        assertTrue(diezMin.mensaje.contains("10 minutos"))
        val ultima = interpretarErrorDeshacer(
            error(409, """{"message":"La última acción de este boleto no es una entrada."}"""),
        ) as ResultadoDeshacer.NoSePuede
        assertTrue(ultima.mensaje.contains("no es una entrada"))
        val otro = interpretarErrorDeshacer(error(403, """{"message":"Solo quien marcó la entrada o un administrador la deshace."}""")) as ResultadoDeshacer.NoSePuede
        assertTrue(otro.mensaje.contains("administrador"))
        val noEsta = interpretarErrorDeshacer(error(404, """{"message":"Boleto no encontrado en esta función"}""")) as ResultadoDeshacer.NoSePuede
        assertTrue(noEsta.mensaje.contains("Boleto"))
        // Mensajes en inglés del servidor no se enseñan: se usa el nuestro.
        val ingles = interpretarErrorDeshacer(error(409, """{"message":"Conflict"}""")) as ResultadoDeshacer.NoSePuede
        assertFalse(ingles.mensaje.contains("Conflict"))
    }

    @Test
    fun deshacerSinSenalOSesionVencidaSePuedeReintentar() {
        val sesion = interpretarErrorDeshacer(error(401, """{"message":"Unauthorized"}""")) as ResultadoDeshacer.Aviso
        assertEquals(TipoErrorPersonal.SESION_VENCIDA, sesion.tipo)
        val servidor = interpretarErrorDeshacer(error(502, "<html>")) as ResultadoDeshacer.Aviso
        assertTrue(servidor.mensaje.contains("No se deshizo nada"))
        val sinRed = interpretarErrorDeshacer(java.io.IOException("sin red")) as ResultadoDeshacer.Aviso
        assertEquals(TipoErrorPersonal.SIN_SENAL, sinRed.tipo)
    }

    @Test
    fun soloSeOfreceDeshacerUnaEntradaDeLosUltimosDiezMinutos() {
        val t0 = 1_800_000_000_000L
        assertTrue(ReglasDeshacer.sePuede(AccionPuerta.ENTRADA, t0, t0 + 9 * 60_000L))
        assertTrue(ReglasDeshacer.sePuede(AccionPuerta.REINGRESO, t0, t0 + 10 * 60_000L))
        assertFalse("pasaron los 10 minutos", ReglasDeshacer.sePuede(AccionPuerta.ENTRADA, t0, t0 + 10 * 60_000L + 1))
        assertFalse("una salida no se deshace aquí", ReglasDeshacer.sePuede(AccionPuerta.SALIDA, t0, t0 + 1_000))
        assertFalse("ya se deshizo", ReglasDeshacer.sePuede(AccionPuerta.ENTRADA, t0, t0 + 1_000, yaDeshecha = true))
        assertFalse("el reloj del teléfono no puede ir hacia atrás", ReglasDeshacer.sePuede(AccionPuerta.ENTRADA, t0, t0 - 1))
        assertEquals(10, ReglasDeshacer.minutosQueQuedan(t0, t0))
        assertEquals(1, ReglasDeshacer.minutosQueQuedan(t0, t0 + 9 * 60_000L + 30_000L))
        assertEquals(0, ReglasDeshacer.minutosQueQuedan(t0, t0 + 11 * 60_000L))
    }

    @Test
    fun alDeshacerElConteoBajaUnoYNuncaPasaDeCero() {
        val antes = ContadoresPuerta(escaneos = 10, entradas = 7, salidas = 2, rechazos = 1, dentro = 5, avisos = 0)
        val despues = ReglasDeshacer.contadoresTras(antes)
        assertEquals(9, despues.escaneos)
        assertEquals(6, despues.entradas)
        assertEquals(4, despues.dentro)
        assertEquals(2, despues.salidas)
        assertEquals(1, despues.rechazos)
        val cero = ReglasDeshacer.contadoresTras(ContadoresPuerta.Cero)
        assertEquals(0, cero.entradas)
        assertEquals(0, cero.escaneos)
        assertNull("sin aforo conocido sigue sin conocerse", cero.dentro)
    }

    @Test
    fun enBuscarSeOfreceDeshacerSoloSiLaUltimaAccionFueUnaEntradaReciente() {
        fun boleto(estado: String, accion: String, cuando: String?) = PuertaBoletoBuscado(
            id = "t1", codigo = "BLT-1", titular = "Ana", correo = null, seccion = null, fila = null, asiento = null,
            estado = estado, tipo = null, nota = null, ultimoMovimiento = MovimientoDeBoleto(accion, cuando, "Puerta Norte"),
        )
        assertTrue(ReglasDeshacer.sePuedeDelBuscado(boleto("USED", "ENTRY", "2026-12-12T21:56:00Z"), ahora))
        assertFalse("hace más de 10 min", ReglasDeshacer.sePuedeDelBuscado(boleto("USED", "ENTRY", "2026-12-12T21:40:00Z"), ahora))
        assertFalse("salió", ReglasDeshacer.sePuedeDelBuscado(boleto("USED", "EXIT", "2026-12-12T21:56:00Z"), ahora))
        assertFalse("sin usar", ReglasDeshacer.sePuedeDelBuscado(boleto("SOLD", "ENTRY", "2026-12-12T21:56:00Z"), ahora))
        assertFalse("sin hora", ReglasDeshacer.sePuedeDelBuscado(boleto("USED", "ENTRY", null), ahora))
    }

    @Test
    fun laConfirmacionDiceAQuienSeLeQuitaLaEntrada() {
        assertEquals("¿Deshacer la entrada de Ana López?", ReglasDeshacer.pregunta("Ana López"))
        assertEquals("¿Deshacer esta entrada?", ReglasDeshacer.pregunta(null))
        assertTrue(ReglasDeshacer.EXPLICACION.contains("baja en uno"))
    }

    @Test
    fun alDeshacerUnaEntradaSinSenalSeQuitaDeLaColaYElBoletoVuelveAEntrar() {
        val almacen = AlmacenSinRed(carpeta.newFolder("puerta"))
        val lista = mapOf("t1" to EntradaManifiesto("t1", false, "h"))
        val v = ValidadorLocal("ev1", lista)
        val qr = """{"v":2,"t":"t1","e":"ev1","s":"v2.0123456789abcdef0123456789abcdef"}"""
        val r = v.validar(qr, ModoPuerta.ENTRADA, ahora, puertaId = "z1")
        val pase = r.resultado as ResultadoPuerta.Pase
        assertEquals("t1", pase.ticketId)
        almacen.anotar(r.escaneo!!)
        assertEquals(1, almacen.cola().size)
        assertTrue((v.validar(qr, ModoPuerta.ENTRADA, ahora + 1_000).resultado as ResultadoPuerta.Rechazo).yaEntro)

        // Deshacer: sale de la cola, del registro, y el validador lo deja volver a entrar.
        assertTrue(almacen.quitarUltimaEntrada("t1"))
        assertTrue(almacen.cola().isEmpty())
        assertTrue(almacen.registro().isEmpty())
        v.restaurar("t1", almacen.registro().lastOrNull { it.ticketId == "t1" })
        assertTrue(v.validar(qr, ModoPuerta.ENTRADA, ahora + 2_000).resultado is ResultadoPuerta.Pase)
    }

    @Test
    fun siLaEntradaYaSeEnvioNoSeQuitaDeLaColaYSeDeshaceEnElServidor() {
        val almacen = AlmacenSinRed(carpeta.newFolder("puerta2"))
        assertFalse(almacen.quitarUltimaEntrada("t9"))
        almacen.anotar(EscaneoLocal(ahora, "t1", ModoPuerta.ENTRADA, "z1"))
        almacen.quitarDeCola(1) // ya la recibió el servidor
        assertFalse(almacen.quitarUltimaEntrada("t1"))
        assertEquals(1, almacen.registro().size)
    }

    @Test
    fun alDeshacerSoloSeQuitaLaUltimaEntradaDeEseBoleto() {
        val almacen = AlmacenSinRed(carpeta.newFolder("puerta3"))
        almacen.anotar(EscaneoLocal(1, "t1", ModoPuerta.ENTRADA))
        almacen.anotar(EscaneoLocal(2, "t1", ModoPuerta.SALIDA))
        almacen.anotar(EscaneoLocal(3, "t1", ModoPuerta.ENTRADA))
        almacen.anotar(EscaneoLocal(4, "t2", ModoPuerta.ENTRADA))
        assertTrue(almacen.quitarUltimaEntrada("t1"))
        assertEquals(listOf(1L, 2L, 4L), almacen.cola().map { it.ms })
        assertEquals(listOf(1L, 2L, 4L), almacen.registro().map { it.ms })
    }

    @Test
    fun unPaseSinSenalYUnaAdmisionAManoSabenElIdDelBoleto() {
        val manual = ResultadoPuerta.Pase(AccionPuerta.ENTRADA, PuertaBoleto("BT-1", null, null, null, null, null, null, null, null))
        assertNull(manual.ticketId)
        assertEquals("t-7", manual.conTicketId("t-7").let { (it as ResultadoPuerta.Pase).ticketId })
        // Si ya traía uno, no se pisa.
        val conId = manual.copy(ticketId = "t-1")
        assertEquals("t-1", (conId.conTicketId("t-9") as ResultadoPuerta.Pase).ticketId)
        // Y un rechazo no lleva id.
        val rechazo = ResultadoPuerta.Rechazo("X", "x", null, null)
        assertTrue(rechazo.conTicketId("t") === rechazo)
    }

    @Test
    fun elEscaneoConIdEnElPaseLoGuardaParaDeshacer() {
        val r = interpretarEscaneo("""{"success":true,"action":"ENTRY","ticket":{"id":"t-55","code":"BLT-0123456789ABCDEF","holderName":"Ana"}}""") as ResultadoPuerta.Pase
        assertEquals("t-55", r.ticketId)
        assertEquals("t-55", r.boleto.id)
        assertNull((interpretarEscaneo("""{"success":true,"action":"ENTRY","ticket":{"code":"X"}}""") as ResultadoPuerta.Pase).ticketId)
    }

    // ───────────── Antirrebote del escáner continuo ─────────────

    @Test
    fun unCodigoQueSigueALaVistaNoSeLeeOtraVez() {
        val a = AntirrebotePuerta(ventanaMs = 3_000, renovarAlVerlo = true)
        assertTrue(a.permite("QR-1", 0))
        // La cámara lo ve 10 s seguidos, cuadro tras cuadro: nunca vuelve a contar.
        for (ms in 500L..10_000L step 500L) assertFalse("a los $ms ms", a.permite("QR-1", ms))
        // Sale de la vista y vuelve: ya es otra lectura.
        assertTrue(a.permite("QR-1", 14_000))
    }

    // ───────────── Veredicto: duración, qué se puede pisar y qué dice ─────────────

    private fun boleto(nota: String? = null, titular: String? = "Ana López Pérez") =
        PuertaBoleto("BLT-0123456789ABCDEF", "Cielo 301", "C", "14", "Final", titular, "General", null, nota)

    @Test
    fun soloUnPaseLimpioSeCierraSoloYEsAMilQuinientos() {
        val limpio = ResultadoPuerta.Pase(AccionPuerta.ENTRADA, boleto())
        assertEquals(1_500L, ReglasVeredicto.duracionMs(limpio))
        assertEquals(1_500L, ReglasVeredicto.duracionMs(ResultadoPuerta.Pase(AccionPuerta.SALIDA, boleto())))
        // Con algo que revisar, o sin poder comprobar el código, o un rechazo, o un aviso: espera un toque.
        assertNull(ReglasVeredicto.duracionMs(ResultadoPuerta.Pase(AccionPuerta.ENTRADA, boleto(nota = "Credencial INAPAM"))))
        assertNull(ReglasVeredicto.duracionMs(ResultadoPuerta.Pase(AccionPuerta.ENTRADA, boleto(), sinRed = true, firmaVerificada = false, listaMs = 1L)))
        assertNull(ReglasVeredicto.duracionMs(ResultadoPuerta.Rechazo("YA ENTRÓ", "x", null, null, yaEntro = true)))
        assertNull(ReglasVeredicto.duracionMs(ResultadoPuerta.Aviso("SIN SEÑAL", "x", TipoErrorPersonal.SIN_SENAL)))
    }

    @Test
    fun elEscanerContinuoNuncaPisaUnRechazoNiUnPideId() {
        val limpio = ResultadoPuerta.Pase(AccionPuerta.ENTRADA, boleto())
        val pideId = ResultadoPuerta.Pase(AccionPuerta.ENTRADA, boleto(), sinRed = true, firmaVerificada = false, listaMs = 1L)
        val conFranja = ResultadoPuerta.Pase(AccionPuerta.ENTRADA, boleto(nota = "Credencial"))
        val rechazo = ResultadoPuerta.Rechazo("YA ENTRÓ", "x", null, null, yaEntro = true)
        val repite = ResultadoPuerta.Aviso("SIN SEÑAL", "x", TipoErrorPersonal.SIN_SENAL)

        assertTrue(ReglasVeredicto.permiteLeerOtro(null))
        assertTrue("un pase limpio se reemplaza con el siguiente boleto", ReglasVeredicto.permiteLeerOtro(limpio))
        assertTrue("REPITE se reemplaza: solo pide volver a escanear", ReglasVeredicto.permiteLeerOtro(repite))
        assertFalse(ReglasVeredicto.permiteLeerOtro(rechazo))
        assertFalse(ReglasVeredicto.permiteLeerOtro(pideId))
        assertFalse(ReglasVeredicto.permiteLeerOtro(conFranja))
        assertTrue(ReglasVeredicto.requiereEntendido(rechazo))
        assertFalse(ReglasVeredicto.requiereEntendido(limpio))
    }

    @Test
    fun lasCuatroPalabrasYSusBotones() {
        val pase = datosDeVeredicto(ResultadoPuerta.Pase(AccionPuerta.ENTRADA, boleto()), ahora, mexico)
        assertEquals(TipoVeredicto.PASE, pase.tipo)
        assertEquals("PASE", pase.palabra)
        assertEquals("Ana López Pérez", pase.nombre)
        assertEquals("Cielo 301", pase.seccion)
        assertEquals("Fila\u00A0C · Asiento\u00A014", pase.filaAsiento)
        assertEquals("General", pase.tipoDeBoleto)
        assertNull(pase.franja)
        assertEquals("Siguiente", pase.accion)
        assertTrue(pase.cierraSolo)
        assertFalse(pase.puedeLlamar)

        val franja = datosDeVeredicto(ResultadoPuerta.Pase(AccionPuerta.ENTRADA, boleto(nota = "Credencial INAPAM vigente")), ahora, mexico)
        assertEquals("REVISA: Credencial INAPAM vigente", franja.franja)
        assertEquals("Ya revisé · siguiente", franja.accion)
        assertFalse("con franja el pase no se cierra solo", franja.cierraSolo)

        val pideId = datosDeVeredicto(
            ResultadoPuerta.Pase(AccionPuerta.ENTRADA, boleto(titular = null), sinRed = true, firmaVerificada = false, listaMs = ahora),
            ahora, mexico,
        )
        assertEquals(TipoVeredicto.PIDE_ID, pideId.tipo)
        assertEquals("PIDE ID", pideId.palabra)
        assertTrue(pideId.conRayas)
        assertTrue(pideId.subtitulo!!.startsWith("Pasa según la lista del teléfono ("))
        assertEquals("Ya revisé · siguiente", pideId.accion)
        assertNull("PIDE ID no lleva la pastilla «sin señal»: ya lo dice el subtítulo", pideId.pastilla)

        val sinSenalComprobado = datosDeVeredicto(
            ResultadoPuerta.Pase(AccionPuerta.ENTRADA, boleto(), sinRed = true, firmaVerificada = true, listaMs = ahora),
            ahora, mexico,
        )
        assertEquals(TipoVeredicto.PASE, sinSenalComprobado.tipo)
        assertEquals("sin señal", sinSenalComprobado.pastilla)

        val rechazo = datosDeVeredicto(ResultadoPuerta.Rechazo("QR VENCIDO O FALSO", "d", "c", "BLT-0123456789ABCDEF"), ahora, mexico)
        assertEquals(TipoVeredicto.RECHAZO, rechazo.tipo)
        assertEquals("Entendido · siguiente", rechazo.accion)
        assertTrue(rechazo.puedeLlamar)
        assertEquals("BT-ABCDEF", rechazo.codigo)

        val repite = datosDeVeredicto(ResultadoPuerta.Aviso("SIN SEÑAL", "No se pudo", TipoErrorPersonal.SIN_SENAL), ahora, mexico)
        assertEquals(TipoVeredicto.REPITE, repite.tipo)
        assertEquals("REPITE", repite.palabra)
        assertEquals("No se marcó nada. Vuelve a escanear.", repite.subtitulo)
        // Lo mismo no se dice dos veces; otra falla sí explica qué pasó.
        assertNull(repite.detalle)
        assertEquals("Algo falló", datosDeVeredicto(ResultadoPuerta.Aviso("NO SE PUDO VALIDAR", "Algo falló", TipoErrorPersonal.OTRO), ahora, mexico).detalle)
        assertFalse(repite.puedeLlamar)
    }

    @Test
    fun yaEntroEnLaPantallaLlevaLaHoraDelPrimerEscaneoYElCodigo() {
        val r = ResultadoPuerta.Rechazo(
            "YA ENTRÓ", "Este boleto ya se usó.", "Posible reventa", "BLT-0123456789ABCDEF",
            yaEntro = true, primerEscaneoIso = "2026-12-12T21:56:00Z", primeraPuerta = "Puerta Norte",
        )
        val v = datosDeVeredicto(r, ahora, mexico)
        assertEquals("YA ENTRÓ", v.palabra)
        assertEquals("Entró a las 15:56 · hace 4 min · Puerta Norte", v.primerEscaneo)
        assertEquals("BT-ABCDEF", v.codigo)
        // Un rechazo que no es «ya entró» no inventa una hora.
        assertNull(datosDeVeredicto(ResultadoPuerta.Rechazo("NO EXISTE", "x", null, null), ahora, mexico).primerEscaneo)
    }

    @Test
    fun laPalabraSeParteEnRenglonesBalanceados() {
        assertEquals(listOf("PASE"), ReglasVeredicto.lineasDePalabra("PASE"))
        assertEquals(listOf("REPITE"), ReglasVeredicto.lineasDePalabra(" REPITE "))
        assertEquals(listOf("YA", "ENTRÓ"), ReglasVeredicto.lineasDePalabra("YA ENTRÓ"))
        assertEquals(listOf("PUERTA", "EQUIVOCADA"), ReglasVeredicto.lineasDePalabra("PUERTA EQUIVOCADA"))
        assertEquals(listOf("QR VENCIDO", "O FALSO"), ReglasVeredicto.lineasDePalabra("QR VENCIDO O FALSO"))
        assertEquals(listOf("NO ESTÁ EN", "LA LISTA"), ReglasVeredicto.lineasDePalabra("NO ESTÁ EN LA LISTA"))
        assertEquals(listOf("PIDE ID"), ReglasVeredicto.lineasDePalabra("PIDE ID"))
    }

    @Test
    fun laPalabraLlenaEntreElOchentaYCincoYElNoventaPorCientoDelAncho() {
        // Anchos de ejemplo de la fuente a 100 dp: «PASE» ≈ 190, «PUERTA» ≈ 330, «EQUIVOCADA» ≈ 560.
        val disponible = 360f - 2 * 16f
        for (renglones in listOf(listOf(190f), listOf(330f, 560f), listOf(240f, 300f))) {
            val tamano = ReglasVeredicto.tamanoDePalabraDp(renglones, disponible, altoMaximoDp = 4_000f)
            val fraccion = ReglasVeredicto.fraccionLograda(renglones, tamano, disponible)
            assertTrue("$renglones → $fraccion", fraccion in 0.85f..0.90f)
        }
    }

    @Test
    fun laPalabraNuncaPasaDeLoQueCabeALoAlto() {
        val disponible = 800f
        val tamano = ReglasVeredicto.tamanoDePalabraDp(listOf(190f), disponible, altoMaximoDp = 120f)
        assertTrue("$tamano", tamano <= 120f / ReglasVeredicto.INTERLINEADO_PALABRA + 0.01f)
        assertTrue(ReglasVeredicto.fraccionLograda(listOf(190f), tamano, disponible) < 0.90f)
        assertTrue(ReglasVeredicto.tamanoDePalabraDp(emptyList(), 300f, 300f) > 0f)
    }
}
