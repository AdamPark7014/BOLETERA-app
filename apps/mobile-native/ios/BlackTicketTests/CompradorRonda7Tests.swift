import XCTest
import SwiftUI
@testable import BlackTicket

/// Comprador, ronda 6 del capataz (revisión R5): etiquetas a 4.5:1 (COMP-R5-01) y el boleto sin códigos crudos (COMP-R3-02).
/// Funciones puras: se prueban sin pantalla.

// MARK: COMP-R5-01: etiquetas legibles

final class CompR7EtiquetasTests: XCTestCase {

    private let superficie: UInt32 = Pieles.comprador.hex.superficie
    private let categorias: [String?] = [
        "MUSIC", "SPORTS", "THEATER", "COMEDY", "FESTIVAL", "FAMILY", "CONFERENCE", "ARTS", "OTRA", nil,
    ]

    /// Toda etiqueta de categoría llega a 4.5:1 (texto contra su relleno) sobre la tarjeta del comprador.
    func testLasEtiquetasDeCategoriaLlegaA45() {
        for categoria in categorias {
            let hex: UInt32 = CarteleraChipLegible.hexCategoria(categoria)
            let contraste: Double = CarteleraChipLegible.contraste(color: hex, sobre: superficie)
            XCTAssertGreaterThanOrEqual(contraste, 4.5, "categoría \(categoria ?? "nil")")
        }
    }

    /// La etiqueta «Agotado» (color de peligro de la piel) y la de urgencia (ámbar) también.
    func testAgotadoYUrgenciaLlegaA45() {
        let peligro: UInt32 = Pieles.comprador.hex.peligro
        XCTAssertGreaterThanOrEqual(CarteleraChipLegible.contraste(color: peligro, sobre: superficie), 4.5)
        XCTAssertGreaterThanOrEqual(CarteleraChipLegible.contraste(color: HexModulo.ambar, sobre: superficie), 4.5)
    }

    /// Lo que fallaba: el azul de «Deportes» tal cual, sobre su relleno al 16 %, no llegaba a 4.5:1 ni a plena opacidad.
    func testElAzulSinAjustarNoLlegabaYAjustadoSi() {
        let relleno: UInt32 = CarteleraChipLegible.relleno(color: HexModulo.azul, sobre: superficie)
        XCTAssertLessThan(contrasteWcag(HexModulo.azul, relleno), 4.5)
        let texto: UInt32 = CarteleraChipLegible.texto(color: HexModulo.azul, sobre: superficie)
        XCTAssertGreaterThanOrEqual(contrasteWcag(texto, relleno), 4.5)
    }

    /// El texto ajustado sigue siendo del color del tema: un color que ya cumple no se toca.
    func testUnColorQueYaCumpleNoSeCambia() {
        let texto: UInt32 = CarteleraChipLegible.texto(color: HexModulo.ambar, sobre: superficie)
        XCTAssertEqual(texto, HexModulo.ambar)
    }

    func testLaMezclaConAlfaCeroEsElFondoYConUnoEsElColor() {
        XCTAssertEqual(CarteleraChipLegible.mezcla(0xFF8800, sobre: 0x141414, alfa: 0), 0x141414)
        XCTAssertEqual(CarteleraChipLegible.mezcla(0xFF8800, sobre: 0x141414, alfa: 1), 0xFF8800)
        XCTAssertEqual(CarteleraChipLegible.mezcla(0xFFFFFF, sobre: 0x000000, alfa: 0.5), 0x808080)
    }

    func testCadaCategoriaTieneSuColorYLasDesconocidasUsanElOro() {
        XCTAssertEqual(CarteleraChipLegible.hexCategoria("SPORTS"), HexModulo.azul)
        XCTAssertEqual(CarteleraChipLegible.hexCategoria("music"), HexModulo.oro)
        XCTAssertEqual(CarteleraChipLegible.hexCategoria("THEATER"), HexModulo.coral)
        XCTAssertEqual(CarteleraChipLegible.hexCategoria("FAMILY"), HexModulo.verde)
        XCTAssertEqual(CarteleraChipLegible.hexCategoria("lo que sea"), HexModulo.oro)
        XCTAssertEqual(CarteleraChipLegible.hexCategoria(nil), HexModulo.oro)
    }
}

// MARK: COMP-R3-02: el boleto sin códigos crudos

