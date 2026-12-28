package mx.boletera.mobile.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** «Sala» y «Accesos» del promotor: lo que el API manda se lee igual que la web y la lógica de la hoja es la que se pinta. */
class PromotorSalaTest {

    private val salaJson = """
        {"room":{"id":"r1","eventId":"e1"},
         "event":{"id":"e1","title":"Final Regional","startsAt":null,"venue":"Arena"},
         "me":{"circle":"CLIENTE","canStartThreads":true,"canManage":false,"shareChoices":[]},
         "brief":{"open":3,"urgent":1,"waitingOnYou":2,"assignedToYou":0,"resolved":4},
         "threads":[
           {"id":"a","title":"Falta el QR","topic":"INCIDENCIA","priority":"NORMAL","status":"ABIERTO","assignee":null,
            "lastMessageAt":"2026-12-20T18:00:00.000Z","createdAt":"2026-12-20T17:00:00.000Z","waitingOnYou":false,"canPost":true},
           {"id":"b","title":"Pago de la liquidación","topic":"PAGOS","priority":"URGENTE","status":"EN_ATENCION","assignee":"Ana",
            "lastMessageAt":"2026-12-19T10:00:00.000Z","createdAt":"2026-12-19T09:00:00.000Z","waitingOnYou":true,"canPost":true},
           {"id":"c","title":"Cerrada","topic":"AVISO","priority":"BAJA","status":"RESUELTO","assignee":null,
            "lastMessageAt":"2026-12-18T10:00:00.000Z","createdAt":"2026-12-18T09:00:00.000Z","waitingOnYou":false,"canPost":false},
           {"id":"d","title":"Reciente sin respuesta mía","topic":"PREGUNTA","priority":"NORMAL","status":"ABIERTO","assignee":null,
            "lastMessageAt":"2026-12-20T20:00:00.000Z","createdAt":"2026-12-20T19:00:00.000Z","waitingOnYou":false,"canPost":true}
         ]}
    """.trimIndent()

    @Test
    fun laSalaSeLeeComoLaWeb() {
        val s = parseSalaDelEvento(salaJson)
        assertEquals("e1", s.eventoId)
        assertEquals("Final Regional", s.evento)
        assertTrue(s.puedeAbrirHilos)
        assertTrue(s.comparticiones.isEmpty())
        assertEquals(ResumenDeSala(abiertos = 3, urgentes = 1, teToca = 2, resueltos = 4), s.resumen)
        assertEquals(4, s.hilos.size)
        val b = s.hilos.first { it.id == "b" }
        assertEquals("Ana", b.responsable)
        assertTrue(b.teToca)
        assertEquals("URGENTE", b.prioridad)
        assertNull(s.hilos.first { it.id == "a" }.responsable)
        assertTrue(s.hilos.first { it.id == "c" }.resuelto)
        assertFalse(s.hilos.first { it.id == "c" }.puedeEscribir)
    }

    @Test
    fun unaSalaSinCamposNoTumbaLaPantalla() {
        val s = parseSalaDelEvento("""{"threads":[{"id":"x"}]}""")
        assertEquals(1, s.hilos.size)
        assertEquals("ABIERTO", s.hilos[0].estado)
        assertEquals("NORMAL", s.hilos[0].prioridad)
        assertFalse(s.puedeAbrirHilos)
        assertEquals(0, s.resumen.abiertos)
    }

    @Test
    fun lasQueMeTocanVanPrimeroLuegoLasUrgentesYLuegoLasRecientes() {
        val s = parseSalaDelEvento(salaJson)
        assertEquals(listOf("b", "d", "a"), SalaLogica.hilosVisibles(s.hilos, resueltos = false).map { it.id })
        assertEquals(listOf("c"), SalaLogica.hilosVisibles(s.hilos, resueltos = true).map { it.id })
    }

