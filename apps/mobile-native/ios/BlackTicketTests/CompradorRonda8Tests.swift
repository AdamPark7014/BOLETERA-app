import XCTest
@testable import BlackTicket

// Pruebas de la ronda 8 del comprador (capataz r6, 19-12-2026): iPad deja de ser un iPhone estirado, estados de
// pantalla con texto de 16 pt, lista de espera con el precio a pagar, «Mis abonos» con sus eventos, el gancho DEBUG de
// red simulada y el pago de prueba. Todo es lógica pura (o el cliente con la bandera encendida): nada dibuja.

// MARK: Muestras

private func r8Evento(id: String, titulo: String? = nil, agotado: Bool = false) -> EventoCatalogo {
    let oferta = Oferta(
        id: "of_" + id, name: "General", zone: nil, basePrice: 500, allInPrice: 500, remainingQuantity: nil,
        isAvailable: !agotado, minAge: nil, buyerTypePrices: [], desglose: nil, maxPerOrder: nil, minPerOrder: nil
    )
    return EventoCatalogo(
        id: id, slug: "slug-" + id, title: titulo ?? "Evento " + id, startsAt: "2027-02-20T03:00:00.000Z",
        venueName: "Foro Sol", city: "Puebla", image: nil, minPriceAllIn: 500, currency: "MXN",
        offers: [oferta], venueAddress: nil, ageSummary: nil, eventMinAge: nil, supportWhatsapp: nil,
        boxOfficeHours: nil, artists: [], buyerTypes: [], category: "MUSIC", genre: nil,
        salesStartAt: nil, allowResale: true
    )
}

private func r8Ids(_ eventos: [EventoCatalogo]) -> [String] {
    eventos.map { (e: EventoCatalogo) -> String in e.id }
}

// MARK: Estados de pantalla

final class CompradorR8EstadosTests: XCTestCase {

    func testElTextoDeLosEstadosEsDe16OMas() {
        XCTAssertGreaterThanOrEqual(EstadosRonda8.tamanoTexto, 16)
        // La escala de la app solo tiene 12, 14, 16 y 20: el tamaño pedido tiene que caer en un escalón de 16 o más.
        XCTAssertGreaterThanOrEqual(TamanoTipo.masCercano(a: EstadosRonda8.tamanoTexto).rawValue, 16)
        XCTAssertGreaterThanOrEqual(TamanoTipo.masCercano(a: EstadosRonda8.tamanoTitulo).rawValue, 20)
        XCTAssertGreaterThanOrEqual(EstadosRonda8.tamanoIcono, 40)
    }

    func testLaCopiaGuardadaDiceSinConexionSoloSiNoHuboConexion() {
        XCTAssertEqual(
            EstadosRonda8.avisoDeCopia(error: ApiError.sinConexion),
            "Sin conexión · se muestran tus copias guardadas"
        )
        let servidor = ApiError.desde(codigo: 500, cuerpo: nil)
        XCTAssertEqual(
            EstadosRonda8.avisoDeCopia(error: servidor),
            "No pudimos actualizar · se muestran tus copias guardadas"
        )
        XCTAssertEqual(
            EstadosRonda8.avisoDeCopiaDeOrden(error: ApiError.sinConexion),
            "Sin conexión · mostrando tu copia guardada"
        )
        XCTAssertEqual(
            EstadosRonda8.avisoDeCopiaDeOrden(error: servidor),
            "No pudimos actualizar · mostrando tu copia guardada"
        )
    }

    func testUnErrorQueNoEsDeApiNoSeDisfrazaDeSinConexion() {
        XCTAssertTrue(EstadosRonda8.avisoDeCopia(error: URLError(.badServerResponse)).hasPrefix("No pudimos actualizar"))
    }
}

// MARK: Errores del servidor en español

final class CompradorR8ApiErrorTests: XCTestCase {

