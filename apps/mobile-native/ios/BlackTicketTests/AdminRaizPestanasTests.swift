import XCTest

@testable import BlackTicket

// Ola 3 (iOS) · La barra de abajo del Admin se arma con la matriz por rol (`NegPestana.deRol`, la misma de Android): cada rol
// ve solo las pestañas que el API le deja abrir, y cada pestaña de esa matriz tiene su ítem en `AdminRaizView.todas`.

@MainActor
final class AdminRaizPestanasTests: XCTestCase {

    private let roles: [String?] = [
        nil, "", "  ", "ADMIN", "SUPER_ADMIN", "VENUE_MANAGER", "FINANCE", "MARKETING", "AUDITOR", "SUPPORT", "PROMOTER",
        "TICKET_SELLER", "GATE_STAFF", "admin", "finance",
    ]

    private func ids(_ rol: String?) -> [String] {
        NegPestana.deRol(rol).compactMap { (p: NegPestana) -> String? in AdminRaizView.todas[p.rawValue]?.id }
    }

    func testCadaPestanaDeLaMatrizTieneSuItemEnLaBarra() {
        for rol in roles {
            let pestanas: [NegPestana] = NegPestana.deRol(rol)
            XCTAssertEqual(ids(rol).count, pestanas.count, "falta el ítem de una pestaña para \(rol ?? "sin rol")")
        }
    }

    func testElIdDeCadaItemEsElDeSuDestino() {
        XCTAssertEqual(AdminRaizView.todas.count, 6)
        for destino in ["hoy", "eventos", "vender", "ordenes", "reportes", "perfil"] {
            XCTAssertEqual(AdminRaizView.todas[destino]?.id, destino)
            XCTAssertNotNil(AdminDestino(rawValue: destino))
        }
    }

    func testPerfilSiempreVaAlFinalYSinRepetirse() {
        for rol in roles {
            let lista: [String] = ids(rol)
            XCTAssertEqual(lista.last, "perfil", "el Perfil va al final para \(rol ?? "sin rol")")
            XCTAssertEqual(Set(lista).count, lista.count, "pestañas repetidas para \(rol ?? "sin rol")")
        }
    }

    func testCadaRolVeSoloLoQueElApiLeAbre() {
        XCTAssertEqual(ids("ADMIN"), ["hoy", "eventos", "vender", "ordenes", "perfil"])
        XCTAssertEqual(ids("SUPER_ADMIN"), ["hoy", "eventos", "vender", "ordenes", "perfil"])
        XCTAssertEqual(ids("VENUE_MANAGER"), ["hoy", "eventos", "vender", "perfil"])
        XCTAssertEqual(ids("FINANCE"), ["hoy", "ordenes", "reportes", "perfil"])
        XCTAssertEqual(ids("MARKETING"), ["hoy", "reportes", "perfil"])
        XCTAssertEqual(ids("AUDITOR"), ["hoy", "reportes", "perfil"])
        // Sin permiso de nada del negocio solo queda el Perfil: no se dibuja un módulo que daría 403.
        XCTAssertEqual(ids("SUPPORT"), ["perfil"])
        XCTAssertEqual(ids("PROMOTER"), ["perfil"])
    }

    func testUnaSesionViejaSinRolConservaLoDeAntes() {
        XCTAssertEqual(ids(nil), ["hoy", "eventos", "ordenes", "perfil"])
        XCTAssertEqual(ids(""), ["hoy", "eventos", "ordenes", "perfil"])
    }

    func testElCalendarioYCrearEventoSoloLosVeQuienAdministra() {
        for rol in ["ADMIN", "SUPER_ADMIN"] {
            XCTAssertTrue(NegPermisos.puedeVerCalendario(rol), rol)
            XCTAssertTrue(AdminEvPermisos.puedeAdministrarEventos(rol: rol), rol)
        }
        for rol in ["VENUE_MANAGER", "FINANCE", "MARKETING", "AUDITOR", "SUPPORT", "PROMOTER"] {
            XCTAssertFalse(NegPermisos.puedeVerCalendario(rol), rol)
            XCTAssertFalse(AdminEvPermisos.puedeAdministrarEventos(rol: rol), rol)
        }
    }
}
