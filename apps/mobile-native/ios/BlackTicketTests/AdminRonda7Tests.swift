import SwiftUI
import XCTest

@testable import BlackTicket

// Ronda 7 del Admin (revisión del capataz de la ronda 5): contraste medido de los colores nuevos, la serie de «Ventas por
// día» (un solo orden, días en cero, fecha corta), la disposición que cabe, el reparto de las acciones de la orden y la
// lógica del pie de «Ritmo de ventas». Todo es lógica pura: ninguna prueba dibuja.

/// Ayudas de las pruebas de la ronda 7.
enum AdminR7Ayuda {

    /// Calendario gregoriano en UTC: el día que se arma es el mismo en cualquier zona de la máquina de pruebas.
    static var calendario: Calendar {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = TimeZone(secondsFromGMT: 0) ?? TimeZone.current
        return c
    }

    /// Un día con venta.
    static func dia(_ fecha: String, boletos: Int, ingreso: Double) -> PromotorDia {
        PromotorDia(dia: fecha, ordenes: 1, boletos: boletos, ingreso: ingreso)
    }

    /// `cuantos` días seguidos que arrancan el 11 de diciembre de 2026, todos con el mismo ingreso.
    static func diasSeguidos(_ cuantos: Int, ingreso: Double) -> [PromotorDia] {
        var salida: [PromotorDia] = []
        for indice in 0..<cuantos {
            let texto: String = String(format: "2026-12-%02d", 11 + indice)
            salida.append(dia(texto, boletos: 1, ingreso: ingreso))
        }
        return salida
    }

    static func serie(_ dias: [PromotorDia], maximo: Int = 7) -> [AdminDiaVenta] {
        AdminVentasPorDiaR7.serie(dias, maximo: maximo, calendario: calendario)
    }
}

// MARK: Contraste de los colores nuevos

final class AdminR7ContrasteTests: XCTestCase {

    private let pieles: [PielHex] = [Pieles.admin.hex, Pieles.adminOscuro.hex]

    /// ADM-R5-02: la letra de una píldora teñida («En vivo», «Sin señal», «Agotado») pasa 4.5:1 sobre su tinte, sea cual
    /// sea la superficie que la sostiene.
    func testLetraDeLasPildorasTenidasPasa4y5EnLasDosPieles() {
        for piel in pieles {
            let colores: [UInt32] = [piel.exito, piel.aviso, piel.peligro, AdminPaletaR7.dorado(piel)]
            for color in colores {
                let letra: UInt32 = AdminPaletaR7.textoSobreTinte(color, piel: piel)
                for base in [piel.fondo, piel.superficie] {
                    let tinte: UInt32 = AdminPaletaR7.fondoDeTinte(color, sobre: base)
                    XCTAssertGreaterThanOrEqual(contrasteWcag(letra, tinte), 4.5)
                }
            }
        }
    }

    /// ADM-R5-02: el verde crudo de la piel clara sobre su tinte era 2.64:1; con la corrección ya no.
    func testElVerdeCrudoDeLaPielClaraNoPasabaYElCorregidoSi() {
        let piel: PielHex = Pieles.admin.hex
        let tinte: UInt32 = AdminPaletaR7.fondoDeTinte(piel.exito, sobre: piel.fondo)
        XCTAssertLessThan(contrasteWcag(piel.exito, tinte), 3.0)
        let letra: UInt32 = AdminPaletaR7.textoSobreTinte(piel.exito, piel: piel)
        XCTAssertGreaterThan(contrasteWcag(letra, tinte), 5.0)
    }

    /// El espejo numérico `AdminPaletaR7.textoSobreTinte` da el mismo color que `AdminColores.textoSobreTinte` (la que
    /// pintan las pantallas), con un margen de 3 por canal por el redondeo de `Color`.
    func testElEspejoNumericoCoincideConElColorDeLaPantalla() throws {
        let pielesVista: [Piel] = [Pieles.admin, Pieles.adminOscuro]
        for piel in pielesVista {
            let colores: [UInt32] = [piel.hex.exito, piel.hex.aviso, piel.hex.peligro]
            for color in colores {
                let esperado: UInt32 = AdminPaletaR7.textoSobreTinte(color, piel: piel.hex)
                let real: UInt32 = try XCTUnwrap(
                    AdminColores.textoSobreTinte(Color(hex: color), piel: piel).hexSRGB)
                let desplazamientos: [UInt32] = [16, 8, 0]
                for desplazamiento in desplazamientos {
                    let a: Int = Int((esperado >> desplazamiento) & 0xFF)
                    let b: Int = Int((real >> desplazamiento) & 0xFF)
                    XCTAssertLessThanOrEqual(abs(a - b), 3)
                }
            }
        }
    }

