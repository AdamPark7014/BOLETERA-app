import XCTest
@testable import BlackTicket

// Corte v2 y «Abrir caja» con un toque (20-12-2026): la diferencia en vivo, el cierre apagado con ventas sin enviar, el
// resumen de las ventas guardadas, las dos acciones de cada venta del corte y el fondo de siempre. Todo es lógica pura:
// no dibuja nada.

@MainActor
final class TaquillaCorteV2Tests: XCTestCase {

    // MARK: Diferencia en vivo

    func testSinContarNoHayDiferencia() {
        XCTAssertEqual(TaquillaCorteV2.tono(contado: nil, esperado: 500), .sinContar)
        XCTAssertEqual(
            TaquillaCorteV2.textoDiferencia(contado: nil, esperado: 500),
            "Cuenta el efectivo para ver la diferencia."
        )
    }

    func testCuadraEsVerdeSoloConLaCifraExacta() {
        XCTAssertEqual(TaquillaCorteV2.tono(contado: 500, esperado: 500), .cuadra)
        // Un centavo ya no cuadra: nunca verde con diferencia.
        XCTAssertEqual(TaquillaCorteV2.tono(contado: 500.01, esperado: 500), .noCuadra)
        XCTAssertEqual(TaquillaCorteV2.tono(contado: 499.99, esperado: 500), .noCuadra)
        // Los decimales de máquina no inventan una diferencia: 0.1 + 0.2 contra 0.3.
        XCTAssertEqual(TaquillaCorteV2.tono(contado: 0.1 + 0.2, esperado: 0.3), .cuadra)
    }

    func testElRenglonDeDiferenciaDiceCuadraFaltaOSobra() {
        XCTAssertEqual(
            TaquillaCorteV2.textoDiferencia(contado: 500, esperado: 500),
            Formato.moneda(0) + " · cuadra"
        )
        XCTAssertEqual(
            TaquillaCorteV2.textoDiferencia(contado: 480, esperado: 500),
            "−" + Formato.moneda(20) + " · falta"
        )
        XCTAssertEqual(
            TaquillaCorteV2.textoDiferencia(contado: 520.5, esperado: 500),
            "+" + Formato.moneda(20.5) + " · sobra"
        )
    }

    func testElSignoEsElMenosTipografico() {
        let falta: String = TaquillaCorteV2.diferenciaConSigno(-20)
        XCTAssertTrue(falta.hasPrefix("\u{2212}"))
        XCTAssertFalse(falta.hasPrefix("-"))
        XCTAssertEqual(TaquillaCorteV2.diferenciaConSigno(0), Formato.moneda(0))
        XCTAssertEqual(TaquillaCorteV2.diferenciaConSigno(0.004), Formato.moneda(0))
    }

    func testElBotonDeCerrarNombraLaConsecuencia() {
        XCTAssertEqual(TaquillaCorteV2.textoBotonCerrar(contado: nil, esperado: 500), "Cerrar caja")
        XCTAssertEqual(TaquillaCorteV2.textoBotonCerrar(contado: 500, esperado: 500), "Cerrar caja")
        XCTAssertEqual(
            TaquillaCorteV2.textoBotonCerrar(contado: 480, esperado: 500),
            "Cerrar con diferencia de −" + Formato.moneda(20)
        )
        XCTAssertEqual(
            TaquillaCorteV2.textoBotonCerrar(contado: 510, esperado: 500),
            "Cerrar con diferencia de +" + Formato.moneda(10)
        )
    }

    // MARK: Ventas sin enviar (T5)

    func testConVentasSinEnviarNoSePuedeCerrar() {
        XCTAssertTrue(TaquillaCorteV2.puedeCerrar(pendientes: 0))
        XCTAssertFalse(TaquillaCorteV2.puedeCerrar(pendientes: 1))
        XCTAssertFalse(TaquillaCorteV2.puedeCerrar(pendientes: 7))
        XCTAssertNil(TaquillaCorteV2.avisoNoCerrar(pendientes: 0))
    }

