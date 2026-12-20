import XCTest
@testable import BlackTicket

/// Versión mínima de la app (`GET app/config`): cuándo se bloquea, cuándo solo se avisa y que un error nunca bloquea.
final class VersionDeAppTests: XCTestCase {

    private func respuesta(status: String?, message: String? = nil, store: String? = nil, ultima: String? = "1.2.0") -> Data {
        var ios: [String: Any] = ["minVersion": "1.1.0"]
        if let ultima { ios["latestVersion"] = ultima }
        ios["storeUrl"] = store.map { $0 as Any } ?? NSNull()
        let android: [String: Any] = ["minVersion": "1.0.0"]
        let plataformas: [String: Any] = ["android": android, "ios": ios]
        var o: [String: Any] = ["platforms": plataformas]
        o["status"] = status.map { $0 as Any } ?? NSNull()
        o["message"] = message.map { $0 as Any } ?? NSNull()
        return (try? JSONSerialization.data(withJSONObject: o)) ?? Data()
    }

    func testUpdateRequiredBloqueaConLaTiendaDelApi() {
        let estado = VersionDeApp.parsear(respuesta(status: "UPDATE_REQUIRED", message: "Actualiza ya.", store: "https://apps.apple.com/mx/app/id123"))
        XCTAssertEqual(estado, .obligatoria(mensaje: "Actualiza ya.", urlTienda: "https://apps.apple.com/mx/app/id123"))
    }

    func testSinMensajeUsaElDeFabrica() {
        let estado = VersionDeApp.parsear(respuesta(status: "UPDATE_REQUIRED"))
        XCTAssertEqual(estado, .obligatoria(mensaje: VersionDeApp.mensajeObligatoria, urlTienda: VersionDeApp.urlDeRespaldo))
    }

    func testUpdateAvailableSoloAvisaYTraeLaVersionNueva() {
        let estado = VersionDeApp.parsear(respuesta(status: "UPDATE_AVAILABLE", store: "itms-apps://apps.apple.com/app/id123", ultima: "1.3.0"))
        XCTAssertEqual(estado, .disponible(mensaje: VersionDeApp.mensajeDisponible, urlTienda: "itms-apps://apps.apple.com/app/id123", version: "1.3.0"))
    }

    func testAlDiaOEstadoVacioNoHaceNada() {
        XCTAssertEqual(VersionDeApp.parsear(respuesta(status: "OK")), .ok)
        XCTAssertEqual(VersionDeApp.parsear(respuesta(status: nil)), .ok)
    }

    func testUnaRespuestaRaraNuncaBloquea() {
        XCTAssertEqual(VersionDeApp.parsear(Data("no es json".utf8)), .ok)
        XCTAssertEqual(VersionDeApp.parsear(Data("[]".utf8)), .ok)
        XCTAssertEqual(VersionDeApp.parsear(Data()), .ok)
        XCTAssertEqual(VersionDeApp.parsear(Data("{\"status\":\"OTRA_COSA\"}".utf8)), .ok)
    }

    func testLaDireccionDeLaTiendaSoloAceptaDireccionesDeVerdad() {
        XCTAssertEqual(VersionDeApp.urlDeTienda(nil), VersionDeApp.urlDeRespaldo)
        XCTAssertEqual(VersionDeApp.urlDeTienda("  "), VersionDeApp.urlDeRespaldo)
        XCTAssertEqual(VersionDeApp.urlDeTienda("javascript:alert(1)"), VersionDeApp.urlDeRespaldo)
        XCTAssertEqual(VersionDeApp.urlDeTienda(" https://apps.apple.com/mx/app/id1 "), "https://apps.apple.com/mx/app/id1")
    }

    func testSoloSePreguntaCadaTreintaMinutos() {
        let t0 = Date(timeIntervalSince1970: 1_800_000_000)
        XCTAssertTrue(VersionDeApp.tocaPreguntar(ultima: nil, ahora: t0), "la primera vez siempre")
        XCTAssertFalse(VersionDeApp.tocaPreguntar(ultima: t0, ahora: t0.addingTimeInterval(29 * 60)))
        XCTAssertTrue(VersionDeApp.tocaPreguntar(ultima: t0, ahora: t0.addingTimeInterval(30 * 60)))
    }

    func testElAvisoSuaveNoVuelveAlCerrarseParaEsaVersionPeroSiParaUnaMasNueva() {
        let estado: EstadoDeVersion = .disponible(mensaje: "Hay una versión nueva", urlTienda: "https://x", version: "1.3.0")
        XCTAssertNotNil(VersionDeApp.avisoVisible(estado, cerrada: nil))
        XCTAssertNil(VersionDeApp.avisoVisible(estado, cerrada: "1.3.0"))
        let masNueva: EstadoDeVersion = .disponible(mensaje: "Hay una versión nueva", urlTienda: "https://x", version: "1.4.0")
        XCTAssertNotNil(VersionDeApp.avisoVisible(masNueva, cerrada: "1.3.0"))
        XCTAssertNil(VersionDeApp.avisoVisible(.ok, cerrada: nil))
        XCTAssertNil(VersionDeApp.avisoVisible(.obligatoria(mensaje: "m", urlTienda: "u"), cerrada: nil))
    }

    func testLaVersionDeLaAppNuncaVieneVacia() {
        XCTAssertFalse(VersionDeApp.versionActual.isEmpty)
    }
}
