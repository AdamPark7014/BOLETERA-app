import SwiftUI
import XCTest
@testable import BlackTicket

// Pruebas de la ronda 3 del capataz para el comprador (port de `LogicaCompradorTest.kt`, bloque de la ronda 3):
// niveles de la ficha resumidos y en rejilla, dirección sin ciudad repetida, nombre de cada boleto dentro de su
// grupo, cifras del Perfil (solo las que tienen datos) y las cuentas del panel (riel, columnas, celda).
// Solo tipos puros: nada de red ni de pantalla. Las clases de ancho y la letra grande las cubre `AdaptableTests`;
// aquí solo se prueban las cuentas propias del comprador.

// MARK: Muestras

/// Sábado 12 de diciembre de 2026, 12:00 en la Ciudad de México (18:00 UTC; en diciembre México es UTC−6).
private let r3Ahora: Date = Formato.fecha("2026-12-12T18:00:00.000Z") ?? Date(timeIntervalSince1970: 0)

private func r3Oferta(_ id: String, _ nombre: String, _ precio: Double, quedan: Int? = nil) -> Oferta {
    Oferta(
        id: id, name: nombre, zone: nil, basePrice: precio, allInPrice: precio, remainingQuantity: quedan,
        isAvailable: true, minAge: nil, buyerTypePrices: [], desglose: nil, maxPerOrder: nil, minPerOrder: nil
    )
}

/// Agrupa las ofertas como lo hace la ficha y devuelve el primer nivel.
private func r3Nivel(_ ofertas: [Oferta]) throws -> CompradorNivel {
    let niveles: [CompradorNivel] = CompradorLogica.agruparZonas(ofertas)
    return try XCTUnwrap(niveles.first)
}

private func r3VeinteSecciones(precio: Double = 982.80) throws -> CompradorNivel {
    var ofertas: [Oferta] = []
    for numero in 301...320 {
        ofertas.append(r3Oferta("z\(numero)", "Nivel 300 · \(numero)", precio))
    }
    return try r3Nivel(ofertas)
}

private func r3Decodificar<T: Decodable>(_ tipo: T.Type, _ json: String) throws -> T {
    try JSONDecoder().decode(tipo, from: Data(json.utf8))
}

private func r3Boleto(codigo: String, estado: String = "SOLD") throws -> WalletTicket {
    let json = #"{"id":"t-\#(codigo)","code":"BLT-\#(codigo)","signingKey":"aabbcc","status":"\#(estado)","section":"Platea"}"#
    return try r3Decodificar(WalletTicket.self, json)
}

private func r3Cartera(_ folio: String, evento clave: String, inicio: String, boletos: [WalletTicket]) throws -> Wallet {
    let json = #"{"id":"\#(clave)","title":"Evento \#(clave)","startsAt":"\#(inicio)","venue":"Foro Sol"}"#
    let eventoWallet: WalletEvent = try r3Decodificar(WalletEvent.self, json)
    return Wallet(publicId: folio, event: eventoWallet, rotationSeconds: 30, tickets: boletos)
}

private func r3Venta(_ id: String, _ estado: String) throws -> ReventaMiVenta {
    let json = #"{"id":"\#(id)","status":"\#(estado)","askingPrice":500,"event":{"title":"Evento"}}"#
    return try r3Decodificar(ReventaMiVenta.self, json)
}

// MARK: Niveles de la ficha

final class CompradorRonda3NivelesTests: XCTestCase {

    func testUnNivelDeVeinteZonasIgualesSeResumeYSeMuestraComoRejilla() throws {
        let nivel: CompradorNivel = try r3VeinteSecciones()
        XCTAssertTrue(nivel.comoRejilla)
        XCTAssertEqual(nivel.disponibles, 20)
        XCTAssertEqual(CompradorLogica.resumenNivel(nivel), "20 secciones · desde $982.80")
        XCTAssertEqual(CompradorLogica.descripcionNivel(nivel), "Nivel 300 · 20 secciones · desde $982.80")
        let primera: CompradorZona = try XCTUnwrap(nivel.zonas.first)
        XCTAssertEqual(CompradorLogica.etiquetaRejilla(primera), "301")
    }

