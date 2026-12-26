import XCTest

@testable import BlackTicket

/// Comisiones e IVA: formas de `charge-rules.controller.ts` y las mismas reglas que prueba Android (`CobrosTest.kt`).
final class CobrosTests: XCTestCase {
    private func regla(
        _ porcentaje: Double = 0.1, fijo: Double = 0, min: Double? = nil, max: Double? = nil, escalones: [[String: Any]]? = nil,
        unidad: String = "TICKET", paga: String = "BUYER", absorbe: Bool = false, opcional: Bool = false
    ) -> [String: Any] {
        [
            "percent": porcentaje, "fixedAmount": fijo, "minAmount": min ?? NSNull(), "maxAmount": max ?? NSNull(),
            "tiers": escalones ?? NSNull(), "perUnit": unidad, "payer": paga, "absorbedByPromoter": absorbe, "beneficiary": "PLATFORM",
            "vatRate": 0.16, "refundable": true, "optional": opcional,
        ] as [String: Any]
    }

    private func leer(_ vigente: [String: Any], clave: String = "SERVICE_FEE", taquilla: [String: Any]? = nil, reglas: [[String: Any]] = []) throws
        -> ConceptosLeidos
    {
        let concepto: [String: Any] = ["concept": clave, "label": "Cargo por servicio", "effective": vigente, "taquilla": taquilla ?? NSNull()]
        let o: [String: Any] = ["concepts": [concepto], "rules": reglas]
        return Cobros.conceptos(try JSONSerialization.data(withJSONObject: o))
    }

    private func concepto(_ vigente: [String: Any], clave: String = "SERVICE_FEE") throws -> ConceptoDeCobro {
        try XCTUnwrap(try leer(vigente, clave: clave).conceptos.first)
    }

    private func guardada(_ id: String, _ nivel: String, canal: String? = nil, pago: String? = nil, encendida: Bool = true, fijo: Double = 12) -> [String: Any] {
        var r: [String: Any] = regla(0, fijo: fijo)
        r["id"] = id
        r["concept"] = "SERVICE_FEE"
        r["scope"] = nivel
        r["channel"] = canal ?? NSNull()
        r["paymentMethod"] = pago ?? NSNull()
        r["enabled"] = encendida
        return r
    }

    func testElValorSeDiceComoEnElPanel() throws {
        XCTAssertEqual(Cobros.valor(try concepto(regla(min: 15, max: 250)).vigente), "10 % · mín $15 · máx $250")
        XCTAssertEqual(Cobros.valor(try concepto(regla(0, fijo: 150, unidad: "ORDER")).vigente), "$150 por orden")
        XCTAssertEqual(Cobros.valor(try concepto(regla(0.029, fijo: 2.5)).vigente), "2.9 % + $2.50")
        let dos: [[String: Any]] = [["upTo": 500, "percent": 0.1, "fixedAmount": 0], ["upTo": NSNull(), "percent": 0.08, "fixedAmount": 0]]
        XCTAssertEqual(Cobros.valor(try concepto(regla(escalones: dos)).vigente), "2 escalones")
        XCTAssertEqual(Cobros.valor(try concepto(regla(0)).vigente), "Sin cargo")
        XCTAssertEqual(Cobros.valor(nil), "Sin cargo")
    }

    func testQuienPaga() throws {
        XCTAssertEqual(try concepto(regla()).quienPaga, "Paga el comprador")
        XCTAssertEqual(try concepto(regla(opcional: true)).quienPaga, "Paga el comprador, si lo elige")
        XCTAssertEqual(try concepto(regla(paga: "PROMOTER", absorbe: true)).quienPaga, "Lo absorbe el promotor")
        XCTAssertEqual(try concepto(regla(paga: "PROMOTER"), clave: "PROMOTER_COMMISSION").quienPaga, "Paga el promotor")
        XCTAssertEqual(try concepto(regla(paga: "PROMOTER"), clave: "RESALE_SELLER_FEE").quienPaga, "Paga quien revende")
    }

