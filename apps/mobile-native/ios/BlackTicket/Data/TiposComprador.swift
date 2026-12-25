import Foundation

// Tipos de comprador (Niño, INAPAM, Estudiante…): un descuento sobre el precio general de la zona.
// El precio y las reglas las calcula el API; aquí solo se leen, se avisa antes de enviar lo que el
// servidor va a rechazar y se arma el cuerpo de la cotización y de la orden.
// Port de Android: `data/BuyerTypes.kt`.

/// Un tipo que se puede elegir en la zona apartada, con su precio por boleto si se conoce.
struct OpcionTipo: Identifiable, Hashable {
    let tipo: TipoComprador
    let precio: Double?
    var id: String { tipo.id }
}

/// Partida de la cotización: cuántos boletos van con un tipo (`buyerTypeId` nil = general).
struct PartidaCotizacion: Hashable {
    let buyerTypeId: String?
    let buyerTypeName: String?
    let discountPercent: Int
    let quantity: Int
    let unitTotal: Double
    let total: Double
}

extension PartidaCotizacion: Decodable {
    enum CodingKeys: String, CodingKey { case buyerTypeId, buyerTypeName, discountPercent, quantity, unitTotal, total }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.init(
            buyerTypeId: c.texto(.buyerTypeId),
            buyerTypeName: c.texto(.buyerTypeName),
            discountPercent: c.entero(.discountPercent) ?? 0,
            quantity: c.entero(.quantity) ?? 0,
            unitTotal: c.numero(.unitTotal) ?? 0,
            total: c.numero(.total) ?? 0
        )
    }
}

struct LineaCotizacion: Hashable {
    let offerId: String
    let quantity: Int
    let total: Double
    let slots: [PartidaCotizacion]
}

extension LineaCotizacion: Decodable {
    enum CodingKeys: String, CodingKey { case offerId, quantity, total, slots }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.init(
            offerId: c.texto(.offerId) ?? "",
            quantity: c.entero(.quantity) ?? 0,
            total: c.numero(.total) ?? 0,
            slots: c.lista(.slots, de: PartidaCotizacion.self)
        )
    }
}

/// Respuesta de `POST pricing/calculate-cart`: el total que se muestra sale de aquí, nunca se recalcula.
struct CotizacionCarrito: Hashable {
    let subtotal: Double
    let fees: Double
    let taxes: Double
    let total: Double
    let discount: Double
    let lines: [LineaCotizacion]
    /// Total de esta misma compra con cada forma de pago (`methodTotals`); vacío cuando todas cuestan igual.
    var methodTotals: [String: Double] = [:]

    /// Lo que se ahorra con cada forma frente a la tarjeta de contado (`methodSavings`).
    var methodSavings: [String: Double] = [:]

    /// Lo que se ahorra con esta forma de pago según el servidor; `nil` si no cuesta menos.
    func ahorro(con metodo: String) -> Double? {
        guard let ahorro = methodSavings[metodo.uppercased()], ahorro >= 0.01 else { return nil }
        return ahorro
    }

    /// Partidas con descuento por tipo (sin el general).
    var partidasConTipo: [PartidaCotizacion] {
        lines.flatMap { $0.slots }.filter { $0.buyerTypeId != nil && $0.quantity > 0 }
    }
}

extension CotizacionCarrito: Decodable {
    enum CodingKeys: String, CodingKey { case subtotal, fees, taxes, total, discount, lines, methodTotals, methodSavings }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        func porForma(_ campo: CodingKeys) -> [String: Double] {
            var montos: [String: Double] = [:]
            guard let formas = try? c.nestedContainer(keyedBy: ClaveDinamica.self, forKey: campo) else { return montos }
            for llave in formas.allKeys {
                if let monto = formas.numero(llave) { montos[llave.stringValue.uppercased()] = monto }
            }
            return montos
        }
        self.init(
            subtotal: c.numero(.subtotal) ?? 0,
            fees: c.numero(.fees) ?? 0,
            taxes: c.numero(.taxes) ?? 0,
            total: c.numero(.total) ?? 0,
            discount: c.numero(.discount) ?? 0,
            lines: c.lista(.lines, de: LineaCotizacion.self),
            methodTotals: porForma(.methodTotals),
            methodSavings: porForma(.methodSavings)
        )
    }
}

/// Boletos de una zona que van con un tipo; es lo que viaja en `buyerTypes` de la cotización y la orden.
struct LineaTipoComprador: Hashable {
    let buyerTypeId: String
    let offerId: String
    let quantity: Int
}

enum TiposComprador {

