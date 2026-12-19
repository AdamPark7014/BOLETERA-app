import SwiftUI
import XCTest
@testable import BlackTicket

// Pruebas de la ronda 8 del PROMOTOR (capataz R6 → ronda 7 de arreglos): el ritmo de venta que no contradice la cifra de
// arriba, el color de las barras de zona (el del mapa), el selector de evento compacto con letra grande, iPad, las filas de
// «Ventas por día», la barra de un solo día, la hoja «Elige un evento» y los estados de la lista de eventos. Todo es lógica
// pura: no dibuja nada.

private func instantePromotorR8(_ iso: String) throws -> Date {
    try XCTUnwrap(ISO8601DateFormatter().date(from: iso), "fecha de prueba inválida: \(iso)")
}

private func zonaPromotorR8(
    _ id: String, precio: Double, capacidad: Int = 100, vendidos: Int = 10, disponibles: Int? = nil
) -> PromotorZona {
    PromotorZona(
        id: id, nombre: id, precio: precio, capacidad: capacidad, vendidos: vendidos, apartados: 0,
        disponibles: disponibles, ingreso: precio * Double(vendidos), valorVendido: precio * Double(vendidos))
}

// MARK: PR6-01 · «Ritmo de venta» no dice que no hay ventas cuando sí las hay

final class PromotorR8RitmoUnicoTests: XCTestCase {

    // Sábado 19 de diciembre de 2026, 12:00 en México (18:00 UTC).
    private func ahora() throws -> Date { try instantePromotorR8("2026-12-19T18:00:00Z") }

    func testSoloVentasDeHoyEsElEstadoSoloHoyYNoDiceQueNoHayVentas() throws {
        // El caso de la captura: 12 boletos vendidos y todos de hoy.
        let dias = [PromotorDia(dia: "2026-12-19", ordenes: 5, boletos: 12, ingreso: 7200)]
        let ritmo = PromotorRitmoUnico.ritmo(dias: dias, ahora: try ahora())
        XCTAssertEqual(ritmo.hoy, 12)
        let estado = PromotorRitmoUnico.estado(ritmo, vendidos: 12)
        XCTAssertEqual(estado, .soloHoy)
        XCTAssertTrue(PromotorRitmoUnico.mostrarHoy(estado))
        XCTAssertFalse(PromotorRitmoUnico.mostrarAyerYPromedio(estado))
        XCTAssertEqual(PromotorRitmoUnico.linea(estado), "Aún sin días anteriores para comparar.")
        XCTAssertFalse((PromotorRitmoUnico.linea(estado) ?? "").contains("no hay ventas"))
    }

    func testConDiasAnterioresSeComparaConAyerYElPromedio() throws {
        let dias = [
            PromotorDia(dia: "2026-12-19", boletos: 10),
            PromotorDia(dia: "2026-12-18", boletos: 4),
            PromotorDia(dia: "2026-12-15", boletos: 3),
        ]
        let ritmo = PromotorRitmoUnico.ritmo(dias: dias, ahora: try ahora())
        let estado = PromotorRitmoUnico.estado(ritmo, vendidos: 17)
        XCTAssertEqual(estado, .conHistorial)
        XCTAssertTrue(PromotorRitmoUnico.mostrarAyerYPromedio(estado))
        XCTAssertNil(PromotorRitmoUnico.linea(estado), "con historial va la frase de «Si sigue este ritmo»")
    }

    func testSinVentasEnLaUltimaSemanaPeroConVentasAntesSeDiceSinCulpar() throws {
        // Todo se vendió hace un mes: hoy 0, sin ritmo reciente, pero SÍ hay boletos vendidos.
        let dias = [PromotorDia(dia: "2026-11-10", boletos: 12)]
        let ritmo = PromotorRitmoUnico.ritmo(dias: dias, ahora: try ahora())
        XCTAssertEqual(ritmo.hoy, 0)
        let estado = PromotorRitmoUnico.estado(ritmo, vendidos: 12)
        XCTAssertEqual(estado, .sinRecientes)
        XCTAssertTrue(PromotorRitmoUnico.mostrarHoy(estado))
        XCTAssertNotNil(PromotorRitmoUnico.linea(estado))
    }

