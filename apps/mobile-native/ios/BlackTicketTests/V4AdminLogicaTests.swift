import SwiftUI
import XCTest
@testable import BlackTicket

// La lógica sin pantalla del admin en el sistema v4 (`V4AdminLogica`, `V4AdminListaEventos`): fracciones y porcentajes del anillo,
// iniciales, el módulo de cada renglón de «Por atender», las pestañas de la barra, los filtros de Eventos y el texto del chip de estado.

private func ahoraV4Admin() -> Date {
    ISO8601DateFormatter().date(from: "2026-12-21T18:00:00Z") ?? Date(timeIntervalSince1970: 0)
}

private func eventoV4Admin(_ id: String, _ inicia: String?, estado: String = "SCHEDULED", titulo: String? = nil) -> AdminEvento {
    AdminEvento(
        id: id, titulo: titulo ?? "Evento \(id)", estado: estado, inicia: inicia, termina: nil,
        recinto: "Teatro \(id)", ciudad: "CDMX", aforo: 100, ordenesRegistradas: nil)
}

final class V4AdminLogicaTests: XCTestCase {

    // MARK: Anillo

    func testLaFraccionSeQuedaEntreCeroYUno() {
        XCTAssertEqual(V4AdminLogica.fraccion(-0.4), 0)
        XCTAssertEqual(V4AdminLogica.fraccion(0.72), 0.72)
        XCTAssertEqual(V4AdminLogica.fraccion(3), 1)
        XCTAssertEqual(V4AdminLogica.fraccion(Double.nan), 0)
        XCTAssertEqual(V4AdminLogica.fraccion(Double.infinity), 0)
    }

    func testElPorcentajeEsEnteroYRedondea() {
        XCTAssertEqual(V4AdminLogica.porcentaje(0.724), 72)
        XCTAssertEqual(V4AdminLogica.porcentaje(0.726), 73)
        XCTAssertEqual(V4AdminLogica.porcentaje(1.4), 100)
        XCTAssertEqual(V4AdminLogica.porcentaje(-1), 0)
    }

    func testLaRayaDeLoEsperadoSoloDiceAlgoEntreUnoYNoventaYNuevePorCiento() {
        XCTAssertFalse(V4AdminLogica.hayMarca(nil))
        XCTAssertFalse(V4AdminLogica.hayMarca(0))
        XCTAssertFalse(V4AdminLogica.hayMarca(0.004))
        XCTAssertTrue(V4AdminLogica.hayMarca(0.68))
        XCTAssertFalse(V4AdminLogica.hayMarca(0.996))
        XCTAssertFalse(V4AdminLogica.hayMarca(1))
        XCTAssertFalse(V4AdminLogica.hayMarca(Double.nan))
    }

    // MARK: Textos

    func testLasInicialesSonLaPrimeraYLaUltimaPalabra() {
        XCTAssertEqual(V4AdminLogica.iniciales("Ana Lucía Pérez"), "AP")
        XCTAssertEqual(V4AdminLogica.iniciales("mariana"), "M")
        XCTAssertEqual(V4AdminLogica.iniciales("  Luis   Soto "), "LS")
        XCTAssertEqual(V4AdminLogica.iniciales("123 456"), "?")
        XCTAssertEqual(V4AdminLogica.iniciales(""), "?")
    }

    func testPendientesEnSingularYPlural() {
        XCTAssertEqual(V4AdminLogica.textoPendientes(1), "1 pendiente")
        XCTAssertEqual(V4AdminLogica.textoPendientes(6), "6 pendientes")
    }

    func testElEjeDeHorasLlegaA24() {
        XCTAssertEqual(V4AdminLogica.horaDelEje(0), "0:00")
        XCTAssertEqual(V4AdminLogica.horaDelEje(6), "6:00")
        XCTAssertEqual(V4AdminLogica.horaDelEje(24), "24:00")
        XCTAssertEqual(V4AdminLogica.horaDelEje(99), "24:00")
        XCTAssertEqual(V4AdminLogica.horaDelEje(-3), "0:00")
    }