    private func cuerpo(_ mensaje: String, codigo: Int) -> Data {
        Data(#"{"statusCode":\#(codigo),"message":"\#(mensaje)"}"#.utf8)
    }

    func testInternalServerErrorNuncaLlegaALaPantalla() {
        let error = ApiError.desde(codigo: 500, cuerpo: cuerpo("Internal server error", codigo: 500))
        XCTAssertEqual(error.mensaje, "El servidor no responde. Inténtalo en un momento.")
        XCTAssertFalse(error.mensaje.lowercased().contains("internal"))
        // El texto del servidor sigue disponible para soporte.
        XCTAssertEqual(error.mensajeServidor, "Internal server error")
    }

    func testLosOtrosMensajesGenericosCaenALaFraseDelCodigo() {
        XCTAssertEqual(
            ApiError.desde(codigo: 502, cuerpo: cuerpo("Bad Gateway", codigo: 502)).mensaje,
            "El servidor no responde. Inténtalo en un momento."
        )
        XCTAssertEqual(
            ApiError.desde(codigo: 504, cuerpo: cuerpo("Gateway Timeout", codigo: 504)).mensaje,
            "El servidor no responde. Inténtalo en un momento."
        )
        XCTAssertEqual(
            ApiError.desde(codigo: 503, cuerpo: cuerpo("Service Unavailable", codigo: 503)).mensaje,
            "Hay mucha demanda. Espera un momento e inténtalo de nuevo."
        )
        XCTAssertEqual(ApiError.desde(codigo: 404, cuerpo: cuerpo("Not Found", codigo: 404)).mensaje, "No encontramos eso.")
        XCTAssertEqual(
            ApiError.desde(codigo: 429, cuerpo: cuerpo("Too Many Requests", codigo: 429)).mensaje,
            "Demasiados intentos. Espera un momento."
        )
    }

    func testUnMensajeConTextoPropioSigueIgual() {
        XCTAssertEqual(
            ApiError.desde(codigo: 404, cuerpo: cuerpo("Ticket not found", codigo: 404)).mensaje,
            "No encontramos ese boleto."
        )
        XCTAssertEqual(
            ApiError.desde(codigo: 409, cuerpo: cuerpo("Ya no quedan abonos suficientes", codigo: 409)).mensaje,
            "Ya no quedan abonos suficientes"
        )
        XCTAssertEqual(ApiError.desde(codigo: 403, cuerpo: cuerpo("Forbidden resource", codigo: 403)).mensaje,
                       "Tu cuenta no tiene permiso para esto.")
    }

    func testElDetectorDeGenericosSoloAceptaElNombreDelCodigo() {
        XCTAssertTrue(ApiError.esMensajeGenerico("  internal SERVER error "))
        XCTAssertFalse(ApiError.esMensajeGenerico("Order not found"))
        XCTAssertFalse(ApiError.esMensajeGenerico(""))
    }
}

// MARK: Inicio en iPad

final class CompradorR8InicioTests: XCTestCase {

    func testElTelefonoAcostadoSigueEnDosPaneles() {
        XCTAssertTrue(InicioDisposicionRonda8.usaDosPaneles(ancho: 844, alto: 390))
        XCTAssertTrue(InicioDisposicionRonda8.usaDosPaneles(ancho: 932, alto: 430))
        XCTAssertTrue(InicioDisposicionRonda8.usaDosPaneles(ancho: 667, alto: 375))
    }

    func testElIPadApaisadoUsaUnaSolaColumnaConCartelAncho() {
        // iPad Pro 11" apaisado (1194 pt) menos el riel; iPad mini (1133 pt) menos el riel.
        XCTAssertFalse(InicioDisposicionRonda8.usaDosPaneles(ancho: 1106, alto: 834))
        XCTAssertFalse(InicioDisposicionRonda8.usaDosPaneles(ancho: 1045, alto: 744))
        XCTAssertFalse(InicioDisposicionRonda8.usaDosPaneles(ancho: 1278, alto: 1024))
    }

    func testVerticalNuncaEsDosPaneles() {
        XCTAssertFalse(InicioDisposicionRonda8.usaDosPaneles(ancho: 390, alto: 844))
        XCTAssertFalse(InicioDisposicionRonda8.usaDosPaneles(ancho: 744, alto: 1133))
    }

    func testElCorteEsExactoEnLos600() {
        XCTAssertTrue(InicioDisposicionRonda8.usaDosPaneles(ancho: 900, alto: 599))
        XCTAssertFalse(InicioDisposicionRonda8.usaDosPaneles(ancho: 900, alto: 600))
        XCTAssertEqual(InicioDisposicionRonda8.altoMaximoDosPaneles, 600)
    }
}

// MARK: Tableta: texto y hojas

final class CompradorR8TabletaTests: XCTestCase {

    func testElTextoDeApoyoEsDe16EnUnPanelAncho() {
        XCTAssertEqual(TabletaRonda8.apoyo(ancho: 390), 14)
        XCTAssertEqual(TabletaRonda8.apoyo(ancho: 599), 14)
        XCTAssertEqual(TabletaRonda8.apoyo(ancho: 600), 16)
        XCTAssertEqual(TabletaRonda8.apoyo(ancho: 1106), 16)
        for ancho in [600.0, 744.0, 1106.0] {
            let a = CGFloat(ancho)
            // Que el tamaño pedido caiga de verdad en el escalón de 16 pt (la escala solo tiene 12, 14, 16 y 20).
            XCTAssertGreaterThanOrEqual(TamanoTipo.masCercano(a: TabletaRonda8.apoyo(ancho: a)).rawValue, 16)
            XCTAssertGreaterThanOrEqual(TamanoTipo.masCercano(a: TabletaRonda8.fecha(ancho: a)).rawValue, 16)
            XCTAssertGreaterThanOrEqual(TamanoTipo.masCercano(a: TabletaRonda8.tituloTarjeta(ancho: a)).rawValue, 20)
        }
    }

