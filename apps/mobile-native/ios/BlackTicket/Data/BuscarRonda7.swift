import SwiftUI

// Reglas puras del campo de búsqueda propio de Buscar (ronda 6 del capataz, COMP-R3-05 y COMP-R5-02). El campo del sistema
// (`.searchable`) dibujaba dos equis a la vez, la de borrar texto y la de cancelar, y en letra grande la de cancelar era un
// círculo del tamaño del campo. El campo propio tiene UNA sola equis (borrar) y «Cancelar» como texto.

enum BuscarCampoLogica {
    /// Lo que dice el campo vacío. Con letra grande, una sola palabra: el texto de ayuda no se corta.
    static func prompt(letraGrande: Bool) -> String {
        letraGrande ? "Buscar" : "Busca eventos, artistas o frases"
    }

    /// La equis de borrar solo sale si hay algo escrito.
    static func muestraBorrar(texto: String) -> Bool {
        !texto.isEmpty
    }

    /// «Cancelar» (texto) sale mientras el campo tiene el teclado.
    static func muestraCancelar(enfocado: Bool) -> Bool {
        enfocado
    }

    /// Con letra grande el campo ocupa todo el ancho y «Cancelar» baja debajo de él (a la derecha): el texto escrito no
    /// pierde sitio. Con letra normal va a la derecha del campo, en el mismo renglón.
    static func cancelarDebajo(letraGrande: Bool) -> Bool {
        letraGrande
    }

    /// Cuántas equis hay a la vista a la vez: como mucho una (la de borrar). «Cancelar» es un texto, no una equis.
    static func equisVisibles(texto: String) -> Int {
        muestraBorrar(texto: texto) ? 1 : 0
    }
}