    func testSinNingunaVentaLaTarjetaSoloExplica() throws {
        let ritmo = PromotorRitmoUnico.ritmo(dias: [], ahora: try ahora())
        let estado = PromotorRitmoUnico.estado(ritmo, vendidos: 0)
        XCTAssertEqual(estado, .sinVentas)
        XCTAssertFalse(PromotorRitmoUnico.mostrarHoy(estado))
        XCTAssertFalse(PromotorRitmoUnico.mostrarAyerYPromedio(estado))
        XCTAssertEqual(PromotorRitmoUnico.linea(estado), "Todavía no hay ventas: el ritmo aparece con la primera orden.")
    }

    func testUnaVentaConFechaDeMananaCuentaComoDeHoy() throws {
        // El reloj del teléfono va un día atrás del servidor: la venta del día 20 no se pierde (antes la tarjeta decía «no hay ventas»).
        let dias = [PromotorDia(dia: "2026-12-20", boletos: 12)]
        let ritmo = PromotorRitmoUnico.ritmo(dias: dias, ahora: try ahora())
        XCTAssertEqual(ritmo.hoy, 12)
        XCTAssertEqual(PromotorRitmoUnico.estado(ritmo, vendidos: 12), .soloHoy)
        // El de siempre ignoraba esa venta: de ahí el error.
        XCTAssertEqual(PromotorRitmoLogica.ritmo(dias: dias, ahora: try ahora()).hoy, 0)
    }

    func testElRitmoUnicoNoCambiaLasCuentasDeAyerNiDelPromedio() throws {
        let dias = [
            PromotorDia(dia: "2026-12-19", boletos: 10),
            PromotorDia(dia: "2026-12-18", boletos: 4),
            PromotorDia(dia: "2026-12-15", boletos: 3),
        ]
        let ahoraFijo = try ahora()
        let nuevo = PromotorRitmoUnico.ritmo(dias: dias, ahora: ahoraFijo)
        let viejo = PromotorRitmoLogica.ritmo(dias: dias, ahora: ahoraFijo)
        XCTAssertEqual(nuevo, viejo)
    }
}

// MARK: PR6-06 · las barras de zona llevan el color del mapa

final class PromotorR8ColoresZonaTests: XCTestCase {

    func testLasZonasTomanElMismoColorQueElMapaDelComprador() throws {
        let mapa = MapaDePrueba.mapa()
        let ofertas = [
            MapaDePrueba.oferta("platea-1", "Platea 1", precio: 1227.6, quedan: 12),
            MapaDePrueba.oferta("pista", "Pista general", precio: 558, quedan: 300),
        ]
        let zonasMapa = ZonasMapa.construir(mapa, ofertas: ofertas)
        let plateaMapa = try XCTUnwrap(zonasMapa.zonas.first { (z: ZonaMapa) -> Bool in z.seccion.slug == "platea-1" })
        let pistaMapa = try XCTUnwrap(zonasMapa.zonas.first { (z: ZonaMapa) -> Bool in z.seccion.slug == "pista" })

        let colores = PromotorColoresZona.colores([
            zonaPromotorR8("platea-1", precio: 1227.6, capacidad: 100, vendidos: 40),
            zonaPromotorR8("pista", precio: 558, capacidad: 1000, vendidos: 700),
        ])
        XCTAssertEqual(colores["platea-1"], zonasMapa.tramos[plateaMapa.tramo].color)
        XCTAssertEqual(colores["pista"], zonasMapa.tramos[pistaMapa.tramo].color)
        // Dos precios distintos, dos colores distintos (antes todas eran verdes).
        XCTAssertNotEqual(colores["platea-1"], colores["pista"])
    }

    func testDosZonasConElMismoPrecioTienenElMismoColor() {
        let colores = PromotorColoresZona.colores([
            zonaPromotorR8("general", precio: 600),
            zonaPromotorR8("general-2", precio: 600),
            zonaPromotorR8("vip", precio: 2400),
        ])
        XCTAssertEqual(colores["general"], colores["general-2"])
        XCTAssertNotEqual(colores["general"], colores["vip"])
    }

