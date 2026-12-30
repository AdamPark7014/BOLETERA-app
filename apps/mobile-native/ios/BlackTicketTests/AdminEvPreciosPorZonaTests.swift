import XCTest
@testable import BlackTicket

/// Un precio por zona del plano al crear un evento: de dónde salen las zonas, qué precio se conserva y qué falta.
final class AdminEvPreciosPorZonaTests: XCTestCase {
    private typealias P = AdminEvPreciosPorZona
    private let ahora = "2027-01-01T10:00"
    private let recintos: [AdminEvRecinto] = [
        AdminEvRecinto(id: "v1", nombre: "Foro", ciudad: "CDMX", aforo: 100, zonaHoraria: "America/Mexico_City", secciones: 4, estadoDelMapa: nil),
        AdminEvRecinto(id: "v2", nombre: "Arena", ciudad: "MTY", aforo: 500, zonaHoraria: "America/Mexico_City", secciones: 0, estadoDelMapa: nil),
    ]
    private let plano = AdminEvPlano(recintoId: "v1", secciones: [
        AdminEvSeccionDelPlano(slug: "vip", nombre: "VIP", lugares: 40),
        AdminEvSeccionDelPlano(slug: "g-104", nombre: "Gradería · 104", lugares: 100),
        AdminEvSeccionDelPlano(slug: "g-105", nombre: "Gradería · 105", lugares: 120),
        AdminEvSeccionDelPlano(slug: "balcon", nombre: "Balcón", lugares: 60),
    ])

    private func borrador(_ zonas: [AdminEvZonaBorrador]) -> AdminEvBorrador {
        var b = AdminEvBorrador()
        b.titulo = "Concierto"
        b.inicio = "2027-03-14T20:00"
        b.recintoId = "v1"
        b.zonas = zonas
        return b
    }

    private func enElPlano() -> AdminEvBorrador {
        P.conZonasDelPlano(borrador([AdminEvZonaBorrador(nombre: "General", precio: 0, cupo: nil)]), plano)
    }

    func testElPlanoSeLeeDeLaVistaCorta() {
        let raw = #"{"venue":{},"layout":{"summary":{"sections":[{"slug":"vip","name":"VIP","capacity":40},{"name":"Pista","capacity":300},{"slug":"x","name":""}]}}}"#
        XCTAssertEqual(AdminEvPlano.desde(Data(raw.utf8), recintoId: "v1").secciones, [
            AdminEvSeccionDelPlano(slug: "vip", nombre: "VIP", lugares: 40),
            AdminEvSeccionDelPlano(slug: "", nombre: "Pista", lugares: 300),
        ])
    }

    func testLasZonasEntranSinPrecioYConSusLugares() {
        let b = enElPlano()
        XCTAssertTrue(b.preciosPorPlano)
        XCTAssertEqual(b.cupoTotal, 320)
        XCTAssertEqual(b.zonas.map { $0.precio }, [0, 0, 0, 0])
        XCTAssertEqual(P.conZonasDelPlano(b, plano), b)
    }

    func testConservaElPrecioPorNombreYDiceElQueNoEsDeNingunaZona() {
        let b = P.conZonasDelPlano(borrador([
            AdminEvZonaBorrador(nombre: "vip", precio: 1800, cupo: nil),
            AdminEvZonaBorrador(nombre: "balcon", precio: 400, cupo: 9),
            AdminEvZonaBorrador(nombre: "Oro", precio: 900, cupo: nil),
        ]), plano)
        XCTAssertEqual(b.zonas.map { $0.precio }, [1800, 0, 0, 400])
        XCTAssertTrue(b.notaDePrecios.contains("Oro"))
    }

    func testUnSoloPrecioGeneralValeParaTodoElPlano() {
        let b = P.conZonasDelPlano(borrador([AdminEvZonaBorrador(nombre: "General", precio: 650, cupo: nil)]), plano)
        XCTAssertEqual(b.zonas.map { $0.precio }, [650, 650, 650, 650])
        XCTAssertEqual(b.notaDePrecios, "")
    }

