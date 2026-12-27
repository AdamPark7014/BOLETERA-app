import Foundation

// Modelos de la taquilla (punto de venta en caja). Se leen del API de `taquilla-pos`:
// `apps/api/src/modules/taquilla-pos/taquilla-pos.controller.ts` y `taquilla-pos.service.ts`.
// Los importes que manda el API están en PESOS (no en centavos): `Prisma.Decimal` salido como
// número o como texto («720.00»), por eso se leen con `numero(_:)` de `JSONFlexible.swift`.

// MARK: Lectura tolerante de listas

/// Lista del API que no falla si no es lista o si un elemento viene mal: los malos se saltan.
struct TaquillaLista<Elemento: Decodable>: Decodable {
    let elementos: [Elemento]

    init(from decoder: Decoder) throws {
        var salida: [Elemento] = []
        if var contenedor = try? decoder.unkeyedContainer() {
            while !contenedor.isAtEnd {
                let antes = contenedor.currentIndex
                if let elemento = try? contenedor.decode(Elemento.self) {
                    salida.append(elemento)
                } else {
                    // Avanza el cursor sin interpretar el elemento dañado.
                    _ = try? contenedor.decode(TaquillaElementoIgnorado.self)
                    if contenedor.currentIndex == antes { break }
                }
            }
        }
        self.elementos = salida
    }
}

private struct TaquillaElementoIgnorado: Decodable {
    init(from decoder: Decoder) throws {}
}

func taquillaFalta(_ decoder: Decoder, _ campo: String) -> DecodingError {
    return DecodingError.dataCorrupted(
        DecodingError.Context(codingPath: decoder.codingPath, debugDescription: "Falta \(campo)")
    )
}

// MARK: Funciones a la venta (GET taquilla/events)

/// Zona o precio de una función. Sale de `offers` (service `listPosEvents`, L130).
struct TaquillaOferta: Equatable, Identifiable {
    let id: String
    let nombre: String
    /// Precio base en pesos. El total real (cargos, IVA, descuentos) lo calcula el API al cotizar.
    let precio: Double
    /// Boletos libres; `nil` = el servidor no lo dijo.
    let libres: Int?
    let disponible: Bool
    /// La zona tal como la nombra el API (`zone`): con ella el plano de asientos une cada sección con su oferta (T7).
    var zona: String? = nil
    /// Cupo total de la zona (`totalQuantity`); con `libres` dibuja la barra de ocupación. `nil` = el servidor no lo dijo.
    var cupoTotal: Int? = nil

    var agotada: Bool {
        if !disponible { return true }
        if let libres { return libres <= 0 }
        return false
    }

    /// La más barata primero (igual que la taquilla web y Android); a igual precio, por nombre.
    static func ordenadas(_ ofertas: [TaquillaOferta]) -> [TaquillaOferta] {
        return ofertas.sorted { (a: TaquillaOferta, b: TaquillaOferta) -> Bool in
            if a.precio != b.precio { return a.precio < b.precio }
            return a.nombre.lowercased() < b.nombre.lowercased()
        }
    }
}

extension TaquillaOferta: Decodable {
    private enum Llaves: String, CodingKey {
        case id, name, zone, basePrice, remainingQuantity, isAvailable, totalQuantity
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Llaves.self)
        guard let id = c.texto(.id) else { throw taquillaFalta(decoder, "id") }
        self.id = id
        self.nombre = c.texto(.name) ?? c.texto(.zone) ?? "General"
        self.precio = c.numero(.basePrice) ?? 0
        self.libres = c.entero(.remainingQuantity)
        self.disponible = c.booleano(.isAvailable) ?? true
        self.zona = c.texto(.zone)
        self.cupoTotal = c.entero(.totalQuantity)
    }
}

/// Tipo de comprador (Niño, INAPAM, Estudiante…): un descuento sobre el precio general de la zona.
/// Sale de `buyerTypes` (service L143). `zonas` vacío = aplica a todas las zonas.
struct TaquillaTipoComprador: Equatable, Identifiable {
    let id: String
    let nombre: String
    /// 1 a 100: porcentaje que se descuenta del precio general.
    let descuento: Int
    let zonas: [String]
    /// Máximo de boletos de este tipo por compra; `nil` = sin tope.
    let maximo: Int?
    /// Solo se vende con al menos un boleto general en la misma compra (niños con un adulto).
    let requiereGeneral: Bool
    /// Lo que la puerta revisa («Credencial INAPAM vigente»).
    let notaPuerta: String?

