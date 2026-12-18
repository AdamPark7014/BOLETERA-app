import CoreGraphics
import Foundation

// Reglas puras del promotor de la ronda 5 del capataz (ronda 3 de iOS): la columna de Entradas y Perfil, la pista del
// selector de evento con letra grande y el texto del archivo de ventas. Se prueban sin pantalla (`PromotorRonda5Tests`).

extension PromotorMedidas {
    /// Ancho de la columna de Entradas (y de su título y selector de evento). En iPad es UNA columna del mismo ancho que la
    /// del Perfil, con el título alineado a ella (PR3-02): con dos columnas el contenido de Entradas dejaba más de la mitad
    /// de la pantalla vacía. Solo el teléfono acostado, que no tiene alto, usa el ancho completo y dos columnas.
    static func columnaDeEntradas(telefonoApaisado: Bool) -> CGFloat {
        telefonoApaisado ? anchoMaximo : MedidasEquipo.perfilMax
    }

    /// Entradas va en dos columnas (anillo a un lado, datos al otro) solo en el teléfono acostado y con ancho para ello.
    static func entradasEnDosColumnas(ancho: CGFloat, telefonoApaisado: Bool) -> Bool {
        telefonoApaisado && usaDosColumnas(ancho: ancho)
    }
}

extension PromotorEncabezadoTexto {
    /// La pista «toca para cambiar» que con letra grande va en su propio renglón, apilada bajo el evento (PR3-05): en el
    /// renglón de arriba no cabe sin cortarse, pero tampoco puede desaparecer y dejar solo una flecha. `nil` si el evento no
    /// se puede cambiar o la letra es normal (ahí la pista va en el renglón de arriba, `texto`).
    static func pistaApilada(puedeCambiar: Bool, letraGrande: Bool) -> String? {
        (puedeCambiar && letraGrande) ? "Toca para cambiar de evento" : nil
    }
}

/// El botón del archivo de ventas: dice lo que hace («Descargar»), sin la jerga «preparar» ni «CSV» (PR3-04).
enum PromotorArchivoTexto {
    static func titulo(hayArchivo: Bool) -> String {
        hayArchivo ? "Descargar de nuevo" : "Descargar ventas"
    }
}
