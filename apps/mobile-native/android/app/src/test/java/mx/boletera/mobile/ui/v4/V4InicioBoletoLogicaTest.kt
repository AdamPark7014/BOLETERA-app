package mx.boletera.mobile.ui.v4

import java.time.Instant
import mx.boletera.mobile.data.ArteArchivo
import mx.boletera.mobile.data.ArteEvento
import mx.boletera.mobile.data.ArteVariante
import mx.boletera.mobile.data.Wallet
import mx.boletera.mobile.data.WalletEvent
import mx.boletera.mobile.data.WalletTicket
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Inicio con boleto (maqueta 47): cuenta regresiva, momento de la función, accesos, evento principal y modo de imagen. */
class V4InicioBoletoLogicaTest {
    private fun ms(iso: String): Long = Instant.parse(iso).toEpochMilli()

    // 21 de diciembre de 2026, 12:00 en México (UTC-6, sin horario de verano).
    private val ahora = ms("2026-12-21T18:00:00Z")
    private val min = 60_000L
    private val hora = 60 * min
    private val dia = 24 * hora

    /* ── Cuenta regresiva ── */

    @Test
    fun elRenglonDelBoletoDiceHoyMananaOLaFecha() {
        fun en(iso: String, zona: String? = null) = V4InicioBoletoLogica.renglonDeCuando(
            V4ProximoEvento("e", "Noche Indie", iso, "Arena", 1, "Admisión general", null, "t", inicioMs = ms(iso), zonaHoraria = zona),
            ahora,
        )
        assertEquals("Hoy · 21:00", en("2026-12-22T03:00:00Z"))
        assertEquals("Mañana · 20:00", en("2026-12-23T02:00:00Z"))
        assertEquals("Lun 28 dic · 20:00", en("2026-12-29T02:00:00Z"))
        assertEquals("En curso", en("2026-12-21T17:00:00Z"))
        assertTrue(en("2026-12-29T02:00:00Z", "America/Cancun").startsWith("Lun 28 dic · 21:00 · "))
    }

    @Test
    fun laMaquetaSieteDiasOnceHorasDiecinueveMinutos() {
        val c = V4InicioBoletoLogica.cuenta(ahora + 7 * dia + 11 * hora + 19 * min + 30_000L, ahora)
        assertEquals(V4Momento.ANTES, c.momento)
        assertEquals(listOf(V4Celda("7", "días"), V4Celda("11", "horas"), V4Celda("19", "min")), c.celdas)
        assertNull(c.enCurso)
        assertEquals("Faltan 7 días, 11 horas y 19 minutos", c.descripcion)
    }

    @Test
    fun singularesEnLasCeldas() {
        val c = V4InicioBoletoLogica.cuenta(ahora + dia + hora + min + 5_000L, ahora)
        assertEquals(listOf(V4Celda("1", "día"), V4Celda("1", "hora"), V4Celda("1", "min")), c.celdas)
        assertEquals("Faltan 1 día, 1 hora y 1 minuto", c.descripcion)
    }

    @Test
    fun hoyConHorasYMinutosDeTiempoRealQueFalta() {
        // La función es a las 21:00 de México (03:00Z del día siguiente): faltan 9 horas.
        val c = V4InicioBoletoLogica.cuenta(ms("2026-12-22T03:00:00Z"), ahora)
        assertEquals(V4Momento.HOY, c.momento)
        assertEquals(listOf(V4Celda("9", "horas"), V4Celda("0", "min")), c.celdas)
    }

    @Test
    fun menosDeUnaHoraEsUnaSolaCelda() {
        val c = V4InicioBoletoLogica.cuenta(ahora + 48 * min + 10_000L, ahora)
        assertEquals(V4Momento.HOY, c.momento)
        assertEquals(listOf(V4Celda("48", "min")), c.celdas)
        assertEquals("Faltan 48 minutos", c.descripcion)
    }