    func aplicaA(_ ofertaId: String) -> Bool {
        return zonas.isEmpty || zonas.contains(ofertaId)
    }
}

extension TaquillaTipoComprador: Decodable {
    private enum Llaves: String, CodingKey {
        case id, name, discountPercent, offerIds, maxPerOrder, requiresGeneral, doorNote
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Llaves.self)
        guard let id = c.texto(.id) else { throw taquillaFalta(decoder, "id") }
        guard let nombre = c.texto(.name) else { throw taquillaFalta(decoder, "name") }
        self.id = id
        self.nombre = nombre
        self.descuento = c.entero(.discountPercent) ?? 0
        let zonas: [String] = c.lista(.offerIds, de: String.self)
        self.zonas = zonas.filter { !$0.isEmpty }
        if let tope = c.entero(.maxPerOrder), tope > 0 {
            self.maximo = tope
        } else {
            self.maximo = nil
        }
        self.requiereGeneral = c.booleano(.requiresGeneral) ?? false
        self.notaPuerta = c.texto(.doorNote)
    }
}

/// Función (evento) a la venta en esta taquilla, con sus zonas y sus tipos de comprador.
struct TaquillaFuncion: Equatable, Identifiable {
    let id: String
    let titulo: String
    let inicio: String?
    let recinto: String?
    let ofertas: [TaquillaOferta]
    let tipos: [TaquillaTipoComprador]
    /// El cartel y el banner del evento (rutas del API); opcionales: la miniatura solo sale si llegan.
    var imagen: String? = nil
    var banner: String? = nil
    /// La zona horaria del evento (`timezone` o, si falta, la de su recinto); `nil` = Ciudad de México.
    var zona: String? = nil

    /// «sáb 12 dic · 9:00 p. m. · Auditorio»; con un recinto fuera de la Ciudad de México, «· hora de Cancún» tras la hora.
    var detalle: String {
        var partes: [String] = []
        if inicio != nil { partes.append(Formato.fechaHoraDelEvento(inicio, zonaId: zona)) }
        if let recinto { partes.append(recinto) }
        return partes.joined(separator: " · ")
    }

    /// Lo próximo primero; sin fecha, al final.
    static func ordenadas(_ lista: [TaquillaFuncion]) -> [TaquillaFuncion] {
        return lista.sorted { (a: TaquillaFuncion, b: TaquillaFuncion) -> Bool in
            let fa: Double = Formato.fecha(a.inicio)?.timeIntervalSince1970 ?? Double.greatestFiniteMagnitude
            let fb: Double = Formato.fecha(b.inicio)?.timeIntervalSince1970 ?? Double.greatestFiniteMagnitude
            return fa < fb
        }
    }
}

extension TaquillaFuncion: Decodable {
    private enum Llaves: String, CodingKey {
        case id, title, startsAt, venue, offers, buyerTypes, image, bannerImage, timezone
    }

    private struct Recinto: Decodable {
        let name: String?
        let timezone: String?
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Llaves.self)
        guard let id = c.texto(.id) else { throw taquillaFalta(decoder, "id") }
        self.id = id
        self.titulo = c.texto(.title) ?? "Función"
        self.inicio = c.texto(.startsAt)
        let recinto: Recinto? = c.objeto(.venue, de: Recinto.self)
        let nombreRecinto: String? = recinto?.name?.trimmingCharacters(in: .whitespacesAndNewlines)
        if let nombreRecinto, !nombreRecinto.isEmpty {
            self.recinto = nombreRecinto
        } else {
            self.recinto = nil
        }
        let ofertas: [TaquillaOferta] = c.lista(.offers, de: TaquillaOferta.self)
        self.ofertas = TaquillaOferta.ordenadas(ofertas)
        self.tipos = c.lista(.buyerTypes, de: TaquillaTipoComprador.self)
        self.imagen = c.texto(.image)
        self.banner = c.texto(.bannerImage)
        // La zona del evento manda; si falta, la de su recinto; sin ninguna, la hora de la Ciudad de México.
        let propia: String? = c.texto(.timezone)?.trimmingCharacters(in: .whitespacesAndNewlines)
        let delRecinto: String? = recinto?.timezone?.trimmingCharacters(in: .whitespacesAndNewlines)
        if let propia, !propia.isEmpty {
            self.zona = propia
        } else if let delRecinto, !delRecinto.isEmpty {
            self.zona = delRecinto
        } else {
            self.zona = nil
        }
    }
}

