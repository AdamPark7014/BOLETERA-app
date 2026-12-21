import XCTest

@testable import BlackTicket

// Pagar sin cobrar dos veces (paridad con web, commits 4b78ad57 y 401d84d8): un solo candado para todos los toques, la misma llave de
// idempotencia en el mismo intento (Pagar y volver a Pagar tras un fallo) y otra llave cuando cambia lo que se cobra (método, meses
// o cupón). Contra el API inventado (`ProtocoloFalso`): no sale ninguna petición real ni se cobra nada.

private let cotizacionDePrueba = #"{"subtotal":9000,"fees":0,"taxes":0,"total":8500,"discount":500,"lines":[]}"#
private let ordenDePrueba = #"{"publicId":"ord_1","accessToken":"tok","totalAmount":"8500","paymentAction":{"reference":"1234567890"}}"#
private let rechazoDePrueba = #"{"statusCode":400,"message":"Tarjeta rechazada"}"#

@MainActor
final class PagoCandadoTests: XCTestCase {

    /// El almacén de la app de prueba (para sembrar la sesión con la que «se apartaron» los lugares).
    private var almacenDePrueba = AlmacenMemoria()

    private func crearApi() -> ApiComprador {
        ProtocoloFalso.reiniciar()
        almacenDePrueba = AlmacenMemoria()
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [ProtocoloFalso.self]
        let cliente = ApiClient(
            base: URL(string: "https://api.prueba.test/api/v1")!, caja: CajaDeToken(), sesion: URLSession(configuration: config)
        )
        return ApiComprador(api: cliente, almacen: almacenDePrueba)
    }

    private func apartado(holdIds: [String] = ["h1", "h2"]) -> CompraApartado {
        let zona = Oferta(
            id: "of_p", name: "Platea", zone: nil, basePrice: 4500, allInPrice: 4500, remainingQuantity: nil,
            isAvailable: true, minAge: nil, buyerTypePrices: []
        )
        let evento = EventoCatalogo(
            id: "ev_p", slug: "slug-p", title: "Evento P", startsAt: "2099-03-14T02:00:00.000Z",
            venueName: "Foro Sol", city: "Ciudad de México", image: nil, minPriceAllIn: 4500, currency: "MXN",
            offers: [zona], venueAddress: nil, ageSummary: nil, eventMinAge: nil, supportWhatsapp: nil,
            boxOfficeHours: nil, artists: [], buyerTypes: [], category: "MUSIC", genre: nil, salesStartAt: nil, allowResale: true
        )
        return CompraApartado(
            evento: evento, oferta: zona, cantidad: 2, holdIds: holdIds, expiresAt: "2099-01-01T00:00:00.000Z",
            etiquetasLugares: [], config: ConfigPago.respaldo
        )
    }

    /// El servidor inventado: la cotización siempre sale (9,000 menos 500 = 8,500, sobre el mínimo de meses sin intereses) y la
    /// orden sale con lo que diga `orden`.
    private func responder(orden: @escaping () -> (codigo: Int, cuerpo: String)) {
        ProtocoloFalso.respuesta = { (peticion: URLRequest) -> (codigo: Int, cuerpo: String) in
            let ruta: String = peticion.url?.path ?? ""
            if ruta.hasSuffix("/pricing/calculate-cart") { return (200, cotizacionDePrueba) }
            if ruta.hasSuffix("/orders"), peticion.httpMethod == "POST" { return orden() }
            return (404, "{}")
        }
    }

    /// Un pago con datos completos y el total del servidor ya a la vista.
    private func modeloListo(api: ApiComprador, holdIds: [String] = ["h1", "h2"]) async -> CheckoutModelo {
        let modelo = CheckoutModelo(apartado: apartado(holdIds: holdIds))
        modelo.nombre = "Ana Pérez"
        modelo.correo = "ana@correo.com"
        await modelo.cotizar(api: api)
        return modelo
    }

    private func pedidosDeOrden() -> [URLRequest] {
        ProtocoloFalso.peticiones.filter { (p: URLRequest) -> Bool in
            p.httpMethod == "POST" && (p.url?.path ?? "").hasSuffix("/orders")
        }
    }

    private func ultimoCuerpo() -> [String: Any] {
        guard let datos = ProtocoloFalso.cuerpos.last,
              let objeto = try? JSONSerialization.jsonObject(with: datos) as? [String: Any] else { return [:] }
        return objeto
    }

    private func cuerposDeCotizacion() -> [[String: Any]] {
        var lista: [[String: Any]] = []
        for (i, p) in ProtocoloFalso.peticiones.enumerated() where (p.url?.path ?? "").hasSuffix("/pricing/calculate-cart") {
            if i < ProtocoloFalso.cuerpos.count,
               let objeto = try? JSONSerialization.jsonObject(with: ProtocoloFalso.cuerpos[i]) as? [String: Any] {
                lista.append(objeto)
            }
        }
        return lista
    }