    /// ADM-R5-03: las barras de «Ventas por día» (forma, 3:1) contra la tarjeta y contra el fondo, en las dos pieles.
    func testLasBarrasDeVentasPorDiaPasan3a1() {
        for piel in pieles {
            XCTAssertGreaterThanOrEqual(contrasteWcag(AdminPaletaR7.barraDeDia, piel.superficie), 3.0)
            XCTAssertGreaterThanOrEqual(contrasteWcag(AdminPaletaR7.barraDeDia, piel.fondo), 3.0)
        }
    }

    /// ADM-R5-03: las fechas y los valores de la gráfica pasan 4.5:1 (eran ≈ 3:1 en gris pálido).
    func testLasEtiquetasDeLaGraficaPasan4y5() {
        for piel in pieles {
            XCTAssertGreaterThanOrEqual(contrasteWcag(AdminPaletaR7.etiquetaDeGrafica(piel), piel.superficie), 4.5)
            XCTAssertGreaterThanOrEqual(contrasteWcag(AdminPaletaR7.etiquetaDeGrafica(piel), piel.fondo), 4.5)
        }
    }

    /// ADM-R5-06: las barras del histograma de la tarjeta negra pasan 3:1 contra el fondo de la tarjeta (con el 55 % de
    /// antes daban 2.54:1 en la piel clara), y la barra de «ahora» queda aún más clara.
    func testLasBarrasDelHistogramaPasan3a1() {
        for piel in pieles {
            let barra: UInt32 = AdminPaletaR7.barraDelHistograma(piel)
            let ahora: UInt32 = AdminPaletaR7.barraActualDelHistograma(piel)
            XCTAssertGreaterThanOrEqual(contrasteWcag(barra, piel.destacado), 3.0)
            XCTAssertGreaterThanOrEqual(contrasteWcag(ahora, piel.destacado), 3.0)
            XCTAssertGreaterThan(contrasteWcag(ahora, piel.destacado), contrasteWcag(barra, piel.destacado))
        }
    }

    func testElHistogramaViejoAl55PorCientoNoPasaba() {
        let piel: PielHex = Pieles.admin.hex
        let viejo: UInt32 = AdminPaletaR7.mezcla(piel.destacado, AdminPaletaR7.dorado(piel), 0.55)
        XCTAssertLessThan(contrasteWcag(viejo, piel.destacado), 3.0)
    }

    func testMezclaDeLosExtremosYDelMedio() {
        XCTAssertEqual(AdminPaletaR7.mezcla(0x000000, 0xFFFFFF, 0), 0x000000)
        XCTAssertEqual(AdminPaletaR7.mezcla(0x000000, 0xFFFFFF, 1), 0xFFFFFF)
        XCTAssertEqual(AdminPaletaR7.mezcla(0x000000, 0xFFFFFF, 2), 0xFFFFFF)
        XCTAssertEqual(AdminPaletaR7.mezcla(0x000000, 0xFFFFFF, -1), 0x000000)
        XCTAssertEqual(AdminPaletaR7.mezcla(0x102030, 0x102030, 0.4), 0x102030)
    }

    func testElDoradoEsLaLetraDelAcentoEnClaroYElAcentoEnOscuro() {
        XCTAssertEqual(AdminPaletaR7.dorado(Pieles.admin.hex), Pieles.admin.hex.sobreAcento)
        XCTAssertEqual(AdminPaletaR7.dorado(Pieles.adminOscuro.hex), Pieles.adminOscuro.hex.acento)
    }