    @Test
    fun elResumenDiceSoloLoQueHay() {
        assertEquals("1 abierta", SalaLogica.resumenDeSala(ResumenDeSala(1, 0, 0, 0)))
        assertEquals("3 abiertas · 2 te tocan · 1 urgente", SalaLogica.resumenDeSala(ResumenDeSala(3, 1, 2, 4)))
        assertEquals("2 abiertas · 1 te toca · 2 urgentes", SalaLogica.resumenDeSala(ResumenDeSala(2, 2, 1, 0)))
    }

    @Test
    fun elHiloSeLeeConSusMensajes() {
        val h = parseHiloAbierto(
            """
            {"id":"a","title":"Falta el QR","topic":"INCIDENCIA","priority":"ALTA","status":"ABIERTO","waitingOnYou":true,"canPost":true,
             "me":{"circle":"CLIENTE","canPost":true,"canPostInternal":false,"canManage":false,"canSetStatus":true},
             "messages":[
               {"id":"m1","kind":"USER","body":"No me llega el QR","internal":false,"author":"Luis","authorCircle":"CLIENTE","mine":true,"createdAt":"2026-12-20T17:00:00.000Z"},
               {"id":"m2","kind":"USER","body":"Ya lo reviso","internal":false,"author":"Ana","authorCircle":"CUENTA","mine":false,"createdAt":"2026-12-20T17:05:00.000Z"},
               {"id":"m3","kind":"SYSTEM","body":"Asignado a Ana","internal":false,"author":null,"authorCircle":null,"mine":false,"createdAt":"2026-12-20T17:04:00.000Z"}
             ]}
            """.trimIndent(),
        )
        assertTrue(h.puedeResponder)
        assertTrue(h.puedeCambiarEstado)
        assertEquals(3, h.mensajes.size)
        assertEquals("Tú", SalaLogica.autorDe(h.mensajes[0]))
        assertEquals("Ana · Black Ticket", SalaLogica.autorDe(h.mensajes[1]))
        assertTrue(SalaLogica.esMensajeDePersona(h.mensajes[1]))
        assertFalse(SalaLogica.esMensajeDePersona(h.mensajes[2]))
    }

    @Test
    fun noSeEnviaUnMensajeVacioNiDeUnaLetraNiPasadoDeLargo() {
        assertFalse(SalaLogica.puedeEnviar(""))
        assertFalse(SalaLogica.puedeEnviar("   "))
        assertFalse(SalaLogica.puedeEnviar("a"))
        assertTrue(SalaLogica.puedeEnviar("ok"))
        assertTrue(SalaLogica.puedeEnviar("x".repeat(SalaLogica.TEXTO_MAXIMO)))
        assertFalse(SalaLogica.puedeEnviar("x".repeat(SalaLogica.TEXTO_MAXIMO + 1)))
    }

    @Test
    fun losCuerposSonLosDelApi() {
        assertEquals("hola", SalaLogica.cuerpoDeMensaje("  hola ").getString("body"))
        // El promotor no elige con quién se comparte: solo el texto.
        val promotor = SalaLogica.cuerpoDeHiloNuevo(" ayuda ", emptyList())
        assertEquals("ayuda", promotor.getString("body"))
        assertFalse(promotor.has("share"))
        assertFalse(promotor.has("allowReplies"))
        // Quien sí puede elegir lo abre como la web: solo equipo, con respuestas.
        val equipo = SalaLogica.cuerpoDeHiloNuevo("ayuda", listOf("EQUIPO", "CLIENTE"))
        assertEquals("EQUIPO", equipo.getString("share"))
        assertTrue(equipo.getBoolean("allowReplies"))
        assertEquals("RESUELTO", SalaLogica.cuerpoDeEstado(true).getString("status"))
        assertEquals("ABIERTO", SalaLogica.cuerpoDeEstado(false).getString("status"))
    }

