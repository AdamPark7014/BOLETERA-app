import XCTest
@testable import BlackTicket

/// Inicio con boleto (v4, pantalla 47): la cuenta regresiva (días, horas, minutos, hoy, en curso), qué función es la principal cuando hay
/// dos el mismo día, los accesos, la composición de la portada según la imagen que haya y el camino de «Abrir QR». Todo es lógica pura.
/// Las claves de firma de estos boletos son inventadas.
final class V4InicioBoletoTests: XCTestCase {

    private let mexico: TimeZone = TimeZone(identifier: "America/Mexico_City") ?? TimeZone.current
    private let clave: String = String(repeating: "cd", count: 32)

    private func instante(_ iso: String) throws -> Date { try XCTUnwrap(Formato.fecha(iso)) }

    private func boleto(_ id: String, estado: String = "SOLD", fila: String? = "F", asiento: String? = nil, zona: String? = "Platea baja") throws -> WalletTicket {
        let f: String = fila.map { "\"\($0)\"" } ?? "null"
        let a: String = asiento.map { "\"\($0)\"" } ?? "null"
        let z: String = zona.map { "\"\($0)\"" } ?? "null"
        let json: String = "{\"id\":\"\(id)\",\"code\":\"BLT-\(id)\",\"status\":\"\(estado)\",\"section\":\(z),\"row\":\(f),\"seatNumber\":\(a),\"signingKey\":\"\(clave)\"}"
        return try JSONDecoder().decode(WalletTicket.self, from: Data(json.utf8))
    }

    private func cartera(_ id: String, inicio: String?, estado: String? = nil, boletos: [WalletTicket]) throws -> Wallet {
        let fecha: String = inicio.map { "\"\($0)\"" } ?? "null"
        let est: String = estado.map { ",\"status\":\"\($0)\"" } ?? ""
        let json: String = "{\"id\":\"\(id)\",\"title\":\"Evento \(id)\",\"startsAt\":\(fecha),\"venue\":\"Auditorio Metropolitano\"\(est)}"
        let evento: WalletEvent = try JSONDecoder().decode(WalletEvent.self, from: Data(json.utf8))
        return Wallet(publicId: "mine:\(id)", event: evento, rotationSeconds: 15, tickets: boletos)
    }

    // MARK: Renglón dorado de Inicio

    func testElRenglonDelBoletoDiceHoyMananaOLaFecha() throws {
        let ahora: Date = try instante("2026-12-21T18:00:00.000Z")
        func en(_ iso: String) throws -> String { V4InicioBoletoLogica.renglonDeCuando(try instante(iso), ahora: ahora, zona: mexico) }
        XCTAssertEqual(try en("2026-12-22T03:00:00.000Z"), "Hoy · 21:00")
        XCTAssertEqual(try en("2026-12-23T02:00:00.000Z"), "Mañana · 20:00")
        XCTAssertEqual(try en("2026-12-29T02:00:00.000Z"), "Lun 28 dic · 20:00")
        XCTAssertEqual(try en("2026-12-21T17:00:00.000Z"), "En curso")
        XCTAssertEqual(V4InicioBoletoLogica.renglonDeCuando(nil, ahora: ahora, zona: mexico), "")
    }

    func testLaPortadaDejaVerElBoletoEnCualquierTelefono() {
        // iPhone SE, iPhone de 6.1 y de 6.9: nunca menos de 500 ni más de 640; con letra grande crece para que quepa todo.
        XCTAssertEqual(V4PortadaMedidas.alto(contenido: 647, arriba: 20, letraGrande: false), 537)
        XCTAssertEqual(V4PortadaMedidas.alto(contenido: 763, arriba: 47, letraGrande: false), 640)
        XCTAssertEqual(V4PortadaMedidas.alto(contenido: 860, arriba: 62, letraGrande: false), 640)
        XCTAssertEqual(V4PortadaMedidas.alto(contenido: 480, arriba: 20, letraGrande: false), 500)
        XCTAssertEqual(V4PortadaMedidas.alto(contenido: 763, arriba: 47, letraGrande: true), 680)
        XCTAssertEqual(V4Cuadricula.porRenglon(ancho: 402, escalaDeLetra: 1), 2)
        XCTAssertEqual(V4Cuadricula.porRenglon(ancho: 820, escalaDeLetra: 1), 3)
        XCTAssertEqual(V4Cuadricula.porRenglon(ancho: 820, escalaDeLetra: 1.6), 1)
    }

