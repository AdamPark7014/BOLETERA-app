import XCTest

@testable import BlackTicket

/// «Cancelada · dinero devuelto»: solo cuando el API manda `devolucion`; si no, la etiqueta de siempre.
final class DevolucionTests: XCTestCase {

    private let ahora: Date = Date(timeIntervalSince1970: 1_798_200_000)

    private func compra(_ json: String) throws -> Compra {
        let objeto = try JSONSerialization.jsonObject(with: Data(json.utf8))
        let crudo: [String: Any] = try XCTUnwrap(objeto as? [String: Any])
        return try XCTUnwrap(ComprasParser.compra(crudo))
    }

    func testElCompradorVeQueElDineroYaVolvioSinNombres() throws {
        let c = try compra(
            #"{"publicId":"ORD-1","status":"CANCELLED","totalAmount":"500.00","devolucion":{"monto":500,"moneda":"MXN","fecha":"2026-12-24T18:00:00.000Z"}}"#
        )
        XCTAssertEqual(c.devolucion, Devolucion(monto: 500, moneda: "MXN", fecha: "2026-12-24T18:00:00.000Z"))
        XCTAssertEqual(CuentaMaqueta.insignia(c, ahora: ahora), InsigniaDeCuenta(texto: "Cancelada · dinero devuelto", tono: .gris))
        let frase: String = try XCTUnwrap(CuentaMaqueta.fraseDeDevolucion(c, ahora: ahora))
        XCTAssertTrue(frase.hasPrefix("Devueltos "), frase)
        XCTAssertTrue(frase.hasSuffix(" por el organizador."), frase)
        XCTAssertTrue(frase.contains("500"), frase)
        XCTAssertTrue(CuentaMaqueta.subtituloDeFila(c, ahora: ahora).contains(frase))
    }

    func testSinDevolucionSeQuedaLaEtiquetaDeSiempre() throws {
        for json in [
            #"{"publicId":"ORD-2","status":"CANCELLED","totalAmount":"500.00","devolucion":null}"#,
            #"{"publicId":"ORD-3","status":"CANCELLED","totalAmount":"500.00"}"#,
        ] {
            let c = try compra(json)
            XCTAssertNil(c.devolucion)
            XCTAssertEqual(CuentaMaqueta.insignia(c, ahora: ahora).texto, "Cancelada")
            XCTAssertNil(CuentaMaqueta.fraseDeDevolucion(c, ahora: ahora))
        }
        XCTAssertEqual(AdminEtiquetas.etiquetaOrden("CANCELLED", devolucion: nil), "Cancelada")
        XCTAssertEqual(AdminEtiquetas.tonoOrden("CANCELLED", devolucion: nil), AdminEtiquetas.tonoOrden("CANCELLED"))
    }

    func testElPersonalVeQuienLaCerro() throws {
        let devolucion = #""devolucion":{"monto":1250.5,"moneda":"MXN","fecha":"2026-12-24T18:00:00.000Z","por":"caja@prueba.test"}"#
        let cuerpo = "{\"id\":\"a\",\"publicId\":\"ORD-1\",\"status\":\"CANCELLED\",\(devolucion)}"
        let detalle = try JSONDecoder().decode(AdminOrdenDetalle.self, from: Data(cuerpo.utf8))
        let pagina = try JSONDecoder().decode(AdminOrdenesPagina.self, from: Data("{\"data\":[\(cuerpo)]}".utf8))
        for d in [detalle.devolucion, pagina.filas.first?.devolucion] {
            XCTAssertEqual(d?.por, "caja@prueba.test")
            XCTAssertEqual(d?.monto, 1250.5)
        }
        XCTAssertEqual(
            AdminEtiquetas.etiquetaOrden("CANCELLED", devolucion: detalle.devolucion), "Cancelada · dinero devuelto")
        // Neutro, como la web: no es una cancelación cualquiera en rojo.
        XCTAssertEqual(AdminEtiquetas.tonoOrden("CANCELLED", devolucion: detalle.devolucion), .neutro)
        XCTAssertEqual(
            Devolucion.fraseDelPersonal(monto: "$1,250.50", fecha: "24/12", por: "caja@prueba.test"),
            "Devueltos $1,250.50 el 24/12 por caja@prueba.test.")
        XCTAssertEqual(Devolucion.fraseDelPersonal(monto: "$1.00", fecha: "24/12", por: nil), "Devueltos $1.00 el 24/12.")
    }
}
