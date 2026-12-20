package mx.boletera.mobile.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Formas copiadas de season-pass.service (season/org/:orgId) y memberships (plans, metrics, members). */
class AdminAbonosTest {

    private val abonosJson = """
        [{"id":"p1","name":"Abono Apertura 2027","slug":"abono-apertura-2027","description":null,"seasonLabel":"2027",
          "startsAt":"2027-01-11T02:00:00.000Z","endsAt":"2027-05-31T05:59:00.000Z","price":"1500.00","currency":"MXN",
          "maxQuantity":100,"soldQuantity":40,"active":true,
          "events":[{"event":{"id":"e1","title":"Jornada 1","startsAt":"2027-01-20T02:00:00.000Z"}},{"event":{"id":"e2","title":"Jornada 2","startsAt":null}},{"eventId":"e9"}],
          "_count":{"purchases":40}},
         {"id":"p2","name":"Abono Pausado","slug":"abono-pausado","seasonLabel":"2027","price":900,"maxQuantity":10,"soldQuantity":0,"active":false,"events":[]},
         {"id":"p3","name":"Abono Agotado","slug":"abono-agotado","seasonLabel":"2027","price":900,"maxQuantity":10,"soldQuantity":10,"active":true,"events":[]}]
    """.trimIndent()

    private fun abonos() = parseAbonosAdmin(abonosJson)

    // ── Slug ──

    @Test
    fun `el enlace sale del nombre sin acentos ni simbolos`() {
        assertEquals("abono-apertura-2027-nandu", slugDeNombre("Abono Apertura 2027 ñandú"))
        assertEquals("hola", slugDeNombre("  --Hola!! "))
        assertEquals("", slugDeNombre("¡¡¡"))
        assertTrue(slugDeNombre("x".repeat(200)).length <= 60)
    }

    @Test
    fun `quitar ceros no pierde centavos`() {
        assertEquals("1500", quitarCeros(1500.0))
        assertEquals("99.5", quitarCeros(99.5))
    }

    // ── Abonos: lectura ──

    @Test
    fun `lee el abono con su precio, cupo y funciones`() {
        val a = abonos()[0]
        assertEquals(1500.0, a.precio, 0.0)
        assertEquals("", a.descripcion)
        assertEquals(100, a.cupo)
        assertEquals(60, a.disponibles)
        assertEquals(0.4f, a.avance, 0.0001f)
        // Una función sin el evento adentro no se puede mostrar y se descarta, sin romper la lista.
        assertEquals(listOf("e1", "e2"), a.funciones.map { it.eventoId })
        assertEquals("Jornada 1", a.funciones[0].titulo)
        assertNull(a.funciones[1].empieza)
    }

    @Test
    fun `el estado dice si esta a la venta, pausado o agotado`() {
        val l = abonos()
        assertEquals("A la venta", l[0].estado)
        assertEquals("Pausado", l[1].estado)
        assertEquals("Agotado", l[2].estado)
        assertTrue(l[2].agotado)
        assertEquals(0, l[2].disponibles)
        assertEquals(1f, l[2].avance, 0f)
    }

    // ── Abonos: validación ──

    private val buena = FormaDeAbono(
        nombre = "Abono Clausura 2027", temporada = "Clausura 2027", precio = "1800", cupo = "200",
        empieza = "2027-07-01T09:00", termina = "2027-12-15T23:00",
    )

    @Test
    fun `un abono completo se puede crear`() {
        assertTrue(validarAbono(buena, abonos()).isEmpty())
    }

    @Test
    fun `cada campo malo dice por que`() {
        assertNotNull(validarAbono(buena.copy(nombre = "Ab"), abonos())["nombre"])
        assertNotNull(validarAbono(buena.copy(nombre = "x".repeat(121)), abonos())["nombre"])
        assertNotNull("el mismo enlace que otro abono", validarAbono(buena.copy(nombre = "ABONO apertura 2027"), abonos())["nombre"])
        assertNotNull(validarAbono(buena.copy(temporada = " "), abonos())["temporada"])
        assertNotNull(validarAbono(buena.copy(precio = "0"), abonos())["precio"])
        assertNotNull(validarAbono(buena.copy(precio = "gratis"), abonos())["precio"])
        assertNotNull(validarAbono(buena.copy(precio = "10.999"), abonos())["precio"])
        assertNotNull(validarAbono(buena.copy(precio = "20000000"), abonos())["precio"])
        assertNull(validarAbono(buena.copy(precio = "1,800.50"), abonos())["precio"])
        assertNotNull(validarAbono(buena.copy(cupo = "0"), abonos())["cupo"])
        assertNotNull(validarAbono(buena.copy(cupo = "diez"), abonos())["cupo"])
        assertNotNull(validarAbono(buena.copy(empieza = ""), abonos())["empieza"])
        assertNotNull(validarAbono(buena.copy(termina = ""), abonos())["termina"])
        assertNotNull(validarAbono(buena.copy(termina = "2027-07-01T09:00"), abonos())["termina"])
    }

