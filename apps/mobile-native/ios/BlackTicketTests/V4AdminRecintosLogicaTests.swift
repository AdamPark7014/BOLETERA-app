import SwiftUI
import XCTest
@testable import BlackTicket

// La lógica sin pantalla de «Recintos y mapas» en el sistema v4: los textos de la lista y la ficha, los pisos del mapa, la última lista
// guardada para cuando no hay señal y los lugares de una zona (paso, filas y toque) del bloqueo. La red y el editor ya tienen sus pruebas.

final class V4AdminRecintosLogicaTests: XCTestCase {

    private func recinto(
        _ nombre: String = "Foro Central", ciudad: String = "Puebla, Puebla", capacidad: Int = 5634, estado: EstadoMapaRecinto = .publicado,
        version: Int = 3, zonas: Int = 4
    ) -> RecintoResumen {
        RecintoResumen(
            id: "r1", nombre: nombre, ciudad: ciudad, direccion: "Calle 1", capacidad: capacidad, layoutId: "l1", version: version,
            estado: estado, zonas: zonas, eventos: 2, actualizado: "2026-12-20T10:00:00Z")
    }

    // MARK: Textos

    func testElEstadoDelMapaLlevaSuVersionSalvoSinMapa() {
        XCTAssertEqual(V4RecLogica.textoDeEstado(.publicado, version: 3), "Publicado · v3")
        XCTAssertEqual(V4RecLogica.textoDeEstado(.revision, version: 2), "En revisión · v2")
        XCTAssertEqual(V4RecLogica.textoDeEstado(.borrador, version: 0), "Borrador · v1")
        XCTAssertEqual(V4RecLogica.textoDeEstado(.sinMapa, version: 5), "Sin mapa")
    }

    func testElTonoDelEstadoDiceSiHayQueActuar() {
        XCTAssertEqual(V4RecLogica.tono(.publicado), .ok)
        XCTAssertEqual(V4RecLogica.tono(.revision), .aviso)
        XCTAssertEqual(V4RecLogica.tono(.sinMapa), .neutro)
    }

    func testLugaresSingularPluralYMiles() {
        XCTAssertEqual(V4RecLogica.lugares(1), "1 lugar")
        XCTAssertEqual(V4RecLogica.lugares(0), "0 lugares")
        XCTAssertEqual(V4RecLogica.lugares(5634), "5,634 lugares")
        XCTAssertEqual(V4RecLogica.conteo(1), "1 recinto")
        XCTAssertEqual(V4RecLogica.conteo(4), "4 recintos")
    }

    func testElDetalleDeLaFilaJuntaLugarYAforo() {
        XCTAssertEqual(V4RecLogica.detalle(recinto()), "Puebla, Puebla · 5,634 lugares")
        XCTAssertEqual(V4RecLogica.detalle(recinto(capacidad: 0, estado: .sinMapa, zonas: 0)), "Puebla, Puebla · Sin mapa todavía")
    }

    func testElAforoSoloValeEntre20Y120000() {
        XCTAssertNil(V4RecLogica.errorDeAforo(""))
        XCTAssertNil(V4RecLogica.errorDeAforo("450"))
        XCTAssertNil(V4RecLogica.errorDeAforo("8,000"))
        XCTAssertNotNil(V4RecLogica.errorDeAforo("19"))
        XCTAssertNotNil(V4RecLogica.errorDeAforo("120001"))
        XCTAssertEqual(V4RecLogica.entero("1,200"), 1200)
        XCTAssertNil(V4RecLogica.entero("abc"))
    }

    // MARK: Pisos y ventas

    private func zona(_ id: String, nivel: String?, lugares: Int) -> SeccionDoc {
        let asientos: [AsientoDoc] = (0..<lugares).map { (i: Int) -> AsientoDoc in
            AsientoDoc(id: "\(id)-\(i)", etiqueta: "A-\(i + 1)", fila: "A", x: Double(i), y: 0)
        }
        return SeccionDoc(id: id, nombre: id, slug: id, color: "#C8A96B", nivelId: nivel, asientos: asientos)
    }

