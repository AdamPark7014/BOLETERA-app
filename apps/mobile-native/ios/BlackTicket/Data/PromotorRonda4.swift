import CoreGraphics
import Foundation

// Reglas puras del promotor de la ronda 3 del capataz (iOS): medidas en pantallas anchas, texto que no se corta feo y
// etiquetas de la gráfica. Se prueban sin pantalla (`PromotorRonda4Tests`).

/// Medidas del promotor en iPad y en iPhone acostado (PR-03).
enum PromotorMedidas {
    /// Desde este ancho de la zona de contenido (sin el riel), Ventas y Entradas van en dos columnas.
    static let dosColumnasDesde: CGFloat = 700
    /// Tope del contenido: con más ancho se centra y los lados quedan libres.
    static let anchoMaximo: CGFloat = 1040

    static func usaDosColumnas(ancho: CGFloat) -> Bool {
        ancho >= dosColumnasDesde
    }

    /// Lo que mide la columna centrada del contenido (y del título): lo que hay, sin pasar del tope.
    static func anchoDeColumna(disponible: CGFloat) -> CGFloat {
        min(max(disponible, 0), anchoMaximo)
    }

    /// Ancho de cada una de las dos columnas dentro de una columna de `columna` pt con `margen` a los lados y `hueco` entre ellas.
    static func anchoDeCadaColumna(columna: CGFloat, margen: CGFloat, hueco: CGFloat) -> CGFloat {
        max(0, (columna - 2 * margen - hueco) / 2)
    }
}

/// Textos de una sola línea lógica: los separadores « · » no se quedan colgados al final de un renglón (PR-10).
enum PromotorTextoLinea {
    /// Espacio duro a cada lado del punto: la palabra de antes y la de después se pegan al punto y el renglón solo se
    /// corta en otros espacios.
    static let separador = "\u{00A0}·\u{00A0}"

    static func pegarSeparadores(_ texto: String) -> String {
        texto.replacingOccurrences(of: " · ", with: separador)
    }
}

/// Lo que dice el renglón de arriba del selector de evento (PR-04): con letra grande no se arrastra «toca para cambiar»
/// (el ícono ya lo dice) para que no se corte.
enum PromotorEncabezadoTexto {
    static func texto(posicion: String?, puedeCambiar: Bool, letraGrande: Bool) -> String {
        guard puedeCambiar else { return "Tu evento" }
        if letraGrande { return posicion ?? "Evento" }
        if let posicion { return "\(posicion) · toca para cambiar" }
        return "Evento · toca para cambiar"
    }
}

/// «Última hora» de Entradas (PR-13): sin entradas es un 0 neutro, no un «+0» azul.
enum PromotorEntradasTexto {
    static func ultimaHora(_ cantidad: Int) -> String {
        cantidad > 0 ? "+\(Formato.entero(cantidad))" : "0"
    }

    static func ultimaHoraTieneMovimiento(_ cantidad: Int) -> Bool {
        cantidad > 0
    }

    /// Lado del anillo: más chico cuando todavía no entra nadie (un círculo vacío enorme no dice nada) y más grande con letra grande.
    static func ladoDelAnillo(adentro: Int, letraGrande: Bool) -> CGFloat {
        let base: CGFloat = adentro > 0 ? 190 : 150
        return letraGrande ? base + 40 : base
    }
}

/// Etiquetas con el valor sobre cada barra de «Ventas por día» (PR-14): solo cuando caben sin encimarse.
enum PromotorEtiquetasGrafica {
    static let maximoBoletos = 12
    static let maximoIngreso = 5

    static func mostrar(puntos: Int, metrica: PromotorMetrica) -> Bool {
        guard puntos > 0 else { return false }
        switch metrica {
        case .boletos: return puntos <= maximoBoletos
        case .ingreso: return puntos <= maximoIngreso
        }
    }

    /// PR4-02: cada cuántos días lleva fecha el eje: una por barra hasta 8 barras; con más, una de cada tantas para que no se
    /// pisen (a lo más unas 8 fechas visibles).
    static func cadaCuantosDias(puntos: Int) -> Int {
        max(1, Int((Double(puntos) / 8.0).rounded(.up)))
    }

    static func texto(_ valor: Double, metrica: PromotorMetrica) -> String {
        switch metrica {
        case .boletos: return Formato.entero(Int(valor.rounded()))
        case .ingreso: return Formato.pesos(valor)
        }
    }
}