    @Test
    fun menosDeUnMinutoNoDiceCero() {
        val c = V4InicioBoletoLogica.cuenta(ahora + 30_000L, ahora)
        assertEquals(listOf(V4Celda("<1", "min")), c.celdas)
        assertEquals("Empieza en menos de un minuto", c.descripcion)
    }

    @Test
    fun enCursoDiceCuantoLlevaYNoTieneCeldas() {
        val c = V4InicioBoletoLogica.cuenta(ahora - 72 * min, ahora)
        assertEquals(V4Momento.EN_CURSO, c.momento)
        assertTrue(c.celdas.isEmpty())
        assertEquals("Empezó hace 1 h 12 min", c.enCurso)
        assertEquals("Empezó hace 45 min", V4InicioBoletoLogica.cuenta(ahora - 45 * min, ahora).enCurso)
        assertEquals("Empezó hace 2 h", V4InicioBoletoLogica.cuenta(ahora - 2 * hora, ahora).enCurso)
        assertEquals("Empezó ahora", V4InicioBoletoLogica.cuenta(ahora - 20_000L, ahora).enCurso)
    }

    @Test
    fun alEmpezarElMinutoExactoYaEstaEnCurso() {
        assertEquals(V4Momento.EN_CURSO, V4InicioBoletoLogica.cuenta(ahora, ahora).momento)
    }

    @Test
    fun hoyDependeDelDiaDelRecintoNoDeLasVeinticuatroHoras() {
        // 23:00 en México y la función es a las 00:30 de mañana: faltan 1 h 30 min, pero no es «hoy».
        val tarde = ms("2026-12-22T05:00:00Z")
        val medianoche = ms("2026-12-22T06:30:00Z")
        val c = V4InicioBoletoLogica.cuenta(medianoche, tarde)
        assertEquals(V4Momento.ANTES, c.momento)
        assertEquals(listOf(V4Celda("1", "hora"), V4Celda("30", "min")), c.celdas)
    }

    @Test
    fun laZonaDelRecintoCambiaElDia() {
        val tarde = ms("2026-12-22T05:00:00Z") // 21:00 del 21 en Tijuana, 23:00 del 21 en México
        val funcion = ms("2026-12-22T06:30:00Z") // 22:30 del 21 en Tijuana, 00:30 del 22 en México
        assertEquals(V4Momento.ANTES, V4InicioBoletoLogica.cuenta(funcion, tarde, V4InicioBoletoLogica.zonaDe("America/Mexico_City")).momento)
        assertEquals(V4Momento.HOY, V4InicioBoletoLogica.cuenta(funcion, tarde, V4InicioBoletoLogica.zonaDe("America/Tijuana")).momento)
    }

    @Test
    fun unaZonaDesconocidaOVaciaCaeEnMexico() {
        assertEquals("America/Mexico_City", V4InicioBoletoLogica.zonaDe(null).id)
        assertEquals("America/Mexico_City", V4InicioBoletoLogica.zonaDe("  ").id)
        assertEquals("America/Mexico_City", V4InicioBoletoLogica.zonaDe("Marte/Olimpo").id)
        assertEquals("America/Tijuana", V4InicioBoletoLogica.zonaDe("America/Tijuana").id)
    }

    @Test
    fun cambioDeHorarioDeVeranoNoMueveLosNumerosReales() {
        // Madrid cambia de horario el 28-mar-2027; los números son tiempo real, no resta de relojes.
        val madrid = V4InicioBoletoLogica.zonaDe("Europe/Madrid")
        val antes = ms("2027-03-27T12:00:00Z")
        val c = V4InicioBoletoLogica.cuenta(antes + 2 * dia, antes, madrid)
        assertEquals(listOf(V4Celda("2", "días"), V4Celda("0", "horas"), V4Celda("0", "min")), c.celdas)
    }