final class CompR7BoletoLegibleTests: XCTestCase {

    private let codigosDePrueba: [String] = [
        "CI-CONCIERTODEP-GENERAL-001",
        "CI-CONCIERTODEP-GENERAL-002",
        "BLT-D899F81A",
        "BLT-d899f81a-77ab",
        "SINGUION1234ABCD",
    ]

    func testElTituloNoLlevaFragmentosDelCodigo() {
        XCTAssertEqual(BoletoLegible.titulo(numero: 1, de: 2), "Boleto 1 de 2")
        XCTAssertEqual(BoletoLegible.titulo(numero: 1, de: 1), "Tu boleto")
        for codigo in codigosDePrueba {
            XCTAssertTrue(BoletoLegible.ocultaElCodigo(BoletoLegible.titulo(numero: 2, de: 3), codigo: codigo))
            XCTAssertFalse(BoletoLegible.titulo(numero: 2, de: 3).contains("#"))
        }
    }

    func testUnConsecutivoAlFinalSeVuelveNumeroDeBoleto() {
        XCTAssertEqual(BoletoLegible.numero(codigo: "CI-CONCIERTODEP-GENERAL-001"), "N.º 001")
        XCTAssertEqual(BoletoLegible.numero(codigo: "CI-CONCIERTODEP-GENERAL-002"), "N.º 002")
    }

    func testUnCodigoConPrefijoYClaveSeAcortaALaClave() {
        XCTAssertEqual(BoletoLegible.numero(codigo: "BLT-D899F81A"), "#D899")
        XCTAssertEqual(BoletoLegible.numero(codigo: "BLT-d899f81a-77ab"), "#D899")
    }

    func testSinGuionesSeUsanLosUltimosCuatro() {
        XCTAssertEqual(BoletoLegible.numero(codigo: "SINGUION1234ABCD"), "#ABCD")
    }

    func testSinCodigoNoHayNumero() {
        XCTAssertNil(BoletoLegible.numero(codigo: ""))
        XCTAssertNil(BoletoLegible.numero(codigo: "   "))
    }

    /// La regla: lo que se enseña nunca contiene el código completo ni sus tramos largos («CONCIERTODEP»).
    func testElNumeroQueSeEnsenaNuncaMuestraElCodigoCrudo() {
        for codigo in codigosDePrueba {
            guard let numero = BoletoLegible.numero(codigo: codigo) else {
                XCTFail("sin número para \(codigo)")
                continue
            }
            XCTAssertTrue(BoletoLegible.ocultaElCodigo(numero, codigo: codigo), "\(codigo) → \(numero)")
            XCTAssertLessThanOrEqual(numero.count, 8, "\(codigo) → \(numero)")
        }
    }

    func testLaReglaDetectaLoQueSiMuestraElCodigo() {
        let codigo: String = "CI-CONCIERTODEP-GENERAL-001"
        XCTAssertFalse(BoletoLegible.ocultaElCodigo("CI-CONCIERTODEP-GENERAL-001", codigo: codigo))
        XCTAssertFalse(BoletoLegible.ocultaElCodigo("Boleto 1 de 2 · #CONCIERTODEP", codigo: codigo))
        XCTAssertFalse(BoletoLegible.ocultaElCodigo("ci-conciertodep-general-001", codigo: codigo))
        XCTAssertTrue(BoletoLegible.ocultaElCodigo("Zona VIP · Fila A · Asiento 4", codigo: codigo))
        XCTAssertTrue(BoletoLegible.ocultaElCodigo("N.º 001", codigo: codigo))
        XCTAssertTrue(BoletoLegible.ocultaElCodigo("lo que sea", codigo: ""))
    }
}

// MARK: COMP-R3-05 y COMP-R5-02: el campo de Buscar con una sola equis

final class CompR7BuscarCampoTests: XCTestCase {

    func testSinTextoNoHayEquisYConTextoHayUna() {
        XCTAssertEqual(BuscarCampoLogica.equisVisibles(texto: ""), 0)
        XCTAssertEqual(BuscarCampoLogica.equisVisibles(texto: "rock"), 1)
        XCTAssertEqual(BuscarCampoLogica.equisVisibles(texto: "concierto barato menos de 1000"), 1)
        XCTAssertFalse(BuscarCampoLogica.muestraBorrar(texto: ""))
        XCTAssertTrue(BuscarCampoLogica.muestraBorrar(texto: " "))
    }

