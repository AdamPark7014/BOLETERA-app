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

    // MARK: Órdenes

    func testLasInicialesDeUnaOrdenSonLasDeLasDosPrimerasPalabras() {
        XCTAssertEqual(V4AdminLogica.inicialesDeOrden("Ana López Pérez"), "AL")
        XCTAssertEqual(V4AdminLogica.inicialesDeOrden("marco aguilar"), "MA")
        XCTAssertEqual(V4AdminLogica.inicialesDeOrden("Sofía"), "S")
        XCTAssertEqual(V4AdminLogica.inicialesDeOrden("  Carlos   Mendoza Ibarra "), "CM")
        XCTAssertEqual(V4AdminLogica.inicialesDeOrden("123 456"), "?")
        XCTAssertEqual(V4AdminLogica.inicialesDeOrden(""), "?")
    }

    func testCuandoDeUnaOrdenDiceHoyAyerOLaFecha() {
        // 2026-12-21 18:00 UTC = 12:00 en la Ciudad de México (UTC-6).
        let ahora: Date = ahoraV4Admin()
        let hoy: Date = ISO8601DateFormatter().date(from: "2026-12-22T03:36:00Z") ?? ahora  // 21:36 del 21 de dic en México
        XCTAssertEqual(V4AdminLogica.cuandoDeOrden(hoy, ahora: ahora), "hoy 21:36")
        let ayer: Date = ISO8601DateFormatter().date(from: "2026-12-21T00:05:00Z") ?? ahora  // 18:05 del 20 de dic
        XCTAssertEqual(V4AdminLogica.cuandoDeOrden(ayer, ahora: ahora), "ayer 18:05")
        let antes: Date = ISO8601DateFormatter().date(from: "2026-12-14T19:30:00Z") ?? ahora  // 13:30 del 14 de dic
        XCTAssertEqual(V4AdminLogica.cuandoDeOrden(antes, ahora: ahora), "14 dic 13:30")
    }

    // MARK: Evento por dentro

    func testElEstadoDelEventoUsaLasPalabrasDeLaMaqueta() {
        XCTAssertEqual(V4AdminLogica.estadoDelEvento("SCHEDULED").texto, "En venta")
        XCTAssertEqual(V4AdminLogica.estadoDelEvento("SCHEDULED").tono, .ok)
        XCTAssertEqual(V4AdminLogica.estadoDelEvento("LIVE").texto, "En curso")
        XCTAssertEqual(V4AdminLogica.estadoDelEvento("DRAFT").texto, "Borrador")
        XCTAssertEqual(V4AdminLogica.estadoDelEvento("draft").tono, .neutro)
        XCTAssertEqual(V4AdminLogica.estadoDelEvento("CANCELLED").tono, .malo)
        XCTAssertEqual(V4AdminLogica.estadoDelEvento(nil).tono, V4AdminLogica.tonoChip(AdminEtiquetas.tonoEvento(nil)))
    }

    func testLasZonasMasCarasTomanElPrimerColorDeLaRampa() {
        let precios: [Double] = [350, 1200, 800, 350]
        XCTAssertEqual(V4AdminLogica.puestoDeZona(precio: 1200, entre: precios), 0)
        XCTAssertEqual(V4AdminLogica.puestoDeZona(precio: 800, entre: precios), 1)
        // Dos zonas con el mismo precio comparten color.
        XCTAssertEqual(V4AdminLogica.puestoDeZona(precio: 350, entre: precios), 2)
        // Con más zonas que colores, las baratas repiten el último.
        XCTAssertEqual(V4AdminLogica.puestoDeZona(precio: 10, entre: [500, 400, 300, 200, 100, 10]), 3)
        XCTAssertEqual(V4AdminLogica.puestoDeZona(precio: 99, entre: []), 0)
    }

    func testLasPestanasDelEventoSiempreTerminanEnGestionar() {
        let visibles: [V4AdminPestanaEvento] = V4AdminPestanaEvento.visibles([.resumen, .zonas, .dinero])
        XCTAssertEqual(visibles, [.resumen, .zonas, .dinero, .gestionar])
        XCTAssertEqual(V4AdminPestanaEvento.visibles([.resumen]), [.resumen, .gestionar])
    }

    func testLaPestanaElegidaQueYaNoExisteCaeEnLaPrimera() {
        let visibles: [V4AdminPestanaEvento] = [.resumen, .zonas, .gestionar]
        XCTAssertEqual(V4AdminPestanaEvento.activa(elegida: .zonas, visibles: visibles), .zonas)
        XCTAssertEqual(V4AdminPestanaEvento.activa(elegida: .dinero, visibles: visibles), .resumen)
    }

    func testLasPestanasDelEventoConservanLosIdentificadoresDeSiempre() {
        XCTAssertEqual(V4AdminPestanaEvento.resumen.identificador, "admin-seccion-resumen")
        XCTAssertEqual(V4AdminPestanaEvento.zonas.identificador, "admin-seccion-zonas")
        XCTAssertEqual(V4AdminPestanaEvento.dias.identificador, "admin-seccion-dias")
        XCTAssertEqual(V4AdminPestanaEvento.dinero.identificador, "admin-seccion-dinero")
        XCTAssertEqual(V4AdminPestanaEvento(AdminSeccionEvento.dias), .dias)
    }
}