    func testUnEventoPublicadoDiceCosasPorCorregirYUnBorradorParaPublicar() {
        XCTAssertEqual(V4AdminLogica.cosasPorCorregir(3, publicado: true), "Faltan 3 cosas por corregir")
        XCTAssertEqual(V4AdminLogica.cosasPorCorregir(1, publicado: true), "Falta 1 cosa por corregir")
        XCTAssertEqual(V4AdminLogica.cosasPorCorregir(2, publicado: false), "Faltan 2 cosas para publicar")
        XCTAssertEqual(V4AdminLogica.cosasPorCorregir(1, publicado: false), "Falta 1 cosa para publicar")
        XCTAssertEqual(V4AdminLogica.cosasPorCorregir(-4, publicado: true), "Faltan 0 cosas por corregir")
    }

    // MARK: Íconos y barra

    func testCadaRenglonDePorAtenderTieneSuModulo() {
        XCTAssertEqual(V4AdminLogica.moduloDeAtencion(.reembolsos), "a_reembolsos")
        XCTAssertEqual(V4AdminLogica.moduloDeAtencion(.sinEmitir), "a_sinboletos")
        XCTAssertEqual(V4AdminLogica.moduloDeAtencion(.atorados), "a_atorados")
        XCTAssertEqual(V4AdminLogica.moduloDeAtencion(.disputas), "a_contracargos")
    }

    func testLosCanalesConocidosTienenSuGlifoYElRestoElBoleto() {
        XCTAssertEqual(V4AdminLogica.glifoDelCanal("WEB"), "globe")
        XCTAssertEqual(V4AdminLogica.glifoDelCanal("mobile"), "device-mobile")
        XCTAssertEqual(V4AdminLogica.glifoDelCanal("TAQUILLA"), "storefront")
        XCTAssertEqual(V4AdminLogica.glifoDelCanal("PROMOTER"), "megaphone")
        XCTAssertEqual(V4AdminLogica.glifoDelCanal("COURTESY"), "ticket")
        XCTAssertEqual(V4AdminLogica.glifoDelCanal(nil), "ticket")
    }

    func testLaBarraConservaLosIdsYLosTitulosDeLasPestanas() {
        let pestanas: [ItemPestana] = [
            ItemPestana(id: "hoy", titulo: "Hoy", icono: "x", color: Color.red),
            ItemPestana(id: "eventos", titulo: "Eventos", icono: "x", color: Color.red),
            ItemPestana(id: "ordenes", titulo: "Órdenes", icono: "x", color: Color.red),
            ItemPestana(id: "reportes", titulo: "Reportes", icono: "x", color: Color.red),
            ItemPestana(id: "perfil", titulo: "Perfil", icono: "x", color: Color.red),
        ]
        let barra: [V4ItemBarra] = V4AdminLogica.itemsDeBarra(pestanas)
        XCTAssertEqual(barra.map { (i: V4ItemBarra) -> String in i.id }, ["hoy", "eventos", "ordenes", "reportes", "perfil"])
        XCTAssertEqual(
            barra.map { (i: V4ItemBarra) -> String in i.titulo }, ["Hoy", "Eventos", "Órdenes", "Reportes", "Perfil"])
        XCTAssertEqual(
            barra.map { (i: V4ItemBarra) -> String in i.glifo },
            ["house", "calendar-star", "receipt", "chart-bar", "user-circle"])
    }

    func testLosTonosDelAdminPasanAlChipDelSistema() {
        XCTAssertEqual(V4AdminLogica.tonoChip(.exito), .ok)
        XCTAssertEqual(V4AdminLogica.tonoChip(.aviso), .aviso)
        XCTAssertEqual(V4AdminLogica.tonoChip(.peligro), .malo)
        XCTAssertEqual(V4AdminLogica.tonoChip(.neutro), .neutro)
    }
}