    func testLasExcepcionesPrefierenLaDeLaOrganizacion() throws {
        let l: ConceptosLeidos = try leer(
            regla(), taquilla: regla(0.05),
            reglas: [
                guardada("1", "PLATFORM", pago: "OXXO", fijo: 20), guardada("2", "ORGANIZATION", pago: "OXXO"),
                guardada("3", "ORGANIZATION", pago: "SPEI", encendida: false), guardada("4", "EVENT", pago: "CARD"),
            ])
        XCTAssertEqual(Cobros.excepciones(try XCTUnwrap(l.conceptos.first), l.reglas), ["Taquilla: 5 %", "OXXO: $12"])
    }

    func testLoQueRecibeElPromotorDescuentaComisionEIvaPeroNoElBoleto() throws {
        let boleto: [String: Any] = ["concept": "TICKET", "label": "Boleto", "amount": 500, "vat": 0]
        let o: [String: Any] = [
            "subtotal": 500, "fees": 50, "taxes": 8, "total": 558, "absorbedByPromoter": 0,
            "buyerLines": [boleto, ["concept": "SERVICE_FEE", "label": "Cargo por servicio", "amount": 50, "vat": 8] as [String: Any]],
            "promoterLines": [boleto, ["concept": "PROMOTER_COMMISSION", "label": "Comisión", "amount": 25, "vat": 4] as [String: Any]],
        ]
        let s: SimulacionDeCobro = Cobros.simulacion(try JSONSerialization.data(withJSONObject: o))
        XCTAssertEqual(s.total, 558, accuracy: 0.001)
        XCTAssertEqual(s.recibeElPromotor, 471, accuracy: 0.001)
        XCTAssertEqual(s.delComprador.count, 2)
    }

    func testElBorradorConservaLaReglaYDejarDeAbsorberRegresaElCargo() throws {
        let c: ConceptoDeCobro = try concepto(regla(0.105, min: 15, max: 250))
        let b: BorradorDeCobro = BorradorDeCobro(c.vigente)
        XCTAssertEqual(b.porcentaje, "10.5")
        XCTAssertTrue(Cobros.faltas(b).isEmpty)
        let o: [String: Any] = Cobros.cuerpo(c, b)
        XCTAssertEqual(try XCTUnwrap(o["percent"] as? Double), 0.105, accuracy: 0.00001)
        XCTAssertEqual(o["minAmount"] as? Double, 15)
        XCTAssertEqual(o["scope"] as? String, "ORGANIZATION")
        XCTAssertTrue(o["channel"] is NSNull)
        XCTAssertTrue(o["tiers"] is NSNull)
        XCTAssertTrue(JSONSerialization.isValidJSONObject(o))

        let absorbido: ConceptoDeCobro = try concepto(regla(paga: "PROMOTER", absorbe: true))
        var libre: BorradorDeCobro = BorradorDeCobro(absorbido.vigente)
        libre.loAbsorbeElPromotor = false
        XCTAssertTrue(absorbido.esDelComprador)
        XCTAssertEqual(Cobros.cuerpo(absorbido, libre)["payer"] as? String, "BUYER")
        let comision: ConceptoDeCobro = try concepto(regla(paga: "PROMOTER"), clave: "PROMOTER_COMMISSION")
        XCTAssertFalse(comision.esDelComprador)
        XCTAssertEqual(Cobros.cuerpo(comision, BorradorDeCobro(comision.vigente))["payer"] as? String, "PROMOTER")
    }

