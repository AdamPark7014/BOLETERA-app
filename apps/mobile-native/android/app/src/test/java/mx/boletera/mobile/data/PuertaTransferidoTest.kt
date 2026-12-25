package mx.boletera.mobile.data

import mx.boletera.mobile.crypto.RotatingTicketCode
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

/**
 * Un boleto regalado o vendido: la lista de puerta trae sus claves que ya no abren (`rk`) y, sin señal, el QR de quien
 * lo dio se rechaza y el de quien lo recibió pasa. El escaneo viaja con la firma para que el servidor lo revise.
 */
class PuertaTransferidoTest {

    @get:Rule
    val carpeta = TemporaryFolder()

    private val vieja = "11".repeat(32)
    private val nueva = "22".repeat(32)
    private val ahora = 1_800_000_000_000L

    private fun qr(clave: String, ms: Long = ahora) = RotatingTicketCode.payload(clave, "tk1", "ev1", ms)

    private fun lista(claveVigente: String?) = parsePaginaManifiesto(
        """{"v":1,"eventId":"ev1","nextCursor":null,"signature":"s","entries":[
            {"id":"tk1","st":"S","h":"aa","rk":["$vieja"]${if (claveVigente != null) ""","k":"$claveVigente"""" else ""}}]}""",
    ).entradas

    private fun validador(claveVigente: String?) =
        ValidadorLocal("ev1", lista(claveVigente).associateBy { it.id })

    /** Boletos cuya instalación se detiene 300 ms a media reescritura, con el candado tomado. */
    private fun listaLenta(boletos: List<EntradaManifiesto>, instalando: java.util.concurrent.CountDownLatch) =
        object : AbstractList<EntradaManifiesto>() {
            var recorridos = 0
            override val size get() = boletos.size
            override fun get(index: Int) = boletos[index]

            // El segundo recorrido es el que escribe la lista: el registro ya se leyó y todavía no se reescribe.
            override fun iterator(): Iterator<EntradaManifiesto> {
                if (++recorridos == 2) {
                    instalando.countDown()
                    Thread.sleep(300)
                }
                return boletos.iterator()
            }
        }

    /** La pantalla y la descarga usan cada una su `AlmacenSinRed`: lo escaneado mientras se instala no se pisa. */
    @Test
    fun loEscaneadoMientrasSeInstalaLaListaNoSePierde() {
        val dir = carpeta.newFolder("carrera")
        val instalando = java.util.concurrent.CountDownLatch(1)
        val lentos = listaLenta(
            listOf(EntradaManifiesto("antes", false, "a"), EntradaManifiesto("durante", false, "b")),
            instalando,
        )
        AlmacenSinRed(dir).anotarSoloRegistro(EscaneoLocal(ahora - 1_000, "antes", ModoPuerta.ENTRADA))
        val meta = MetaManifiesto("ev1", null, ahora, 2, true, null, null)
        val descarga = kotlin.concurrent.thread { AlmacenSinRed(dir).instalarLista(lentos, meta, true, ahora) }
        assertTrue(instalando.await(5, java.util.concurrent.TimeUnit.SECONDS))
        AlmacenSinRed(dir).anotar(EscaneoLocal(ahora + 1, "durante", ModoPuerta.ENTRADA))
        descarga.join()

        assertEquals(listOf("antes", "durante"), AlmacenSinRed(dir).registro().map { it.ticketId })
    }

    @Test
    fun leerElRegistroEsperaAQueNadieLoEsteReescribiendo() {
        val dir = carpeta.newFolder("lectura")
        // «viejo» ya viene usado y comprobado: la instalación lo quita del registro.
        AlmacenSinRed(dir).anotarSoloRegistro(EscaneoLocal(ahora - 60_000, "viejo", ModoPuerta.ENTRADA, comprobado = true))
        AlmacenSinRed(dir).anotarSoloRegistro(EscaneoLocal(ahora - 50_000, "queda", ModoPuerta.ENTRADA))
        val instalando = java.util.concurrent.CountDownLatch(1)
        val lentos = listaLenta(
            listOf(EntradaManifiesto("viejo", true, "a"), EntradaManifiesto("queda", false, "b")),
            instalando,
        )
        val meta = MetaManifiesto("ev1", null, ahora, 2, true, null, null)
        val descarga = kotlin.concurrent.thread { AlmacenSinRed(dir).instalarLista(lentos, meta, true, ahora) }
        assertTrue(instalando.await(5, java.util.concurrent.TimeUnit.SECONDS))
        val leido = AlmacenSinRed(dir).registro()
        descarga.join()

        assertEquals(listOf("queda"), leido.map { it.ticketId })
    }

