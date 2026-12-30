import XCTest
@testable import BlackTicket

// Pagos y liquidaciones, reventa, acceso en vivo y apartados del admin: lectura de lo que manda el API, permisos y las frases
// que se dicen. Lógica pura: no dibuja nada ni toca la red.

private func datos(_ texto: String) -> Data {
    return Data(texto.utf8)
}

final class AdminPagosOperacionTests: XCTestCase {

    // MARK: Permisos

    func testSoloQuienAdministraLiquidaYFinanzasMarcaLaReventa() {
        XCTAssertTrue(AdminOperacionPermisos.puedeLiquidar("admin"))
        XCTAssertTrue(AdminOperacionPermisos.puedeLiquidar("SUPER_ADMIN"))
        XCTAssertFalse(AdminOperacionPermisos.puedeLiquidar("FINANCE"))
        XCTAssertTrue(AdminOperacionPermisos.puedeVerLiquidaciones("FINANCE"))
        XCTAssertTrue(AdminOperacionPermisos.puedeMarcarReventa("FINANCE"))
        XCTAssertTrue(AdminOperacionPermisos.puedeVerPagos("FINANCE"))
        XCTAssertFalse(AdminOperacionPermisos.puedeVerPagos("PROMOTER"))
        XCTAssertFalse(AdminOperacionPermisos.puedeVerPagos(nil))
    }

    // MARK: Liquidaciones

    func testLeeLasLiquidacionesYSuMoneda() throws {
        let json = """
        {"payouts":[
          {"id":"p1","grossRevenue":"10000.00","commission":"1000.50","netAmount":"8999.50","currency":"MXN","currencyAmbiguous":false,
           "status":"PROCESSING","referenceId":"REF-1","periodStart":"2026-10-01T06:00:00.000Z","periodEnd":"2026-10-31T06:00:00.000Z"},
          {"id":"p2","grossRevenue":500,"commission":50,"netAmount":450,"currency":null,"currencyAmbiguous":true,"status":"pending"},
          {"grossRevenue":1,"commission":1,"netAmount":1}
        ],"currencies":["MXN","USD"]}
        """
        let lista = try AdminPagosLogica.leerLiquidaciones(datos(json))
        XCTAssertEqual(lista.count, 2, "una fila sin id no se enseña")
        XCTAssertEqual(lista[0].neto, 8999.50, accuracy: 0.001)
        XCTAssertEqual(lista[0].moneda, "MXN")
        XCTAssertTrue(lista[0].enProceso)
        XCTAssertEqual(lista[0].referencia, "REF-1")
        XCTAssertNil(lista[1].moneda, "moneda ambigua: sin símbolo")
        XCTAssertTrue(lista[1].pendiente, "el estado se normaliza a mayúsculas")
        XCTAssertTrue(lista[1].abierta)
    }

    func testElImporteLlevaSuMonedaOVaSinSimbolo() {
        XCTAssertEqual(AdminPagosLogica.importe(1234.5, moneda: "MXN"), "$1,234.50")
        XCTAssertEqual(AdminPagosLogica.importe(1234.5, moneda: "usd"), "1,234.50 USD")
        XCTAssertEqual(AdminPagosLogica.importe(1234.5, moneda: nil), "1,234.50")
        XCTAssertEqual(AdminPagosLogica.importe(15640, moneda: "MXN"), "$15,640")
    }

    func testElTotalSoloSumaUnaMoneda() {
        XCTAssertEqual(AdminPagosLogica.totalDeUnaMoneda([(valor: 100, moneda: "MXN"), (valor: 50, moneda: "mxn")]), "$150")
        XCTAssertNil(AdminPagosLogica.totalDeUnaMoneda([(valor: 100, moneda: "MXN"), (valor: 50, moneda: "USD")]))
        XCTAssertNil(AdminPagosLogica.totalDeUnaMoneda([]))
    }

    func testLaReferenciaSeLimpiaYTieneTope() {
        XCTAssertNil(AdminPagosLogica.referenciaLimpia("   "))
        XCTAssertEqual(AdminPagosLogica.referenciaLimpia("  SPEI-99  "), "SPEI-99")
        XCTAssertEqual(AdminPagosLogica.referenciaLimpia(String(repeating: "a", count: 200))?.count, 120)
    }

