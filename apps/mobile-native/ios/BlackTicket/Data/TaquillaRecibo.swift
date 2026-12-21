import Foundation

// T1 (dar el boleto), T3 (anular con PIN) y T4 (reenviar el recibo desde «Entregar»).
// Lógica pura y llamadas al API; sin SwiftUI para poder probarla (`TaquillaRecibosTests.swift`).
// Rutas reales: `taquilla/receipt/:orderId`, `taquilla/void` (controlador de taquilla-pos).

// MARK: Recibo de una venta (GET taquilla/receipt/:orderId)

/// Un boleto del recibo: el código impreso y su lugar («GA» o «sección-fila-asiento», con el tipo de comprador).
struct TaquillaReciboBoleto: Equatable, Identifiable {
    let codigo: String
    let lugar: String

    var id: String { return codigo }
}

extension TaquillaReciboBoleto: Decodable {
    private enum Llaves: String, CodingKey { case barcode, seatInfo }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Llaves.self)
        self.codigo = c.texto(.barcode) ?? ""
        self.lugar = c.texto(.seatInfo) ?? "GA"
    }
}

/// El recibo de la venta tal como lo arma el servidor (`generateReceipt`): folio «RCP-…», función, importes en PESOS,
/// forma de pago y un código por boleto. La hora es la de la VENTA, no la de la consulta.
struct TaquillaRecibo: Equatable {
    let folio: String
    let orderId: String
    let publicId: String
    let momento: String?
    let funcion: String
    let boletos: Int
    let subtotal: Double
    let cargos: Double
    let impuestos: Double
    let total: Double
    /// «CASH», «CARD», «MIXED» o «COMP».
    let metodo: String
    let recibido: Double?
    let cambio: Double?
    let codigos: [TaquillaReciboBoleto]
    /// Esta caja cobró la venta como mixta (lo anotó al cobrar): el API marca la orden `CASH` y el recibo diría «Efectivo».
    var mixtoLocal: Bool = false

    var esCortesia: Bool { return metodo.uppercased() == "COMP" }

    /// «Efectivo», «Tarjeta», «Mixto» o «Cortesía».
    var etiquetaMetodo: String {
        if mixtoLocal && metodo.uppercased() == "CASH" { return "Mixto" }
        switch metodo.uppercased() {
        case "CASH": return "Efectivo"
        case "CARD": return "Tarjeta"
        case "MIXED": return "Mixto"
        case "COMP": return "Cortesía"
        default: return metodo
        }
    }
}

extension TaquillaRecibo: Decodable {
    private enum Llaves: String, CodingKey {
        case receiptNumber, orderId, publicId, timestamp, eventName, quantity
        case subtotal, fees, taxes, total, paymentMethod, cashReceived, changeGiven, ticketCodes
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Llaves.self)
        let publicId: String = c.texto(.publicId) ?? ""
        self.publicId = publicId
        self.orderId = c.texto(.orderId) ?? ""
        let folio: String = c.texto(.receiptNumber) ?? ""
        self.folio = folio.isEmpty ? "RCP-\(publicId)" : folio
        self.momento = c.texto(.timestamp)
        self.funcion = c.texto(.eventName) ?? ""
        self.boletos = c.entero(.quantity) ?? 0
        self.subtotal = c.numero(.subtotal) ?? 0
        self.cargos = c.numero(.fees) ?? 0
        self.impuestos = c.numero(.taxes) ?? 0
        self.total = c.numero(.total) ?? 0
        self.metodo = c.texto(.paymentMethod) ?? ""
        self.recibido = c.numero(.cashReceived)
        self.cambio = c.numero(.changeGiven)
        self.codigos = c.lista(.ticketCodes, de: TaquillaReciboBoleto.self)
    }
}

// MARK: Anular (POST taquilla/void)

/// Respuesta de `POST taquilla/void`: `{orderId, publicId, status}`; «REFUNDED» si ya estaba cobrada.
struct TaquillaAnulada: Equatable {
    let orderId: String
    let folio: String
    let estado: String
}

extension TaquillaAnulada: Decodable {
    private enum Llaves: String, CodingKey { case orderId, publicId, status }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Llaves.self)
        self.orderId = c.texto(.orderId) ?? ""
        self.folio = c.texto(.publicId) ?? ""
        self.estado = c.texto(.status) ?? ""
    }
}

