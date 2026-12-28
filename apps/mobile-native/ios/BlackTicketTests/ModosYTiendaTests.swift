import XCTest
@testable import BlackTicket

/// «Cambiar de modo» solo ofrece lo que la cuenta puede abrir de verdad (regla de Adam, 20-12-2026), y toda petición
/// lleva el host de la tienda para que el API sepa de qué organización es la cartelera.
final class ModosDeLaCuentaTests: XCTestCase {

    private let todos: [String] = [
        "CUSTOMER", "PROMOTER", "VENUE_MANAGER", "ARTIST", "ADMIN", "SUPER_ADMIN", "TAQUILLA", "TAQUILLA_SUPERVISOR",
        "TAQUILLA_ADMIN", "SCANNER", "FINANCE", "MARKETING", "SUPPORT", "AUDITOR", "AFFILIATE",
    ]

    /// «Una cuenta admin no debería tener perfil de comprador» (Adam, 28-12-2026).
    func testCompradorVaAlFinalYLasCuentasDeAdministracionNoLoTienen() {
        for rol in todos + ["ROL_NUEVO", ""] {
            if perfilDe(rol) == .admin {
                XCTAssertFalse(perfilesDisponibles(rol).contains(.comprador), rol)
            } else {
                XCTAssertEqual(perfilesDisponibles(rol).last, .comprador, rol)
            }
        }
        XCTAssertEqual(perfilesDisponibles(nil), [.comprador])
        XCTAssertEqual(perfilesDisponibles("SUPER_ADMIN"), [.admin, .taquilla, .puerta])
    }

    /// `access/*` (la Puerta) solo deja entrar a SCANNER, TAQUILLA, ADMIN y SUPER_ADMIN; `taquilla/*`, a TAQUILLA,
    /// TAQUILLA_SUPERVISOR, VENUE_MANAGER, PROMOTER (solo su portal), ADMIN y SUPER_ADMIN.
    func testPuertaSoloParaQuienElApiDejaEscanear() {
        let conPuerta: Set<String> = ["SCANNER", "TAQUILLA", "ADMIN", "SUPER_ADMIN"]
        for rol in todos {
            XCTAssertEqual(perfilesDisponibles(rol).contains(.puerta), conPuerta.contains(rol), rol)
        }
        XCTAssertFalse(perfilesDisponibles("VENUE_MANAGER").contains(.puerta))
        XCTAssertFalse(perfilesDisponibles("TAQUILLA_SUPERVISOR").contains(.puerta))
    }

    func testTaquillaSoloParaQuienCobra() {
        let conTaquilla: Set<String> = [
            "TAQUILLA", "TAQUILLA_SUPERVISOR", "TAQUILLA_ADMIN", "VENUE_MANAGER", "ADMIN", "SUPER_ADMIN",
        ]
        for rol in todos {
            XCTAssertEqual(perfilesDisponibles(rol).contains(.taquilla), conTaquilla.contains(rol), rol)
        }
    }

    func testElPerfilActivoSiempreEstaEntreLosDisponibles() {
        for rol in todos {
            XCTAssertTrue(perfilesDisponibles(rol).contains(perfilDe(rol)), rol)
        }
    }

    func testSoloLaCuentaDeCompradorSeDaDeBajaDesdeLaApp() {
        XCTAssertTrue(puedeBorrarseDesdeComprador("CUSTOMER"))
        XCTAssertTrue(puedeBorrarseDesdeComprador(nil))
        XCTAssertFalse(puedeBorrarseDesdeComprador("SUPER_ADMIN"))
        XCTAssertFalse(puedeBorrarseDesdeComprador("TAQUILLA"))

        // Un súper admin que usa el modo Comprador no ve el botón rojo: ve el aviso de quién da de baja la cuenta.
        let deEquipo: DatosFila = BajaDeCuenta.fila(perfil: .comprador, cuentaDeComprador: false, alEliminar: {})
        XCTAssertFalse(deEquipo.peligro)
        XCTAssertNil(deEquipo.accion)
        XCTAssertEqual(deEquipo.titulo, BajaDeCuenta.tituloEquipo)

        var llamadas = 0
        let deComprador: DatosFila = BajaDeCuenta.fila(perfil: .comprador, cuentaDeComprador: true, alEliminar: { llamadas += 1 })
        XCTAssertTrue(deComprador.peligro)
        deComprador.accion?()
        XCTAssertEqual(llamadas, 1)
    }
}