final class V4AdminReportesLogicaTests: XCTestCase {

    func testElNombreDelDiaSaleDelCalendarioDeMexico() {
        XCTAssertEqual(V4AdminReportesLogica.nombreDelDia("2026-12-20", esHoy: false), "dom")
        XCTAssertEqual(V4AdminReportesLogica.nombreDelDia("2026-12-23", esHoy: false), "mié")
        XCTAssertEqual(V4AdminReportesLogica.nombreDelDia("2026-12-26", esHoy: false), "sáb")
        XCTAssertEqual(V4AdminReportesLogica.nombreDelDia("2026-12-21", esHoy: true), "hoy")
    }

    func testLosRotulosDeSieteDiasSonLosNombresYElUltimoEsHoy() {
        let dias: [String] = ["2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18", "2026-12-19", "2026-12-20", "2026-12-21"]
        XCTAssertEqual(V4AdminReportesLogica.rotulos(dias), ["mar", "mié", "jue", "vie", "sáb", "dom", "hoy"])
    }

    func testLosRotulosDeTreintaDiasSoloMarcanCadaCincoDiasYHoy() {
        var dias: [String] = []
        for d in 0..<30 { dias.append(String(format: "2026-11-%02d", d + 1)) }
        let rotulos: [String] = V4AdminReportesLogica.rotulos(dias)
        XCTAssertEqual(rotulos.count, 30)
        XCTAssertEqual(rotulos.last, "hoy")
        XCTAssertEqual(rotulos[24], "25 nov")
        XCTAssertEqual(rotulos[0], "")
        XCTAssertEqual(rotulos.filter { (r: String) -> Bool in !r.isEmpty }.count, 6)
    }

    func testLaCifraDeArribaDeLaBarraSeAbrevia() {
        XCTAssertEqual(V4AdminReportesLogica.abreviar(242_000), "$242 k")
        XCTAssertEqual(V4AdminReportesLogica.abreviar(1_264_310), "$1.3 M")
        XCTAssertEqual(V4AdminReportesLogica.abreviar(2_000_000), "$2 M")
        XCTAssertTrue(V4AdminReportesLogica.abreviar(950).contains("950"))
        XCTAssertFalse(V4AdminReportesLogica.abreviar(950).contains("k"))
    }

    func testUnaBarraConVentaNuncaDesapareceYUnaSinVentaSi() {
        XCTAssertEqual(V4AdminReportesLogica.fraccionDeBarra(0, maximo: 100), 0)
        XCTAssertEqual(V4AdminReportesLogica.fraccionDeBarra(1, maximo: 100_000), 0.04)
        XCTAssertEqual(V4AdminReportesLogica.fraccionDeBarra(50, maximo: 100), 0.5)
        XCTAssertEqual(V4AdminReportesLogica.fraccionDeBarra(500, maximo: 100), 1)
        XCTAssertEqual(V4AdminReportesLogica.fraccionDeBarra(10, maximo: 0), 0)
    }

