import XCTest
import SwiftUI
@testable import BlackTicket

/// Tabla de perfiles: la misma que Android (`PerfilTest.kt`) y que `APP-PERFILES.md`.
final class PerfilTests: XCTestCase {
    override func tearDown() {
        ModulosDelServidor.poner(rol: nil, modulos: nil)
        super.tearDown()
    }

    func testLaListaDelServidorMandaSobreLaCopiaDeLaApp() {
        ModulosDelServidor.poner(rol: "finance", modulos: ["admin.reportes", "puerta.escanear", "modulo.que.esta.app.no.conoce"])
        XCTAssertEqual(perfilesDisponibles("FINANCE"), [.admin, .puerta, .comprador])
        XCTAssertTrue(NegPermisos.puedeVerReportes("FINANCE"))
        XCTAssertFalse(NegPermisos.puedeVerOrdenes("FINANCE"))
        // La lista es de ese rol: a otro no se le aplica.
        XCTAssertTrue(NegPermisos.puedeVerOrdenes("ADMIN"))
    }

    func testSinListaDelServidorValeLaCopia() {
        ModulosDelServidor.poner(rol: "FINANCE", modulos: [])
        XCTAssertTrue(NegPermisos.puedeVerOrdenes("FINANCE"))
        XCTAssertTrue(modulosDe("ROL_NUEVO").isEmpty)
        XCTAssertFalse(modulosDe("ADMIN").contains { $0.hasSuffix(".boletos") })
    }

    func testUnServidorAnteriorNoEscondeLosModulosRecientes() {
        ModulosDelServidor.poner(rol: "VENUE_MANAGER", modulos: ["admin.eventos"])
        XCTAssertEqual(modulosDe("VENUE_MANAGER"), ["admin.eventos", "admin.equipo", "admin.cajas", "admin.artistas", "admin.abonos"])
        ModulosDelServidor.poner(rol: "VENUE_MANAGER", modulos: ["admin.eventos", "admin.cajas"])
        XCTAssertEqual(modulosDe("VENUE_MANAGER"), ["admin.eventos", "admin.cajas"])
    }

    func testLosModulosLleganDeAuthMeYSeGuardanConLaCuenta() throws {
        let json = #"{"id":"u1","email":"prueba@example.com","role":"FINANCE","modules":["admin.ordenes"]}"#
        let u = try JSONDecoder().decode(Usuario.self, from: Data(json.utf8))
        XCTAssertEqual(u.modules, ["admin.ordenes"])
        XCTAssertEqual(try JSONDecoder().decode(Usuario.self, from: JSONEncoder().encode(u)).modules, ["admin.ordenes"])
    }


    func testCadaRolAbreSuInterfaz() {
        XCTAssertEqual(perfilDe("CUSTOMER"), .comprador)
        XCTAssertEqual(perfilDe(nil), .comprador)
        XCTAssertEqual(perfilDe("ROL_NUEVO"), .comprador)
        XCTAssertEqual(perfilDe("SUPER_ADMIN"), .admin)
        XCTAssertEqual(perfilDe("finance"), .admin)
        XCTAssertEqual(perfilDe("PROMOTER"), .promotor)
        XCTAssertEqual(perfilDe("TAQUILLA_SUPERVISOR"), .taquilla)
        XCTAssertEqual(perfilDe("SCANNER"), .puerta)
    }

    func testLaInterfazInicialSiempreEstaEntreLasDisponibles() {
        let roles = [
            "CUSTOMER", "PROMOTER", "VENUE_MANAGER", "ARTIST", "ADMIN", "SUPER_ADMIN", "TAQUILLA",
            "TAQUILLA_SUPERVISOR", "TAQUILLA_ADMIN", "SCANNER", "FINANCE", "MARKETING", "SUPPORT",
            "AUDITOR", "AFFILIATE",
        ]
        for rol in roles {
            XCTAssertEqual(perfilesDisponibles(rol).first, perfilDe(rol), rol)
        }
    }

    func testSoloQuienCobraPuedeAbrirTaquilla() {
        XCTAssertTrue(perfilesDisponibles("ADMIN").contains(.taquilla))
        XCTAssertFalse(perfilesDisponibles("FINANCE").contains(.taquilla))
        XCTAssertFalse(perfilesDisponibles("SCANNER").contains(.taquilla))
        XCTAssertFalse(perfilesDisponibles("PROMOTER").contains(.admin))
    }

    func testNombresDeRolEnEspanol() {
        XCTAssertEqual(nombreDeRol("SCANNER"), "Control de acceso")
        XCTAssertEqual(nombreDeRol(nil), "Comprador")
        XCTAssertEqual(nombreDeRol("rol-nuevo"), "Comprador")
    }

    func testCadaPerfilTieneIconoYEtiqueta() {
        for perfil in Perfil.allCases {
            XCTAssertFalse(perfil.etiqueta.isEmpty)
            XCTAssertFalse(perfil.descripcion.isEmpty)
            XCTAssertFalse(perfil.icono.isEmpty)
        }
    }
}

/// Los colores de cada piel son EXACTAMENTE los de Android (`ui/Temas.kt`).
final class PielesTests: XCTestCase {

