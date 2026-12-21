import XCTest
@testable import BlackTicket

// Pruebas de la ronda 5 de la taquilla (capataz de diseño, 14-12-2026): el reparto de las hojas de dinero con su teclado
// completo (TQ3-02), la base única de «Debe haber» del cierre de caja (TQ3-03), entregar tras el cobro y la línea de
// «Cambio» (TQ3-05), el método de pago que vuelve a efectivo (TQ-B2), el turno retomado (TQ3-13) y los textos sin «·»
// colgado (TQ3-10, TQ3-11). Son pruebas de lógica pura: no dibujan nada.

/// Un resumen de turno con $630.00 en efectivo esperado: el mismo número que Corte enseña como «Efectivo que debe haber».
private func resumenDePrueba(esperado: Double = 630, umbral: Double = 50) -> TaquillaResumen {
    return TaquillaResumen(
        transacciones: 4,
        ventaTotal: 1_130,
        efectivo: 630,
        tarjeta: 500,
        cortesias: 0,
        fondo: 0,
        retiros: 0,
        efectivoEsperado: esperado,
        umbralPin: umbral,
        inicio: "2026-12-11T23:04:00.000Z",
        recientes: []
    )
}

private func cobroDePrueba(orderId: String = "ord-1", boletos: Int = 2, cambio: Double? = 70) -> TaquillaCobro {
    return TaquillaCobro(
        orderId: orderId,
        folio: "BT-4821",
        total: 630,
        boletos: boletos,
        metodo: "CASH",
        recibido: 700,
        cambio: cambio,
        cortesia: false
    )
}

// MARK: TQ3-02 · el teclado completo en las hojas de dinero

final class TaquillaRonda5MedidaHojaTests: XCTestCase {

    func testElEncabezadoSeCompactaConPocoAltoOAcostado() {
        XCTAssertTrue(TaquillaMedidaHoja.encabezadoCompacto(alto: 680, apaisado: false))
        XCTAssertFalse(TaquillaMedidaHoja.encabezadoCompacto(alto: 1_000, apaisado: false))
        XCTAssertTrue(TaquillaMedidaHoja.encabezadoCompacto(alto: 1_000, apaisado: true))
    }

    func testElAltoLibreRestaMargenesEncabezadoCamposYHuecos() {
        // 680 − 2·16 − 156 − 178 − 2·10 = 294
        XCTAssertEqual(
            TaquillaMedidaHoja.altoLibreParaTeclado(alto: 680, altoEncabezado: 156, altoCampos: 178),
            294,
            accuracy: 0.001
        )
        // Sin campos solo hay un hueco: 680 − 32 − 156 − 10 = 482
        XCTAssertEqual(
            TaquillaMedidaHoja.altoLibreParaTeclado(alto: 680, altoEncabezado: 156, altoCampos: 0),
            482,
            accuracy: 0.001
        )
    }

    func testIPhoneDePieSinCamposMuestraElTecladoCompleto() {
        let acomodo = TaquillaMedidaHoja.acomodo(ancho: 402, alto: 680, altoEncabezado: 232, altoCampos: 0)
        XCTAssertTrue(acomodo.tecladoCompleto)
        XCTAssertFalse(acomodo.enPaneles)
        guard case .columna(let tecla) = acomodo else {
            XCTFail("De pie y con espacio debe ser una columna")
            return
        }
        XCTAssertGreaterThanOrEqual(tecla, Double(ReglasTeclado.teclaMin))
        XCTAssertLessThanOrEqual(tecla, Double(ReglasTeclado.teclaMax))
    }

    func testIPhoneDePieConElPinDebajoDelTecladoSigueViendoElTecladoCompleto() {
        // Retirar efectivo: encabezado de ~170 pt y nota + PIN de ~182 pt.
        let acomodo = TaquillaMedidaHoja.acomodo(ancho: 402, alto: 680, altoEncabezado: 170, altoCampos: 182)
        XCTAssertTrue(acomodo.tecladoCompleto, "Teclado, nota y PIN a la vista sin desplazar")
        XCTAssertGreaterThanOrEqual(acomodo.tecla, Double(ReglasTeclado.teclaMin))
    }

    func testSiNoCabenLas4FilasMinimasLaHojaSeDesplazaConLasTeclasAlMinimo() {
        let acomodo = TaquillaMedidaHoja.acomodo(ancho: 402, alto: 680, altoEncabezado: 300, altoCampos: 200)
        XCTAssertEqual(acomodo, .desplazable)
        XCTAssertFalse(acomodo.tecladoCompleto)
        XCTAssertEqual(acomodo.tecla, Double(ReglasTeclado.teclaMin), accuracy: 0.001)
    }