/// Motivos que el cajero puede elegir al anular: son los que de verdad pasan en el mostrador. El servidor guarda el
/// texto como nota del reembolso.
enum TaquillaMotivoAnulacion: String, CaseIterable, Identifiable {
    case error = "Error al cobrar"
    case arrepentido = "El comprador cambió de opinión"
    case funcion = "Se equivocó de función o zona"
    case otro = "Otro motivo"

    var id: String { return rawValue }
}

/// Reglas de la anulación que se prueban sin pantalla.
enum TaquillaAnular {

    /// Un PIN de gerente son 4 a 8 dígitos. Menos no es un PIN: no se manda al servidor (que limita los intentos).
    static func pinCompleto(_ pin: String) -> Bool {
        let digitos: String = TaquillaComprador.soloDigitos(pin)
        return digitos.count >= 4 && digitos.count <= 8
    }

    /// El texto que se guarda como motivo: el elegido y, si lo escribió, la nota.
    static func motivo(_ elegido: TaquillaMotivoAnulacion, nota: String) -> String {
        let limpia: String = nota.trimmingCharacters(in: .whitespacesAndNewlines)
        if limpia.isEmpty { return elegido.rawValue }
        return "\(elegido.rawValue): \(String(limpia.prefix(120)))"
    }

    /// ¿La anulación obliga a devolver dinero en el mostrador? Con cortesía o total en cero, no. Con tarjeta el dinero lo regresa el
    /// banco desde su terminal (no del cajón), pero igual hay algo que hacer: se avisa.
    static func hayQueDevolver(metodo: String?, total: Double) -> Bool {
        return total > 0 && metodo != "Cortesía"
    }

    /// Lo que se le dice al cajero cuando la venta ya quedó anulada.
    static func textoDeDevolucion(metodo: String?, total: Double) -> String {
        let importe: String = Formato.moneda(total, centavos: true)
        if !hayQueDevolver(metodo: metodo, total: total) {
            return "Los lugares ya están libres otra vez."
        }
        if metodo == "Tarjeta" {
            return "Los lugares ya están libres. Devuelve \(importe) a la tarjeta desde la terminal del banco."
        }
        if metodo == "Mixto" {
            return "Los lugares ya están libres. Devuelve el efectivo al comprador y la parte de tarjeta desde la terminal del banco (\(importe) en total)."
        }
        return "Devuelve \(importe) en efectivo al comprador. Los lugares ya están libres."
    }

    /// Aviso para la persona cuando el servidor no deja anular. Los mensajes del API vienen en inglés casi siempre.
    static func aviso(_ error: Error) -> String {
        guard let api = error as? ApiError else { return "No pudimos anular la venta. Inténtalo de nuevo." }
        let servidor: String = api.mensajeServidor ?? ""
        if api.codigo == 0 { return "Sin señal. Anular necesita conexión: no se anuló nada." }
        if servidor.contains("current shift") { return "Solo se anulan ventas del turno que está abierto." }
        if servidor.contains("Active session") { return "Abre la caja otra vez para poder anular." }
        if servidor.contains("another cashier") { return "Esa venta la hizo otro cajero. Pídele a un supervisor que la anule." }
        if servidor.contains("Cannot void order") { return "Esa venta ya no se puede anular: ya estaba anulada o reembolsada." }
        if servidor.contains("Order not found") { return "No encontramos esa venta." }
        return TaquillaErrores.aviso(error, porOmision: "No pudimos anular la venta. Inténtalo de nuevo.")
    }
}

extension TaquillaCuerpos {
    /// `POST taquilla/void`. El PIN de gerente viaja en la petición y nunca se guarda.
    static func anular(orderId: String, sessionId: String?, motivo: String, pin: String) -> [String: Any] {
        var cuerpo: [String: Any] = [
            "orderId": orderId,
            "managerPin": pin,
        ]
        if let sessionId, !sessionId.isEmpty { cuerpo["sessionId"] = sessionId }
        let razon: String = motivo.trimmingCharacters(in: .whitespacesAndNewlines)
        if !razon.isEmpty { cuerpo["reason"] = razon }
        return cuerpo
    }
}

/// Respuesta de `POST taquilla/orders/:orderId/share-link`: `{orderId, shareUrl}`.
struct TaquillaEnlaceOrden: Equatable {
    let orderId: String
    let enlace: String
}

extension TaquillaEnlaceOrden: Decodable {
    private enum Llaves: String, CodingKey { case orderId, shareUrl }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Llaves.self)
        self.orderId = c.texto(.orderId) ?? ""
        self.enlace = c.texto(.shareUrl) ?? ""
    }
}