    func testLasConversionesDelEmbudoUsanLasPalabrasDeLaMaqueta() {
        XCTAssertEqual(V4AdminReportesLogica.textoDeConversion(1310, de: 18420, "de las visitas"), "7.1 % de las visitas")
        XCTAssertEqual(V4AdminReportesLogica.textoDeConversion(842, de: 1310, "de los apartados"), "64 % de los apartados")
        XCTAssertEqual(V4AdminReportesLogica.textoDeConversion(764, de: 842, "de las órdenes"), "91 % de las órdenes")
        XCTAssertEqual(V4AdminReportesLogica.conversion(5, de: 100), "5 %")
        XCTAssertNil(V4AdminReportesLogica.conversion(3, de: 0))
    }

    func testLosEscalonesDelEmbudoSeAngostanSinBajarDeCuarentaYCincoPorCiento() {
        XCTAssertEqual(V4AdminReportesLogica.anchoDeEscalon(1310, base: 1310), 1)
        XCTAssertEqual(V4AdminReportesLogica.anchoDeEscalon(842, base: 1310), 842.0 / 1310.0, accuracy: 0.0001)
        XCTAssertEqual(V4AdminReportesLogica.anchoDeEscalon(10, base: 1310), 0.45)
        XCTAssertEqual(V4AdminReportesLogica.anchoDeEscalon(10, base: 0), 1)
    }

    func testElEventoDeLaMetaEsElElegidoOElDeMasIngresos() {
        let a: AdminRitmoEvento = ritmoV4Admin("a", ingresos: 900)
        let b: AdminRitmoEvento = ritmoV4Admin("b", ingresos: 100)
        XCTAssertEqual(V4AdminReportesLogica.eventoDeLaMeta(elegido: "b", lista: [a, b])?.id, "b")
        XCTAssertEqual(V4AdminReportesLogica.eventoDeLaMeta(elegido: "zzz", lista: [a, b])?.id, "a")
        XCTAssertEqual(V4AdminReportesLogica.eventoDeLaMeta(elegido: nil, lista: [a, b])?.id, "a")
        XCTAssertNil(V4AdminReportesLogica.eventoDeLaMeta(elegido: "a", lista: []))
    }
}

private func ritmoV4Admin(_ id: String, ingresos: Double) -> AdminRitmoEvento {
    AdminRitmoEvento(
        id: id, titulo: "Evento \(id)", estado: "SCHEDULED", inicia: nil, diasParaEvento: 10, capacidad: 100, vendidos: 10,
        disponibles: 90, ocupacion: 10, ingresos: ingresos, ritmoReal: 0.1, ritmoEsperado: 0.1, diferencia: 0, riesgo: .alCorriente)
}

final class V4AdminEdicionLogicaTests: XCTestCase {

    private func punto(_ id: String, _ estado: String, _ mensaje: String, titulo: String = "Punto") -> AdminEvPunto {
        AdminEvPunto(id: id, titulo: titulo, estado: estado, mensaje: mensaje, detalle: "", accion: nil)
    }

    private func lista(_ puntos: [AdminEvPunto]) -> AdminEvListaDePublicacion {
        let bloqueos: Int = puntos.filter { (p: AdminEvPunto) -> Bool in p.bloquea }.count
        let avisos: Int = puntos.filter { (p: AdminEvPunto) -> Bool in p.avisa }.count
        let cumplidos: Int = puntos.filter { (p: AdminEvPunto) -> Bool in !p.bloquea && !p.avisa }.count
        return AdminEvListaDePublicacion(
            listo: bloqueos == 0, total: puntos.count, cumplidos: cumplidos, avisos: avisos, bloqueos: bloqueos, puntos: puntos)
    }

    func testLaFechaDelEncabezadoVaEnVeinticuatroHorasYSinAnioEnElAnioActual() {
        XCTAssertEqual(V4AdminEdicionLogica.fechaDelEncabezado("2027-03-12T20:30", anioActual: 2027), "vie 12 mar · 20:30")
        XCTAssertEqual(V4AdminEdicionLogica.fechaDelEncabezado("2027-03-12T08:05", anioActual: 2026), "vie 12 mar 2027 · 08:05")
        XCTAssertEqual(V4AdminEdicionLogica.fechaDelEncabezado("", anioActual: 2027), "")
        XCTAssertEqual(V4AdminEdicionLogica.fechaDelEncabezado("12/03/2027", anioActual: 2027), "")
    }