    func testMasCamposNuncaDanTeclasMasGrandes() {
        let sin = TaquillaMedidaHoja.acomodo(ancho: 402, alto: 760, altoEncabezado: 200, altoCampos: 0)
        let con = TaquillaMedidaHoja.acomodo(ancho: 402, alto: 760, altoEncabezado: 200, altoCampos: 120)
        XCTAssertGreaterThanOrEqual(sin.tecla, con.tecla)
    }

    func testAcostadoVaEnDosPanelesConElTecladoCompleto() {
        // iPhone horizontal: ~844 × 300 de cuerpo.
        let acomodo = TaquillaMedidaHoja.acomodo(ancho: 844, alto: 300, altoEncabezado: 200, altoCampos: 0)
        XCTAssertTrue(acomodo.enPaneles)
        XCTAssertTrue(acomodo.tecladoCompleto)
        guard case .dosPaneles(let tecla) = acomodo else {
            XCTFail("Acostado debe ser dos paneles")
            return
        }
        // (300 − 32 − 3·8) / 4 = 61
        XCTAssertEqual(tecla, 61, accuracy: 0.001)
    }

    func testAcostadoMuyBajoSeDesplazaEnVezDeCortarElTeclado() {
        let acomodo = TaquillaMedidaHoja.acomodo(ancho: 844, alto: 250, altoEncabezado: 200, altoCampos: 0)
        XCTAssertEqual(acomodo, .desplazable)
    }

    func testIPadHorizontalVaEnDosPaneles() {
        let acomodo = TaquillaMedidaHoja.acomodo(ancho: 1_100, alto: 700, altoEncabezado: 260, altoCampos: 180)
        XCTAssertTrue(acomodo.enPaneles)
        XCTAssertLessThanOrEqual(acomodo.tecla, Double(ReglasTeclado.teclaMax))
    }

    func testIPadVerticalEsUnaColumnaYLasTeclasNoPasanDelMaximo() {
        let acomodo = TaquillaMedidaHoja.acomodo(ancho: 834, alto: 1_000, altoEncabezado: 260, altoCampos: 200)
        XCTAssertFalse(acomodo.enPaneles)
        XCTAssertTrue(acomodo.tecladoCompleto)
        XCTAssertEqual(acomodo.tecla, Double(ReglasTeclado.teclaMax), accuracy: 0.001)
    }

    func testSinMedirElEncabezadoNoSeAdivinaYLasTeclasVanAlMinimo() {
        let acomodo = TaquillaMedidaHoja.acomodo(ancho: 402, alto: 680, altoEncabezado: 0, altoCampos: 0)
        XCTAssertEqual(acomodo, .columna(tecla: Double(ReglasTeclado.teclaMin)))
    }

    func testContandoPorBilletesNoHayTecladoYLaHojaSeDesplaza() {
        let acomodo = TaquillaMedidaHoja.acomodo(
            ancho: 402, alto: 680, altoEncabezado: 232, altoCampos: 0, tecladoVisible: false
        )
        XCTAssertEqual(acomodo, .desplazable)
    }

    func testLaTeclaYElAcomodoDeCadaCaso() {
        XCTAssertEqual(TaquillaMedidaHoja.Acomodo.columna(tecla: 70).tecla, 70, accuracy: 0.001)
        XCTAssertEqual(TaquillaMedidaHoja.Acomodo.dosPaneles(tecla: 80).tecla, 80, accuracy: 0.001)
        XCTAssertEqual(TaquillaMedidaHoja.Acomodo.desplazable.tecla, Double(ReglasTeclado.teclaMin), accuracy: 0.001)
        XCTAssertTrue(TaquillaMedidaHoja.Acomodo.dosPaneles(tecla: 80).enPaneles)
        XCTAssertFalse(TaquillaMedidaHoja.Acomodo.columna(tecla: 70).enPaneles)
        XCTAssertFalse(TaquillaMedidaHoja.Acomodo.desplazable.enPaneles)
    }
}

// MARK: TQ3-03 · «Debe haber» sale de una sola fuente

@MainActor
final class TaquillaRonda5BaseCierreTests: XCTestCase {

