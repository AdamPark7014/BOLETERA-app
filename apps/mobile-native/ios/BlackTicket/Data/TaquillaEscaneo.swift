import Foundation

// T9 · Entregar con la cámara. Lógica pura (sin SwiftUI) para entender lo que lee el lector y la llamada que resuelve un
// boleto a su orden. Se prueba en `TaquillaEntregarV2Tests.swift`.
//
// Lo que puede traer un código en la taquilla:
//   · la liga de la orden en la web, `<web>/orders/<publicId>` (la que manda el recibo y la que muestra «Mostrar QR»);
//   · el folio del recibo, «RCP-ORD-…», o el folio de la orden, «ORD-…»;
//   · el código impreso de un boleto (el servidor lo busca en la orden con `willcall/lookup`);
//   · el QR firmado de un boleto, JSON compacto `{t,e,s}` (`access.service.ts · parseQrPayload`): `t` es el ID del
//     boleto, `e` y `s` son la época y la firma. La firma la valida SOLO el servidor de la puerta: aquí no se valida nada,
//     solo se le pregunta al servidor a qué orden pertenece ese boleto (`POST taquilla/scan`).

// MARK: Qué es lo leído

/// Lo que se entendió de un código leído con la cámara.
enum TaquillaEscaneoCarga: Equatable {
    /// Ya sirve para el buscador: el folio de la orden o el código de un boleto.
    case buscar(String)
    /// El QR firmado de un boleto: este es el ID del boleto (`t`). Hay que preguntar al servidor cuál es su orden.
    case boleto(String)
    /// No es de una orden ni de un boleto.
    case ilegible
}

enum TaquillaEscaneo {

    /// Un código más largo que esto no es de un boleto ni de una orden.
    static let largoMaximo: Int = 2_000
    /// El servidor pide al menos 2 letras o números para buscar.
    static let largoMinimo: Int = 2
    /// Un ID o folio no llega a esto.
    static let largoMaximoDeFolio: Int = 128

    /// Entiende lo que leyó la cámara. No consulta nada.
    static func interpretar(_ leido: String) -> TaquillaEscaneoCarga {
        let texto: String = leido.trimmingCharacters(in: .whitespacesAndNewlines)
        if texto.isEmpty || texto.count > largoMaximo { return .ilegible }
        if texto.hasPrefix("{") { return interpretarFirmado(texto) }
        if texto.contains("/") { return interpretarLiga(texto) }
        return interpretarCodigo(texto)
    }

    /// El texto que se escribe en el buscador si el código ya es de una orden o de un código de boleto; `nil` si no sirve
    /// para buscar (un QR firmado necesita preguntarle antes al servidor, y cualquier otra cosa no es de la taquilla).
    static func textoParaBuscar(_ cargaUtil: String) -> String? {
        if case .buscar(let texto) = interpretar(cargaUtil) { return texto }
        return nil
    }

    /// El ID del boleto de un QR firmado `{t,e,s}`; `nil` si no es uno.
    static func idDeBoleto(_ cargaUtil: String) -> String? {
        if case .boleto(let id) = interpretar(cargaUtil) { return id }
        return nil
    }

    // MARK: Formas del código

    /// `{t,e,s}`: lo único que sirve es `t`, el ID del boleto. Sin `t` de texto no es un boleto.
    private static func interpretarFirmado(_ texto: String) -> TaquillaEscaneoCarga {
        guard let datos = texto.data(using: .utf8),
              let objeto = try? JSONSerialization.jsonObject(with: datos),
              let diccionario = objeto as? [String: Any],
              let t = diccionario["t"] as? String
        else { return .ilegible }
        let id: String = t.trimmingCharacters(in: .whitespacesAndNewlines)
        if id.isEmpty || id.count > largoMaximoDeFolio { return .ilegible }
        return .boleto(id)
    }