/// Respuesta de `PATCH taquilla/orders/:orderId/buyer`: `{orderId, publicId, buyerEmail, buyerName, buyerPhone}`.
struct TaquillaCorreoPuesto: Equatable {
    let orderId: String
    let correo: String
}

extension TaquillaCorreoPuesto: Decodable {
    private enum Llaves: String, CodingKey { case orderId, buyerEmail }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Llaves.self)
        self.orderId = c.texto(.orderId) ?? ""
        self.correo = c.texto(.buyerEmail) ?? ""
    }
}

extension TaquillaServicio {

    /// `PATCH taquilla/orders/:orderId/buyer {email}`: pone o corrige el correo de una venta ya cobrada. Ahí le llega al comprador el
    /// código de 6 dígitos para ver sus QR. No manda los boletos: eso lo hace el cobro cuando ya traía correo. Devuelve el correo
    /// que quedó guardado.
    func ponerCorreo(orderId: String, correo: String) async throws -> String {
        let limpio: String = correo.trimmingCharacters(in: .whitespacesAndNewlines)
        let datos: Data = try await api.patch("taquilla/orders/\(orderId)/buyer", json: ["email": limpio])
        let respuesta: TaquillaCorreoPuesto = try api.decodificar(TaquillaCorreoPuesto.self, de: datos)
        return respuesta.correo.isEmpty ? limpio : respuesta.correo
    }

    /// `POST taquilla/orders/:orderId/share-link`: un enlace nuevo de la compra (`…/orders/{folio}?t=…`) para mandarlo por
    /// WhatsApp o correo. Solo ventas cobradas de la misma organización. El enlace anterior sigue valiendo 24 horas más.
    func enlaceDeLaOrden(orderId: String) async throws -> TaquillaEnlaceOrden {
        return try await api.post("taquilla/orders/\(orderId)/share-link", como: TaquillaEnlaceOrden.self)
    }

    /// `GET taquilla/receipt/:orderId?terminalId=`.
    func recibo(orderId: String, terminalId: String?) async throws -> TaquillaRecibo {
        var consulta: [String: String?] = [:]
        if let terminalId, !terminalId.isEmpty { consulta["terminalId"] = terminalId }
        let ruta: String = "taquilla/receipt/\(orderId)"
        var hecho: TaquillaRecibo = try await api.get(ruta, consulta: consulta, como: TaquillaRecibo.self)
        // Una venta cobrada mixta en esta caja: el recibo la dice «Mixto» aunque el API la marque en efectivo.
        if hecho.metodo.uppercased() == "CASH", TaquillaAlmacen().esMixto(orderId: orderId) { hecho.mixtoLocal = true }
        return hecho
    }

    /// `POST taquilla/void`: anula la venta (el servidor devuelve los lugares y crea el reembolso).
    func anular(orderId: String, sessionId: String?, motivo: String, pin: String) async throws -> TaquillaAnulada {
        let cuerpo: [String: Any] = TaquillaCuerpos.anular(orderId: orderId, sessionId: sessionId, motivo: motivo, pin: pin)
        return try await api.post("taquilla/void", json: cuerpo, como: TaquillaAnulada.self)
    }
}

// MARK: Dar el boleto (T1 y T4)

/// Lo que se le da al comprador: el texto del recibo (con los códigos) y la liga de su orden. Las ligas salen de la
/// web pública: el comprador entra a «Mis boletos» con el correo de la venta y ahí están los QR.
enum TaquillaCompartir {

    /// `<web>/orders/<publicId>`: la orden en la web pública. Sin `publicId` no hay liga.
    static func ligaDeOrden(publicId: String, base: URL = Configuracion.webBase) -> URL? {
        let limpio: String = publicId.trimmingCharacters(in: .whitespacesAndNewlines)
        if limpio.isEmpty { return nil }
        let origen: String = base.absoluteString.trimmingSlash()
        let codificado: String = limpio.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? limpio
        return URL(string: origen + "/orders/" + codificado)
    }

    /// Asunto corto para el correo: «Tus boletos · Concierto de Prueba».
    static func asunto(funcion: String) -> String {
        let nombre: String = funcion.trimmingCharacters(in: .whitespacesAndNewlines)
        return nombre.isEmpty ? "Tus boletos" : "Tus boletos · \(nombre)"
    }

