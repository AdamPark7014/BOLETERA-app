import XCTest

@testable import BlackTicket

// M-EVENTOS (iOS): las hojas de venta (fases, tipos de comprador, canales y artistas). Las reglas de negocio ya se prueban en
// `AdminEventosTests`; aquí se prueba cómo se escribe cada fila, aviso y valor, con los mismos textos que Android.

final class AdminEvVentaFasesTests: XCTestCase {

    private func fase(estado: String = "ACTIVE", descuento: Double? = 15) -> AdminEvFase {
        AdminEvFase(
            id: "f1", nombre: "Preventa Banamex", tipo: "PRESALE", codigo: "", abreIso: "2027-02-01T16:00:00.000Z",
            cierraIso: "2027-02-10T05:59:00.000Z", estado: estado, descuento: descuento, maximoPorOrden: nil, notas: "")
    }

    func testLaFilaDeUnaFaseDiceTipoEstadoYVentanaEnLaHoraDelRecinto() {
        let f: AdminEvFase = fase()
        XCTAssertEqual(AdminEvVentaReglas.tituloDeFase(f), "Preventa Banamex")
        XCTAssertEqual(
            AdminEvVentaReglas.subtituloDeFase(f, zonaId: "America/Mexico_City"),
            "Preventa · Activa\nlun 1 feb 10:00 a. m. → mar 9 feb 11:59 p. m.")
    }

    func testUnaFaseSinEstadoNiFechasSoloDiceSuTipo() {
        let sinNada = AdminEvFase(
            id: "f2", nombre: "  ", tipo: "DOOR", codigo: "", abreIso: "", cierraIso: "", estado: "", descuento: nil,
            maximoPorOrden: nil, notas: "")
        XCTAssertEqual(AdminEvVentaReglas.tituloDeFase(sinNada), "Puerta")
        XCTAssertEqual(AdminEvVentaReglas.subtituloDeFase(sinNada, zonaId: "America/Mexico_City"), "Puerta")
    }

    func testElDescuentoSeEscribeSinCerosDeMasYSoloSiHay() {
        XCTAssertEqual(AdminEvVentaReglas.descuentoTexto(15), "\u{2212}15 %")
        XCTAssertEqual(AdminEvVentaReglas.descuentoTexto(12.5), "\u{2212}12.5 %")
        XCTAssertNil(AdminEvVentaReglas.descuentoTexto(0))
        XCTAssertNil(AdminEvVentaReglas.descuentoTexto(nil))
    }

    func testLosTiposDeFaseSonLosQueEntiendeElServidor() {
        XCTAssertEqual(
            AdminEvVentaReglas.tiposDeFase.map { (o: AdminEvVentaOpcion) -> String in o.id },
            ["PRESALE", "MEMBERS", "PUBLIC", "LAST_MINUTE", "DOOR"])
        XCTAssertEqual(AdminEvVentaReglas.tiposDeFase[0].nombre, "Preventa")
    }

    func testElMensajeDeLaVentanaUsaElDelServidorOUnoPropio() {
        XCTAssertEqual(AdminEvVentaReglas.mensajeDeVentana(AdminEvVentana(permitida: false, mensaje: " No hay fase activa ")), "No hay fase activa")
        XCTAssertEqual(
            AdminEvVentaReglas.mensajeDeVentana(AdminEvVentana(permitida: false, mensaje: "")),
            "Ahora mismo no hay una fase de venta abierta.")
    }

    func testLaFaseNuevaAbreAhoraYCierraEnDosDias() throws {
        let ahora: Date = try XCTUnwrap(AdminEvFecha.instante("2027-02-01T16:00:00.000Z"))
        let f: AdminEvFaseParaGuardar = AdminEvVentaReglas.faseNueva(
            ahora: ahora, zonaId: "America/Mexico_City", inicioLocal: "2027-03-14T20:00")
        XCTAssertEqual(f.tipo, "PRESALE")
        XCTAssertEqual(f.nombre, "")
        XCTAssertEqual(f.abre, "2027-02-01T10:00")
        XCTAssertEqual(f.cierra, "2027-02-03T10:00")
        // Una fase nueva ya trae fechas válidas: lo único que falta es el nombre.
        XCTAssertEqual(Set(AdminEvEdicion.faltasDeFase(f, inicioDelEvento: "2027-03-14T20:00").keys), ["nombre"])
    }

