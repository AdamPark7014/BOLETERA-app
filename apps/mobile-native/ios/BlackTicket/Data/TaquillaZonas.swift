import Foundation

// Zonas por nivel y búsqueda de zonas. Es la misma regla que Android (`TaquillaApi.kt`, «Zonas por nivel»):
// con 70 zonas («Cielo 301»…«Cielo 372») nadie recorre 70 tarjetas. Se agrupan en niveles («Cielo $780 ·
// 6 secciones») y se busca por número de sección. Lógica pura, sin SwiftUI, para poder probarla.

/// Una zona partida en su nivel («Cielo») y su sección («301»).
struct TaquillaZonaPartida: Equatable {
    let nivel: String
    let seccion: String?
}

/// Las zonas de un mismo nivel y precio: «Cielo $780 · 6 secciones».
struct TaquillaNivel: Equatable, Identifiable {
    let clave: String
    let nombre: String
    let precio: Double
    let zonas: [TaquillaOferta]

    var id: String { return clave }

    /// Boletos libres del nivel; `nil` si alguna zona no dijo cuántos quedan.
    var libres: Int? {
        var suma = 0
        for zona in zonas {
            guard let libres = zona.libres else { return nil }
            suma += libres
        }
        return suma
    }

    var agotado: Bool {
        for zona in zonas where !zona.agotada { return false }
        return true
    }

    /// Una sola zona: el chip la elige directo.
    var esUnaZona: Bool { return zonas.count == 1 }

    /// «Cielo $780 · 6 secciones»; con una sola zona, «Cielo $780».
    func etiqueta(precioTexto: String) -> String {
        if zonas.count == 1 { return "\(nombre) \(precioTexto)" }
        return "\(nombre) \(precioTexto) · \(zonas.count) secciones"
    }
}

enum TaquillaZonas {

    /// Con tantas zonas o menos no hace falta agrupar ni buscar: se ven todas juntas.
    static let sinAgrupar = 6

    private static let expresionNumeroAlFinal: NSRegularExpression? =
        try? NSRegularExpression(pattern: "^(.*?)\\s+([0-9]{1,4}[A-Za-z]?)$", options: [])
    private static let expresionSeccionCorta: NSRegularExpression? =
        try? NSRegularExpression(pattern: "^([0-9]{1,4}[A-Za-z]?|[A-Za-z])$", options: [])

    /// Texto sin acentos ni mayúsculas, para comparar lo que teclea la persona con lo que dice el API.
    static func sinAcentos(_ texto: String) -> String {
        let plano = texto.folding(options: [.diacriticInsensitive, .caseInsensitive], locale: nil)
        return plano.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
    }

    private static func coincide(_ expresion: NSRegularExpression?, _ texto: String) -> Bool {
        guard let expresion else { return false }
        let largo = (texto as NSString).length
        return expresion.firstMatch(in: texto, options: [], range: NSRange(location: 0, length: largo)) != nil
    }

    /// «Platea 101» → («Platea», «101»). `nil` si el texto no termina en un número de sección.
    private static func numeroAlFinal(_ texto: String) -> (base: String, numero: String)? {
        guard let expresion = expresionNumeroAlFinal else { return nil }
        let nsTexto = texto as NSString
        let rango = NSRange(location: 0, length: nsTexto.length)
        guard let m = expresion.firstMatch(in: texto, options: [], range: rango), m.numberOfRanges == 3 else { return nil }
        let base = nsTexto.substring(with: m.range(at: 1)).trimmingCharacters(in: .whitespacesAndNewlines)
        let numero = nsTexto.substring(with: m.range(at: 2))
        return (base: base, numero: numero)
    }