    func testEnTelefonoVerticalNadaBajaDe14() {
        XCTAssertGreaterThanOrEqual(TamanoTipo.masCercano(a: TabletaRonda8.apoyo(ancho: 390)).rawValue, 14)
        XCTAssertGreaterThanOrEqual(TamanoTipo.masCercano(a: TabletaRonda8.fecha(ancho: 390)).rawValue, 14)
        XCTAssertGreaterThanOrEqual(TamanoTipo.masCercano(a: TabletaRonda8.tituloTarjeta(ancho: 390)).rawValue, 16)
    }

    func testLaHojaEsUnaColumnaCentradaConTope() {
        XCTAssertEqual(TabletaRonda8.anchoDeHoja(disponible: 1000), TabletaRonda8.anchoHoja)
        XCTAssertEqual(TabletaRonda8.anchoDeHoja(disponible: 390), 390)
        XCTAssertEqual(TabletaRonda8.anchoDeHoja(disponible: -5), 0)
        XCTAssertLessThanOrEqual(TabletaRonda8.anchoHoja, Adaptable.anchoForma)
    }
}

// MARK: «También en cartelera»

final class CompradorR8SugerenciasTests: XCTestCase {

    func testNoSugiereLoQueYaEstaEnPantalla() {
        let catalogo = [r8Evento(id: "a"), r8Evento(id: "b"), r8Evento(id: "c")]
        let sugeridos = SugerenciasRonda8.de(catalogo: catalogo, excluyendoIds: ["a"])
        XCTAssertEqual(r8Ids(sugeridos), ["b", "c"])
    }

    func testTampocoRepitePorTituloSiElIdCambiaEntreAmbientes() {
        let catalogo = [r8Evento(id: "x1", titulo: "Concierto de Prueba 2026"), r8Evento(id: "x2", titulo: "Noche Indie")]
        let sugeridos = SugerenciasRonda8.de(
            catalogo: catalogo, excluyendoIds: [], excluyendoTitulos: ["  concierto de prueba 2026 "]
        )
        XCTAssertEqual(r8Ids(sugeridos), ["x2"])
    }

    func testLosAgotadosVanAlFinalYHayTope() {
        let catalogo = [r8Evento(id: "a", agotado: true), r8Evento(id: "b"), r8Evento(id: "c")]
        XCTAssertEqual(r8Ids(SugerenciasRonda8.de(catalogo: catalogo, excluyendoIds: [])), ["b", "c", "a"])
        let muchos = (0..<20).map { (n: Int) -> EventoCatalogo in r8Evento(id: "e\(n)") }
        XCTAssertEqual(SugerenciasRonda8.de(catalogo: muchos, excluyendoIds: []).count, SugerenciasRonda8.limite)
        XCTAssertEqual(SugerenciasRonda8.de(catalogo: muchos, excluyendoIds: [], limite: 2).count, 2)
        XCTAssertTrue(SugerenciasRonda8.de(catalogo: muchos, excluyendoIds: [], limite: 0).isEmpty)
    }

    func testSoloSeMuestranEnPanelAnchoConPocoContenido() {
        XCTAssertTrue(SugerenciasRonda8.seMuestran(anchoPanel: 1106, propios: 1, sugerencias: 4))
        XCTAssertTrue(SugerenciasRonda8.seMuestran(anchoPanel: 700, propios: 3, sugerencias: 1))
        XCTAssertFalse(SugerenciasRonda8.seMuestran(anchoPanel: 390, propios: 1, sugerencias: 4), "teléfono vertical")
        XCTAssertFalse(SugerenciasRonda8.seMuestran(anchoPanel: 1106, propios: 4, sugerencias: 4), "ya hay de sobra")
        XCTAssertFalse(SugerenciasRonda8.seMuestran(anchoPanel: 1106, propios: 1, sugerencias: 0), "nada que sugerir")
    }
}

// MARK: Lista de espera: precio a pagar

final class CompradorR8EsperaTests: XCTestCase {

    func testElAvisoDiceElPrecioPorBoletoYElTotalAPagar() {
        XCTAssertEqual(EsperaRonda8.precioPorBoleto(1600), "Precio por boleto $1,600.00")
        XCTAssertEqual(EsperaRonda8.totalAPagar(precio: 1600, cantidad: 2), "Total a pagar $3,200.00")
        XCTAssertEqual(EsperaRonda8.detalleDelTotal(precio: 1600, cantidad: 2), "2 boletos × $1,600.00")
    }

