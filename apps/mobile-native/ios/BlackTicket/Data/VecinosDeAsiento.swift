import Foundation

/// «Asiento anterior» y «Asiento siguiente» de la vista desde tu asiento: el vecino de la misma fila (y del mismo palco).
/// Puro, sin pantalla: recibe las columnas de una sección (`AsientosMapa`) y devuelve el índice del vecino.
///
/// El orden de una fila es el de su número («2» antes que «10», no «10» antes que «2»); si el número no es un entero («A», «12B»)
/// se compara como texto «natural». Con filas curvas el número sigue siendo el orden en que se sientan, que es lo que la persona
/// espera al pasar de un asiento al de al lado.
enum VecinosDeAsiento {

    /// El índice del asiento de al lado: `paso` −1 es el anterior y +1 el siguiente. `nil` si ya no hay (la orilla de la fila).
    static func vecino(filas: [String], numeros: [String], palcos: [Int], desde indice: Int, paso: Int) -> Int? {
        guard paso != 0, indice >= 0, indice < filas.count, filas.count == numeros.count else { return nil }
        let palco: Int = indice < palcos.count ? palcos[indice] : 0
        let fila: String = filas[indice]
        // Los asientos de esa fila (y palco), en el orden en que se sientan.
        var mismos: [Int] = []
        for j in 0..<filas.count where filas[j] == fila && (j < palcos.count ? palcos[j] : 0) == palco {
            mismos.append(j)
        }
        mismos.sort { (a: Int, b: Int) -> Bool in antes(numeros[a], numeros[b]) || (!antes(numeros[b], numeros[a]) && a < b) }
        guard let posicion = mismos.firstIndex(of: indice) else { return nil }
        let destino = posicion + (paso > 0 ? 1 : -1)
        guard destino >= 0, destino < mismos.count else { return nil }
        return mismos[destino]
    }

    /// ¿El número `a` se sienta antes que el `b`? Enteros por valor; lo demás, en orden natural («2» < «10», «12A» < «12B»).
    static func antes(_ a: String, _ b: String) -> Bool {
        if let x = Int(a), let y = Int(b) { return x < y }
        return a.compare(b, options: [.numeric, .caseInsensitive]) == .orderedAscending
    }
}