    func testElPorqueDelCierreApagadoEsElTextoDeLaCola() {
        XCTAssertEqual(TaquillaCorteV2.avisoNoCerrar(pendientes: 1), TaquillaSinSenal.textoNoCerrar(1))
        XCTAssertEqual(TaquillaCorteV2.avisoNoCerrar(pendientes: 3), TaquillaSinSenal.textoNoCerrar(3))
        XCTAssertTrue(TaquillaCorteV2.avisoNoCerrar(pendientes: 1)?.contains("1 venta sin enviar") ?? false)
    }

    func testElTitularDeLaTarjetaDiceCuantasYCuanto() {
        XCTAssertEqual(
            TaquillaCorteV2.titularSinEnviar(cantidad: 1, total: 150),
            "1 venta sin enviar · " + Formato.moneda(150)
        )
        XCTAssertEqual(
            TaquillaCorteV2.titularSinEnviar(cantidad: 3, total: 450),
            "3 ventas sin enviar · " + Formato.moneda(450)
        )
    }

    func testLaAyudaCambiaSiElServidorRechazoAlguna() {
        XCTAssertNotEqual(
            TaquillaCorteV2.ayudaSinEnviar(hayRechazadas: true),
            TaquillaCorteV2.ayudaSinEnviar(hayRechazadas: false)
        )
        XCTAssertTrue(TaquillaCorteV2.ayudaSinEnviar(hayRechazadas: true).contains("no se puede cerrar"))
    }

    func testElAvisoParaElSupervisorNoSeRepite() {
        XCTAssertNil(TaquillaCorteV2.notaParaSupervisor(errores: []))
        XCTAssertEqual(
            TaquillaCorteV2.notaParaSupervisor(errores: ["Los lugares ya no estaban disponibles."]),
            "Avisa a tu supervisor."
        )
        // El motivo del servidor ya lo dice: no se pone dos veces.
        XCTAssertNil(
            TaquillaCorteV2.notaParaSupervisor(errores: ["El servidor no aceptó la venta. Avisa a tu supervisor."])
        )
    }

    private func ventaEnCola(resumen: String, boletos: Int, total: Double, estimado: Bool) -> TaquillaVentaEnCola {
        return TaquillaVentaEnCola(
            clientSaleId: "cs-1",
            terminalId: "t-1",
            sessionId: "s-1",
            checkoutJson: "{}",
            total: total,
            estimado: estimado,
            boletos: boletos,
            resumen: resumen,
            creada: 1_766_000_000,
            intentos: 0,
            error: nil
        )
    }

    func testLaVentaGuardadaSeReconocePorSuResumenYSuTotal() {
        let linea: String = TaquillaCorteV2.lineaDeVentaEnCola(
            ventaEnCola(resumen: "2 × Pista General", boletos: 2, total: 900, estimado: false)
        )
        XCTAssertTrue(linea.hasPrefix("2 × Pista General · "))
        XCTAssertTrue(linea.hasSuffix(Formato.moneda(900)))
        XCTAssertFalse(linea.contains("estimado"))
    }

    func testElTotalEstimadoSeRotula() {
        let linea: String = TaquillaCorteV2.lineaDeVentaEnCola(
            ventaEnCola(resumen: "", boletos: 1, total: 450, estimado: true)
        )
        XCTAssertTrue(linea.hasPrefix("1 boleto · "))
        XCTAssertTrue(linea.hasSuffix(Formato.moneda(450) + " (estimado)"))
    }

    // MARK: Acciones de cada venta (T3, T4)

    private func venta(cortesia: Bool = false, metodo: String = "CASH") -> TaquillaVentaReciente {
        return TaquillaVentaReciente(
            id: "ord-9", folio: "ORD-ABC", funcion: "Noche Indie", total: 1_100, metodo: metodo, boletos: 2,
            creada: nil, cortesia: cortesia
        )
    }

