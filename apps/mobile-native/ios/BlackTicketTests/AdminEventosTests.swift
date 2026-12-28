import XCTest

@testable import BlackTicket

// M-EVENTOS (iOS): lo que decide la lógica de crear, editar, publicar, duplicar y cancelar eventos. Mismas reglas y textos que
// Android (`AdminEventosEdicionTest`), para que las dos apps digan lo mismo.

private func datos(_ json: String) -> Data { Data(json.utf8) }

// MARK: Fechas locales

final class AdminEvFechaTests: XCTestCase {

    func testSoloSeAceptanFechasQueExisten() {
        XCTAssertTrue(AdminEvFecha.esValida("2027-03-14T20:00"))
        XCTAssertTrue(AdminEvFecha.esValida(" 2028-02-29T00:00 "))
        XCTAssertFalse(AdminEvFecha.esValida("2027-02-29T10:00"))
        XCTAssertFalse(AdminEvFecha.esValida("2027-13-01T10:00"))
        XCTAssertFalse(AdminEvFecha.esValida("2027-03-14T24:00"))
        XCTAssertFalse(AdminEvFecha.esValida("2027-03-14 20:00"))
        XCTAssertFalse(AdminEvFecha.esValida("2027-03-14T2:00"))
        XCTAssertFalse(AdminEvFecha.esValida("2027-03-1+T20:00"))
        XCTAssertFalse(AdminEvFecha.esValida(nil))
        XCTAssertFalse(AdminEvFecha.esValida(""))
    }

    func testLasEtiquetasDicenDiaMesYHora() {
        XCTAssertEqual(AdminEvFecha.etiqueta("2027-03-14T20:00"), "dom 14 mar 2027 · 20:00")
        XCTAssertEqual(AdminEvFecha.etiquetaDelDia("2027-03-14T20:00"), "dom 14 mar")
        XCTAssertEqual(AdminEvFecha.etiquetaDeLaHora("2027-03-14T00:05"), "00:05")
        XCTAssertEqual(AdminEvFecha.etiquetaDeLaHora("2027-03-14T12:00"), "12:00")
        XCTAssertEqual(AdminEvFecha.etiqueta("basura"), "")
    }

    func testSumarMinutosYDiasCruzanMesYAnio() {
        XCTAssertEqual(AdminEvFecha.sumarMinutos("2026-12-31T23:30", 45), "2027-01-01T00:15")
        XCTAssertEqual(AdminEvFecha.sumarDias("2027-02-27T20:00", 2), "2027-03-01T20:00")
        XCTAssertEqual(AdminEvFecha.sumarMinutos("2027-03-14T00:10", -20), "2027-03-13T23:50")
        XCTAssertNil(AdminEvFecha.sumarMinutos("nada", 5))
    }

    func testMexicoNoTieneHorarioDeVeranoYTijuanaSi() {
        // México (UTC−6 todo el año): 8 p. m. del 14 de marzo = 02:00 UTC del 15.
        XCTAssertEqual(AdminEvFecha.aIsoUtc("2027-03-14T20:00", zonaId: "America/Mexico_City"), "2027-03-15T02:00:00.000Z")
        XCTAssertEqual(AdminEvFecha.deIsoUtc("2027-03-15T02:00:00.000Z", zonaId: "America/Mexico_City"), "2027-03-14T20:00")
        // Tijuana ya cambió al horario de verano ese día (UTC−7).
        XCTAssertEqual(AdminEvFecha.aIsoUtc("2027-03-14T20:00", zonaId: "America/Tijuana"), "2027-03-15T03:00:00.000Z")
        XCTAssertEqual(AdminEvFecha.deIsoUtc("2027-03-15T03:00:00.000Z", zonaId: "America/Tijuana"), "2027-03-14T20:00")
    }

    func testUnaZonaMalEscritaCaeEnLaDeCiudadDeMexico() {
        XCTAssertEqual(AdminEvFecha.aIsoUtc("2027-03-14T20:00", zonaId: "Mars/Olympus"), "2027-03-15T02:00:00.000Z")
        XCTAssertEqual(AdminEvFecha.aIsoUtc("2027-03-14T20:00", zonaId: nil), "2027-03-15T02:00:00.000Z")
        XCTAssertNil(AdminEvFecha.aIsoUtc("no es fecha", zonaId: nil))
        XCTAssertNil(AdminEvFecha.deIsoUtc("tampoco", zonaId: nil))
    }

    func testElInstanteSeLeeConYSinFraccion() {
        XCTAssertNotNil(AdminEvFecha.instante("2027-03-15T02:00:00.000Z"))
        XCTAssertNotNil(AdminEvFecha.instante("2027-03-15T02:00:00Z"))
        XCTAssertNil(AdminEvFecha.instante("ayer"))
        XCTAssertNil(AdminEvFecha.instante(nil))
    }

    func testLaFechaSugeridaEsDentroDeTreintaDiasALasOchoDeLaNoche() {
        // 2026-12-20 12:00 UTC = 06:00 en México → sugerida 2027-01-19 a las 20:00.
        let ahora = Date(timeIntervalSince1970: 1_797_768_000)  // 2026-12-20T12:00:00Z
        XCTAssertEqual(AdminEvFecha.ahoraEn(ahora, zonaId: "America/Mexico_City"), "2026-12-20T06:00")
        XCTAssertEqual(AdminEvFecha.sugerida(ahora: ahora, zonaId: "America/Mexico_City"), "2027-01-19T20:00")
    }

    func testElSelectorDeFechaVaYVieneSinPerderLaHora() throws {
        let fecha = try XCTUnwrap(AdminEvFecha.aFecha("2027-03-14T20:00", zonaId: "America/Tijuana"))
        XCTAssertEqual(AdminEvFecha.deFecha(fecha, zonaId: "America/Tijuana"), "2027-03-14T20:00")
        XCTAssertNil(AdminEvFecha.aFecha("", zonaId: nil))
    }
}

// MARK: Recintos y borrador

final class AdminEvBorradorTests: XCTestCase {

    private let recintoJSON = """
    [{"id":"v1","name":"Auditorio Norte","city":"Monterrey","totalCapacity":8000,"timezone":"America/Monterrey",
      "layouts":[{"publishStatus":"PUBLISHED","_count":{"sections":12}},{"publishStatus":"DRAFT","_count":{"sections":3}}]},
     {"id":"v2","name":"Foro Sin Mapa","totalCapacity":"500"},
     {"name":"Sin id"}]
    """

    func testLosRecintosSeLeenConSuMapaYSuZona() {
        let r = AdminEvRecinto.lista(datos(recintoJSON))
        XCTAssertEqual(r.count, 2)
        XCTAssertEqual(r[0].secciones, 12)
        XCTAssertEqual(r[0].estadoDelMapa, "PUBLISHED")
        XCTAssertEqual(r[0].zonaHoraria, "America/Monterrey")
        XCTAssertEqual(r[0].subtitulo, "Monterrey · 8,000 lugares")
        XCTAssertEqual(r[0].textoDelMapa, "Mapa de 12 secciones")
        XCTAssertEqual(r[1].aforo, 500)
        XCTAssertFalse(r[1].tieneMapa)
        XCTAssertEqual(r[1].textoDelMapa, "Sin mapa")
        XCTAssertEqual(r[1].zonaHoraria, AdminEvFecha.zonaPorOmision)
    }