    // MARK: Cuenta regresiva

    func testSieteDiasOnceHorasDiecinueveMinutos() throws {
        // Sáb 20 feb 9:41 (México) → sáb 27 feb 21:00, como la maqueta.
        let cuenta = V4CuentaRegresiva.calcular(inicio: try instante("2027-02-28T03:00:00.000Z"), ahora: try instante("2027-02-20T15:41:00.000Z"))
        XCTAssertEqual(cuenta, .dias(dias: 7, horas: 11, minutos: 19))
        XCTAssertEqual(cuenta.celdas.map { $0.valor }, ["7", "11", "19"])
        XCTAssertEqual(cuenta.celdas.map { $0.rotulo }, ["días", "horas", "min"])
        XCTAssertEqual(cuenta.frase, "Faltan 7 días, 11 horas y 19 minutos")
    }

    func testLosLimitesDeUnDiaYDeUnaHoraCambianDeCeldas() throws {
        let inicio = try instante("2027-02-28T03:00:00.000Z")
        XCTAssertEqual(V4CuentaRegresiva.calcular(inicio: inicio, ahora: inicio.addingTimeInterval(-86_400)), .dias(dias: 1, horas: 0, minutos: 0))
        XCTAssertEqual(V4CuentaRegresiva.calcular(inicio: inicio, ahora: inicio.addingTimeInterval(-86_399)), .horas(horas: 23, minutos: 59))
        XCTAssertEqual(V4CuentaRegresiva.calcular(inicio: inicio, ahora: inicio.addingTimeInterval(-3_600)), .horas(horas: 1, minutos: 0))
        XCTAssertEqual(V4CuentaRegresiva.calcular(inicio: inicio, ahora: inicio.addingTimeInterval(-3_599)), .minutos(59))
    }

    func testHoyMuestraDosCeldasYConMenosDeUnaHoraUna() throws {
        let inicio = try instante("2027-02-28T03:00:00.000Z")
        let tres = V4CuentaRegresiva.calcular(inicio: inicio, ahora: inicio.addingTimeInterval(-(3 * 3_600 + 25 * 60)))
        XCTAssertEqual(tres.celdas.map { $0.valor + " " + $0.rotulo }, ["3 horas", "25 min"])
        let una = V4CuentaRegresiva.calcular(inicio: inicio, ahora: inicio.addingTimeInterval(-48 * 60))
        XCTAssertEqual(una.celdas.map { $0.valor + " " + $0.rotulo }, ["48 min"])
        let ya = V4CuentaRegresiva.calcular(inicio: inicio, ahora: inicio.addingTimeInterval(-30))
        XCTAssertEqual(ya.celdas.map { $0.valor }, ["<1"])
        XCTAssertEqual(ya.frase, "Empieza en menos de un minuto")
    }

    func testSingularYPlural() {
        let cuenta = V4CuentaRegresiva.dias(dias: 1, horas: 1, minutos: 1)
        XCTAssertEqual(cuenta.celdas.map { $0.rotulo }, ["día", "hora", "min"])
        XCTAssertEqual(cuenta.frase, "Faltan 1 día, 1 hora y 1 minuto")
    }

    func testEnCursoHastaSeisHorasDespuesYLuegoTerminada() throws {
        let inicio = try instante("2027-02-28T03:00:00.000Z")
        let enCurso = V4CuentaRegresiva.calcular(inicio: inicio, ahora: inicio.addingTimeInterval(72 * 60))
        XCTAssertEqual(enCurso, .enCurso(haceMinutos: 72))
        XCTAssertTrue(enCurso.yaEmpezo)
        XCTAssertTrue(enCurso.celdas.isEmpty)
        XCTAssertEqual(V4CuentaRegresiva.textoEnCurso(haceMinutos: 72), "Empezó hace 1 h 12 min")
        XCTAssertEqual(V4CuentaRegresiva.textoEnCurso(haceMinutos: 120), "Empezó hace 2 h")
        XCTAssertEqual(V4CuentaRegresiva.textoEnCurso(haceMinutos: 12), "Empezó hace 12 min")
        XCTAssertEqual(V4CuentaRegresiva.calcular(inicio: inicio, ahora: inicio.addingTimeInterval(5 * 3_600 + 59 * 60)), .enCurso(haceMinutos: 359))
        XCTAssertEqual(V4CuentaRegresiva.calcular(inicio: inicio, ahora: inicio.addingTimeInterval(6 * 3_600)), .terminada)
        XCTAssertEqual(V4CuentaRegresiva.calcular(inicio: inicio, ahora: inicio), .enCurso(haceMinutos: 0))
    }

