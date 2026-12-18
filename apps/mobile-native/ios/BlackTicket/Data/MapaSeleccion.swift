import Foundation

// Asientos elegidos en el mapa. Port de Android: `ui/mapa/SeleccionAsientos.kt`.
//
// Una compra es de una sola zona (el cobro y el desglose son por oferta), así que tocar un asiento de otra zona
// empieza una selección nueva en esa zona. Lo que se manda al API son los ids de asiento; el precio y el cobro los
// calcula el servidor.

struct AsientoElegido: Equatable, Identifiable {
    let id: String
    /// Oferta (zona) a la que pertenece: el hold se pide con ella.
    let ofertaId: String
    let zona: String
    let fila: String
    let numero: String
    let palco: Int
    /// Posición en el mapa: así se dibuja siempre, aun con el mapa alejado.
    let x: Double
    let y: Double

    var descripcion: String { descripcionDeAsiento(palco: palco, fila: fila, numero: numero) }
}

enum ResultadoAlternar: Equatable {
    case cambio(lista: [AsientoElegido], cambioDeZona: Bool)
    case lleno(maximo: Int)
}

enum SeleccionAsientos {

    /// Toca un asiento: lo quita si ya estaba, lo agrega si hay lugar, o empieza de nuevo si es de otra zona.
    static func alternar(_ actual: [AsientoElegido], nuevo: AsientoElegido, maximo: Int) -> ResultadoAlternar {
        if actual.contains(where: { (a: AsientoElegido) -> Bool in a.id == nuevo.id }) {
            return .cambio(lista: actual.filter { (a: AsientoElegido) -> Bool in a.id != nuevo.id }, cambioDeZona: false)
        }
        if let primero = actual.first, primero.ofertaId != nuevo.ofertaId {
            return .cambio(lista: [nuevo], cambioDeZona: true)
        }
        if actual.count >= maximo { return .lleno(maximo: maximo) }
        return .cambio(lista: actual + [nuevo], cambioDeZona: false)
    }

    /// Deja solo los asientos de la zona elegida (al cambiar de zona desde la lista).
    static func deZona(_ actual: [AsientoElegido], ofertaId: String?) -> [AsientoElegido] {
        actual.filter { (a: AsientoElegido) -> Bool in a.ofertaId == ofertaId }
    }

    /// «1–3, 5, 8–9»: los números de una fila, juntando los que van seguidos. Los que no son números se dejan tal cual.
    static func compactarNumeros(_ numeros: [String]) -> String {
        if numeros.isEmpty { return "" }
        let enteros: [Int] = numeros.compactMap { (t: String) -> Int? in Int(t) }
        if enteros.count != numeros.count { return numeros.joined(separator: ", ") }
        let orden: [Int] = Array(Set(enteros)).sorted()
        var tramos: [String] = []
        var i = 0
        while i < orden.count {
            var j = i
            while j + 1 < orden.count && orden[j + 1] == orden[j] + 1 { j += 1 }
            if j - i >= 2 {
                tramos.append("\(orden[i])–\(orden[j])")
            } else if j - i == 1 {
                tramos.append("\(orden[i]), \(orden[j])")
            } else {
                tramos.append("\(orden[i])")
            }
            i = j + 1
        }
        return tramos.joined(separator: ", ")
    }

    /// «Fila A: 1–3, 5 · Fila B: 7»: los asientos elegidos en el menor espacio, siempre completos.
    static func resumen(_ asientos: [AsientoElegido]) -> String {
        grupos(asientos).joined(separator: " · ")
    }

    /// Los mismos asientos, una pieza por fila («Fila A: 1–3, 5», «Fila B: 7»). La barra de compra pone cada una en su renglón
    /// para que ningún renglón empiece con «·» (MAPA-R4-06).
    static func grupos(_ asientos: [AsientoElegido]) -> [String] {
        if asientos.isEmpty { return [] }
        // Agrupa por (palco, fila) en el orden en que aparece cada grupo.
        var claves: [String] = []
        var grupos: [String: (palco: Int, fila: String, numeros: [String])] = [:]
        for a in asientos {
            let clave = "\(a.palco)|\(a.fila)"
            if grupos[clave] == nil {
                claves.append(clave)
                grupos[clave] = (a.palco, a.fila, [])
            }
            grupos[clave]?.numeros.append(a.numero)
        }
        var partes: [String] = []
        for clave in claves {
            guard let g = grupos[clave] else { continue }
            let numeros = compactarNumeros(g.numeros)
            var cabeza: [String] = []
            if g.palco > 0 { cabeza.append("Palco \(g.palco)") }
            if !MapaJSON.vacio(g.fila) { cabeza.append("fila \(g.fila)") }
            var texto = cabeza.joined(separator: ", ")
            if let inicial = texto.first { texto = inicial.uppercased() + String(texto.dropFirst()) }
            partes.append(MapaJSON.vacio(texto) ? numeros : "\(texto): \(numeros)")
        }
        return partes
    }

    /// Lo que dice la pastilla de un asiento tocado, según su estado.
    static func textoDeEstado(_ estado: EstadoAsiento?, elegido: Bool) -> String {
        if elegido { return "Elegido" }
        guard let estado else { return "Verificando…" }
        switch estado {
        case .disponible: return "Libre"
        case .apartado: return "Apartado por otra persona"
        case .vendido: return "Ocupado"
        }
    }
}