// MARK: Cotización (POST pricing/calculate-cart)

/// Lo que cobrará el servidor por la venta armada (cargos, IVA y descuentos incluidos).
struct TaquillaCotizacion: Equatable {
    let subtotal: Double
    let cargos: Double
    let impuestos: Double
    let total: Double
    let descuento: Double
    /// `methodTotals` y `methodSavings` del servidor, tal cual; vacíos cuando todas las formas cuestan igual.
    var porForma: [String: Double] = [:]
    var ahorros: [String: Double] = [:]
    /// Del ensayo de un mixto: lo que queda en efectivo (`cashDue`) y si las dos partes suman el total (`partsMatch`).
    var cashDue: Double? = nil
    var partesCuadran: Bool = true
}

extension TaquillaCotizacion: Decodable {
    private enum Llaves: String, CodingKey {
        case subtotal, fees, taxes, total, discount, methodTotals, methodSavings, cashDue, partsMatch
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Llaves.self)
        guard let total = c.numero(.total) else { throw taquillaFalta(decoder, "total") }
        self.total = total
        self.subtotal = c.numero(.subtotal) ?? 0
        self.cargos = c.numero(.fees) ?? 0
        self.impuestos = c.numero(.taxes) ?? 0
        self.descuento = c.numero(.discount) ?? 0
        func porFormaDe(_ campo: Llaves) -> [String: Double] {
            var montos: [String: Double] = [:]
            guard let formas = try? c.nestedContainer(keyedBy: ClaveDinamica.self, forKey: campo) else { return montos }
            for llave in formas.allKeys {
                if let monto = formas.numero(llave) { montos[llave.stringValue.uppercased()] = monto }
            }
            return montos
        }
        self.porForma = porFormaDe(.methodTotals)
        self.ahorros = porFormaDe(.methodSavings)
        self.cashDue = c.numero(.cashDue)
        self.partesCuadran = c.booleano(.partsMatch) ?? true
    }
}

// MARK: Terminal y turno (init-org, session/start)

/// Terminal de la organización (service `initializeTerminal`, L20). Del objeto Prisma solo se leen `id` y `name`.
struct TaquillaTerminal: Equatable {
    let id: String
    let nombre: String
}

extension TaquillaTerminal: Decodable {
    private enum Llaves: String, CodingKey { case id, name }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Llaves.self)
        guard let id = c.texto(.id) else { throw taquillaFalta(decoder, "id") }
        self.id = id
        self.nombre = c.texto(.name) ?? "Caja 1"
    }
}

/// Respuesta de `POST session/start` (service L52): `{sessionId,status,startedAt,openingCash,resumed}`.
struct TaquillaTurnoAbierto: Equatable {
    let sessionId: String
    let fondo: Double
    /// `true` si ya había un turno activo de este cajero en esta terminal y se retomó.
    let retomado: Bool
    let inicio: String?
}

extension TaquillaTurnoAbierto: Decodable {
    private enum Llaves: String, CodingKey { case sessionId, openingCash, resumed, startedAt }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Llaves.self)
        guard let sessionId = c.texto(.sessionId) else { throw taquillaFalta(decoder, "sessionId") }
        self.sessionId = sessionId
        self.fondo = c.numero(.openingCash) ?? 0
        self.retomado = c.booleano(.resumed) ?? false
        self.inicio = c.texto(.startedAt)
    }
}

// MARK: Cobro (POST checkout)

