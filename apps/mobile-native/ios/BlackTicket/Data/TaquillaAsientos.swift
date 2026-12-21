import Foundation

// T7 · Asiento exacto en taquilla.
//
// En un evento con asientos numerados, el cajero puede elegir en el PLANO el lugar exacto que se le vende al cliente (en vez de
// «2 boletos de la zona Platea»). El plano y su dibujo son los del comprador (`UI/Comprador/Mapa`): aquí solo se leen sus datos con la
// sesión del cajero y se arma la venta con los ids de asiento.
//
// Rutas reales (`apps/api/src/modules/inventory/inventory.controller.ts` y `taquilla-pos`):
//   · `GET inventory/:eventId/map`     el `snapshotData` del plano (público).
//   · `GET inventory/:eventId/seats`   el estado de cada asiento, por páginas (público).
//   · `POST taquilla/holds`            aparta `seatIds` con el terminal y el turno de la caja (el mismo apartado de siempre).
//   · `POST taquilla/checkout`         la orden consume esos `holdIds`; si ya vencieron, aparta de nuevo los `seatIds`.
// No se usa `inventory/staff/holds`: `taquilla/holds` hace lo mismo y además comprueba que el terminal y la función sean de la
// organización del cajero.

enum TaquillaAsientos {

    /// Elegir el asiento pide al servidor el plano y el estado de los lugares: sin señal se vende por zona.
    static let sinSenal = "Elegir el asiento necesita señal. Sin ella se vende por zona y cantidad."

    /// El aviso cuando el cobro se corta y no se sabe si llegó: con señal perdida y un lugar exacto, además dice que ESA venta no se
    /// guarda en el teléfono (la zona y cantidad sí; el asiento puede venderse a otra persona mientras tanto). Igual que Android.
    static func avisoDeCobroIncierto(sinSenal: Bool, conAsientos: Bool) -> String {
        let causa: String
        if sinSenal {
            causa = conAsientos
                ? "Sin señal. Un boleto con asiento exacto no se guarda sin señal: se cobra cuando vuelva. "
                : "Sin señal. "
        } else {
            causa = "El servidor no contestó bien. "
        }
        return causa + "No sabemos si llegó el cobro: toca «Cobrar» otra vez, no se cobra doble."
    }

    /// Una compra no puede traer más asientos que boletos de la zona.
    static func maximo(libres: Int?) -> Int {
        let tope: Int = 99
        guard let libres else { return tope }
        return max(0, min(libres, tope))
    }

    /// Los ids que se mandan al apartar y al cobrar, sin repetir y en el orden en que se eligieron.
    static func ids(_ elegidos: [AsientoElegido]) -> [String] {
        var vistos = Set<String>()
        var lista: [String] = []
        for asiento in elegidos where vistos.insert(asiento.id).inserted {
            lista.append(asiento.id)
        }
        return lista
    }

    /// «1 asiento» / «3 asientos».
    static func titulo(cantidad: Int) -> String {
        return cantidad == 1 ? "1 asiento" : "\(cantidad) asientos"
    }

    /// «Fila A: 1–3, 5 · Fila B: 7»: los asientos elegidos, completos y en el menor espacio.
    static func resumen(_ elegidos: [AsientoElegido]) -> String {
        return SeleccionAsientos.resumen(elegidos)
    }

    /// Los asientos de la selección que siguen siendo de la zona elegida (al cambiar de zona se sueltan).
    static func deLaZona(_ elegidos: [AsientoElegido], ofertaId: String?) -> [AsientoElegido] {
        return SeleccionAsientos.deZona(elegidos, ofertaId: ofertaId)
    }

    /// Lo que dice el plano cuando el evento no trae uno.
    static let sinPlano = "Este evento no tiene plano de asientos. Se vende por zona y cantidad."

    /// Lo que dice el plano cuando no se pudo leer.
    static let falloAlLeer = "No pudimos leer el plano. Revisa la señal e inténtalo de nuevo."
}

extension TaquillaOferta {
    /// La zona como la lee el mapa del comprador: el plano une cada sección con su oferta por `zone` (`ZonasMapa.construir`).
    /// En taquilla no hay cargos aparte: el precio de lista es el que se enseña.
    var paraElPlano: Oferta {
        return Oferta(
            id: id,
            name: nombre,
            zone: zona,
            basePrice: precio,
            allInPrice: precio,
            remainingQuantity: libres,
            isAvailable: disponible,
            minAge: nil,
            buyerTypePrices: []
        )
    }
}

extension TaquillaServicio {

    /// `GET inventory/:eventId/map`: el `snapshotData` del plano tal como llega (puede pesar varios MB; se lee fuera del hilo
    /// principal con `parseMapaRecinto`). Un evento sin plano responde 404.
    func planoDelEvento(eventId: String) async throws -> Data {
        return try await api.get("inventory/\(ApiComprador.segmento(eventId))/map", auth: false)
    }

    /// Una página del estado de los asientos (`GET inventory/:eventId/seats`, hasta 5,000 por página).
    func paginaDeAsientos(eventId: String, cursor: String? = nil, limite: Int = 5000) async throws -> PaginaAsientos {
        var consulta: [String: String?] = ["limit": String(limite)]
        if let cursor, !cursor.isEmpty { consulta["cursor"] = cursor }
        let datos = try await api.get("inventory/\(ApiComprador.segmento(eventId))/seats", consulta: consulta, auth: false)
        return try parsePaginaAsientos(datos)
    }
}
