package mx.boletera.mobile.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * M-EVENTOS · editar, publicar, duplicar y cancelar. Formas copiadas de lo que contestaron `events/manage/:id/hub`,
 * `publish-validation`, `sale-phases` y `buyer-types` en el API local, y de event-management.service.ts y payment.controller.ts.
 */
class AdminEventosEdicionTest {

    private val hubJson = """
        {"event":{"id":"e1","slug":"comedia-tour-norte-3","venueId":"v1","title":"Gira Comedia Norte — Fecha 3","description":"Función 3 de la gira.",
          "image":"https://images.unsplash.com/photo-1","bannerImage":null,"category":"COMEDY","rating":null,
          "startsAt":"2027-01-15T02:00:00.000Z","endsAt":null,"timezone":"America/Mexico_City","doorsAt":null,"status":"SCHEDULED",
          "salesStartAt":null,"salesEndAt":null,"totalCapacity":8000,"allowResale":true,"transferAllowed":true,"refundable":false,
          "metadata":{"scenario":"x","eventPolicies":{"resaleMaxPercent":1.2,"resaleDeadline":"2027-01-14T02:00:00.000Z","minAge":18},
                      "capacityExplanation":"El aforo baja por el escenario central.","channelAllocation":{"web":{"enabled":true,"allocation":70},"taquilla":{"enabled":true,"allocation":30},"api":{"enabled":false,"allocation":0}}},
          "venue":{"id":"v1","name":"Auditorio Citibanamex","slug":"arena-norte-mty"},
          "offers":[{"id":"o1","name":"Luneta VIP Derecha","zone":"luneta-vip-der","basePrice":"2100","totalQuantity":277,"remainingQuantity":67,"soldQuantity":210,"isAvailable":true},
                    {"id":"o2","name":"General","zone":"general","basePrice":"790","totalQuantity":7723,"remainingQuantity":7723,"soldQuantity":0,"isAvailable":false}],
          "_count":{"tickets":8000,"orders":3}},
         "inventory":{"total":8000,"sold":210,"held":5,"blocked":0,"available":7785,"occupancyPercent":3},"channels":[],"metadata":{}}
    """.trimIndent()

    private val ev get() = parseEventoEditable(hubJson)

    // ── Leer el evento ──

    @Test fun `el evento se lee con zonas, politicas y canales`() {
        val e = ev
        assertEquals("e1", e.id)
        assertEquals("Gira Comedia Norte — Fecha 3", e.titulo)
        assertEquals("v1", e.recintoId)
        assertEquals("Auditorio Citibanamex", e.recintoNombre)
        assertEquals("COMEDY", e.categoria)
        assertEquals("", e.clasificacion)
        assertEquals(8000, e.aforo)
        assertEquals(2, e.zonas.size)
        assertEquals(2100.0, e.zonas[0].precio, 0.0)
        assertEquals(210, e.zonas[0].vendidos)
        assertFalse(e.zonas[1].aLaVenta)
        assertEquals(1.2, e.politicas.reventaMaxima!!, 0.0)
        assertEquals(18, e.politicas.edadMinima)
        assertNull(e.politicas.boletoDesdeEdad)
        assertEquals("El aforo baja por el escenario central.", e.explicacionDelAforo)
        assertEquals(CanalesDeVenta(70, 30, 0), e.canales)
        assertEquals(3, e.ordenes)
        assertEquals(210, e.vendidos)
        assertTrue(e.tieneCompras)
        assertFalse(e.reembolsable)
        assertTrue(e.sePuedeEditar)
        assertNull(e.portada)
        assertEquals("2027-01-14T20:00", e.inicioLocal)
        assertEquals("", e.finLocal)
    }

    @Test fun `un evento cancelado o terminado ya no se edita y un borrador sin ventas no tiene compras`() {
        val c = parseEventoEditable("""{"event":{"id":"x","status":"CANCELLED","_count":{"orders":0}},"inventory":{"sold":0}}""")
        assertFalse(c.sePuedeEditar)
        assertFalse(c.tieneCompras)
        assertFalse(parseEventoEditable("""{"event":{"id":"x","status":"COMPLETED"}}""").sePuedeEditar)
        val b = parseEventoEditable("""{"event":{"id":"x","status":"DRAFT"}}""")
        assertTrue(b.esBorrador)
        assertEquals("Borrador", etiquetaDeEstadoDeEvento("DRAFT"))
        assertEquals("Cancelado", etiquetaDeEstadoDeEvento("CANCELLED"))
        assertEquals("Sin estado", etiquetaDeEstadoDeEvento(null))
    }