/// Respuesta de `POST checkout` (service `quickCheckout`, L358). Se lee SIN fallar: si el servidor
/// contestó 2xx la orden ya existe, y la app no debe tratarlo como cobro fallido.
struct TaquillaCobro: Equatable {
    let orderId: String
    /// Folio corto de la orden (`publicId`).
    let folio: String
    let total: Double
    let boletos: Int
    let metodo: String
    let recibido: Double?
    let cambio: Double?
    let cortesia: Bool
    /// Lo que debe haber en efectivo en esta venta (total menos la parte de tarjeta), calculado por el servidor. Opcional: una
    /// API anterior no lo manda. En un mixto puede salir distinto de lo que se tecleó cuando el total real cambió.
    var cashDue: Double? = nil
    /// `{WEB_URL}/orders/{publicId}?t=…`: la compra del cliente, lista para mandarla por WhatsApp o correo. `nil` si el cobro fue
    /// una repetición (el texto del token solo existe al crear la orden): se pide uno nuevo con `taquilla/orders/:id/share-link`.
    var shareUrl: String? = nil
    /// `status` de la orden («COMPLETED»…), si el servidor lo manda.
    var estado: String? = nil
}

extension TaquillaCobro: Decodable {
    private enum Llaves: String, CodingKey {
        case orderId, publicId, total, quantity, paymentMethod, cashReceived, changeGiven, isComp, cashDue, shareUrl, status
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Llaves.self)
        let orderId = c.texto(.orderId) ?? ""
        self.orderId = orderId
        self.folio = c.texto(.publicId) ?? orderId
        self.total = c.numero(.total) ?? 0
        self.boletos = c.entero(.quantity) ?? 0
        self.metodo = c.texto(.paymentMethod) ?? ""
        self.recibido = c.numero(.cashReceived)
        self.cambio = c.numero(.changeGiven)
        self.cortesia = c.booleano(.isComp) ?? false
        self.cashDue = c.numero(.cashDue)
        let enlace: String? = c.texto(.shareUrl)
        self.shareUrl = (enlace?.isEmpty ?? true) ? nil : enlace
        self.estado = c.texto(.status)
    }
}

// MARK: Corte (GET session/summary, POST session/end)

/// Una venta del turno (`recentSales`, service L857).
/// Una zona de una venta reciente (`recentSales[].zones[]`): cuántos boletos de esa zona llevó la orden.
struct TaquillaVentaZona: Equatable, Decodable {
    let nombre: String
    let cantidad: Int

    private enum Llaves: String, CodingKey { case name, quantity }

    init(nombre: String, cantidad: Int) {
        self.nombre = nombre
        self.cantidad = cantidad
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Llaves.self)
        guard let nombre = c.texto(.name)?.trimmingCharacters(in: .whitespacesAndNewlines), !nombre.isEmpty else {
            throw taquillaFalta(decoder, "name")
        }
        self.nombre = nombre
        self.cantidad = c.entero(.quantity) ?? 0
    }
}

/// Una parte del pago de una venta reciente (`recentSales[].paymentParts[]`): «CASH» o «CARD» y cuánto.
struct TaquillaVentaParte: Equatable, Decodable {
    let metodo: String
    let monto: Double

    private enum Llaves: String, CodingKey { case method, amount }

    init(metodo: String, monto: Double) {
        self.metodo = metodo.uppercased()
        self.monto = monto
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Llaves.self)
        self.metodo = (c.texto(.method) ?? "").uppercased()
        self.monto = c.numero(.amount) ?? 0
    }
}

struct TaquillaVentaReciente: Equatable, Identifiable {
    let id: String
    let folio: String
    let funcion: String
    let total: Double
    let metodo: String
    let boletos: Int
    let creada: String?
    let cortesia: Bool
    /// El correo de VERDAD de la compra (`buyerEmail` del corte); `nil` si se vendió sin correo.
    var correo: String? = nil
    /// El servidor mandó la llave `buyerEmail` (aunque venga vacía): con ella se sabe que «sin correo» es verdad. Un servidor viejo
    /// no la manda y entonces no se sabe.
    var correoSabido: Bool = false
    /// `zoneName` de la venta («Platea baja» o «Platea baja + Luneta»); `nil` con un API anterior o sin dato.
    var zonaNombre: String? = nil
    /// `zones`: las zonas de la orden, la de más boletos primero; vacío con un API anterior o sin dato.
    var zonas: [TaquillaVentaZona] = []
    /// `paymentParts`: cuánto fue en efectivo y cuánto con tarjeta; vacío si el API no lo manda (hoy marca la orden mixta como `CASH`).
    var partes: [TaquillaVentaParte] = []
    /// Esta caja la cobró como mixta (lo anotó al cobrar): mientras el API no mande `paymentParts`, evita rotularla «Efectivo».
    var mixtoLocal: Bool = false