    func testConUnSoloBoletoNoHayCuentaQueExplicar() {
        XCTAssertEqual(EsperaRonda8.totalAPagar(precio: 800, cantidad: 1), "Total a pagar $800.00")
        XCTAssertNil(EsperaRonda8.detalleDelTotal(precio: 800, cantidad: 1))
        // Una cantidad que no tiene sentido se trata como un boleto.
        XCTAssertEqual(EsperaRonda8.totalAPagar(precio: 800, cantidad: 0), "Total a pagar $800.00")
    }

    func testSinPrecioNoSeInventaUnTotal() {
        XCTAssertEqual(EsperaRonda8.precioPorBoleto(nil), "Al precio original del evento")
        XCTAssertEqual(EsperaRonda8.precioPorBoleto(0), "Al precio original del evento")
        XCTAssertNil(EsperaRonda8.totalAPagar(precio: nil, cantidad: 2))
        XCTAssertNil(EsperaRonda8.totalAPagar(precio: 0, cantidad: 2))
        XCTAssertNil(EsperaRonda8.detalleDelTotal(precio: nil, cantidad: 2))
    }
}

// MARK: Mis abonos: eventos de cada abono

final class CompradorR8AbonosTests: XCTestCase {

    private func abono(_ id: String, nombre: String, temporada: String?, eventos: [String]) -> Abono {
        Abono(
            id: id, nombre: nombre, temporada: temporada, precio: 1600,
            eventos: eventos.map { (t: String) -> AbonoEvento in
                AbonoEvento(slug: nil, titulo: t, empieza: "2027-03-01T03:00:00.000Z", imagen: nil)
            }
        )
    }

    func testElAbonoCompradoTomaLosEventosDelCatalogoPorNombreYTemporada() {
        let catalogo = [
            abono("a1", nombre: "Abono Pumas", temporada: "2025-2026", eventos: ["Viejo"]),
            abono("a2", nombre: "Abono Pumas", temporada: "2026-2027", eventos: ["Jornada 1", "Jornada 2"]),
        ]
        let compra = AbonoComprado(id: "c1", cantidad: 1, total: 3200, nombre: "abono pumas", temporada: "2026-2027")
        let titulos = AbonosRonda8.eventos(de: compra, catalogo: catalogo).map { (e: AbonoEvento) -> String in e.titulo }
        XCTAssertEqual(titulos, ["Jornada 1", "Jornada 2"])
    }

    func testSinTemporadaSeUsaElPrimeroConEseNombre() {
        let catalogo = [abono("a1", nombre: "Abono Pumas", temporada: "2026-2027", eventos: ["Jornada 1"])]
        let compra = AbonoComprado(id: "c1", nombre: "Abono Pumas")
        XCTAssertEqual(AbonosRonda8.eventos(de: compra, catalogo: catalogo).count, 1)
    }

    func testSinCoincidenciaNoSeInventanEventos() {
        let catalogo = [abono("a1", nombre: "Abono Pumas", temporada: nil, eventos: ["Jornada 1"])]
        XCTAssertTrue(AbonosRonda8.eventos(de: AbonoComprado(id: "c1", nombre: "Otro abono"), catalogo: catalogo).isEmpty)
        XCTAssertTrue(AbonosRonda8.eventos(de: AbonoComprado(id: "c2", nombre: "  "), catalogo: catalogo).isEmpty)
        XCTAssertTrue(AbonosRonda8.eventos(de: AbonoComprado(id: "c3", nombre: "Abono Pumas"), catalogo: []).isEmpty)
    }

    // COMP-R7-02: con un solo abono, «Mis abonos» no se parte en dos columnas (tarjeta a media pantalla, resto vacío).
    func testConUnSoloAbonoLaListaEsDeUnaColumnaAunqueElPanelSeaAncho() {
        XCTAssertEqual(AbonosRonda8.columnas(abonos: 1, dosColumnas: true), 1)
        XCTAssertEqual(AbonosRonda8.columnas(abonos: 0, dosColumnas: true), 1)
    }

    func testConDosOMasAbonosYPanelAnchoSonDosColumnas() {
        XCTAssertEqual(AbonosRonda8.columnas(abonos: 2, dosColumnas: true), 2)
        XCTAssertEqual(AbonosRonda8.columnas(abonos: 5, dosColumnas: true), 2)
    }

    func testEnTelefonoSiempreEsUnaColumna() {
        XCTAssertEqual(AbonosRonda8.columnas(abonos: 1, dosColumnas: false), 1)
        XCTAssertEqual(AbonosRonda8.columnas(abonos: 4, dosColumnas: false), 1)
    }