    func testLosRecintosAceptanElCuerpoEnvuelto() {
        XCTAssertEqual(AdminEvRecinto.lista(datos("{\"data\":[{\"id\":\"v9\",\"name\":\"X\"}]}")).count, 1)
        XCTAssertTrue(AdminEvRecinto.lista(datos("basura")).isEmpty)
    }

    private let borradorJSON = """
    {"title":" Gala de Invierno ","description":"Una noche.","summary":"Resumen","category":"FESTIVAL","genre":"Pop",
     "tags":["pop","gala"],"artists":["Ana","Beto"],"startDate":"2027-03-14T20:00","doorsAt":"2027-03-14T19:00",
     "venueText":"Auditorio","city":"Monterrey","venueId":"v1",
     "zones":[{"name":"VIP","price":1800,"capacity":200},{"name":"General","price":"600","capacity":0}],
     "minAge":18,"durationMinutes":150,"color":"#112233",
     "extraDates":[{"startDate":"2027-03-15T20:00","venueId":"v1"}],
     "salesPhases":[{"name":"Preventa","kind":"PRESALE","startsAt":"2027-02-01T10:00","endsAt":"2027-02-10T23:59"}],
     "priceNote":"IVA incluido","source":"ia",
     "evidence":{"title":{"from":"cartel","quote":"Gala"},"city":{"from":"falta","quote":""}},
     "warnings":["No se leyó la hora de cierre."]}
    """

    func testElBorradorDeLaIASeLeeCompletoConSusOrigenes() throws {
        let b = try XCTUnwrap(AdminEvBorrador.desde(datos(borradorJSON)))
        XCTAssertEqual(b.titulo, "Gala de Invierno")
        XCTAssertEqual(b.categoria, "FESTIVAL")
        XCTAssertEqual(b.artistas, ["Ana", "Beto"])
        XCTAssertEqual(b.zonas.count, 2)
        XCTAssertEqual(b.zonas[0].cupo, 200)
        XCTAssertEqual(b.zonas[1].precio, 600, accuracy: 0.001)
        XCTAssertNil(b.zonas[1].cupo)  // un cupo de 0 es «sin cupo»
        XCTAssertEqual(b.edadMinima, 18)
        XCTAssertEqual(b.duracionMin, 150)
        XCTAssertEqual(b.funciones.count, 1)
        XCTAssertEqual(b.fases.first?.tipo, "PRESALE")
        XCTAssertEqual(b.origen, "ia")
        XCTAssertEqual(b.evidencia["title"]?.etiqueta, "Del cartel")
        XCTAssertEqual(b.evidencia["city"]?.etiqueta, "No se encontró")
        XCTAssertEqual(b.avisos.count, 1)
        XCTAssertEqual(b.cupoTotal, 200)
        XCTAssertEqual(b.precioDesde ?? 0, 600, accuracy: 0.001)
    }

    func testUnBorradorSinNadaTomaLosValoresDeOmision() throws {
        let b = try XCTUnwrap(AdminEvBorrador.desde(datos("{}")))
        XCTAssertEqual(b.categoria, "MUSIC")
        XCTAssertEqual(b.origen, "reglas")
        XCTAssertNil(b.edadMinima)
        XCTAssertTrue(b.zonas.isEmpty)
        XCTAssertNil(AdminEvBorrador.desde(datos("no es json")))
    }

    func testElBorradorEnBlancoTraeFechaYUnaZonaGeneral() {
        let ahora = Date(timeIntervalSince1970: 1_797_768_000)
        let b = AdminEvBorrador.enBlanco(ahora: ahora, zonaId: "America/Mexico_City")
        XCTAssertEqual(b.inicio, "2027-01-19T20:00")
        XCTAssertEqual(b.zonas.map { $0.nombre }, ["General"])
    }

    func testElCuerpoDeCrearLlevaLasLlavesDelServidor() throws {
        let b = try XCTUnwrap(AdminEvBorrador.desde(datos(borradorJSON)))
        let c = AdminEvCuerpos.crear(b)
        XCTAssertEqual(c["title"] as? String, "Gala de Invierno")
        XCTAssertEqual(c["venueId"] as? String, "v1")
        XCTAssertEqual(c["source"] as? String, "ia")
        XCTAssertEqual(c["minAge"] as? Int, 18)
        let zonas = try XCTUnwrap(c["zones"] as? [[String: Any]])
        XCTAssertEqual(zonas.count, 2)
        XCTAssertEqual(zonas[0]["capacity"] as? Int, 200)
        XCTAssertTrue(zonas[1]["capacity"] is NSNull)
        XCTAssertNil(c["poster"])
        let conCartel = AdminEvCuerpos.crear(b, cartel: AdminEvImagen(datos: "AAA", tipo: "image/jpeg"))
        let poster = try XCTUnwrap(conCartel["poster"] as? [String: Any])
        XCTAssertEqual(poster["mediaType"] as? String, "image/jpeg")
        // Se puede mandar de verdad: es JSON válido.
        XCTAssertNoThrow(try JSONSerialization.data(withJSONObject: conCartel))
    }

    func testPedirElBorradorNecesitaTextoOCartel() {
        XCTAssertFalse(AdminEvCuerpos.sePuedePedirBorrador(texto: "   ", hayCartel: false))
        XCTAssertTrue(AdminEvCuerpos.sePuedePedirBorrador(texto: "Concierto el 14", hayCartel: false))
        XCTAssertTrue(AdminEvCuerpos.sePuedePedirBorrador(texto: "", hayCartel: true))
        let largo = String(repeating: "a", count: 7000)
        let cuerpo = AdminEvCuerpos.borradorIA(texto: largo, cartel: nil)
        XCTAssertEqual((cuerpo["text"] as? String)?.count, 6000)
        XCTAssertNil(cuerpo["image"])
    }

    func testElPosterLlevaSoloLoQueSeDa() {
        XCTAssertTrue(AdminEvCuerpos.poster().isEmpty)
        let foto = AdminEvImagen(datos: "B", tipo: "image/jpeg")
        XCTAssertNotNil(AdminEvCuerpos.poster(foto: foto)["photo"])
        XCTAssertNil(AdminEvCuerpos.poster(foto: foto)["poster"])
    }

    func testLaFotoSeReduceSinAgrandarNunca() {
        XCTAssertEqual(AdminEvImagenLogica.tamanoReducido(ancho: 4000, alto: 3000).ancho, 1600)
        XCTAssertEqual(AdminEvImagenLogica.tamanoReducido(ancho: 4000, alto: 3000).alto, 1200)
        XCTAssertEqual(AdminEvImagenLogica.tamanoReducido(ancho: 800, alto: 600).ancho, 800)
        XCTAssertEqual(AdminEvImagenLogica.tamanoReducido(ancho: 0, alto: 600).ancho, 0)
        XCTAssertEqual(AdminEvImagenLogica.calidadSiguiente(nil), 88)
        XCTAssertEqual(AdminEvImagenLogica.calidadSiguiente(88), 80)
        XCTAssertEqual(AdminEvImagenLogica.calidadSiguiente(48), 40)
        XCTAssertNil(AdminEvImagenLogica.calidadSiguiente(40))
    }
}