    // ── Datos ──

    private fun datos(e: EventoEditable) = DatosParaGuardar(e.titulo, e.descripcion, e.categoria, e.clasificacion, e.recintoId, e.aforo.toString(), e.explicacionDelAforo)

    @Test fun `datos sin cambios no manda nada y con cambios manda solo eso`() {
        val e = ev
        assertEquals(0, cuerpoDeDatos(e, datos(e)).length())
        val o = cuerpoDeDatos(e, datos(e).copy(titulo = " Nuevo nombre ", aforo = "7000", categoria = "MUSIC", clasificacion = "B"))
        assertEquals(setOf("title", "totalCapacity", "category", "rating"), o.keys().asSequence().toSet())
        assertEquals("Nuevo nombre", o.getString("title"))
        assertEquals(7000, o.getInt("totalCapacity"))
    }

    @Test fun `borrar la clasificacion o la explicacion manda null`() {
        val e = ev.copy(clasificacion = "B")
        assertTrue(cuerpoDeDatos(e, datos(e).copy(clasificacion = "  ")).isNull("rating"))
        assertTrue(cuerpoDeDatos(e, datos(e).copy(explicacionDelAforo = "")).isNull("capacityExplanation"))
    }

    @Test fun `cambiar de recinto solo se manda si cambio`() {
        val e = ev
        assertFalse(cuerpoDeDatos(e, datos(e)).has("venueId"))
        assertEquals("v2", cuerpoDeDatos(e, datos(e).copy(recintoId = "v2")).getString("venueId"))
    }

    @Test fun `las faltas de datos son las del servidor`() {
        val e = ev
        assertTrue(faltasDeDatos(datos(e)).isEmpty())
        val f = faltasDeDatos(datos(e).copy(titulo = "ab", recintoId = "", aforo = "0", explicacionDelAforo = "corta"))
        assertEquals(setOf("titulo", "recinto", "aforo", "explicacion"), f.keys)
        assertEquals(setOf("aforo"), faltasDeDatos(datos(e).copy(aforo = "mil")).keys)
    }

    // ── Horarios ──

    private fun horarios(e: EventoEditable) = HorariosParaGuardar(e.inicioLocal, e.finLocal, e.puertasLocal, e.abreVentaLocal, e.cierraVentaLocal)

    @Test fun `horarios sin cambios no manda nada`() {
        val e = ev
        assertEquals(0, cuerpoDeHorarios(e, horarios(e)).length())
    }

    @Test fun `un horario nuevo viaja en UTC con la zona del recinto`() {
        val e = ev
        val o = cuerpoDeHorarios(e, horarios(e).copy(inicio = "2027-02-20T21:30", puertas = "2027-02-20T20:00", abreVenta = "2027-01-02T10:00", cierraVenta = "2027-02-20T19:00"))
        assertEquals("2027-02-21T03:30:00.000Z", o.getString("startDate"))
        assertEquals("2027-02-21T02:00:00.000Z", o.getString("doorsAt"))
        assertEquals("2027-01-02T16:00:00.000Z", o.getString("salesStartAt"))
        assertEquals("2027-02-21T01:00:00.000Z", o.getString("salesEndAt"))
        assertFalse(o.has("endDate"))
    }

    @Test fun `quitar un horario manda null`() {
        val e = ev.copy(puertasIso = "2027-01-15T01:00:00.000Z")
        assertTrue(cuerpoDeHorarios(e, horarios(e).copy(puertas = "")).isNull("doorsAt"))
    }

    @Test fun `las faltas de horarios`() {
        val ok = HorariosParaGuardar("2027-03-14T20:00", "", "2027-03-14T19:00", "2027-01-01T10:00", "2027-03-14T19:30")
        assertTrue(faltasDeHorarios(ok).isEmpty())
        assertEquals(setOf("inicio"), faltasDeHorarios(ok.copy(inicio = "")).keys)
        assertEquals(setOf("fin"), faltasDeHorarios(ok.copy(fin = "2027-03-14T20:00")).keys)
        assertEquals(setOf("puertas"), faltasDeHorarios(ok.copy(puertas = "2027-03-14T20:01")).keys)
        assertEquals(setOf("cierraVenta"), faltasDeHorarios(ok.copy(cierraVenta = "2027-03-14T20:01")).keys)
        assertEquals(setOf("cierraVenta"), faltasDeHorarios(ok.copy(abreVenta = "2027-03-14T19:30")).keys)
        assertEquals(setOf("abreVenta"), faltasDeHorarios(ok.copy(abreVenta = "ayer")).keys)
    }