    func testLaBaseDelCierreEsElEfectivoEsperadoDelResumenQueEnseñaCorte() {
        let resumen = resumenDePrueba()
        let base = TaquillaBaseCierre(resumen: resumen)
        XCTAssertEqual(base.esperado, resumen.efectivoEsperado, accuracy: 0.001)
        XCTAssertEqual(base.umbral, resumen.umbralPin, accuracy: 0.001)
        // Lo que dice Corte («Efectivo que debe haber en caja») y lo que dice la hoja («Debe haber») es el mismo texto.
        XCTAssertEqual(Formato.moneda(base.esperado), Formato.moneda(resumen.efectivoEsperado))
        XCTAssertEqual(Formato.moneda(base.esperado), "$630.00")
    }

    func testLaBaseTieneUnaIdentidadFijaParaQueLaHojaNoSeVuelvaAPresentar() {
        XCTAssertEqual(TaquillaBaseCierre(esperado: 630, umbral: 50).id, TaquillaBaseCierre(esperado: 10, umbral: 5).id)
    }

    func testSinHojaDeCierreNoHayBase() {
        let modelo = TaquillaCorteModelo()
        XCTAssertNil(modelo.baseCierre)
    }

    func testAbrirElCierreFijaLaBaseConElResumenQueSeTieneALaVista() {
        let modelo = TaquillaCorteModelo()
        let resumen = resumenDePrueba()
        modelo.registrar(resumen: resumen)
        modelo.empezarCierre(con: resumen)
        XCTAssertEqual(modelo.baseCierre, TaquillaBaseCierre(resumen: resumen))
        XCTAssertEqual(modelo.baseCierre?.esperado ?? -1, modelo.estado.valor?.efectivoEsperado ?? -2, accuracy: 0.001)
        XCTAssertEqual(modelo.baseCierre?.esperado ?? -1, 630, accuracy: 0.001, "Nunca $0.00 por un valor sin cargar")
    }

    func testConLaHojaAbiertaLaBaseSigueAlUltimoResumen() {
        let modelo = TaquillaCorteModelo()
        let primero = resumenDePrueba(esperado: 630)
        modelo.registrar(resumen: primero)
        modelo.empezarCierre(con: primero)
        // Un retiro de $100 baja lo que debe haber: Corte y la hoja lo reflejan juntos.
        modelo.registrar(resumen: resumenDePrueba(esperado: 530))
        XCTAssertEqual(modelo.estado.valor?.efectivoEsperado ?? -1, 530, accuracy: 0.001)
        XCTAssertEqual(modelo.baseCierre?.esperado ?? -1, 530, accuracy: 0.001)
    }

    func testSinHojaAbiertaUnResumenNuevoNoCreaUnaBase() {
        let modelo = TaquillaCorteModelo()
        modelo.registrar(resumen: resumenDePrueba())
        XCTAssertNil(modelo.baseCierre)
        XCTAssertEqual(modelo.estado.valor?.efectivoEsperado ?? -1, 630, accuracy: 0.001)
    }

    func testAlCerrarLaHojaSeOlvidaLaBaseYUnResumenNuevoNoLaRevive() {
        let modelo = TaquillaCorteModelo()
        let resumen = resumenDePrueba()
        modelo.registrar(resumen: resumen)
        modelo.empezarCierre(con: resumen)
        modelo.descartarCierre()
        XCTAssertNil(modelo.baseCierre)
        modelo.registrar(resumen: resumenDePrueba(esperado: 700))
        XCTAssertNil(modelo.baseCierre)
        XCTAssertEqual(modelo.estado.valor?.efectivoEsperado ?? -1, 700, accuracy: 0.001)
    }

    func testAbrirElCierreLimpiaLosErroresDeUnIntentoAnterior() {
        let modelo = TaquillaCorteModelo()
        modelo.empezarCierre(con: resumenDePrueba())
        XCTAssertNil(modelo.errorCierre)
        XCTAssertEqual(modelo.pinFallo, .ninguno)
    }
}

// MARK: TQ3-05 · después de cobrar se entregan los boletos

@MainActor
final class TaquillaRonda5EntregaTrasCobroTests: XCTestCase {

    func testLaOrdenCobradaSeArmaConElFolioElCompradorYLosBoletos() {
        let orden = TaquillaEntregas.ordenDeCobro(
            cobro: cobroDePrueba(),
            funcion: "Noche de Jazz",
            comprador: "  Ana Pérez ",
            cantidad: 2
        )
        XCTAssertEqual(orden?.id, "ord-1")
        XCTAssertEqual(orden?.folio, "BT-4821")
        XCTAssertEqual(orden?.comprador, "Ana Pérez")
        XCTAssertEqual(orden?.funcion, "Noche de Jazz")
        XCTAssertEqual(orden?.boletos.count, 2)
        XCTAssertEqual(orden?.total ?? 0, 630, accuracy: 0.001)
        XCTAssertEqual(orden?.entregada, false)
    }

