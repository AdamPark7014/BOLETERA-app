import XCTest

@testable import BlackTicket

/// Facturación: formas de `billing.controller.ts` (los `Decimal` llegan como texto) y las mismas reglas que prueba Android
/// (`FacturacionTest.kt`).
final class FacturacionTests: XCTestCase {
    private func factura(
        _ id: String = "f1", estado: String = "STAMPED", sinValidez: Bool = false, tipo: String = "I", orden: String? = "o1"
    ) -> [String: Any] {
        [
            "id": id, "serie": "A", "folio": 148, "tipo": tipo, "status": estado, "receptorRfc": "CAN010101AB1",
            "receptorNombre": "Comercializadora Angelópolis", "receptorUsoCfdi": "G03", "subtotal": "2308.97", "iva": "369.43",
            "total": "2678.40", "uuid": "u-1", "orderId": (orden as Any?) ?? NSNull(), "stampedAt": "2026-12-24T18:00:00.000Z",
            "errorMessage": NSNull(), "pacRaw": ["withoutFiscalValidity": sinValidez],
        ] as [String: Any]
    }

    private func leer(_ o: [String: Any]) throws -> Comprobante { try XCTUnwrap(Facturacion.comprobante(o)) }

    private func bien() -> DatosFiscalesEscritos {
        var d = DatosFiscalesEscritos()
        d.razonSocial = " Promotora "
        d.rfc = "eje010101ab1"
        d.codigoPostal = "72190"
        return d
    }

    func testSoloEntraQuienElApiDejaFacturar() {
        XCTAssertTrue(Facturacion.puedeVer("ADMIN"))
        XCTAssertTrue(Facturacion.puedeVer("PROMOTER"))
        XCTAssertTrue(Facturacion.puedeVer("FINANCE"))
        XCTAssertFalse(Facturacion.puedeFacturar("FINANCE"))
        XCTAssertFalse(Facturacion.puedeVer("TAQUILLA"))
        XCTAssertFalse(Facturacion.puedeVer(nil))
    }

    func testSinDatosFiscalesNoHayPerfil() {
        XCTAssertNil(Facturacion.perfil(Data("null".utf8)))
        XCTAssertNil(Facturacion.perfil(Data()))
    }

    func testLaClaveSoloDiceSiExiste() throws {
        let json = """
            {"rfc":"EJE010101AB1","legalName":"Promotora de Ejemplo","regimenFiscal":"601","codigoPostal":"72190","serie":"A",
            "pacMode":"production","pacProvider":null,"pacApiKey":"no-se-ensena"}
            """
        let p = try XCTUnwrap(Facturacion.perfil(Data(json.utf8)))
        XCTAssertTrue(p.conClave)
        XCTAssertTrue(p.real)
        XCTAssertEqual(p.proveedor, "")
        XCTAssertFalse("\(p)".contains("no-se-ensena"))
        XCTAssertEqual(DatosFiscalesEscritos(p).claveNueva, "")
    }

    func testElComprobanteLeeImportesEnTexto() throws {
        let c = try XCTUnwrap(Facturacion.comprobantes(try JSONSerialization.data(withJSONObject: [factura()])).first)
        XCTAssertEqual(c.nombre, "A-0148")
        XCTAssertEqual(c.total, 2678.40, accuracy: 0.001)
        XCTAssertEqual(c.ordenId, "o1")
        XCTAssertNil(c.error)
        XCTAssertEqual(c.estado, .timbrada)
    }

    func testUnaFacturaDePruebaNuncaSeVeComoTimbrada() throws {
        XCTAssertEqual(try leer(factura(sinValidez: true)).estado, .prueba)
        XCTAssertEqual(try leer(factura(estado: "ERROR")).estado, .error)
        XCTAssertEqual(try leer(factura(estado: "CANCELLED")).estado, .cancelada)
    }

    func testLaCuentaNoPresumeUnTotalQueNoSeSabe() {
        XCTAssertNil(Facturacion.cuenta(0))
        XCTAssertEqual(Facturacion.cuenta(3), "3 en total")
        XCTAssertEqual(Facturacion.cuenta(100), "Últimos 100")
    }

    func testSoloCuentaComoFacturadaLaOrdenConFacturaVigente() throws {
        let lista: [Comprobante] = [
            try leer(factura("a", orden: "o1")), try leer(factura("b", estado: "ERROR", orden: "o2")),
            try leer(factura("c", tipo: "E", orden: "o3")), try leer(factura("d", orden: nil)),
        ]
        XCTAssertEqual(Facturacion.ordenesFacturadas(lista), ["o1"])
    }

    func testLosDatosFiscalesSeRevisanAntesDeGuardar() {
        XCTAssertEqual(Set(Facturacion.faltas(DatosFiscalesEscritos()).keys), ["razonSocial", "rfc", "codigoPostal"])
        var d = bien()
        XCTAssertTrue(Facturacion.faltas(d).isEmpty)
        d.regimen = "60"
        XCTAssertEqual(Set(Facturacion.faltas(d).keys), ["regimen"])
    }

    func testLaClaveSoloViajaSiSeEscribioUnaNueva() {
        var d = bien()
        let sin: [String: Any] = Facturacion.cuerpo(d)
        XCTAssertNil(sin["pacApiKey"])
        XCTAssertEqual(sin["rfc"] as? String, "EJE010101AB1")
        XCTAssertEqual(sin["legalName"] as? String, "Promotora")
        XCTAssertEqual(sin["pacMode"] as? String, "sandbox")
        XCTAssertTrue(sin["pacProvider"] is NSNull)
        d.claveNueva = " nueva "
        XCTAssertEqual(Facturacion.cuerpo(d)["pacApiKey"] as? String, "nueva")
    }

    func testElReceptor() {
        XCTAssertEqual(Set(Facturacion.faltas(ReceptorEscrito()).keys), ["rfc", "nombre"])
        XCTAssertTrue(Facturacion.faltas(ReceptorEscrito.publicoEnGeneral).isEmpty)
        let cuerpo: [String: Any] = Facturacion.cuerpoDeTimbrado(ordenId: "o1", ReceptorEscrito.publicoEnGeneral)
        XCTAssertEqual(cuerpo["receptorUsoCfdi"] as? String, "S01")
        XCTAssertEqual(cuerpo["orderId"] as? String, "o1")
    }

    func testQueSeDiceAlTerminar() throws {
        XCTAssertEqual(Facturacion.aviso(try leer(factura()), yaEstaban: []), "Factura A-0148 timbrada.")
        XCTAssertEqual(Facturacion.aviso(try leer(factura()), yaEstaban: ["f1"]), "Esa orden ya tenía la factura A-0148.")
        XCTAssertEqual(
            Facturacion.aviso(try leer(factura(sinValidez: true)), yaEstaban: []), "Factura A-0148 de prueba, sin validez fiscal.")
    }

    func testLosErroresDelServidorSeDicenEnEspanol() {
        XCTAssertEqual(
            Facturacion.motivo(codigo: 403, mensaje: "Las compras de muestra no se facturan."), "Las compras de muestra no se facturan.")
        XCTAssertEqual(
            Facturacion.motivo(codigo: 400, mensaje: "Configure fiscal profile before stamping CFDI"), "Primero guarda los datos fiscales.")
        XCTAssertNil(Facturacion.motivo(codigo: 0, mensaje: ""))
        XCTAssertNil(Facturacion.motivo(codigo: 401, mensaje: ""))
        XCTAssertNil(Facturacion.motivo(codigo: 403, mensaje: "Forbidden"))
    }
}