    // ── Políticas ──

    @Test fun `las politicas se abren con el tope en porcentaje y los limites en hora local`() {
        val p = politicasParaEditar(ev)
        assertEquals("120", p.reventaMaximaPct)
        assertEquals("2027-01-13T20:00", p.limiteDeReventa)
        assertEquals("", p.limiteDeReembolso)
        assertEquals("18", p.edadMinima)
        assertFalse(p.reembolsable)
        assertEquals("12.5", reventaComoPorcentaje(0.125))
        assertEquals("", reventaComoPorcentaje(null))
    }

    @Test fun `el cuerpo de politicas manda el bloque completo con null en lo vacio`() {
        val e = ev
        val o = cuerpoDePoliticas(e, politicasParaEditar(e).copy(reventaMaximaPct = "150", limiteDeReembolso = "2027-01-10T12:00", edadMinima = "", reembolsable = true))
        assertTrue(o.getBoolean("refundable"))
        val pol = o.getJSONObject("policies")
        assertEquals(1.5, pol.getDouble("resaleMaxPercent"), 0.0001)
        assertEquals("2027-01-10T18:00:00.000Z", pol.getString("refundDeadline"))
        assertTrue(pol.isNull("minAge"))
        assertTrue(pol.isNull("ticketFromAge"))
        assertEquals("2027-01-14T02:00:00.000Z", pol.getString("resaleDeadline"))
    }

    @Test fun `las condiciones de reembolso viajan solo si cambiaron y vacias se quitan`() {
        val con = ev.copy(politicas = ev.politicas.copy(condicionesDeReembolso = "Sin cambios."))
        val p = politicasParaEditar(con)
        assertEquals("Sin cambios.", p.condicionesDeReembolso)
        assertFalse(cuerpoDePoliticas(con, p).getJSONObject("policies").has("refundTerms"))
        assertTrue("lo guardado antes del límite no estorba", faltasDePoliticas(p, "Sin cambios.").isEmpty())
        val quitadas = cuerpoDePoliticas(con, p.copy(condicionesDeReembolso = "  ")).getJSONObject("policies")
        assertTrue(quitadas.has("refundTerms") && quitadas.isNull("refundTerms"))
        val nuevas = "Devolvemos tu boleto hasta 48 horas antes."
        assertEquals(nuevas, cuerpoDePoliticas(con, p.copy(condicionesDeReembolso = " $nuevas ")).getJSONObject("policies").getString("refundTerms"))
        assertEquals(setOf("condicionesDeReembolso"), faltasDePoliticas(p.copy(condicionesDeReembolso = "Muy corto")).keys)
        assertEquals(setOf("condicionesDeReembolso"), faltasDePoliticas(p.copy(condicionesDeReembolso = "x".repeat(1501))).keys)
        assertTrue(faltasDePoliticas(p.copy(condicionesDeReembolso = "x".repeat(20))).isEmpty())
    }

    @Test fun `las condiciones se leen de donde las guarda el servidor`() {
        val e = parseEventoEditable("""{"event":{"id":"e1","metadata":{"cancellationPolicy":"No hay reembolsos."}}}""")
        assertEquals("No hay reembolsos.", e.politicas.condicionesDeReembolso)
        val o = org.json.JSONObject("""{"id":"e1","title":"Noche","policies":{"refundTerms":" Hasta 48 horas antes. "}}""")
        assertEquals("Hasta 48 horas antes.", parseCatalogEvent(o).condicionesDeReembolso)
        o.getJSONObject("policies").put("refundTerms", org.json.JSONObject.NULL)
        assertEquals(null, parseCatalogEvent(o).condicionesDeReembolso)
    }

    @Test fun `las faltas de politicas`() {
        val p = politicasParaEditar(ev)
        assertTrue(faltasDePoliticas(p).isEmpty())
        assertEquals(setOf("reventa"), faltasDePoliticas(p.copy(reventaMaximaPct = "0.5")).keys)
        assertEquals(setOf("reventa"), faltasDePoliticas(p.copy(reventaMaximaPct = "501")).keys)
        assertTrue(faltasDePoliticas(p.copy(reventaMaximaPct = "120,5")).isEmpty())
        assertEquals(setOf("edadMinima", "boletoDesdeEdad"), faltasDePoliticas(p.copy(edadMinima = "100", boletoDesdeEdad = "-1")).keys)
        assertEquals(setOf("limiteDeReembolso"), faltasDePoliticas(p.copy(limiteDeReembolso = "pronto")).keys)
    }