    func testElPeriodoSeDiceEnPalabras() {
        XCTAssertEqual(AdminPagosLogica.periodo(inicio: nil, fin: nil), "Periodo sin fechas")
        XCTAssertEqual(AdminPagosLogica.etiquetaLiquidacion("COMPLETED"), "Pagada")
        XCTAssertEqual(AdminPagosLogica.etiquetaLiquidacion("PROCESSING"), "En proceso")
    }

    // MARK: Pagos a vendedores de reventa

    func testLeePagosDeReventaEnUnArreglo() throws {
        let json = """
        [{"id":"c1","publicId":"RS-0001","sellerPayout":"850.00","fee":"150.00","currency":"MXN","payoutStatus":"PENDING",
          "sellerClabe":"••••1234","payoutReference":null,"completedAt":"2026-12-01T20:00:00.000Z","event":{"id":"e1","title":"Gran noche"}},
         {"id":"c2","publicId":"RS-0002","sellerPayout":"400","fee":"60","currency":"MXN","payoutStatus":"PAID",
          "payoutReference":"SPEI-7","payoutPaidAt":"2026-12-02T20:00:00.000Z","event":{"title":"Otro"}}]
        """
        let lista = try AdminPagosLogica.leerPagosReventa(datos(json))
        XCTAssertEqual(lista.count, 2)
        XCTAssertFalse(lista[0].pagado)
        XCTAssertEqual(lista[0].neto, 850, accuracy: 0.001)
        XCTAssertEqual(lista[0].clabe, "••••1234")
        XCTAssertEqual(lista[0].evento, "Gran noche")
        XCTAssertTrue(lista[1].pagado)
        XCTAssertEqual(lista[1].referencia, "SPEI-7")
        XCTAssertNil(lista[1].clabe)
    }

    func testElFiltroDeReventaMandaElEstadoQueElApiEntiende() {
        XCTAssertEqual(AdminFiltroPagosReventa.porPagar.estado, "PENDING")
        XCTAssertEqual(AdminFiltroPagosReventa.pagados.estado, "PAID")
        XCTAssertNil(AdminFiltroPagosReventa.todos.estado)
    }

    // MARK: Reventa de un evento

    func testElSobreprecioSeCalculaYSeAlertaPorEncimaDelUmbral() {
        XCTAssertEqual(AdminReventaLogica.sobreprecio(pedido: 600, original: 500) ?? 0, 20, accuracy: 0.001)
        XCTAssertFalse(AdminReventaLogica.enAlerta(20), "justo en el umbral no alerta")
        XCTAssertTrue(AdminReventaLogica.enAlerta(20.1))
        XCTAssertNil(AdminReventaLogica.sobreprecio(pedido: 600, original: 0))
        XCTAssertNil(AdminReventaLogica.sobreprecio(pedido: 600, original: nil))
        XCTAssertEqual(AdminReventaLogica.textoSobreprecio(25.4), "+25 %")
        XCTAssertEqual(AdminReventaLogica.textoSobreprecio(-10), "-10 %")
        XCTAssertEqual(AdminReventaLogica.textoSobreprecio(nil), "Sin dato")
    }

    func testLeeLaReventaYIgnoraLosNumerosQueNoSonNumeros() throws {
        let estadisticas = """
        {"eventId":"e1","activeListings":2,"soldListings":1,"totalVolume":1800,"avgResalePrice":900,
         "priceRange":{"min":600,"max":1200,"original":0},"markup":{"min":"NaN","max":"Infinity","avg":"NaN"}}
        """
        let anuncios = """
        [{"id":"a1","askingPrice":"1200.00","pendingOffers":2,"ticket":{"row":"C","seatNumber":"12","offer":{"name":"Platea","basePrice":"800.00"}},
          "priceComparison":{"originalPrice":800,"resalePrice":1200,"markup":"50.0"}},
         {"id":"a2","askingPrice":"600.00","pendingOffers":0,"ticket":{"offer":{"name":"General","basePrice":"600.00"}},
          "priceComparison":{"originalPrice":600,"resalePrice":600,"markup":"0.0"}}]
        """
        let reventa = try AdminReventaLogica.leer(estadisticas: datos(estadisticas), anuncios: datos(anuncios))
        XCTAssertEqual(reventa.activos, 2)
        XCTAssertEqual(reventa.vendidos, 1)
        XCTAssertEqual(reventa.volumen, 1800, accuracy: 0.001)
        XCTAssertNil(reventa.sobreprecioMedio, "NaN no es un dato")
        XCTAssertNil(reventa.sobreprecioMaximo, "Infinity tampoco")
        XCTAssertEqual(reventa.anuncios.count, 2)
        XCTAssertEqual(reventa.anuncios[0].id, "a1", "el más caro contra su original va primero")
        XCTAssertEqual(reventa.anuncios[0].lugar, "Fila C · asiento 12")
        XCTAssertTrue(reventa.anuncios[0].enAlerta)
        XCTAssertFalse(reventa.anuncios[1].enAlerta)
        XCTAssertEqual(reventa.enAlerta, 1)
    }