    /// Los cuerpos (ya leídos) de las peticiones que crean la orden, en orden.
    private func cuerposDeOrden() -> [[String: Any]] {
        var lista: [[String: Any]] = []
        for (i, p) in ProtocoloFalso.peticiones.enumerated()
        where p.httpMethod == "POST" && (p.url?.path ?? "").hasSuffix("/orders") {
            if i < ProtocoloFalso.cuerpos.count,
               let objeto = try? JSONSerialization.jsonObject(with: ProtocoloFalso.cuerpos[i]) as? [String: Any] {
                lista.append(objeto)
            }
        }
        return lista
    }

    private func llaves() -> [String] {
        pedidosDeOrden().compactMap { (p: URLRequest) -> String? in p.value(forHTTPHeaderField: "Idempotency-Key") }
    }

    func testElModeloDePruebaPuedePagarConElTotalDelServidor() async {
        let api = crearApi()
        responder(orden: { (200, ordenDePrueba) })
        let modelo = await modeloListo(api: api)
        XCTAssertEqual(modelo.total, 8500)
        XCTAssertTrue(modelo.puedePagar)
    }

    // MARK: Un solo candado

    func testCincoToquesAlMismoTiempoCreanUnaSolaOrden() async {
        let api = crearApi()
        responder(orden: { (200, ordenDePrueba) })
        let modelo = await modeloListo(api: api)

        let tareas: [Task<Bool, Never>] = (0..<5).map { _ in Task { await modelo.pagar(api: api) } }
        var resultados: [Bool] = []
        for tarea in tareas { resultados.append(await tarea.value) }

        XCTAssertEqual(resultados.filter { $0 }.count, 1, "Solo un toque llega a cobrar")
        XCTAssertEqual(pedidosDeOrden().count, 1, "Una sola orden en el servidor")
        XCTAssertEqual(modelo.fase, .referencia)
        XCTAssertFalse(modelo.procesando)
    }

    func testConLaOrdenCreadaOtroToqueNoCreaOtraAunqueElBotonSeHayaSoltado() async {
        let api = crearApi()
        responder(orden: { (200, ordenDePrueba) })
        let modelo = await modeloListo(api: api)
        let primero: Bool = await modelo.pagar(api: api)
        XCTAssertTrue(primero)
        // El cobro terminó (`procesando` ya es falso) pero la pantalla ya no es la de editar: el toque que llega tarde no cobra.
        XCTAssertFalse(modelo.procesando)
        XCTAssertFalse(modelo.puedePagar)
        let tarde: Bool = await modelo.pagar(api: api)
        XCTAssertFalse(tarde)
        XCTAssertEqual(pedidosDeOrden().count, 1)
    }

    func testMientrasCobraElBotonDiceProcesandoYNoSePuedePagar() async {
        let api = crearApi()
        responder(orden: { (200, ordenDePrueba) })
        let modelo = await modeloListo(api: api)
        let tarea: Task<Bool, Never> = Task { await modelo.pagar(api: api) }
        // El candado se pone antes de la primera espera: ya está puesto cuando `pagar` suspende.
        await Task.yield()
        if modelo.fase == .editando {
            XCTAssertTrue(modelo.procesando)
            XCTAssertEqual(modelo.bloqueo, .procesando)
            XCTAssertFalse(modelo.puedePagar)
        }
        _ = await tarea.value
        XCTAssertEqual(pedidosDeOrden().count, 1)
    }

    // MARK: La misma llave en el mismo intento

    func testPagarDeNuevoTrasUnFalloMandaLaMismaLlave() async {
        let api = crearApi()
        var respuestas: [(codigo: Int, cuerpo: String)] = [(400, rechazoDePrueba), (200, ordenDePrueba)]
        responder(orden: { respuestas.isEmpty ? (200, ordenDePrueba) : respuestas.removeFirst() })
        let modelo = await modeloListo(api: api)

        let primero: Bool = await modelo.pagar(api: api)
        XCTAssertFalse(primero)
        XCTAssertNotNil(modelo.errorPago)
        XCTAssertEqual(modelo.fase, .editando, "Tras un fallo se puede volver a intentar")
        XCTAssertTrue(modelo.puedePagar)

        let segundo: Bool = await modelo.pagar(api: api)
        XCTAssertTrue(segundo)

        let usadas: [String] = llaves()
        XCTAssertEqual(usadas.count, 2)
        XCTAssertEqual(usadas.first, usadas.last, "El mismo intento lleva la misma llave: el servidor no cobra dos veces")
        XCTAssertTrue(usadas.first?.hasPrefix("ord-") ?? false)
    }