    /** Como en la web: si la lista ya lo trae usado, es «ya entró» aunque aquí se anotara sin comprobar o a mano. */
    @Test
    fun laListaQueYaLoTraeUsadoMandaSobreUnaPasadaSinComprobar() {
        val texto = """{"v":2,"t":"tk","e":"ev1","s":"v2.x"}"""
        fun conPrevia(e: EscaneoLocal) =
            ValidadorLocal("ev1", mapOf("tk" to EntradaManifiesto("tk", true, "a"))).apply { aplicar(listOf(e)) }
        for (manual in listOf(false, true)) {
            val v = conPrevia(EscaneoLocal(ahora - 60_000, "tk", ModoPuerta.ENTRADA, manual = manual))
            val r = v.validar(texto, ModoPuerta.ENTRADA, ahora).resultado as ResultadoPuerta.Rechazo
            assertEquals("YA ENTRÓ", r.titulo)
        }
        // Quien salió por aquí sigue pudiendo volver a entrar.
        val salio = conPrevia(EscaneoLocal(ahora - 60_000, "tk", ModoPuerta.SALIDA))
        assertTrue(salio.validar(texto, ModoPuerta.ENTRADA, ahora).resultado is ResultadoPuerta.Pase)
    }

    @Test
    fun alBajarUnaListaNuevaNoSeOlvidaLoQueEllaNoRefleja() {
        val almacen = AlmacenSinRed(carpeta.newFolder("puerta"))
        listOf(
            EscaneoLocal(ahora - 60_000, "sinComprobar", ModoPuerta.ENTRADA),
            EscaneoLocal(ahora - 50_000, "aMano", ModoPuerta.ENTRADA, manual = true),
            EscaneoLocal(ahora - 40_000, "yaEnLista", ModoPuerta.ENTRADA, comprobado = true),
            EscaneoLocal(ahora - 35_000, "reactivado", ModoPuerta.ENTRADA, comprobado = true),
            EscaneoLocal(ahora - 30_000, "salio", ModoPuerta.SALIDA, comprobado = true),
            EscaneoLocal(ahora + 1_000, "mientrasBajaba", ModoPuerta.ENTRADA, comprobado = true),
        ).forEach(almacen::anotarSoloRegistro)
        val entradas = listOf(
            EntradaManifiesto("sinComprobar", false, "a"),
            EntradaManifiesto("aMano", false, "b"),
            EntradaManifiesto("yaEnLista", true, "c"),
            EntradaManifiesto("reactivado", false, "d"),
            EntradaManifiesto("salio", true, "e"),
            EntradaManifiesto("mientrasBajaba", false, "f"),
        )
        val meta = MetaManifiesto("ev1", null, ahora + 2_000, entradas.size, true, null, null)
        val previos = almacen.instalarLista(entradas, meta, conClaves = false, inicioDescargaMs = ahora)

        assertEquals(listOf("sinComprobar", "aMano", "salio", "mientrasBajaba"), previos.map { it.ticketId })
        assertEquals(previos, almacen.registro())
        val v = ValidadorLocal("ev1", entradas.associateBy { it.id }).apply { aplicar(previos) }
        fun titulo(id: String) =
            (v.validar("""{"v":2,"t":"$id","e":"ev1","s":"v2.x"}""", ModoPuerta.ENTRADA, ahora + 3_000).resultado as ResultadoPuerta.Rechazo).titulo
        assertEquals("REVISA", titulo("sinComprobar"))
        assertEquals("YA SE DEJÓ PASAR A MANO", titulo("aMano"))
        assertEquals("YA ENTRÓ", titulo("yaEnLista"))
        assertEquals("YA ENTRÓ", titulo("mientrasBajaba"))
    }

