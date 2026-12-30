import XCTest
@testable import BlackTicket

final class RecintoPublicoTests: XCTestCase {
    private func leer(_ json: String) -> RecintoPublico? { RecintoPublico.leer(Data(json.utf8)) }

    func testElRecintoCompletoTraeDatosEventosYEl3D() throws {
        let r = try XCTUnwrap(leer("""
        {"id":"v1","slug":"auditorio-uno","name":"Auditorio Uno","description":"Foro techado.","address":"Av. Reforma 10",
         "city":"Puebla","latitude":19.04,"longitude":-98.2,"phone":"222 000 0000","website":"https://uno.test",
         "image":"/media/uno.jpg","boxOfficeHours":"Lun a vie 10:00 a 18:00","totalCapacity":5800,
         "events":[{"id":"e1","slug":"concierto","title":"Concierto","startsAt":"2027-01-12T02:00:00.000Z","minPriceAllIn":360}],
         "plans":[{"layoutId":"l0","eventId":null,"eventSlug":null},{"layoutId":"l1","eventId":"e1","eventSlug":"concierto"}]}
        """))
        XCTAssertEqual(r.id, "v1")
        XCTAssertEqual(r.linea, "Puebla · 5,800 lugares")
        XCTAssertEqual(r.eventos.map(\.slug), ["concierto"])
        XCTAssertEqual(r.eventoDel3D, "e1")
        XCTAssertNil(r.planoSinEvento)
        XCTAssertTrue(r.tiene3D)
        XCTAssertEqual(r.urlTelefono?.absoluteString, "tel:2220000000")
        XCTAssertEqual(r.sitio?.host, "uno.test")
    }

    func testSinFuncionesElRecintoEnsenaSuPlano() throws {
        let r = try XCTUnwrap(leer(#"{"name":"Foro","slug":"foro","events":[],"plans":[{"layoutId":"l1","eventId":null},{"layoutId":"l2"}]}"#))
        XCTAssertNil(r.eventoDel3D)
        XCTAssertEqual(r.planoSinEvento, "l1")
        XCTAssertTrue(r.tiene3D)
    }

    func testConLoMinimoNoSeInventanDatos() throws {
        let r = try XCTUnwrap(leer(#"{"name":"Foro","slug":"foro","city":null,"totalCapacity":0,"website":"javascript:alert(1)"}"#))
        XCTAssertEqual(r.linea, "")
        XCTAssertNil(r.lugares)
        XCTAssertNil(r.sitio)
        XCTAssertNil(r.urlTelefono)
        XCTAssertNil(r.eventoDel3D)
        XCTAssertFalse(r.tiene3D)
        XCTAssertTrue(r.eventos.isEmpty)
    }

    func testUnaRespuestaSinRecintoEsNil() {
        XCTAssertNil(leer("null"))
        XCTAssertNil(leer("{}"))
        XCTAssertNil(leer(""))
    }
}