    func testAnularLlevaLosDatosDeLaVentaYSuMetodo() {
        let datos: TaquillaVentaParaAnular = TaquillaCorteV2.paraAnular(venta())
        XCTAssertEqual(datos.orderId, "ord-9")
        XCTAssertEqual(datos.folio, "ORD-ABC")
        XCTAssertEqual(datos.boletos, 2)
        XCTAssertEqual(datos.total, 1_100)
        XCTAssertEqual(datos.metodo, "Efectivo")
        XCTAssertEqual(TaquillaCorteV2.paraAnular(venta(metodo: "CARD")).metodo, "Tarjeta")
        XCTAssertEqual(TaquillaCorteV2.paraAnular(venta(cortesia: true)).metodo, "Cortesía")
        XCTAssertNil(TaquillaCorteV2.paraAnular(venta(metodo: "OTRO")).metodo)
    }

    func testReenviarLlevaLaOrdenYNoInventaUnCorreo() {
        let datos: TaquillaBoletoParaDar = TaquillaCorteV2.paraDar(venta())
        XCTAssertEqual(datos.orderId, "ord-9")
        XCTAssertEqual(datos.folio, "ORD-ABC")
        XCTAssertEqual(datos.boletos, 2)
        XCTAssertEqual(datos.total, 1_100)
        XCTAssertNil(datos.correo)
        XCTAssertEqual(datos.estadoDelCorreo, .sinSaber)
    }

    func testLasDosAccionesTienenSuPropioNombre() {
        XCTAssertEqual(TaquillaCorteV2.textoReenviar, "Reenviar boleto")
        XCTAssertEqual(TaquillaCorteV2.textoAnular, "Anular venta")
    }

    // MARK: Estados

    func testUn403EsSinPermisoYNadaMas() {
        XCTAssertTrue(TaquillaCorteV2.esSinPermiso(ApiError.desde(codigo: 403, cuerpo: nil)))
        XCTAssertFalse(TaquillaCorteV2.esSinPermiso(ApiError.desde(codigo: 500, cuerpo: nil)))
        XCTAssertFalse(TaquillaCorteV2.esSinPermiso(ApiError.desde(codigo: 401, cuerpo: nil)))
        XCTAssertFalse(TaquillaCorteV2.esSinPermiso(ApiError.sinConexion))
        // Un error que no es del servidor tampoco es «sin permiso».
        XCTAssertFalse(TaquillaCorteV2.esSinPermiso(URLError(.notConnectedToInternet)))
    }

    func testLosTextosVaciosSonLosDelCapataz() {
        XCTAssertEqual(TaquillaCorteV2.tituloSinVentas, "Aún no hay ventas")
        XCTAssertEqual(TaquillaCorteV2.tituloSinPermiso, "Sin permiso")
    }

    // MARK: Abrir caja con un toque

    func testElBotonPrincipalDiceConCuantoAbre() {
        XCTAssertEqual(TaquillaCorteV2.textoAbrirConHabitual(500), "Abrir con " + TaquillaDinero.billete(500))
        XCTAssertEqual(TaquillaCorteV2.textoAbrirConHabitual(1_000), "Abrir con " + TaquillaDinero.billete(1_000))
        XCTAssertEqual(TaquillaCorteV2.textoAbrirConHabitual(0), "Abrir con " + TaquillaDinero.billete(0))
    }

    func testVoiceOverNoRepiteElSignoDePesos() {
        // La prueba de interfaz busca la tecla «$500»: el botón principal no debe llamarse igual.
        XCTAssertEqual(TaquillaCorteV2.etiquetaAbrirConHabitual(500), "Abrir caja con 500 pesos")
        XCTAssertFalse(TaquillaCorteV2.etiquetaAbrirConHabitual(500).contains("$"))
        XCTAssertEqual(TaquillaCorteV2.etiquetaAbrirConHabitual(1_250.5), "Abrir caja con 1250.5 pesos")
    }