    // ── Zonas ──

    @Test fun `una zona manda solo lo que cambio`() {
        val z = ev.zonas[0]
        val sin = ZonaParaGuardar(z.nombre, "2100", true)
        assertEquals(0, cuerpoDeZona(z, sin).length())
        assertTrue(cambiosDeZona(z, sin).isEmpty())
        val o = cuerpoDeZona(z, ZonaParaGuardar(" VIP Derecha ", "2,300.50".replace(",", ""), false))
        assertEquals(setOf("name", "basePrice", "isAvailable"), o.keys().asSequence().toSet())
        assertEquals(2300.5, o.getDouble("basePrice"), 0.0)
        assertFalse(o.getBoolean("isAvailable"))
    }

    @Test fun `los cambios de zona se dicen en palabras`() {
        val z = ev.zonas[0]
        val c = cambiosDeZona(z, ZonaParaGuardar(z.nombre, "2300", false))
        assertEquals(2, c.size)
        assertEquals("Precio de Luneta VIP Derecha: \$2,100 → \$2,300", c[0])
        assertTrue(c[1].contains("se pausa la venta"))
        assertTrue(cambiosDeZona(ev.zonas[1], ZonaParaGuardar("General", "790", true))[0].contains("vuelve a la venta"))
    }

    @Test fun `una zona sin nombre o con precio cero no se guarda`() {
        assertNull(faltaDeZona(ZonaParaGuardar("VIP", "100", true)))
        assertEquals("Ponle nombre a la zona.", faltaDeZona(ZonaParaGuardar("  ", "100", true)))
        assertEquals("Escribe un precio mayor que cero.", faltaDeZona(ZonaParaGuardar("VIP", "0", true)))
        assertEquals("Escribe un precio mayor que cero.", faltaDeZona(ZonaParaGuardar("VIP", "mil", true)))
    }

    // ── Fases ──

    private val fasesJson = """
        {"eventId":"e1","phases":[{"id":"f1","name":"Preventa Banamex","kind":"PRESALE","code":"BANAMEX","startsAt":"2027-02-10T16:00:00.000Z","endsAt":"2027-02-12T05:59:00.000Z",
          "status":"SCHEDULED","discountPercent":10,"maxPerOrder":4,"notes":null}],
         "window":{"allowed":true,"reason":"OPEN_NO_WINDOW","message":"El evento no tiene venta programada."}}
    """.trimIndent()

    @Test fun `las fases se leen con su ventana`() {
        val f = parseFases(fasesJson)
        assertEquals(1, f.fases.size)
        assertEquals("PRESALE", f.fases[0].tipo)
        assertEquals("BANAMEX", f.fases[0].codigo)
        assertEquals(10.0, f.fases[0].descuento!!, 0.0)
        assertEquals(4, f.fases[0].maximoPorOrden)
        assertEquals("", f.fases[0].notas)
        assertTrue(f.ventana!!.permitida)
        assertEquals("Preventa", etiquetaDeTipoDeFase("PRESALE"))
        assertEquals("Puerta", etiquetaDeTipoDeFase("DOOR"))
        assertEquals("Programada", etiquetaDeEstadoDeFase("SCHEDULED"))
        assertEquals(0, parseFases("""{"phases":[]}""").fases.size)
    }

    @Test fun `una fase se abre en hora local y se manda en UTC`() {
        val g = faseParaEditar(parseFases(fasesJson).fases[0], "America/Mexico_City")
        assertEquals("2027-02-10T10:00", g.abre)
        assertEquals("2027-02-11T23:59", g.cierra)
        assertEquals("10", g.descuentoPct)
        val o = cuerpoDeFase(g.copy(codigo = "", notas = " "), "America/Mexico_City")
        assertEquals("2027-02-10T16:00:00.000Z", o.getString("startsAt"))
        assertEquals("2027-02-12T05:59:00.000Z", o.getString("endsAt"))
        assertTrue(o.isNull("code"))
        assertTrue(o.isNull("notes"))
        assertEquals(10.0, o.getDouble("discountPercent"), 0.0)
        assertEquals(4, o.getInt("maxPerOrder"))
    }

