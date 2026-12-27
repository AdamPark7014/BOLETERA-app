package mx.boletera.mobile.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Formas copiadas de tenant-branding.controller, site-content y organization (admin/branding, admin/site-content, organization/:id). */
class AdminMarcaTest {

    private val temaJson = """{"primaryColor":"#B3261E","logoUrl":"https://cdn.ejemplo.mx/logo.png","subdomain":"arena-norte","secondaryColor":"#000000"}"""

    private val contenidoJson = """
        {"heroHeadline":"Noches de arena","heroSubcopy":"Los mejores conciertos","supportWhatsapp":"522221234567",
         "heroSlides":[{"url":"/img/hero-1.jpg","label":"Uno","alt":"Foto uno"},{"url":"/img/hero-2.jpg","label":"Dos","alt":"Foto dos"}],
         "curatedCards":[{"title":"Rock","href":"/eventos?c=rock"}],
         "cityImages":{"Puebla":"/img/puebla.jpg"}}
    """.trimIndent()

    private val fichaJson = """{"id":"org1","name":"Arena Norte","description":"El mejor recinto","website":null,"email":"hola@arena.mx","phone":"2221234567","bankAccount":"NO-SE-LEE","commissionRate":"0.1"}"""

    private fun marca() = MarcaLeida(parseTemaDeMarca(temaJson), parseContenidoDeTienda(contenidoJson), parseFichaDeOrganizacion(fichaJson))

    // ── Lectura ──

    @Test
    fun `lee el tema y usa el negro de la casa si el color no sirve`() {
        val t = parseTemaDeMarca(temaJson)
        assertEquals("#B3261E", t.colorPrincipal)
        assertEquals("https://cdn.ejemplo.mx/logo.png", t.logo)
        assertEquals("arena-norte", t.subdominio)
        val vacio = parseTemaDeMarca("""{"primaryColor":"rojo","logoUrl":null,"subdomain":null}""")
        assertEquals(COLOR_POR_OMISION, vacio.colorPrincipal)
        assertNull("un null del servidor no se vuelve el texto «null»", vacio.logo)
        assertNull(vacio.subdominio)
    }

    @Test
    fun `lee los textos de la tienda y cuenta las fotos del inicio`() {
        val c = parseContenidoDeTienda(contenidoJson)
        assertEquals("Noches de arena", c.titular)
        assertEquals("522221234567", c.whatsapp)
        assertEquals(2, c.fotosDelInicio)
        assertEquals("/img/hero-1.jpg", c.primeraFoto)
        val sin = parseContenidoDeTienda("{}")
        assertEquals("", sin.titular)
        assertEquals(0, sin.fotosDelInicio)
        assertNull(sin.primeraFoto)
    }

    @Test
    fun `la ficha lee solo lo que se puede cambiar y un null no es la palabra null`() {
        val f = parseFichaDeOrganizacion(fichaJson)
        assertEquals("Arena Norte", f.nombre)
        assertEquals("", f.sitio)
        assertEquals("hola@arena.mx", f.correo)
        // Los datos bancarios y las comisiones nunca pasan al modelo.
        assertFalse(f.toString().contains("NO-SE-LEE"))
    }

    // ── Normalización ──

    @Test
    fun `el color se acepta con o sin almohadilla y de tres o seis digitos`() {
        assertEquals("#AABBCC", normalizarColor("abc"))
        assertEquals("#B3261E", normalizarColor("#b3261e"))
        assertEquals("#B3261E", normalizarColor("  B3261E "))
        assertNull(normalizarColor("rojo"))
        assertNull(normalizarColor("#12345"))
        assertNull(normalizarColor(""))
    }

    @Test
    fun `el whatsapp se guarda como el servidor lo guarda y se lee con formato`() {
        assertEquals("522221234567", normalizarWhatsapp("222 123 4567"))
        assertEquals("522221234567", normalizarWhatsapp("+52 1 222 123 4567"))
        assertEquals("522221234567", normalizarWhatsapp("522221234567"))
        assertNull(normalizarWhatsapp("123"))
        assertNull(normalizarWhatsapp("abc"))
        assertEquals("+52 222 123 4567", whatsappLegible("522221234567"))
        assertEquals("+14155550100", whatsappLegible("14155550100"))
        assertEquals("", whatsappLegible(""))
    }

    // ── Validación ──

    @Test
    fun `lo guardado se puede volver a guardar tal cual`() {
        assertTrue(validarMarca(formaDeMarca(marca())).isEmpty())
    }