    /// ADM-R4-08: solo el texto exacto «Agotado» va en dorado; ni «Adelantado» ni «Vigilar» ni nada parecido.
    func testSoloAgotadoVaEnDorado() {
        XCTAssertTrue(AdminZonaAgotada.esTextoDeAgotado("Agotado"))
        XCTAssertTrue(AdminZonaAgotada.esTextoDeAgotado(AdminZonaAgotada.etiqueta))
        XCTAssertFalse(AdminZonaAgotada.esTextoDeAgotado("Adelantado"))
        XCTAssertFalse(AdminZonaAgotada.esTextoDeAgotado("Vigilar"))
        XCTAssertFalse(AdminZonaAgotada.esTextoDeAgotado("agotado"))
        XCTAssertFalse(AdminZonaAgotada.esTextoDeAgotado(""))
    }

    /// El texto de la etiqueta de zona agotada no cambia: el dorado es solo de la vista (las pruebas viejas del tono
    /// `.exito` siguen vigentes).
    func testLaEtiquetaDeLaZonaAgotadaSigueDiciendoAgotado() {
        XCTAssertEqual(AdminZonaAgotada.etiqueta, "Agotado")
    }
}

// MARK: Ventas por día

final class AdminR7VentasPorDiaTests: XCTestCase {

    /// ADM-R5-01: el caso de la captura (12, 13, 14, 16 y 17; el 15 no vendió). La serie es cronológica, trae el 15 en
    /// cero y marca como último solo al más nuevo.
    func testLaSerieEsCronologicaYTraeElDiaEnCero() {
        let dias: [PromotorDia] = [
            AdminR7Ayuda.dia("2026-12-17", boletos: 4, ingreso: 6_600),
            AdminR7Ayuda.dia("2026-12-12", boletos: 8, ingreso: 10_400),
            AdminR7Ayuda.dia("2026-12-16", boletos: 2, ingreso: 3_600),
            AdminR7Ayuda.dia("2026-12-14", boletos: 8, ingreso: 10_400),
            AdminR7Ayuda.dia("2026-12-13", boletos: 8, ingreso: 10_400),
        ]
        let serie: [AdminDiaVenta] = AdminR7Ayuda.serie(dias)
        XCTAssertEqual(
            serie.map { (d: AdminDiaVenta) -> String in d.id },
            ["2026-12-12", "2026-12-13", "2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17"])
        XCTAssertEqual(
            serie.map { (d: AdminDiaVenta) -> Double in d.ingreso },
            [10_400, 10_400, 10_400, 0, 3_600, 6_600])
        XCTAssertEqual(
            serie.map { (d: AdminDiaVenta) -> Bool in d.esUltimo },
            [false, false, false, false, false, true])
        XCTAssertFalse(serie[3].tieneVentas)
        XCTAssertTrue(serie[4].tieneVentas)
        XCTAssertTrue(AdminVentasPorDiaR7.hayGrafica(serie))
    }

    func testLaSerieSinDatosEsVacia() {
        XCTAssertEqual(AdminR7Ayuda.serie([]), [])
        XCTAssertEqual(AdminR7Ayuda.serie([AdminR7Ayuda.dia("2026-12-12", boletos: 0, ingreso: 0)]), [])
    }

    func testUnDiaConFechaRotaSeSaltaYUnRepetidoSeIgnora() {
        let dias: [PromotorDia] = [
            AdminR7Ayuda.dia("sin fecha", boletos: 3, ingreso: 300),
            AdminR7Ayuda.dia("2026-12-12", boletos: 1, ingreso: 100),
            AdminR7Ayuda.dia("2026-12-12", boletos: 9, ingreso: 900),
            AdminR7Ayuda.dia("2026-12-13", boletos: 2, ingreso: 200),
        ]
        let serie: [AdminDiaVenta] = AdminR7Ayuda.serie(dias)
        XCTAssertEqual(serie.count, 2)
        XCTAssertEqual(serie[0].id, "2026-12-12")
        XCTAssertEqual(serie[0].ingreso, 100)
        XCTAssertEqual(serie[1].id, "2026-12-13")
    }