    func testCancelarEsUnTextoQueSoloSaleConElTeclado() {
        XCTAssertTrue(BuscarCampoLogica.muestraCancelar(enfocado: true))
        XCTAssertFalse(BuscarCampoLogica.muestraCancelar(enfocado: false))
    }

    /// Con letra grande el campo ocupa todo el ancho y «Cancelar» baja debajo: no se le quita sitio a lo escrito.
    func testConLetraGrandeCancelarBajaDebajoDelCampo() {
        XCTAssertTrue(BuscarCampoLogica.cancelarDebajo(letraGrande: true))
        XCTAssertFalse(BuscarCampoLogica.cancelarDebajo(letraGrande: false))
    }

    func testElMarcadorEsCortoConLetraGrande() {
        XCTAssertEqual(BuscarCampoLogica.prompt(letraGrande: true), "Buscar")
        XCTAssertEqual(BuscarCampoLogica.prompt(letraGrande: false), "Busca eventos, artistas o frases")
    }
}

// MARK: iPad (COMP-R5-03, COMP-R3-03, COMP-R3-04, COMP-R3-08)

final class CompR7TabletaTests: XCTestCase {

    func testEnIpadLaLetraSubeUnPasoYEnIphoneNoCambia() {
        XCTAssertEqual(CompradorLetraTableta.tamano(.large, esTableta: true), .xLarge)
        XCTAssertEqual(CompradorLetraTableta.tamano(.small, esTableta: true), .medium)
        XCTAssertEqual(CompradorLetraTableta.tamano(.xLarge, esTableta: true), .xxLarge)
        XCTAssertEqual(CompradorLetraTableta.tamano(.large, esTableta: false), .large)
        XCTAssertEqual(CompradorLetraTableta.tamano(.accessibility3, esTableta: false), .accessibility3)
    }

    func testEnIpadNuncaSeBajaLaLetraNiSeTocaLaDeAccesibilidad() {
        let todos: [DynamicTypeSize] = [
            .xSmall, .small, .medium, .large, .xLarge, .xxLarge, .xxxLarge,
            .accessibility1, .accessibility2, .accessibility3, .accessibility4, .accessibility5,
        ]
        for usuario in todos {
            let ipad: DynamicTypeSize = CompradorLetraTableta.tamano(usuario, esTableta: true)
            XCTAssertGreaterThanOrEqual(ipad, usuario)
            if usuario >= .xxLarge { XCTAssertEqual(ipad, usuario) }
        }
    }

    /// Subir un paso no lleva a la letra grande (que reacomoda las pantallas) a quien no la había elegido.
    func testSubirUnPasoNoCruzaElCorteDeLetraGrande() {
        let normales: [DynamicTypeSize] = [.xSmall, .small, .medium, .large, .xLarge, .xxLarge]
        for usuario in normales {
            let ipad: DynamicTypeSize = CompradorLetraTableta.tamano(usuario, esTableta: true)
            XCTAssertFalse(Adaptable.esLetraGrande(ipad), "\(usuario) → \(ipad)")
        }
    }

    func testElRielVaAncladoArribaConAire() {
        XCTAssertGreaterThan(CompradorMedidas.margenSuperiorRiel, 0)
        XCTAssertLessThanOrEqual(CompradorMedidas.margenSuperiorRiel, Esp.l)
    }

    func testUnCarrilCortoEnPanelAnchoSeArmaEnRejilla() {
        // iPad vertical: panel de ≈ 732 pt, tarjetas de ≈ 224 pt (letra de iPad): 2 caben sin deslizar, 4 no.
        XCTAssertTrue(CompradorCarrilTableta.enRejilla(cantidad: 2, anchoPanel: 732, anchoTarjeta: 224))
        XCTAssertFalse(CompradorCarrilTableta.enRejilla(cantidad: 4, anchoPanel: 732, anchoTarjeta: 224))
        // iPad horizontal: panel de ≈ 1,082 pt (tope 1,040): 4 caben.
        XCTAssertTrue(CompradorCarrilTableta.enRejilla(cantidad: 4, anchoPanel: 1082, anchoTarjeta: 224))
    }