    func testLaColumnaUnicaDeUnPanelAnchoTieneTopeDeAnchoYLasDemasNo() {
        XCTAssertEqual(AbonosRonda8.anchoMaximoDeLista(abonos: 1, dosColumnas: true), Adaptable.anchoPanel)
        XCTAssertNil(AbonosRonda8.anchoMaximoDeLista(abonos: 2, dosColumnas: true))
        XCTAssertNil(AbonosRonda8.anchoMaximoDeLista(abonos: 1, dosColumnas: false))
    }

    // COMP-R8-02: el selector «A la venta / Mis abonos» mide lo mismo que la tarjeta única, no 1,000 pt sobre una de 720.
    func testElSelectorTieneElMismoTopeQueLaTarjetaUnicaSoloEnMisAbonos() {
        XCTAssertEqual(
            AbonosRonda8.anchoMaximoDelSelector(enMisAbonos: true, abonos: 1, dosColumnas: true),
            AbonosRonda8.anchoMaximoDeLista(abonos: 1, dosColumnas: true)
        )
        XCTAssertEqual(AbonosRonda8.anchoMaximoDelSelector(enMisAbonos: true, abonos: 1, dosColumnas: true), Adaptable.anchoPanel)
    }

    func testElSelectorNoTieneTopeEnLosDemasCasos() {
        XCTAssertNil(AbonosRonda8.anchoMaximoDelSelector(enMisAbonos: false, abonos: 1, dosColumnas: true), "«A la venta»")
        XCTAssertNil(AbonosRonda8.anchoMaximoDelSelector(enMisAbonos: true, abonos: 0, dosColumnas: true), "cargando o vacío")
        XCTAssertNil(AbonosRonda8.anchoMaximoDelSelector(enMisAbonos: true, abonos: 2, dosColumnas: true), "dos columnas")
        XCTAssertNil(AbonosRonda8.anchoMaximoDelSelector(enMisAbonos: true, abonos: 1, dosColumnas: false), "teléfono")
    }
}

// MARK: Pago confirmado en iPad

final class CompradorR8PagoConfirmadoTests: XCTestCase {

    // COMP-R7-06: en iPad la confirmación baja hacia el centro; en teléfono sigue arriba.
    func testEnIpadVerticalLaConfirmacionBajaUnaFraccionDelAlto() {
        let margen: CGFloat = PagoRonda8.margenSuperiorConfirmacion(ancho: 746, alto: 1194)
        XCTAssertGreaterThan(margen, 200)
        XCTAssertLessThan(margen, 400)
    }

    func testEnIpadHorizontalTambienBajaPeroMenos() {
        let horizontal: CGFloat = PagoRonda8.margenSuperiorConfirmacion(ancho: 1106, alto: 834)
        let vertical: CGFloat = PagoRonda8.margenSuperiorConfirmacion(ancho: 746, alto: 1194)
        XCTAssertGreaterThan(horizontal, 0)
        XCTAssertLessThan(horizontal, vertical)
    }

    func testEnTelefonoLaConfirmacionNoSeMueve() {
        XCTAssertEqual(PagoRonda8.margenSuperiorConfirmacion(ancho: 390, alto: 844), 0, "iPhone vertical")
        XCTAssertEqual(PagoRonda8.margenSuperiorConfirmacion(ancho: 874, alto: 402), 0, "iPhone acostado: poco alto")
    }
}

// MARK: Boleto sin códigos crudos

final class CompradorR8BoletoTests: XCTestCase {

    func testLosTextosDelBoletoNoLlevanCodigosCrudos() {
        let textos: [String] = [
            BoletoRonda8.tituloCodigoBoleto, BoletoRonda8.ayudaCodigoBoleto,
            BoletoRonda8.tituloCodigoOrden, BoletoRonda8.ayudaCodigoOrden,
        ]
        for texto in textos {
            XCTAssertFalse(texto.contains("N.º"), texto)
            XCTAssertFalse(texto.contains("CI-"), texto)
            XCTAssertFalse(texto.contains("#"), texto)
        }
    }

    func testElTituloDelEventoBajaUnEscalonConLetraGrande() {
        let normal: CGFloat = BoletoRonda8.tamanoTituloEvento(letraGrande: false)
        let grande: CGFloat = BoletoRonda8.tamanoTituloEvento(letraGrande: true)
        XCTAssertLessThan(TamanoTipo.masCercano(a: grande).rawValue, TamanoTipo.masCercano(a: normal).rawValue)
    }