final class V4AdminListaEventosTests: XCTestCase {

    private let eventos: [AdminEvento] = [
        eventoV4Admin("a", "2026-12-24T20:00:00Z"),
        eventoV4Admin("b", "2027-02-10T20:00:00Z"),
        eventoV4Admin("c", "2026-11-01T20:00:00Z", estado: "COMPLETED"),
        eventoV4Admin("d", "2026-12-30T20:00:00Z", titulo: "Noche de Stand Up"),
    ]

    func testLosFiltrosTienenSusCuatroNombresEnOrden() {
        XCTAssertEqual(
            V4AdminFiltroEventos.allCases.map { (f: V4AdminFiltroEventos) -> String in f.titulo },
            ["Todos", "Próximos", "Atrasados", "Pasados"])
    }

    func testTodosJuntaLosProximosAgrupadosYLosPasadosAlFinal() {
        let grupos: [AdminGrupoEventos] = V4AdminListaEventos.grupos(
            eventos: eventos, filtro: .todos, texto: "", riesgoPorId: [:], ahora: ahoraV4Admin())
        XCTAssertEqual(V4AdminListaEventos.total(grupos), 4)
        XCTAssertEqual(grupos.last?.titulo, V4AdminListaEventos.tituloPasados)
        XCTAssertEqual(grupos.last?.eventos.map { (e: AdminEvento) -> String in e.id }, ["c"])
    }

    func testProximosNoTraeLosTerminadosYVaDelMasCercanoAlMasLejano() {
        let grupos: [AdminGrupoEventos] = V4AdminListaEventos.grupos(
            eventos: eventos, filtro: .proximos, texto: "", riesgoPorId: [:], ahora: ahoraV4Admin())
        let ids: [String] = grupos.flatMap { (g: AdminGrupoEventos) -> [AdminEvento] in g.eventos }
            .map { (e: AdminEvento) -> String in e.id }
        XCTAssertEqual(ids, ["a", "d", "b"])
    }

    func testPasadosEsUnSoloGrupoYSinPasadosNoHayGrupos() {
        let con: [AdminGrupoEventos] = V4AdminListaEventos.grupos(
            eventos: eventos, filtro: .pasados, texto: "", riesgoPorId: [:], ahora: ahoraV4Admin())
        XCTAssertEqual(con.count, 1)
        XCTAssertEqual(con.first?.titulo, V4AdminListaEventos.tituloPasados)
        let sin: [AdminGrupoEventos] = V4AdminListaEventos.grupos(
            eventos: [eventoV4Admin("a", "2026-12-24T20:00:00Z")], filtro: .pasados, texto: "", riesgoPorId: [:],
            ahora: ahoraV4Admin())
        XCTAssertTrue(sin.isEmpty)
    }

    func testAtrasadosSonLosProximosEnRiesgoOCriticos() {
        let riesgo: [String: AdminNivelRiesgo] = [
            "a": .enRiesgo, "b": .alCorriente, "c": .critico, "d": .vigilar,
        ]
        let grupos: [AdminGrupoEventos] = V4AdminListaEventos.grupos(
            eventos: eventos, filtro: .atrasados, texto: "", riesgoPorId: riesgo, ahora: ahoraV4Admin())
        // «c» es crítico pero ya terminó: solo cuentan los próximos.
        XCTAssertEqual(grupos.flatMap { (g: AdminGrupoEventos) -> [AdminEvento] in g.eventos }.map { (e: AdminEvento) -> String in e.id }, ["a"])
        XCTAssertEqual(grupos.first?.titulo, V4AdminListaEventos.tituloAtrasados)
    }