    /// La ventana es de DÍAS DE CALENDARIO que terminan en el último con venta: una venta de hace dos semanas no estira
    /// la gráfica ni la llena de barras vacías, y con un solo día con venta en la ventana no hay línea que ver.
    func testLaVentanaTieneComoMaximoLosDiasPedidosYUnSoloDiaNoHaceGrafica() {
        let dias: [PromotorDia] = [
            AdminR7Ayuda.dia("2026-12-01", boletos: 5, ingreso: 500),
            AdminR7Ayuda.dia("2026-12-17", boletos: 5, ingreso: 500),
        ]
        let serie: [AdminDiaVenta] = AdminR7Ayuda.serie(dias, maximo: 7)
        XCTAssertEqual(serie.count, 7)
        XCTAssertEqual(serie.first?.id, "2026-12-11")
        XCTAssertEqual(serie.last?.id, "2026-12-17")
        XCTAssertFalse(AdminVentasPorDiaR7.hayGrafica(serie))
    }

    /// Antes del primer día con venta no hay barras vacías.
    func testLaSerieNoArrancaAntesDelPrimerDiaConVenta() {
        let dias: [PromotorDia] = [
            AdminR7Ayuda.dia("2026-12-16", boletos: 1, ingreso: 100),
            AdminR7Ayuda.dia("2026-12-17", boletos: 1, ingreso: 100),
        ]
        let serie: [AdminDiaVenta] = AdminR7Ayuda.serie(dias, maximo: 7)
        XCTAssertEqual(serie.map { (d: AdminDiaVenta) -> String in d.id }, ["2026-12-16", "2026-12-17"])
    }

    func testUnaLineaNecesitaAlMenosDosDiasConVenta() {
        let uno: [AdminDiaVenta] = AdminR7Ayuda.serie([AdminR7Ayuda.dia("2026-12-17", boletos: 1, ingreso: 100)])
        XCTAssertEqual(uno.count, 1)
        XCTAssertFalse(AdminVentasPorDiaR7.hayGrafica(uno))
        XCTAssertFalse(AdminVentasPorDiaR7.hayGrafica([]))
    }

    func testLaFechaCortaNoSeCortaNiLlevaMes() {
        let etiqueta: String = AdminFechaCorta.etiqueta("2026-12-12", calendario: AdminR7Ayuda.calendario)
        XCTAssertTrue(etiqueta.contains("12"))
        XCTAssertFalse(etiqueta.lowercased().contains("dic"))
        XCTAssertFalse(etiqueta.contains(" de "))
        XCTAssertFalse(etiqueta.contains("…"))
        XCTAssertFalse(etiqueta.contains("."))
        XCTAssertLessThanOrEqual(etiqueta.count, 7)
        // El 12 de diciembre de 2026 cae en sábado.
        XCTAssertTrue(etiqueta.lowercased().hasPrefix("s"))
    }

    func testUnTextoQueNoEsFechaSeDevuelveTalCual() {
        XCTAssertEqual(AdminFechaCorta.etiqueta("sin fecha", calendario: AdminR7Ayuda.calendario), "sin fecha")
    }

    func testLaClaveDeUnaFechaTiene4Y2Y2Cifras() {
        let fecha: Date = AdminR7Ayuda.calendario.date(
            from: DateComponents(year: 2026, month: 3, day: 5, hour: 12)) ?? Date()
        XCTAssertEqual(AdminFechaCorta.clave(fecha, calendario: AdminR7Ayuda.calendario), "2026-03-05")
    }

    func testElTechoYLaFraccionDeLasBarras() {
        let serie: [AdminDiaVenta] = AdminR7Ayuda.serie([
            AdminR7Ayuda.dia("2026-12-16", boletos: 1, ingreso: 2_000),
            AdminR7Ayuda.dia("2026-12-17", boletos: 2, ingreso: 4_000),
        ])
        XCTAssertEqual(AdminVentasPorDiaR7.techo(serie), 4_000)
        XCTAssertEqual(AdminVentasPorDiaR7.fraccion(2_000, techo: 4_000), 0.5)
        XCTAssertEqual(AdminVentasPorDiaR7.fraccion(0, techo: 4_000), 0)
        XCTAssertEqual(AdminVentasPorDiaR7.fraccion(9_000, techo: 4_000), 1)
        XCTAssertEqual(AdminVentasPorDiaR7.fraccion(5, techo: 0), 0)
        XCTAssertEqual(AdminVentasPorDiaR7.techo([]), 1)
    }