    @Test
    fun elRelojSeActualizaJustoAlCambiarElMinuto() {
        assertEquals(60_250L, V4InicioBoletoLogica.msHastaElSiguienteMinuto(ms("2026-12-21T18:00:00Z")))
        assertEquals(251L, V4InicioBoletoLogica.msHastaElSiguienteMinuto(ms("2026-12-21T18:00:59.999Z")))
        for (desfase in listOf(0L, 1L, 29_999L, 59_999L)) {
            val espera = V4InicioBoletoLogica.msHastaElSiguienteMinuto(ahora + desfase)
            assertTrue(espera in 251L..60_250L)
        }
    }

    /* ── Diseño de la tarjeta ── */

    @Test
    fun elSobretituloSigueElMomento() {
        assertEquals("Tu próximo evento", V4InicioBoletoLogica.sobretitulo(V4Momento.ANTES))
        assertEquals("Tu boleto de hoy", V4InicioBoletoLogica.sobretitulo(V4Momento.HOY))
        assertEquals("En curso", V4InicioBoletoLogica.sobretitulo(V4Momento.EN_CURSO))
    }

    @Test
    fun losAccesosSiguenElMomentoYLaTransferencia() {
        assertEquals(
            listOf(V4Acceso.MIS_BOLETOS, V4Acceso.COMO_LLEGAR, V4Acceso.CALENDARIO, V4Acceso.TRANSFERIR),
            V4InicioBoletoLogica.accesos(V4Momento.ANTES, true),
        )
        assertEquals(
            listOf(V4Acceso.MIS_BOLETOS, V4Acceso.COMO_LLEGAR, V4Acceso.CALENDARIO),
            V4InicioBoletoLogica.accesos(V4Momento.ANTES, false),
        )
        assertEquals(
            listOf(V4Acceso.COMO_LLEGAR, V4Acceso.MIS_BOLETOS, V4Acceso.CALENDARIO, V4Acceso.TRANSFERIR),
            V4InicioBoletoLogica.accesos(V4Momento.HOY, true),
        )
        // Ya empezada la función no se ofrece Calendario ni Transferir, aunque el boleto siga sirviendo.
        assertEquals(listOf(V4Acceso.MIS_BOLETOS, V4Acceso.COMO_LLEGAR), V4InicioBoletoLogica.accesos(V4Momento.EN_CURSO, true))
    }

    @Test
    fun sinLugarNoSaleComoLlegar() {
        assertEquals(
            listOf(V4Acceso.MIS_BOLETOS, V4Acceso.CALENDARIO, V4Acceso.TRANSFERIR),
            V4InicioBoletoLogica.accesos(V4Momento.ANTES, true, hayLugar = false),
        )
        assertEquals(listOf(V4Acceso.MIS_BOLETOS), V4InicioBoletoLogica.accesos(V4Momento.EN_CURSO, false, hayLugar = false))
    }

    @Test
    fun laFechaVaEnLaZonaDelRecintoConLaHoraDe24() {
        val funcion = ms("2027-02-28T03:00:00Z") // sáb 27 feb, 21:00 en México
        val mx = V4InicioBoletoLogica.fechaYHora(funcion)
        assertTrue(mx, mx.endsWith(" · 21:00"))
        assertTrue(mx, mx.startsWith("sáb 27 feb"))
        // Tijuana va dos horas atrás (UTC-8): 19:00 del mismo día.
        assertTrue(V4InicioBoletoLogica.fechaYHora(funcion, V4InicioBoletoLogica.zonaDe("America/Tijuana")).endsWith(" · 19:00"))
        assertEquals("", V4InicioBoletoLogica.fechaYHora(null as Long?))
        assertEquals(mx, V4InicioBoletoLogica.fechaYHora("2027-02-28T03:00:00Z"))
        assertEquals("", V4InicioBoletoLogica.fechaYHora(null as String?))
    }

    private fun asiento(id: String, fila: String?, numero: String?) =
        WalletTicket(id = id, code = "C$id", section = "Platea baja", row = fila, seatNumber = numero, status = "SOLD", signingKey = "k$id")

