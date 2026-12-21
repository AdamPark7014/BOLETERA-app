import SwiftUI
import XCTest
@testable import BlackTicket

// La lógica sin pantalla de «Crear evento» en el sistema v4 (`V4AdminCrearLogica`): de dónde salió cada dato que leyó la IA, el color
// de cada zona y los textos de cupo. La revisión, las faltas y el alta ya tienen sus pruebas en `AdminEvCrear*Tests`.

final class V4AdminCrearLogicaTests: XCTestCase {

    private func borradorDeLaIA() -> AdminEvBorrador {
        var b = AdminEvBorrador()
        b.origen = "ia"
        b.evidencia = [
            "title": AdminEvDatoConOrigen(origen: "cartel", cita: "DANIEL BOAVENTURA"),
            "category": AdminEvDatoConOrigen(origen: "deducido", cita: ""),
            "endDate": AdminEvDatoConOrigen(origen: "falta", cita: ""),
        ]
        return b
    }

    func testElOrigenSaleDeLaPrimeraLlaveQueLaIAMarco() {
        let b: AdminEvBorrador = borradorDeLaIA()
        XCTAssertEqual(V4AdminCrearLogica.origen(b, ["title"]), "cartel")
        XCTAssertEqual(V4AdminCrearLogica.origen(b, ["category"]), "deducido")
        XCTAssertEqual(V4AdminCrearLogica.origen(b, ["end", "endDate"]), "falta")
    }

    func testSinMarcaDeLaIANoHayOrigen() {
        let b: AdminEvBorrador = borradorDeLaIA()
        XCTAssertNil(V4AdminCrearLogica.origen(b, ["venue"]))
        XCTAssertNil(V4AdminCrearLogica.origen(b, []))
    }

    func testUnBorradorHechoAManoNuncaTraeOrigen() {
        var b: AdminEvBorrador = borradorDeLaIA()
        b.origen = "reglas"
        XCTAssertNil(V4AdminCrearLogica.origen(b, ["title"]))
    }

    func testElTextoDeLugaresSingularPluralYVacio() {
        XCTAssertEqual(V4AdminCrearLogica.textoDeLugares(409), "409 lugares")
        XCTAssertEqual(V4AdminCrearLogica.textoDeLugares(1), "1 lugar")
        XCTAssertEqual(V4AdminCrearLogica.textoDeLugares(nil), "Sin cupo todavía")
        XCTAssertEqual(V4AdminCrearLogica.textoDeLugares(0), "Sin cupo todavía")
    }

    func testElCupoSeDiceConElAforoSoloSiElRecintoLoTrae() {
        XCTAssertNil(V4AdminCrearLogica.cupoEnMarkdown(total: 0, aforo: 5634))
        let con: String? = V4AdminCrearLogica.cupoEnMarkdown(total: 871, aforo: 5634)
        XCTAssertEqual(con, "Cupo de todas las zonas: **\(Formato.entero(871))** de **\(Formato.entero(5634))** lugares del recinto.")
        let sin: String? = V4AdminCrearLogica.cupoEnMarkdown(total: 871, aforo: 0)
        XCTAssertEqual(sin, "Cupo de todas las zonas: **\(Formato.entero(871))** lugares.")
    }

    func testElColorDeZonaDaLaVueltaAlTerminarLaSerie() {
        XCTAssertEqual(V4AdminCrearLogica.colorDeZona(0), V4AdminCrearLogica.colorDeZona(5))
        XCTAssertEqual(V4AdminCrearLogica.colorDeZona(-1), V4AdminCrearLogica.colorDeZona(4))
        XCTAssertNotEqual(V4AdminCrearLogica.colorDeZona(0), V4AdminCrearLogica.colorDeZona(1))
    }
}