    @Test fun `las faltas de una fase`() {
        val ok = FaseParaGuardar("Preventa", "PRESALE", "", "2027-02-10T10:00", "2027-02-11T23:59", "10", "4", "")
        val inicio = "2027-03-14T20:00"
        assertTrue(faltasDeFase(ok, inicio).isEmpty())
        assertEquals(setOf("nombre"), faltasDeFase(ok.copy(nombre = " "), inicio).keys)
        assertEquals(setOf("abre", "cierra"), faltasDeFase(ok.copy(abre = "", cierra = ""), inicio).keys)
        assertEquals(setOf("cierra"), faltasDeFase(ok.copy(cierra = "2027-02-10T10:00"), inicio).keys)
        assertEquals(setOf("cierra"), faltasDeFase(ok.copy(cierra = "2027-03-14T21:00"), inicio).keys)
        // La fase «Puerta» sí puede cerrar después de que empiece.
        assertTrue(faltasDeFase(ok.copy(tipo = "DOOR", abre = "2027-03-14T18:00", cierra = "2027-03-14T23:00"), inicio).isEmpty())
        assertEquals(setOf("descuento"), faltasDeFase(ok.copy(descuentoPct = "101"), inicio).keys)
        assertEquals(setOf("maximo"), faltasDeFase(ok.copy(maximoPorOrden = "0"), inicio).keys)
    }

    // ── Publicar ──

    private val validacionJson = """
        {"eventId":"e1","ready":false,"progress":{"total":10,"passed":5,"warnings":3,"blockers":2},"checks":[
          {"id":"venue","label":"Recinto","status":"ok","message":"Recinto: Auditorio Citibanamex."},
          {"id":"map","label":"Mapa","status":"warning","message":"8,000 asientos · 1 aviso(s) de geometría.","detail":"El layout del venue aún no está publicado."},
          {"id":"sales_window","label":"Ventana de venta","status":"blocker","message":"Falta la ventana de venta (apertura y cierre).","detail":"Indica cuándo abre y cierra la venta.","action":{"id":"edit_sales","label":"Completar ventana de venta"}},
          {"id":"channels","label":"Canales de venta","status":"blocker","message":"Canales no configurados.","detail":"Asigna el 100% entre web, taquilla y API."},
          {"id":"capacity","label":"Cupo","status":"ok","message":"Cupo = aforo del mapa (8,000)."}],
         "validatedAt":"2026-12-20T09:55:30.901Z"}
    """.trimIndent()

    @Test fun `la lista de publicacion pone primero lo que bloquea`() {
        val l = parseListaDePublicacion(validacionJson)
        assertFalse(l.listo)
        assertEquals(2, l.bloqueos)
        assertEquals(3, l.avisos)
        assertEquals(5, l.puntos.size)
        assertEquals(listOf("sales_window", "channels", "map", "venue", "capacity"), l.ordenados.map { it.id })
        assertEquals("Faltan 2 cosas para publicar", l.resumen)
        assertEquals("edit_sales", l.puntos[2].accion?.id)
        assertNull(l.puntos[3].accion)
    }

    @Test fun `el resumen cambia con un bloqueo, con avisos y con todo listo`() {
        val uno = ListaDePublicacion(false, 3, 2, 0, 1, emptyList())
        assertEquals("Falta 1 cosa para publicar", uno.resumen)
        assertEquals("Listo para publicar · 1 aviso", ListaDePublicacion(true, 3, 2, 1, 0, emptyList()).resumen)
        assertEquals("Listo para publicar · 2 avisos", ListaDePublicacion(true, 3, 1, 2, 0, emptyList()).resumen)
        assertEquals("Todo listo para publicar", ListaDePublicacion(true, 3, 3, 0, 0, emptyList()).resumen)
    }

    @Test fun `cada punto de la lista dice que pantalla lo arregla`() {
        val l = parseListaDePublicacion(validacionJson)
        val arreglos = l.puntos.associate { it.id to arregloDelPunto(it) }
        assertEquals(ArregloDePublicacion.HORARIOS, arreglos["sales_window"])
        assertEquals(ArregloDePublicacion.CANALES, arreglos["channels"])
        assertEquals(ArregloDePublicacion.DATOS, arreglos["venue"])
        assertEquals(ArregloDePublicacion.MAPA, arreglos["map"])
        assertEquals(ArregloDePublicacion.NINGUNO, arreglos["capacity"])
        val sync = PuntoDePublicacion("capacity", "Cupo", "blocker", "", "", AccionDePublicacion("sync_capacity", "Igualar"))
        assertEquals(ArregloDePublicacion.IGUALAR_AFORO, arregloDelPunto(sync))
        assertEquals(ArregloDePublicacion.POSTER, arregloDelPunto(PuntoDePublicacion("images", "Imagen", "blocker", "", "", AccionDePublicacion("edit_image", "Agregar imagen"))))
        assertEquals(ArregloDePublicacion.ZONAS, arregloDelPunto(PuntoDePublicacion("offers", "Zonas", "blocker", "", "", null)))
    }