    func testLosPisosSumanLosLugaresDeSusZonas() {
        let niveles: [[String: Any]] = [["id": "n1", "name": "Planta baja"], ["id": "n2", "name": "Balcón"]]
        let doc = MapaDoc(
            secciones: [zona("a", nivel: "n1", lugares: 5), zona("b", nivel: "n1", lugares: 3), zona("c", nivel: "n2", lugares: 4)],
            raiz: ["venue": ["levels": niveles]])
        let pisos: [V4RecPiso] = V4RecLogica.pisos(doc)
        XCTAssertEqual(pisos.map { (p: V4RecPiso) -> String in p.nombre }, ["Planta baja", "Balcón"])
        XCTAssertEqual(pisos.map { (p: V4RecPiso) -> Int in p.lugares }, [8, 4])
    }

    func testConUnSoloPisoNoHayPisos() {
        let doc = MapaDoc(
            secciones: [zona("a", nivel: "n1", lugares: 5)], raiz: ["venue": ["levels": [["id": "n1", "name": "Piso 1"]]]])
        XCTAssertTrue(V4RecLogica.pisos(doc).isEmpty)
        XCTAssertTrue(V4RecLogica.pisos(MapaDoc(secciones: [], raiz: [:])).isEmpty)
    }

    func testElTotalDiceCuantosSonDePieYEsElMismoEnTodosLados() {
        let butacas: [AsientoDoc] = (0..<138).map { (i: Int) -> AsientoDoc in
            AsientoDoc(id: "b\(i)", etiqueta: "A-\(i + 1)", fila: "A", x: Double(i), y: 0)
        }
        let sentada = SeccionDoc(id: "s", nombre: "Platea", slug: "s", color: "#C8A96B", asientos: butacas)
        let dePie = SeccionDoc(id: "p", nombre: "General", slug: "p", color: "#2F6BFF", capacidad: 40)
        let doc = MapaDoc(secciones: [sentada, dePie], raiz: [:])
        XCTAssertEqual(doc.totalLugares, 178)
        XCTAssertEqual(V4RecLogica.dePie(doc), 40)
        XCTAssertEqual(V4RecLogica.totalTexto(doc), "178 lugares · 40 de pie")
        let soloButacas = MapaDoc(secciones: [sentada], raiz: [:])
        XCTAssertEqual(V4RecLogica.totalTexto(soloButacas), "138 lugares")
    }

    func testUnaZonaDePieDiceDePieConSuAforoYSinAforoNoInventaUnCero() {
        let butacas: [AsientoDoc] = (0..<70).map { (i: Int) -> AsientoDoc in
            AsientoDoc(id: "b\(i)", etiqueta: "A-\(i + 1)", fila: "A", x: Double(i), y: 0)
        }
        let sentada = SeccionDoc(id: "s", nombre: "Platea", slug: "s", color: "#C8A96B", asientos: butacas)
        let conAforo = SeccionDoc(id: "p", nombre: "Pista", slug: "p", color: "#2F6BFF", capacidad: 1200)
        let sinAforo = SeccionDoc(id: "q", nombre: "Foso", slug: "q", color: "#10B981")
        XCTAssertEqual(V4RecLogica.cupoCorto(sentada), "70")
        XCTAssertEqual(V4RecLogica.cupoLargo(sentada), "70 lugares")
        XCTAssertEqual(V4RecLogica.cupoCorto(conAforo), "De pie · 1,200")
        XCTAssertEqual(V4RecLogica.cupoLargo(conAforo), "De pie · 1,200")
        XCTAssertEqual(V4RecLogica.cupoCorto(sinAforo), "De pie")
        XCTAssertEqual(V4RecLogica.cupoLargo(sinAforo), "De pie")
        XCTAssertFalse(V4RecLogica.cupoCorto(sinAforo).contains("0"))
    }

    func testLaFilaUsaElTotalDelMapaAbiertoSiLoHay() {
        XCTAssertEqual(V4RecLogica.detalle(recinto(capacidad: 138), total: 178), "Puebla, Puebla · 178 lugares")
        XCTAssertEqual(V4RecLogica.detalle(recinto(capacidad: 138), total: nil), "Puebla, Puebla · 138 lugares")
        XCTAssertEqual(V4RecLogica.detalle(recinto(capacidad: 138), total: 0), "Puebla, Puebla · 138 lugares")
    }

