import XCTest
@testable import BlackTicket

// Abonos de temporada del comprador: lectura de `season/public`, `season/checkout` y `season/mine` con la forma real del
// API, y las reglas puras de la pantalla (cantidad, total, métodos, estados, sondeo, banco una sola vez, fechas).
// Gemelas de `AbonosTest.kt` de Android (commit 9ef3aca). Solo tipos puros y el modelo de pantalla: nada de red.

private func leerAbono<T: Decodable>(_ tipo: T.Type, _ json: String) throws -> T {
    try JSONDecoder().decode(tipo, from: Data(json.utf8))
}

/// `GET season/public/:orgSlug`: un abono completo, uno agotado y mínimo, y uno sin `id` (se salta).
private let catalogoDePrueba = #"""
{"organization":{"name":"Teatro del Sol"},
 "passes":[
  {"id":"p1","slug":"temporada-2027","name":"Abono Temporada 2027","description":"Toda la temporada, mismo lugar",
   "seasonLabel":"Temporada 2027","startsAt":"2026-12-15T02:00:00.000Z","endsAt":"2027-01-10T20:00:00.000Z",
   "price":"4500.00","currency":"MXN",
   "benefits":["Lugar fijo",{"name":"Preventa de nuevos eventos"},"   ",{"otro":1},7],
   "venue":{"name":"Teatro del Sol","city":"Puebla"},"soldOut":false,"eventCount":6,
   "events":[{"slug":"obra-uno","title":"Obra Uno","startsAt":"2026-12-20T02:00:00.000Z","image":null},
             {"slug":"sin-titulo","title":"  "},
             {"slug":"obra-dos","title":"Obra Dos","startsAt":null}]},
  {"id":"p2","name":"Abono Platino","price":9000,"soldOut":true},
  {"name":"Sin id","price":1}
 ]}
"""#

/// `POST season/checkout` con tarjeta: trae la dirección del banco.
private let compraCreada = #"""
{"publicId":"SP-100","status":"PENDING","passName":"Abono Temporada 2027","quantity":2,"amount":"9000.00",
 "currency":"MXN","paymentMethod":"CARD","expiresAt":"2026-12-14T19:00:00.000Z","completedAt":null,
 "payment":{"redirectUrl":"https://pagos.banco.example/p/abc","reference":null,"clabe":null,"concept":null,"demo":false}}
"""#

/// `GET season/checkout/:publicId`: la misma forma, pero sin dirección del banco.
private let compraLeida = #"""
{"publicId":"SP-100","status":"PENDING","passName":"Abono Temporada 2027","quantity":2,"amount":9000,
 "currency":"MXN","paymentMethod":"CARD","expiresAt":"2026-12-14T19:00:00.000Z","payment":{"demo":false}}