    // MARK: Día del recinto

    func testElDiaSeCuentaEnLaZonaDelRecintoNoEnLaDelTelefono() throws {
        let ahora = try instante("2027-02-28T01:00:00.000Z")      // 27 feb 19:00 en México; 28 feb 10:00 en Tokio
        let inicio = try instante("2027-02-28T14:00:00.000Z")      // 28 feb 08:00 en México; 28 feb 23:00 en Tokio
        let tokio: TimeZone = TimeZone(identifier: "Asia/Tokyo") ?? TimeZone.current
        XCTAssertEqual(V4InicioBoletoLogica.dias(inicio: inicio, ahora: ahora, zona: mexico), 1)
        XCTAssertEqual(V4InicioBoletoLogica.dias(inicio: inicio, ahora: ahora, zona: tokio), 0)
    }

    func testLaZonaSinDatoOInventadaCaeEnMexico() {
        XCTAssertEqual(V4InicioBoletoLogica.zona(nil).identifier, Formato.calendarioMx.timeZone.identifier)
        XCTAssertEqual(V4InicioBoletoLogica.zona("no/existe").identifier, Formato.calendarioMx.timeZone.identifier)
        XCTAssertEqual(V4InicioBoletoLogica.zona("America/Cancun").identifier, "America/Cancun")
    }

    func testLaFechaSeEscribeEnLaZonaDelRecinto() throws {
        let inicio = try instante("2027-02-28T03:00:00.000Z")
        let texto = V4InicioBoletoLogica.fechaYHora(inicio, zona: mexico)
        XCTAssertTrue(texto.contains("27"), texto)
        XCTAssertTrue(texto.contains("21:00"), texto)
        XCTAssertEqual(texto, texto.lowercased())
        XCTAssertTrue(V4InicioBoletoLogica.fechaYHora(inicio, zona: TimeZone(identifier: "Europe/Madrid") ?? mexico).contains("04:00"))
    }

    // MARK: Qué función es la principal

    func testSoloEntranLasFuncionesVigentesQueNoHanPasadoNiSeCancelaron() throws {
        let ahora = try instante("2027-02-27T16:00:00.000Z")
        let carteras: [Wallet] = [
            try cartera("vigente", inicio: "2027-02-28T03:00:00.000Z", boletos: [try boleto("t1"), try boleto("t2", estado: "USED")]),
            try cartera("pasada", inicio: "2027-02-27T04:00:00.000Z", boletos: [try boleto("t3")]),
            try cartera("usada", inicio: "2027-02-28T05:00:00.000Z", boletos: [try boleto("t4", estado: "USED")]),
            try cartera("cancelada", inicio: "2027-02-28T05:00:00.000Z", estado: "CANCELLED", boletos: [try boleto("t5")]),
        ]
        let funciones = V4InicioBoletoLogica.funciones(carteras: carteras, ahora: ahora)
        XCTAssertEqual(funciones.map { $0.eventoId }, ["vigente"])
        XCTAssertEqual(funciones.first?.boletos, 1)
        XCTAssertEqual(funciones.first?.boletoQrId, "t1")
    }

