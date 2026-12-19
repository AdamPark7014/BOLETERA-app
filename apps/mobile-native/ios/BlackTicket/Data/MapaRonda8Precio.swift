import Foundation
import CoreGraphics

// Precios y totales que nunca se parten ni se cortan, ronda 7 (2.º arreglo, capturas de CI del iPad Pro 11 en ventana de 714 pt):
//   - en la lista de zonas el precio salía «$1,227.6 / 0» (el último dígito en otro renglón) mientras el nombre sí se partía entre
//     palabras;
//   - en la barra de compra el total salía «$2,455…» con el botón «Comprar» comiéndose el ancho.
// Un precio y un total se leen ENTEROS o no se leen: el nombre, la etiqueta y el botón ceden el ancho, y si ni así caben, el precio
// pasa a su propio renglón. Texto no se puede medir sin pantalla: aquí van anchos estimados A PROPÓSITO de más (mejor apilar un poco
// antes que cortar una cifra) y la decisión es una cuenta pura que se prueba con anchos de panel de 340, 420, 460 y 560 pt.

enum AnchoDeCifras {
    /// Cada carácter de una cifra («$», dígitos, coma y punto) mide como mucho este tanto del tamaño de letra (dígitos de ancho fijo).
    static let porCaracterDeCifra: Double = 0.62
    /// Cada carácter de un texto corriente («2 boletos · Platea · D7, D8»).
    static let porCaracterDeTexto: Double = 0.55

    /// Ancho estimado (pt) de una cifra: «$12,345.67» a 24 pt con letra normal ≈ 149 pt. Con letra más chica que la normal no se
    /// encoge la cuenta (la escala mínima es 1).
    static func cifra(_ texto: String, tamano: Double, escalaLetra: Double) -> Double {
        Double(texto.count) * tamano * porCaracterDeCifra * max(escalaLetra, 1)
    }

    static func texto(_ texto: String, tamano: Double, escalaLetra: Double) -> Double {
        Double(texto.count) * tamano * porCaracterDeTexto * max(escalaLetra, 1)
    }
}

// MARK: El precio de una tarjeta de zona

enum PrecioEnTarjetaDeZona {
    /// Tamaño del precio («$1,227.60») y de su etiqueta («por boleto») en la tarjeta.
    static let tamanoDelPrecio: Double = 20
    static let tamanoDeLaEtiqueta: Double = 12
    static let etiqueta: String = "por boleto"
    /// Lo mínimo que debe quedarle al nombre junto al precio: «Pista» / «general» en dos renglones y «40 disponibles».
    static let anchoMinimoDelNombre: Double = 128
    /// Aire entre el nombre y el precio.
    static let espacio: Double = 8

    /// Ancho que ocupa el bloque del precio: el mayor entre la cifra y su etiqueta.
    static func anchoDelBloque(precio: String, escalaLetra: Double) -> Double {
        max(
            AnchoDeCifras.cifra(precio, tamano: tamanoDelPrecio, escalaLetra: escalaLetra),
            AnchoDeCifras.texto(etiqueta, tamano: tamanoDeLaEtiqueta, escalaLetra: escalaLetra)
        )
    }

    /// ¿El precio pasa a su propio renglón, debajo del nombre? Sí si junto a él el nombre se queda con menos de lo mínimo. Sin medir
    /// todavía (`anchoDeLaFila` 0) no se apila: la primera pasada usa la fila.
    static func apilar(anchoDeLaFila: Double, precio: String, escalaLetra: Double) -> Bool {
        guard anchoDeLaFila > 0 else { return false }
        let libre: Double = anchoDeLaFila - anchoDelBloque(precio: precio, escalaLetra: escalaLetra) - espacio
        return libre < anchoMinimoDelNombre
    }