    func testSinNombreDelCompradorSeLlamaVentaDeTaquilla() {
        let orden = TaquillaEntregas.ordenDeCobro(cobro: cobroDePrueba(), funcion: "", comprador: "   ", cantidad: 2)
        XCTAssertEqual(orden?.comprador, "Venta de taquilla")
    }

    func testSiElCobroNoTraeLaCantidadSeUsaLaDeLaVenta() {
        let orden = TaquillaEntregas.ordenDeCobro(
            cobro: cobroDePrueba(boletos: 0),
            funcion: "",
            comprador: "",
            cantidad: 3
        )
        XCTAssertEqual(orden?.boletos.count, 3)
    }

    func testSinIdDeOrdenNoHayAQuienEntregar() {
        XCTAssertNil(TaquillaEntregas.ordenDeCobro(cobro: cobroDePrueba(orderId: ""), funcion: "", comprador: "", cantidad: 2))
    }

    func testPedirLaEntregaDeLaOrdenCobradaAbreSuConfirmacion() {
        let modelo = TaquillaEntregarModelo()
        XCTAssertTrue(modelo.entregadas.isEmpty)
        guard let orden = TaquillaEntregas.ordenDeCobro(cobro: cobroDePrueba(), funcion: "", comprador: "", cantidad: 2) else {
            XCTFail("La orden cobrada debe armarse")
            return
        }
        modelo.pedirEntrega(orden)
        XCTAssertEqual(modelo.paraEntregar?.id, "ord-1")
        modelo.cancelarEntrega()
        XCTAssertNil(modelo.paraEntregar)
        XCTAssertFalse(modelo.entregadas.contains("ord-1"), "Cancelar no entrega")
    }

    func testCambioEnEfectivoDiceCuantoSeDevuelve() {
        XCTAssertEqual(TaquillaTextos.lineaDeCambio(metodo: .efectivo, cambio: 70), "Cambio: $70.00")
        XCTAssertEqual(TaquillaTextos.lineaDeCambio(metodo: .efectivo, cambio: 20.5), "Cambio: $20.50")
    }

    func testPagandoJustoEnEfectivoDiceCambioCero() {
        XCTAssertEqual(TaquillaTextos.lineaDeCambio(metodo: .efectivo, cambio: 0), "Cambio: $0.00")
        XCTAssertEqual(TaquillaTextos.lineaDeCambio(metodo: .efectivo, cambio: -3), "Cambio: $0.00")
    }

    func testSinEfectivoNoHayLineaDeCambio() {
        XCTAssertNil(TaquillaTextos.lineaDeCambio(metodo: .tarjeta, cambio: 0))
        XCTAssertNil(TaquillaTextos.lineaDeCambio(metodo: .mixto, cambio: 10))
        XCTAssertNil(TaquillaTextos.lineaDeCambio(metodo: .cortesia, cambio: 0))
        XCTAssertNil(TaquillaTextos.lineaDeCambio(metodo: .efectivo, cambio: nil))
    }

    func testLosTextosDeLaPantallaDeCobrado() {
        XCTAssertEqual(TaquillaTextos.entregarBoletos, "Entregar boletos")
        XCTAssertEqual(TaquillaTextos.nuevaVenta, "Nueva venta")
        XCTAssertEqual(TaquillaTextos.boletosEntregados, "Boletos entregados")
    }
}

// MARK: TQ3-08 · el lugar se dice, no se codifica

final class TaquillaRonda5LugarTests: XCTestCase {

    func testEntradaGeneral() {
        XCTAssertEqual(TaquillaEntregas.lugarLegible("GA"), "Admisión general")
        XCTAssertEqual(TaquillaEntregas.lugarLegible("ga"), "Admisión general")
        XCTAssertEqual(TaquillaEntregas.lugarLegible(""), "Admisión general")
        XCTAssertEqual(TaquillaEntregas.lugarLegible("  "), "Admisión general")
        // La fila «GENERAL» tampoco es una fila de verdad.
        XCTAssertEqual(TaquillaEntregas.lugarLegible("General-GENERAL-6"), "Admisión general")
        XCTAssertEqual(TaquillaEntregas.lugarLegible("Cielo 301-GENERAL-6"), "Cielo 301 · Admisión general")
    }

    func testSeccionFilaYAsiento() {
        XCTAssertEqual(TaquillaEntregas.lugarLegible("Platea-A-1"), "Platea · fila A · asiento 1")
        XCTAssertEqual(TaquillaEntregas.lugarLegible("VIP-B-12"), "VIP · fila B · asiento 12")
    }

