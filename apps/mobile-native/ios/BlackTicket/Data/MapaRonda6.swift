import Foundation

// Reglas puras del MAPA de la ronda 5 del capataz (18-12-2026). Nada aquí toca la interfaz.

// MARK: MAPA-R4-01 y MAPA-R4-02 · lo que ofrece la tarjeta de la zona tocada

/// La acción de la tarjeta de una zona tocada en el mapa.
enum AccionDeTarjetaDeZona: Equatable {
    /// «Elegir asientos»: lleva el mapa a los asientos de la zona. En TODAS las variantes (vertical, letra grande, iPad,
    /// horizontal), también cuando el mapa ya está lo bastante cerca para tocar un asiento: el paso de zona a asientos
    /// nunca depende de saber que hay que acercar con el pellizco (MAPA-R4-01).
    case elegirAsientos
    /// «Avisarme si se libera»: una zona agotada ofrece la lista de espera en lugar de comprar (MAPA-R4-02).
    case avisarmeSiSeLibera
    /// Nada que ofrecer (admisión general, zona sin venta o tarjeta de un asiento).
    case ninguna
}

enum MapaTarjetaReglas {
    static let notaAgotada = "Elige otra zona o pide que te avisemos si se libera un lugar."
    static let notaAdmisionGeneral = "Admisión general: sin asiento numerado."

    /// - Parameters:
    ///   - esDeAsiento: la tarjeta habla de un asiento, no de la zona.
    static func accion(
        elegible: Bool, agotada: Bool, tieneOferta: Bool, tieneAsientos: Bool, esDeAsiento: Bool
    ) -> AccionDeTarjetaDeZona {
        guard !esDeAsiento, tieneOferta else { return .ninguna }
        if agotada { return .avisarmeSiSeLibera }
        if elegible && tieneAsientos { return .elegirAsientos }
        return .ninguna
    }

    /// La línea chica de la tarjeta de una zona: qué hacer si está agotada; «Admisión general» si no tiene asientos
    /// numerados; la visibilidad limitada si la hay. `nil` si no hay nada que aclarar.
    static func nota(
        elegible: Bool, agotada: Bool, tieneOferta: Bool, tieneAsientos: Bool, visibilidadLimitada: Bool
    ) -> String? {
        if tieneOferta && agotada { return notaAgotada }
        if visibilidadLimitada { return "Visibilidad limitada" }
        if elegible && !tieneAsientos { return notaAdmisionGeneral }
        return nil
    }
}