    /// Sistema v2: el comprador es Noche (canvas casi negro, oro champaña) y Marfil es su gemelo claro. Los números salen de
    /// `BtTemas`; si una piel se desvía de los tokens, esta prueba lo dice.
    func testCompradorEsNocheConOroChampana() {
        let h = Pieles.comprador.hex
        XCTAssertEqual(h.fondo, 0x050506)
        XCTAssertEqual(h.superficie, 0x17171C)
        XCTAssertEqual(h.acento, 0xD6B27A)
        XCTAssertEqual(h.sobreAcento, 0x120E08)
        XCTAssertEqual(h.tinta, 0xF5F5F7)
        XCTAssertTrue(h.oscura)
        XCTAssertTrue(Pieles.comprador.v2)
    }

    func testCompradorMarfilEsSuGemeloClaro() {
        let h = Pieles.compradorMarfil.hex
        XCTAssertEqual(h.fondo, 0xF3F3F5)
        XCTAssertEqual(h.superficie, 0xFFFFFF)
        XCTAssertEqual(h.acento, 0x7D5F33)
        XCTAssertEqual(h.tinta, 0x0A0A0C)
        XCTAssertFalse(h.oscura)
        XCTAssertTrue(Pieles.compradorMarfil.v2)
        XCTAssertEqual(Pieles.de(.comprador, oscuro: false), Pieles.compradorMarfil)
        XCTAssertEqual(Pieles.de(.comprador, oscuro: true), Pieles.comprador)
        // Por omisión (sin elegir) el comprador es Noche.
        XCTAssertEqual(Pieles.de(.comprador), Pieles.comprador)
    }

    /// Solo el comprador estrena el sistema v2: las demás pieles siguen como estaban hasta sus fases.
    func testSoloElCompradorEsV2() {
        for perfil in Perfil.allCases {
            XCTAssertEqual(Pieles.de(perfil).v2, perfil == .comprador, "\(perfil)")
        }
    }

    /// Cada color de la piel v2 coincide con el token del mismo tema (la piel es un espejo de `BtTemas`, no otra paleta).
    func testLasPielesV2NoSeDesvianDeLosTokens() {
        XCTAssertEqual(Pieles.comprador.bt.oscuro, true)
        XCTAssertEqual(Pieles.compradorMarfil.bt.oscuro, false)
        XCTAssertEqual(UIColor(Pieles.comprador.bt.canvas).hexRgb, 0x050506)
        XCTAssertEqual(UIColor(Pieles.compradorMarfil.bt.canvas).hexRgb, 0xF3F3F5)
        XCTAssertEqual(UIColor(Pieles.comprador.bt.gold).hexRgb, Pieles.comprador.hex.acento)
        XCTAssertEqual(UIColor(Pieles.compradorMarfil.bt.goldText).hexRgb, Pieles.compradorMarfil.hex.acento)
    }

    func testAdminEsClaroConTintaNegra() {
        let h = Pieles.admin.hex
        XCTAssertEqual(h.fondo, 0xF6F3EE)
        XCTAssertEqual(h.superficie, 0xFFFFFF)
        XCTAssertEqual(h.acento, 0x141414)
        XCTAssertEqual(h.sobreAcento, 0xA68A6B)
        XCTAssertFalse(h.oscura)
    }

    func testPromotorEsVerde() {
        let h = Pieles.promotor.hex
        XCTAssertEqual(h.fondo, 0xF3F6F2)
        XCTAssertEqual(h.acento, 0x1E7A55)
        XCTAssertEqual(h.destacado, 0x0F3D2B)
        XCTAssertFalse(h.oscura)
    }

    func testTaquillaEsAmbarOscuro() {
        let h = Pieles.taquilla.hex
        XCTAssertEqual(h.fondo, 0x16130F)
        XCTAssertEqual(h.acento, 0xF2B54A)
        XCTAssertEqual(h.sobreAcento, 0x1A1205)
        XCTAssertTrue(h.oscura)
    }

    func testPuertaEsAzulNocheConVerde() {
        let h = Pieles.puerta.hex
        XCTAssertEqual(h.fondo, 0x0B0F14)
        XCTAssertEqual(h.acento, 0x4ADE80)
        XCTAssertEqual(h.destacado, 0x15803D)
        XCTAssertTrue(h.oscura)
    }

    func testCadaPerfilTieneSuPielYLasCincoSonDistintas() {
        var fondos = Set<UInt32>()
        for perfil in Perfil.allCases {
            fondos.insert(Pieles.de(perfil).hex.fondo)
        }
        // Admin y promotor son claros pero no iguales; ninguna piel repite fondo.
        XCTAssertEqual(fondos.count, Perfil.allCases.count)
    }
}


private extension UIColor {
    /// 0xRRGGBB de un color sRGB (para comparar con los hex de las pieles).
    var hexRgb: UInt32 {
        var r: CGFloat = 0, g: CGFloat = 0, b: CGFloat = 0, a: CGFloat = 0
        getRed(&r, green: &g, blue: &b, alpha: &a)
        return (UInt32((r * 255).rounded()) << 16) | (UInt32((g * 255).rounded()) << 8) | UInt32((b * 255).rounded())
    }
}