// MARK: Revisar antes de crear

final class AdminEvRevisionTests: XCTestCase {

    private let recintos: [AdminEvRecinto] = [
        AdminEvRecinto(id: "v1", nombre: "Auditorio", ciudad: "MTY", aforo: 1000, zonaHoraria: "America/Mexico_City", secciones: 0, estadoDelMapa: nil)
    ]
    private let ahora = "2026-12-20T06:00"

    private func bueno() -> AdminEvBorrador {
        var b = AdminEvBorrador()
        b.titulo = "Gala de Invierno"
        b.inicio = "2027-03-14T20:00"
        b.recintoId = "v1"
        b.zonas = [AdminEvZonaBorrador(nombre: "VIP", precio: 1000, cupo: 100)]
        return b
    }

    func testUnBorradorCompletoNoTieneFaltas() {
        XCTAssertTrue(AdminEvRevision.revisar(bueno(), recintos: recintos, ahoraLocal: ahora).isEmpty)
    }

    func testTituloFechaYRecintoSonObligatorios() {
        var b = AdminEvBorrador()
        b.titulo = "ab"
        let campos = AdminEvRevision.revisar(b, recintos: recintos, ahoraLocal: ahora).map { $0.campo }
        XCTAssertTrue(campos.contains(.titulo))
        XCTAssertTrue(campos.contains(.inicio))
        XCTAssertTrue(campos.contains(.recinto))
        XCTAssertTrue(campos.contains(.zonas))
    }

    func testLasFechasTienenQueTenerOrden() {
        var b = bueno()
        b.inicio = "2026-12-19T20:00"
        XCTAssertEqual(AdminEvRevision.revisar(b, recintos: recintos, ahoraLocal: ahora).first?.mensaje,
                       "El inicio ya pasó. Elige una fecha que no haya pasado.")
        b = bueno()
        b.fin = "2027-03-14T19:00"
        b.puertas = "2027-03-14T21:00"
        b.abreVenta = "2027-03-14T20:00"
        let mensajes = AdminEvRevision.revisar(b, recintos: recintos, ahoraLocal: ahora).map { $0.mensaje }
        XCTAssertTrue(mensajes.contains("El fin tiene que ser después del inicio."))
        XCTAssertTrue(mensajes.contains("Las puertas abren antes de que empiece, no después."))
        XCTAssertTrue(mensajes.contains("La venta tiene que abrir antes de que empiece el evento."))
    }

    func testCadaZonaNecesitaNombrePrecioCupoYNoRepetirse() {
        var b = bueno()
        b.zonas = [
            AdminEvZonaBorrador(nombre: " ", precio: 10, cupo: 10),
            AdminEvZonaBorrador(nombre: "A", precio: 0, cupo: 10),
            AdminEvZonaBorrador(nombre: "B", precio: 10, cupo: nil),
            AdminEvZonaBorrador(nombre: "C", precio: 10, cupo: 5),
            AdminEvZonaBorrador(nombre: "c", precio: 10, cupo: 5),
        ]
        let m = AdminEvRevision.revisar(b, recintos: recintos, ahoraLocal: ahora)
        XCTAssertEqual(m.map { $0.mensaje }, [
            "Ponle nombre a la zona 1.", "La zona «A» no tiene precio.", "La zona «B» no tiene cupo.", "La zona «c» está repetida.",
        ])
        XCTAssertEqual(m.map { $0.indice }, [0, 1, 2, 4])
    }

    func testElCupoNoPasaDelAforoDelRecinto() {
        var b = bueno()
        b.zonas = [AdminEvZonaBorrador(nombre: "VIP", precio: 10, cupo: 800), AdminEvZonaBorrador(nombre: "GEN", precio: 10, cupo: 300)]
        XCTAssertEqual(AdminEvRevision.revisar(b, recintos: recintos, ahoraLocal: ahora).first?.mensaje,
                       "El cupo de las zonas (1,100) supera el aforo de Auditorio (1,000).")
    }

    func testCadaFuncionTambienSeRevisa() {
        var b = bueno()
        b.funciones = [
            AdminEvFuncionBorrador(inicio: "", puertas: "", recintoTexto: "", ciudad: "", recintoId: "v1"),
            AdminEvFuncionBorrador(inicio: "2026-01-01T20:00", puertas: "", recintoTexto: "", ciudad: "", recintoId: "v1"),
            AdminEvFuncionBorrador(inicio: "2027-03-15T20:00", puertas: "2027-03-15T21:00", recintoTexto: "", ciudad: "", recintoId: "v1"),
            AdminEvFuncionBorrador(inicio: "2027-03-16T20:00", puertas: "", recintoTexto: "", ciudad: "", recintoId: "otro"),
        ]
        XCTAssertEqual(AdminEvRevision.revisar(b, recintos: recintos, ahoraLocal: ahora).map { $0.mensaje }, [
            "La función 2 no tiene día y hora.", "La función 3 ya pasó.",
            "Las puertas de la función 4 abren antes de que empiece.", "Elige el recinto de la función 5.",
        ])
    }

    func testElAforoSeRepartePorIgualYLaUltimaSeLlevaElResto() {
        let zonas = [
            AdminEvZonaBorrador(nombre: "A", precio: 1, cupo: 100),
            AdminEvZonaBorrador(nombre: "B", precio: 1, cupo: nil),
            AdminEvZonaBorrador(nombre: "C", precio: 1, cupo: nil),
        ]
        let r = AdminEvRevision.repartirAforo(zonas, aforo: 1001)
        XCTAssertEqual(r.map { $0.cupo }, [100, 450, 451])
        // Si no alcanza un lugar por zona, no se toca nada.
        XCTAssertEqual(AdminEvRevision.repartirAforo(zonas, aforo: 101).map { $0.cupo }, [100, nil, nil])
        XCTAssertEqual(AdminEvRevision.repartirAforo(zonas, aforo: 0).map { $0.cupo }, [100, nil, nil])
    }

    func testCadaFaltaSabeEnQuePasoSeArregla() {
        XCTAssertEqual(AdminEvRevision.pasoDeLaFalta(.titulo), 0)
        XCTAssertEqual(AdminEvRevision.pasoDeLaFalta(.recinto), 1)
        XCTAssertEqual(AdminEvRevision.pasoDeLaFalta(.funciones), 1)
        XCTAssertEqual(AdminEvRevision.pasoDeLaFalta(.zonas), 2)
    }

