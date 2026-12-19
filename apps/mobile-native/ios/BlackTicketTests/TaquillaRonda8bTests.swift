import XCTest
@testable import BlackTicket

// Ronda 8b de la taquilla (19-12-2026): contrato nuevo de `POST taquilla/checkout`.
//  - Mixto: el servidor ajusta el efectivo (`cashDue`) en lugar de rechazar si la tarjeta ya cobró; solo anula la orden si la
//    tarjeta cobró de más.
//  - El checkout exige un turno activo del cajero en esa terminal.
//  - Folios nuevos `ORD-XXXX-XXXX-XXXX`.
// Todo es lógica pura: no dibuja nada.

private func errorApi(_ codigo: Int, servidor: String? = nil) -> ApiError {
    return ApiError(
        codigo: codigo, mensaje: "Mensaje", mensajeServidor: servidor,
        razon: nil, codigoError: nil, reintentarEnSegundos: nil, cuerpo: nil
    )
}

private let textoTarjetaDeMas =
    "Las partes del pago no suman el total cobrado: la tarjeta cobró $600.00 y la venta es de $500.00. "
    + "Cancela ese cobro en la terminal."

// MARK: `cashDue` en la respuesta del cobro

final class TaqR8bCashDueTests: XCTestCase {

    private func cobro(_ json: String) throws -> TaquillaCobro {
        return try JSONDecoder().decode(TaquillaCobro.self, from: Data(json.utf8))
    }