    func testLosTextosDeLaListaYDeLasBarras() {
        let serie: [AdminDiaVenta] = AdminR7Ayuda.serie([
            AdminR7Ayuda.dia("2026-12-14", boletos: 2, ingreso: 3_600),
            AdminR7Ayuda.dia("2026-12-16", boletos: 1, ingreso: 1_000),
        ])
        XCTAssertEqual(serie.count, 3)
        XCTAssertEqual(AdminVentasPorDiaR7.textoDelDia(serie[0]), "2 boletos · " + Formato.pesos(3_600))
        XCTAssertEqual(AdminVentasPorDiaR7.textoDelDia(serie[1]), "Sin ventas")
        XCTAssertEqual(AdminVentasPorDiaR7.textoDelDia(serie[2]), "1 boleto · " + Formato.pesos(1_000))
        XCTAssertEqual(AdminVentasPorDiaR7.textoDeBoletos(serie[0]), "2 boletos")
        XCTAssertEqual(AdminVentasPorDiaR7.textoDeBoletos(serie[1]), "Sin ventas")
        XCTAssertEqual(AdminVentasPorDiaR7.valorCompleto(serie[0]), Formato.pesos(3_600))
        XCTAssertEqual(AdminVentasPorDiaR7.valorCorto(serie[0]), AdminVentasPorDia.valorCorto(3_600))
    }

    func testElResumenParaVoiceOverSigueElOrdenDeLaPantalla() {
        let serie: [AdminDiaVenta] = AdminR7Ayuda.serie([
            AdminR7Ayuda.dia("2026-12-14", boletos: 2, ingreso: 3_600),
            AdminR7Ayuda.dia("2026-12-16", boletos: 1, ingreso: 1_000),
        ])
        let resumen: String = AdminVentasPorDiaR7.resumenAccesible(serie)
        XCTAssertTrue(resumen.contains("Sin ventas"))
        XCTAssertEqual(resumen.components(separatedBy: ". ").count, 3)
    }

    // MARK: Qué disposición cabe

    /// Siete días de $4,000 con letra normal y un teléfono de 342 pt útiles: caben las columnas.
    func testSieteDiasDeCuatroMilCabenEnColumnasEnTelefono() {
        let serie: [AdminDiaVenta] = AdminR7Ayuda.serie(AdminR7Ayuda.diasSeguidos(7, ingreso: 4_000))
        XCTAssertEqual(serie.count, 7)
        XCTAssertEqual(
            AdminVentasPorDiaR7.disposicion(escalaDeLetra: 1.0, ancho: 342, serie: serie), .barrasVerticales)
    }

    /// ADM-R5-01: con letra grande las columnas se encimaban («$10,40$10,40$10,400»): pasa a filas horizontales.
    func testConLetraGrandeSePasaAFilasHorizontales() {
        let serie: [AdminDiaVenta] = AdminR7Ayuda.serie(AdminR7Ayuda.diasSeguidos(7, ingreso: 4_000))
        XCTAssertEqual(
            AdminVentasPorDiaR7.disposicion(escalaDeLetra: 1.35, ancho: 342, serie: serie), .barrasHorizontales)
        XCTAssertEqual(
            AdminVentasPorDiaR7.disposicion(escalaDeLetra: Adaptable.letraGrande, ancho: 900, serie: serie),
            .barrasHorizontales)
    }

    /// Siete valores de $10,400 no caben en 43 pt por columna aunque la letra sea normal: también filas.
    func testSieteValoresDeCincoCifrasNoCabenEnColumnasDeTelefono() {
        let serie: [AdminDiaVenta] = AdminR7Ayuda.serie(AdminR7Ayuda.diasSeguidos(7, ingreso: 10_400))
        XCTAssertEqual(
            AdminVentasPorDiaR7.disposicion(escalaDeLetra: 1.0, ancho: 342, serie: serie), .barrasHorizontales)
    }

    func testConPocosDiasOConMuchoAnchoSiCabenLasColumnas() {
        let tres: [AdminDiaVenta] = AdminR7Ayuda.serie(AdminR7Ayuda.diasSeguidos(3, ingreso: 10_400))
        XCTAssertEqual(
            AdminVentasPorDiaR7.disposicion(escalaDeLetra: 1.12, ancho: 342, serie: tres), .barrasVerticales)
        let siete: [AdminDiaVenta] = AdminR7Ayuda.serie(AdminR7Ayuda.diasSeguidos(7, ingreso: 10_400))
        XCTAssertEqual(
            AdminVentasPorDiaR7.disposicion(escalaDeLetra: 1.12, ancho: 700, serie: siete), .barrasVerticales)
    }