    func testAbrirYCerrarLaHojaDelBancoOLaReferenciaNoSueltaLaLlave() async {
        let api = crearApi()
        responder(orden: { (200, ordenDePrueba) })
        let modelo = await modeloListo(api: api)
        _ = await modelo.pagar(api: api)
        XCTAssertEqual(modelo.fase, .referencia)
        // Mientras la pantalla de pago siga abierta no hay otro cobro con otra llave: ni con toques de más ni al volver.
        _ = await modelo.pagar(api: api)
        _ = await modelo.pagar(api: api)
        XCTAssertEqual(llaves().count, 1)
    }

    // MARK: Lugares que ya están en otra compra

    func testLugaresEnOtraCompraSeDicenComoLosDiceElServidorYNoDejanElBotonTrabado() async {
        let api = crearApi()
        let mensaje = "Esos lugares ya están en otra compra en curso. Elige otros lugares para continuar."
        responder(orden: {
            (409, #"{"statusCode":409,"code":"HOLDS_IN_ANOTHER_ORDER","message":"\#(mensaje)"}"#)
        })
        let modelo = await modeloListo(api: api)
        let ok: Bool = await modelo.pagar(api: api)
        XCTAssertFalse(ok)
        XCTAssertEqual(modelo.errorPago, mensaje, "Se dice lo que dice el servidor, en español, sin esconderlo")
        XCTAssertEqual(modelo.fase, .editando)
        XCTAssertFalse(modelo.procesando)
        XCTAssertTrue(modelo.vencido, "Sin `resume` no se puede pagar aquí: la barra manda a elegir otros lugares")
        XCTAssertEqual(pedidosDeOrden().count, 1, "No se cobra ni se reintenta solo")
    }

    func testUnaOrdenPropiaEnCursoSeRetomaConSusDatosDePago() async {
        let api = crearApi()
        responder(orden: {
            (409, #"{"statusCode":409,"code":"HOLDS_IN_ANOTHER_ORDER","message":"Esos lugares ya están en otra compra en curso. Elige otros lugares para continuar.","resume":{"publicId":"ord_9","status":"PENDING_PAYMENT","expiresAt":"2099-01-01T00:00:00.000Z","accessToken":"tok9","deviceToken":"dev9","paymentAction":{"reference":"1234567890"}}}"#)
        })
        let modelo = await modeloListo(api: api)
        let ok: Bool = await modelo.pagar(api: api)
        XCTAssertTrue(ok, "Es SU orden: se sigue con ella, no se muestra un error")
        XCTAssertEqual(modelo.orden?.publicId, "ord_9")
        XCTAssertEqual(modelo.orden?.accessToken, "tok9")
        XCTAssertEqual(modelo.fase, .referencia, "Con la referencia ya entregada se muestra, igual que al crearla")
        XCTAssertEqual(modelo.avisoPago, CompraTextos.compraRetomada)
        XCTAssertNil(modelo.errorPago)
        XCTAssertFalse(modelo.procesando)
        XCTAssertFalse(modelo.vencido)
        // El candado se queda puesto: ya hay orden, otro toque no crea otra.
        let otra: Bool = await modelo.pagar(api: api)
        XCTAssertFalse(otra)
        XCTAssertEqual(pedidosDeOrden().count, 1)
    }

    // MARK: El total cambió

    func testLaOrdenMandaElTotalQueSeVioYLaPruebaDeLaSesionDeApartado() async {
        let api = crearApi()
        AlmacenCompra(almacen: almacenDePrueba).guardarSesionInvitado(id: "sesion-firmada-1", venceEn: "2099-01-01T00:00:00.000Z")
        responder(orden: { (200, ordenDePrueba) })
        let modelo = await modeloListo(api: api)
        let ok: Bool = await modelo.pagar(api: api)
        XCTAssertTrue(ok)
        let cuerpo = cuerposDeOrden().last ?? [:]
        XCTAssertEqual((cuerpo["expectedTotal"] as? NSNumber)?.doubleValue, 8500, "El total que se vio en pantalla")
        let cabecera: String? = pedidosDeOrden().last?.value(forHTTPHeaderField: "x-session-id")
        XCTAssertEqual(cabecera, "sesion-firmada-1")
    }

    func testSiElTotalCambiaSeAvisaConLasPalabrasDelServidorYElSiguientePagarLoConfirma() async {
        let api = crearApi()
        let mensaje = "El total cambió de $8,500.00 a $8,900.00. Confírmalo para continuar."
        var respuestas: [(codigo: Int, cuerpo: String)] = [
            (409, #"{"statusCode":409,"code":"ORDER_TOTAL_CHANGED","message":"\#(mensaje)","expectedTotal":8500,"total":"8900.00","currency":"MXN"}"#),
        ]
        responder(orden: {
            if respuestas.isEmpty { return (200, ordenDePrueba) }
            return respuestas.removeFirst()
        })
        let modelo = await modeloListo(api: api)
        let primero: Bool = await modelo.pagar(api: api)
        XCTAssertFalse(primero)
        XCTAssertEqual(modelo.errorPago, mensaje)
        XCTAssertEqual(modelo.fase, .editando)
        XCTAssertFalse(modelo.vencido, "Aquí sí se puede seguir: se confirma el total nuevo")
        XCTAssertFalse(modelo.procesando)
        XCTAssertEqual(pedidosDeOrden().count, 1, "No se creó ninguna orden")
        XCTAssertTrue(modelo.puedePagar, "Con el total ya vuelto a pedir se puede confirmar")

        let segundo: Bool = await modelo.pagar(api: api)
        XCTAssertTrue(segundo)
        let cuerpos = cuerposDeOrden()
        XCTAssertEqual(cuerpos.count, 2)
        XCTAssertEqual((cuerpos.first?["expectedTotal"] as? NSNumber)?.doubleValue, 8500)
        XCTAssertEqual((cuerpos.last?["expectedTotal"] as? NSNumber)?.doubleValue, 8900, "Confirmar es mandar el total nuevo")
        let usadas = llaves()
        XCTAssertEqual(usadas.count, 2)
        XCTAssertNotEqual(usadas.first, usadas.last, "El intento que terminó en 409 no se repite con la misma llave")
    }

    // MARK: Compra anterior en proceso (ORDER_ACCESS_BUSY que no cede)

    func testConAccesoOcupadoQueNoCedeNoSePromueteQueNoSeCobroYSeRevisaConLaMismaLlave() async {
        let api = crearApi()
        var llamadas = 0
        responder(orden: {
            llamadas += 1
            if llamadas <= 3 {
                return (409, #"{"statusCode":409,"code":"ORDER_ACCESS_BUSY","message":"No se pudo renovar el enlace de la orden; intenta de nuevo."}"#)
            }
            return (200, ordenDePrueba)
        })
        let modelo = await modeloListo(api: api)
        let primero: Bool = await modelo.pagar(api: api)
        XCTAssertFalse(primero)
        XCTAssertEqual(pedidosDeOrden().count, 3, "El intento y dos reintentos, todos con la misma llave")
        XCTAssertEqual(Set(llaves()).count, 1)
        XCTAssertEqual(modelo.compraEnProceso, CompraEnProceso(publicId: nil))
        XCTAssertNil(modelo.errorPago, "El texto del servidor («intenta de nuevo») no se enseña: el aviso es el fijo")
        XCTAssertFalse(modelo.vencido, "Los lugares no se sueltan ni el apartado se da por vencido")
        XCTAssertEqual(modelo.fase, .editando)
        XCTAssertFalse(modelo.procesando)
        XCTAssertTrue(modelo.puedePagar, "«Revisar otra vez» puede repetir el pago")

        // «Revisar otra vez» es pagar de nuevo con la MISMA llave: si el intento anterior cobró, el servidor devuelve esa orden.
        let segundo: Bool = await modelo.pagar(api: api)
        XCTAssertTrue(segundo)
        XCTAssertNil(modelo.compraEnProceso)
        XCTAssertEqual(Set(llaves()).count, 1, "Misma llave en los cuatro pedidos")
    }

    func testElAvisoDeCompraEnProcesoTieneTextoYDestinosExactos() {
        func error409(_ cuerpo: String, codigo: Int = 409) -> ApiError { ApiError.desde(codigo: codigo, cuerpo: Data(cuerpo.utf8)) }
        XCTAssertEqual(CompraEnProceso.mensaje, "Tu compra anterior sigue en proceso. Revisa Mis boletos antes de volver a pagar.")
        XCTAssertEqual(CompraEnProceso.irAMisBoletos, "Ir a Mis boletos")
        XCTAssertEqual(CompraEnProceso.verMiCompra, "Ver mi compra")
        XCTAssertEqual(CompraEnProceso.revisarOtraVez, "Revisar otra vez")
        for frase in ["no se cobr", "ningún cargo", "no te cobr", "no hubo cobro"] {
            XCTAssertFalse(CompraEnProceso.mensaje.lowercased().contains(frase), "No se afirma nada del cobro: \(frase)")
        }

        let sinOrden = CompraOrden409.compraEnProceso(error409(#"{"statusCode":409,"code":"ORDER_ACCESS_BUSY","message":"x"}"#))
        XCTAssertEqual(sinOrden?.destino, .misBoletos)
        XCTAssertEqual(sinOrden?.tituloPrincipal, "Ir a Mis boletos")

        let conOrden = CompraOrden409.compraEnProceso(error409(
            #"{"code":"ORDER_ACCESS_BUSY","resume":{"publicId":"ord_9","status":"PENDING","accessToken":"t","totalAmount":"500.00","currency":"MXN"}}"#
        ))
        XCTAssertEqual(conOrden?.destino, .compra("ord_9"))
        XCTAssertEqual(conOrden?.tituloPrincipal, "Ver mi compra")

        XCTAssertEqual(
            CompraOrden409.compraEnProceso(error409(#"{"code":"ORDER_ACCESS_BUSY","resume":{"status":"PENDING"}}"#))?.destino, .misBoletos,
            "Un `resume` sin folio no lleva a ninguna orden"
        )
        XCTAssertEqual(
            CompraOrden409.compraEnProceso(error409(#"{"code":"ORDER_ACCESS_BUSY","resume":{"publicId":"  "}}"#))?.destino, .misBoletos
        )
        XCTAssertNil(CompraOrden409.compraEnProceso(error409(#"{"code":"HOLDS_IN_ANOTHER_ORDER"}"#)))
        XCTAssertNil(CompraOrden409.compraEnProceso(error409(#"{"code":"ORDER_TOTAL_CHANGED","total":540}"#)))
        XCTAssertNil(CompraOrden409.compraEnProceso(error409(#"{"code":"ORDER_ACCESS_BUSY"}"#, codigo: 500)))
        XCTAssertNil(CompraOrden409.compraEnProceso(CancellationError()))
    }

    func testNoSeDiceQueNoSeCobroSiElServidorNoLoConfirma() {
        // Compra: «Vencida» sale del reloj del teléfono sobre una orden por pagar; solo el pago rechazado (FAILED) lo confirma.
        XCTAssertFalse(Compra.avisoDeTiempoAgotado(estado: .vencida).contains("No te cobramos nada"))
        XCTAssertTrue(Compra.avisoDeTiempoAgotado(estado: .fallida).contains("No te cobramos nada"))
        XCTAssertTrue(Compra.avisoDeTiempoAgotado(estado: .vencida).hasPrefix("Se acabó el tiempo para pagar y tus lugares se liberaron."))
        // Reventa: FAILED y CANCELLED sí; EXPIRED o un estado desconocido mandan a revisar Mis boletos.
        let seguro = "El pago no se completó. No se cobró nada. Puedes intentarlo de nuevo."
        XCTAssertEqual(CompradorBoletosLogica.mensajePagoFallido(estadoDelServidor: "FAILED"), seguro)
        XCTAssertEqual(CompradorBoletosLogica.mensajePagoFallido(estadoDelServidor: "cancelled"), seguro)
        for incierto in ["EXPIRED", "PENDING", "algo nuevo", ""] {
            let texto: String = CompradorBoletosLogica.mensajePagoFallido(estadoDelServidor: incierto)
            XCTAssertEqual(texto, "El pago no se completó. Revisa Mis boletos antes de volver a pagar.", incierto)
            XCTAssertFalse(texto.lowercased().contains("no se cobr"))
        }
    }

    // MARK: Una compra idéntica después es otra orden

    func testUnaSegundaCompraIdenticaConOtrosApartadosCreaOtraOrden() async {
        let api = crearApi()
        responder(orden: { (200, ordenDePrueba) })
        let primera = await modeloListo(api: api, holdIds: ["h1", "h2"])
        let a: Bool = await primera.pagar(api: api)
        XCTAssertTrue(a)
        // Misma zona general, misma persona, mismo método, mismos boletos; el servidor apartó otros lugares.
        let segunda = await modeloListo(api: api, holdIds: ["h7", "h8"])
        let b: Bool = await segunda.pagar(api: api)
        XCTAssertTrue(b)
        let usadas: [String] = llaves()
        XCTAssertEqual(usadas.count, 2, "Dos órdenes, no una repetida")
        XCTAssertNotEqual(usadas.first, usadas.last, "La segunda compra no repite la llave de la primera")
        XCTAssertEqual(pedidosDeOrden().count, 2)
    }

    func testLaHuellaDeLaOrdenLlevaLosIdsDeLosApartadosNoSoloLaZona() {
        let tipos: [LineaTipoComprador] = []
        let a = CompraLlaveIntento.calcularHuella(
            holdIds: ["h1", "h2"], metodo: "CARD", mensualidades: nil, tipos: tipos, nombre: "Ana", correo: "ana@x.com", celular: ""
        )
        let b = CompraLlaveIntento.calcularHuella(
            holdIds: ["h7", "h8"], metodo: "CARD", mensualidades: nil, tipos: tipos, nombre: "Ana", correo: "ana@x.com", celular: ""
        )
        XCTAssertNotEqual(a, b)
    }

    // MARK: Otra llave cuando cambia lo que se cobra

    func testOtroMetodoOtrosMesesOOtroCuponDanOtraLlave() async {
        let api = crearApi()
        responder(orden: { (400, rechazoDePrueba) })
        let modelo = await modeloListo(api: api)

        _ = await modelo.pagar(api: api)
        _ = await modelo.pagar(api: api)
        let tarjeta: [String] = llaves()
        XCTAssertEqual(tarjeta.count, 2)
        XCTAssertEqual(tarjeta[0], tarjeta[1], "Reintentar el mismo cobro: la misma llave")

        modelo.metodo = "SPEI"
        XCTAssertFalse(modelo.puedePagar, "Con otra forma de pago el total anterior ya no vale: hay que pedirlo de nuevo")
        await modelo.cotizar(api: api)
        _ = await modelo.pagar(api: api)
        let conSpei: String? = llaves().last
        XCTAssertNotEqual(conSpei, tarjeta[0], "Otro método es otro cobro")

        modelo.metodo = "CARD"
        modelo.mensualidades = 6
        await modelo.cotizar(api: api)
        _ = await modelo.pagar(api: api)
        let conMeses: String? = llaves().last
        XCTAssertNotEqual(conMeses, tarjeta[0], "Otros meses son otro cobro")
        XCTAssertNotEqual(conMeses, conSpei)
        XCTAssertEqual(ultimoCuerpo()["installments"] as? Int, 6)

        modelo.aplicarCodigo("VERANO")
        await modelo.cotizar(api: api)
        XCTAssertTrue(modelo.puedePagar, "Con el cupón ya hay total del servidor")
        _ = await modelo.pagar(api: api)
        let conCupon: String? = llaves().last
        XCTAssertNotEqual(conCupon, conMeses, "Otro cupón es otro cobro")
        XCTAssertEqual(Set(llaves()).count, 4, "Tarjeta, SPEI, meses y cupón: cuatro cobros distintos")
    }

    // MARK: Un fallo del servidor (también el que deja una app que vuelve de segundo plano)

    func testTrasUnFalloDeRedOUnServidorCaidoElCandadoSeSueltaYLaLlaveSigue() async {
        let api = crearApi()
        var respuestas: [(codigo: Int, cuerpo: String)] = [(500, "{}"), (500, "{}"), (200, ordenDePrueba)]
        responder(orden: {
            if respuestas.isEmpty { return (200, ordenDePrueba) }
            return respuestas.removeFirst()
        })
        let modelo = await modeloListo(api: api)
        let a: Bool = await modelo.pagar(api: api)
        XCTAssertFalse(a)
        XCTAssertFalse(modelo.procesando, "Con el fallo el botón vuelve a estar disponible")
        XCTAssertTrue(modelo.puedePagar)
        let b: Bool = await modelo.pagar(api: api)
        XCTAssertFalse(b)
        let c: Bool = await modelo.pagar(api: api)
        XCTAssertTrue(c)
        let usadas: [String] = llaves()
        XCTAssertEqual(usadas.count, 3)
        XCTAssertEqual(Set(usadas).count, 1, "Tres intentos del mismo cobro, una sola llave")
    }

    func testVolverAUnaFormaDePagoAnteriorUsaSuMismaLlave() async {
        let api = crearApi()
        responder(orden: { (400, rechazoDePrueba) })
        let modelo = await modeloListo(api: api)
        _ = await modelo.pagar(api: api)
        let tarjeta: String? = llaves().last

        modelo.metodo = "SPEI"
        await modelo.cotizar(api: api)
        _ = await modelo.pagar(api: api)
        XCTAssertNotEqual(llaves().last, tarjeta)

        // La primera respuesta pudo perderse aunque la orden sí llegó al servidor: volver a «tarjeta» es el mismo cobro.
        modelo.metodo = "CARD"
        await modelo.cotizar(api: api)
        _ = await modelo.pagar(api: api)
        XCTAssertEqual(llaves().last, tarjeta)
    }

    // MARK: La cotización sigue a lo que se cobra

    func testLaCotizacionMandaLaFormaDePagoYLosMeses() async {
        let api = crearApi()
        responder(orden: { (200, ordenDePrueba) })
        let modelo = await modeloListo(api: api)
        var cuerpos = cuerposDeCotizacion()
        XCTAssertEqual(cuerpos.last?["paymentMethod"] as? String, "CARD")
        XCTAssertNil(cuerpos.last?["installments"], "Sin meses no se manda installments")

        modelo.mensualidades = 6
        XCTAssertFalse(modelo.hayTotal, "Con otros meses el total anterior no es el de lo que se va a cobrar")
        await modelo.cotizar(api: api)
        cuerpos = cuerposDeCotizacion()
        XCTAssertEqual(cuerpos.last?["installments"] as? Int, 6)
        XCTAssertTrue(modelo.hayTotal)

        modelo.metodo = "OXXO"
        modelo.mensualidades = 1
        XCTAssertFalse(modelo.hayTotal)
        await modelo.cotizar(api: api)
        cuerpos = cuerposDeCotizacion()
        XCTAssertEqual(cuerpos.last?["paymentMethod"] as? String, "OXXO")
        XCTAssertNil(cuerpos.last?["installments"])
        XCTAssertEqual(cuerpos.count, 3)
    }

    func testElIdDeLaCotizacionCambiaConElMetodoYLosMeses() async {
        let api = crearApi()
        responder(orden: { (200, ordenDePrueba) })
        let modelo = await modeloListo(api: api)
        let inicial: String = modelo.idDeCotizacion
        modelo.metodo = "SPEI"
        XCTAssertNotEqual(modelo.idDeCotizacion, inicial)
        modelo.metodo = "CARD"
        XCTAssertEqual(modelo.idDeCotizacion, inicial)
        modelo.mensualidades = 3
        XCTAssertNotEqual(modelo.idDeCotizacion, inicial)
        XCTAssertEqual(modelo.claveCotizacion, "", "La clave de tipos y cupón no cambia por el método")
    }
}

// MARK: Piezas puras

final class CandadoYLlavesLogicaTests: XCTestCase {

    private func error409(_ cuerpo: String, codigo: Int = 409) -> ApiError {
        ApiError.desde(codigo: codigo, cuerpo: Data(cuerpo.utf8))
    }

    func testElTotalCambiadoSeLeePorElCodigoConNumeroOTexto() {
        let numero = error409(#"{"statusCode":409,"code":"ORDER_TOTAL_CHANGED","message":"x","expectedTotal":500,"total":540,"currency":"MXN"}"#)
        XCTAssertEqual(CompraOrden409.totalCambiado(numero), CompraOrden409.TotalCambiado(esperado: 500, nuevo: 540))
        let texto = error409(#"{"code":"ORDER_TOTAL_CHANGED","expectedTotal":"500.00","total":"540.50"}"#)
        XCTAssertEqual(CompraOrden409.totalCambiado(texto), CompraOrden409.TotalCambiado(esperado: 500, nuevo: 540.5))
        XCTAssertNil(CompraOrden409.totalCambiado(error409(#"{"code":"ORDER_TOTAL_CHANGED"}"#)), "Sin el total nuevo no hay qué confirmar")
        XCTAssertNil(CompraOrden409.totalCambiado(error409(#"{"code":"OTRA_COSA","total":540}"#)), "Se decide por el código, no por el texto")
        XCTAssertNil(CompraOrden409.totalCambiado(error409(#"{"code":"ORDER_TOTAL_CHANGED","total":540}"#, codigo: 400)))
    }

    func testLosLugaresEnOtraOrdenSeConocenPorElCodigoYLaReanudacionSoloSiVieneResume() {
        let ajena = error409(#"{"statusCode":409,"code":"HOLDS_IN_ANOTHER_ORDER","message":"Esos lugares ya están en otra compra en curso."}"#)
        XCTAssertTrue(CompraOrden409.esLugaresEnOtraOrden(ajena))
        XCTAssertNil(CompraOrden409.ordenEnCurso(ajena), "Sin `resume` no hay nada de la orden ajena")
        let propia = error409(#"{"code":"HOLDS_IN_ANOTHER_ORDER","resume":{"publicId":"ord_7","status":"PENDING_PAYMENT","accessToken":"t","deviceToken":"d"}}"#)
        XCTAssertTrue(CompraOrden409.esLugaresEnOtraOrden(propia))
        XCTAssertEqual(CompraOrden409.ordenEnCurso(propia)?.publicId, "ord_7")
        XCTAssertEqual(CompraOrden409.ordenEnCurso(propia)?.accessToken, "t")
        XCTAssertFalse(CompraOrden409.esLugaresEnOtraOrden(error409(#"{"message":"Conflict"}"#)))
        XCTAssertFalse(CompraOrden409.esLugaresEnOtraOrden(CancellationError()))
    }

    func testElAccesoOcupadoSeReintentaConLaMismaLlaveYLoDemasNo() async throws {
        let ocupado = error409(#"{"statusCode":409,"code":"ORDER_ACCESS_BUSY","message":"No se pudo renovar el enlace de la orden; intenta de nuevo."}"#)
        XCTAssertTrue(CompraOrden409.esAccesoOcupado(ocupado))
        XCTAssertFalse(CompraOrden409.esAccesoOcupado(error409(#"{"code":"ORDER_TOTAL_CHANGED","total":540}"#)))
        XCTAssertFalse(CompraOrden409.esAccesoOcupado(error409(#"{"code":"ORDER_ACCESS_BUSY"}"#, codigo: 500)))
        XCTAssertFalse(CompraOrden409.esAccesoOcupado(CancellationError()))

        // Dos «ocupado» y a la tercera sale: la orden se crea una sola vez.
        var llamadas = 0
        let valor: String = try await CompraOrden409.conReintentoSiOcupado(esperaNs: 1) {
            llamadas += 1
            if llamadas < 3 { throw ocupado }
            return "orden"
        }
        XCTAssertEqual(valor, "orden")
        XCTAssertEqual(llamadas, 3)

        // Si sigue ocupado después del último reintento, el error sale para mostrarse.
        var seguidas = 0
        do {
            let _: Int = try await CompraOrden409.conReintentoSiOcupado(esperaNs: 1) {
                seguidas += 1
                throw ocupado
            }
            XCTFail("Debió salir el error")
        } catch {
            XCTAssertTrue(CompraOrden409.esAccesoOcupado(error))
        }
        XCTAssertEqual(seguidas, 3, "El intento original y dos reintentos")

        // Cualquier otro error no se repite: el total cambiado se confirma con la persona, no solo.
        var otras = 0
        do {
            let _: Int = try await CompraOrden409.conReintentoSiOcupado(esperaNs: 1) {
                otras += 1
                throw self.error409(#"{"code":"ORDER_TOTAL_CHANGED","total":540}"#)
            }
            XCTFail("Debió salir el error")
        } catch {
            XCTAssertNotNil(CompraOrden409.totalCambiado(error))
        }
        XCTAssertEqual(otras, 1)
    }

    func testElCandadoLoGanaUnoSoloYSeSueltaAMano() {
        var candado = CandadoDePago()
        XCTAssertFalse(candado.puesto)
        XCTAssertTrue(candado.tomar())
        XCTAssertFalse(candado.tomar(), "El segundo toque no pasa")
        XCTAssertFalse(candado.tomar())
        XCTAssertTrue(candado.puesto)
        candado.soltar()
        XCTAssertTrue(candado.tomar(), "Soltado, puede cobrar otro intento")
    }

    func testLasLlavesSeConservanPorIntentoMientrasLaPantallaSigueAbierta() {
        var contador = 0
        let generar: () -> String = {
            contador += 1
            return "llave-\(contador)"
        }
        var intento = CompraLlaveIntento()
        XCTAssertEqual(intento.llavePara(huella: "tarjeta", generar: generar), "llave-1")
        XCTAssertEqual(intento.llavePara(huella: "spei", generar: generar), "llave-2")
        XCTAssertEqual(intento.llavePara(huella: "tarjeta", generar: generar), "llave-1", "Volver al primer cobro: la misma llave")
        XCTAssertEqual(intento.llave, "llave-1")
        XCTAssertEqual(intento.intentos, 2)
        XCTAssertEqual(contador, 2)
    }

    func testSoloSeSueltaLaLlaveDeLaOrdenQueElBancoDioPorFallida() {
        var contador = 0
        let generar: () -> String = {
            contador += 1
            return "llave-\(contador)"
        }
        var intento = CompraLlaveIntento()
        _ = intento.llavePara(huella: "tarjeta", generar: generar)
        _ = intento.llavePara(huella: "spei", generar: generar)
        intento.olvidar(huella: "spei")
        XCTAssertEqual(intento.intentos, 1)
        XCTAssertEqual(intento.llavePara(huella: "tarjeta", generar: generar), "llave-1")
        XCTAssertEqual(intento.llavePara(huella: "spei", generar: generar), "llave-3", "Esa orden falló: el cobro nuevo lleva llave nueva")
        intento.olvidar(huella: nil)
        XCTAssertEqual(intento.intentos, 2)
        intento.olvidar()
        XCTAssertEqual(intento.intentos, 0)
    }

    func testLaCotizacionDelCobroDistingueMetodoYMeses() {
        XCTAssertEqual(CompraCotizacionCobro.sufijo(metodo: "card", mensualidades: nil), "CARD|msi1")
        XCTAssertEqual(CompraCotizacionCobro.sufijo(metodo: "CARD", mensualidades: 1), "CARD|msi1")
        XCTAssertEqual(CompraCotizacionCobro.sufijo(metodo: "CARD", mensualidades: 6), "CARD|msi6")
        XCTAssertNotEqual(
            CompraCotizacionCobro.sufijo(metodo: "SPEI", mensualidades: nil), CompraCotizacionCobro.sufijo(metodo: "CARD", mensualidades: nil)
        )
    }

    func testElCuerpoDeLaCotizacionLlevaMetodoYMesesSoloSiHayAlgoQueDecir() {
        let sin = TiposComprador.cuerpoCotizacion(eventId: "ev", offerId: "of", cantidad: 2, seleccion: [:])
        XCTAssertNil(sin["paymentMethod"])
        XCTAssertNil(sin["installments"])
        let con = TiposComprador.cuerpoCotizacion(
            eventId: "ev", offerId: "of", cantidad: 2, seleccion: [:], metodo: "CARD", mensualidades: 6
        )
        XCTAssertEqual(con["paymentMethod"] as? String, "CARD")
        XCTAssertEqual(con["installments"] as? Int, 6)
        let unMes = TiposComprador.cuerpoCotizacion(
            eventId: "ev", offerId: "of", cantidad: 2, seleccion: [:], metodo: "SPEI", mensualidades: 1
        )
        XCTAssertEqual(unMes["paymentMethod"] as? String, "SPEI")
        XCTAssertNil(unMes["installments"])
    }
}