    @Test
    fun `al editar el mismo nombre no choca consigo mismo y el cupo no baja de lo vendido`() {
        val a = abonos()[0]
        val forma = formaDeAbono(a)
        assertTrue(validarAbono(forma, abonos(), a).isEmpty())
        assertNotNull(validarAbono(forma.copy(cupo = "39"), abonos(), a)["cupo"])
        assertNull(validarAbono(forma.copy(cupo = "40"), abonos(), a)["cupo"])
    }

    // ── Abonos: lo que se manda ──

    @Test
    fun `el alta manda fechas en UTC, enlace del nombre y las funciones elegidas`() {
        val c = cuerpoDeAbonoNuevo(buena.copy(eventos = setOf("e1")), "America/Mexico_City")
        assertEquals("Abono Clausura 2027", c.getString("name"))
        assertEquals("abono-clausura-2027", c.getString("slug"))
        assertEquals("2027-07-01T15:00:00.000Z", c.getString("startsAt"))
        assertEquals("2027-12-16T05:00:00.000Z", c.getString("endsAt"))
        assertEquals(1800.0, c.getDouble("price"), 0.0)
        assertEquals(200, c.getInt("maxQuantity"))
        assertEquals("e1", c.getJSONArray("eventIds").getString(0))
        assertFalse("sin descripcion no se manda", c.has("description"))
        assertFalse(cuerpoDeAbonoNuevo(buena, "America/Mexico_City").has("eventIds"))
    }

    @Test
    fun `volver a guardar lo mismo no manda nada`() {
        val a = abonos()[0]
        assertNull(cuerpoDeAbonoEditado(a, formaDeAbono(a, "America/Mexico_City"), "America/Mexico_City"))
    }

    @Test
    fun `la edicion manda solo lo que cambio`() {
        val a = abonos()[0]
        val base = formaDeAbono(a, "America/Mexico_City")
        val precio = cuerpoDeAbonoEditado(a, base.copy(precio = "1700"), "America/Mexico_City")!!
        assertEquals(listOf("price"), precio.keys().asSequence().toList())
        assertEquals(1700.0, precio.getDouble("price"), 0.0)
        val fn = cuerpoDeAbonoEditado(a, base.copy(eventos = setOf("e1")), "America/Mexico_City")!!
        assertEquals(1, fn.getJSONArray("eventIds").length())
        assertFalse(fn.has("price"))
        val fecha = cuerpoDeAbonoEditado(a, base.copy(termina = "2027-06-30T23:00"), "America/Mexico_City")!!
        assertEquals("2027-07-01T05:00:00.000Z", fecha.getString("endsAt"))
        assertFalse("el enlace no se cambia desde la app", cuerpoDeAbonoEditado(a, base.copy(nombre = "Otro nombre"), "America/Mexico_City")!!.has("slug"))
    }

    @Test
    fun `pausar y reanudar mandan solo el interruptor`() {
        assertEquals(false, cuerpoDeAbonoActivo(false).getBoolean("active"))
        assertEquals(1, cuerpoDeAbonoActivo(true).length())
    }

    @Test
    fun `con ventas hechas, cambiar precio o funciones lo avisa antes`() {
        val a = abonos()[0]
        val zona = "America/Mexico_City"
        val base = formaDeAbono(a, zona)
        val precio = cuerpoDeAbonoEditado(a, base.copy(precio = "1700"), zona)!!
        assertTrue(avisoDeCambioDeAbono(a, precio)!!.contains("40"))
        val fn = cuerpoDeAbonoEditado(a, base.copy(eventos = emptySet()), zona)!!
        assertNotNull(avisoDeCambioDeAbono(a, fn))
        val nombre = cuerpoDeAbonoEditado(a, base.copy(nombre = "Otro nombre"), zona)!!
        assertNull(avisoDeCambioDeAbono(a, nombre))
        // Sin ventas no hay nada que avisar.
        assertNull(avisoDeCambioDeAbono(abonos()[1], precio))
    }

    // ── Membresías ──

    private val planesJson = """
        [{"id":"m1","name":"Socio Oro","slug":"socio-oro","tier":"Oro","description":"Todo incluido","price":"2400.00","currency":"MXN","billingPeriod":"ANNUAL","active":true,"memberCount":5,"maxMembers":5,"benefitCount":3,"renewalRate":0.8125},
         {"id":"m2","name":"Socio Base","slug":"socio-base","tier":null,"description":null,"price":"200","billingPeriod":"MONTHLY","active":true,"memberCount":12,"maxMembers":null,"benefitCount":0,"renewalRate":null},
         {"id":"m3","name":"Inactivo","slug":"inactivo","price":"10","billingPeriod":"SEASON","active":false,"memberCount":0}]
    """.trimIndent()