    private val cuentasJson = """
        [
         {"id":"1","label":"Taquilla Centro","type":"TAQUILLA","kind":"PUNTO","branch":"Centro","username":"centro.taq","email":null,"role":"TAQUILLA","active":true,"lastLogin":"2026-12-20T16:00:00.000Z","inVault":true},
         {"id":"2","label":"Puerta Centro","type":"PUERTA","kind":"PUNTO","branch":"Centro","username":"centro.puerta","email":null,"active":false,"lastLogin":null,"inVault":true},
         {"id":"3","label":"Marta Ruiz","type":"STAFF","kind":"PERSONA","branch":null,"username":"marta","email":"marta@correo.com","active":true,"lastLogin":null,"inVault":false}
        ]
    """.trimIndent()

    @Test
    fun lasCuentasSeLeenYSeAgrupanPorSucursal() {
        val cuentas = parseCuentasDeAcceso(cuentasJson)
        assertEquals(3, cuentas.size)
        assertEquals("Marta Ruiz", cuentas[2].nombre)
        assertEquals("marta@correo.com", cuentas[2].correo)
        assertNull(cuentas[0].correo)
        assertFalse(cuentas[1].activa)
        val grupos = SalaLogica.cuentasPorSucursal(cuentas, "")
        assertEquals(listOf("Centro", SalaLogica.SIN_SUCURSAL), grupos.map { it.first })
        assertEquals(listOf("1", "2"), grupos[0].second.map { it.id })
    }

    @Test
    fun laBusquedaMiraNombreUsuarioYSucursal() {
        val cuentas = parseCuentasDeAcceso(cuentasJson)
        assertEquals(listOf("1"), SalaLogica.cuentasPorSucursal(cuentas, "taq").flatMap { it.second }.map { it.id })
        assertEquals(listOf("3"), SalaLogica.cuentasPorSucursal(cuentas, "MARTA").flatMap { it.second }.map { it.id })
        assertEquals(listOf("1", "2"), SalaLogica.cuentasPorSucursal(cuentas, "centro").flatMap { it.second }.map { it.id })
        assertTrue(SalaLogica.cuentasPorSucursal(cuentas, "zzz").isEmpty())
    }

    @Test
    fun losTextosDeUnaCuentaDicenQueHacenYCuidanLaContrasena() {
        val (taquilla, puerta, persona) = parseCuentasDeAcceso(cuentasJson)
        assertEquals("Taquilla · Punto · Activa", SalaLogica.etiquetaDeCuenta(taquilla))
        assertEquals("Puerta · Punto · Deshabilitada", SalaLogica.etiquetaDeCuenta(puerta))
        assertEquals("Contraseña nueva", SalaLogica.textoDeContrasena(taquilla))
        assertEquals("Enviar enlace", SalaLogica.textoDeContrasena(persona))
        assertEquals("Enviamos el enlace a marta@correo.com.", SalaLogica.avisoDeContrasena(persona, ContrasenaNueva(true)))
        // Nunca se enseña la contraseña: queda en la bóveda de quien administra.
        assertTrue(SalaLogica.avisoDeContrasena(taquilla, ContrasenaNueva(false)).contains("bóveda"))
        assertEquals("Taquilla Centro: deshabilitada.", SalaLogica.avisoDeActiva(taquilla, false))
    }

    @Test
    fun losPendientesDelEquipoTraenSuEvento() {
        val p = parseHilosPendientes("""{"items":[{"id":"h1","title":"Horario","eventTitle":"Final Regional"},{"title":"sin id"}],"total":2}""")
        assertEquals(listOf("h1"), p.map { it.hilo.id })
        assertEquals("Final Regional", p[0].evento)
        assertTrue(parseHilosPendientes("{}").isEmpty())
    }

    @Test
    fun noSeInventanEtiquetasParaLoQueElApiNoDijo() {
        assertEquals("", SalaLogica.etiquetaDeTema("RARO"))
        assertEquals("", SalaLogica.etiquetaDePrioridad("NORMAL"))
        assertEquals("", SalaLogica.etiquetaDeCirculo(null))
        assertEquals("Soporte", SalaLogica.etiquetaDeTipoDeCuenta("Soporte"))
    }
}