    /// `https://…/orders/<publicId>` (con o sin esquema, con o sin `?` ni `#`): la orden es la parte que sigue a `orders`.
    private static func interpretarLiga(_ texto: String) -> TaquillaEscaneoCarga {
        var ruta: String = texto
        if let corte = ruta.firstIndex(where: { (c: Character) -> Bool in c == "?" || c == "#" }) {
            ruta = String(ruta[ruta.startIndex..<corte])
        }
        let partes: [String] = ruta.split(separator: "/", omittingEmptySubsequences: true).map { (s: Substring) -> String in
            return String(s)
        }
        guard let i = partes.firstIndex(where: { (p: String) -> Bool in p.lowercased() == "orders" }),
              i + 1 < partes.count
        else { return .ilegible }
        let crudo: String = partes[i + 1]
        let folio: String = crudo.removingPercentEncoding ?? crudo
        return interpretarCodigo(folio)
    }

    /// Un folio o un código: letras, números, guion y guion bajo. «RCP-» es el prefijo del recibo; el servidor lo quita
    /// también, pero el campo debe mostrar el folio de la orden.
    private static func interpretarCodigo(_ texto: String) -> TaquillaEscaneoCarga {
        var limpio: String = texto.trimmingCharacters(in: .whitespacesAndNewlines)
        if limpio.uppercased().hasPrefix("RCP-") { limpio = String(limpio.dropFirst(4)) }
        if limpio.count < largoMinimo || limpio.count > largoMaximoDeFolio { return .ilegible }
        let valido: Bool = limpio.allSatisfy { (c: Character) -> Bool in
            return c.isLetter || c.isNumber || c == "-" || c == "_"
        }
        return valido ? .buscar(limpio) : .ilegible
    }
}

// MARK: Boleto → orden (POST taquilla/scan)

/// Lo que contesta `POST taquilla/scan` para un boleto. Solo lo que Entregar necesita: de qué orden es.
struct TaquillaEscaneoResultado: Equatable {
    let ticketId: String?
    let orderId: String?
    /// El folio de la orden («ORD-…»): con él se busca la orden en `willcall/lookup`.
    let publicId: String?
    /// El servidor lo dio por vendido y vigente.
    let valido: Bool
    let funcion: String

    /// Lo que se escribe en el buscador para ver la orden de este boleto: su folio. Sin folio no hay a quién buscar
    /// (`willcall/lookup` no busca por el ID interno de la orden).
    var textoParaBuscar: String? {
        guard let folio = publicId?.trimmingCharacters(in: .whitespacesAndNewlines),
              folio.count >= TaquillaEscaneo.largoMinimo
        else { return nil }
        return folio
    }
}

extension TaquillaEscaneoResultado: Decodable {
    private enum Llaves: String, CodingKey {
        case ticketId, orderId, publicId, valid, eventTitle
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Llaves.self)
        self.ticketId = c.texto(.ticketId)
        self.orderId = c.texto(.orderId)
        self.publicId = c.texto(.publicId)
        self.valido = c.booleano(.valid) ?? false
        self.funcion = c.texto(.eventTitle) ?? ""
    }
}

extension TaquillaCuerpos {
    /// `POST taquilla/scan`: el controlador pide `terminalId` y `barcode`; el servidor no usa la terminal, pero el cuerpo
    /// la lleva siempre (vacía si esta caja todavía no tiene una).
    static func escanear(terminalId: String?, barcode: String) -> [String: Any] {
        return [
            "terminalId": terminalId ?? "",
            "barcode": barcode.trimmingCharacters(in: .whitespacesAndNewlines)
        ]
    }
}

extension TaquillaServicio {
    /// `POST taquilla/scan` (controlador L176): resuelve un boleto (por su código o su ID) o una orden a su folio. Roles de
    /// puerta y taquilla. Acotado a la organización del cajero por el token.
    func escanear(terminalId: String?, barcode: String) async throws -> TaquillaEscaneoResultado {
        let cuerpo: [String: Any] = TaquillaCuerpos.escanear(terminalId: terminalId, barcode: barcode)
        return try await api.post("taquilla/scan", json: cuerpo, como: TaquillaEscaneoResultado.self)
    }
}