    func testSoloAdministracionCreaYElPromotorNoVeRecintos() {
        XCTAssertTrue(AdminEvPermisos.puedeAdministrarEventos(rol: "admin"))
        XCTAssertTrue(AdminEvPermisos.puedeAdministrarEventos(rol: "SUPER_ADMIN"))
        for rol in ["PROMOTER", "FINANCE", "MARKETING", "VENUE_MANAGER", "SUPPORT", "AUDITOR", nil] {
            XCTAssertFalse(AdminEvPermisos.puedeAdministrarEventos(rol: rol), "\(rol ?? "nil")")
        }
        XCTAssertTrue(AdminEvPermisos.puedeVerRecintos(rol: "VENUE_MANAGER"))
        XCTAssertTrue(AdminEvPermisos.puedeVerRecintos(rol: "ADMIN"))
        XCTAssertFalse(AdminEvPermisos.puedeVerRecintos(rol: "PROMOTER"))
        XCTAssertFalse(AdminEvPermisos.puedeVerRecintos(rol: nil))
    }

    func testLoQueContestaLaCreacionYElPoster() {
        let c = AdminEvCreado.desde(datos("{\"id\":\"e1\",\"title\":\"Gala\",\"ids\":[\"e1\",\"e2\"],\"seriesId\":\"s1\",\"notes\":[\"Sin arte\"]}"))
        XCTAssertEqual(c.ids, ["e1", "e2"])
        XCTAssertEqual(c.funciones, 2)
        XCTAssertEqual(c.serieId, "s1")
        XCTAssertEqual(c.avisos, ["Sin arte"])
        let solo = AdminEvCreado.desde(datos("{\"id\":\"e9\"}"))
        XCTAssertEqual(solo.ids, ["e9"])
        XCTAssertEqual(solo.funciones, 1)
        XCTAssertNil(solo.serieId)
        XCTAssertTrue(AdminEvResultadoPoster.desde(datos("{\"ok\":true}")).bien)
        XCTAssertFalse(AdminEvResultadoPoster.desde(datos("{\"ok\":false,\"notes\":[\"x\"]}")).bien)
        XCTAssertEqual(AdminEvResultadoPoster.desde(datos("{\"ok\":false,\"notes\":[\"x\"]}")).avisos, ["x"])
    }

    func testLasCategoriasSonLasOnceDelPanel() {
        XCTAssertEqual(AdminEvCategorias.todas.count, 11)
        XCTAssertEqual(AdminEvCategorias.etiqueta("standup"), "Stand-up")
        XCTAssertEqual(AdminEvCategorias.etiqueta(nil), "Otro")
        XCTAssertEqual(AdminEvCategorias.etiqueta("RARA"), "RARA")
    }
}

// MARK: Editar

final class AdminEvEdicionTests: XCTestCase {

    private let hubJSON = """
    {"event":{"id":"e1","title":"Gala","description":"Texto largo","image":"https://cdn.x/a.jpg","category":"MUSIC",
              "rating":"B","venueId":"v1","venue":{"id":"v1","name":"Auditorio"},"timezone":"America/Mexico_City",
              "status":"DRAFT","startsAt":"2027-03-15T02:00:00.000Z","endsAt":null,"doorsAt":"2027-03-15T01:00:00.000Z",
              "salesStartAt":"2027-02-01T16:00:00.000Z","totalCapacity":1000,"allowResale":true,"transferAllowed":false,
              "refundable":true,
              "metadata":{"capacityExplanation":"El mapa no incluye palcos","eventPolicies":{"resaleMaxPercent":1.2,
                "resaleDeadline":"2027-03-14T18:00:00.000Z","minAge":18},
                "channelAllocation":{"web":{"enabled":true,"allocation":70},"taquilla":{"enabled":true,"allocation":30},
                                     "api":{"enabled":false,"allocation":10}}},
              "offers":[{"id":"z1","name":"VIP","zone":"vip","basePrice":"1800.00","totalQuantity":200,
                         "remainingQuantity":150,"soldQuantity":50,"isAvailable":true}],
              "_count":{"orders":3}},
     "inventory":{"total":200,"sold":50,"held":2}}
    """

    private func evento() -> AdminEvEditable { AdminEvEditable.desde(datos(hubJSON)) }

    func testElEventoSeLeeConSusHorasEnLaZonaDelRecinto() {
        let e = evento()
        XCTAssertEqual(e.titulo, "Gala")
        XCTAssertEqual(e.imagen, "https://cdn.x/a.jpg")
        XCTAssertNil(e.portada)
        XCTAssertEqual(e.inicioLocal, "2027-03-14T20:00")
        XCTAssertEqual(e.puertasLocal, "2027-03-14T19:00")
        XCTAssertEqual(e.finLocal, "")
        XCTAssertEqual(e.abreVentaLocal, "2027-02-01T10:00")
        XCTAssertTrue(e.esBorrador)
        XCTAssertTrue(e.sePuedeEditar)
        XCTAssertTrue(e.tieneCompras)
        XCTAssertFalse(e.permiteTransferir)
        XCTAssertEqual(e.politicas.reventaMaxima ?? 0, 1.2, accuracy: 0.0001)
        XCTAssertEqual(e.politicas.edadMinima, 18)
        XCTAssertEqual(e.zonas.first?.precio ?? 0, 1800, accuracy: 0.001)
        XCTAssertEqual(e.zonas.first?.vendidos, 50)
        XCTAssertEqual(e.vendidos, 50)
        XCTAssertEqual(e.apartados, 2)
        XCTAssertEqual(e.canales, AdminEvCanales(web: 70, taquilla: 30, api: 0))
        XCTAssertEqual(e.explicacionDelAforo, "El mapa no incluye palcos")
    }

    func testUnEventoCanceladoOTerminadoYaNoSeEdita() {
        let c = AdminEvEditable.desde(datos("{\"event\":{\"id\":\"e1\",\"status\":\"CANCELLED\"}}"))
        XCTAssertFalse(c.sePuedeEditar)
        XCTAssertFalse(AdminEvEditable.desde(datos("{\"event\":{\"status\":\"COMPLETED\"}}")).sePuedeEditar)
        XCTAssertEqual(AdminEvEstados.etiqueta("LIVE"), "En vivo")
        XCTAssertEqual(AdminEvEstados.etiqueta(nil), "Sin estado")
    }

    func testGuardarDatosMandaSoloLoQueCambio() {
        let e = evento()
        var d = AdminEvEdicion.datosParaEditar(e)
        XCTAssertTrue(AdminEvEdicion.cuerpoDeDatos(actual: e, d).isEmpty)
        d.titulo = "  Gala 2027 "
        d.aforo = "900"
        d.clasificacion = ""
        let c = AdminEvEdicion.cuerpoDeDatos(actual: e, d)
        XCTAssertEqual(c["title"] as? String, "Gala 2027")
        XCTAssertEqual(c["totalCapacity"] as? Int, 900)
        XCTAssertTrue(c["rating"] is NSNull)
        XCTAssertNil(c["venueId"])
        XCTAssertNil(c["description"])
    }

    func testLasFaltasDeDatos() {
        var d = AdminEvEdicion.datosParaEditar(evento())
        XCTAssertTrue(AdminEvEdicion.faltasDeDatos(d).isEmpty)
        d.titulo = "ab"
        d.recintoId = ""
        d.aforo = "0"
        d.explicacionDelAforo = "corta"
        let f = AdminEvEdicion.faltasDeDatos(d)
        XCTAssertEqual(Set(f.keys), ["titulo", "recinto", "aforo", "explicacion"])
    }