    func testUnaSolaZonaUsaElTramoUnicoDelMapa() {
        let colores = PromotorColoresZona.colores([zonaPromotorR8("unica", precio: 500)])
        XCTAssertEqual(colores["unica"], PaletaMapa.niveles[3])
    }

    func testUnaZonaAgotadaNoCambiaElColorDeLasDemas() {
        let conAgotada = PromotorColoresZona.colores([
            zonaPromotorR8("barata", precio: 300),
            zonaPromotorR8("media", precio: 900),
            zonaPromotorR8("agotada", precio: 1500, capacidad: 50, vendidos: 50, disponibles: 0),
        ])
        let sinAgotada = PromotorColoresZona.colores([
            zonaPromotorR8("barata", precio: 300),
            zonaPromotorR8("media", precio: 900),
        ])
        XCTAssertEqual(conAgotada["barata"], sinAgotada["barata"])
        XCTAssertEqual(conAgotada["media"], sinAgotada["media"])
        // La agotada igual lleva un color de la paleta (el mapa la apaga en gris).
        XCTAssertNotNil(conAgotada["agotada"])
        XCTAssertTrue(PaletaMapa.niveles.contains(conAgotada["agotada"] ?? 0))
    }

    func testSinZonasALaVentaLosTramosSalenDeTodas() {
        let colores = PromotorColoresZona.colores([
            zonaPromotorR8("a", precio: 300, capacidad: 10, vendidos: 10, disponibles: 0),
            zonaPromotorR8("b", precio: 900, capacidad: 10, vendidos: 10, disponibles: 0),
        ])
        XCTAssertEqual(colores.count, 2)
        XCTAssertNotEqual(colores["a"], colores["b"])
    }

    func testSinZonasNoHayColores() {
        XCTAssertTrue(PromotorColoresZona.colores([]).isEmpty)
    }

    func testElContornoDeLaBarraSeVeSobreLaTarjetaBlanca() {
        for color in PaletaMapa.niveles {
            let contorno: UInt32 = PromotorColoresZona.contorno(de: color)
            XCTAssertGreaterThanOrEqual(
                ZonasMapa.contraste(contorno, 0xFFFFFF), 3.0, "contorno de \(String(color, radix: 16)) contra la tarjeta blanca")
        }
    }
}

// MARK: PR4-03 · el selector de evento con letra grande

final class PromotorR8SelectorCompactoTests: XCTestCase {

    func testConLetraGrandeElEstadoSubeAlRenglonDelEncabezado() {
        XCTAssertTrue(PromotorSelectorCompacto.estadoEnElEncabezado(letraGrande: true))
        XCTAssertFalse(PromotorSelectorCompacto.estadoEnElEncabezado(letraGrande: false))
    }

    func testLaLetraDelSelectorTieneTopeYNoEsLaDeAccesibilidadEnorme() {
        XCTAssertEqual(PromotorSelectorCompacto.topeLetra, .accessibility1)
        XCTAssertLessThanOrEqual(Adaptable.escalaDeLetra(PromotorSelectorCompacto.topeLetra), 1.7)
    }

    func testElSelectorNoPasaDeUnQuintoDeLaPantallaDeUnIphoneEnAccesibilidad3() {
        // La captura (accesibilidad 3, 2.35×) lo dejaba en ≈ 40 % de la pantalla; con tope y renglones menos queda en ≈ 23 %.
        let pantalla: CGFloat = 852
        let alto: CGFloat = PromotorSelectorCompacto.alturaEstimada(escala: Adaptable.escalaDeLetra(.accessibility3), conPista: true)
        XCTAssertLessThan(alto / pantalla, 0.26, "alto estimado \(alto)")
    }

    func testElAltoDelSelectorNoCreceMasAllaDelTope() {
        let enTope = PromotorSelectorCompacto.alturaEstimada(escala: 1.65, conPista: true)
        let enAx5 = PromotorSelectorCompacto.alturaEstimada(escala: 3.12, conPista: true)
        XCTAssertEqual(enTope, enAx5, accuracy: 0.001)
    }