    @Test
    fun elQrDelDuenoAnteriorNoEntraConClaveNiSinElla() {
        for (clave in listOf(nueva, null)) {
            val r = validador(clave).validar(qr(vieja), ModoPuerta.ENTRADA, ahora)
            val rechazo = r.resultado as ResultadoPuerta.Rechazo
            assertEquals("BOLETO TRANSFERIDO", rechazo.titulo)
            assertNull(r.escaneo)
        }
        // Una captura de horas antes también se reconoce.
        for (antes in listOf(30 * 60_000L, 20 * 3_600_000L)) {
            val captura = validador(null).validar(qr(vieja, ahora - antes), ModoPuerta.ENTRADA, ahora)
            assertEquals("BOLETO TRANSFERIDO", (captura.resultado as ResultadoPuerta.Rechazo).titulo)
        }
    }

    @Test
    fun deUnBoletoQueCambioDeDuenoNoPasaUnQrSinFirma() {
        for (firma in listOf("", "v2.", "x".repeat(32))) {
            val texto = """{"v":2,"t":"tk1","e":"ev1","s":"$firma"}"""
            val r = validador(null).validar(texto, ModoPuerta.ENTRADA, ahora)
            assertEquals("BOLETO TRANSFERIDO", (r.resultado as ResultadoPuerta.Rechazo).titulo)
        }
    }

    @Test
    fun sinLaClaveUnBoletoQueCambioDeDuenoNoPasaSoloYElPersonalDecide() {
        val v = validador(null)
        val r = v.validar(qr(nueva), ModoPuerta.ENTRADA, ahora, puertaId = "z1")
        val aviso = r.resultado as ResultadoPuerta.Rechazo
        assertEquals("SIN COMPROBAR", aviso.titulo)
        assertNull(r.escaneo)
        val decidir = aviso.decidir as DecisionPersonal.SinRed
        val pantalla = datosDeVeredicto(aviso)
        assertTrue(pantalla.puedeDejarPasar)
        assertEquals("No pasa · siguiente", pantalla.accion)

        val pasado = v.dejarPasar(decidir.ticketId, decidir.firma, ahora + 5_000, "z1")
        assertEquals(TipoVeredicto.PASE, tipoDeVeredicto(pasado.resultado))
        val escaneo = pasado.escaneo!!
        assertTrue(escaneo.manual)
        assertEquals("z1", escaneo.zoneId)
        assertEquals(escaneo, EscaneoLocal.deLinea(escaneo.enLinea()))
        assertEquals(escaneo.copy(firma = null), EscaneoLocal.deLinea(escaneo.copy(firma = null).enLinea()))
        val envio = cuerpoDeSincronizacion(listOf(escaneo)).getJSONArray("scans").getJSONObject(0)
        assertTrue(envio.getBoolean("manual"))
        assertEquals(decidir.firma, envio.getString("signature"))

        val otra = v.validar(qr(nueva), ModoPuerta.ENTRADA, ahora + 60_000, puertaId = "z1").resultado as ResultadoPuerta.Rechazo
        assertEquals("YA SE DEJÓ PASAR A MANO", otra.titulo)
        assertNull(otra.decidir)
    }

    @Test
    fun sinLaClaveUnRepetidoAvisaYDecideElPersonal_conLaClaveEsYaEntro() {
        val libre = EntradaManifiesto("tk1", usado = false, huella = "h")
        val sinClave = ValidadorLocal("ev1", mapOf("tk1" to libre))
        sinClave.validar(qr(nueva), ModoPuerta.ENTRADA, ahora)
        val repetido = sinClave.validar(qr(nueva), ModoPuerta.ENTRADA, ahora + 1_000).resultado as ResultadoPuerta.Rechazo
        assertEquals("REVISA", repetido.titulo)
        assertTrue(repetido.detalle.startsWith("Ya entró una vez sin comprobar"))
        assertTrue(repetido.decidir is DecisionPersonal.SinRed)

        val conClave = ValidadorLocal("ev1", mapOf("tk1" to libre.copy(claveFirma = nueva)))
        conClave.validar(qr(nueva), ModoPuerta.ENTRADA, ahora)
        val doble = conClave.validar(qr(nueva), ModoPuerta.ENTRADA, ahora + 1_000).resultado as ResultadoPuerta.Rechazo
        assertEquals("YA ENTRÓ", doble.titulo)
        assertNull(doble.decidir)
    }