    func testLaSerieVaciaUsaColumnas() {
        XCTAssertEqual(AdminVentasPorDiaR7.disposicion(escalaDeLetra: 1.0, ancho: 342, serie: []), .barrasVerticales)
    }

    func testElAnchoEstimadoCrecePorLetraYPorEscala() {
        let chico: CGFloat = AdminVentasPorDiaR7.anchoEstimado("$10,400", puntos: 12, escala: 1.0)
        let grande: CGFloat = AdminVentasPorDiaR7.anchoEstimado("$10,400", puntos: 12, escala: 1.5)
        XCTAssertGreaterThan(chico, 40)
        XCTAssertLessThan(chico, 60)
        XCTAssertEqual(grande, chico * 1.5, accuracy: 0.001)
        XCTAssertEqual(AdminVentasPorDiaR7.anchoEstimado("", puntos: 12, escala: 1.0), 0)
    }
}

// MARK: Acciones de la orden, indicadores y ritmo

final class AdminR7ReparticionTests: XCTestCase {

    /// ADM-R4-01: 3 acciones en 2 por renglón son 2 y 1 (la sola ocupa todo el ancho: sin hueco).
    func testElRepartoEsParejoYSinHueco() {
        XCTAssertEqual(AdminAccionesOrdenR7.repartir(cantidad: 3, maximoPorFila: 2), [2, 1])
        XCTAssertEqual(AdminAccionesOrdenR7.repartir(cantidad: 3, maximoPorFila: 3), [3])
        XCTAssertEqual(AdminAccionesOrdenR7.repartir(cantidad: 4, maximoPorFila: 3), [2, 2])
        XCTAssertEqual(AdminAccionesOrdenR7.repartir(cantidad: 4, maximoPorFila: 4), [4])
        XCTAssertEqual(AdminAccionesOrdenR7.repartir(cantidad: 1, maximoPorFila: 2), [1])
        XCTAssertEqual(AdminAccionesOrdenR7.repartir(cantidad: 5, maximoPorFila: 3), [3, 2])
        XCTAssertEqual(AdminAccionesOrdenR7.repartir(cantidad: 3, maximoPorFila: 1), [1, 1, 1])
    }

    func testSinAccionesNoHayRenglones() {
        XCTAssertEqual(AdminAccionesOrdenR7.repartir(cantidad: 0, maximoPorFila: 3), [])
        XCTAssertEqual(AdminAccionesOrdenR7.repartir(cantidad: -2, maximoPorFila: 3), [])
    }

    func testUnMaximoInvalidoSeTrataComoUnoPorRenglon() {
        XCTAssertEqual(AdminAccionesOrdenR7.repartir(cantidad: 2, maximoPorFila: 0), [1, 1])
    }

    func testLosRenglonesConservanTodasLasAccionesYSuOrden() {
        let acciones: [Int] = [1, 2, 3]
        let renglones: [[Int]] = AdminAccionesOrdenR7.renglones(acciones, maximoPorFila: 2)
        XCTAssertEqual(renglones, [[1, 2], [3]])
        XCTAssertEqual(renglones.flatMap { (fila: [Int]) -> [Int] in fila }, acciones)
        let vacio: [[Int]] = AdminAccionesOrdenR7.renglones([Int](), maximoPorFila: 2)
        XCTAssertEqual(vacio.count, 0)
    }

    /// ADM-R5-04: sin dato de «vs. ayer» la tarjeta no reserva el renglón; con dato (o si la pantalla pide decir «sin
    /// dato») sí.
    func testElRenglonDeVariacionSoloSaleConDato() {
        XCTAssertTrue(AdminKpiR7.muestraVariacion(tendencia: .sube, mostrarSinReferencia: false))
        XCTAssertTrue(AdminKpiR7.muestraVariacion(tendencia: .baja, mostrarSinReferencia: false))
        XCTAssertTrue(AdminKpiR7.muestraVariacion(tendencia: .igual, mostrarSinReferencia: false))
        XCTAssertFalse(AdminKpiR7.muestraVariacion(tendencia: .sinReferencia, mostrarSinReferencia: false))
        XCTAssertTrue(AdminKpiR7.muestraVariacion(tendencia: .sinReferencia, mostrarSinReferencia: true))
    }