    func testLosLimitesDeRenglonesConLetraGrandeNoCambian() {
        // El lugar se va y el título va en 2 renglones (PR4-03 original).
        XCTAssertEqual(
            PromotorSelectorLineas.limites(letraGrande: true),
            PromotorSelectorLineas.Limites(encabezado: 1, titulo: 2, fecha: 1, lugar: 0))
    }
}

// MARK: PR3-02 · iPad

final class PromotorR8TabletaTests: XCTestCase {

    func testSoloElIpadEnPantallaCompletaEsTableta() {
        XCTAssertTrue(PromotorTableta.esTableta(horizontal: .regular, vertical: .regular))
        // iPhone acostado grande: ancho regular, alto compacto.
        XCTAssertFalse(PromotorTableta.esTableta(horizontal: .regular, vertical: .compact))
        // iPhone de pie.
        XCTAssertFalse(PromotorTableta.esTableta(horizontal: .compact, vertical: .regular))
        // iPad en vista dividida angosta.
        XCTAssertFalse(PromotorTableta.esTableta(horizontal: .compact, vertical: .regular))
        XCTAssertFalse(PromotorTableta.esTableta(horizontal: nil, vertical: nil))
    }

    func testLaLetraDeApoyoDeIpadNoBajaDe14() {
        XCTAssertEqual(PromotorTableta.apoyo(base: 12, tableta: true), 14)
        XCTAssertEqual(PromotorTableta.apoyo(base: 13, tableta: true), 14)
        XCTAssertEqual(PromotorTableta.apoyo(base: 16, tableta: true), 16)
        // En el teléfono no cambia nada.
        XCTAssertEqual(PromotorTableta.apoyo(base: 12, tableta: false), 12)
    }

    func testElAnilloDeIpadEsMasGrandeQueElDelTelefono() {
        XCTAssertEqual(PromotorTableta.ladoDelAnillo(adentro: 5, letraGrande: false, tableta: true), 280)
        XCTAssertEqual(PromotorTableta.ladoDelAnillo(adentro: 0, letraGrande: false, tableta: true), 200)
        XCTAssertGreaterThan(
            PromotorTableta.ladoDelAnillo(adentro: 5, letraGrande: false, tableta: true),
            PromotorTableta.ladoDelAnillo(adentro: 5, letraGrande: false, tableta: false))
    }

    func testElAnilloDelTelefonoSigueLaRegla4DeSiempre() {
        XCTAssertEqual(
            PromotorTableta.ladoDelAnillo(adentro: 5, letraGrande: false, tableta: false),
            PromotorEntradasTexto.ladoDelAnillo(adentro: 5, letraGrande: false))
        XCTAssertEqual(
            PromotorTableta.ladoDelAnillo(adentro: 5, letraGrande: true, tableta: true),
            PromotorEntradasTexto.ladoDelAnillo(adentro: 5, letraGrande: true))
    }
}

// MARK: PR6-02 · filas de «Ventas por día»

final class PromotorR8FilaDiaTests: XCTestCase {

    func testLaFilaMideAlMenos52ptY64ConLetraGrande() {
        XCTAssertGreaterThanOrEqual(PromotorFilaDiaMedidas.alturaMinima(letraGrande: false), 52)
        XCTAssertGreaterThanOrEqual(PromotorFilaDiaMedidas.alturaMinima(letraGrande: true), 64)
        XCTAssertGreaterThan(
            PromotorFilaDiaMedidas.alturaMinima(letraGrande: true), PromotorFilaDiaMedidas.alturaMinima(letraGrande: false))
    }

    func testConLetraGrandeElImporteVaPegadoAlDia() {
        XCTAssertTrue(PromotorFilaDiaMedidas.importeJuntoAlDia(letraGrande: true))
        XCTAssertFalse(PromotorFilaDiaMedidas.importeJuntoAlDia(letraGrande: false))
    }
}

// MARK: PR4-02 · la barra de un solo día

final class PromotorR8BarraDiaTests: XCTestCase {

    func testConUnoATresDiasLaBarraTieneAnchoFijo() {
        XCTAssertEqual(PromotorEtiquetasGrafica.anchoDeBarra(puntos: 1), 44)
        XCTAssertEqual(PromotorEtiquetasGrafica.anchoDeBarra(puntos: 2), 44)
        XCTAssertEqual(PromotorEtiquetasGrafica.anchoDeBarra(puntos: 3), 44)
    }