    @Test
    fun siLaPrimeraPasadaSeComprobo_elRepetidoEsYaEntro_aunqueYaNoEsteLaClave() {
        val libre = EntradaManifiesto("tk1", usado = false, huella = "h")
        val conClave = ValidadorLocal("ev1", mapOf("tk1" to libre.copy(claveFirma = nueva)))
        val primero = conClave.validar(qr(nueva), ModoPuerta.ENTRADA, ahora).escaneo!!
        assertTrue(primero.comprobado)
        assertEquals(primero, EscaneoLocal.deLinea(primero.enLinea()))
        // Lo que el servidor comprobó con señal cuenta igual.
        for (previo in listOf(primero, EscaneoLocal.conSenal("tk1", AccionPuerta.ENTRADA, ahora, "z1"))) {
            val sinClave = ValidadorLocal("ev1", mapOf("tk1" to libre))
            sinClave.aplicar(listOf(previo))
            val r = sinClave.validar(qr(nueva), ModoPuerta.ENTRADA, ahora + 1_000).resultado as ResultadoPuerta.Rechazo
            assertEquals("YA ENTRÓ", r.titulo)
            assertNull(r.decidir)
        }
    }

    @Test
    fun loComprobadoConSenalQuedaEnElRegistroSinIrALaCola_yDeshacerloLoQuita() {
        val almacen = AlmacenSinRed(carpeta.newFolder())
        val e = EscaneoLocal.conSenal("tk1", AccionPuerta.ENTRADA, ahora, null)
        almacen.anotarSoloRegistro(e)
        assertEquals(listOf(e), almacen.registro())
        assertTrue(almacen.cola().isEmpty())
        almacen.olvidarEntrada("tk1")
        assertTrue(almacen.registro().isEmpty())
    }

    @Test
    fun elAvisoEnLineaOfreceDejarPasarConElTextoDelServidor() {
        val cuerpo = """{"statusCode":400,"code":"TICKET_ENTERED_UNVERIFIED","message":"Ya entró una vez sin comprobar. Revisa al cliente y decide","firstScanAt":"2027-01-15T08:00:00.000Z"}"""
        val r = interpretarErrorEscaneo(ApiException(400, "x", body = cuerpo), ahora) as ResultadoPuerta.Rechazo
        assertEquals("REVISA", r.titulo)
        assertEquals("Ya entró una vez sin comprobar. Revisa al cliente y decide", r.detalle)
        assertEquals(DecisionPersonal.EnLinea, r.decidir)
        val confirmado = cuerpoDeEscaneo("BT-1", "ev1", ModoPuerta.ENTRADA, confirmarSinComprobar = true)
        assertTrue(confirmado.getBoolean("confirmUnverified"))
    }

    @Test
    fun elQrDelDuenoNuevoEntraYViajaConSuFirma() {
        for (clave in listOf(nueva)) {
            val r = validador(clave).validar(qr(nueva), ModoPuerta.ENTRADA, ahora)
            assertTrue(r.resultado is ResultadoPuerta.Pase)
            val escaneo = r.escaneo!!
            val firma = "v2." + RotatingTicketCode.sign(nueva, "tk1", "ev1", RotatingTicketCode.windowAt(ahora))
            assertEquals(firma, escaneo.firma)
            assertEquals(escaneo, EscaneoLocal.deLinea(escaneo.enLinea()))
            val envio = cuerpoDeSincronizacion(listOf(escaneo)).getJSONArray("scans").getJSONObject(0)
            assertEquals(firma, envio.getString("signature"))
        }
    }

    @Test
    fun lasClavesRevocadasSobrevivenEnElTelefonoConClaveVigenteOSinElla() {
        for ((clave, vence) in listOf(nueva to ahora + 3_600_000L, null to null)) {
            val almacen = AlmacenSinRed(carpeta.newFolder())
            val entradas = lista(clave)
            almacen.guardarLista(entradas.asSequence(), MetaManifiesto("ev1", null, ahora, 1, true, clavesVencenMs = vence))
            val guardada = almacen.cargarLista()["tk1"]
            assertNotNull(guardada)
            assertEquals(listOf(vieja), guardada!!.revocadas)
            assertEquals(clave, guardada.claveFirma)
        }
    }

    /** Las líneas y colas de la versión anterior de la app se siguen leyendo. */
    @Test
    fun loGuardadoAntesSeSigueLeyendo() {
        val escaneo = EscaneoLocal.deLinea("$ahora|tk1|E|zona-1")!!
        assertEquals("zona-1", escaneo.zoneId)
        assertNull(escaneo.firma)
    }
}