    /// Parte en efectivo y parte con tarjeta. Manda lo que dice el servidor (`paymentParts`: una venta mixta trae dos partes con
    /// monto); la marca de esta caja solo vale cuando la respuesta no trae partes (API anterior o venta guardada sin señal).
    var esMixto: Bool {
        if cortesia { return false }
        if partes.isEmpty { return mixtoLocal }
        let efectivo: Double = partes.filter { (p: TaquillaVentaParte) -> Bool in p.metodo == "CASH" }.reduce(0) { $0 + $1.monto }
        let tarjeta: Double = partes.filter { (p: TaquillaVentaParte) -> Bool in p.metodo == "CARD" }.reduce(0) { $0 + $1.monto }
        return efectivo > 0.004 && tarjeta > 0.004
    }

    /// «$100 ef. + $467 tj.» de una venta mixta, igual que en Android; `nil` si no es mixta o el servidor no mandó cuánto fue de cada una.
    var repartoMixto: String? {
        guard esMixto, !partes.isEmpty else { return nil }
        let efectivo: Double = partes.filter { (p: TaquillaVentaParte) -> Bool in p.metodo == "CASH" }.reduce(0) { $0 + $1.monto }
        let tarjeta: Double = partes.filter { (p: TaquillaVentaParte) -> Bool in p.metodo == "CARD" }.reduce(0) { $0 + $1.monto }
        return TaquillaDinero.billete(efectivo) + " ef. + " + TaquillaDinero.billete(tarjeta) + " tj."
    }

    /// «Efectivo», «Tarjeta», «Mixto» o «Cortesía»; `nil` si el método no se conoce.
    var etiquetaMetodo: String? {
        if cortesia { return "Cortesía" }
        if esMixto { return "Mixto" }
        switch metodo.uppercased() {
        case "CASH": return "Efectivo"
        case "CARD": return "Tarjeta"
        case "COMP": return "Cortesía"
        default: return nil
        }
    }
}

extension TaquillaVentaReciente: Decodable {
    private enum Llaves: String, CodingKey {
        case orderId, publicId, eventTitle, total, paymentMethod, quantity, createdAt, isComp, buyerEmail, zoneName, zones, paymentParts
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Llaves.self)
        guard let id = c.texto(.orderId) ?? c.texto(.publicId) else { throw taquillaFalta(decoder, "orderId") }
        self.id = id
        self.folio = c.texto(.publicId) ?? id
        self.funcion = c.texto(.eventTitle) ?? ""
        self.total = c.numero(.total) ?? 0
        self.metodo = c.texto(.paymentMethod) ?? ""
        self.boletos = c.entero(.quantity) ?? 0
        self.creada = c.texto(.createdAt)
        self.cortesia = c.booleano(.isComp) ?? false
        self.correoSabido = c.contains(.buyerEmail)
        let zona: String? = c.texto(.zoneName)?.trimmingCharacters(in: .whitespacesAndNewlines)
        self.zonaNombre = (zona?.isEmpty ?? true) ? nil : zona
        self.zonas = c.lista(.zones, de: TaquillaVentaZona.self)
        self.partes = c.lista(.paymentParts, de: TaquillaVentaParte.self)
        let correo: String? = c.texto(.buyerEmail)?.trimmingCharacters(in: .whitespacesAndNewlines)
        if let correo, !correo.isEmpty, !correo.lowercased().hasSuffix("@pos.boletera.local") {
            self.correo = correo
        } else {
            self.correo = nil
        }
    }
}