    func testDesdeCuatroDiasElAnchoEsElAutomatico() {
        XCTAssertNil(PromotorEtiquetasGrafica.anchoDeBarra(puntos: 4))
        XCTAssertNil(PromotorEtiquetasGrafica.anchoDeBarra(puntos: 30))
        XCTAssertNil(PromotorEtiquetasGrafica.anchoDeBarra(puntos: 0))
    }
}

// MARK: PR6-05 · la hoja «Elige un evento»

final class PromotorR8HojaEventosTests: XCTestCase {

    func testLaHojaMideLoQueMideSuLista() {
        // Tres eventos en dos secciones, letra normal: justo lo que cabe.
        let alto = PromotorHojaMedidas.altoAjustado(secciones: 2, filas: 3, escala: 1)
        XCTAssertEqual(alto, 56 + 80 + 195 + 32, accuracy: 0.001)
        XCTAssertLessThan(alto, 480, "no ocupa media pantalla con un hueco")
    }

    func testLaHojaCreceConMasEventosYConLetraGrandePeroTieneTope() {
        let pocos = PromotorHojaMedidas.altoAjustado(secciones: 1, filas: 2, escala: 1)
        let muchos = PromotorHojaMedidas.altoAjustado(secciones: 2, filas: 6, escala: 1)
        let grande = PromotorHojaMedidas.altoAjustado(secciones: 2, filas: 6, escala: 2)
        XCTAssertGreaterThan(muchos, pocos)
        XCTAssertGreaterThanOrEqual(grande, muchos)
        XCTAssertLessThanOrEqual(grande, 720)
        XCTAssertGreaterThanOrEqual(PromotorHojaMedidas.altoAjustado(secciones: 0, filas: 0, escala: 1), 280)
    }

    func testLaListaEnUnIphoneAcostadoEsUnaColumnaDeLectura() {
        XCTAssertLessThanOrEqual(PromotorHojaMedidas.anchoMaximo, 700)
        XCTAssertGreaterThanOrEqual(PromotorHojaMedidas.anchoMaximo, 480)
    }
}

// MARK: PR3-07 · estados de la lista de eventos

final class PromotorR8EstadosListaTests: XCTestCase {

    private func estado(
        cargando: Bool = false, fallo: Bool = false, sinSenal: Bool = false, sinPermiso: Bool = false, eventos: Int = 0
    ) -> PromotorEstadoLista {
        PromotorEstadosLista.estado(
            cargando: cargando, fallo: fallo, sinSenal: sinSenal, sinPermiso: sinPermiso, eventos: eventos)
    }

    func testCadaEstadoSeReconoce() {
        XCTAssertEqual(estado(cargando: true), .cargando)
        XCTAssertEqual(estado(fallo: true), .errorServidor)
        XCTAssertEqual(estado(fallo: true, sinSenal: true), .sinSenal)
        XCTAssertEqual(estado(fallo: true, sinSenal: true, sinPermiso: true), .sinPermiso)
        XCTAssertEqual(estado(eventos: 0), .sinEventos)
        XCTAssertEqual(estado(eventos: 1), .unEvento)
        XCTAssertEqual(estado(eventos: 3), .variosEventos)
    }

    func testLosDosErroresDeCargaOfrecenReintentar() {
        XCTAssertEqual(PromotorEstadosLista.boton(.errorServidor), "Reintentar")
        XCTAssertEqual(PromotorEstadosLista.boton(.sinSenal), "Reintentar")
        XCTAssertEqual(PromotorEstadosLista.boton(.sinEventos), "Actualizar")
    }

    func testSinSenalSeDistingueDeUnErrorDelServidor() {
        XCTAssertEqual(PromotorEstadosLista.titulo(.sinSenal), "Sin señal")
        XCTAssertEqual(PromotorEstadosLista.titulo(.errorServidor), "No pudimos cargar tus eventos")
        XCTAssertNotEqual(PromotorEstadosLista.titulo(.sinSenal), PromotorEstadosLista.titulo(.errorServidor))
        XCTAssertFalse(PromotorEstadosLista.detalleSinSenal.isEmpty)
    }

