import XCTest
@testable import BlackTicket

// Pruebas de la ronda 4 de la taquilla (capataz de diseño, 13-12-2026): los textos de dinero y de cobro, el copy por
// aparato, las reglas de acomodo, el botón de cobro en efectivo y los identificadores de accesibilidad de Entregar.
// Son pruebas de lógica pura: no dibujan nada. Las horas son de México aunque el teléfono tenga otra zona.

/// Viernes 11 de diciembre de 2026, 18:00 en la Ciudad de México (17:04 es «hace 56 minutos»).
private let ahoraDePrueba: Date = Formato.fecha("2026-12-12T00:00:00.000Z") ?? Date()

/// 17:04 del mismo día en México (23:04 UTC).
private let inicioDeHoy: String = "2026-12-11T23:04:00.000Z"

/// 17:04 del día anterior en México.
private let inicioDeAyer: String = "2026-12-10T23:04:00.000Z"

final class TaquillaRonda4Tests: XCTestCase {

    // MARK: TQ-04 · dinero con un solo formato

    func testPrecioDeZonaUsaElMismoFormatoQueElTotal() {
        XCTAssertEqual(TaquillaTextos.precioDeZona(500), "$500.00")
        XCTAssertEqual(TaquillaTextos.precioDeZona(500), Formato.moneda(500))
        XCTAssertEqual(TaquillaTextos.precioDeZona(1234.5), Formato.moneda(1234.5))
    }

    func testLaZonaDiceQueElPrecioNoIncluyeCargosNiIva() {
        XCTAssertEqual(TaquillaTextos.cargosDeZona, "+ cargos e IVA")
    }

    // MARK: TQ-11 · cobro con tarjeta

    func testElBotonDeTarjetaDiceElMontoAprobado() {
        XCTAssertEqual(TaquillaTextos.cobroTarjeta(total: 630), "Registrar cobro de $630.00 aprobado")
    }

    func testElBotonMixtoDiceSoloLaParteDeTarjeta() {
        XCTAssertEqual(TaquillaTextos.cobroMixto(tarjeta: 330), "Registrar $330.00 aprobado en tarjeta")
    }

    func testElAvisoDeTarjetaRepiteElMontoEnLaTerminalYEnElBoton() {
        let aviso: String = TaquillaTextos.avisoTarjeta(total: 630)
        XCTAssertTrue(aviso.contains("$630.00"))
        XCTAssertTrue(aviso.contains(TaquillaTextos.cobroTarjeta(total: 630)))
    }

    func testAntesDeLaTerminalElBotonDiceCuantoSeCobraAhi() {
        XCTAssertEqual(TaquillaTextos.cobrarEnTerminal(monto: 330), "Cobrar $330.00 en la terminal")
        let aviso: String = TaquillaTextos.avisoAntesDeLaTerminal(monto: 630)
        XCTAssertTrue(aviso.contains(TaquillaTextos.cobrarEnTerminal(monto: 630)))
    }

    func testLaConfirmacionDelMontoPreguntaPorLaTerminal() {
        XCTAssertEqual(TaquillaTextos.preguntaMontoTarjeta(monto: 630), "¿La terminal aprobó $630.00?")
        XCTAssertEqual(TaquillaTextos.confirmarMontoTarjeta(monto: 630), "Sí, aprobó $630.00")
        XCTAssertFalse(TaquillaTextos.detalleMontoTarjeta.isEmpty)
        XCTAssertFalse(TaquillaTextos.revisarMonto.isEmpty)
    }

    func testLaAyudaDeLaReferenciaNombraAlAparatoCorrecto() {
        XCTAssertEqual(
            TaquillaTextos.ayudaReferencia(aparato: "iPad"),
            "Se guarda solo en este iPad y sale en el Corte."
        )
        XCTAssertEqual(
            TaquillaTextos.ayudaReferencia(aparato: "teléfono"),
            "Se guarda solo en este teléfono y sale en el Corte."
        )
        XCTAssertFalse(TaquillaTextos.ayudaReferencia(aparato: "iPad").contains("teléfono"))
    }

    // MARK: TQ-12 · turno retomado

    func testCerrarElTurnoRetomadoPideConfirmacionConLaCifraDeEfectivo() {
        let conResumen: String = TaquillaTextos.advertenciaCerrarTurno(efectivoEsperado: 1850, fondo: 500)
        XCTAssertTrue(conResumen.contains("$1,850.00"))
        let sinResumen: String = TaquillaTextos.advertenciaCerrarTurno(efectivoEsperado: nil, fondo: 500)
        XCTAssertTrue(sinResumen.contains("$500.00"))
        XCTAssertEqual(TaquillaTextos.cerrarTurnoRetomado, "Cerrar ese turno y abrir uno nuevo")
        XCTAssertEqual(TaquillaTextos.seguirConTurno, "Seguir con este turno")
        XCTAssertEqual(TaquillaTextos.confirmarCerrarTurno, "Sí, cerrar ese turno")
        XCTAssertEqual(TaquillaTextos.volver, "Volver")
    }