/// Resumen vivo del turno (service `getSessionSummary`, L754).
struct TaquillaResumen: Equatable {
    let transacciones: Int
    let ventaTotal: Double
    let efectivo: Double
    let tarjeta: Double
    let cortesias: Int
    let fondo: Double
    let retiros: Double
    /// Efectivo que debe haber en caja: fondo + ventas en efectivo − retiros.
    let efectivoEsperado: Double
    /// Descuadre (pesos) a partir del cual el cierre pide el PIN de gerente.
    let umbralPin: Double
    let inicio: String?
    let recientes: [TaquillaVentaReciente]
    /// Efectivo ya cobrado de ventas que no tienen boletos (lo dice el API).
    var efectivoSinBoleto: Double = 0
    /// Lo que salió del cajón en este turno: ya está restado de «debe haber».
    var devueltoEnCaja: Double = 0
    /// Lo que un gerente todavía no registra, en pesos, y de cuántas ventas.
    var devolucionesPorRegistrar: Double = 0
    var devolucionesPorRegistrarCuantas: Int = 0
    /// Cuántas se devolvieron con un toque, sin PIN.
    var devolucionesSinPin: Int = 0
}

extension TaquillaResumen: Decodable {
    private enum Llaves: String, CodingKey {
        case totalTransactions, totalRevenue, cashSales, cardSales, compCount, openingCash
        case dropsTotal, expectedCash, cashVariancePinThreshold, startTime, recentSales, efectivoSinBoleto
        case devueltoEnCaja, devolucionesPorRegistrar, devolucionesPorRegistrarCuantas, devolucionesSinPin
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Llaves.self)
        self.transacciones = c.entero(.totalTransactions) ?? 0
        self.ventaTotal = c.numero(.totalRevenue) ?? 0
        self.efectivo = c.numero(.cashSales) ?? 0
        self.tarjeta = c.numero(.cardSales) ?? 0
        self.cortesias = c.entero(.compCount) ?? 0
        self.fondo = c.numero(.openingCash) ?? 0
        self.retiros = c.numero(.dropsTotal) ?? 0
        self.efectivoEsperado = c.numero(.expectedCash) ?? 0
        self.umbralPin = c.numero(.cashVariancePinThreshold) ?? 50
        self.inicio = c.texto(.startTime)
        self.recientes = c.lista(.recentSales, de: TaquillaVentaReciente.self)
        self.efectivoSinBoleto = c.numero(.efectivoSinBoleto) ?? 0
        self.devueltoEnCaja = c.numero(.devueltoEnCaja) ?? 0
        self.devolucionesPorRegistrar = c.numero(.devolucionesPorRegistrar) ?? 0
        self.devolucionesPorRegistrarCuantas = c.entero(.devolucionesPorRegistrarCuantas) ?? 0
        self.devolucionesSinPin = c.entero(.devolucionesSinPin) ?? 0
    }
}

/// Reporte que devuelve `POST session/end` (service `endCashierSession`, L898).
struct TaquillaCierre: Equatable {
    let esperado: Double
    let contado: Double
    /// Contado − esperado: positivo = sobra, negativo = falta.
    let diferencia: Double
    let ventaTotal: Double
    let transacciones: Int
    let efectivo: Double
    let tarjeta: Double
    let fondo: Double
    let inicio: String?
    let fin: String?
}

extension TaquillaCierre: Decodable {
    private enum Llaves: String, CodingKey {
        case expectedCash, closingCashCounted, variance, totalRevenue, totalTransactions
        case cashSales, cardSales, openingCash, startTime, endTime
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Llaves.self)
        let esperado: Double = c.numero(.expectedCash) ?? 0
        let contado: Double = c.numero(.closingCashCounted) ?? esperado
        self.esperado = esperado
        self.contado = contado
        self.diferencia = c.numero(.variance) ?? (contado - esperado)
        self.ventaTotal = c.numero(.totalRevenue) ?? 0
        self.transacciones = c.entero(.totalTransactions) ?? 0
        self.efectivo = c.numero(.cashSales) ?? 0
        self.tarjeta = c.numero(.cardSales) ?? 0
        self.fondo = c.numero(.openingCash) ?? 0
        self.inicio = c.texto(.startTime)
        self.fin = c.texto(.endTime)
    }
}

// MARK: Entregar (POST willcall/lookup y willcall/fulfill)

struct TaquillaBoleto: Equatable {
    let codigo: String
    let estado: String
    /// «GA» (entrada general) o «sección-fila-asiento».
    let lugar: String

    var esGeneral: Bool { return lugar == "GA" }
}

extension TaquillaBoleto: Decodable {
    private enum Llaves: String, CodingKey { case code, status, seatInfo }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Llaves.self)
        self.codigo = c.texto(.code) ?? ""
        self.estado = c.texto(.status) ?? ""
        self.lugar = c.texto(.seatInfo) ?? "GA"
    }
}