    @Test
    fun losAsientosDelPieSoloSalenSiSonDeVerdadDeUnaFila() {
        assertEquals("11 y 12", V4InicioBoletoLogica.lugares(listOf(asiento("a", "F", "12"), asiento("b", "F", "11"))))
        assertEquals("7", V4InicioBoletoLogica.lugares(listOf(asiento("a", "F", "7"))))
        assertEquals("9, 10 y 11", V4InicioBoletoLogica.lugares(listOf(asiento("a", "F", "11"), asiento("b", "F", "9"), asiento("c", "F", "10"))))
        assertEquals("A, B y C", V4InicioBoletoLogica.lugares(listOf(asiento("a", "F", "C"), asiento("b", "F", "A"), asiento("c", "F", "B"))))
        // Piso, varias filas, un boleto sin número o ninguno: no se inventa nada.
        assertNull(V4InicioBoletoLogica.lugares(listOf(asiento("a", null, "1"), asiento("b", null, "2"))))
        assertNull(V4InicioBoletoLogica.lugares(listOf(asiento("a", "GA", "1"))))
        assertNull(V4InicioBoletoLogica.lugares(listOf(asiento("a", "F", "1"), asiento("b", "G", "2"))))
        assertNull(V4InicioBoletoLogica.lugares(listOf(asiento("a", "F", "1"), asiento("b", "F", null))))
        assertNull(V4InicioBoletoLogica.lugares(emptyList()))
    }

    private fun archivo(nombre: String) = ArteArchivo(nombre, 900, 1200, 0.5f, 0.3f, "$nombre.webp", null, listOf(480))

    private fun arte(tipo: String, vararg usos: String, conTexto: Boolean = false) = ArteEvento(
        id = "a1", matiz = 38, tipo = tipo, credito = "", creditoUrl = null, focalX = 0.5f, focalY = 0.3f,
        variantes = usos.associateWith { ArteVariante(archivo(it), null) }, conTexto = conTexto,
    )

    @Test
    fun laFotoDeUnaPersonaVaALaDerechaYElCartelDelPromotorSeQuedaEntero() {
        assertEquals(V4ModoDeImagen.RETRATO, V4InicioBoletoLogica.modoDeImagen(arte("commons", "poster"), "x.jpg"))
        assertEquals(V4ModoDeImagen.RETRATO, V4InicioBoletoLogica.modoDeImagen(arte("deezer", "poster"), null))
        assertEquals(V4ModoDeImagen.RETRATO, V4InicioBoletoLogica.modoDeImagen(arte("itunes", "poster", "web"), null))
        assertEquals(V4ModoDeImagen.CARTEL, V4InicioBoletoLogica.modoDeImagen(arte("promotor", "poster"), "x.jpg"))
        // Un cartel con texto horneado nunca se desvanece, venga de donde venga.
        assertEquals(V4ModoDeImagen.CARTEL, V4InicioBoletoLogica.modoDeImagen(arte("commons", "poster", conTexto = true), "x.jpg"))
    }

    @Test
    fun unRecintoVaEnBandaYSinImagenQuedaElTile() {
        assertEquals(V4ModoDeImagen.BANDA, V4InicioBoletoLogica.modoDeImagen(arte("recinto", "web"), null))
        // El cartel tipográfico es relleno del API: va el tile de la categoría, tenga o no imagen de siempre.
        assertEquals(V4ModoDeImagen.TILE, V4InicioBoletoLogica.modoDeImagen(arte("tipografia"), null))
        assertEquals(V4ModoDeImagen.TILE, V4InicioBoletoLogica.modoDeImagen(arte("tipografia", "poster"), "x.jpg"))
        // Una foto que solo trae recortes horizontales va en banda; sin recortes de ningún tipo, cartel con la imagen de siempre.
        assertEquals(V4ModoDeImagen.BANDA, V4InicioBoletoLogica.modoDeImagen(arte("commons", "web", "banner"), "x.jpg"))
        assertEquals(V4ModoDeImagen.CARTEL, V4InicioBoletoLogica.modoDeImagen(arte("commons", "icon"), "x.jpg"))
        assertEquals(V4ModoDeImagen.TILE, V4InicioBoletoLogica.modoDeImagen(null, null))
        assertEquals(V4ModoDeImagen.TILE, V4InicioBoletoLogica.modoDeImagen(null, "  "))
        // Sin `artwork` pero con la imagen de siempre: cartel, como el Inicio de antes.
        assertEquals(V4ModoDeImagen.CARTEL, V4InicioBoletoLogica.modoDeImagen(null, "cartel.jpg"))
    }