    func testLosHorariosSeGuardanEnUTCConLaZonaDelRecinto() {
        let e = evento()
        var h = AdminEvEdicion.horariosParaEditar(e)
        XCTAssertTrue(AdminEvEdicion.cuerpoDeHorarios(actual: e, h).isEmpty)
        h.inicio = "2027-03-14T21:00"
        h.fin = "2027-03-14T23:30"
        h.puertas = ""
        let c = AdminEvEdicion.cuerpoDeHorarios(actual: e, h)
        XCTAssertEqual(c["startDate"] as? String, "2027-03-15T03:00:00.000Z")
        XCTAssertEqual(c["endDate"] as? String, "2027-03-15T05:30:00.000Z")
        XCTAssertTrue(c["doorsAt"] is NSNull)
        XCTAssertNil(c["salesStartAt"])
    }

    func testLasFaltasDeHorarios() {
        var h = AdminEvHorariosParaGuardar(inicio: "", fin: "", puertas: "", abreVenta: "", cierraVenta: "")
        XCTAssertEqual(AdminEvEdicion.faltasDeHorarios(h)["inicio"], "Indica el día y la hora de inicio.")
        h.inicio = "2027-03-14T20:00"
        h.fin = "2027-03-14T19:00"
        h.puertas = "2027-03-14T21:00"
        h.abreVenta = "2027-03-10T10:00"
        h.cierraVenta = "2027-03-14T22:00"
        let f = AdminEvEdicion.faltasDeHorarios(h)
        XCTAssertEqual(f["fin"], "El fin tiene que ser después del inicio.")
        XCTAssertEqual(f["puertas"], "Las puertas abren antes de que empiece.")
        XCTAssertTrue(f["cierraVenta"]?.contains("fase «Puerta»") ?? false)
        h.cierraVenta = "2027-03-09T10:00"
        h.fin = ""
        h.puertas = ""
        XCTAssertEqual(AdminEvEdicion.faltasDeHorarios(h)["cierraVenta"], "La venta no puede cerrar antes de abrir.")
        h.abreVenta = "x"
        XCTAssertEqual(AdminEvEdicion.faltasDeHorarios(h)["abreVenta"], "No es una fecha válida.")
    }

    func testLasPoliticasSeMuestranEnPorcentajeYSeGuardanComoMultiplo() {
        let e = evento()
        var p = AdminEvEdicion.politicasParaEditar(e)
        XCTAssertEqual(p.reventaMaximaPct, "120")
        XCTAssertEqual(p.limiteDeReventa, "2027-03-14T12:00")
        XCTAssertEqual(p.edadMinima, "18")
        XCTAssertEqual(p.boletoDesdeEdad, "")
        p.reventaMaximaPct = "150,5"
        p.limiteDeReembolso = ""
        p.permiteReventa = false
        let c = AdminEvEdicion.cuerpoDePoliticas(actual: e, p)
        XCTAssertEqual(c["allowResale"] as? Bool, false)
        let pol = c["policies"] as? [String: Any]
        XCTAssertEqual(pol?["resaleMaxPercent"] as? Double ?? 0, 1.505, accuracy: 0.0001)
        XCTAssertEqual(pol?["resaleDeadline"] as? String, "2027-03-14T18:00:00.000Z")
        XCTAssertTrue(pol?["refundDeadline"] is NSNull)
        XCTAssertEqual(pol?["minAge"] as? Int, 18)
        XCTAssertTrue(pol?["ticketFromAge"] is NSNull)
    }

    func testLasCondicionesDeReembolsoViajanSoloSiCambiaron() throws {
        let sin = evento()
        var p = AdminEvEdicion.politicasParaEditar(sin)
        XCTAssertEqual(p.condicionesDeReembolso, "")
        let igual = try XCTUnwrap(AdminEvEdicion.cuerpoDePoliticas(actual: sin, p)["policies"] as? [String: Any])
        XCTAssertNil(igual["refundTerms"])
        p.condicionesDeReembolso = " Devolvemos tu boleto hasta 48 horas antes. "
        let nuevas = try XCTUnwrap(AdminEvEdicion.cuerpoDePoliticas(actual: sin, p)["policies"] as? [String: Any])
        XCTAssertEqual(nuevas["refundTerms"] as? String, "Devolvemos tu boleto hasta 48 horas antes.")
        p.condicionesDeReembolso = "Muy corto"
        XCTAssertEqual(Set(AdminEvEdicion.faltasDePoliticas(p).keys), ["condicionesDeReembolso"])
        XCTAssertTrue(AdminEvEdicion.faltasDePoliticas(p, condicionesGuardadas: "Muy corto").isEmpty)
        p.condicionesDeReembolso = String(repeating: "x", count: 1501)
        XCTAssertEqual(Set(AdminEvEdicion.faltasDePoliticas(p).keys), ["condicionesDeReembolso"])
        p.condicionesDeReembolso = String(repeating: "x", count: 20)
        XCTAssertTrue(AdminEvEdicion.faltasDePoliticas(p).isEmpty)
    }

