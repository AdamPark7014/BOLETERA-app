import CoreGraphics
import Foundation

// Reglas puras del promotor de la ronda 5 del capataz (ronda 3 de iOS): la columna de Entradas y Perfil, la pista del
// selector de evento con letra grande y el texto del archivo de ventas. Se prueban sin pantalla (`PromotorRonda5Tests`).

extension PromotorMedidas {
    /// Ancho de la columna de Entradas (y de su título y selector de evento). Ronda 7 (PR3-02): Ventas, Entradas y Perfil usan
    /// la MISMA columna de tableta (`anchoMaximo`, la misma del Perfil en dos columnas), así el título empieza en la misma x en
    /// las tres pestañas; antes Entradas y Perfil iban a 640 pt y Ventas a 1040, y el título saltaba 201 pt en iPad horizontal.
    /// El parámetro se conserva por las llamadas anteriores: la columna ya no depende de la postura.
    static func columnaDeEntradas(telefonoApaisado: Bool) -> CGFloat {
        anchoMaximo
    }

    /// Entradas va en dos columnas (anillo a un lado, datos al otro) con ancho para ello, en iPad y con el teléfono acostado
    /// (ronda 7: antes solo acostado, y en iPad quedaba una columna de 640 pt con las mitades vacías).
    static func entradasEnDosColumnas(ancho: CGFloat, telefonoApaisado: Bool) -> Bool {
        usaDosColumnas(ancho: ancho)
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