    /// Una zona con la fila repetida («Platea-Platea-8») dice «lugar»; la fila «GENERAL» es admisión general (21-12-2026).
    func testUnaZonaSinFilaDiceLugar() {
        XCTAssertEqual(TaquillaEntregas.lugarLegible("Platea-Platea-8"), "Platea · lugar 8")
        XCTAssertEqual(TaquillaEntregas.lugarLegible("General-GENERAL-8"), "Admisión general")
    }

    func testSiNoTrae3PartesSeDejaTalCual() {
        XCTAssertEqual(TaquillaEntregas.lugarLegible("Palco"), "Palco")
        XCTAssertEqual(TaquillaEntregas.lugarLegible("Palco-4"), "Palco-4")
    }
}

// MARK: TQ3-10, TQ3-11 · sin «·» colgado

final class TaquillaRonda5PartesTests: XCTestCase {

    func testUnirSaltaLasPartesVacias() {
        XCTAssertEqual(TaquillaTextos.unir(["1:25 p. m.", "", "1 boleto", "  "]), "1:25 p. m. · 1 boleto")
        XCTAssertEqual(TaquillaTextos.unir(["Efectivo"]), "Efectivo")
        XCTAssertEqual(TaquillaTextos.unir([]), "")
        XCTAssertEqual(TaquillaTextos.unir(["", " "]), "")
    }

    func testPartesDeUnTextoUnidoNoDejanVacias() {
        XCTAssertEqual(TaquillaTextos.partes(de: "1:25 p. m. · 1 boleto · Efectivo"), ["1:25 p. m.", "1 boleto", "Efectivo"])
        XCTAssertEqual(TaquillaTextos.partes(de: "1:52 a. m. ·"), ["1:52 a. m."])
        XCTAssertEqual(TaquillaTextos.partes(de: "· Arena Ciudad"), ["Arena Ciudad"])
        XCTAssertEqual(TaquillaTextos.partes(de: ""), [])
    }

    func testUnirDePartesNuncaEmpiezaNiTerminaConElSeparador() {
        let casos: [String] = [
            "1:25 p. m. · 1 boleto ·",
            "· 1 boleto · Efectivo",
            "Sáb 20 dic ·  · Arena Ciudad",
            "Solo una parte",
        ]
        for caso in casos {
            let texto: String = TaquillaTextos.unir(TaquillaTextos.partes(de: caso))
            XCTAssertFalse(texto.hasPrefix("·"), caso)
            XCTAssertFalse(texto.hasSuffix("·"), caso)
            XCTAssertFalse(texto.contains("·  ·"), caso)
        }
    }
}

// MARK: TQ3-13 · turno retomado

final class TaquillaRonda5RetomadoTests: XCTestCase {

    func testConElResumenCargadoDiceCuantoEfectivoDebeHaber() {
        let texto = TaquillaTextos.cajaRetomada(fondo: 0, efectivoEsperado: 1_250)
        XCTAssertTrue(texto.contains("debe haber $1,250.00"))
        XCTAssertTrue(texto.contains("fondo $0.00"))
        XCTAssertTrue(texto.contains("Lo que vendas se suma a ese corte."))
    }

    func testSinElResumenDiceElFondo() {
        XCTAssertEqual(
            TaquillaTextos.cajaRetomada(fondo: 500, efectivoEsperado: nil),
            "Ya tenías una caja abierta con $500.00 de fondo. Lo que vendas se suma a ese corte."
        )
    }
}

// MARK: TQ-B2 · el método de pago vuelve a efectivo

@MainActor
final class TaquillaRonda5MetodoTests: XCTestCase {

    func testDespuesDeUnaVentaConTarjetaLaSiguienteEmpiezaEnEfectivo() {
        let modelo = TaquillaVenderModelo()
        modelo.elegirMetodo(.tarjeta)
        XCTAssertEqual(modelo.metodo, .tarjeta)
        modelo.nuevaVenta()
        XCTAssertEqual(modelo.metodo, .efectivo)
        XCTAssertEqual(modelo.metodoEfectivo, .efectivo)
    }

    func testDespuesDeUnaVentaMixtaLaSiguienteEmpiezaEnEfectivo() {
        let modelo = TaquillaVenderModelo()
        modelo.elegirMetodo(.mixto)
        modelo.efectivoMixtoTexto = "200"
        modelo.nuevaVenta()
        XCTAssertEqual(modelo.metodo, .efectivo)
    }
}