    @Test fun `un rechazo al publicar trae los bloqueos y un cuerpo roto no truena`() {
        val cuerpo = """{"message":"El evento no cumple los requisitos para publicar.","blockers":[{"id":"channels","message":"Canales no configurados.","action":null},{"id":"sales_window","message":"Falta la ventana de venta."}]}"""
        assertEquals(listOf("Canales no configurados.", "Falta la ventana de venta."), bloqueosDeUnRechazo(cuerpo))
        assertTrue(bloqueosDeUnRechazo(null).isEmpty())
        assertTrue(bloqueosDeUnRechazo("no es json").isEmpty())
        assertTrue(bloqueosDeUnRechazo("""{"message":"x"}""").isEmpty())
    }

    @Test fun `lo publicado cuenta butacas y secciones`() {
        val p = parseEventoPublicado("""{"totalSeats":8000,"sections":12}""")
        assertEquals(8000, p.butacas)
        assertEquals(12, p.secciones)
        assertEquals(0, parseEventoPublicado("").butacas)
    }

    // ── Canales ──

    @Test fun `los canales tienen que sumar cien y el cuerpo apaga los que estan en cero`() {
        assertTrue(CanalesDeVenta(70, 30, 0).suma100)
        assertFalse(CanalesDeVenta(70, 20, 0).suma100)
        assertEquals("Web y app 70 % · Taquilla 30 %", CanalesDeVenta(70, 30, 0).texto)
        val o = cuerpoDeCanales(CanalesDeVenta(60, 30, 10))
        assertEquals(60, o.getJSONObject("web").getInt("allocation"))
        assertTrue(o.getJSONObject("api").getBoolean("enabled"))
        assertFalse(cuerpoDeCanales(CanalesDeVenta(100, 0, 0)).getJSONObject("taquilla").getBoolean("enabled"))
        assertTrue(REPARTOS_DE_CANALES.all { it.second.suma100 })
    }

    @Test fun `sin reparto guardado los canales son null`() {
        assertNull(parseEventoEditable("""{"event":{"id":"x","metadata":{}}}""").canales)
        assertNull(parseEventoEditable("""{"event":{"id":"x"}}""").canales)
    }

    // ── Duplicar ──

    @Test fun `duplicar pide una fecha futura y el titulo opcional con tres letras`() {
        val ahora = "2026-12-20T12:00"
        assertNull(faltaDeDuplicado("2027-05-01T20:00", "", ahora))
        assertNull(faltaDeDuplicado("2027-05-01T20:00", "Gira (copia)", ahora))
        assertEquals("Elige el día y la hora de la copia.", faltaDeDuplicado("", "", ahora))
        assertEquals("La copia no puede ser en una fecha que ya pasó.", faltaDeDuplicado("2026-12-01T20:00", "", ahora))
        assertEquals("El título necesita al menos 3 letras.", faltaDeDuplicado("2027-05-01T20:00", "ab", ahora))
    }

    @Test fun `el cuerpo de duplicar viaja en UTC y sin titulo no lo manda`() {
        val o = cuerpoDeDuplicado("2027-05-01T20:00", "Gira (copia)", "America/Mexico_City")
        assertEquals("2027-05-02T02:00:00.000Z", o.getString("startDate"))
        assertEquals("Gira (copia)", o.getString("title"))
        assertFalse(cuerpoDeDuplicado("2027-05-01T20:00", " ", "America/Mexico_City").has("title"))
        assertEquals("Gira (copia)", tituloDeCopia("Gira"))
        assertEquals("Gira (copia)", tituloDeCopia("Gira (copia)"))
        assertEquals("nuevo", parseIdDeRespuesta("""{"id":"nuevo","title":"x"}"""))
    }

    // ── Cancelar ──