    // MARK: La última lista guardada

    func testLaListaGuardadaVuelveIgualParaLaMismaPersonaYNoParaOtra() {
        let lista: [RecintoResumen] = [recinto(), recinto("Teatro Nuevo", estado: .revision, version: 2)]
        V4RecCache.guardar(lista, usuario: "u-prueba-1")
        let leida: [RecintoResumen]? = V4RecCache.leer(usuario: "u-prueba-1")
        XCTAssertEqual(leida?.count, 2)
        XCTAssertEqual(leida?.last?.estado, .revision)
        XCTAssertEqual(leida?.last?.version, 2)
        XCTAssertEqual(leida?.first?.nombre, "Foro Central")
        XCTAssertNil(V4RecCache.leer(usuario: "u-prueba-2"))
    }

    // MARK: Lugares de una zona

    func testElNumeroDelLugarSaleDelFinalDeLaEtiqueta() {
        XCTAssertEqual(V4RecBloqueoLogica.numero("A-12"), "12")
        XCTAssertEqual(V4RecBloqueoLogica.numero("12"), "12")
        XCTAssertEqual(V4RecBloqueoLogica.numero("Palco"), "lco")
    }

    func testElMotivoPideAlMenosOchoLetras() {
        XCTAssertFalse(V4RecBloqueoLogica.motivoValido("  corto "))
        XCTAssertTrue(V4RecBloqueoLogica.motivoValido("Cortesías del patrocinador"))
        XCTAssertNil(V4RecBloqueoLogica.errorDeMotivo(""))
        XCTAssertNotNil(V4RecBloqueoLogica.errorDeMotivo("corto"))
        XCTAssertEqual(V4RecBloqueoLogica.elegidos(1), "1 lugar elegido")
        XCTAssertEqual(V4RecBloqueoLogica.elegidos(3), "3 lugares elegidos")
    }

    func testElPasoYLasFilasSalenDeLasButacas() {
        var asientos: [AsientoDoc] = []
        for (f, fila) in ["A", "B", "C"].enumerated() {
            for n in 0..<10 {
                asientos.append(AsientoDoc(id: "\(fila)\(n)", etiqueta: "\(fila)-\(n + 1)", fila: fila, x: Double(n) * 2, y: Double(f) * 3))
            }
        }
        let z = SeccionDoc(id: "z", nombre: "Z", slug: "z", color: "#fff", asientos: asientos)
        let listos = V4RecLugaresListos(zona: z)
        XCTAssertEqual(listos.lugares.count, 30)
        XCTAssertEqual(listos.paso, 2, accuracy: 0.001)
        XCTAssertEqual(listos.pasoDeFila, 3, accuracy: 0.001)
        XCTAssertEqual(listos.filas.map { (f: V4RecLugaresListos.Fila) -> String in f.nombre }, ["A", "B", "C"])
    }

    func testTocarCercaDeUnLugarLoEligeYLejosNo() {
        let asientos: [AsientoDoc] = (0..<5).map { (n: Int) -> AsientoDoc in
            AsientoDoc(id: "s\(n)", etiqueta: "A-\(n + 1)", fila: "A", x: Double(n) * 2, y: 0)
        }
        let z = SeccionDoc(id: "z", nombre: "Z", slug: "z", color: "#fff", asientos: asientos)
        let listos = V4RecLugaresListos(zona: z)
        XCTAssertEqual(listos.lugar(cerca: CGPoint(x: 4.2, y: 0.3), holgura: 1)?.id, "s2")
        XCTAssertNil(listos.lugar(cerca: CGPoint(x: 4.2, y: 5), holgura: 1))
        XCTAssertEqual(listos.fila(cerca: 0.2, holgura: 1)?.nombre, "A")
    }

    func testUnaZonaSinButacasNoRompeElMapa() {
        let z = SeccionDoc(id: "z", nombre: "De pie", slug: "z", color: "#fff", capacidad: 500)
        let listos = V4RecLugaresListos(zona: z)
        XCTAssertTrue(listos.lugares.isEmpty)
        XCTAssertNil(listos.lugar(cerca: .zero, holgura: 5))
    }
}
