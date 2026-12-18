import Foundation
import CoreGraphics

// Lógica pura del comprador de la ronda 3 del capataz (iOS, 13-12): barra de compra de una sola línea, agotados al final,
// rejilla de categorías y la disposición de la ficha del evento. Todo son funciones puras: se prueban sin pantalla
// (`CompradorRonda4Tests`).

extension CompradorLogica {

    /// La línea de apoyo bajo el total de la barra de compra: «1 boleto · General» y, con asientos elegidos,
    /// «Fila A: 1–3 · 2 boletos · Platea 1» (los asientos primero). Sin zona queda solo la cantidad.
    static func apoyoDeCompra(cantidad: Int, zona: String, asientos: String?) -> String {
        var partes: [String] = []
        let lugares: String = (asientos ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        if !lugares.isEmpty { partes.append(lugares) }
        partes.append(Formato.boletos(cantidad))
        let nombre: String = zona.trimmingCharacters(in: .whitespacesAndNewlines)
        if !nombre.isEmpty { partes.append(nombre) }
        return partes.joined(separator: " · ")
    }

    /// «2 boletos · Platea 1»: la línea de apoyo SIN los asientos. Con asientos elegidos, la barra de compra los pone debajo, uno
    /// por renglón (MAPA-R4-06): así ningún renglón empieza con «·» y «Fila C: 7» no se parte.
    static func apoyoSinLugares(cantidad: Int, zona: String) -> String {
        apoyoDeCompra(cantidad: cantidad, zona: zona, asientos: nil)
    }

    /// Lo que lee VoiceOver en el total de la barra de compra.
    static func etiquetaDelTotal(total: Double, apoyo: String) -> String {
        "Total " + Formato.precio(total) + ". " + apoyo + ". Ver desglose"
    }

    /// Los eventos con boletos primero y los agotados al final, sin cambiar el orden de cada grupo.
    static func agotadosAlFinal(_ eventos: [EventoCatalogo]) -> [EventoCatalogo] {
        let disponibles: [EventoCatalogo] = eventos.filter { (e: EventoCatalogo) -> Bool in !CarteleraLogica.estaAgotado(e) }
        let agotados: [EventoCatalogo] = eventos.filter { (e: EventoCatalogo) -> Bool in CarteleraLogica.estaAgotado(e) }
        return disponibles + agotados
    }
}

extension CompradorMedidas {

    /// Columnas de la rejilla de categorías de Buscar: 2 en teléfono vertical, 3 desde 600 pt y 4 desde 900.
    static func columnasDeCategorias(panel ancho: CGFloat) -> Int {
        if ancho >= 900 { return 4 }
        if ancho >= Adaptable.corteMedia { return 3 }
        return 2
    }

    /// La ficha del evento SIN mapa se reparte en dos columnas desde 840 pt de ancho (iPad horizontal) o con el teléfono
    /// acostado (más ancho que alto y desde 560 pt). Un iPad vertical (820 pt) se queda en una columna de 720 pt. En
    /// horizontal una sola columna dejaba el cartel y la barra de compra comiéndose la pantalla (COMP-03).
    static func fichaEnDosColumnas(ancho: CGFloat, alto: CGFloat) -> Bool {
        ancho >= Adaptable.corteExpandida || Adaptable.dosPaneles(ancho: ancho, alto: alto)
    }

    /// Alto del cartel de la ficha cuando va en la columna izquierda sin mapa: entre 150 y 260 pt, según el alto que hay.
    static func altoCartelEnColumna(alto: CGFloat) -> CGFloat {
        min(max(alto * 0.4, 150), 260)
    }
}

extension CompradorBoletosLogica {

    /// El API marca la admisión general con la fila «GENERAL» (y un número de asiento corrido): no es una fila de verdad.
    static func esFilaDeAdmisionGeneral(_ fila: String?) -> Bool {
        (fila ?? "").trimmingCharacters(in: .whitespacesAndNewlines).caseInsensitiveCompare("general") == .orderedSame
    }

    /// «General» o «Admisión general» sueltos no dicen nada de la zona: solo el nombre de una zona de verdad se enseña.
    static func zonaConNombre(_ zona: String?) -> String? {
        let limpia: String = (zona ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        if limpia.isEmpty { return nil }
        let minusculas: String = limpia.lowercased()
        if minusculas == "general" || minusculas == "admisión general" || minusculas == "admision general" { return nil }
        return limpia
    }

    /// La puerta asignada; `nil` si el boleto no la trae (no se enseña una fila de relleno).
    static func puerta(_ puerta: String?) -> String? {
        limpio(puerta)
    }

    /// El tipo de boleto solo se enseña si dice algo que la zona y la admisión general no dicen ya.
    static func tipoVisible(tipo: String?, zona: String?, fila: String?) -> String? {
        guard let t = limpio(tipo) else { return nil }
        let minusculas: String = t.lowercased()
        if minusculas == "general" || minusculas == "admisión general" || minusculas == "admision general" { return nil }
        if let z = limpio(zona), z.caseInsensitiveCompare(t) == .orderedSame { return nil }
        return t
    }
}
