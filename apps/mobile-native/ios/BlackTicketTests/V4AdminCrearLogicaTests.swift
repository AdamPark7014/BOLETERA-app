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

    func testSinCupoEnUnaZonaSeDiceQueFaltaYNoUnCero() {
        let completas: [AdminEvZonaBorrador] = [
            AdminEvZonaBorrador(nombre: "VIP", precio: 1200, cupo: 70),
            AdminEvZonaBorrador(nombre: "General", precio: 500, cupo: 300),
        ]
        XCTAssertFalse(V4AdminCrearLogica.hayZonaSinCupo(completas))
        XCTAssertEqual(V4AdminCrearLogica.cupoTotalTexto(completas), Formato.entero(370))
        // Una zona sin cupo (o con cero) no se suma como cero: se dice lo que falta.
        let amedias: [AdminEvZonaBorrador] = completas + [AdminEvZonaBorrador(nombre: "Palco", precio: 900, cupo: nil)]
        XCTAssertTrue(V4AdminCrearLogica.hayZonaSinCupo(amedias))
        XCTAssertEqual(V4AdminCrearLogica.cupoTotalTexto(amedias), "Falta el cupo por zona")
        let conCero: [AdminEvZonaBorrador] = [AdminEvZonaBorrador(nombre: "Palco", precio: 900, cupo: 0)]
        XCTAssertEqual(V4AdminCrearLogica.cupoTotalTexto(conCero), V4AdminCrearLogica.faltaElCupo)
        XCTAssertEqual(V4AdminCrearLogica.faltaElCupo, "Falta el cupo por zona")
    }

    func testElBotonDeCrearLlevaALaTarjetaDeLoQueFalta() {
        XCTAssertEqual(V4AdminCrearLogica.anclaDeLaFalta(.titulo), "datos")
        for campo: AdminEvCampo in [.inicio, .fin, .puertas, .abreVenta, .recinto] {
            XCTAssertEqual(V4AdminCrearLogica.anclaDeLaFalta(campo), "fecha")
        }
        XCTAssertEqual(V4AdminCrearLogica.anclaDeLaFalta(.zonas), "zonas")
        XCTAssertEqual(V4AdminCrearLogica.anclaDeLaFalta(.funciones), "extras")
    }
}