    func testLosNumerosDeUnTextoSalenEnOrden() {
        XCTAssertEqual(V4AdminEdicionLogica.numeros("Asignación de canales: 80 % (debe ser 100 %)."), ["80", "100"])
        XCTAssertEqual(V4AdminEdicionLogica.numeros("Suman 12.5 %."), ["12.5"])
        XCTAssertEqual(V4AdminEdicionLogica.numeros("sin cifras"), [])
    }

    func testLaLineaRojaDeLosCanalesDiceCuantoSumanYCuantoDebenSumar() {
        let p: AdminEvPunto = punto("channels", "blocker", "Asignación de canales: 80 % (debe ser 100 %).", titulo: "Canales de venta")
        XCTAssertEqual(V4AdminEdicionLogica.avisoDeUnPunto(p), "Suman 80 %, deben sumar 100 %")
    }

    func testLaLineaRojaDeLosHorariosQuitaElParentesisYLoQueSigue() {
        let p: AdminEvPunto = punto(
            "sales_window", "blocker",
            "Falta la ventana de venta (apertura y cierre). Indica cuándo abre y cierra la venta antes de publicar.",
            titulo: "Ventana de venta")
        XCTAssertEqual(V4AdminEdicionLogica.avisoDeUnPunto(p), "Falta la ventana de venta")
    }

    func testUnPuntoSinMensajeUsaSuTitulo() {
        XCTAssertEqual(V4AdminEdicionLogica.avisoDeUnPunto(punto("venue", "blocker", "", titulo: "Recinto")), "Recinto")
    }

    func testSoloLosPuntosQueBloqueanLlevanLineaRoja() {
        XCTAssertNil(V4AdminEdicionLogica.avisoDeUnPunto(punto("channels", "ok", "Todo bien")))
        XCTAssertNil(V4AdminEdicionLogica.avisoDeUnPunto(punto("channels", "warning", "Casi")))
    }

    func testLaLineaRojaSeBuscaEnLaFilaQueArreglaElPunto() {
        let l: AdminEvListaDePublicacion = lista([
            punto("sales_window", "blocker", "Falta la ventana de venta (apertura y cierre)."),
            punto("channels", "blocker", "Asignación de canales: 80 % (debe ser 100 %)."),
            punto("venue", "ok", "Recinto: Teatro"),
        ])
        XCTAssertEqual(V4AdminEdicionLogica.aviso(para: .horarios, en: l), "Falta la ventana de venta")
        XCTAssertEqual(V4AdminEdicionLogica.aviso(para: .canales, en: l), "Suman 80 %, deben sumar 100 %")
        XCTAssertNil(V4AdminEdicionLogica.aviso(para: .datos, en: l))
        XCTAssertNil(V4AdminEdicionLogica.aviso(para: .zonas, en: l))
        XCTAssertNil(V4AdminEdicionLogica.aviso(para: .horarios, en: nil))
    }

    func testElTitularDicePublicarEnUnBorradorYCorregirEnUnPublicado() {
        let l: AdminEvListaDePublicacion = lista([
            punto("sales_window", "blocker", "Falta"), punto("channels", "blocker", "Falta"), punto("venue", "ok", "Bien"),
        ])
        XCTAssertEqual(V4AdminEdicionLogica.titularDeLaRevision(l, borrador: true), "Faltan 2 cosas para publicar")
        XCTAssertEqual(V4AdminEdicionLogica.titularDeLaRevision(l, borrador: false), "Faltan 2 cosas por corregir")
        let listo: AdminEvListaDePublicacion = lista([punto("venue", "ok", "Bien")])
        XCTAssertEqual(V4AdminEdicionLogica.titularDeLaRevision(listo, borrador: true), "Todo listo para publicar")
    }

    func testElAnilloDiceCumplidosSobreTotal() {
        let l: AdminEvListaDePublicacion = lista([
            punto("a", "blocker", "x"), punto("b", "ok", "x"), punto("c", "ok", "x"),
        ])
        XCTAssertEqual(V4AdminEdicionLogica.textoDelAnillo(l), "2/3")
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