    @Test fun `la proyeccion lee dinero que llega como texto o como numero`() {
        val p = parseProyeccionDeCancelacion("""{"dryRun":true,"eventId":"e1","eventTitle":"Gran noche","ordersAffected":12,"refundableTotal":"15800.50","compensationTotal":"3160.10","grandTotal":"18960.60","compensationRate":0.2}""")
        assertEquals("Gran noche", p.titulo)
        assertEquals(12, p.ordenes)
        assertEquals(15800.5, p.aDevolver, 0.0)
        assertEquals(3160.1, p.bonificacion, 0.0)
        assertEquals(18960.6, p.total, 0.0)
        assertEquals(0.2, p.tasaDeBonificacion, 0.0)
        assertEquals(100.0, parseProyeccionDeCancelacion("""{"refundableTotal":100}""").aDevolver, 0.0)
    }

    @Test fun `el resultado de cancelar dice cuantas se devolvieron y cuales fallaron`() {
        val r = parseResultadoDeCancelacion("""{"dryRun":false,"eventTitle":"Gran noche","ordersAffected":12,"ordersRefunded":11,"refundedTotal":"15000","compensationTotal":"3000","failed":[{"publicId":"BT-1","error":"Pasarela no respondió"}]}""")
        assertEquals(12, r.ordenes)
        assertEquals(11, r.reembolsadas)
        assertEquals(15000.0, r.devuelto, 0.0)
        assertEquals(listOf("BT-1: Pasarela no respondió"), r.fallidas)
    }

    @Test fun `proyectar manda dryRun true y cancelar de verdad manda dryRun false`() {
        val p = cuerpoDeCancelacion(" Cambio de recinto por obras ", true, "", dryRun = true)
        assertTrue(p.getBoolean("dryRun"))
        assertTrue(p.getBoolean("attributable"))
        assertEquals("Cambio de recinto por obras", p.getString("reason"))
        assertFalse(p.has("justification"))
        val c = cuerpoDeCancelacion("Aviso de Protección Civil", false, " Aviso 16 de agosto ", dryRun = false)
        assertFalse(c.getBoolean("dryRun"))
        assertFalse(c.getBoolean("attributable"))
        assertEquals("Aviso 16 de agosto", c.getString("justification"))
    }

    @Test fun `antes de calcular el impacto hay que contar el motivo y elegir de quien es la causa`() {
        assertEquals(null, faltaParaProyectarCancelacion("Cambio de recinto", true, ""))
        assertTrue(faltaParaProyectarCancelacion("corto", true, "")!!.contains("10 letras"))
        assertTrue(faltaParaProyectarCancelacion("Cambio de recinto", null, "")!!.contains("Elige"))
        assertTrue(faltaParaProyectarCancelacion("Cambio de recinto", false, "poco")!!.contains("causa ajena"))
        assertNull(faltaParaProyectarCancelacion("Cambio de recinto", false, "Aviso de Protección Civil"))
    }

    @Test fun `confirmar el nombre no distingue mayusculas, acentos ni espacios de mas`() {
        assertTrue(confirmaElNombre("gran noche", "Gran Noche"))
        assertTrue(confirmaElNombre("  GRAN   noche ", "Gran Noche"))
        assertTrue(confirmaElNombre("Los Angeles Azules", "Los Ángeles Azules"))
        assertFalse(confirmaElNombre("Gran", "Gran Noche"))
        assertFalse(confirmaElNombre("", ""))
    }

    // ── Artistas ──

    @Test fun `los artistas del evento se leen en el orden del cartel`() {
        val l = parseArtistasDelEvento("""[{"artistId":"a2","role":"SUPPORT","sortOrder":1,"artist":{"id":"a2","name":"Abridor","image":null}},{"artistId":"a1","role":"HEADLINER","sortOrder":0,"artist":{"id":"a1","name":"Estelar","image":"/x.jpg"}}]""")
        assertEquals(listOf("a1", "a2"), l.map { it.artistaId })
        assertEquals("Estelar", etiquetaDePapel(l[0].papel))
        assertEquals("Abridor", etiquetaDePapel(l[1].papel))
        assertEquals("/x.jpg", l[0].imagen)
        assertNull(l[1].imagen)
    }