    /// ADM-R5-05: el pie dice una sola vez la raya y lo que significa cada estado que sí salió, en orden fijo.
    func testElPieDelRitmoNoRepiteYSigueUnOrdenFijo() {
        let lineas: [String] = AdminRitmoPieR7.lineas(
            estados: ["Agotado", "Adelantado", "Adelantado", "Agotado"], hayRaya: true)
        XCTAssertEqual(lineas.count, 3)
        XCTAssertEqual(lineas[0], AdminSemaforo.leyenda)
        XCTAssertTrue(lineas[1].hasPrefix("Adelantado: "))
        XCTAssertTrue(lineas[2].hasPrefix("Agotado: "))
    }

    func testElPieSoloExplicaLoQueSalio() {
        XCTAssertEqual(AdminRitmoPieR7.lineas(estados: [], hayRaya: false), [])
        let sinRaya: [String] = AdminRitmoPieR7.lineas(estados: ["Vigilar"], hayRaya: false)
        XCTAssertEqual(sinRaya.count, 1)
        XCTAssertTrue(sinRaya[0].hasPrefix("Vigilar: "))
        let soloRaya: [String] = AdminRitmoPieR7.lineas(estados: ["Sin boletos a la venta"], hayRaya: true)
        XCTAssertEqual(soloRaya, [AdminSemaforo.leyenda])
    }

    func testAtrasadoYMuyAtrasadoNoSeConfunden() {
        let lineas: [String] = AdminRitmoPieR7.lineas(estados: ["Muy atrasado"], hayRaya: false)
        XCTAssertEqual(lineas.count, 1)
        XCTAssertTrue(lineas[0].hasPrefix("Muy atrasado: "))
    }

    func testElRitmoUsaDosColumnasSoloDondeHayDos() {
        XCTAssertEqual(AdminRitmoPieR7.columnas(columnasDeLaPantalla: 1), 1)
        XCTAssertEqual(AdminRitmoPieR7.columnas(columnasDeLaPantalla: 2), 2)
        XCTAssertEqual(AdminRitmoPieR7.columnas(columnasDeLaPantalla: 3), 2)
        XCTAssertEqual(AdminRitmoPieR7.columnas(columnasDeLaPantalla: 0), 1)
    }

    /// ADM-R4-04: en tableta la letra no baja de `xLarge`; en teléfono no hay mínimo.
    func testLaTabletaTieneUnaLetraMinima() {
        XCTAssertEqual(AdminEscalaTabletR7.tamanoMinimo(ancho: 834, claseRegular: true), DynamicTypeSize.xLarge)
        XCTAssertEqual(AdminEscalaTabletR7.tamanoMinimo(ancho: 600, claseRegular: true), DynamicTypeSize.xLarge)
        XCTAssertEqual(AdminEscalaTabletR7.tamanoMinimo(ancho: 390, claseRegular: false), DynamicTypeSize.xSmall)
        XCTAssertEqual(AdminEscalaTabletR7.tamanoMinimo(ancho: 874, claseRegular: false), DynamicTypeSize.xSmall)
        XCTAssertEqual(AdminEscalaTabletR7.tamanoMinimo(ancho: 500, claseRegular: true), DynamicTypeSize.xSmall)
    }

    /// El mínimo de tableta no llega al corte de letra grande: ninguna pantalla cambia de disposición por él.
    func testElMinimoDeTabletaNoActivaElModoDeLetraGrande() {
        XCTAssertFalse(Adaptable.esLetraGrande(DynamicTypeSize.xLarge))
        XCTAssertLessThan(Adaptable.escalaDeLetra(DynamicTypeSize.xLarge), Adaptable.letraGrande)
    }

    func testLaSangriaDelTituloEsDeNuevePuntos() {
        XCTAssertEqual(AdminTituloR7.sangriaEnIOS26, 9)
    }
}