    // MARK: Acceso en vivo

    func testLeeElAccesoYOrdenaLasPuertas() throws {
        let json = """
        {"ticketsSold":200,"ticketsCheckedIn":50,"ticketsNoShow":150,"noShowRate":75,
         "trafficByAccessPoint":{"dimension":"zone","total":50,"rows":[
           {"key":"vip","label":"VIP","value":10,"percentOfTotal":20},
           {"key":"gen","label":"General","value":40,"percentOfTotal":80}]}}
        """
        let acceso = try AdminAccesoLogica.leer(datos(json))
        XCTAssertEqual(acceso.entraron, 50)
        XCTAssertEqual(acceso.vendidos, 200)
        XCTAssertEqual(acceso.sinEntrar, 150)
        XCTAssertEqual(acceso.avance, 0.25, accuracy: 0.0001)
        XCTAssertEqual(acceso.puntos.first?.nombre, "General", "la puerta con más entradas va primero")
        XCTAssertEqual(AdminAccesoLogica.resumen(acceso), "Ha entrado el 25 % de lo vendido.")
    }

    func testElAccesoSinBoletosOSinEntradasLoDiceConPalabras() throws {
        let vacio = try AdminAccesoLogica.leer(datos("{\"ticketsSold\":0,\"ticketsCheckedIn\":0}"))
        XCTAssertEqual(AdminAccesoLogica.resumen(vacio), "Todavía no hay boletos vendidos.")
        XCTAssertEqual(vacio.avance, 0)
        let sinEntrar = try AdminAccesoLogica.leer(datos("{\"ticketsSold\":10,\"ticketsCheckedIn\":0}"))
        XCTAssertEqual(AdminAccesoLogica.resumen(sinEntrar), "Aún no entra nadie.")
        XCTAssertEqual(sinEntrar.sinEntrar, 10, "sin `ticketsNoShow` se calcula con lo vendido")
    }

    func testLaConsultaDeAccesoPideLasUltimas48HorasDelEvento() {
        let ahora = Date(timeIntervalSince1970: 1_800_000_000)
        let consulta = AdminAccesoLogica.consulta(eventoId: "e-9", ahora: ahora)
        XCTAssertEqual(consulta["eventId"] ?? nil, "e-9")
        XCTAssertNotNil(consulta["from"] ?? nil)
        XCTAssertNotNil(consulta["to"] ?? nil)
    }

    // MARK: Apartados y cortesías

    func testLeeLosApartadosYSoloEnseñaLasZonasQueTienen() throws {
        let json = """
        {"summary":{"totalCapacity":1000,"available":600,"held":30,"sold":350,"blocked":20,"activeHolds":12},
         "byZone":[
           {"eventId":"e1","zone":"VIP","tierName":"VIP","totalQuantity":100,"soldQuantity":40,"holdQuantity":10,"remainingQuantity":50},
           {"eventId":"e1","zone":"GEN","tierName":"General","totalQuantity":900,"soldQuantity":310,"holdQuantity":0,"remainingQuantity":590},
           {"eventId":"e2","zone":"OTRO","tierName":"Otro","totalQuantity":10,"soldQuantity":0,"holdQuantity":5,"remainingQuantity":5}]}
        """
        let r = try AdminApartadosLogica.leer(inventario: datos(json), eventoId: "e1", cortesias: nil)
        XCTAssertEqual(r.capacidad, 1000)
        XCTAssertEqual(r.vendidos, 350)
        XCTAssertEqual(r.apartados, 30)
        XCTAssertEqual(r.bloqueados, 20)
        XCTAssertEqual(r.disponibles, 600)
        XCTAssertEqual(r.zonas.count, 1, "solo la zona de este evento que tiene apartados")
        XCTAssertEqual(r.zonas.first?.zona, "VIP")
        XCTAssertNil(r.cortesias, "sin permiso de órdenes no hay lista de cortesías")
        XCTAssertEqual(AdminApartadosLogica.boletos(1), "1 boleto")
        XCTAssertEqual(AdminApartadosLogica.boletos(3), "3 boletos")
    }
}