    /// Tipos que se pueden elegir en la zona apartada, con el precio por boleto que anunció la ficha.
    static func paraZona(evento: EventoCatalogo, oferta: Oferta) -> [OpcionTipo] {
        evento.buyerTypes
            .filter { $0.aplicaA(oferta.id) }
            .map { tipo in
                OpcionTipo(
                    tipo: tipo,
                    precio: oferta.buyerTypePrices.first(where: { $0.buyerTypeId == tipo.id })?.allInPrice
                )
            }
    }

    /// «Niño $630 · INAPAM $882»: lo que se ve debajo de cada zona.
    static func resumenPrecios(_ precios: [PrecioPorTipo]) -> String {
        precios.map { "\($0.name) \(Formato.precio($0.allInPrice))" }.joined(separator: " · ")
    }

    /// Cuántos boletos más puede llevar este tipo sin pasar lo apartado ni su máximo por compra.
    static func maximoPara(cantidad: Int, tipo: TipoComprador, seleccion: [String: Int]) -> Int {
        let enOtros = seleccion.filter { $0.key != tipo.id }.values.reduce(0, +)
        let porApartado = max(0, cantidad - enOtros)
        if let tope = tipo.maxPerOrder { return min(porApartado, tope) }
        return porApartado
    }

    /// Mismas reglas que el servidor, para avisar antes de enviar (sin señal o con el tiempo corriendo).
    /// Devuelve el aviso en español, o `nil` si la elección es válida. El servidor sigue mandando.
    static func validar(cantidad: Int, tipos: [TipoComprador], seleccion: [String: Int]) -> String? {
        let elegidos = seleccion.filter { $0.value > 0 }
        if elegidos.isEmpty { return nil }
        var porId: [String: TipoComprador] = [:]
        for t in tipos { porId[t.id] = t }
        let total = elegidos.values.reduce(0, +)
        if total > cantidad {
            return "Elegiste \(total) boletos con descuento pero apartaste \(cantidad)."
        }
        for (id, qty) in elegidos.sorted(by: { $0.key < $1.key }) {
            guard let t = porId[id] else {
                return "Ese tipo de boleto ya no está disponible. Regresa a la ficha del evento."
            }
            if let tope = t.maxPerOrder, qty > tope {
                return "«\(t.name)»: máximo \(tope) \(tope == 1 ? "boleto" : "boletos") por compra."
            }
        }
        let generales = cantidad - total
        if generales <= 0 {
            let exigente = elegidos.keys.sorted().compactMap { porId[$0] }.first(where: { $0.requiresGeneral })
            if let exigente {
                return "«\(exigente.name)» necesita al menos un boleto general en la misma compra."
            }
        }
        return nil
    }

    /// Partidas de la elección (solo cantidades mayores que cero), en orden estable.
    static func lineas(offerId: String?, seleccion: [String: Int]) -> [LineaTipoComprador] {
        guard let offerId, !offerId.isEmpty else { return [] }
        return seleccion
            .filter { $0.value > 0 }
            .sorted { $0.key < $1.key }
            .map { LineaTipoComprador(buyerTypeId: $0.key, offerId: offerId, quantity: $0.value) }
    }

    static func json(_ lineas: [LineaTipoComprador]) -> [[String: Any]] {
        lineas.map { ["buyerTypeId": $0.buyerTypeId, "offerId": $0.offerId, "quantity": $0.quantity] }
    }

    /// Cuerpo de `POST pricing/calculate-cart` para una zona con su elección de tipos.
    /// Con `promocion` (un cupón ya validado) va como `promotionCode`; el servidor devuelve el total con su descuento.
    static func cuerpoCotizacion(
        eventId: String, offerId: String, cantidad: Int, seleccion: [String: Int], promocion: String? = nil,
        /// Con qué se va a cobrar: una regla de cobro puede cambiar el total según la forma de pago (y, después, los meses).
        metodo: String? = nil, mensualidades: Int? = nil,
        /// Los apartados de la zona: el API cotiza lo que va a cobrar, nunca más que el precio con que se apartaron.
        holdIds: [String] = []
    ) -> [String: Any] {
        var partida: [String: Any] = ["offerId": offerId, "quantity": cantidad]
        if !holdIds.isEmpty { partida["holdIds"] = holdIds }
        var cuerpo: [String: Any] = [
            "eventId": eventId,
            "items": [partida],
        ]
        let tipos = lineas(offerId: offerId, seleccion: seleccion)
        if !tipos.isEmpty { cuerpo["buyerTypes"] = json(tipos) }
        if let codigo = CuponLogica.limpio(promocion) { cuerpo["promotionCode"] = codigo }
        if let metodo, !metodo.trimmingCharacters(in: .whitespaces).isEmpty { cuerpo["paymentMethod"] = metodo }
        if let meses = mensualidades, meses > 1 { cuerpo["installments"] = meses }
        return cuerpo
    }
}