    func testConDosEventosElMismoDiaElMasCercanoEsElPrincipal() throws {
        let ahora = try instante("2027-02-27T16:00:00.000Z")       // 27 feb 10:00 en México
        let carteras: [Wallet] = [
            try cartera("noche", inicio: "2027-02-28T03:00:00.000Z", boletos: [try boleto("a1")]),     // 21:00
            try cartera("tarde", inicio: "2027-02-27T23:30:00.000Z", boletos: [try boleto("b1")]),     // 17:30
            try cartera("otro-dia", inicio: "2027-03-05T03:00:00.000Z", boletos: [try boleto("c1")]),
        ]
        let funciones = V4InicioBoletoLogica.funciones(carteras: carteras, ahora: ahora)
        let seleccion = try XCTUnwrap(V4InicioBoletoLogica.seleccionar(funciones, intercambiado: nil, zona: mexico))
        XCTAssertEqual(seleccion.principal.eventoId, "tarde")
        XCTAssertEqual(seleccion.mismoDia.map { $0.eventoId }, ["noche"])
        // Al tocar la compacta intercambian lugar y los accesos hablan del nuevo principal.
        let cambiada = try XCTUnwrap(V4InicioBoletoLogica.seleccionar(funciones, intercambiado: "noche", zona: mexico))
        XCTAssertEqual(cambiada.principal.eventoId, "noche")
        XCTAssertEqual(cambiada.mismoDia.map { $0.eventoId }, ["tarde"])
        // Un id que ya no existe no rompe nada.
        XCTAssertEqual(V4InicioBoletoLogica.seleccionar(funciones, intercambiado: "fantasma", zona: mexico)?.principal.eventoId, "tarde")
    }

    func testEnCursoEstaMasCercaQueUnoQueEmpiezaEnCincoHoras() throws {
        let ahora = try instante("2027-02-27T22:00:00.000Z")
        let carteras: [Wallet] = [
            try cartera("viene", inicio: "2027-02-28T03:00:00.000Z", boletos: [try boleto("a1")]),    // en 5 h
            try cartera("empezo", inicio: "2027-02-27T21:00:00.000Z", boletos: [try boleto("b1")]),   // hace 1 h
        ]
        let funciones = V4InicioBoletoLogica.funciones(carteras: carteras, ahora: ahora)
        XCTAssertEqual(funciones.first?.eventoId, "empezo")
    }

    func testConLaMismaHoraGanaLaCompraMasAntigua() throws {
        let ahora = try instante("2027-02-27T16:00:00.000Z")
        let carteras: [Wallet] = [
            try cartera("primera", inicio: "2027-02-28T03:00:00.000Z", boletos: [try boleto("a1")]),
            try cartera("segunda", inicio: "2027-02-28T03:00:00.000Z", boletos: [try boleto("b1")]),
        ]
        XCTAssertEqual(V4InicioBoletoLogica.funciones(carteras: carteras, ahora: ahora).first?.eventoId, "primera")
    }

    func testLosAsientosSeEscribenComoUnaLista() throws {
        let doce = [try boleto("1", asiento: "12"), try boleto("2", asiento: "11")]
        XCTAssertEqual(V4InicioBoletoLogica.lugares(doce), "11 y 12")
        XCTAssertEqual(V4InicioBoletoLogica.lugares([try boleto("1", asiento: "7")]), "7")
        XCTAssertEqual(V4InicioBoletoLogica.lugares([try boleto("1", asiento: "3"), try boleto("2", asiento: "1"), try boleto("3", asiento: "2")]), "1, 2 y 3")
        // Filas distintas, admisión general o sin número: no se inventa nada.
        XCTAssertNil(V4InicioBoletoLogica.lugares([try boleto("1", fila: "F", asiento: "1"), try boleto("2", fila: "G", asiento: "2")]))
        XCTAssertNil(V4InicioBoletoLogica.lugares([try boleto("1", fila: "GENERAL", asiento: "88")]))
        XCTAssertNil(V4InicioBoletoLogica.lugares([try boleto("1", fila: "F", asiento: nil)]))
        XCTAssertNil(V4InicioBoletoLogica.lugares([]))
    }

    func testOtroEventoDelDiaLlevaSuRotulo() throws {
        let ahora = try instante("2027-02-27T16:00:00.000Z")
        let carteras: [Wallet] = [
            try cartera("tarde", inicio: "2027-02-27T23:30:00.000Z", boletos: [try boleto("b1")]),
            try cartera("noche", inicio: "2027-02-28T03:00:00.000Z", boletos: [try boleto("a1")]),
        ]
        let f = V4InicioBoletoLogica.funciones(carteras: carteras, ahora: ahora)
        XCTAssertEqual(V4InicioBoletoLogica.rotuloDelOtroEvento(principal: f[0], otro: f[1], esHoy: true), "Más tarde hoy")
        XCTAssertEqual(V4InicioBoletoLogica.rotuloDelOtroEvento(principal: f[1], otro: f[0], esHoy: true), "También hoy")
        XCTAssertEqual(V4InicioBoletoLogica.rotuloDelOtroEvento(principal: f[0], otro: f[1], esHoy: false), "Más tarde ese día")
    }