    func testLosEstadosConTextoTienenTituloYLosDeContenidoNo() {
        for e in [PromotorEstadoLista.errorServidor, .sinSenal, .sinPermiso, .sinEventos] {
            XCTAssertNotNil(PromotorEstadosLista.titulo(e), "\(e)")
        }
        for e in [PromotorEstadoLista.cargando, .unEvento, .variosEventos] {
            XCTAssertNil(PromotorEstadosLista.titulo(e), "\(e)")
        }
    }

    func testCadaEstadoTieneUnIdentificadorPropioYSinRepetir() {
        let todos: [PromotorEstadoLista] = [
            .cargando, .errorServidor, .sinSenal, .sinPermiso, .sinEventos, .unEvento, .variosEventos,
        ]
        let ids: [String] = todos.map { (e: PromotorEstadoLista) -> String in PromotorEstadosLista.identificador(e) }
        XCTAssertEqual(Set(ids).count, todos.count)
        XCTAssertEqual(PromotorEstadosLista.identificador(.cargando), "promotor-estado-cargando")
        XCTAssertEqual(PromotorEstadosLista.identificador(.unEvento), "promotor-selector-evento-unico")
        XCTAssertEqual(PromotorEstadosLista.identificador(.variosEventos), "promotor-selector-evento")
    }
}

// MARK: PR7-01 · PR7-02 · PR7-03 · con letra de accesibilidad nada parte palabras ni cifras

final class PromotorR7LetraGrandeTests: XCTestCase {

    // PR7-01 · «Actualizado justo ahora» / «Actualizar»

    func testConLetraGrandeYBotonElTextoYElBotonSeApilan() {
        XCTAssertTrue(PromotorLetraGrande.actualizadoApilado(letraGrande: true, conBoton: true))
    }

    func testConLetraNormalVanEnFilaSiCaben() {
        XCTAssertFalse(PromotorLetraGrande.actualizadoApilado(letraGrande: false, conBoton: true))
    }

    func testSinBotonNoHayNadaQueApilar() {
        XCTAssertFalse(PromotorLetraGrande.actualizadoApilado(letraGrande: true, conBoton: false))
        XCTAssertFalse(PromotorLetraGrande.actualizadoApilado(letraGrande: false, conBoton: false))
    }

    // PR7-02 · tarjeta verde de Ventas

    func testConLetraGrandeElPorcentajeVaDebajoDeLasCifras() {
        XCTAssertTrue(PromotorLetraGrande.porcentajeDebajoDeVendidos(letraGrande: true))
        XCTAssertFalse(PromotorLetraGrande.porcentajeDebajoDeVendidos(letraGrande: false))
    }

    func testElPorcentajeNoTieneEspaciosQueLoPartan() {
        let pct: String = PromotorLetraGrande.sinCorteDeLinea(Formato.pctTexto(20))
        XCTAssertFalse(pct.contains(" "))
        XCTAssertEqual(pct, "20\u{00A0}%")
        XCTAssertEqual(pct.replacingOccurrences(of: "\u{00A0}", with: " "), Formato.pctTexto(20))
    }

    func testSinCorteDeLineaNoTocaUnTextoSinEspacios() {
        XCTAssertEqual(PromotorLetraGrande.sinCorteDeLinea("12"), "12")
        XCTAssertEqual(PromotorLetraGrande.sinCorteDeLinea(""), "")
    }

    // PR7-03 · «Compartir resumen» y «Descargar ventas»

    func testLosBotonesLargosAdmitenDosRenglones() {
        XCTAssertEqual(PromotorLetraGrande.lineasBotonLargo, 2)
    }

    func testLosBotonesLargosLlevanAireArribaYAbajoYSiguenSiendoTactiles() {
        XCTAssertGreaterThanOrEqual(PromotorLetraGrande.rellenoVerticalBotonLargo, Esp.s)
        XCTAssertGreaterThanOrEqual(PromotorLetraGrande.altoMinimoBotonLargo, 44)
        XCTAssertEqual(PromotorLetraGrande.altoMinimoBotonLargo, Alto.boton, accuracy: 0.001)
    }
}