    /// El enlace que mandó el servidor, como URL de verdad (http o https y con dominio); `nil` si no sirve.
    static func enlaceValido(_ texto: String?) -> URL? {
        let limpio: String = (texto ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        if limpio.isEmpty { return nil }
        guard let url = URL(string: limpio), let esquema = url.scheme?.lowercased(),
              esquema == "https" || esquema == "http", let host = url.host, !host.isEmpty
        else { return nil }
        return url
    }

    /// Lo que se sabe del correo de una venta. El código de 6 dígitos para ver los QR solo llega a un correo de verdad; desde el
    /// Corte no se sabe (el recibo del servidor no trae el correo) y el texto no lo promete.
    enum Correo: Equatable {
        case hay
        case noHay
        case sinSaber

        init(_ correo: String?, sabido: Bool = true) {
            if !sabido { self = .sinSaber } else { self = (correo?.isEmpty ?? true) ? .noHay : .hay }
        }
    }

    /// Lo que se le dice al comprador del código para ver los QR. El servidor lo manda al correo de la compra: sin correo no hay
    /// código y el texto no lo promete.
    static let lineaDelCodigo = "Para ver tus boletos con QR te llega un código de 6 dígitos al correo de la compra."
    static let lineaDelCodigoSiHayCorreo =
        "Para ver tus boletos con QR, si la compra tiene correo, te llega un código de 6 dígitos ahí."

    /// Una línea para el cajero cuando la venta no tiene correo: el comprador abre su compra pero no puede ver el QR.
    static let avisoSinCorreo = "Sin correo no puede ver sus QR: el código de 6 dígitos llega al correo de la compra."

    /// Reenvío desde el Corte, donde no se sabe si la venta tiene correo.
    static let avisoSinSaberElCorreo =
        "Para ver sus QR le llega un código de 6 dígitos al correo de la compra. Si no dejó correo, no podrá verlos."

    /// El texto que se manda por WhatsApp o correo. Sin «Generado con…»: solo lo que el comprador necesita. Los códigos
    /// van uno por renglón con su lugar; la liga, al final. `correo`: si la venta tiene un correo de verdad (ahí llega el código).
    static func texto(recibo: TaquillaRecibo, liga: URL?, correo: Correo = .hay) -> String {
        var lineas: [String] = []
        lineas.append(asunto(funcion: recibo.funcion))
        lineas.append("Folio \(recibo.folio)")
        let cantidad: String = recibo.boletos == 1 ? "1 boleto" : "\(recibo.boletos) boletos"
        let total: String = recibo.esCortesia ? "Cortesía" : Formato.moneda(recibo.total, centavos: true)
        lineas.append("\(cantidad) · \(total) · \(recibo.etiquetaMetodo)")
        if !recibo.codigos.isEmpty {
            lineas.append("")
            for boleto in recibo.codigos {
                let lugar: String = boleto.lugar.trimmingCharacters(in: .whitespacesAndNewlines)
                lineas.append(lugar.isEmpty || lugar == "GA" ? boleto.codigo : "\(boleto.codigo) · \(lugar)")
            }
        }
        agregarLiga(&lineas, liga: liga, correo: correo)
        return lineas.joined(separator: "\n")
    }

    /// Texto cuando todavía no hay recibo (lo que ya se sabe de la venta recién cobrada): folio y total.
    static func textoBreve(folio: String, boletos: Int, total: Double, liga: URL?, correo: Correo = .hay) -> String {
        var lineas: [String] = ["Tus boletos", "Folio \(folio)"]
        let cantidad: String = boletos == 1 ? "1 boleto" : "\(boletos) boletos"
        lineas.append("\(cantidad) · \(Formato.moneda(total, centavos: true))")
        agregarLiga(&lineas, liga: liga, correo: correo)
        return lineas.joined(separator: "\n")
    }

    private static func agregarLiga(_ lineas: inout [String], liga: URL?, correo: Correo) {
        guard let liga else { return }
        lineas.append("")
        lineas.append("Abre tu compra: \(liga.absoluteString)")
        switch correo {
        case .hay: lineas.append(lineaDelCodigo)
        case .sinSaber: lineas.append(lineaDelCodigoSiHayCorreo)
        case .noHay: break
        }
    }

    /// ¿La venta quedó con un correo de verdad? El servidor le manda los boletos solo (`order.confirmation`). Los correos de
    /// relleno de la taquilla no cuentan.
    static func correoRealDe(_ comprador: TaquillaComprador) -> String? {
        let correo: String = comprador.correo.trimmingCharacters(in: .whitespacesAndNewlines)
        if correo.isEmpty || !TaquillaComprador.correoValido(correo) { return nil }
        if correo.lowercased().hasSuffix("@pos.boletera.local") { return nil }
        return correo
    }
}