    // MARK: Accesos

    func testLosAccesosCambianSegunLaFuncion() {
        let normal = V4InicioBoletoLogica.accesos(
            cuenta: .dias(dias: 7, horas: 1, minutos: 1), esHoy: false, puedeTransferir: true, hayLugar: true)
        XCTAssertEqual(normal, [.misBoletos, .comoLlegar, .calendario, .transferir])
        let hoy = V4InicioBoletoLogica.accesos(cuenta: .horas(horas: 3, minutos: 25), esHoy: true, puedeTransferir: true, hayLugar: true)
        XCTAssertEqual(hoy, [.comoLlegar, .misBoletos, .calendario, .transferir])
        let enCurso = V4InicioBoletoLogica.accesos(cuenta: .enCurso(haceMinutos: 72), esHoy: true, puedeTransferir: true, hayLugar: true)
        XCTAssertEqual(enCurso, [.misBoletos, .comoLlegar])
    }

    func testTransferirYLosDemasSeOcultanSiNoAplican() {
        let sin = V4InicioBoletoLogica.accesos(
            cuenta: .dias(dias: 2, horas: 0, minutos: 0), esHoy: false, puedeTransferir: false, hayLugar: false, hayCalendario: false)
        XCTAssertEqual(sin, [.misBoletos])
    }

    func testTransferirSoloConBoletoVigenteSinEmpezarYPropio() throws {
        let vigente = try boleto("t1")
        let usado = try boleto("t2", estado: "USED")
        let ahoraMismo: V4CuentaRegresiva = .dias(dias: 3, horas: 0, minutos: 0)
        XCTAssertTrue(V4InicioBoletoLogica.puedeTransferir(boleto: vigente, cuenta: ahoraMismo))
        XCTAssertFalse(V4InicioBoletoLogica.puedeTransferir(boleto: usado, cuenta: ahoraMismo))
        XCTAssertFalse(V4InicioBoletoLogica.puedeTransferir(boleto: vigente, cuenta: .enCurso(haceMinutos: 5)))
        XCTAssertFalse(V4InicioBoletoLogica.puedeTransferir(boleto: nil, cuenta: ahoraMismo))
        // Le llegó por transferencia (la lista de órdenes está completa y no lo trae): no se puede volver a transferir.
        let recibida = PropiedadBoletos(folioPorBoleto: [:], propios: [], completa: true)
        XCTAssertFalse(V4InicioBoletoLogica.puedeTransferir(boleto: vigente, cuenta: ahoraMismo, propiedad: recibida))
        let propia = PropiedadBoletos(folioPorBoleto: [:], propios: ["t1"], completa: true)
        XCTAssertTrue(V4InicioBoletoLogica.puedeTransferir(boleto: vigente, cuenta: ahoraMismo, propiedad: propia))
    }

    // MARK: Portada

    private func arte(_ variantes: String, tipo: String = "commons") throws -> EventoArte {
        let json: String = """
        {"id":"ev","slug":"x","title":"Evento","startsAt":"2027-02-28T03:00:00.000Z","venue":{"name":"V","city":"C"},"minPriceAllIn":100,"offers":[],
         "artwork":{"version":1,"id":"abc","eventHue":38,"kind":"\(tipo)","credit":"Foto: A","focal":{"x":0.5,"y":0.2},"icon":"mic",
           "variants":{\(variantes)}}}
        """
        let ev: EventoCatalogo = try JSONDecoder().decode(EventoCatalogo.self, from: Data(json.utf8))
        return try XCTUnwrap(ev.artwork)
    }

    private func variante(_ nombre: String, ancho: Int, alto: Int) -> String {
        "\"\(nombre)\":{\"ratio\":\"\(ancho):\(alto)\",\"mode\":\"recorte\",\"clean\":{\"name\":\"\(nombre)-clean\",\"width\":\(ancho),\"height\":\(alto),\"jpg\":\"/media/art/abc/\(nombre)-clean.jpg\",\"widths\":[320,640]}}"
    }