    func testLaAyudaDelFondoDiceDeDondeSalio() {
        XCTAssertTrue(TaquillaCorteV2.ayudaDelFondoHabitual(hayGuardado: true).contains("último turno"))
        XCTAssertTrue(TaquillaCorteV2.ayudaDelFondoHabitual(hayGuardado: false).contains("sugerido"))
        XCTAssertTrue(TaquillaCorteV2.ayudaDelFondoHabitual(hayGuardado: false).contains("«Otro monto»"))
    }

    func testLosAtajosDelTecladoSiguenSiendoLosMismos() {
        XCTAssertEqual(TaquillaAbrirCajaView.fondosRapidos, [0, 500, 1000])
        XCTAssertEqual(TaquillaCorteV2.textoOtroMonto, "Otro monto")
    }

    // MARK: Fondo habitual

    private func almacen(_ nombre: String) -> (TaquillaFondoHabitual, UserDefaults) {
        let suite: String = "bt.pruebas.corteV2." + nombre
        let defaults: UserDefaults = UserDefaults(suiteName: suite) ?? UserDefaults.standard
        defaults.removePersistentDomain(forName: suite)
        return (TaquillaFondoHabitual(defaults: defaults), defaults)
    }

    func testSinNadaGuardadoSeSugiere500() {
        let (fondo, _) = almacen("vacio")
        XCTAssertEqual(TaquillaFondoHabitual.porOmision, 500)
        XCTAssertEqual(fondo.leer(usuarioId: "u1"), 500)
        XCTAssertFalse(fondo.hayGuardado(usuarioId: "u1"))
    }

    func testElUltimoFondoSeGuardaPorCuenta() {
        let (fondo, _) = almacen("porCuenta")
        fondo.guardar(750, usuarioId: "u1")
        XCTAssertEqual(fondo.leer(usuarioId: "u1"), 750)
        XCTAssertTrue(fondo.hayGuardado(usuarioId: "u1"))
        // Otra cuenta en el mismo teléfono no hereda el fondo.
        XCTAssertEqual(fondo.leer(usuarioId: "u2"), 500)
        XCTAssertFalse(fondo.hayGuardado(usuarioId: "u2"))
    }

    func testUnFondoDeCeroTambienEsUnFondoGuardado() {
        let (fondo, _) = almacen("cero")
        fondo.guardar(0, usuarioId: "u1")
        XCTAssertTrue(fondo.hayGuardado(usuarioId: "u1"))
        XCTAssertEqual(fondo.leer(usuarioId: "u1"), 0)
    }

    func testUnFondoQueNoSirveNoSeGuarda() {
        let (fondo, _) = almacen("invalido")
        fondo.guardar(-5, usuarioId: "u1")
        fondo.guardar(Double.nan, usuarioId: "u1")
        fondo.guardar(Double.infinity, usuarioId: "u1")
        fondo.guardar(99_999_999, usuarioId: "u1")
        XCTAssertFalse(fondo.hayGuardado(usuarioId: "u1"))
        XCTAssertEqual(fondo.leer(usuarioId: "u1"), 500)
    }

    func testElFondoSeGuardaConCentavosRedondeados() {
        let (fondo, _) = almacen("centavos")
        fondo.guardar(1_234.5, usuarioId: "u1")
        XCTAssertEqual(fondo.leer(usuarioId: "u1"), 1_234.5)
    }

    func testSinCuentaTambienHayFondo() {
        let (fondo, _) = almacen("sinCuenta")
        fondo.guardar(300, usuarioId: nil)
        XCTAssertEqual(fondo.leer(usuarioId: nil), 300)
        XCTAssertEqual(fondo.leer(usuarioId: ""), 300)
    }
}