    @Test
    fun `la direccion que ya tiene la tienda no estorba aunque hoy este reservada`() {
        val f = formaDeMarca(marca()).copy(subdominio = "demo")
        assertNotNull(validarMarca(f)["subdominio"])
        assertNotNull(validarMarca(f, "otra")["subdominio"])
        assertNull(validarMarca(f, "demo")["subdominio"])
    }

    @Test
    fun `cada campo malo dice por que`() {
        val base = formaDeMarca(marca())
        assertNotNull(validarMarca(base.copy(color = "rojo"))["color"])
        assertNotNull(validarMarca(base.copy(logo = "http://inseguro.mx/logo.png"))["logo"])
        assertNotNull(validarMarca(base.copy(logo = "javascript:alert(1)"))["logo"])
        assertNull("una ruta del sitio sí vale", validarMarca(base.copy(logo = "/img/logo.png"))["logo"])
        assertNull("vacío quita el logo", validarMarca(base.copy(logo = ""))["logo"])
        assertNotNull(validarMarca(base.copy(subdominio = "Arena Norte"))["subdominio"])
        assertNotNull(validarMarca(base.copy(subdominio = "-arena"))["subdominio"])
        assertNotNull("reservado", validarMarca(base.copy(subdominio = "admin"))["subdominio"])
        assertNotNull(validarMarca(base.copy(titular = "x".repeat(MAXIMO_TITULAR + 1)))["titular"])
        assertNull(validarMarca(base.copy(titular = "x".repeat(MAXIMO_TITULAR)))["titular"])
        assertNotNull(validarMarca(base.copy(subtitulo = "x".repeat(MAXIMO_SUBTITULO + 1)))["subtitulo"])
        assertNotNull(validarMarca(base.copy(whatsapp = "123"))["whatsapp"])
        assertNull("vacío quita el botón", validarMarca(base.copy(whatsapp = ""))["whatsapp"])
        assertNotNull(validarMarca(base.copy(nombre = "  "))["nombre"])
        assertNotNull(validarMarca(base.copy(descripcion = "x".repeat(501)))["descripcion"])
        assertNotNull(validarMarca(base.copy(sitio = "arena.mx"))["sitio"])
        assertNotNull(validarMarca(base.copy(correo = "sin-arroba"))["correo"])
    }

    // ── Qué cambió y qué se manda ──

    @Test
    fun `sin tocar nada no hay nada que guardar`() {
        val m = marca()
        val c = cambiosDeMarca(m, formaDeMarca(m))
        assertFalse(c.hay)
        assertNull(cuerpoDeTema(m.tema, formaDeMarca(m)))
        assertNull(cuerpoDeFicha(m.ficha, formaDeMarca(m)))
        // Escribir el mismo color en minúsculas no es un cambio.
        assertFalse(cambiosDeMarca(m, formaDeMarca(m).copy(color = "#b3261e")).hay)
        // Ni el mismo WhatsApp con otro formato.
        assertFalse(cambiosDeMarca(m, formaDeMarca(m).copy(whatsapp = "+52 222 123 4567")).hay)
    }

    @Test
    fun `cada parte se detecta por separado`() {
        val m = marca()
        val base = formaDeMarca(m)
        assertEquals(CambiosDeMarca(tema = true, contenido = false, ficha = false), cambiosDeMarca(m, base.copy(color = "#1D4ED8")))
        assertEquals(CambiosDeMarca(tema = false, contenido = true, ficha = false), cambiosDeMarca(m, base.copy(titular = "Otro titular")))
        assertEquals(CambiosDeMarca(tema = false, contenido = false, ficha = true), cambiosDeMarca(m, base.copy(telefono = "2229999999")))
    }

    @Test
    fun `el tema manda solo lo que cambio y un logo vacio lo quita`() {
        val m = marca()
        val base = formaDeMarca(m)
        val soloColor = cuerpoDeTema(m.tema, base.copy(color = "#1d4ed8"))!!
        assertEquals(listOf("primaryColor"), soloColor.keys().asSequence().toList())
        assertEquals("#1D4ED8", soloColor.getString("primaryColor"))
        val sinLogo = cuerpoDeTema(m.tema, base.copy(logo = ""))!!
        assertEquals("", sinLogo.getString("logoUrl"))
        assertFalse(sinLogo.has("primaryColor"))
        val sub = cuerpoDeTema(m.tema, base.copy(subdominio = "Arena-Sur"))!!
        assertEquals("arena-sur", sub.getString("subdomain"))
    }