    func testLaRejillaSoloSeUsaConZonasNumeradasDelMismoPrecio() throws {
        // Con precios distintos cada fila lleva el suyo: no hay rejilla.
        var distintas: [Oferta] = []
        for numero in 301...310 {
            distintas.append(r3Oferta("z\(numero)", "Nivel 300 · \(numero)", 900 + Double(numero)))
        }
        XCTAssertFalse(try r3Nivel(distintas).comoRejilla)

        // Pocas zonas se listan una por una.
        let pocas: [Oferta] = [
            r3Oferta("1", "Nivel 300 · 301", 900),
            r3Oferta("2", "Nivel 300 · 302", 900),
        ]
        XCTAssertFalse(try r3Nivel(pocas).comoRejilla)

        // Seis zonas todavía no son rejilla (el umbral es «más de seis»).
        var seis: [Oferta] = []
        for numero in 301...306 {
            seis.append(r3Oferta("s\(numero)", "Nivel 300 · \(numero)", 900))
        }
        XCTAssertFalse(try r3Nivel(seis).comoRejilla)

        // Zonas con nombre (no número) tampoco.
        var nombradas: [Oferta] = []
        for numero in 1...8 {
            nombradas.append(r3Oferta("p\(numero)", "Palco · Norte \(numero)", 900))
        }
        XCTAssertFalse(try r3Nivel(nombradas).comoRejilla)
    }

    func testElResumenDelNivelDiceAgotadoOUnaSeccion() throws {
        let una: CompradorNivel = try r3Nivel([r3Oferta("1", "Pista General", 800)])
        XCTAssertEqual(CompradorLogica.resumenNivel(una), "1 sección · $800.00")

        let agotada: CompradorNivel = try r3Nivel([r3Oferta("1", "Pista General", 800, quedan: 0)])
        XCTAssertEqual(CompradorLogica.resumenNivel(agotada), "Agotado")

        // Algunas agotadas: se cuentan solo las que quedan.
        let mixta: CompradorNivel = try r3Nivel([
            r3Oferta("1", "Nivel 200 · 201", 700, quedan: 0),
            r3Oferta("2", "Nivel 200 · 202", 700),
            r3Oferta("3", "Nivel 200 · 203", 700),
        ])
        XCTAssertEqual(mixta.disponibles, 2)
        XCTAssertEqual(CompradorLogica.resumenNivel(mixta), "2 secciones · desde $700.00")
    }

    func testLaEtiquetaDeRejillaCaeAlNivelCuandoNoHayDetalle() throws {
        let pista: CompradorNivel = try r3Nivel([r3Oferta("1", "Pista General", 800)])
        let zona: CompradorZona = try XCTUnwrap(pista.zonas.first)
        XCTAssertEqual(CompradorLogica.etiquetaRejilla(zona), "Pista General")
    }
}

// MARK: Dirección

final class CompradorRonda3DireccionTests: XCTestCase {

    func testLaDireccionNoRepiteLaCiudad() {
        XCTAssertEqual(
            CompradorLogica.direccionSinRepetir("Av. Reforma 1, Monterrey, N. L.", "Monterrey"),
            "Av. Reforma 1, Monterrey, N. L."
        )
        XCTAssertEqual(CompradorLogica.direccionSinRepetir("Av. Reforma 1", "Puebla"), "Av. Reforma 1, Puebla")
    }

    func testConOSinAcentosOMayusculasEsLaMismaCiudad() {
        XCTAssertEqual(
            CompradorLogica.direccionSinRepetir("Calle 5, Mérida, Yuc.", "Merida"),
            "Calle 5, Mérida, Yuc."
        )
        XCTAssertEqual(
            CompradorLogica.direccionSinRepetir("Calle 5, MÉRIDA, Yuc.", "mérida"),
            "Calle 5, MÉRIDA, Yuc."
        )
    }

    func testSinDireccionOSinCiudadDevuelveLoQueHay() {
        XCTAssertEqual(CompradorLogica.direccionSinRepetir(nil, "Puebla"), "Puebla")
        XCTAssertEqual(CompradorLogica.direccionSinRepetir("Calle 5", " "), "Calle 5")
        XCTAssertEqual(CompradorLogica.direccionSinRepetir("  ", "Puebla"), "Puebla")
        XCTAssertNil(CompradorLogica.direccionSinRepetir(nil, nil))
        XCTAssertNil(CompradorLogica.direccionSinRepetir(" ", ""))
    }
}

