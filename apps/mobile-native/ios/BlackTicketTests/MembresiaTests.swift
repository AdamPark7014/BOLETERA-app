import XCTest
@testable import BlackTicket

/// Los planes de membresía, qué puede hacer la cuenta con cada uno y los textos del pago. Gemelas de `MembresiaTest.kt`.
final class MembresiaTests: XCTestCase {
    private let planes: [PlanDeMembresia] = Membresias.planes(Data(#"""
    {"organization":{"name":"Black"},"plans":[
     {"id":"a","name":"Black","price":"1499.00","currency":"MXN","billingPeriod":"ANNUAL","soldOut":false,"benefits":[
      {"id":"b1","name":"Preventa","type":"PRESALE","description":"24 horas antes","redemptionLimit":null},
      {"id":"b2","name":"Fila rápida","type":"ACCESO","description":null,"redemptionLimit":1},
      {"id":"b3","type":"SIN_NOMBRE"}]},
     {"id":"t","name":"Black temporada","price":"999","billingPeriod":"SEASON","soldOut":true,"benefits":[]},
     {"name":"Sin id","price":"1"},{"id":"x","name":"Sin precio","price":null}]}
    """#.utf8)) ?? []

    private func mia(_ estado: String, renovar: Bool, plan: String = "a") -> MisMembresias {
        Membresias.mias(Data("""
        {"memberships":[{"id":"m","status":"\(estado)","canRenew":\(renovar),"expiresAt":"2027-12-12T18:00:00.000Z",
        "plan":{"id":"\(plan)","name":"Black"}}],"pending":[{"publicId":"MEM-9","planName":"Black","expiresAt":"2026-12-28T18:00:00.000Z"}]}
        """.utf8))
    }

    func testLeeLosPlanesYSaltaLosQueNoSePuedenVender() {
        XCTAssertEqual(planes.map(\.id), ["a", "t"])
        XCTAssertEqual(planes[0].precio, 1499)
        XCTAssertEqual(planes[0].beneficios.map(\.nombre), ["Preventa", "Fila rápida"])
        XCTAssertNil(planes[0].beneficios[0].limite)
        XCTAssertTrue(planes[1].sinCupo)
        XCTAssertNil(Membresias.planes(Data("<html>".utf8)))
    }

    func testLaSituacionSigueLoQueHaceValerElApi() {
        let a = planes[0]
        XCTAssertEqual(Membresias.situacion(a, nil), .disponible)
        XCTAssertEqual(Membresias.situacion(a, mia("ACTIVE", renovar: false)), .vigente)
        XCTAssertEqual(Membresias.situacion(a, mia("ACTIVE", renovar: true)), .porRenovar)
        XCTAssertEqual(Membresias.situacion(a, mia("EXPIRED", renovar: true)), .porRenovar)
        XCTAssertEqual(Membresias.situacion(a, mia("CANCELLED", renovar: false)), .cancelada)
        XCTAssertEqual(Membresias.situacion(planes[1], nil), .sinCupo)
        XCTAssertEqual(Membresias.situacion(planes[1], mia("ACTIVE", renovar: true, plan: "t")), .porRenovar)
        XCTAssertEqual(Membresias.situacion(planes[1], mia("EXPIRED", renovar: true, plan: "t")), .sinCupo)
        XCTAssertFalse(SituacionDePlan.vigente.sePuedePagar)
    }

    func testQuedaElegidoElTocadoOElPrimeroQueSePuedePagar() {
        XCTAssertEqual(Membresias.elegido(planes, id: "t", nil)?.id, "t")
        XCTAssertEqual(Membresias.elegido(planes, id: nil, nil)?.id, "a")
        XCTAssertEqual(Membresias.elegido(planes.reversed(), id: nil, nil)?.id, "a")
        XCTAssertNil(Membresias.elegido([], id: "a", nil))
    }

    func testLaLineaDelPlanYLasQueYaNoSeVenden() {
        XCTAssertEqual(Membresias.linea(planes[0], nil), "Al año")
        XCTAssertEqual(Membresias.linea(planes[1], nil), "Por temporada")
        XCTAssertEqual(Membresias.linea(planes[0], mia("ACTIVE", renovar: false)), "Al año · vence el 12 dic 2027")
        XCTAssertEqual(Membresias.linea(planes[0], mia("EXPIRED", renovar: true)), "Al año · venció el 12 dic 2027")
        XCTAssertTrue(Membresias.fueraDeVenta(planes, mia("ACTIVE", renovar: false)).isEmpty)
        XCTAssertEqual(Membresias.fueraDeVenta(planes, mia("ACTIVE", renovar: false, plan: "viejo")).count, 1)
        XCTAssertEqual(mia("ACTIVE", renovar: false).pendientes.first?.publicId, "MEM-9")
    }

    func testCadaBeneficioConSuIconoYSusUsos() {
        XCTAssertEqual(Membresias.icono(tipo: "PRESALE", nombre: "Preventa"), "recordatorios")
        XCTAssertEqual(Membresias.icono(tipo: "ACCESO", nombre: "Fila rápida"), "puerta")
        XCTAssertEqual(Membresias.icono(tipo: "", nombre: "10 % de descuento"), "cupones")
        XCTAssertEqual(Membresias.icono(tipo: "", nombre: "Cortesía de cumpleaños"), "cortesia")
        XCTAssertEqual(Membresias.icono(tipo: "OTRO", nombre: "Trato especial"), "abonos")
        XCTAssertEqual(Membresias.detalle(planes[0].beneficios[0]), "24 horas antes")
        XCTAssertEqual(Membresias.detalle(planes[0].beneficios[1]), "1 uso")
    }

    func testLaCompraSeLeeComoUnPagoDeUnaMembresia() throws {
        let c = try Membresias.compra(Data(#"""
        {"id":"1","publicId":"MEM-1","status":"PENDING","kind":"NEW","planName":"Black","amount":"1499","currency":"MXN","paymentMethod":"SPEI",
         "expiresAt":"2026-12-28T18:00:00.000Z","payment":{"redirectUrl":null,"reference":null,"clabe":"646","concept":"MEM1","demo":false}}
        """#.utf8))
        XCTAssertEqual(c.nombre, "Black")
        XCTAssertEqual(c.cantidad, 1)
        XCTAssertEqual(c.clabe, "646")
        XCTAssertNil(Abonos.urlDelBanco(c))
        XCTAssertTrue(Membresias.mensajeDePago(c).contains("La membresía se activa sola"))
    }

    @MainActor
    func testElModeloEnsenaElPlanYSuMetodo() {
        let modelo = MembresiaModelo()
        modelo.aplicar(planes: planes, mias: nil, metodosConfigurados: ["SPEI"])
        XCTAssertEqual(modelo.plan?.id, "a")
        XCTAssertTrue(modelo.sePuedePagar)
        XCTAssertEqual(modelo.metodo, "SPEI")
        modelo.elegir(planes[1])
        XCTAssertFalse(modelo.sePuedePagar)
    }
}