final class TiendaDelApiTests: XCTestCase {

    private func url(_ texto: String) -> URL { URL(string: texto)! }

    func testElHostDeLaTiendaSaleDeLaWeb_cuandoElApiViveEnOtroHost() {
        XCTAssertEqual(
            Configuracion.hostDeLaTienda(api: url("https://api.blackticketapp.com/api/v1"), web: url("https://boletos.blackticketapp.com")),
            "boletos.blackticketapp.com"
        )
        XCTAssertEqual(
            Configuracion.hostDeLaTienda(api: url("https://api.ejemplo.mx/api/v1"), web: url("https://Tienda.Ejemplo.mx/")),
            "tienda.ejemplo.mx"
        )
    }

    func testSinCabeceraSiTodoEsElMismoHostOSeraLocal() {
        // Mismo host: el servidor ya sabe cuál es.
        XCTAssertNil(Configuracion.hostDeLaTienda(api: url("https://boletos.ejemplo.mx/api/v1"), web: url("https://boletos.ejemplo.mx")))
        // Servidor local: el API escoge solo la organización de demostración.
        XCTAssertNil(Configuracion.hostDeLaTienda(api: url("http://localhost:4001/api/v1"), web: url("http://localhost:3000")))
        XCTAssertNil(Configuracion.hostDeLaTienda(api: url("http://10.0.2.2:4001/api/v1"), web: url("http://127.0.0.1:3000")))
        XCTAssertNil(Configuracion.hostDeLaTienda(api: url("https://api.ejemplo.mx/api/v1"), web: url("http://192.168.1.20:3000")))
    }

    private func cliente(base: String, web: String) -> ApiClient {
        ProtocoloFalso.reiniciar()
        ProtocoloFalso.respuesta = { _ in (200, "{}") }
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [ProtocoloFalso.self]
        return ApiClient(base: url(base), sesion: URLSession(configuration: config), web: url(web))
    }

    func testCadaPeticionPublicaYPrivadaLlevaElHostDeLaTienda() async throws {
        let api = cliente(base: "https://api.prueba.test/api/v1", web: "https://boletos.prueba.test")
        _ = try await api.get("discovery/events", consulta: ["limit": "1"], auth: false)
        _ = try await api.post("inventory/session", auth: false)
        XCTAssertEqual(ProtocoloFalso.peticiones.count, 2)
        for peticion in ProtocoloFalso.peticiones {
            XCTAssertEqual(peticion.value(forHTTPHeaderField: "X-Tenant-Host"), "boletos.prueba.test")
        }
    }

    func testSinTiendaDistintaNoSeMandaLaCabecera() async throws {
        let api = cliente(base: "http://localhost:4001/api/v1", web: "http://localhost:3000")
        _ = try await api.get("discovery/events", auth: false)
        XCTAssertNil(ProtocoloFalso.peticiones.last?.value(forHTTPHeaderField: "X-Tenant-Host"))
    }

    func testElArteDelEventoSePideAlApiYLoDemasALaWeb() {
        let api: URL = URL(string: "https://api.x/api/v1")!
        let web: URL = URL(string: "https://tienda.x")!
        let arte: URL? = Configuracion.urlImagen("/media/posters/e1-poster-a.jpg", api: api, web: web)
        XCTAssertEqual(arte?.absoluteString, "https://api.x/api/v1/media/posters/e1-poster-a.jpg")
        let portada: URL? = Configuracion.urlImagen("/demo/portadas/x.jpg", api: api, web: web)
        XCTAssertEqual(portada?.absoluteString, "https://tienda.x/demo/portadas/x.jpg")
        let ajena: URL? = Configuracion.urlImagen("https://cdn.x/y.png", api: api, web: web)
        XCTAssertEqual(ajena?.absoluteString, "https://cdn.x/y.png")
    }
}