"""#

private func compra(
    _ estado: EstadoCompraAbono = .pendiente, metodo: String = "CARD", redirect: String? = nil, demo: Bool = false,
    publicId: String = "SP-1"
) -> CompraAbono {
    CompraAbono(publicId: publicId, estado: estado, metodo: metodo, redirectUrl: redirect, demo: demo)
}

final class AbonosTests: XCTestCase {

    // MARK: Catálogo

    func testCatalogoSeLeeConLaFormaDelApi() throws {
        let catalogo = try leerAbono(CatalogoAbonos.self, catalogoDePrueba)
        XCTAssertEqual(catalogo.organizacion, "Teatro del Sol")
        // El abono sin `id` no se puede comprar: se salta.
        XCTAssertEqual(catalogo.abonos.map { $0.id }, ["p1", "p2"])
        let p1 = catalogo.abonos[0]
        XCTAssertEqual(p1.slug, "temporada-2027")
        XCTAssertEqual(p1.nombre, "Abono Temporada 2027")
        XCTAssertEqual(p1.descripcion, "Toda la temporada, mismo lugar")
        XCTAssertEqual(p1.temporada, "Temporada 2027")
        XCTAssertEqual(p1.precio, 4500, "El precio llega como texto decimal")
        XCTAssertEqual(p1.moneda, "MXN")
        XCTAssertFalse(p1.agotado)
        XCTAssertEqual(p1.numEventos, 6)
        // El evento sin título se salta; el que no trae fecha se queda.
        XCTAssertEqual(p1.eventos.map { $0.titulo }, ["Obra Uno", "Obra Dos"])
        XCTAssertEqual(p1.eventos[0].slug, "obra-uno")
        XCTAssertNil(p1.eventos[1].empieza)
        // El nombre de la sede no trae la ciudad, así que van las dos.
        XCTAssertEqual(p1.sede, "Teatro del Sol · Puebla")
    }

    func testAbonoMinimoTomaLosValoresDePorOmision() throws {
        let catalogo = try leerAbono(CatalogoAbonos.self, catalogoDePrueba)
        let p2 = catalogo.abonos[1]
        XCTAssertEqual(p2.nombre, "Abono Platino")
        XCTAssertEqual(p2.precio, 9000)
        XCTAssertEqual(p2.moneda, "MXN", "Sin moneda se toma pesos")
        XCTAssertTrue(p2.agotado)
        XCTAssertEqual(p2.numEventos, 0, "Sin `eventCount` se cuentan los eventos que vinieron")
        XCTAssertTrue(p2.eventos.isEmpty)
        XCTAssertTrue(p2.beneficios.isEmpty)
        XCTAssertNil(p2.sede)
        let sinNombre = try leerAbono(Abono.self, #"{"id":"x"}"#)
        XCTAssertEqual(sinNombre.nombre, "Abono")
        XCTAssertEqual(sinNombre.precio, 0)
        XCTAssertThrowsError(try leerAbono(Abono.self, #"{"name":"Sin id"}"#))
    }

    func testBeneficiosComoTextoOComoObjeto() throws {
        let p1 = try leerAbono(CatalogoAbonos.self, catalogoDePrueba).abonos[0]
        // El texto vacío, el objeto sin `name` y el número se descartan.
        XCTAssertEqual(p1.beneficios, ["Lugar fijo", "Preventa de nuevos eventos"])
        XCTAssertEqual(Abonos.etiquetasDeBeneficios(["  A ", nil, "", "B"]), ["A", "B"])
    }

    func testCatalogoVacioONoValidoNoSeCae() throws {
        let vacio = try leerAbono(CatalogoAbonos.self, #"{"organization":{"name":"X"},"passes":[]}"#)
        XCTAssertEqual(vacio.organizacion, "X")
        XCTAssertTrue(vacio.abonos.isEmpty)
        let nada = try leerAbono(CatalogoAbonos.self, "{}")
        XCTAssertNil(nada.organizacion)
        XCTAssertTrue(nada.abonos.isEmpty)
    }

    func testSedeNoRepiteLaCiudad() {
        XCTAssertEqual(Abonos.sede(nombre: "Arena Puebla", ciudad: "Puebla"), "Arena Puebla")
        XCTAssertEqual(Abonos.sede(nombre: "Teatro Sol", ciudad: "Puebla"), "Teatro Sol · Puebla")
        XCTAssertEqual(Abonos.sede(nombre: nil, ciudad: "Puebla"), "Puebla")
        XCTAssertNil(Abonos.sede(nombre: nil, ciudad: nil))
    }

    // MARK: Elegir, cantidad y total

    func testElPrimerAbonoQueSePuedeComprarQuedaElegido() throws {
        let lista = [
            Abono(id: "a", agotado: true),
            Abono(id: "b"),
            Abono(id: "c"),
        ]
        XCTAssertEqual(Abonos.abonoInicial(lista)?.id, "b")
        XCTAssertNil(Abonos.abonoInicial([Abono(id: "a", agotado: true)]))
        XCTAssertNil(Abonos.abonoInicial([]))
    }

    func testCantidadSiempreDentroDeLoQueAceptaElApi() {
        XCTAssertEqual(Abonos.cantidadMin, 1)
        XCTAssertEqual(Abonos.cantidadMax, 10)
        XCTAssertEqual(Abonos.acotarCantidad(0), 1)
        XCTAssertEqual(Abonos.acotarCantidad(-4), 1)
        XCTAssertEqual(Abonos.acotarCantidad(3), 3)
        XCTAssertEqual(Abonos.acotarCantidad(10), 10)
        XCTAssertEqual(Abonos.acotarCantidad(11), 10)
    }

    func testTotalEsPrecioPorCantidadYUsaLaCantidadAcotada() {
        XCTAssertEqual(Abonos.total(precioUnitario: 4500, cantidad: 2), 9000)
        XCTAssertEqual(Abonos.total(precioUnitario: 4500, cantidad: 0), 4500)
        XCTAssertEqual(Abonos.total(precioUnitario: 4500, cantidad: 99), 45000)
        XCTAssertEqual(Abonos.total(precioUnitario: 0, cantidad: 3), 0)
    }

    // MARK: Métodos de pago

    func testMetodosSegunLoQueTieneEncendidoElCobro() {
        XCTAssertEqual(Abonos.metodos(configurados: nil), ["CARD", "SPEI", "OXXO"])
        XCTAssertEqual(Abonos.metodos(configurados: []), ["CARD", "SPEI", "OXXO"])
        XCTAssertEqual(Abonos.metodos(configurados: ["card", "spei"]), ["CARD", "SPEI"])
        // Siempre en el orden de la web, no en el que mande el cobro.
        XCTAssertEqual(Abonos.metodos(configurados: ["OXXO", "CARD"]), ["CARD", "OXXO"])
        // Un método que los abonos no aceptan se ignora; si no queda ninguno, se ofrecen los tres.
        XCTAssertEqual(Abonos.metodos(configurados: ["CARD", "PAYPAL"]), ["CARD"])
        XCTAssertEqual(Abonos.metodos(configurados: ["PAYPAL"]), ["CARD", "SPEI", "OXXO"])
    }

    func testEtiquetasYDetallesDeCadaMetodo() {
        XCTAssertEqual(Abonos.etiquetaMetodo("CARD"), "Tarjeta")
        XCTAssertEqual(Abonos.etiquetaMetodo("SPEI"), "Transferencia SPEI")
        XCTAssertEqual(Abonos.etiquetaMetodo("oxxo"), "Efectivo en OXXO")
        XCTAssertEqual(Abonos.etiquetaMetodo("OTRO"), "OTRO")
        XCTAssertEqual(Abonos.detalleMetodo("CARD"), "Se abre el banco para pagar")
        XCTAssertEqual(Abonos.detalleMetodo("SPEI"), "Transfieres desde tu banco")
        XCTAssertEqual(Abonos.detalleMetodo("OXXO"), "Pagas en cualquier tienda")
        XCTAssertEqual(Abonos.detalleMetodo("OTRO"), "")
    }

    // MARK: Compra: crear y leer

    func testCrearTraeElBancoYLeerNo() throws {
        let creada = try leerAbono(CompraAbono.self, compraCreada)
        XCTAssertEqual(creada.publicId, "SP-100")
        XCTAssertEqual(creada.estado, .pendiente)
        XCTAssertEqual(creada.nombre, "Abono Temporada 2027")
        XCTAssertEqual(creada.cantidad, 2)
        XCTAssertEqual(creada.monto, 9000)
        XCTAssertEqual(creada.metodo, "CARD")
        XCTAssertEqual(creada.venceEn, "2026-12-14T19:00:00.000Z")
        XCTAssertEqual(creada.redirectUrl, "https://pagos.banco.example/p/abc")
        XCTAssertFalse(creada.demo)

        let leida = try leerAbono(CompraAbono.self, compraLeida)
        XCTAssertEqual(leida.publicId, "SP-100")
        XCTAssertNil(leida.redirectUrl, "La lectura de estado no trae la dirección del banco")

        XCTAssertThrowsError(try leerAbono(CompraAbono.self, #"{"status":"PENDING"}"#))
        let minima = try leerAbono(CompraAbono.self, #"{"publicId":"SP-1"}"#)
        XCTAssertEqual(minima.nombre, "Abono")
        XCTAssertEqual(minima.cantidad, 1)
        XCTAssertEqual(minima.moneda, "MXN")
        XCTAssertEqual(minima.metodo, "CARD")
        XCTAssertEqual(minima.estado, .cerrada, "Un estado que no se conoce se toma como cerrado: no se sigue esperando")
    }

    func testDatosDePagoDeSpeiYOxxo() throws {
        let spei = try leerAbono(CompraAbono.self, #"""
        {"publicId":"SP-2","status":"PENDING","paymentMethod":"SPEI","amount":"4500.00",
         "payment":{"clabe":"646180000000000012","concept":"BT-SP2","reference":"9988776655","demo":true}}
        """#)
        XCTAssertEqual(spei.clabe, "646180000000000012")
        XCTAssertEqual(spei.concepto, "BT-SP2")
        XCTAssertEqual(spei.referencia, "9988776655")
        XCTAssertTrue(spei.demo)
        XCTAssertEqual(spei.monto, 4500)
    }

    // MARK: Banco una sola vez, solo con tarjeta real

    func testElBancoSoloSeAbreConTarjetaRealYDireccion() {
        XCTAssertTrue(Abonos.debeAbrirBanco(compra(redirect: "https://pagos.banco.example/p/abc")))
        XCTAssertFalse(Abonos.debeAbrirBanco(compra(redirect: nil)))
        XCTAssertFalse(Abonos.debeAbrirBanco(compra(redirect: "   ")))
        XCTAssertFalse(Abonos.debeAbrirBanco(compra(redirect: "https://pagos.banco.example/p/abc", demo: true)))
        XCTAssertNotNil(Abonos.urlDelBanco(compra(redirect: "https://pagos.banco.example/p/abc")))
        XCTAssertNil(Abonos.urlDelBanco(compra(redirect: "javascript:alert(1)")), "Solo http o https")
        XCTAssertNil(Abonos.urlDelBanco(compra(redirect: nil)))
    }

    func testCombinarConservaLaDireccionDelBancoDeLaCompraCreada() throws {
        let creada = try leerAbono(CompraAbono.self, compraCreada)
        let leida = try leerAbono(CompraAbono.self, compraLeida)
        let junta = Abonos.combinar(previa: creada, nueva: leida)
        XCTAssertEqual(junta.redirectUrl, "https://pagos.banco.example/p/abc")
        XCTAssertEqual(junta.monto, 9000)
        // Otra compra no hereda la dirección.
        let otra = compra(publicId: "SP-OTRA")
        XCTAssertNil(Abonos.combinar(previa: creada, nueva: otra).redirectUrl)
        // Si la nueva ya trae su dirección, manda la nueva.
        let conOtra = compra(redirect: "https://otro.example/x", publicId: "SP-100")
        XCTAssertEqual(Abonos.combinar(previa: creada, nueva: conOtra).redirectUrl, "https://otro.example/x")
        // Sin compra previa se queda tal cual.
        XCTAssertNil(Abonos.combinar(previa: nil, nueva: leida).redirectUrl)
    }

    // MARK: Estados y sondeo

    func testEstadosDelApi() {
        XCTAssertEqual(Abonos.estado("PENDING"), .pendiente)
        XCTAssertEqual(Abonos.estado(" pending "), .pendiente)
        XCTAssertEqual(Abonos.estado("COMPLETED"), .pagada)
        XCTAssertEqual(Abonos.estado("FAILED"), .rechazada)
        XCTAssertEqual(Abonos.estado("PENDING_REFUND"), .enDevolucion)
        XCTAssertEqual(Abonos.estado("CANCELLED"), .cerrada)
        XCTAssertEqual(Abonos.estado(nil), .cerrada)
    }

    func testSoloSeSigueEsperandoMientrasEstaPendiente() {
        XCTAssertTrue(Abonos.seguirEsperandoPago(.pendiente))
        XCTAssertFalse(Abonos.seguirEsperandoPago(.pagada))
        XCTAssertFalse(Abonos.seguirEsperandoPago(.rechazada))
        XCTAssertFalse(Abonos.seguirEsperandoPago(.enDevolucion))
        XCTAssertFalse(Abonos.seguirEsperandoPago(.cerrada))
        XCTAssertEqual(Abonos.sondeoSegundos, 4, "Igual que la web y Android: cada 4 segundos")
    }

    func testPagoSinCompraSoloInsisteConSenalQueFalla() {
        XCTAssertTrue(PagoAbono().sigueEsperando, "Aún no llega ni la primera lectura")
        var sinSenal = PagoAbono()
        sinSenal.error = FalloAbonos(tipo: .sinSenal, mensaje: "x")
        XCTAssertTrue(sinSenal.sigueEsperando)
        var sinSesion = PagoAbono()
        sinSesion.error = FalloAbonos(tipo: .sinSesion, mensaje: "x")
        XCTAssertFalse(sinSesion.sigueEsperando)
        var sinPermiso = PagoAbono()
        sinPermiso.error = FalloAbonos(tipo: .sinPermiso, mensaje: "x")
        XCTAssertFalse(sinPermiso.sigueEsperando)
        var otro = PagoAbono()
        otro.error = FalloAbonos(tipo: .otro, mensaje: "x")
        XCTAssertFalse(otro.sigueEsperando)
        // Con compra manda el estado de la compra, aunque haya un error de lectura.
        var pendiente = PagoAbono(publicId: "SP-1", compra: compra(.pendiente))
        pendiente.error = FalloAbonos(tipo: .otro, mensaje: "x")
        XCTAssertTrue(pendiente.sigueEsperando)
        XCTAssertFalse(PagoAbono(publicId: "SP-1", compra: compra(.pagada)).sigueEsperando)
    }

    func testTitulosYMensajesDeCadaEstado() {
        XCTAssertEqual(Abonos.tituloEstado(.pendiente), "Esperando el pago")
        XCTAssertEqual(Abonos.tituloEstado(.pagada), "Pagado")
        XCTAssertEqual(Abonos.tituloEstado(.rechazada), "Pago rechazado")
        XCTAssertEqual(Abonos.tituloEstado(.enDevolucion), "Te devolvemos tu dinero")
        XCTAssertEqual(Abonos.tituloEstado(.cerrada), "Pago cerrado")

        XCTAssertEqual(Abonos.mensajeEstado(compra(.pagada)), "Listo, tu abono quedó pagado. Lo ves en «Mis abonos».")
        XCTAssertEqual(Abonos.mensajeEstado(compra(.rechazada)), "El banco rechazó el pago. No se hizo ningún cargo.")
        XCTAssertTrue(Abonos.mensajeEstado(compra(.enDevolucion)).contains("Te devolvemos el dinero"))
        XCTAssertTrue(Abonos.mensajeEstado(compra(.cerrada)).hasPrefix("Este pago ya no está activo"))
        XCTAssertTrue(Abonos.mensajeEstado(compra(.pendiente, metodo: "SPEI")).contains("CLABE"))
        XCTAssertTrue(Abonos.mensajeEstado(compra(.pendiente, metodo: "OXXO")).contains("OXXO"))
        XCTAssertTrue(Abonos.mensajeEstado(compra(.pendiente, metodo: "CARD")).contains("No vuelvas a pagar"))
    }

    // MARK: Mis abonos

    func testMisAbonosSeLeeYSaltaLosRenglonesSinId() throws {
        let json = #"""
        {"purchases":[
          {"id":"c1","quantity":2,"totalAmount":"9000.00","createdAt":"2026-12-12T18:00:00.000Z",
           "pass":{"name":"Abono Temporada 2027","seasonLabel":"Temporada 2027","startsAt":"2026-12-15T02:00:00.000Z",
                   "endsAt":"2027-01-10T20:00:00.000Z","venue":{"name":"Arena Puebla","city":"Puebla"}}},
          {"id":"c2","pass":null},
          {"quantity":1}
        ]}
        """#
        let lista = try leerAbono(RespuestaMisAbonos.self, json).compras
        XCTAssertEqual(lista.map { $0.id }, ["c1", "c2"])
        XCTAssertEqual(lista[0].cantidad, 2)
        XCTAssertEqual(lista[0].total, 9000)
        XCTAssertEqual(lista[0].nombre, "Abono Temporada 2027")
        XCTAssertEqual(lista[0].temporada, "Temporada 2027")
        XCTAssertEqual(lista[0].sede, "Arena Puebla")
        XCTAssertEqual(Abonos.fechaDeCompra(lista[0].comprado), "12 dic 2026")
        XCTAssertEqual(lista[1].nombre, "Abono", "Sin datos del abono se dice «Abono»")
        XCTAssertEqual(lista[1].cantidad, 1)
        XCTAssertTrue(try leerAbono(RespuestaMisAbonos.self, "{}").compras.isEmpty)
    }

    // MARK: Organización

    func testSlugDeLaOrganizacion() {
        XCTAssertEqual(Abonos.slugDeTenant(Data(#"{"id":"t","slug":" teatro-del-sol "}"#.utf8)), "teatro-del-sol")
        XCTAssertNil(Abonos.slugDeTenant(Data(#"{"slug":"  "}"#.utf8)))
        XCTAssertNil(Abonos.slugDeTenant(Data(#"{"name":"x"}"#.utf8)))
        XCTAssertNil(Abonos.slugDeTenant(Data("no es json".utf8)))
        XCTAssertNil(Abonos.slugDeTenant(nil))

        let eventos = #"[{"slug":"a"},{"slug":"b","organization":{"slug":"teatro-del-sol"}}]"#
        XCTAssertEqual(Abonos.slugDeEventos(Data(eventos.utf8)), "teatro-del-sol", "Sirve el primer evento que la trae")
        let conLlave = #"{"items":[{"slug":"b","organization":{"slug":"org-2"}}]}"#
        XCTAssertEqual(Abonos.slugDeEventos(Data(conLlave.utf8)), "org-2")
        XCTAssertNil(Abonos.slugDeEventos(Data("[]".utf8)))
        XCTAssertNil(Abonos.slugDeEventos(Data(#"[{"organization":{"slug":""}}]"#.utf8)))
        XCTAssertNil(Abonos.slugDeEventos(nil))
    }

    // MARK: Fechas de México y textos

    func testRangoDeLaTemporadaEnFechasDeMexico() {
        // 02:00 UTC del 15 de diciembre es el 14 a las 20:00 en la Ciudad de México.
        XCTAssertEqual(
            Abonos.rangoDeTemporada(empieza: "2026-12-15T02:00:00.000Z", termina: "2027-01-10T20:00:00.000Z"),
            "14 dic 2026 al 10 ene 2027"
        )
        XCTAssertNil(Abonos.rangoDeTemporada(empieza: "2026-12-15T02:00:00.000Z", termina: nil))
        XCTAssertNil(Abonos.rangoDeTemporada(empieza: nil, termina: "2027-01-10T20:00:00.000Z"))
        XCTAssertNil(Abonos.rangoDeTemporada(empieza: "no es fecha", termina: "2027-01-10T20:00:00.000Z"))
        XCTAssertNil(Abonos.fechaDeCompra(nil))
    }

    func testSingularYPlural() {
        XCTAssertEqual(Abonos.textoCantidad(1), "1 abono")
        XCTAssertEqual(Abonos.textoCantidad(2), "2 abonos")
        XCTAssertEqual(Abonos.textoEventos(1), "Incluye 1 evento")
        XCTAssertEqual(Abonos.textoEventos(6), "Incluye 6 eventos")
        XCTAssertNil(Abonos.textoEventosFaltan(total: 2, mostrados: 2))
        XCTAssertNil(Abonos.textoEventosFaltan(total: 1, mostrados: 3))
        XCTAssertEqual(Abonos.textoEventosFaltan(total: 4, mostrados: 3), "y 1 evento más")
        XCTAssertEqual(Abonos.textoEventosFaltan(total: 7, mostrados: 3), "y 4 eventos más")
    }

    // MARK: Disposición

    func testDisposicionSegunElEspacio() {
        XCTAssertEqual(Abonos.disposicion(ancho: 820, alto: 1100), .dosPaneles)
        XCTAssertEqual(Abonos.disposicion(ancho: 720, alto: 600), .dosPaneles)
        XCTAssertEqual(Abonos.disposicion(ancho: 390, alto: 844), .barraFija)
        XCTAssertEqual(Abonos.disposicion(ancho: 430, alto: 932), .barraFija)
        // Teléfono acostado: poca altura, el pago va al final del contenido.
        XCTAssertEqual(Abonos.disposicion(ancho: 600, alto: 390), .barraEnLinea)
    }

    // MARK: Errores

    func testFallosSeClasificanPorCodigo() {
        XCTAssertEqual(FalloAbonos.de(ApiError.sinConexion).tipo, .sinSenal)
        XCTAssertTrue(FalloAbonos.de(ApiError.sinConexion).esSinSenal)
        XCTAssertEqual(FalloAbonos.de(ApiError.desde(codigo: 401, cuerpo: nil)).tipo, .sinSesion)
        XCTAssertEqual(FalloAbonos.de(ApiError.desde(codigo: 403, cuerpo: nil)).tipo, .sinPermiso)
        XCTAssertEqual(FalloAbonos.de(ApiError.desde(codigo: 500, cuerpo: nil)).tipo, .otro)
    }

    func testComprarMuestraElMensajeDelServidorEnConflictos() {
        let sinCupo = ApiError.desde(
            codigo: 409, cuerpo: Data(#"{"message":"Ya no quedan abonos suficientes"}"#.utf8)
        )
        XCTAssertEqual(FalloAbonos.mensajeDeCompra(sinCupo), "Ya no quedan abonos suficientes")
        let invalido = ApiError.desde(codigo: 400, cuerpo: Data(#"{"message":"Este abono ya no está a la venta"}"#.utf8))
        XCTAssertEqual(FalloAbonos.mensajeDeCompra(invalido), "Este abono ya no está a la venta")
        // Sin conexión se dice lo de siempre.
        XCTAssertEqual(FalloAbonos.mensajeDeCompra(ApiError.sinConexion), ApiError.sinConexion.mensaje)
    }

    func testSimularPagoSinModoDemoDiceQueNoEstaDisponible() {
        XCTAssertEqual(
            FalloAbonos.mensajeDeSimulacion(ApiError.desde(codigo: 404, cuerpo: nil)),
            "El pago de prueba no está disponible."
        )
        XCTAssertEqual(FalloAbonos.mensajeDeSimulacion(ApiError.sinConexion), ApiError.sinConexion.mensaje)
    }
}

// MARK: Modelo de la pantalla

@MainActor
final class AbonosModeloTests: XCTestCase {

    private func modeloConCatalogo(metodos: [String]? = nil) -> AbonosModelo {
        let modelo = AbonosModelo()
        let catalogo = CatalogoAbonos(
            organizacion: "Teatro del Sol",
            abonos: [
                Abono(id: "agotado", nombre: "Platino", precio: 9000, agotado: true),
                Abono(id: "a", nombre: "General", precio: 4500),
                Abono(id: "b", nombre: "Palco", precio: 6000),
            ]
        )
        modelo.aplicar(catalogo, metodosConfigurados: metodos)
        return modelo
    }

    func testAlAbrirQuedaElegidoElPrimeroQueSePuedeComprar() {
        let modelo = modeloConCatalogo()
        XCTAssertEqual(modelo.elegido?.id, "a")
        XCTAssertEqual(modelo.cantidad, 1)
        XCTAssertEqual(modelo.total, 4500)
        XCTAssertEqual(modelo.metodo, "CARD")
        XCTAssertFalse(modelo.cargando)
    }

    func testUnAbonoAgotadoNoSePuedeElegir() {
        let modelo = modeloConCatalogo()
        modelo.elegir(Abono(id: "agotado", precio: 9000, agotado: true))
        XCTAssertEqual(modelo.elegido?.id, "a")
    }

    func testCambiarDeAbonoReiniciaLaCantidad() {
        let modelo = modeloConCatalogo()
        modelo.cambiarCantidad(1)
        modelo.cambiarCantidad(1)
        XCTAssertEqual(modelo.cantidad, 3)
        XCTAssertEqual(modelo.total, 13500)
        // Tocar el mismo abono no reinicia.
        modelo.elegir(Abono(id: "a", precio: 4500))
        XCTAssertEqual(modelo.cantidad, 3)
        // Otro abono, otra cuenta.
        modelo.elegir(Abono(id: "b", precio: 6000))
        XCTAssertEqual(modelo.elegido?.id, "b")
        XCTAssertEqual(modelo.cantidad, 1)
        XCTAssertEqual(modelo.total, 6000)
    }

    func testLaCantidadNoSalePorEncimaNiPorDebajoDelLimite() {
        let modelo = modeloConCatalogo()
        XCTAssertFalse(modelo.puedeQuitar)
        modelo.cambiarCantidad(-1)
        XCTAssertEqual(modelo.cantidad, 1)
        for _ in 0..<15 { modelo.cambiarCantidad(1) }
        XCTAssertEqual(modelo.cantidad, 10)
        XCTAssertFalse(modelo.puedeAgregar)
        XCTAssertTrue(modelo.puedeQuitar)
    }

    func testElMetodoElegidoCaeAlPrimeroDisponibleSiElCobroLoApaga() {
        let modelo = modeloConCatalogo(metodos: ["CARD", "SPEI", "OXXO"])
        modelo.elegirMetodo("OXXO")
        XCTAssertEqual(modelo.metodo, "OXXO")
        // El cobro apaga OXXO en la siguiente carga: queda el primero que se ofrece.
        modelo.aplicar(CatalogoAbonos(organizacion: nil, abonos: [Abono(id: "a")]), metodosConfigurados: ["SPEI"])
        XCTAssertEqual(modelo.metodos, ["SPEI"])
        XCTAssertEqual(modelo.metodo, "SPEI")
    }

    func testTodosAgotadosNoDejanElegirNada() {
        let modelo = AbonosModelo()
        modelo.aplicar(
            CatalogoAbonos(organizacion: nil, abonos: [Abono(id: "x", agotado: true)]), metodosConfigurados: nil
        )
        XCTAssertNil(modelo.elegido)
        XCTAssertEqual(modelo.total, 0)
    }

    func testElBancoSeAbreUnaSolaVezPorCompra() {
        let modelo = modeloConCatalogo()
        modelo.iniciarPago(compra(redirect: "https://pagos.banco.example/p/abc", publicId: "SP-1"))
        XCTAssertNotNil(modelo.urlDelBancoPorAbrir())
        XCTAssertNil(modelo.urlDelBancoPorAbrir(), "La segunda vez ya no se abre sola")
        // Otra compra, otro banco.
        modelo.iniciarPago(compra(redirect: "https://pagos.banco.example/p/xyz", publicId: "SP-2"))
        XCTAssertNotNil(modelo.urlDelBancoPorAbrir())
    }

    func testElBancoNoSeAbreEnDemoSpeiNiYaPagado() {
        let modelo = modeloConCatalogo()
        modelo.iniciarPago(compra(redirect: "https://pagos.banco.example/p/abc", demo: true))
        XCTAssertNil(modelo.urlDelBancoPorAbrir())
        modelo.iniciarPago(compra(metodo: "SPEI"))
        XCTAssertNil(modelo.urlDelBancoPorAbrir())
        modelo.iniciarPago(compra(.pagada, redirect: "https://pagos.banco.example/p/abc"))
        XCTAssertNil(modelo.urlDelBancoPorAbrir())
    }

    func testVerMisAbonosCierraElPagoYAbreEsaPestana() {
        let modelo = modeloConCatalogo()
        modelo.iniciarPago(compra(.pagada))
        modelo.irAPago = "SP-1"
        modelo.verMisAbonos()
        XCTAssertNil(modelo.irAPago)
        XCTAssertEqual(modelo.pestana, .misAbonos)
        modelo.irAPago = "SP-2"
        modelo.cerrarPago()
        XCTAssertNil(modelo.irAPago)
    }
}