    // COMP-R7-07: los puntos del carrusel llevan más aire que los 26 pt de antes; con un solo boleto no hay puntos.
    func testLosPuntosDelCarruselDejanAireSoloConVariosBoletos() {
        XCTAssertEqual(BoletoRonda8.espacioInferiorDePuntos(paginas: 1), 0)
        XCTAssertEqual(BoletoRonda8.espacioInferiorDePuntos(paginas: 0), 0)
        XCTAssertGreaterThan(BoletoRonda8.espacioInferiorDePuntos(paginas: 2), 26)
        XCTAssertEqual(BoletoRonda8.espacioInferiorDePuntos(paginas: 5), BoletoRonda8.espacioPuntos)
    }
}

// MARK: Tanda 7c: encabezado de Boletos, aviso de sesión vencida e identificadores de «Cargando»

final class CompradorR8Tanda7cTests: XCTestCase {

    // COMP-R8-04: sin boletos (vacío o error sin copia local) no se escribe «el QR funciona sin señal».
    func testElSubtituloDeBoletosSoloPrometeElQrSinSenalConBoletos() {
        let con: String? = EncabezadoBoletosRonda8.subtitulo(sinBoletos: false)
        XCTAssertEqual(con, EncabezadoBoletosRonda8.subtituloConBoletos)
        XCTAssertTrue(con?.contains("el QR funciona sin señal") == true)
        XCTAssertNil(EncabezadoBoletosRonda8.subtitulo(sinBoletos: true))
    }

    // COMP-R8-05: «Tu sesión venció» es un aviso (ámbar); el resto de los avisos de Entrar no cambia.
    func testElAvisoDeSesionVencidaSeReconoceYLosDemasNo() {
        XCTAssertTrue(AvisoDeEntradaRonda8.esDeSesionVencida("Tu sesión venció. Vuelve a entrar."))
        XCTAssertTrue(AvisoDeEntradaRonda8.esDeSesionVencida("TU SESIÓN VENCIÓ"))
        XCTAssertFalse(AvisoDeEntradaRonda8.esDeSesionVencida("Tu cuenta se eliminó."))
        XCTAssertFalse(AvisoDeEntradaRonda8.esDeSesionVencida("Tu cuenta ahora entra con Google."))
        XCTAssertFalse(AvisoDeEntradaRonda8.esDeSesionVencida(""))
    }

    // Estados «cargando» del comprador: el capturador busca el fragmento `estado-cargando` en el identificador.
    func testLosIdentificadoresDeCargandoLlevanElFragmentoDelCapturadorYNoSeRepiten() {
        XCTAssertEqual(CargandoRonda8.fragmento, "estado-cargando")
        for id in CargandoRonda8.todos {
            XCTAssertTrue(id.contains(CargandoRonda8.fragmento), id)
        }
        XCTAssertEqual(Set(CargandoRonda8.todos).count, CargandoRonda8.todos.count)
        XCTAssertEqual(CargandoRonda8.todos.count, 3)
    }
}

// MARK: Pago de prueba

final class CompradorR8PagoDemoTests: XCTestCase {

    func testElBotonDeSimularPagoSoloExisteEnDebugConApiDemoYOrdenEsperando() {
        XCTAssertTrue(CompraDemoRonda8.puedeSimular(esDebug: true, demoDelApi: true, fase: .pendiente))
        XCTAssertTrue(CompraDemoRonda8.puedeSimular(esDebug: true, demoDelApi: true, fase: .referencia))
        XCTAssertFalse(CompraDemoRonda8.puedeSimular(esDebug: false, demoDelApi: true, fase: .pendiente), "Release")
        XCTAssertFalse(CompraDemoRonda8.puedeSimular(esDebug: true, demoDelApi: false, fase: .pendiente), "API real")
        XCTAssertFalse(CompraDemoRonda8.puedeSimular(esDebug: true, demoDelApi: true, fase: .editando))
        XCTAssertFalse(CompraDemoRonda8.puedeSimular(esDebug: true, demoDelApi: true, fase: .verificando))
        XCTAssertFalse(CompraDemoRonda8.puedeSimular(esDebug: true, demoDelApi: true, fase: .pagado))
    }

    func testLaHojaDelBancoNoSeAbreSolaEnPruebasConApiDemo() {
        XCTAssertTrue(CompraDemoRonda8.omiteElBanco(esDebug: true, demoDelApi: true))
        XCTAssertFalse(CompraDemoRonda8.omiteElBanco(esDebug: false, demoDelApi: true))
        XCTAssertFalse(CompraDemoRonda8.omiteElBanco(esDebug: true, demoDelApi: false))
    }

    func testLaRutaDeConfirmacionCodificaElFolio() {
        XCTAssertEqual(CompraDemoRonda8.ruta(publicId: "BLT-ABC123"), "orders/BLT-ABC123/demo-confirm")
        XCTAssertEqual(CompraDemoRonda8.ruta(publicId: "a/b"), "orders/a%2Fb/demo-confirm")
    }