    func testLasFaltasSeDicenPorCampo() throws {
        var b: BorradorDeCobro = BorradorDeCobro(try concepto(regla()).vigente)
        b.porcentaje = "120"
        XCTAssertEqual(Array(Cobros.faltas(b).keys), ["porcentaje"])
        b.porcentaje = "10"
        b.minimo = "50"
        b.maximo = "20"
        XCTAssertEqual(Array(Cobros.faltas(b).keys), ["maximo"])
        b.minimo = ""
        b.maximo = ""
        b.forma = .escalones
        XCTAssertEqual(Array(Cobros.faltas(b).keys), ["escalones"])
        let quinientos: EscalonEscrito = EscalonEscrito(hasta: "500", porcentaje: "10", fijo: "0")
        let sinTope: EscalonEscrito = EscalonEscrito(hasta: "", porcentaje: "8", fijo: "0")
        let trescientos: EscalonEscrito = EscalonEscrito(hasta: "300", porcentaje: "8", fijo: "0")
        b.escalones = [quinientos, sinTope]
        XCTAssertTrue(Cobros.faltas(b).isEmpty)
        b.escalones = [sinTope, quinientos]
        XCTAssertNotNil(Cobros.faltas(b)["escalones"])
        b.escalones = [quinientos, trescientos]
        XCTAssertNotNil(Cobros.faltas(b)["escalones"])
    }

    func testSeCambiaLaReglaDelMismoNivelYCanal() throws {
        let l: ConceptosLeidos = try leer(
            regla(), reglas: [guardada("pago", "ORGANIZATION", pago: "OXXO"), guardada("web", "ORGANIZATION", canal: "WEB"), guardada("todas", "PLATFORM")])
        var b: BorradorDeCobro = BorradorDeCobro(l.conceptos.first?.vigente)
        XCTAssertNil(Cobros.reglaQueSeCambia("SERVICE_FEE", b, l.reglas))
        b.canal = "WEB"
        XCTAssertEqual(Cobros.reglaQueSeCambia("SERVICE_FEE", b, l.reglas)?.id, "web")
        b.canal = nil
        b.enTodaLaPlataforma = true
        XCTAssertEqual(Cobros.reglaQueSeCambia("SERVICE_FEE", b, l.reglas)?.id, "todas")
    }

    func testDeLasTasasSoloViajaLoQueCambioYLoQueElRolPuede() throws {
        let org: Data = try JSONSerialization.data(withJSONObject: ["commissionRate": "0.05", "resaleCommission": 0.08, "allowResale": true] as [String: Any])
        let t: TasasLeidas = Cobros.tasas(iva: 0.16, organizacion: org)
        var e: TasasEscritas = TasasEscritas(t)
        XCTAssertEqual(e.comision, "5")
        XCTAssertNil(Cobros.cuerpoDeIva(t, e))
        XCTAssertNil(Cobros.cuerpoDeComisiones(t, e, cambiaComisiones: true))
        e.iva = "8"
        e.comision = "6"
        e.permiteReventa = false
        XCTAssertEqual(try XCTUnwrap(Cobros.cuerpoDeIva(t, e)?["taxRate"] as? Double), 0.08, accuracy: 0.0001)
        XCTAssertEqual(Cobros.cuerpoDeComisiones(t, e, cambiaComisiones: true)?.keys.sorted(), ["allowResale", "commissionRate"])
        XCTAssertEqual(Cobros.cuerpoDeComisiones(t, e, cambiaComisiones: false)?.keys.sorted(), ["allowResale"])
        XCTAssertNil(Cobros.tasas(iva: 0.16, organizacion: nil).comision)
    }

    func testQuienVeYQuienCambia() {
        XCTAssertTrue(Cobros.puedeVer("admin"))
        XCTAssertFalse(Cobros.puedeVer("PROMOTER"))
        XCTAssertTrue(Cobros.puedeVer("FINANCE"))
        XCTAssertFalse(Cobros.puedeCambiar("FINANCE"))
        XCTAssertFalse(Cobros.puedeCambiarComisiones("ADMIN"))
        XCTAssertTrue(Cobros.puedeCambiarComisiones("SUPER_ADMIN"))
        XCTAssertEqual(Cobros.soloNumero("12,5"), "12.5")
        XCTAssertEqual(Cobros.soloNumero("1.2.3"), "1.23")
    }
}