    @Test
    fun `los textos reemplazan todo el contenido, asi que las fotos y tarjetas viajan intactas`() {
        val m = marca()
        val cuerpo = cuerpoDeContenido(m.contenido, formaDeMarca(m).copy(titular = " Nuevo titular ", whatsapp = "222 999 8888"))
        val contenido = cuerpo.getJSONObject("siteContent")
        assertEquals("Nuevo titular", contenido.getString("heroHeadline"))
        assertEquals("Los mejores conciertos", contenido.getString("heroSubcopy"))
        assertEquals("522229998888", contenido.getString("supportWhatsapp"))
        assertEquals(2, contenido.getJSONArray("heroSlides").length())
        assertEquals("/img/hero-2.jpg", contenido.getJSONArray("heroSlides").getJSONObject(1).getString("url"))
        assertEquals("Rock", contenido.getJSONArray("curatedCards").getJSONObject(0).getString("title"))
        assertEquals("/img/puebla.jpg", contenido.getJSONObject("cityImages").getString("Puebla"))
        // No se toca el contenido original que quedó en memoria.
        assertEquals("Noches de arena", m.contenido.crudo.getString("heroHeadline"))
    }

    @Test
    fun `vaciar un texto lo quita para que la tienda use el de siempre`() {
        val m = marca()
        val cuerpo = cuerpoDeContenido(m.contenido, formaDeMarca(m).copy(titular = "", subtitulo = " ", whatsapp = ""))
        val contenido = cuerpo.getJSONObject("siteContent")
        assertFalse(contenido.has("heroHeadline"))
        assertFalse(contenido.has("heroSubcopy"))
        assertFalse(contenido.has("supportWhatsapp"))
        assertTrue(contenido.has("heroSlides"))
    }

    @Test
    fun `la ficha manda lo que cambio y un dato opcional vaciado va como null`() {
        val m = marca()
        val base = formaDeMarca(m)
        val c = cuerpoDeFicha(m.ficha, base.copy(nombre = "Arena Norte MX", correo = "", sitio = "https://arena.mx"))!!
        assertEquals("Arena Norte MX", c.getString("name"))
        assertTrue(c.has("email"))
        assertTrue("vaciar el correo manda null", c.isNull("email"))
        assertEquals("https://arena.mx", c.getString("website"))
        assertFalse(c.has("phone"))
        assertFalse(c.has("description"))
        assertFalse("la app no manda comisiones ni cobros", c.has("commissionRate") || c.has("allowResale") || c.has("feesInclusive"))
    }

    // ── Vista previa ──

    @Test
    fun `la vista previa sale de lo escrito y no de lo guardado`() {
        val m = marca()
        val v = vistaPrevia(formaDeMarca(m).copy(color = "#1d4ed8", titular = "Hola", whatsapp = "2221234567"), m.contenido.primeraFoto)
        assertEquals("#1D4ED8", v.color)
        assertEquals("Hola", v.titular)
        assertEquals("Los mejores conciertos", v.subtitulo)
        assertEquals("+52 222 123 4567", v.whatsapp)
        assertEquals("/img/hero-1.jpg", v.foto)
        assertEquals("Arena Norte", v.nombre)
        assertTrue(v.textoPropio)
    }

    @Test
    fun `sin textos la vista previa enseña los de la tienda y un logo invalido no se dibuja`() {
        val v = vistaPrevia(
            FormaDeMarca("zzz", "http://inseguro.mx/logo.png", "", "", "", "", "", "", "", "", ""),
            null,
        )
        assertEquals(COLOR_POR_OMISION, v.color)
        assertNull(v.logo)
        assertEquals(TITULAR_POR_OMISION, v.titular)
        assertEquals(SUBTITULO_POR_OMISION, v.subtitulo)
        assertEquals("Tu organización", v.nombre)
        assertNull(v.whatsapp)
        assertFalse(v.textoPropio)
    }

    @Test
    fun `el aviso al guardar dice solo lo que se guardo`() {
        assertEquals("No había nada que guardar.", resumenDeCambios(CambiosDeMarca(false, false, false)))
        assertEquals("Se guardó la marca.", resumenDeCambios(CambiosDeMarca(true, false, false)))
        assertEquals("Se guardaron la marca y los datos de la organización.", resumenDeCambios(CambiosDeMarca(true, false, true)))
        assertEquals(
            "Se guardaron la marca, los textos de la tienda y los datos de la organización.",
            resumenDeCambios(CambiosDeMarca(true, true, true)),
        )
    }

    @Test
    fun `los colores sugeridos son colores validos y distintos`() {
        assertEquals(COLORES_SUGERIDOS.size, COLORES_SUGERIDOS.map { it.second }.distinct().size)
        for ((_, hex) in COLORES_SUGERIDOS) assertEquals(hex, normalizarColor(hex))
    }
}