    @Test
    fun `lee los planes, el cupo vacio es sin tope y un plan lleno se nota`() {
        val l = parsePlanesDeMembresia(planesJson)
        assertEquals(3, l.size)
        assertEquals(2400.0, l[0].precio, 0.0)
        assertTrue(l[0].lleno)
        assertEquals("", l[1].nivel)
        assertNull(l[1].cupo)
        assertFalse(l[1].lleno)
        assertNull(l[1].renovacion)
        assertEquals(0.8125, l[0].renovacion!!, 0.0)
        assertFalse(l[2].activo)
    }

    @Test
    fun `los periodos tienen su nombre en español`() {
        assertEquals("Mensual", etiquetaDePeriodo("MONTHLY"))
        assertEquals("Anual", etiquetaDePeriodo("annual"))
        assertEquals("Por temporada", etiquetaDePeriodo("SEASON"))
        assertEquals("DESCONOCIDO", etiquetaDePeriodo("DESCONOCIDO"))
    }

    @Test
    fun `lee las metricas y un porcentaje sin dato es una raya`() {
        val m = parseMetricasDeMembresias("""{"activeMembers":17,"benefitsRedeemed":9,"renewalRate":0.8125,"retention12m":null,"revenue":"12345.50","mrr":"1000"}""")
        assertEquals(17, m.activos)
        assertEquals(12345.5, m.ingresos12m, 0.0)
        assertNull(m.retencion)
        assertEquals("81 %", porcentajeDeFraccion(m.renovacion))
        assertEquals("—", porcentajeDeFraccion(m.retencion))
    }

    @Test
    fun `valida el plan nuevo`() {
        val existentes = parsePlanesDeMembresia(planesJson)
        val ok = FormaDePlan(nombre = "Socio Plata", precio = "1200")
        assertTrue(validarPlan(ok, existentes).isEmpty())
        assertNotNull(validarPlan(ok.copy(nombre = ""), existentes)["nombre"])
        assertNotNull("mismo enlace que otro plan", validarPlan(ok.copy(nombre = "Socio ORO"), existentes)["nombre"])
        assertNotNull(validarPlan(ok.copy(precio = "0"), existentes)["precio"])
        assertNotNull(validarPlan(ok.copy(precio = "20000000"), existentes)["precio"])
        assertNotNull(validarPlan(ok.copy(cupo = "0"), existentes)["cupo"])
        assertNotNull(validarPlan(ok.copy(cupo = "x"), existentes)["cupo"])
        assertNull("vacío = sin tope", validarPlan(ok.copy(cupo = ""), existentes)["cupo"])
    }

    @Test
    fun `el plan manda su periodo en la forma del API y no manda lo vacio`() {
        val c = cuerpoDePlan(FormaDePlan(nombre = "Socio Plata", precio = "1200", periodo = PeriodoDePlan.MENSUAL))
        assertEquals("socio-plata", c.getString("slug"))
        assertEquals("MONTHLY", c.getString("billingPeriod"))
        assertEquals(1200.0, c.getDouble("price"), 0.0)
        assertFalse(c.has("tier"))
        assertFalse(c.has("maxMembers"))
        val con = cuerpoDePlan(FormaDePlan(nombre = "Socio Plata", precio = "1200", nivel = "Plata", cupo = "50"))
        assertEquals("ANNUAL", con.getString("billingPeriod"))
        assertEquals("Plata", con.getString("tier"))
        assertEquals(50, con.getInt("maxMembers"))
    }

    @Test
    fun `no se da de alta a un socio en un plan inactivo o lleno ni sin correo`() {
        val l = parsePlanesDeMembresia(planesJson)
        assertTrue(validarSocio(FormaDeSocio("m2", "socio@mail.mx"), l[1]).isEmpty())
        assertNotNull(validarSocio(FormaDeSocio("", "socio@mail.mx"), null)["plan"])
        assertNotNull("lleno", validarSocio(FormaDeSocio("m1", "socio@mail.mx"), l[0])["plan"])
        assertNotNull("inactivo", validarSocio(FormaDeSocio("m3", "socio@mail.mx"), l[2])["plan"])
        assertNotNull(validarSocio(FormaDeSocio("m2", "sin-arroba"), l[1])["correo"])
    }

    @Test
    fun `el alta de un socio manda el correo en minusculas y avisa que no cobra`() {
        val c = cuerpoDeSocio(FormaDeSocio("m2", " Socio@Mail.MX "))
        assertEquals("m2", c.getString("planId"))
        assertEquals("socio@mail.mx", c.getString("userEmail"))
        val aviso = avisoDeAltaDeSocio(parsePlanesDeMembresia(planesJson)[1])
        assertTrue(aviso.contains("NO cobra"))
        assertTrue(aviso.contains("mensual"))
    }

    @Test
    fun `las rutas llevan la organizacion escapada`() {
        assertEquals("season/org/org1", rutaDeAbonos("org1"))
        assertEquals("memberships/organization/a+b", rutaDeMembresias("a b"))
    }
}