    func testLaCompilacionDeLasPruebasEsDebugYReleaseNoLoEs() {
        #if DEBUG
        XCTAssertTrue(CompraDemoRonda8.esCompilacionDebug)
        #else
        XCTAssertFalse(CompraDemoRonda8.esCompilacionDebug)
        #endif
    }
}

// MARK: Red simulada (solo DEBUG)

#if DEBUG

final class CompradorR8RedSimuladaTests: XCTestCase {

    /// Cuenta las veces que el cliente avisó «sesión vencida».
    private final class Cuenta: @unchecked Sendable {
        private let cerrojo = NSLock()
        private var valor = 0
        func sumar() { cerrojo.lock(); valor += 1; cerrojo.unlock() }
        var total: Int { cerrojo.lock(); defer { cerrojo.unlock() }; return valor }
    }

    override func tearDown() {
        UserDefaults.standard.removeObject(forKey: RedSimulada.clave)
        super.tearDown()
    }

    private func encender(_ modo: String) {
        UserDefaults.standard.set(modo, forKey: RedSimulada.clave)
    }

    private func clienteSinRed() -> ApiClient {
        // Puerto 9 (discard): rechaza al instante, así lo que NO se simula falla como conexión caída y sin esperar.
        ApiClient(base: URL(string: "http://127.0.0.1:9/api/v1")!)
    }

    // MARK: Decisión pura

    func testLosCuatroModosSeLeenPorSuNombre() {
        XCTAssertEqual(ModoRedSimulada.allCases.count, 4)
        XCTAssertEqual(RedSimulada.modo(de: "sin-senal"), .sinSenal)
        XCTAssertEqual(RedSimulada.modo(de: "error"), .error)
        XCTAssertEqual(RedSimulada.modo(de: "lento"), .lento)
        XCTAssertEqual(RedSimulada.modo(de: "vencida"), .vencida)
        XCTAssertEqual(RedSimulada.modo(de: "  Sin-Senal \n"), .sinSenal)
        XCTAssertNil(RedSimulada.modo(de: "otro"))
        XCTAssertNil(RedSimulada.modo(de: ""))
        XCTAssertNil(RedSimulada.modo(de: nil))
    }

    func testElModoSaleDelArgumentoDeArranqueYSinEllosDelEntorno() throws {
        let suite = "bt.redsimulada.pruebas"
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        defer { defaults.removePersistentDomain(forName: suite) }
        XCTAssertNil(RedSimulada.modoActual(defaults: defaults, entorno: [:]))
        XCTAssertEqual(RedSimulada.modoActual(defaults: defaults, entorno: ["BT_SIMULAR_RED": "lento"]), .lento)
        defaults.set("error", forKey: RedSimulada.clave)
        XCTAssertEqual(RedSimulada.modoActual(defaults: defaults, entorno: ["BT_SIMULAR_RED": "lento"]), .error)
        defaults.set("basura", forKey: RedSimulada.clave)
        XCTAssertEqual(RedSimulada.modoActual(defaults: defaults, entorno: ["BT_SIMULAR_RED": "lento"]), .lento)
    }

    func testLasRutasDeSesionYDeArranqueNuncaSeSimulan() {
        for ruta in ["auth/me", "/auth/login", "auth/register", "auth/social/nonce", "tenant/current", "/tenant/current", "health",
                     "auth/me?x=1", "https://api.ejemplo.com/api/v1/auth/me", "https://api.ejemplo.com/api/v1/tenant/current", ""] {
            XCTAssertTrue(RedSimulada.esRutaExenta(ruta), ruta)
            for modo in ModoRedSimulada.allCases {
                XCTAssertNil(RedSimulada.decide(modo: modo, ruta: ruta, requiereSesion: true), "\(modo) en \(ruta)")
            }
        }
    }

    func testLasDemasRutasSiSeSimulan() {
        for ruta in ["orders/mine/wallet", "/orders/mine", "discovery/events", "season/public/pumas", "waitlist/claim/ci-espera",
                     "payments/config", "pricing/calculate-cart", "https://api.ejemplo.com/api/v1/discovery/events"] {
            XCTAssertFalse(RedSimulada.esRutaExenta(ruta), ruta)
            for modo in ModoRedSimulada.allCases {
                XCTAssertEqual(RedSimulada.decide(modo: modo, ruta: ruta, requiereSesion: true), modo, "\(modo) en \(ruta)")
            }
        }
    }