    func testLaBusquedaFiltraPorTituloYPorSede() {
        let porTitulo: [AdminGrupoEventos] = V4AdminListaEventos.grupos(
            eventos: eventos, filtro: .todos, texto: "stand up", riesgoPorId: [:], ahora: ahoraV4Admin())
        XCTAssertEqual(V4AdminListaEventos.total(porTitulo), 1)
        let porSede: [AdminGrupoEventos] = V4AdminListaEventos.grupos(
            eventos: eventos, filtro: .todos, texto: "Teatro b", riesgoPorId: [:], ahora: ahoraV4Admin())
        XCTAssertEqual(V4AdminListaEventos.total(porSede), 1)
        let nada: [AdminGrupoEventos] = V4AdminListaEventos.grupos(
            eventos: eventos, filtro: .todos, texto: "zzz", riesgoPorId: [:], ahora: ahoraV4Admin())
        XCTAssertTrue(nada.isEmpty)
    }

    // MARK: Chip de estado

    func testElEstadoDelSemaforoUsaLasPalabrasDeLaMaqueta() {
        let enRiesgo: AdminEtiquetaEvento = AdminEtiquetaEvento(texto: "En riesgo", tono: .peligro, esDeRiesgo: true)
        XCTAssertEqual(V4AdminListaEventos.textoDeEstado(enRiesgo, riesgo: .enRiesgo), "Atrasado")
        XCTAssertEqual(V4AdminListaEventos.tonoDeEstado(enRiesgo, riesgo: .enRiesgo), .malo)
        let critico: AdminEtiquetaEvento = AdminEtiquetaEvento(texto: "Crítico", tono: .peligro, esDeRiesgo: true)
        XCTAssertEqual(V4AdminListaEventos.textoDeEstado(critico, riesgo: .critico), "Muy atrasado")
        let vigilar: AdminEtiquetaEvento = AdminEtiquetaEvento(texto: "Vigilar", tono: .aviso, esDeRiesgo: true)
        XCTAssertEqual(V4AdminListaEventos.textoDeEstado(vigilar, riesgo: .vigilar), "Vigilar")
        XCTAssertEqual(V4AdminListaEventos.tonoDeEstado(vigilar, riesgo: .vigilar), .aviso)
        let bien: AdminEtiquetaEvento = AdminEtiquetaEvento(texto: "Va bien", tono: .exito, esDeRiesgo: true)
        XCTAssertEqual(V4AdminListaEventos.textoDeEstado(bien, riesgo: .alCorriente), "Al corriente")
        XCTAssertEqual(V4AdminListaEventos.tonoDeEstado(bien, riesgo: .alCorriente), .info)
    }

    func testLosEstadosQueNoSalenDelSemaforoConservanSuPalabra() {
        let borrador: AdminEtiquetaEvento = AdminEtiquetaEvento(texto: "Borrador", tono: .neutro, esDeRiesgo: false)
        XCTAssertEqual(V4AdminListaEventos.textoDeEstado(borrador, riesgo: nil), "Borrador")
        XCTAssertEqual(V4AdminListaEventos.tonoDeEstado(borrador, riesgo: nil), .neutro)
        let adelantado: AdminEtiquetaEvento = AdminEtiquetaEvento(texto: "Adelantado", tono: .exito, esDeRiesgo: false)
        XCTAssertEqual(V4AdminListaEventos.textoDeEstado(adelantado, riesgo: .alCorriente), "Adelantado")
        XCTAssertEqual(V4AdminListaEventos.tonoDeEstado(adelantado, riesgo: .alCorriente), .ok)
        let sinVentas: AdminEtiquetaEvento = AdminEtiquetaEvento(
            texto: AdminEtiquetaDeEvento.sinVentas, tono: .neutro, esDeRiesgo: true)
        XCTAssertEqual(V4AdminListaEventos.textoDeEstado(sinVentas, riesgo: .alCorriente), AdminEtiquetaDeEvento.sinVentas)
        XCTAssertEqual(V4AdminListaEventos.tonoDeEstado(sinVentas, riesgo: .alCorriente), .neutro)
    }
}