    @Test
    fun elArteLeeSiLaImagenTraeTexto() {
        val sin = JSONObject(
            """{"id":"a","eventHue":200,"kind":"commons","focal":{"x":0.5,"y":0.4},"variants":{"poster":{"clean":{"name":"p","width":900,"height":1200,"focal":{"x":0.5,"y":0.4},"webp":"p.webp","widths":[480]}}}}""",
        )
        assertFalse(mx.boletera.mobile.data.parseArteEvento(sin)!!.conTexto)
        val con = JSONObject(sin.toString()).put("hasText", true)
        assertTrue(mx.boletera.mobile.data.parseArteEvento(con)!!.conTexto)
    }

    /* ── Varios eventos ── */

    private fun p(id: String, inicio: Long?) = V4ProximoEvento(
        eventoId = id, titulo = "Evento $id", inicio = null, recinto = null, boletos = 1, ubicacion = "", dias = 0, ticketId = "t$id",
        inicioMs = inicio,
    )

    @Test
    fun elPrincipalEsElMasCercanoEnHoraAunqueYaHayaEmpezado() {
        val empezo = p("a", ahora - 30 * min)
        val despues = p("b", ahora + 2 * hora)
        val lejos = p("c", ahora + 3 * dia)
        assertEquals("a", V4InicioBoletoLogica.elegirPrincipal(listOf(despues, lejos, empezo), ahora)!!.eventoId)
        assertEquals("b", V4InicioBoletoLogica.elegirPrincipal(listOf(lejos, despues), ahora)!!.eventoId)
        assertNull(V4InicioBoletoLogica.elegirPrincipal(emptyList(), ahora))
    }

    @Test
    fun unEmpateSeQuedaConLaCompraMasAntigua() {
        val primero = p("primero", ahora + hora)
        val segundo = p("segundo", ahora + hora)
        assertEquals("primero", V4InicioBoletoLogica.elegirPrincipal(listOf(primero, segundo), ahora)!!.eventoId)
    }

    @Test
    fun losDelMismoDiaSeOrdenanYElRotuloDiceSiVaAntesODespues() {
        val principal = p("a", ahora + 3 * hora) // 15:00 de hoy en México
        val tarde = p("b", ahora + 6 * hora) // 18:00
        val temprano = p("c", ahora + hora) // 13:00
        val manana = p("d", ahora + dia + 6 * hora)
        val del = V4InicioBoletoLogica.delMismoDia(principal, listOf(principal, tarde, manana, temprano))
        assertEquals(listOf("c", "b"), del.map { it.eventoId })
        assertEquals("Más tarde hoy", V4InicioBoletoLogica.rotuloDelOtro(principal, tarde, ahora))
        assertEquals("También hoy", V4InicioBoletoLogica.rotuloDelOtro(principal, temprano, ahora))
        // Si la función principal no es hoy, no se promete «hoy» (mismos rótulos que iPhone).
        val otroDia = p("e", ahora + 2 * dia)
        val otroMismoDia = p("f", ahora + 2 * dia + 2 * hora)
        assertEquals("Más tarde ese día", V4InicioBoletoLogica.rotuloDelOtro(otroDia, otroMismoDia, ahora))
        assertEquals("Ese mismo día", V4InicioBoletoLogica.rotuloDelOtro(otroMismoDia, otroDia, ahora))
        assertTrue(V4InicioBoletoLogica.delMismoDia(p("g", null), listOf(principal)).isEmpty())
    }