    func testSinModoNadaSeSimulaYVencidaSoloAplicaConSesion() {
        XCTAssertNil(RedSimulada.decide(modo: nil, ruta: "orders/mine", requiereSesion: true))
        XCTAssertNil(RedSimulada.decide(modo: .vencida, ruta: "discovery/events", requiereSesion: false))
        XCTAssertEqual(RedSimulada.decide(modo: .error, ruta: "discovery/events", requiereSesion: false), .error)
        XCTAssertEqual(RedSimulada.decide(modo: .sinSenal, ruta: "discovery/events", requiereSesion: false), .sinSenal)
        XCTAssertEqual(RedSimulada.decide(modo: .lento, ruta: "discovery/events", requiereSesion: false), .lento)
    }

    func testElErrorSimuladoEsUnServidorCaidoEnEspanolYElOtroUnaSesionVencida() {
        let servidor = RedSimulada.errorDeServidor()
        XCTAssertEqual(servidor.codigo, 500)
        XCTAssertFalse(servidor.esSinSenal)
        XCTAssertEqual(servidor.mensaje, "El servidor no responde. Inténtalo en un momento.")
        let vencida = RedSimulada.errorNoAutorizado()
        XCTAssertTrue(vencida.esNoAutorizado)
        XCTAssertEqual(vencida.mensaje, "Tu sesión venció. Vuelve a entrar.")
        XCTAssertEqual(RedSimulada.esperaSinSenalNs, 300_000_000)
        XCTAssertEqual(RedSimulada.esperaLentoNs, 120_000_000_000)
    }

    // MARK: El cliente con la bandera encendida

    func testSinSenalFallaComoUnaConexionCaida() async {
        encender("sin-senal")
        let inicio = Date()
        do {
            _ = try await clienteSinRed().get("orders/mine/wallet")
            XCTFail("Debió fallar")
        } catch {
            XCTAssertEqual(error as? ApiError, ApiError.sinConexion)
            XCTAssertGreaterThanOrEqual(Date().timeIntervalSince(inicio), 0.25, "espera ~300 ms antes de fallar")
        }
    }

    func testErrorFallaComoUnHttp500ConMensajeGenerico() async {
        encender("error")
        do {
            _ = try await clienteSinRed().get("discovery/events", auth: false)
            XCTFail("Debió fallar")
        } catch {
            let api = error as? ApiError
            XCTAssertEqual(api?.codigo, 500)
            XCTAssertEqual(api?.mensajeServidor, "Internal server error")
            XCTAssertEqual(api?.mensaje, "El servidor no responde. Inténtalo en un momento.")
        }
    }

    func testVencidaFallaComoUn401YAvisaALaSesion() async {
        encender("vencida")
        let cuenta = Cuenta()
        let cliente = clienteSinRed()
        cliente.alNoAutorizado = { cuenta.sumar() }
        do {
            _ = try await cliente.get("orders/mine/wallet")
            XCTFail("Debió fallar")
        } catch {
            XCTAssertEqual((error as? ApiError)?.codigo, 401)
        }
        XCTAssertEqual(cuenta.total, 1)
        // Una llamada pública no tiene sesión que vencer: sigue su camino (aquí, sin servidor, falla como conexión caída).
        do {
            _ = try await cliente.get("discovery/events", auth: false)
            XCTFail("Debió fallar")
        } catch {
            XCTAssertEqual((error as? ApiError)?.codigo, 0)
        }
        XCTAssertEqual(cuenta.total, 1, "una llamada pública no cierra la sesión")
    }

    func testLasRutasDeSesionSiLlegaranAlServidorAunqueHayaModo() async {
        for modo in ["sin-senal", "error", "vencida"] {
            encender(modo)
            do {
                _ = try await clienteSinRed().get("auth/me")
                XCTFail("Sin servidor debió fallar (\(modo))")
            } catch {
                // Falló la conexión REAL (código 0), no la simulada de 500 ni de 401.
                XCTAssertEqual((error as? ApiError)?.codigo, 0, modo)
            }
        }
    }

    func testLentoSeDetieneAlCancelarLaTarea() async throws {
        encender("lento")
        let cliente = clienteSinRed()
        let tarea = Task { () -> Bool in
            do {
                _ = try await cliente.get("discovery/events", auth: false)
                return false
            } catch {
                return error is CancellationError
            }
        }
        try await Task.sleep(nanoseconds: 100_000_000)
        tarea.cancel()
        let fueCancelacion: Bool = await tarea.value
        XCTAssertTrue(fueCancelacion, "al irse la pantalla, la espera simulada termina y no manda nada")
    }

    func testSinBanderaElClienteNoSimulaNada() async {
        UserDefaults.standard.removeObject(forKey: RedSimulada.clave)
        do {
            _ = try await clienteSinRed().get("discovery/events", auth: false)
            XCTFail("Sin servidor debió fallar")
        } catch {
            XCTAssertEqual((error as? ApiError)?.codigo, 0)
        }
    }
}

#endif