    func testElTituloDelTurnoRetomadoVaEnVeinticuatroHoras() {
        let titulo: String = TaquillaTextos.tituloRetomado(inicio: inicioDeHoy, ahora: ahoraDePrueba)
        XCTAssertTrue(titulo.hasPrefix("Retomaste el turno de las "))
        XCTAssertTrue(titulo.contains("17:04"))
    }

    func testElTituloDelTurnoDeAyerLlevaElDia() {
        let titulo: String = TaquillaTextos.tituloRetomado(inicio: inicioDeAyer, ahora: ahoraDePrueba)
        XCTAssertTrue(titulo.hasPrefix("Retomaste el turno de "))
        XCTAssertFalse(titulo.contains("de las "))
        XCTAssertTrue(titulo.contains("17:04"))
    }

    func testSinFechaElTurnoRetomadoNoInventaUnaHora() {
        XCTAssertEqual(TaquillaTextos.tituloRetomado(inicio: nil, ahora: ahoraDePrueba), "Retomaste un turno abierto")
    }

    // MARK: TQ-17 · Corte

    func testElCorteDiceDesdeCuandoEnVeinticuatroHoras() {
        let hoy: String = TaquillaTextos.desdeCuando(inicio: inicioDeHoy, ahora: ahoraDePrueba)
        XCTAssertTrue(hoy.hasPrefix("Desde las "))
        XCTAssertTrue(hoy.contains("17:04"))
        let ayer: String = TaquillaTextos.desdeCuando(inicio: inicioDeAyer, ahora: ahoraDePrueba)
        XCTAssertTrue(ayer.hasPrefix("Desde "))
        XCTAssertFalse(ayer.hasPrefix("Desde las "))
    }

    func testSinFechaElCorteDiceTurnoAbierto() {
        XCTAssertEqual(TaquillaTextos.desdeCuando(inicio: nil, ahora: ahoraDePrueba), "Turno abierto")
    }

    func testLosConteosNoSeEscribenComoDinero() {
        XCTAssertEqual(TaquillaTextos.conteoVentas(0), "0 ventas")
        XCTAssertEqual(TaquillaTextos.conteoVentas(1), "1 venta")
        XCTAssertEqual(TaquillaTextos.conteoVentas(4), "4 ventas")
        XCTAssertEqual(TaquillaTextos.conteoCortesias(0), "0 cortesías")
        XCTAssertEqual(TaquillaTextos.conteoCortesias(1), "1 cortesía")
        XCTAssertEqual(TaquillaTextos.conteoCortesias(3), "3 cortesías")
        XCTAssertFalse(TaquillaTextos.conteoVentas(4).contains("$"))
    }

    // MARK: TQ-19 · aviso al cerrar sesión

    func testCerrarSesionConCajaAbiertaDiceCuantoEfectivoDebeHaber() {
        XCTAssertEqual(
            TaquillaTextos.avisoCajaAbierta(hayTurno: true, efectivoEsperado: 1850),
            "Hay una caja abierta con $1,850.00 en efectivo."
        )
    }

    func testCerrarSesionConCajaAbiertaSinResumenPideCerrarEnCorte() {
        XCTAssertEqual(
            TaquillaTextos.avisoCajaAbierta(hayTurno: true, efectivoEsperado: nil),
            "Hay una caja abierta. Ciérrala en Corte antes de salir."
        )
    }

    func testSinTurnoNoHayAviso() {
        XCTAssertNil(TaquillaTextos.avisoCajaAbierta(hayTurno: false, efectivoEsperado: 1850))
        XCTAssertNil(TaquillaTextos.avisoCajaAbierta(hayTurno: false, efectivoEsperado: nil))
    }

    // MARK: TQ-06 · TQ-07 · TQ-08 · TQ-09 · acomodo

    func testConLetraGrandeLaBarraDeCobroSoloLlevaElBoton() {
        XCTAssertTrue(TaquillaDisposicion.controlesEnBarra(letraGrande: false))
        XCTAssertFalse(TaquillaDisposicion.controlesEnBarra(letraGrande: true))
    }

    func testConElTelefonoAcostadoLaBarraTambienQuedaDeUnaLinea() {
        XCTAssertFalse(TaquillaDisposicion.controlesEnBarra(letraGrande: false, telefonoApaisado: true))
        XCTAssertFalse(TaquillaDisposicion.controlesEnBarra(letraGrande: true, telefonoApaisado: true))
        XCTAssertTrue(TaquillaDisposicion.controlesEnBarra(letraGrande: false, telefonoApaisado: false))
    }