    func testLaPortadaSigueElOrdenDeRecursos() throws {
        let vertical = try arte(variante("poster", ancho: 900, alto: 1200) + "," + variante("web", ancho: 1600, alto: 900))
        XCTAssertEqual(V4InicioBoletoLogica.modoDePortada(artwork: vertical, imagen: "/media/viejo.jpg"), .foto)
        let soloHorizontal = try arte(variante("web", ancho: 1600, alto: 900))
        XCTAssertEqual(V4InicioBoletoLogica.modoDePortada(artwork: soloHorizontal, imagen: "/media/viejo.jpg"), .banda)
        let soloCuadrada = try arte(variante("icon", ancho: 768, alto: 768))
        XCTAssertEqual(V4InicioBoletoLogica.modoDePortada(artwork: soloCuadrada, imagen: "/media/viejo.jpg"), .cartel)
        XCTAssertEqual(V4InicioBoletoLogica.modoDePortada(artwork: soloCuadrada, imagen: nil), .cartel, "el icono también sirve de cartel")
        let vacia = try arte("\"nada\":{}")
        XCTAssertEqual(V4InicioBoletoLogica.modoDePortada(artwork: vacia, imagen: nil), .sinImagen)
        let tipografia = try arte(variante("icon", ancho: 768, alto: 768), tipo: "tipografia")
        XCTAssertEqual(V4InicioBoletoLogica.modoDePortada(artwork: tipografia, imagen: "/media/viejo.jpg"), .sinImagen)
    }

    func testSinArteDelApiSeUsaLaImagenDeSiempreComoCartel() {
        XCTAssertEqual(V4InicioBoletoLogica.modoDePortada(artwork: nil, imagen: "/media/viejo.jpg"), .cartel)
        XCTAssertEqual(V4InicioBoletoLogica.modoDePortada(artwork: nil, imagen: nil), .sinImagen)
        XCTAssertEqual(V4InicioBoletoLogica.modoDePortada(artwork: nil, imagen: "   "), .sinImagen)
    }

    // MARK: Título

    func testElTituloBajaDe27AHastaElMinimoDe24YDespuesPasaDeRenglon() {
        let tam27 = V4InicioBoletoLogica.tamanoDelTitulo("Daniel Boaventura", columna: 400)
        XCTAssertEqual(tam27, 27)
        let angosto = V4InicioBoletoLogica.tamanoDelTitulo("Daniel Boaventura", columna: 60)
        XCTAssertEqual(angosto, 24, "no baja de 24 pt")
        XCTAssertEqual(V4InicioBoletoLogica.renglones("Daniel Boaventura", tam: 27, columna: 400), 1)
        XCTAssertGreaterThanOrEqual(V4InicioBoletoLogica.renglones("Daniel Boaventura", tam: 27, columna: 150), 2)
        XCTAssertGreaterThanOrEqual(V4InicioBoletoLogica.renglones("Festival Internacional de Jazz y Blues de Puebla", tam: 24, columna: 150), 3)
        XCTAssertEqual(V4InicioBoletoLogica.renglones("", tam: 24, columna: 150), 0)
    }

    func testElSubtituloSoloSeOcultaConTresRenglonesYBloqueGrande() {
        XCTAssertFalse(V4InicioBoletoLogica.ocultarSubtitulo(renglonesDelTitulo: 2, renglonesDelRecinto: 3))
        XCTAssertFalse(V4InicioBoletoLogica.ocultarSubtitulo(renglonesDelTitulo: 3, renglonesDelRecinto: 1))
        XCTAssertTrue(V4InicioBoletoLogica.ocultarSubtitulo(renglonesDelTitulo: 3, renglonesDelRecinto: 3))
    }

    // MARK: «Abrir QR»

    @MainActor
    func testAbrirQRPideElBoletoYLaAccionYLaLlamadaVieja_LasLimpia() {
        let nav = CompradorNavegacion()
        nav.irABoletos(abrirEvento: "ev1", boleto: "t1")
        XCTAssertEqual(nav.pestana, .boletos)
        XCTAssertEqual(nav.eventoParaAbrir, "ev1")
        XCTAssertEqual(nav.boletoParaAbrir, "t1")
        XCTAssertEqual(nav.accionParaAbrir, .verQR)
        nav.irABoletos(abrirEvento: "ev1", boleto: "t1", accion: .transferir)
        XCTAssertEqual(nav.accionParaAbrir, .transferir)
        // «Mis boletos» abre el evento, sin boleto ni hoja.
        nav.irABoletos(abrirEvento: "ev2")
        XCTAssertEqual(nav.eventoParaAbrir, "ev2")
        XCTAssertNil(nav.boletoParaAbrir)
        XCTAssertNil(nav.accionParaAbrir)
    }