// MARK: Boletos

final class CompradorRonda3BoletosTests: XCTestCase {

    func testCadaBoletoSeNombraConSuLugarEnElGrupo() {
        XCTAssertEqual(CompradorLogica.etiquetaBoleto(2, de: 3), "Boleto 2 de 3")
        XCTAssertEqual(CompradorLogica.etiquetaBoleto(1, de: 3), "Boleto 1 de 3")
        XCTAssertEqual(CompradorLogica.etiquetaBoleto(1, de: 1), "Tu boleto")
    }
}

// MARK: Perfil

final class CompradorRonda3PerfilTests: XCTestCase {

    private func carteras() throws -> [Wallet] {
        [
            // Un evento próximo con dos boletos vigentes.
            try r3Cartera(
                "mine:1", evento: "a", inicio: "2027-01-02T02:00:00.000Z",
                boletos: [try r3Boleto(codigo: "D899"), try r3Boleto(codigo: "2660")]
            ),
            // Un evento pasado al que sí entró (boleto escaneado).
            try r3Cartera(
                "mine:2", evento: "viejo", inicio: "2026-11-01T02:00:00.000Z",
                boletos: [try r3Boleto(codigo: "0002", estado: "USED")]
            ),
            // Otro pasado al que no fue.
            try r3Cartera(
                "mine:3", evento: "perdido", inicio: "2026-10-01T02:00:00.000Z",
                boletos: [try r3Boleto(codigo: "0003", estado: "SOLD")]
            ),
        ]
    }

    func testUnaPersonaNuevaNoVeCifrasEnCero() {
        XCTAssertTrue(CompradorLogica.cifrasComprador(carteras: [], ahora: r3Ahora, ventasActivas: 0).isEmpty)
    }

    func testSoloSeContaronLosEventosPasadosConBoletoEscaneado() throws {
        let lista: [Wallet] = try carteras()
        XCTAssertEqual(CompradorLogica.eventosAsistidos(lista, ahora: r3Ahora), 1)
        XCTAssertEqual(CompradorLogica.eventosAsistidos([], ahora: r3Ahora), 0)
    }

    func testLasCifrasSoloEnsenanLoQueTieneDatos() throws {
        let lista: [Wallet] = try carteras()
        let cifras: [CifraPerfil] = CompradorLogica.cifrasComprador(carteras: lista, ahora: r3Ahora, ventasActivas: 0)
        XCTAssertEqual(cifras.count, 2)
        XCTAssertEqual(cifras[0], CifraPerfil(valor: "2", etiqueta: "Boletos próximos"))
        XCTAssertEqual(cifras[1], CifraPerfil(valor: "1", etiqueta: "Evento asistido"))

        let conVentas: [CifraPerfil] = CompradorLogica.cifrasComprador(carteras: lista, ahora: r3Ahora, ventasActivas: 2)
        XCTAssertEqual(conVentas.count, 3)
        XCTAssertEqual(conVentas[2], CifraPerfil(valor: "2", etiqueta: "Ventas activas"))
    }

    func testLasEtiquetasVanEnSingularConUno() {
        let una: [CifraPerfil] = CompradorLogica.cifrasComprador(carteras: [], ahora: r3Ahora, ventasActivas: 1)
        XCTAssertEqual(una.count, 1)
        XCTAssertEqual(una.first?.etiqueta, "Venta activa")
        XCTAssertEqual(una.first?.valor, "1")
    }

    func testSoloLosAnunciosPublicadosCuentanComoVentasActivas() throws {
        let ventas: [ReventaMiVenta] = [
            try r3Venta("l1", "ACTIVE"),
            try r3Venta("l2", "SOLD"),
            try r3Venta("l3", "CANCELLED"),
            try r3Venta("l4", "active"),
        ]
        XCTAssertEqual(CompradorLogica.ventasActivas(ventas), 2)
        XCTAssertEqual(CompradorLogica.ventasActivas([]), 0)
    }