    @Test fun `agregar y mover artistas respeta el limite, los repetidos y el primero estelar`() {
        val a = ArtistaDeCatalogo("a1", "Uno", null, "")
        val b = ArtistaDeCatalogo("a2", "Dos", null, "")
        var l = conArtista(emptyList(), a)
        assertEquals("HEADLINER", l[0].papel)
        l = conArtista(l, b)
        assertEquals("SUPPORT", l[1].papel)
        assertEquals(2, conArtista(l, a).size)
        assertEquals(listOf("a2", "a1"), moverArtista(l, 0, 1).map { it.artistaId })
        assertEquals(listOf("a1", "a2"), moverArtista(l, 0, -1).map { it.artistaId })
        assertEquals(l, moverArtista(l, 1, 1))
        val lleno = List(MAXIMO_DE_ARTISTAS) { ArtistaDelEvento("x$it", "n", null, "SUPPORT") }
        assertEquals(MAXIMO_DE_ARTISTAS, conArtista(lleno, a).size)
        val cuerpo = cuerpoDeArtistas(l)
        assertEquals("a1", cuerpo.getJSONArray("artists").getJSONObject(0).getString("artistId"))
        assertEquals("HEADLINER", cuerpo.getJSONArray("artists").getJSONObject(0).getString("role"))
    }

    @Test fun `el catalogo de artistas se lee con su genero`() {
        val c = parseArtistas("""[{"id":"a1","name":"Uno","image":"/u.jpg","genre":"Rock"},{"name":"sin id"}]""")
        assertEquals(1, c.size)
        assertEquals("Rock", c[0].genero)
    }

    // ── Tipos de comprador ──

    @Test fun `un tipo de comprador se lee con lo vendido`() {
        val t = parseTiposDeComprador("""[{"id":"t1","name":"INAPAM","discountPercent":50,"offerIds":["o1"],"maxPerOrder":2,"requiresGeneral":true,"doorNote":"Credencial","isActive":true,"soldTickets":7,"hasOrders":true}]""")[0]
        assertEquals("INAPAM", t.nombre)
        assertEquals(50, t.descuento)
        assertEquals(listOf("o1"), t.zonas)
        assertEquals(2, t.maximoPorCompra)
        assertTrue(t.soloConGeneral)
        assertEquals("Credencial", t.notaDePuerta)
        assertEquals(7, t.vendidos)
        assertTrue(t.tieneOrdenes)
    }

    @Test fun `el cuerpo del tipo manda null en lo vacio y las zonas como lista`() {
        val o = cuerpoDeTipo(TipoParaGuardar(" Niño ", "30", listOf("o1", "o2"), "", false, "", true))
        assertEquals("Niño", o.getString("name"))
        assertEquals(30, o.getInt("discountPercent"))
        assertEquals(2, o.getJSONArray("offerIds").length())
        assertTrue(o.isNull("maxPerOrder"))
        assertTrue(o.isNull("doorNote"))
        assertTrue(o.getBoolean("isActive"))
    }

    @Test fun `las faltas de un tipo de comprador`() {
        val ok = TipoParaGuardar("Niño", "30", emptyList(), "", false, "", true)
        assertTrue(faltasDeTipo(ok).isEmpty())
        assertEquals(setOf("nombre"), faltasDeTipo(ok.copy(nombre = "N")).keys)
        assertEquals(setOf("descuento"), faltasDeTipo(ok.copy(descuentoPct = "0")).keys)
        assertEquals(setOf("descuento"), faltasDeTipo(ok.copy(descuentoPct = "101")).keys)
        assertEquals(setOf("descuento"), faltasDeTipo(ok.copy(descuentoPct = "12.5")).keys)
        assertEquals(setOf("maximo"), faltasDeTipo(ok.copy(maximoPorCompra = "51")).keys)
        assertEquals(setOf("nota"), faltasDeTipo(ok.copy(notaDePuerta = "x".repeat(121))).keys)
    }

    @Test fun `un tipo se abre para editar con sus datos`() {
        val t = TipoDeComprador("t1", "Niño", 30, listOf("o1"), 4, false, "Con adulto", false, 0, false)
        val g = tipoParaEditar(t)
        assertEquals("30", g.descuentoPct)
        assertEquals("4", g.maximoPorCompra)
        assertFalse(g.activo)
    }

    // ── Números ──

    @Test fun `los numeros se leen con coma o punto y se escriben sin ceros de mas`() {
        assertEquals(12.5, FormatoNumero.leer("12,5")!!, 0.0)
        assertEquals(12.5, FormatoNumero.leer(" 12.5 ")!!, 0.0)
        assertNull(FormatoNumero.leer("doce"))
        assertNull(FormatoNumero.leer(""))
        assertEquals("120", FormatoNumero.sinCerosDeMas(120.0))
        assertEquals("12.5", FormatoNumero.sinCerosDeMas(12.5))
    }
}