    @MainActor
    func testBoletosArrancaConLaCarteraDeInicioSinPisarLoYaCargado() throws {
        let uno = try cartera("ev1", inicio: "2027-02-28T03:00:00.000Z", boletos: [try boleto("t1")])
        let otro = try cartera("ev2", inicio: "2027-03-28T03:00:00.000Z", boletos: [try boleto("t2")])
        let modelo = BoletosModelo()
        modelo.sembrar([], propiedad: .vacia)
        XCTAssertNil(modelo.cartera(eventoId: "ev1"), "sin boletos no hay nada que sembrar")
        modelo.sembrar([uno], propiedad: PropiedadBoletos(folioPorBoleto: [:], propios: ["t1"], completa: true))
        XCTAssertNotNil(modelo.cartera(eventoId: "ev1"))
        XCTAssertEqual(modelo.propiedad.propios, ["t1"])
        modelo.sembrar([otro], propiedad: .vacia)
        XCTAssertNil(modelo.cartera(eventoId: "ev2"), "no pisa lo que ya hay")
    }

    // MARK: Zona horaria del API

    func testElCatalogoLeeLaZonaHorariaDelRecinto() throws {
        let doble = """
        {"id":"e","slug":"s","title":"T","startsAt":"2027-02-28T03:00:00.000Z","venue":{"name":"V","city":"C","timezone":"America/Cancun"},"minPriceAllIn":1,"offers":[]}
        """
        XCTAssertEqual(try JSONDecoder().decode(EventoCatalogo.self, from: Data(doble.utf8)).timezone, "America/Cancun")
        let propio = """
        {"id":"e","slug":"s","title":"T","startsAt":"2027-02-28T03:00:00.000Z","timezone":"America/Tijuana","venue":{"name":"V"},"minPriceAllIn":1,"offers":[]}
        """
        XCTAssertEqual(try JSONDecoder().decode(EventoCatalogo.self, from: Data(propio.utf8)).timezone, "America/Tijuana")
        let ninguna = """
        {"id":"e","slug":"s","title":"T","startsAt":"2027-02-28T03:00:00.000Z","venue":{"name":"V"},"minPriceAllIn":1,"offers":[]}
        """
        XCTAssertNil(try JSONDecoder().decode(EventoCatalogo.self, from: Data(ninguna.utf8)).timezone)
    }

    // MARK: Cartel en tableta

    func testElCartelDeLaTarjetaCreceSoloEnTableta() {
        XCTAssertEqual(V4InicioBoletoLogica.escalaDelCartel(altoExtra: 0), 1)
        XCTAssertEqual(V4InicioBoletoLogica.escalaDelCartel(altoExtra: -38), 1)
        // Tableta horizontal (44 pt de más): crece, sin pasar de 1.8.
        let horizontal: CGFloat = V4InicioBoletoLogica.escalaDelCartel(altoExtra: 44)
        XCTAssertGreaterThan(horizontal, 1.5)
        XCTAssertLessThanOrEqual(horizontal, 1.8)
        // Tableta vertical (78 pt de más): el tope.
        XCTAssertEqual(V4InicioBoletoLogica.escalaDelCartel(altoExtra: 78), 1.8)
        // El cartel más grande sigue cabiendo en la cabeza de la tarjeta (247 pt + lo que crece, menos los 32 pt de aire).
        for extra in [CGFloat(44), CGFloat(78)] {
            let alto: CGFloat = 123 * V4InicioBoletoLogica.escalaDelCartel(altoExtra: extra)
            XCTAssertLessThanOrEqual(alto + 32, 208 + extra)
        }
    }


    func testEnLaPortadaElDiaNoRepiteLaHoraPeroUnaVentaSiLaConserva() {
        XCTAssertEqual(V4InicioLogica.urgenciaSinHora("Mañana 02:41"), "Mañana")
        XCTAssertEqual(V4InicioLogica.urgenciaSinHora("Hoy 20:00"), "Hoy")
        XCTAssertEqual(V4InicioLogica.urgenciaSinHora("Venta mañana 10:00"), "Venta mañana 10:00")
        XCTAssertEqual(V4InicioLogica.urgenciaSinHora("Agotado"), "Agotado")
    }
}