    func testElCompradorLeeLasCondicionesDelOrganizador() throws {
        func condiciones(_ politicas: String) throws -> String? {
            let datos = Data(#"{"id":"e1","title":"Noche","policies":\#(politicas)}"#.utf8)
            return try JSONDecoder().decode(EventoCatalogo.self, from: datos).condicionesDeReembolso
        }
        XCTAssertEqual(try condiciones(#"{"refundTerms":" Hasta 48 horas antes. "}"#), "Hasta 48 horas antes.")
        XCTAssertNil(try condiciones(#"{"refundTerms":null}"#))
        XCTAssertNil(try condiciones("{}"))
    }

    func testLasFaltasDePoliticas() {
        var p = AdminEvEdicion.politicasParaEditar(evento())
        XCTAssertTrue(AdminEvEdicion.faltasDePoliticas(p).isEmpty)
        p.reventaMaximaPct = "900"
        p.edadMinima = "120"
        p.boletoDesdeEdad = "x"
        p.limiteDeReembolso = "mañana"
        let f = AdminEvEdicion.faltasDePoliticas(p)
        XCTAssertEqual(Set(f.keys), ["reventa", "edadMinima", "boletoDesdeEdad", "limiteDeReembolso"])
        XCTAssertEqual(f["edadMinima"], "La edad mínima va de 0 a 99 años.")
        XCTAssertEqual(AdminEvEdicion.reventaComoPorcentaje(nil), "")
        XCTAssertEqual(AdminEvEdicion.reventaComoPorcentaje(1.25), "125")
    }

    func testCambiarUnaZonaDiceCadaCambioYMandaSoloEso() throws {
        let zona = try XCTUnwrap(evento().zonas.first)
        var z = AdminEvEdicion.zonaParaEditar(zona)
        XCTAssertEqual(z.precio, "1800")
        XCTAssertTrue(AdminEvEdicion.cuerpoDeZona(actual: zona, z).isEmpty)
        z.precio = "2000"
        z.aLaVenta = false
        let c = AdminEvEdicion.cuerpoDeZona(actual: zona, z)
        XCTAssertEqual(c["basePrice"] as? Double, 2000)
        XCTAssertEqual(c["isAvailable"] as? Bool, false)
        XCTAssertNil(c["name"])
        let cambios = AdminEvEdicion.cambiosDeZona(actual: zona, z)
        XCTAssertEqual(cambios.count, 2)
        XCTAssertTrue(cambios[0].hasPrefix("Precio de VIP: "))
        XCTAssertTrue(cambios[0].contains("→"))
        XCTAssertEqual(cambios[1], "VIP: se pausa la venta")
        XCTAssertEqual(AdminEvEdicion.faltaDeZona(AdminEvZonaParaGuardar(nombre: "", precio: "1", aLaVenta: true)), "Ponle nombre a la zona.")
        XCTAssertEqual(AdminEvEdicion.faltaDeZona(AdminEvZonaParaGuardar(nombre: "A", precio: "0", aLaVenta: true)), "Escribe un precio mayor que cero.")
        XCTAssertNil(AdminEvEdicion.faltaDeZona(AdminEvZonaParaGuardar(nombre: "A", precio: "1,5", aLaVenta: true)))
    }
}

// MARK: Fases, publicar y canales

final class AdminEvPublicarTests: XCTestCase {

    func testLasFasesSeLeenConSuVentana() {
        let f = AdminEvFasesDeVenta.desde(datos("""
        {"phases":[{"id":"f1","name":"Preventa","kind":"PRESALE","code":"PRE","startsAt":"2027-02-01T16:00:00.000Z",
                    "endsAt":"2027-02-10T05:59:00.000Z","status":"ACTIVE","discountPercent":15,"maxPerOrder":4,"notes":"n"},
                   {"id":"f2","name":"Pública"}],
         "window":{"allowed":false,"message":"No hay fase activa"}}
        """))
        XCTAssertEqual(f.fases.count, 2)
        XCTAssertEqual(f.fases[0].descuento, 15)
        XCTAssertEqual(f.fases[0].maximoPorOrden, 4)
        XCTAssertEqual(f.fases[1].tipo, "PUBLIC")
        XCTAssertEqual(f.ventana?.permitida, false)
        XCTAssertEqual(f.ventana?.mensaje, "No hay fase activa")
        XCTAssertEqual(AdminEvFases.etiquetaDeTipo("DOOR"), "Puerta")
        XCTAssertEqual(AdminEvFases.etiquetaDeEstado("ENDED"), "Terminada")
    }

    func testLaFaseNoCierraDespuesDelEventoSalvoLaDePuerta() {
        var f = AdminEvFaseParaGuardar(
            nombre: "Preventa", tipo: "PRESALE", codigo: "", abre: "2027-02-01T10:00", cierra: "2027-03-14T21:00",
            descuentoPct: "", maximoPorOrden: "", notas: "")
        let inicio = "2027-03-14T20:00"
        XCTAssertEqual(AdminEvEdicion.faltasDeFase(f, inicioDelEvento: inicio)["cierra"],
                       "La venta no puede cerrar después de que empiece el evento; solo la fase «Puerta».")
        f.tipo = "DOOR"
        XCTAssertTrue(AdminEvEdicion.faltasDeFase(f, inicioDelEvento: inicio).isEmpty)
        f.nombre = ""
        f.descuentoPct = "150"
        f.maximoPorOrden = "60"
        XCTAssertEqual(Set(AdminEvEdicion.faltasDeFase(f, inicioDelEvento: inicio).keys), ["nombre", "descuento", "maximo"])
    }

    func testElCuerpoDeLaFasePasaLasHorasAUTC() {
        let f = AdminEvFaseParaGuardar(
            nombre: " Preventa ", tipo: "PRESALE", codigo: "", abre: "2027-02-01T10:00", cierra: "2027-02-10T23:59",
            descuentoPct: "15", maximoPorOrden: "4", notas: "")
        let c = AdminEvEdicion.cuerpoDeFase(f, zonaId: "America/Mexico_City")
        XCTAssertEqual(c["name"] as? String, "Preventa")
        XCTAssertEqual(c["startsAt"] as? String, "2027-02-01T16:00:00.000Z")
        XCTAssertTrue(c["code"] is NSNull)
        XCTAssertEqual(c["discountPercent"] as? Double, 15)
        XCTAssertEqual(c["maxPerOrder"] as? Int, 4)
    }

    private let listaJSON = """
    {"ready":false,"progress":{"total":4,"passed":1,"warnings":1,"blockers":2},
     "checks":[{"id":"images","label":"Imágenes","status":"ok","message":"Listas"},
               {"id":"sales_window","label":"Venta","status":"warning","message":"Sin cierre"},
               {"id":"capacity","label":"Cupo","status":"blocker","message":"No coincide","action":{"id":"sync_capacity","label":"Igualar al mapa"}},
               {"id":"channels","label":"Canales","status":"blocker","message":"No suman 100"}]}
    """

    func testLaListaDePublicacionPoneLoQueBloqueaPrimero() {
        let l = AdminEvListaDePublicacion.desde(datos(listaJSON))
        XCTAssertFalse(l.listo)
        XCTAssertEqual(l.ordenados.map { $0.id }, ["capacity", "channels", "sales_window", "images"])
        XCTAssertEqual(l.resumen, "Faltan 2 cosas para publicar")
        XCTAssertEqual(l.puntos[2].accion?.etiqueta, "Igualar al mapa")
    }

    func testElResumenDePublicacion() {
        let uno = AdminEvListaDePublicacion(listo: false, total: 1, cumplidos: 0, avisos: 0, bloqueos: 1, puntos: [])
        XCTAssertEqual(uno.resumen, "Falta 1 cosa para publicar")
        let aviso = AdminEvListaDePublicacion(listo: true, total: 1, cumplidos: 0, avisos: 1, bloqueos: 0, puntos: [])
        XCTAssertEqual(aviso.resumen, "Listo para publicar · 1 aviso")
        XCTAssertEqual(AdminEvListaDePublicacion(listo: true, total: 0, cumplidos: 0, avisos: 0, bloqueos: 0, puntos: []).resumen,
                       "Todo listo para publicar")
    }

    func testCadaPuntoSabeQuePantallaLoArregla() {
        func punto(_ id: String, accion: String? = nil) -> AdminEvPunto {
            AdminEvPunto(
                id: id, titulo: "", estado: "blocker", mensaje: "", detalle: "",
                accion: accion.map { (a: String) -> AdminEvAccionDePublicacion in AdminEvAccionDePublicacion(id: a, etiqueta: "x") })
        }
        XCTAssertEqual(AdminEvEdicion.arregloDelPunto(punto("capacity", accion: "sync_capacity")), .igualarAforo)
        XCTAssertEqual(AdminEvEdicion.arregloDelPunto(punto("sales_window")), .horarios)
        XCTAssertEqual(AdminEvEdicion.arregloDelPunto(punto("x", accion: "edit_sales")), .horarios)
        XCTAssertEqual(AdminEvEdicion.arregloDelPunto(punto("images")), .poster)
        XCTAssertEqual(AdminEvEdicion.arregloDelPunto(punto("channels")), .canales)
        XCTAssertEqual(AdminEvEdicion.arregloDelPunto(punto("offers")), .zonas)
        XCTAssertEqual(AdminEvEdicion.arregloDelPunto(punto("venue")), .datos)
        XCTAssertEqual(AdminEvEdicion.arregloDelPunto(punto("map")), .mapa)
        XCTAssertEqual(AdminEvEdicion.arregloDelPunto(punto("otra")), .ninguno)
    }

    func testUnRechazoDePublicarEnumeraLoQueFalta() {
        let cuerpo = datos("{\"blockers\":[{\"id\":\"map\",\"message\":\"Falta el mapa\"},{\"id\":\"x\",\"message\":\"\"},{\"message\":\"Sin zonas\"}]}")
        XCTAssertEqual(AdminEvEdicion.bloqueosDeUnRechazo(cuerpo), ["Falta el mapa", "Sin zonas"])
        XCTAssertTrue(AdminEvEdicion.bloqueosDeUnRechazo(nil).isEmpty)
        XCTAssertTrue(AdminEvEdicion.bloqueosDeUnRechazo(datos("nada")).isEmpty)
        XCTAssertEqual(AdminEvPublicado.desde(datos("{\"totalSeats\":1200,\"sections\":8}")), AdminEvPublicado(butacas: 1200, secciones: 8))
    }

    func testLosCanalesTienenQueSumarCien() {
        XCTAssertTrue(AdminEvCanales(web: 70, taquilla: 30, api: 0).suma100)
        XCTAssertFalse(AdminEvCanales(web: 70, taquilla: 20, api: 0).suma100)
        XCTAssertEqual(AdminEvCanales(web: 60, taquilla: 30, api: 10).texto, "Web y app 60 % · Taquilla 30 % · API 10 %")
        XCTAssertEqual(AdminEvCanales.repartos.count, 3)
        XCTAssertTrue(AdminEvCanales.repartos.allSatisfy { (r: (nombre: String, canales: AdminEvCanales)) -> Bool in r.canales.suma100 })
        let c = AdminEvCanales(web: 100, taquilla: 0, api: 0).cuerpo
        let web = c["web"] as? [String: Any]
        XCTAssertEqual(web?["enabled"] as? Bool, true)
        XCTAssertEqual(web?["allocation"] as? Int, 100)
        XCTAssertEqual((c["taquilla"] as? [String: Any])?["enabled"] as? Bool, false)
    }
}

// MARK: Duplicar y cancelar

final class AdminEvRiesgoTests: XCTestCase {

    func testDuplicarPideUnaFechaQueNoHayaPasado() {
        XCTAssertEqual(AdminEvEdicion.faltaDeDuplicado(inicio: "", titulo: "", ahoraLocal: "2026-12-20T06:00"), "Elige el día y la hora de la copia.")
        XCTAssertEqual(AdminEvEdicion.faltaDeDuplicado(inicio: "2026-01-01T20:00", titulo: "", ahoraLocal: "2026-12-20T06:00"),
                       "La copia no puede ser en una fecha que ya pasó.")
        XCTAssertEqual(AdminEvEdicion.faltaDeDuplicado(inicio: "2027-01-01T20:00", titulo: "ab", ahoraLocal: "2026-12-20T06:00"),
                       "El título necesita al menos 3 letras.")
        XCTAssertNil(AdminEvEdicion.faltaDeDuplicado(inicio: "2027-01-01T20:00", titulo: "", ahoraLocal: "2026-12-20T06:00"))
        let c = AdminEvEdicion.cuerpoDeDuplicado(inicio: "2027-03-14T20:00", titulo: " Gala 2 ", zonaId: "America/Mexico_City")
        XCTAssertEqual(c["startDate"] as? String, "2027-03-15T02:00:00.000Z")
        XCTAssertEqual(c["title"] as? String, "Gala 2")
        XCTAssertNil(AdminEvEdicion.cuerpoDeDuplicado(inicio: "2027-03-14T20:00", titulo: "", zonaId: "America/Mexico_City")["title"])
        XCTAssertEqual(AdminEvEdicion.tituloDeCopia("Gala"), "Gala (copia)")
        XCTAssertEqual(AdminEvEdicion.tituloDeCopia("Gala (copia)"), "Gala (copia)")
        XCTAssertEqual(AdminEvEdicion.idDeRespuesta(datos("{\"id\":\"nuevo\"}")), "nuevo")
    }

    func testCancelarPrimeroProyectaYNoMueveDinero() {
        let proyectar = AdminEvEdicion.cuerpoDeCancelacion(motivo: " Cambio de sede ", imputable: true, justificacion: "", dryRun: true)
        XCTAssertEqual(proyectar["dryRun"] as? Bool, true)
        XCTAssertEqual(proyectar["reason"] as? String, "Cambio de sede")
        XCTAssertNil(proyectar["justification"])
        let de_verdad = AdminEvEdicion.cuerpoDeCancelacion(motivo: "x", imputable: false, justificacion: " Lluvia ", dryRun: false)
        XCTAssertEqual(de_verdad["dryRun"] as? Bool, false)
        XCTAssertEqual(de_verdad["attributable"] as? Bool, false)
        XCTAssertEqual(de_verdad["justification"] as? String, "Lluvia")
    }

    func testLoQueFaltaParaProyectarLaCancelacion() {
        XCTAssertEqual(AdminEvEdicion.faltaParaProyectarCancelacion(motivo: "corto", imputable: true, justificacion: ""),
                       "Cuenta por qué se cancela (al menos 10 letras). Se le dice a los compradores.")
        XCTAssertEqual(AdminEvEdicion.faltaParaProyectarCancelacion(motivo: "Se cayó el escenario", imputable: nil, justificacion: ""),
                       "Elige si la cancelación es por causa del organizador o por causa ajena.")
        XCTAssertEqual(AdminEvEdicion.faltaParaProyectarCancelacion(motivo: "Se cayó el escenario", imputable: false, justificacion: "x"),
                       "Explica la causa ajena (al menos 10 letras): un aviso, un permiso, el clima.")
        XCTAssertNil(AdminEvEdicion.faltaParaProyectarCancelacion(motivo: "Se cayó el escenario", imputable: true, justificacion: ""))
        XCTAssertNil(AdminEvEdicion.faltaParaProyectarCancelacion(motivo: "Se cayó el escenario", imputable: false, justificacion: "Tormenta fuerte"))
    }

    func testLaProyeccionYElResultadoLeenDineroComoTextoONumero() {
        let p = AdminEvProyeccion.desde(datos("""
        {"eventTitle":"Gala","ordersAffected":12,"refundableTotal":"24000.50","compensationTotal":4800,"grandTotal":"28800.50","compensationRate":0.2}
        """))
        XCTAssertEqual(p.ordenes, 12)
        XCTAssertEqual(p.aDevolver, 24000.50, accuracy: 0.001)
        XCTAssertEqual(p.bonificacion, 4800, accuracy: 0.001)
        XCTAssertEqual(p.tasaDeBonificacion, 0.2, accuracy: 0.0001)
        let r = AdminEvResultadoDeCancelacion.desde(datos("""
        {"eventTitle":"Gala","ordersAffected":12,"ordersRefunded":11,"refundedTotal":"22000","compensationTotal":"4400",
         "failed":[{"publicId":"BT-1","error":"Banco rechazó"}]}
        """))
        XCTAssertEqual(r.reembolsadas, 11)
        XCTAssertEqual(r.fallidas, ["BT-1: Banco rechazó"])
    }

    func testParaCancelarSeEscribeElNombreSinImportarAcentosNiMayusculas() {
        XCTAssertTrue(AdminEvEdicion.confirmaElNombre(escrito: "  gala  de  INVIERNO ", titulo: "Gala de Invierno"))
        XCTAssertTrue(AdminEvEdicion.confirmaElNombre(escrito: "festival de la musica", titulo: "Festival de la Música"))
        XCTAssertFalse(AdminEvEdicion.confirmaElNombre(escrito: "Gala", titulo: "Gala de Invierno"))
        XCTAssertFalse(AdminEvEdicion.confirmaElNombre(escrito: "", titulo: ""))
    }
}

// MARK: Artistas y tipos de comprador

final class AdminEvArtistasYTiposTests: XCTestCase {

    func testLosArtistasDelEventoSeOrdenanPorElCartel() {
        let l = AdminEvArtista.lista(datos("""
        [{"artistId":"a2","role":"SUPPORT","sortOrder":1,"artist":{"id":"a2","name":"Beto"}},
         {"artistId":"a1","role":"HEADLINER","sortOrder":0,"artist":{"id":"a1","name":"Ana","image":"https://x/a.jpg"}}]
        """))
        XCTAssertEqual(l.map { $0.nombre }, ["Ana", "Beto"])
        XCTAssertEqual(AdminEvArtista.etiquetaDePapel(l[0].papel), "Estelar")
        XCTAssertEqual(AdminEvArtista.etiquetaDePapel(l[1].papel), "Abridor")
        XCTAssertEqual(l[0].imagen, "https://x/a.jpg")
    }

    func testAgregarMoverYTopeDeArtistas() {
        let ana = AdminEvArtistaDeCatalogo(id: "a1", nombre: "Ana", imagen: nil, genero: "")
        let beto = AdminEvArtistaDeCatalogo(id: "a2", nombre: "Beto", imagen: nil, genero: "")
        var l = AdminEvEdicion.conArtista([], ana)
        XCTAssertEqual(l.first?.papel, "HEADLINER")
        l = AdminEvEdicion.conArtista(l, beto)
        XCTAssertEqual(l.last?.papel, "SUPPORT")
        XCTAssertEqual(AdminEvEdicion.conArtista(l, ana).count, 2)  // sin repetir
        XCTAssertEqual(AdminEvEdicion.moverArtista(l, indice: 1, paso: -1).map { $0.artistaId }, ["a2", "a1"])
        XCTAssertEqual(AdminEvEdicion.moverArtista(l, indice: 0, paso: -1).map { $0.artistaId }, ["a1", "a2"])
        let lleno: [AdminEvArtista] = (0..<30).map { (i: Int) -> AdminEvArtista in
            AdminEvArtista(artistaId: "x\(i)", nombre: "n", imagen: nil, papel: "SUPPORT")
        }
        XCTAssertEqual(AdminEvEdicion.conArtista(lleno, ana).count, 30)
        let cuerpo = AdminEvEdicion.cuerpoDeArtistas(l)
        let lista = cuerpo["artists"] as? [[String: Any]]
        XCTAssertEqual(lista?.count, 2)
        XCTAssertEqual(lista?.first?["role"] as? String, "HEADLINER")
    }

    func testElCatalogoDeArtistasSaltaLosQueNoTienenId() {
        XCTAssertEqual(AdminEvArtistaDeCatalogo.lista(datos("[{\"id\":\"a1\",\"name\":\"Ana\"},{\"name\":\"sin id\"}]")).count, 1)
    }

    func testLosTiposDeCompradorSeLeenYSeValidan() {
        let t = AdminEvTipoDeComprador.lista(datos("""
        [{"id":"t1","name":"INAPAM","discountPercent":50,"offerIds":["z1"],"maxPerOrder":2,"requiresGeneral":true,
          "doorNote":"Credencial","isActive":true,"soldTickets":7,"hasOrders":true}]
        """))
        XCTAssertEqual(t.count, 1)
        XCTAssertEqual(t[0].descuento, 50)
        XCTAssertEqual(t[0].zonas, ["z1"])
        XCTAssertTrue(t[0].tieneOrdenes)
        var g = AdminEvEdicion.tipoParaEditar(t[0])
        XCTAssertTrue(AdminEvEdicion.faltasDeTipo(g).isEmpty)
        g.nombre = "x"
        g.descuentoPct = "0"
        g.maximoPorCompra = "99"
        g.notaDePuerta = String(repeating: "n", count: 121)
        XCTAssertEqual(Set(AdminEvEdicion.faltasDeTipo(g).keys), ["nombre", "descuento", "maximo", "nota"])
    }

    func testElCuerpoDelTipoLlevaNulosParaLoVacio() {
        let g = AdminEvTipoParaGuardar(
            nombre: " Niño ", descuentoPct: "30", zonas: [], maximoPorCompra: "", soloConGeneral: false, notaDePuerta: "  ", activo: true)
        let c = AdminEvEdicion.cuerpoDeTipo(g)
        XCTAssertEqual(c["name"] as? String, "Niño")
        XCTAssertEqual(c["discountPercent"] as? Int, 30)
        XCTAssertTrue(c["maxPerOrder"] is NSNull)
        XCTAssertTrue(c["doorNote"] is NSNull)
        XCTAssertEqual(c["isActive"] as? Bool, true)
    }

    func testNumerosQueEscribeLaPersona() {
        XCTAssertEqual(AdminEvNumero.leer("1,5"), 1.5)
        XCTAssertEqual(AdminEvNumero.leer(" 12 "), 12)
        XCTAssertNil(AdminEvNumero.leer("doce"))
        XCTAssertEqual(AdminEvNumero.sinCerosDeMas(120), "120")
        XCTAssertEqual(AdminEvNumero.sinCerosDeMas(12.5), "12.5")
        XCTAssertEqual(AdminEvNumero.sinCerosDeMas(12.346), "12.35")
    }

    func testLosIdsDeLasRutasSeEscapan() {
        XCTAssertEqual(AdminEventosServicio.enc("abc-123"), "abc-123")
        XCTAssertEqual(AdminEventosServicio.enc("a/b c"), "a%2Fb%20c")
    }

    func testElLogoConservaSuFondoLibreYUnaFotoNo() {
        let formato = UIGraphicsImageRendererFormat()
        formato.scale = 1
        formato.opaque = false
        let logo: UIImage = UIGraphicsImageRenderer(size: CGSize(width: 2000, height: 500), format: formato).image { ctx in
            ctx.fill(CGRect(x: 0, y: 0, width: 900, height: 500))
        }
        XCTAssertEqual(AdminEvImagenLogica.preparar(logo, conTransparencia: true)?.tipo, "image/png")
        XCTAssertEqual(AdminEvImagenLogica.preparar(logo)?.tipo, "image/jpeg")
    }
}