    /// «Cielo 301» → Cielo / 301 · «Nivel 300 · 310» → Nivel 300 / 310 · «Palcos primeros · Centro» →
    /// Palcos primeros / Centro · «Platea 101 · Visibilidad limitada» → Platea · Visibilidad limitada / 101 ·
    /// «Pista General» → Pista General / sin sección.
    static func partir(_ nombre: String) -> TaquillaZonaPartida {
        let limpio = nombre.trimmingCharacters(in: .whitespacesAndNewlines)
        if let rango = limpio.range(of: " · "), rango.lowerBound != limpio.startIndex {
            let izquierda = String(limpio[limpio.startIndex..<rango.lowerBound]).trimmingCharacters(in: .whitespaces)
            let derecha = String(limpio[rango.upperBound...]).trimmingCharacters(in: .whitespaces)
            if coincide(expresionSeccionCorta, derecha) {
                return TaquillaZonaPartida(nivel: izquierda, seccion: derecha)
            }
            if let partes = numeroAlFinal(izquierda) {
                return TaquillaZonaPartida(nivel: partes.base + " · " + derecha, seccion: partes.numero)
            }
            return TaquillaZonaPartida(nivel: izquierda, seccion: derecha)
        }
        if let partes = numeroAlFinal(limpio) {
            return TaquillaZonaPartida(nivel: partes.base, seccion: partes.numero)
        }
        return TaquillaZonaPartida(nivel: limpio, seccion: nil)
    }

    /// Para ordenar las secciones de un nivel: 5 antes que 12 aunque como texto sea al revés.
    private static func seccionOrdenable(_ nombre: String) -> String {
        guard let seccion = partir(nombre).seccion else { return nombre }
        var soloDigitos = !seccion.isEmpty
        for c in seccion where !(c.isASCII && c.isNumber) { soloDigitos = false }
        if !soloDigitos { return seccion }
        let faltan = max(0, 6 - seccion.count)
        return String(repeating: "0", count: faltan) + seccion
    }

    /// Niveles ordenados de más caro a más barato (el VIP no se pierde al fondo de la lista). Dentro de un
    /// nivel, las secciones por número.
    static func agruparPorNivel(_ ofertas: [TaquillaOferta]) -> [TaquillaNivel] {
        var claves: [String] = []
        var nombres: [String: String] = [:]
        var precios: [String: Double] = [:]
        var grupos: [String: [TaquillaOferta]] = [:]
        for oferta in ofertas {
            let nivel = partir(oferta.nombre).nivel
            let clave = "\(nivel)|\(oferta.precio)"
            if grupos[clave] == nil {
                claves.append(clave)
                nombres[clave] = nivel
                precios[clave] = oferta.precio
            }
            grupos[clave, default: []].append(oferta)
        }
        var niveles: [TaquillaNivel] = []
        for clave in claves {
            let zonas: [TaquillaOferta] = (grupos[clave] ?? []).sorted { (a: TaquillaOferta, b: TaquillaOferta) -> Bool in
                let sa = seccionOrdenable(a.nombre)
                let sb = seccionOrdenable(b.nombre)
                if sa != sb { return sa < sb }
                return a.nombre < b.nombre
            }
            niveles.append(TaquillaNivel(
                clave: clave,
                nombre: nombres[clave] ?? clave,
                precio: precios[clave] ?? 0,
                zonas: zonas
            ))
        }
        return niveles.sorted { (a: TaquillaNivel, b: TaquillaNivel) -> Bool in
            if a.precio != b.precio { return a.precio > b.precio }
            let na = a.nombre.lowercased()
            let nb = b.nombre.lowercased()
            if na != nb { return na < nb }
            return a.clave < b.clave
        }
    }

    /// Zonas cuyo nombre contiene lo escrito («305» encuentra «Nivel 300 · 305»); sin acentos ni mayúsculas.
    static func buscar(_ ofertas: [TaquillaOferta], consulta: String) -> [TaquillaOferta] {
        let q = sinAcentos(consulta)
        if q.isEmpty { return [] }
        var salida: [TaquillaOferta] = []
        for oferta in ofertas where sinAcentos(oferta.nombre).contains(q) {
            salida.append(oferta)
        }
        return salida
    }

    /// ¿Conviene agrupar por nivel y ofrecer el buscador?
    static func conviene(agrupar ofertas: [TaquillaOferta]) -> Bool {
        if ofertas.count <= sinAgrupar { return false }
        return agruparPorNivel(ofertas).count > 1
    }

    /// Nombre corto de una zona dentro de su nivel: la sección («301»), o el nombre completo si no tiene.
    static func nombreCorto(_ nombre: String) -> String {
        return partir(nombre).seccion ?? nombre
    }
}