    func testElCobroVaPegadoAlTotalSoloConPanelesAltos() {
        // iPad (1180 × 820): dos paneles y alto de sobra.
        XCTAssertTrue(TaquillaDisposicion.cobroEnLinea(ancho: 1180, alto: 820))
        // iPhone acostado (844 × 390): dos paneles, pero la barra queda anclada abajo.
        XCTAssertTrue(TaquillaDisposicion.dosPaneles(ancho: 844, alto: 390))
        XCTAssertFalse(TaquillaDisposicion.cobroEnLinea(ancho: 844, alto: 390))
        // iPhone de pie: una sola columna.
        XCTAssertFalse(TaquillaDisposicion.cobroEnLinea(ancho: 390, alto: 844))
    }

    func testLasHojasSePartenEnDosColumnasSoloConElTelefonoAcostado() {
        XCTAssertTrue(TaquillaDisposicion.dosColumnasEnHoja(ancho: 844, alto: 390))
        XCTAssertFalse(TaquillaDisposicion.dosColumnasEnHoja(ancho: 390, alto: 844))
        XCTAssertFalse(TaquillaDisposicion.dosColumnasEnHoja(ancho: 1180, alto: 820))
    }

    func testLasZonasEnRejillaTienenUnAnchoMinimoQueCabeEnUnTelefono() {
        XCTAssertGreaterThan(TaquillaDisposicion.anchoMinimoDeZona, 200)
        XCTAssertLessThan(TaquillaDisposicion.anchoMinimoDeZona, 360)
    }

    // MARK: TQ-08 · el botón de cobrar en efectivo

    func testElEfectivoExactoSeConfirmaConDosToques() {
        // «Exacto» viene marcado: el campo está vacío y no se eligió «Otro monto».
        XCTAssertTrue(TaquillaEfectivo.puedeConfirmar(total: 630, recibidoTexto: "", otroMonto: false))
    }

    func testUnBilleteQueCubreElTotalEnciendeElBoton() {
        XCTAssertTrue(TaquillaEfectivo.puedeConfirmar(total: 630, recibidoTexto: "1000", otroMonto: false))
        XCTAssertTrue(TaquillaEfectivo.puedeConfirmar(total: 630, recibidoTexto: "630", otroMonto: true))
    }

    func testElEfectivoQueNoCubreApagaElBoton() {
        XCTAssertFalse(TaquillaEfectivo.puedeConfirmar(total: 630, recibidoTexto: "500", otroMonto: false))
        XCTAssertFalse(TaquillaEfectivo.puedeConfirmar(total: 630, recibidoTexto: "629.99", otroMonto: true))
    }

    func testOtroMontoSinTecleoNoEnciendeElBoton() {
        XCTAssertFalse(TaquillaEfectivo.puedeConfirmar(total: 630, recibidoTexto: "", otroMonto: true))
        XCTAssertFalse(TaquillaEfectivo.puedeConfirmar(total: 630, recibidoTexto: "  ", otroMonto: true))
    }

    // MARK: TQ-10 · identificadores de Entregar

    func testLosIdentificadoresDeEntregarSonEstablesYUnicos() {
        let ids: [String] = [
            TaquillaIds.entregarBuscador,
            TaquillaIds.entregarBuscar,
            TaquillaIds.entregarResultados,
            TaquillaIds.entregarVacio,
            TaquillaIds.entregarError,
            TaquillaIds.entregarFiltro,
            TaquillaIds.entregarConfirmacion,
            TaquillaIds.entregarConfirmar,
            TaquillaIds.entregarCancelar,
            TaquillaIds.entregarHecho,
        ]
        XCTAssertEqual(Set<String>(ids).count, ids.count)
        for id in ids {
            XCTAssertTrue(id.hasPrefix("taquilla.entregar."), id)
        }
        XCTAssertEqual(TaquillaIds.entregarBuscador, "taquilla.entregar.buscador")
        XCTAssertEqual(TaquillaIds.entregarConfirmar, "taquilla.entregar.confirmar")
    }

    func testLosIdentificadoresDeUnaOrdenLlevanSuId() {
        XCTAssertEqual(TaquillaIds.orden("ord_1"), "taquilla.entregar.orden.ord_1")
        XCTAssertEqual(TaquillaIds.botonEntregar("ord_1"), "taquilla.entregar.entregar.ord_1")
        XCTAssertNotEqual(TaquillaIds.orden("ord_1"), TaquillaIds.orden("ord_2"))
        XCTAssertNotEqual(TaquillaIds.orden("ord_1"), TaquillaIds.botonEntregar("ord_1"))
    }
}