    /// El ancho de la fila (nombre + precio) para un panel de `anchoDePanel` pt: menos los márgenes de la pantalla (16 por lado),
    /// el relleno de la tarjeta (16 por lado) y el círculo de elegir con su aire (22 + 16). Solo para pruebas y notas: la vista usa el
    /// ancho que de verdad mide.
    static func anchoDeLaFila(anchoDePanel: Double) -> Double {
        max(0, anchoDePanel - 2 * 16 - 2 * 16 - 22 - 16)
    }
}

// MARK: El total de la barra de compra

enum BarraDeCompraAncha {

    enum Forma: Equatable {
        /// Total a la izquierda y botón a la derecha, con este ancho (pt) de botón.
        case fila(anchoBoton: Double)
        /// Total (y su apoyo) en su renglón y el botón debajo, a todo el ancho.
        case apilada

        var esApilada: Bool { self == .apilada }

        /// Ancho fijo del botón; `nil` si va a todo el ancho.
        var anchoDelBoton: Double? {
            switch self {
            case .fila(let ancho): return ancho
            case .apilada: return nil
            }
        }
    }

    /// El botón «Comprar» mide esto cuando hay sitio, y no baja de lo mínimo (ícono + «Comprar» + relleno).
    static let anchoPreferidoDelBoton: Double = 168
    static let anchoMinimoDelBoton: Double = 128
    static let espacio: Double = 8
    static let tamanoDelTotal: Double = 24
    static let tamanoDelApoyo: Double = 14
    /// El ícono de información junto al total (14 pt) y su aire.
    static let anchoDelIconoDeInfo: Double = 18
    /// El renglón de apoyo puede ir a dos líneas, no a más.
    static let lineasDeApoyo: Double = 2

    /// Ancho que necesita el total entero, con su ícono.
    static func anchoDelTotal(total: String, escalaLetra: Double) -> Double {
        AnchoDeCifras.cifra(total, tamano: tamanoDelTotal, escalaLetra: escalaLetra) + anchoDelIconoDeInfo
    }

    /// Ancho que necesita el bloque del total: el total entero y, debajo, el apoyo en dos líneas como mucho.
    static func anchoDelBloque(total: String, apoyo: String, escalaLetra: Double) -> Double {
        let apoyoEnDosLineas: Double = (
            AnchoDeCifras.texto(apoyo, tamano: tamanoDelApoyo, escalaLetra: escalaLetra) / lineasDeApoyo
        ).rounded(.up)
        return max(anchoDelTotal(total: total, escalaLetra: escalaLetra), apoyoEnDosLineas)
    }

    /// Cómo se reparte la barra: el total NUNCA se corta. El bloque del total toma lo que necesita; el botón cede hasta su mínimo; si
    /// ni así caben los dos, el total va en su renglón y el botón debajo. Con letra grande siempre va apilada. Sin medir todavía
    /// (`anchoDeLaFila` 0) se usa la fila con el botón preferido.
    static func forma(
        anchoDeLaFila: Double, total: String, apoyo: String, escalaLetra: Double, letraGrande: Bool
    ) -> Forma {
        if letraGrande { return .apilada }
        guard anchoDeLaFila > 0 else { return .fila(anchoBoton: anchoPreferidoDelBoton) }
        let bloque: Double = anchoDelBloque(total: total, apoyo: apoyo, escalaLetra: escalaLetra)
        let libre: Double = anchoDeLaFila - bloque - espacio
        if libre >= anchoPreferidoDelBoton { return .fila(anchoBoton: anchoPreferidoDelBoton) }
        if libre >= anchoMinimoDelBoton { return .fila(anchoBoton: libre.rounded(.down)) }
        return .apilada
    }

    /// El ancho de la fila de la barra para un panel de `anchoDePanel` pt: menos los márgenes de la barra (16 por lado). Solo para
    /// pruebas y notas: la vista usa el ancho que de verdad mide.
    static func anchoDeLaFila(anchoDePanel: Double) -> Double {
        max(0, anchoDePanel - 2 * 16)
    }
}