    /* ── Lo que trae la cartera ── */

    private fun boleto(id: String, estado: String = "SOLD", asiento: String = "1") =
        WalletTicket(id = id, code = "C$id", section = "Platea baja", row = "F", seatNumber = asiento, status = estado, signingKey = "k$id")

    private fun cartera(id: String, inicio: String, vararg t: WalletTicket, artworkJson: String? = null, image: String? = null) =
        Wallet("P-$id", WalletEvent(id, "Evento $id", inicio, "Auditorio Ciudad de México", image = image, artworkJson = artworkJson), 15, t.toList())

    @Test
    fun losProximosVanPorFechaDeVerdadYSabenSiSePuedenTransferir() {
        val carteras = listOf(
            cartera("lejos", "2027-02-10T03:00:00Z", boleto("a")),
            cartera("hoy", "2026-12-22T03:00:00Z", boleto("b", asiento = "12"), boleto("c", asiento = "11")),
            cartera("empezo", "2026-12-21T17:00:00Z", boleto("d")),
        )
        val lista = V4InicioLogica.proximosEventos(carteras, ahora)
        assertEquals(listOf("empezo", "hoy", "lejos"), lista.map { it.eventoId })
        assertEquals(0, lista[1].dias)
        assertEquals(2, lista[1].boletos)
        // La maqueta: «Platea baja · Fila F · 11 y 12».
        assertEquals("Platea baja · Fila F", lista[1].ubicacion)
        assertEquals("11 y 12", lista[1].lugares)
        assertEquals("Platea baja · Fila F · 11 y 12", lista[1].detalleDelPie)
        assertTrue(lista[1].transferible)
        // Ya empezada la función no se transfiere.
        assertFalse(lista[0].transferible)
        // El de siempre sigue siendo el primero.
        assertEquals("empezo", V4InicioLogica.proximoEvento(carteras, ahora)!!.eventoId)
    }

    @Test
    fun unBoletoYaUsadoNoSePuedeTransferirNiAbrirseComoPrincipal() {
        val carteras = listOf(cartera("x", "2026-12-25T03:00:00Z", boleto("a", estado = "USED")))
        assertTrue(V4InicioLogica.proximosEventos(carteras, ahora).isEmpty())
    }

    @Test
    fun laCarteraGuardaLaImagenYElArteParaVerlosSinSenal() {
        val arte = """{"id":"a","eventHue":200,"kind":"commons","credit":"Foto: Autor, CC BY","focal":{"x":0.5,"y":0.4},"variants":{"poster":{"clean":{"name":"p","width":900,"height":1200,"focal":{"x":0.5,"y":0.4},"webp":"p.webp","widths":[480]}}}}"""
        val original = cartera("x", "2026-12-25T03:00:00Z", boleto("a"), artworkJson = arte, image = "/media/x.jpg")
        val ida = Wallet.fromJson(original.toJson())
        assertEquals("/media/x.jpg", ida.event.image)
        val leido = ida.event.arte
        assertNotNull(leido)
        assertEquals("commons", leido!!.tipo)
        assertTrue(leido.tieneCredito)
        // Una cartera vieja, sin imagen ni arte, sigue leyéndose.
        val vieja = cartera("y", "2026-12-25T03:00:00Z", boleto("b"))
        val vuelta = Wallet.fromJson(vieja.toJson())
        assertNull(vuelta.event.image)
        assertNull(vuelta.event.arte)
        // El Inicio toma la imagen y el arte de la cartera cuando la cartelera no bajó.
        val p = V4InicioLogica.proximosEventos(listOf(original), ahora).single()
        assertEquals("/media/x.jpg", p.imagen)
        assertNotNull(p.arte)
    }
}