    func testEnUnTelefonoElCarrilSigueDeslizando() {
        XCTAssertFalse(CompradorCarrilTableta.enRejilla(cantidad: 2, anchoPanel: 390, anchoTarjeta: 160))
        XCTAssertFalse(CompradorCarrilTableta.enRejilla(cantidad: 1, anchoPanel: 599, anchoTarjeta: 160))
        XCTAssertFalse(CompradorCarrilTableta.enRejilla(cantidad: 0, anchoPanel: 900, anchoTarjeta: 200))
    }

    func testLasColumnasDelCarrilNoPasanDeLosEventos() {
        XCTAssertEqual(CompradorCarrilTableta.columnas(delPanel: 3, cantidad: 2), 2)
        XCTAssertEqual(CompradorCarrilTableta.columnas(delPanel: 2, cantidad: 5), 2)
        XCTAssertEqual(CompradorCarrilTableta.columnas(delPanel: 3, cantidad: 0), 1)
    }

    func testElCartelDeBoletosBuscaPorIdYSiNoPorTitulo() {
        let pares: [(id: String, titulo: String, imagen: String?)] = [
            (id: "e1", titulo: "Noche Indie", imagen: "/img/noche.jpg"),
            (id: "e2", titulo: "  Gala en el Foro ", imagen: "/img/gala.jpg"),
            (id: "e3", titulo: "Sin foto", imagen: nil),
            (id: "e4", titulo: "Vacía", imagen: ""),
        ]
        let carteles: [String: String] = BoletosCartelLogica.mapa(de: pares)
        XCTAssertEqual(BoletosCartelLogica.imagen(id: "e1", titulo: "otro", en: carteles), "/img/noche.jpg")
        XCTAssertEqual(BoletosCartelLogica.imagen(id: "zzz", titulo: "NOCHE INDIE", en: carteles), "/img/noche.jpg")
        XCTAssertEqual(BoletosCartelLogica.imagen(id: "zzz", titulo: "gala en el foro", en: carteles), "/img/gala.jpg")
        XCTAssertNil(BoletosCartelLogica.imagen(id: "e3", titulo: "Sin foto", en: carteles))
        XCTAssertNil(BoletosCartelLogica.imagen(id: "e4", titulo: "Vacía", en: carteles))
        XCTAssertNil(BoletosCartelLogica.imagen(id: "e1", titulo: "x", en: [:]))
    }

    /// El color del cartel de tinta ya no depende del id: el mismo título da la misma tinta en cualquier aparato.
    func testLaTintaDelCartelSaleDelTituloNoDelId() {
        let a: String = BoletosCartelLogica.claveDeTinta(titulo: "Noche Indie", id: "id-iphone")
        let b: String = BoletosCartelLogica.claveDeTinta(titulo: " noche indie ", id: "id-ipad")
        XCTAssertEqual(a, b)
        XCTAssertEqual(BoletosCartelLogica.claveDeTinta(titulo: "  ", id: "id-9"), "id-9")
        let tintaA: CarteleraTinta = CarteleraLogica.tinta(categoria: nil, id: a)
        let tintaB: CarteleraTinta = CarteleraLogica.tinta(categoria: nil, id: b)
        XCTAssertEqual(tintaA.claro, tintaB.claro)
    }

    func testElCartelEsMasGrandeEnPanelAncho() {
        let telefono: (ancho: CGFloat, alto: CGFloat) = BoletosCartelLogica.medidasCartel(anchoPanel: 390)
        let ipad: (ancho: CGFloat, alto: CGFloat) = BoletosCartelLogica.medidasCartel(anchoPanel: 732)
        XCTAssertGreaterThan(ipad.ancho, telefono.ancho)
        XCTAssertGreaterThan(ipad.alto, telefono.alto)
        XCTAssertGreaterThanOrEqual(telefono.ancho, 62)
    }
}

// MARK: COMP-R4-06: abonos sin datos que no son

final class CompR7AbonosTests: XCTestCase {

    func testNoSeDiceIncluyeCeroEventos() {
        XCTAssertNil(Abonos.textoEventosSiHay(0))
        XCTAssertNil(Abonos.textoEventosSiHay(-1))
        XCTAssertEqual(Abonos.textoEventosSiHay(1), "Incluye 1 evento")
        XCTAssertEqual(Abonos.textoEventosSiHay(6), "Incluye 6 eventos")
    }
}