/// Orden encontrada al buscar para entregar (service `willcallLookup`, L981).
struct TaquillaOrden: Equatable, Identifiable {
    /// `orderId`.
    let id: String
    let folio: String
    let comprador: String
    let correo: String?
    let total: Double
    let funcion: String
    let inicioFuncion: String?
    let canal: String?
    /// Cuándo se entregó (`pickedUpAt`); `nil` = todavía no.
    let entregadaEn: String?
    /// Quién la entregó (`pickedUpBy`): el servidor guarda el id del cajero.
    let entregadaPor: String?
    let boletos: [TaquillaBoleto]

    var entregada: Bool { return entregadaEn != nil }

    /// La misma orden ya marcada como entregada (para refrescar la lista sin volver a buscar).
    func conEntrega(en: String, por: String?) -> TaquillaOrden {
        return TaquillaOrden(
            id: id, folio: folio, comprador: comprador, correo: correo, total: total,
            funcion: funcion, inicioFuncion: inicioFuncion, canal: canal,
            entregadaEn: en, entregadaPor: por, boletos: boletos
        )
    }

    /// «Entregada · 6:42 p. m. · por ti». El servidor solo guarda el id del cajero: si es el de esta
    /// cuenta dice «por ti»; si es el de otra persona, «por otro cajero» (sin enseñar el id).
    func textoDeEntrega(usuarioId: String) -> String? {
        guard let cuando = entregadaEn else { return nil }
        var partes: [String] = ["Entregada"]
        let hora = Formato.hora(iso: cuando)
        if !hora.isEmpty { partes.append(hora) }
        if let por = TaquillaOrden.quienEntrego(entregadaPor, usuarioId: usuarioId) {
            partes.append("por \(por)")
        }
        return partes.joined(separator: " · ")
    }

    static func quienEntrego(_ entregadaPor: String?, usuarioId: String) -> String? {
        guard let por = entregadaPor?.trimmingCharacters(in: .whitespacesAndNewlines), !por.isEmpty else { return nil }
        if por == usuarioId { return "ti" }
        // Un nombre o un correo se enseñan; un identificador interno, no.
        if por.contains(" ") || por.contains("@") { return por }
        return "otro cajero"
    }
}

extension TaquillaOrden: Decodable {
    private enum Llaves: String, CodingKey {
        case orderId, publicId, buyerName, buyerEmail, total, eventTitle, eventStartsAt
        case channel, pickedUpAt, pickedUpBy, tickets
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Llaves.self)
        guard let id = c.texto(.orderId) else { throw taquillaFalta(decoder, "orderId") }
        self.id = id
        self.folio = c.texto(.publicId) ?? ""
        self.comprador = c.texto(.buyerName) ?? "Sin nombre"
        // Las ventas de taquilla sin correo llevan uno inventado (`taquilla+<terminal>@pos.boletera.local`).
        let correo: String? = c.texto(.buyerEmail)
        if let correo, !correo.lowercased().hasSuffix("@pos.boletera.local") {
            self.correo = correo
        } else {
            self.correo = nil
        }
        self.total = c.numero(.total) ?? 0
        self.funcion = c.texto(.eventTitle) ?? ""
        self.inicioFuncion = c.texto(.eventStartsAt)
        self.canal = c.texto(.channel)
        self.entregadaEn = c.texto(.pickedUpAt)
        self.entregadaPor = c.texto(.pickedUpBy)
        self.boletos = c.lista(.tickets, de: TaquillaBoleto.self)
    }
}

/// Respuesta de `POST willcall/fulfill` (service L1036): `{orderId, publicId, ...posOps}`.
struct TaquillaEntrega: Equatable {
    let orderId: String
    let folio: String
    let entregadaEn: String?
    let entregadaPor: String?
}

extension TaquillaEntrega: Decodable {
    private enum Llaves: String, CodingKey { case orderId, publicId, pickedUpAt, pickedUpBy }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Llaves.self)
        self.orderId = c.texto(.orderId) ?? ""
        self.folio = c.texto(.publicId) ?? ""
        self.entregadaEn = c.texto(.pickedUpAt)
        self.entregadaPor = c.texto(.pickedUpBy)
    }
}