    func testElSubtituloDeLaFilaDeVentasDiceCuantosHay() {
        XCTAssertEqual(CompradorLogica.subtituloVentas(activas: 0), "Boletos que pusiste a la venta")
        XCTAssertEqual(CompradorLogica.subtituloVentas(activas: 1), "1 anuncio activo")
        XCTAssertEqual(CompradorLogica.subtituloVentas(activas: 3), "3 anuncios activos")
    }
}

// MARK: Panel del comprador (riel y columnas)

final class CompradorRonda3MedidasTests: XCTestCase {

    func testIphoneVerticalNoUsaRielYVaEnUnaColumna() {
        let total: MedidasBT = MedidasBT(ancho: 390, alto: 844)
        XCTAssertFalse(total.usaRiel)
        let panel: MedidasBT = CompradorMedidas.panel(de: total, tamano: .large)
        XCTAssertEqual(panel.ancho, 390, accuracy: 0.001, "Sin riel el panel es toda la ventana")
        XCTAssertEqual(CompradorMedidas.columnas(panel: panel.ancho), 1)
        XCTAssertFalse(panel.dosPaneles)
    }

    func testIpadVerticalLlevaRielYDosColumnas() {
        let total: MedidasBT = MedidasBT(ancho: 820, alto: 1180, claseRegular: true)
        XCTAssertTrue(total.usaRiel)
        let panel: MedidasBT = CompradorMedidas.panel(de: total, tamano: .large)
        XCTAssertEqual(panel.ancho, 820 - CompradorMedidas.anchoRielBase, accuracy: 0.001)
        XCTAssertEqual(CompradorMedidas.columnas(panel: panel.ancho), 2)
        XCTAssertFalse(panel.dosPaneles, "Vertical no se parte en héroe y listas")
    }

    func testIphoneAcostadoLlevaRielYDosPaneles() {
        let total: MedidasBT = MedidasBT(ancho: 844, alto: 390)
        XCTAssertTrue(total.usaRiel)
        let panel: MedidasBT = CompradorMedidas.panel(de: total, tamano: .large)
        XCTAssertEqual(panel.ancho, 844 - CompradorMedidas.anchoRielBase, accuracy: 0.001)
        XCTAssertTrue(panel.dosPaneles)
        XCTAssertEqual(CompradorMedidas.columnas(panel: panel.ancho), 2)
    }

    func testEnUnMonitorGrandeLasColumnasSeTopanAlAnchoDelContenido() {
        // 1366 − riel = 1278 pt, pero el contenido se queda en 1,040 pt: tres columnas, no más ancho.
        XCTAssertEqual(CompradorMedidas.columnas(panel: 1278), 3)
        XCTAssertEqual(CompradorMedidas.columnas(panel: 5000), 3)
        let celda: CGFloat = CompradorMedidas.anchoDeCelda(panel: 1278, columnas: 3, separacion: 16)
        // (1,040 − 2 × 16 de margen − 2 × 16 entre celdas) ÷ 3.
        XCTAssertEqual(celda, (1040 - 32 - 32) / 3, accuracy: 0.001)
    }

    func testElRielCreceConLaLetraGrandePeroConTope() {
        XCTAssertEqual(CompradorMedidas.anchoRiel(.large), CompradorMedidas.anchoRielBase, accuracy: 0.001)
        XCTAssertGreaterThan(CompradorMedidas.anchoRiel(.xxxLarge), CompradorMedidas.anchoRielBase)
        XCTAssertEqual(
            CompradorMedidas.anchoRiel(.accessibility5), CompradorMedidas.anchoRielBase * 1.5, accuracy: 0.001,
            "El riel no se come la pantalla con la letra más grande"
        )
        XCTAssertEqual(
            CompradorMedidas.anchoRiel(.xSmall), CompradorMedidas.anchoRielBase, accuracy: 0.001,
            "Con letra chica no se encoge por debajo del ancho base"
        )
    }

    func testUnaCeldaNuncaTieneAnchoNegativo() {
        XCTAssertEqual(CompradorMedidas.anchoDeCelda(panel: 0, columnas: 3), 0, accuracy: 0.001)
        XCTAssertGreaterThanOrEqual(CompradorMedidas.anchoDeCelda(panel: 100, columnas: 0), 0)
    }
}