    func testElCobroLeeCashDueComoNumeroOComoTexto() throws {
        let numero = try cobro(#"{"orderId":"o1","publicId":"ORD-7K2M-Q9XB-4TNA","total":500,"paymentMethod":"MIXED","cashDue":480}"#)
        XCTAssertEqual(try XCTUnwrap(numero.cashDue), 480, accuracy: 0.001)
        let texto = try cobro(#"{"orderId":"o1","total":"500.00","cashDue":"480.50"}"#)
        XCTAssertEqual(try XCTUnwrap(texto.cashDue), 480.5, accuracy: 0.001)
    }

    func testUnaApiAnteriorSinCashDueSigueLeyendose() throws {
        let c = try cobro(#"{"orderId":"o1","publicId":"CI-ORD-0023","total":500,"quantity":2,"changeGiven":0}"#)
        XCTAssertNil(c.cashDue)
        XCTAssertEqual(c.folio, "CI-ORD-0023")
        XCTAssertEqual(c.boletos, 2)
    }

    func testElEfectivoAjustadoSoloSaleSiDifiereDeLoTecleado() {
        XCTAssertEqual(
            TaquillaMixtoAjustado.efectivoAjustado(metodo: .mixto, tecleado: 500, cashDue: 480) ?? -1, 480, accuracy: 0.001
        )
        XCTAssertNil(TaquillaMixtoAjustado.efectivoAjustado(metodo: .mixto, tecleado: 480, cashDue: 480))
        XCTAssertNil(TaquillaMixtoAjustado.efectivoAjustado(metodo: .mixto, tecleado: 480, cashDue: 480.004), "dentro de un centavo")
        XCTAssertNil(TaquillaMixtoAjustado.efectivoAjustado(metodo: .mixto, tecleado: 480, cashDue: nil), "API anterior")
        XCTAssertNil(TaquillaMixtoAjustado.efectivoAjustado(metodo: .efectivo, tecleado: 500, cashDue: 480))
        XCTAssertNil(TaquillaMixtoAjustado.efectivoAjustado(metodo: .tarjeta, tecleado: nil, cashDue: 500))
    }

    func testElCambioDelMixtoEsElDelServidorSoloSiHay() {
        XCTAssertEqual(TaquillaMixtoAjustado.cambio(metodo: .mixto, servidor: 20) ?? -1, 20, accuracy: 0.001)
        XCTAssertNil(TaquillaMixtoAjustado.cambio(metodo: .mixto, servidor: 0))
        XCTAssertNil(TaquillaMixtoAjustado.cambio(metodo: .mixto, servidor: nil))
        XCTAssertNil(TaquillaMixtoAjustado.cambio(metodo: .efectivo, servidor: 20), "el efectivo ya tiene su propia cuenta")
    }

    func testElAvisoDiceElEfectivoAReciboYElCambioOLoQueFalta() {
        let conCambio = TaquillaMixtoAjustado.texto(efectivoAjustado: 480, tecleado: 500, cambio: 20)
        XCTAssertEqual(conCambio, "El efectivo a recibir quedó en $480.00. Devuelve $20.00 de cambio.")
        let conFalta = TaquillaMixtoAjustado.texto(efectivoAjustado: 530, tecleado: 500, cambio: nil)
        XCTAssertEqual(conFalta, "El efectivo a recibir quedó en $530.00. Faltan $30.00 por recibir en efectivo.")
    }

    func testUnirAvisosNoDejaEspaciosNiVacios() {
        XCTAssertEqual(TaquillaMixtoAjustado.unir("El total final fue $500.00.", "El efectivo a recibir quedó en $480.00."),
                       "El total final fue $500.00. El efectivo a recibir quedó en $480.00.")
        XCTAssertEqual(TaquillaMixtoAjustado.unir(nil, "Solo este."), "Solo este.")
        XCTAssertEqual(TaquillaMixtoAjustado.unir("  Solo este.  ", nil), "Solo este.")
        XCTAssertNil(TaquillaMixtoAjustado.unir(nil, nil))
        XCTAssertNil(TaquillaMixtoAjustado.unir("   ", ""))
    }
}

// MARK: Cobro sin venta: solo cuando el servidor rechaza

final class TaqR8bCobroPerdidoTests: XCTestCase {

    private let ahora = Date(timeIntervalSince1970: 1_800_000_000)

    func testLeeLasCifrasDelRechazoPorTarjetaDeMas() throws {
        let d = try XCTUnwrap(TaquillaCobroPerdido.cifras(en: textoTarjetaDeMas))
        XCTAssertEqual(d.tarjeta, 600, accuracy: 0.001)
        XCTAssertEqual(d.venta, 500, accuracy: 0.001)
        XCTAssertEqual(d.excedente, 100, accuracy: 0.001)
        let miles = try XCTUnwrap(TaquillaCobroPerdido.cifras(en: "la tarjeta cobró $1,200.50 y la venta es de $1,000.00."))
        XCTAssertEqual(miles.tarjeta, 1200.5, accuracy: 0.001)
        XCTAssertEqual(miles.venta, 1000, accuracy: 0.001)
    }

    func testUnTextoQueNoEsEseNoTrae_cifras() {
        XCTAssertNil(TaquillaCobroPerdido.cifras(en: "Some holds expired or missing"))
        XCTAssertNil(TaquillaCobroPerdido.cifras(en: "Las partes del pago no suman el total cobrado"))
        XCTAssertNil(TaquillaCobroPerdido.cifras(en: ""))
        XCTAssertNil(TaquillaCobroPerdido.cifras(en: nil))
    }

    func testSoloUn400LlevaLasCifras() {
        XCTAssertNotNil(TaquillaCobroPerdido.tarjetaDeMas(errorApi(400, servidor: textoTarjetaDeMas)))
        XCTAssertNil(TaquillaCobroPerdido.tarjetaDeMas(errorApi(500, servidor: textoTarjetaDeMas)))
        XCTAssertNil(TaquillaCobroPerdido.tarjetaDeMas(errorApi(400, servidor: "Abre tu turno en esta terminal antes de vender.")))
    }

    func testMixtoConTarjetaDeMasDevuelveTodoElCargoDeLaTerminal() throws {
        // El servidor anuló la orden: el cargo completo de $600 quedó sin venta, no solo los $100 de más.
        let i = try XCTUnwrap(TaquillaCobroPerdido.incidente(
            metodo: .mixto, total: 500, efectivoMixto: 100, referencia: "", clientSaleId: "v1",
            error: errorApi(400, servidor: textoTarjetaDeMas), ahora: ahora
        ))
        XCTAssertEqual(i.tipo, .sinVenta)
        XCTAssertEqual(i.monto, 600, accuracy: 0.001)
        XCTAssertEqual(try XCTUnwrap(i.ventaReal), 500, accuracy: 0.001)
        XCTAssertEqual(TaquillaCobroPerdido.titulo(i), "COBRO SIN VENTA: devuelve $600.00 en la terminal")
        XCTAssertTrue(TaquillaCobroPerdido.detalle(i).contains("la venta es de $500.00"), TaquillaCobroPerdido.detalle(i))
        XCTAssertTrue(TaquillaCobroPerdido.detalle(i).contains("Cancela ese cobro en la terminal"))
    }

    func testSinLasCifrasSeUsaLoQueLaAppMandoCobrarEnLaTerminal() throws {
        let i = try XCTUnwrap(TaquillaCobroPerdido.incidente(
            metodo: .mixto, total: 500, efectivoMixto: 200, referencia: "", clientSaleId: "v2",
            error: errorApi(400, servidor: "Some holds expired or missing"), ahora: ahora
        ))
        XCTAssertEqual(i.monto, 300, accuracy: 0.001)
        XCTAssertNil(i.ventaReal)
        XCTAssertFalse(TaquillaCobroPerdido.detalle(i).contains("la venta es de"))
    }

    func testTarjetaSolaConOtraCausaDevuelveElTotal() throws {
        let i = try XCTUnwrap(TaquillaCobroPerdido.incidente(
            metodo: .tarjeta, total: 500, efectivoMixto: nil, referencia: "4821", clientSaleId: "v3",
            error: errorApi(403, servidor: "Ese turno es de otro cajero."), ahora: ahora
        ))
        XCTAssertEqual(i.tipo, .sinVenta)
        XCTAssertEqual(i.monto, 500, accuracy: 0.001)
        XCTAssertEqual(i.referencia, "4821")
    }

    func testEnEfectivoNoHayIncidenteAunqueElServidorRechace() {
        XCTAssertNil(TaquillaCobroPerdido.incidente(
            metodo: .efectivo, total: 500, efectivoMixto: nil, referencia: "", clientSaleId: "v4",
            error: errorApi(400, servidor: textoTarjetaDeMas), ahora: ahora
        ))
    }

    func testUnIncidenteGuardadoAntesDelCampoNuevoSigueLeyendose() throws {
        let viejo = #"{"id":"v9","tipo":"sinVenta","monto":500,"metodo":"CARD","hora":"2026-12-19T20:00:00.000Z","total":500}"#
        let i = try JSONDecoder().decode(TaquillaIncidenteCobro.self, from: Data(viejo.utf8))
        XCTAssertEqual(i.id, "v9")
        XCTAssertNil(i.ventaReal)
        XCTAssertNil(i.referencia)
        // Y uno nuevo da la vuelta completa.
        let nuevo = TaquillaIncidenteCobro(
            id: "v10", tipo: .sinVenta, monto: 600, metodo: "MIXTO", referencia: nil, hora: "x", total: 500, ventaReal: 500
        )
        let datos = try JSONEncoder().encode(nuevo)
        XCTAssertEqual(try JSONDecoder().decode(TaquillaIncidenteCobro.self, from: datos), nuevo)
    }
}

// MARK: Sin turno activo

final class TaqR8bTurnoTests: XCTestCase {

    func testLosTresRechazosDelCheckoutPorTurnoSeReconocen() {
        XCTAssertTrue(TaquillaErrores.turnoSinActivo(errorApi(400, servidor: "Abre tu turno en esta terminal antes de vender.")))
        XCTAssertTrue(TaquillaErrores.turnoSinActivo(errorApi(400, servidor: "El turno está cerrado. Abre uno nuevo para vender.")))
        XCTAssertTrue(TaquillaErrores.turnoSinActivo(errorApi(403, servidor: "Ese turno es de otro cajero.")))
    }

    func testOtrosErroresNoSonTurnoPerdido() {
        XCTAssertFalse(TaquillaErrores.turnoSinActivo(errorApi(400, servidor: "Some holds expired or missing")))
        XCTAssertFalse(TaquillaErrores.turnoSinActivo(errorApi(403, servidor: "PIN de gerente inválido")))
        XCTAssertFalse(TaquillaErrores.turnoSinActivo(errorApi(500, servidor: "Abre tu turno en esta terminal antes de vender.")))
        XCTAssertFalse(TaquillaErrores.turnoSinActivo(errorApi(409, servidor: "El turno está cerrado.")))
        XCTAssertFalse(TaquillaErrores.turnoSinActivo(errorApi(400)))
        XCTAssertFalse(TaquillaErrores.turnoPerdido(ApiError.sinConexion))
    }

    func testTurnoPerdidoUneElDeSiempreConLosNuevos() {
        XCTAssertTrue(TaquillaErrores.turnoPerdido(errorApi(400, servidor: "Session not found")), "el de siempre")
        XCTAssertTrue(TaquillaErrores.turnoPerdido(errorApi(400, servidor: "Abre tu turno en esta terminal antes de vender.")))
        XCTAssertTrue(TaquillaErrores.turnoPerdido(errorApi(403, servidor: "Ese turno es de otro cajero.")))
        // Y no cambió lo que ya había.
        XCTAssertTrue(TaquillaErrores.turnoNoExiste(errorApi(400, servidor: "Session not found")))
        XCTAssertFalse(TaquillaErrores.turnoNoExiste(errorApi(400, servidor: "Abre tu turno en esta terminal antes de vender.")))
    }

    func testElMensajeYElBotonSonLosAcordados() {
        XCTAssertEqual(TaquillaTurnoPerdido.texto, "No hay un turno activo en esta caja. Abre turno para cobrar.")
        XCTAssertEqual(TaquillaTurnoPerdido.boton, "Abrir turno")
    }
}

// MARK: Folios `ORD-XXXX-XXXX-XXXX`

final class TaqR8bFolioTests: XCTestCase {

    private func unidos(_ bloques: [String]) -> String {
        return bloques.joined(separator: TaquillaFolio.espacioFino)
    }

    func testElFolioNuevoSeParteEnSusTresBloques() {
        XCTAssertEqual(TaquillaFolio.legible("ORD-7K2M-Q9XB-4TNA"), unidos(["ORD", "7K2M", "Q9XB", "4TNA"]))
    }

    func testElFolioNuevoSoloConLetrasSeLeeIgual() {
        XCTAssertEqual(TaquillaFolio.legible("ORD-ABCD-EFGH-IJKL"), unidos(["ORD", "ABCD", "EFGH", "IJKL"]))
    }

    func testElFolioViejoSigueIgual() {
        XCTAssertEqual(TaquillaFolio.legible("CI-ORD-0023"), unidos(["CI", "ORD", "0023"]))
    }

    func testElFolioNuevoSeLeeEnMayusculasYSeDeletreaPorBloques() {
        XCTAssertEqual(TaquillaFolio.legible("ord-7k2m-q9xb-4tna"), unidos(["ORD", "7K2M", "Q9XB", "4TNA"]))
        XCTAssertEqual(TaquillaFolio.paraVoz("ORD-7K2M-Q9XB-4TNA"), "ORD, 7K2M, Q9XB, 4TNA")
        XCTAssertEqual(TaquillaFolio.paraVoz("CI-ORD-0023"), "CI, ORD, 0023")
    }

    func testNingunBloqueDelFolioNuevoPasaDeCuatroNiSePierdeUnCaracter() {
        for folio in ["ORD-7K2M-Q9XB-4TNA", "ORD-ABCD-EFGH-IJKL", "CI-ORD-0023"] {
            let legible = TaquillaFolio.legible(folio)
            for bloque in legible.components(separatedBy: TaquillaFolio.espacioFino) {
                XCTAssertLessThanOrEqual(bloque.count, TaquillaFolio.tamanoDeBloque, "\(folio) → \(bloque)")
            }
            let sinSeparadores = legible.replacingOccurrences(of: TaquillaFolio.espacioFino, with: "")
            XCTAssertEqual(sinSeparadores, folio.replacingOccurrences(of: "-", with: ""), folio)
        }
    }
}