    func testLaFaseNuevaNoCierraDespuesDeQueEmpieceElEvento() throws {
        let ahora: Date = try XCTUnwrap(AdminEvFecha.instante("2027-02-01T16:00:00.000Z"))
        let cerca: AdminEvFaseParaGuardar = AdminEvVentaReglas.faseNueva(
            ahora: ahora, zonaId: "America/Mexico_City", inicioLocal: "2027-02-02T20:00")
        XCTAssertEqual(cerca.cierra, "2027-02-02T20:00")
        let sinEvento: AdminEvFaseParaGuardar = AdminEvVentaReglas.faseNueva(ahora: ahora, zonaId: "America/Mexico_City", inicioLocal: "")
        XCTAssertEqual(sinEvento.cierra, "2027-02-03T10:00")
        let yaEmpezo: AdminEvFaseParaGuardar = AdminEvVentaReglas.faseNueva(
            ahora: ahora, zonaId: "America/Mexico_City", inicioLocal: "2027-01-01T20:00")
        XCTAssertEqual(yaEmpezo.cierra, "2027-02-03T10:00")
    }

    func testSoloSeQuedanLosDigitosYElLargo() {
        XCTAssertEqual(AdminEvVentaReglas.soloDigitos("12a3456", maximo: 3), "123")
        XCTAssertEqual(AdminEvVentaReglas.soloDigitos("  7 ", maximo: 3), "7")
        XCTAssertEqual(AdminEvVentaReglas.soloDigitos("abc", maximo: 3), "")
        XCTAssertEqual(AdminEvVentaReglas.soloDigitos("99", maximo: 0), "")
    }
}

final class AdminEvVentaTiposTests: XCTestCase {

    private func tipo(activo: Bool, vendidos: Int) -> AdminEvTipoDeComprador {
        AdminEvTipoDeComprador(
            id: "t1", nombre: "INAPAM", descuento: 50, zonas: [], maximoPorCompra: nil, soloConGeneral: false, notaDePuerta: "",
            activo: activo, vendidos: vendidos, tieneOrdenes: vendidos > 0)
    }

    func testLaFilaDeUnTipoDiceSiSeOfreceYCuantosSeVendieron() {
        XCTAssertEqual(AdminEvVentaReglas.subtituloDeTipo(tipo(activo: true, vendidos: 7)), "Activo · 7 vendidos")
        XCTAssertEqual(AdminEvVentaReglas.subtituloDeTipo(tipo(activo: false, vendidos: 1)), "En pausa · 1 vendido")
        XCTAssertEqual(AdminEvVentaReglas.subtituloDeTipo(tipo(activo: true, vendidos: 0)), "Activo · 0 vendidos")
        XCTAssertEqual(AdminEvVentaReglas.descuentoDeTipo(tipo(activo: true, vendidos: 0)), "\u{2212}50 %")
    }

    func testDosZonasConElMismoNombreSeDistinguenPorSuClave() {
        let zonas: [AdminEvZonaEditable] = [
            AdminEvZonaEditable(id: "z1", nombre: "VIP", clave: "vip-izq", precio: 1, cupo: 1, restantes: 1, vendidos: 0, aLaVenta: true),
            AdminEvZonaEditable(id: "z2", nombre: "VIP", clave: "vip-der", precio: 1, cupo: 1, restantes: 1, vendidos: 0, aLaVenta: true),
            AdminEvZonaEditable(id: "z3", nombre: "General", clave: "general", precio: 1, cupo: 1, restantes: 1, vendidos: 0, aLaVenta: true),
        ]
        let etiquetas: [String: String] = AdminEvVentaReglas.etiquetasDeZonas(zonas)
        XCTAssertEqual(etiquetas["z1"], "VIP · vip-izq")
        XCTAssertEqual(etiquetas["z2"], "VIP · vip-der")
        XCTAssertEqual(etiquetas["z3"], "General")
    }

