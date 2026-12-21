import XCTest
@testable import BlackTicket

// Equipo en el iPhone según el API (`organization.controller.ts:60-90`, `roles.guard.ts:29`, `team-role.ts`): quién ve la lista,
// quién invita o da de baja y a quién se le puede dar de baja. Y los avisos antes de perder lo escrito (paridad con Android).

private func miembro(_ id: String, _ rol: String, activo: Bool = true) -> AdminMiembro {
    AdminMiembro(id: id, correo: "\(id)@correo.com", nombre: id, apellido: "X", rol: rol, activo: activo, ultimoAcceso: nil)
}

final class AdminEquipoRolesTests: XCTestCase {

    // MARK: Quién ve y quién maneja

    func testVenAdministracionYElGerenteDeRecinto() {
        for rol in ["ADMIN", "SUPER_ADMIN", "VENUE_MANAGER", "admin"] {
            XCTAssertTrue(AdminEquipoCalculo.puedeVer(rol: rol), rol)
        }
    }

    func testElPromotorYLosDemasNoVenElEquipoPorqueElAPILesDa403() {
        // `@Roles` lista al promotor, pero RolesGuard solo lo deja entrar a las rutas de su portal.
        for rol in ["PROMOTER", "FINANCE", "MARKETING", "SUPPORT", "AUDITOR", "TAQUILLA", "SCANNER", "CUSTOMER", "", nil] as [String?] {
            XCTAssertFalse(AdminEquipoCalculo.puedeVer(rol: rol), rol ?? "nil")
        }
    }

    func testSoloAdministracionInvitaYDaDeBaja() {
        XCTAssertTrue(AdminEquipoCalculo.puedeAdministrar(rol: "ADMIN"))
        XCTAssertTrue(AdminEquipoCalculo.puedeAdministrar(rol: "SUPER_ADMIN"))
        XCTAssertFalse(AdminEquipoCalculo.puedeAdministrar(rol: "VENUE_MANAGER"), "el gerente de recinto solo mira")
        XCTAssertFalse(AdminEquipoCalculo.puedeAdministrar(rol: "PROMOTER"))
    }

    func testQuienAdministraTambienVe() {
        for rol in ["ADMIN", "SUPER_ADMIN"] {
            XCTAssertTrue(AdminEquipoCalculo.puedeVer(rol: rol))
            XCTAssertTrue(AdminEquipoCalculo.puedeAdministrar(rol: rol))
        }
    }

    func testLaFilaDelPerfilDiceLoQueHaceCadaRol() {
        XCTAssertEqual(AdminEquipoCalculo.subtituloDeLaFila(rol: "ADMIN"), "Altas, bajas y quién puede entrar")
        XCTAssertEqual(AdminEquipoCalculo.subtituloDeLaFila(rol: "VENUE_MANAGER"), "Quién está en tu equipo")
    }

    // MARK: A quién se le puede dar de baja

    func testNadieSeDaDeBajaASiMismoNiElSuperAdministrador() {
        let yo = miembro("u1", "SUPER_ADMIN")
        XCTAssertEqual(
            AdminEquipoCalculo.motivoSinCambiar(actor: "SUPER_ADMIN", miembro: yo, esYo: true),
            "No puedes dar de baja tu propia cuenta.")
        XCTAssertFalse(AdminEquipoCalculo.puedeCambiar(actor: "SUPER_ADMIN", miembro: yo, esYo: true))
    }

    func testElSuperAdministradorPuedeConTodosLosDemas() {
        for rol in ["ADMIN", "SUPER_ADMIN", "PROMOTER", "TAQUILLA", "SCANNER", "VENUE_MANAGER"] {
            XCTAssertNil(AdminEquipoCalculo.motivoSinCambiar(actor: "SUPER_ADMIN", miembro: miembro("u2", rol), esYo: false), rol)
        }
    }

    func testUnAdministradorNoToca_AOtroAdministradorNiAUnSuperAdministrador() {
        XCTAssertEqual(
            AdminEquipoCalculo.motivoSinCambiar(actor: "ADMIN", miembro: miembro("u2", "ADMIN"), esYo: false),
            "No puedes modificar a alguien de tu mismo rango o superior.",
            "mismo rango: el API responde 403 (roleRank(target) >= roleRank(actor))")
        XCTAssertEqual(
            AdminEquipoCalculo.motivoSinCambiar(actor: "ADMIN", miembro: miembro("u3", "SUPER_ADMIN"), esYo: false),
            "Solo un súper administrador modifica a otro.")
    }

    func testUnAdministradorSiTocaALosDeMenorRango() {
        for rol in ["PROMOTER", "VENUE_MANAGER", "TAQUILLA", "SCANNER", "FINANCE"] {
            XCTAssertNil(AdminEquipoCalculo.motivoSinCambiar(actor: "ADMIN", miembro: miembro("u4", rol), esYo: false), rol)
        }
    }