    func testUnRecintoSinPlanoVuelveALaZonaEscritaAMano() {
        var b = enElPlano()
        b.recintoId = "v2"
        b = P.conZonasDelPlano(b, nil)
        XCTAssertFalse(b.preciosPorPlano)
        XCTAssertEqual(b.zonas.map { $0.nombre }, ["General"])
        let aMano = borrador([AdminEvZonaBorrador(nombre: "VIP", precio: 5, cupo: 5)])
        XCTAssertEqual(P.conZonasDelPlano(aMano, nil), aMano)
    }

    func testUnaGiraConservaSusZonasYElPlanoNoMezclaRecintos() {
        let otra = AdminEvFuncionBorrador(inicio: "2027-03-20T20:00", puertas: "", recintoTexto: "Arena", ciudad: "MTY", recintoId: "v2")
        var gira = borrador([AdminEvZonaBorrador(nombre: "VIP", precio: 5, cupo: 5)])
        gira.funciones = [otra]
        XCTAssertEqual(P.conZonasDelPlano(gira, plano), gira)
        var b = P.ponerEnLasQueFaltan(100, de: enElPlano())
        b.funciones = [otra]
        XCTAssertEqual(AdminEvRevision.revisar(b, recintos: recintos, ahoraLocal: ahora, plano: .listo).map { $0.campo }, [.funciones])
    }

    func testUnaGraderiaEsUnSoloCampoHastaQueSeSepara() {
        let b = enElPlano()
        let g = P.grupos(b.zonas, separadas: false)
        XCTAssertEqual(g.map { $0.etiqueta }, ["VIP", "Gradería (2 secciones)", "Balcón"])
        XCTAssertEqual(g[1].lugares, 220)
        XCTAssertEqual(P.grupos(b.zonas, separadas: true).count, 4)
        XCTAssertTrue(P.sePuedenSeparar(b.zonas, separadas: false))
        XCTAssertEqual(P.grupos(P.poner(300, en: [1], de: b).zonas, separadas: false).count, 4)
    }

    func testElPrecioEscritoSeCopiaALasQueFaltan() {
        let b = P.poner(1200, en: [0], de: enElPlano())
        XCTAssertEqual(P.precioParaLasDemas(P.grupos(b.zonas, separadas: false)), 1200)
        let lleno = P.ponerEnLasQueFaltan(1200, de: b)
        XCTAssertEqual(lleno.zonas.map { $0.precio }, [1200, 1200, 1200, 1200])
        XCTAssertNil(P.precioParaLasDemas(P.grupos(lleno.zonas, separadas: false)))
    }

    func testFaltaUnPrecioPorCampoYConTodosSePuedeCrear() {
        let b = enElPlano()
        XCTAssertEqual(AdminEvRevision.revisar(b, recintos: recintos, ahoraLocal: ahora, plano: .listo).map { $0.indice }, [0, 1, 3])
        let lleno = P.ponerEnLasQueFaltan(500, de: b)
        XCTAssertTrue(AdminEvRevision.revisar(lleno, recintos: recintos, ahoraLocal: ahora, plano: .listo).isEmpty)
        XCTAssertEqual(AdminEvRevision.revisar(b, recintos: recintos, ahoraLocal: ahora, plano: .leyendo).count, 1)
        XCTAssertEqual(AdminEvRevision.revisar(b, recintos: recintos, ahoraLocal: ahora, plano: .fallo("x")).count, 1)
    }

    func testLaSeccionViajaAlServidorSoloSiVieneDelPlano() {
        let zonas = AdminEvCuerpos.crear(enElPlano())["zones"] as? [[String: Any]]
        XCTAssertEqual(zonas?.first?["zone"] as? String, "vip")
        let aMano = AdminEvCuerpos.crear(borrador([AdminEvZonaBorrador(nombre: "VIP", precio: 5, cupo: 5)]))["zones"] as? [[String: Any]]
        XCTAssertNil(aMano?.first?["zone"])
    }

    func testElAvisoDiceLasPrimerasFaltasYCuantasMas() {
        let faltas = (1...8).map { AdminEvFalta(campo: .zonas, mensaje: "Falta \($0)") }
        XCTAssertEqual(V4AdminCrearLogica.lineasDeFaltas(faltas).last, "Y 2 más.")
        XCTAssertEqual(V4AdminCrearLogica.lineasDeFaltas(Array(faltas.prefix(6))).count, 6)
    }
}