    func testMarcarUnaZonaLaAgregaYVolverATocarlaLaQuita() {
        XCTAssertEqual(AdminEvVentaReglas.alternarZona(["a"], "b"), ["a", "b"])
        XCTAssertEqual(AdminEvVentaReglas.alternarZona(["a", "b"], "a"), ["b"])
        XCTAssertEqual(AdminEvVentaReglas.alternarZona([], "a"), ["a"])
        XCTAssertEqual(AdminEvVentaReglas.alternarZona(["a"], "a"), [])
    }
}

final class AdminEvVentaCanalesTests: XCTestCase {

    func testLasCajasVaciasCuentanComoCeroYElTotalSeEscribeEnVivo() {
        let c: AdminEvCanales = AdminEvVentaReglas.canalesDeTextos(web: "70", taquilla: "20", api: "")
        XCTAssertEqual(c, AdminEvCanales(web: 70, taquilla: 20, api: 0))
        XCTAssertEqual(AdminEvVentaReglas.totalDeCanales(c), "Suman 90 %")
        XCTAssertEqual(AdminEvVentaReglas.apoyoDeCanales(c), "Faltan 10 %")
        XCTAssertEqual(AdminEvVentaReglas.avisoDeCanales(c), "Tienen que sumar 100 %. Ahora suman 90 %.")
    }

    func testSiSobraSeDiceCuantoYSiSumaCienNoHayAviso() {
        let de: AdminEvCanales = AdminEvVentaReglas.canalesDeTextos(web: "60", taquilla: "30", api: "20")
        XCTAssertEqual(AdminEvVentaReglas.apoyoDeCanales(de), "Sobran 10 %")
        XCTAssertEqual(AdminEvVentaReglas.avisoDeCanales(de), "Tienen que sumar 100 %. Ahora suman 110 %.")
        let bien: AdminEvCanales = AdminEvVentaReglas.canalesDeTextos(web: "70", taquilla: "30", api: "0")
        XCTAssertTrue(bien.suma100)
        XCTAssertEqual(AdminEvVentaReglas.apoyoDeCanales(bien), "Todo repartido")
        XCTAssertNil(AdminEvVentaReglas.avisoDeCanales(bien))
    }

    func testLosRepartosComunesSonLosDelModeloYSumanCien() {
        XCTAssertEqual(AdminEvVentaReglas.repartosDeCanales.count, 3)
        XCTAssertEqual(Set(AdminEvVentaReglas.repartosDeCanales.map { (r: AdminEvVentaReparto) -> String in r.id }).count, 3)
        XCTAssertTrue(AdminEvVentaReglas.repartosDeCanales.allSatisfy { (r: AdminEvVentaReparto) -> Bool in r.canales.suma100 })
        XCTAssertEqual(AdminEvVentaReglas.repartosDeCanales[0].nombre, "Solo web y app")
    }
}

final class AdminEvVentaArtistasTests: XCTestCase {

    private func artista(_ id: String, _ papel: String) -> AdminEvArtista {
        AdminEvArtista(artistaId: id, nombre: "Artista \(id)", imagen: nil, papel: papel)
    }

    private let catalogo: [AdminEvArtistaDeCatalogo] = [
        AdminEvArtistaDeCatalogo(id: "a1", nombre: "Ana", imagen: nil, genero: ""),
        AdminEvArtistaDeCatalogo(id: "a2", nombre: "Beto", imagen: nil, genero: "Rock"),
        AdminEvArtistaDeCatalogo(id: "a3", nombre: "Álvaro", imagen: nil, genero: ""),
    ]