    func testPuedeCambiarEsLoQueDiceElMotivo() {
        for actor in ["ADMIN", "SUPER_ADMIN", "PROMOTER", "VENUE_MANAGER", nil] as [String?] {
            for rol in ["ADMIN", "SUPER_ADMIN", "TAQUILLA", "PROMOTER"] {
                for esYo in [true, false] {
                    let m = miembro("u5", rol)
                    XCTAssertEqual(
                        AdminEquipoCalculo.puedeCambiar(actor: actor, miembro: m, esYo: esYo),
                        AdminEquipoCalculo.motivoSinCambiar(actor: actor, miembro: m, esYo: esYo) == nil)
                }
            }
        }
    }

    // MARK: Quien solo mira

    func testElGerenteDeRecintoNoActuaSobreNadieAunqueSuRangoSeaMayor() {
        let taquilla = miembro("u6", "TAQUILLA")
        // Por rango (3 > 2) la regla de bajas lo dejaría; pero el API le da 403 al PATCH: la pantalla no se lo ofrece.
        XCTAssertNil(AdminEquipoCalculo.motivoSinCambiar(actor: "VENUE_MANAGER", miembro: taquilla, esYo: false))
        XCTAssertEqual(
            AdminEquipoCalculo.motivoSinActuar(actor: "VENUE_MANAGER", miembro: taquilla, esYo: false),
            AdminEquipoCalculo.soloLectura)
    }

    func testQuienAdministraActuaDondeLasReglasLoDejan() {
        XCTAssertNil(AdminEquipoCalculo.motivoSinActuar(actor: "ADMIN", miembro: miembro("u7", "TAQUILLA"), esYo: false))
        XCTAssertEqual(
            AdminEquipoCalculo.motivoSinActuar(actor: "ADMIN", miembro: miembro("u8", "ADMIN"), esYo: false),
            "No puedes modificar a alguien de tu mismo rango o superior.")
    }

    func testElAvisoDeSoloLecturaEsElMismoDeAndroid() {
        XCTAssertEqual(
            AdminEquipoCalculo.soloLectura,
            "Tu rol puede ver al equipo, pero solo quien administra la organización invita o da de baja.")
    }
}

final class AdminDescartarTests: XCTestCase {

    func testUnFormularioVacioNoPideDescartar() {
        XCTAssertFalse(AdminDescartar.hayAlgoEscrito(AdminMiembroBorrador()))
    }

    func testEspaciosEnBlancoNoCuentanComoEscrito() {
        var b = AdminMiembroBorrador()
        b.nombre = "   "
        b.correo = "\n "
        XCTAssertFalse(AdminDescartar.hayAlgoEscrito(b))
    }

    func testCualquierCampoDeTextoEscritoPideDescartar() {
        var a = AdminMiembroBorrador()
        a.nombre = "Ana"
        XCTAssertTrue(AdminDescartar.hayAlgoEscrito(a))
        var b = AdminMiembroBorrador()
        b.apellido = "Ruiz"
        XCTAssertTrue(AdminDescartar.hayAlgoEscrito(b))
        var c = AdminMiembroBorrador()
        c.correo = "a@b.com"
        XCTAssertTrue(AdminDescartar.hayAlgoEscrito(c))
    }

    func testSoloElegirUnRolNoEsTextoEscrito() {
        var b = AdminMiembroBorrador()
        b.rol = "ADMIN"
        XCTAssertFalse(AdminDescartar.hayAlgoEscrito(b))
    }

    func testElDeslizonSeBloqueaConAlgoEscritoOMientrasSeEnvia() {
        XCTAssertFalse(AdminDescartar.bloqueaElDeslizon(hayAlgo: false, trabajando: false))
        XCTAssertTrue(AdminDescartar.bloqueaElDeslizon(hayAlgo: true, trabajando: false))
        XCTAssertTrue(AdminDescartar.bloqueaElDeslizon(hayAlgo: false, trabajando: true))
    }

    func testLosAjustesDeZonaPidenGuardarSoloConCambiosSinGuardarYZonaVigente() {
        XCTAssertTrue(AdminDescartar.ajustesDeZonaPidenGuardar(mapaSinGuardar: true, zonaExiste: true))
        XCTAssertFalse(AdminDescartar.ajustesDeZonaPidenGuardar(mapaSinGuardar: false, zonaExiste: true))
        XCTAssertFalse(AdminDescartar.ajustesDeZonaPidenGuardar(mapaSinGuardar: true, zonaExiste: false))
    }

    func testLosTextosDelAvisoEstanEscritos() {
        XCTAssertEqual(AdminDescartar.titulo, "¿Descartar lo que escribiste?")
        XCTAssertEqual(AdminDescartar.accion, "Descartar")
        XCTAssertFalse(AdminDescartar.mensaje.isEmpty)
        XCTAssertTrue(AdminDescartar.ajustesDeZonaSinGuardar.contains("borrador"))
    }
}