    func testElCatalogoNoOfreceALosQueYaEstanEnElCartel() {
        let enLista: [AdminEvArtista] = [artista("a1", "HEADLINER")]
        let todos: [AdminEvArtistaDeCatalogo] = AdminEvVentaReglas.disponibles(catalogo: catalogo, enLista: enLista, busqueda: "")
        XCTAssertEqual(todos.map { (c: AdminEvArtistaDeCatalogo) -> String in c.id }, ["a2", "a3"])
        let uno: [AdminEvArtistaDeCatalogo] = AdminEvVentaReglas.disponibles(catalogo: catalogo, enLista: enLista, busqueda: "", limite: 1)
        XCTAssertEqual(uno.count, 1)
    }

    func testLaBusquedaNoDistingueMayusculasNiAcentos() {
        let r: [AdminEvArtistaDeCatalogo] = AdminEvVentaReglas.disponibles(catalogo: catalogo, enLista: [], busqueda: "  alva ")
        XCTAssertEqual(r.map { (c: AdminEvArtistaDeCatalogo) -> String in c.id }, ["a3"])
        let ninguno: [AdminEvArtistaDeCatalogo] = AdminEvVentaReglas.disponibles(catalogo: catalogo, enLista: [], busqueda: "zzz")
        XCTAssertTrue(ninguno.isEmpty)
    }

    func testTocarUnArtistaCambiaSuPapelYUnLugarQueNoExisteNoHaceNada() {
        let lista: [AdminEvArtista] = [artista("a1", "HEADLINER"), artista("a2", "SUPPORT")]
        let cambiada: [AdminEvArtista] = AdminEvVentaReglas.conPapelAlternado(lista, indice: 1)
        XCTAssertEqual(cambiada.map { (a: AdminEvArtista) -> String in a.papel }, ["HEADLINER", "HEADLINER"])
        let devuelta: [AdminEvArtista] = AdminEvVentaReglas.conPapelAlternado(cambiada, indice: 0)
        XCTAssertEqual(devuelta[0].papel, "SUPPORT")
        XCTAssertEqual(AdminEvVentaReglas.conPapelAlternado(lista, indice: 5), lista)
        XCTAssertEqual(AdminEvVentaReglas.conPapelAlternado(lista, indice: -1), lista)
    }

    func testQuitarUnArtistaRespetaElOrdenDeLosDemas() {
        let lista: [AdminEvArtista] = [artista("a1", "HEADLINER"), artista("a2", "SUPPORT"), artista("a3", "SUPPORT")]
        XCTAssertEqual(
            AdminEvVentaReglas.sinArtista(lista, indice: 1).map { (a: AdminEvArtista) -> String in a.artistaId }, ["a1", "a3"])
        XCTAssertEqual(AdminEvVentaReglas.sinArtista(lista, indice: 3), lista)
    }

    func testCadaArtistaConoceSuLugarYElTopeEsDeTreinta() {
        let lista: [AdminEvArtista] = [artista("a1", "HEADLINER"), artista("a2", "SUPPORT")]
        let conLugar: [AdminEvVentaArtistaConIndice] = AdminEvVentaReglas.conIndice(lista)
        XCTAssertEqual(conLugar.map { (x: AdminEvVentaArtistaConIndice) -> Int in x.indice }, [0, 1])
        XCTAssertEqual(conLugar.map { (x: AdminEvVentaArtistaConIndice) -> String in x.id }, ["a1", "a2"])
        let veintinueve: [AdminEvArtista] = (0..<29).map { (i: Int) -> AdminEvArtista in artista("x\(i)", "SUPPORT") }
        XCTAssertFalse(AdminEvVentaReglas.estaLlena(veintinueve))
        XCTAssertTrue(AdminEvVentaReglas.estaLlena(veintinueve + [artista("y", "SUPPORT")]))
        XCTAssertEqual(AdminEvVentaReglas.avisoDeTope, "Ya son 30 artistas: ese es el máximo.")
    }

    func testElPapelSeDiceConLaPistaDeQueSeToca() {
        XCTAssertEqual(AdminEvVentaReglas.textoDelPapel("HEADLINER"), "Estelar · toca para cambiar")
        XCTAssertEqual(AdminEvVentaReglas.textoDelPapel("SUPPORT"), "Abridor · toca para cambiar")
    }
}
