import SwiftUI
import UIKit

// Medidas y reglas de las apps de EQUIPO (Promotor, Taquilla y Puerta) que dependen del tamaño de la pantalla: cuándo hay
// riel en vez de barra, cuánto mide la columna de contenido, si el teclado numérico cabe o hay que dar un campo, y cuándo
// el texto del avatar va en tinta oscura. Es la gemela de `ui/comun/Adaptativo.kt` y `ui/comun/Avatar.kt` de Android
// (commit 307a157). Todo son funciones puras: se prueban sin pantalla (`AdaptableEquipoTests`).

enum MedidasEquipo {
    /// Desde este ancho la navegación pasa de barra abajo a riel a la izquierda.
    static let corteRiel: CGFloat = 600
    /// El teclado numérico de la taquilla nunca pasa de este ancho: en un iPad, centrado.
    static let tecladoMax: CGFloat = 480
    /// Una columna de lectura (listas, formularios, cobro) no se estira más que esto.
    static let columnaMax: CGFloat = 600
    /// El marco de lectura del escáner de la puerta.
    static let escanerMax: CGFloat = 480
    /// Perfil de equipo: un formulario, no una tabla.
    static let perfilMax: CGFloat = 640
    /// Promotor: tableros con cifras y listas, un poco más anchos.
    static let promotorMax: CGFloat = 720
    /// La navegación y las teclas no crecen más que esto con la letra grande del sistema (1.3 veces).
    static let letraTope: CGFloat = 1.3
    /// El tamaño de Dynamic Type que corresponde a ese tope (xxxLarge = 1.35).
    static let letraTopeDinamica: DynamicTypeSize = .xxxLarge

    /// Riel a la izquierda desde 600 pt de ancho, o con el aparato acostado (más ancho que alto).
    static func usaRiel(ancho: CGFloat, alto: CGFloat) -> Bool {
        ancho >= corteRiel || ancho > alto
    }

    /// Ancho de una columna centrada: lo que hay menos los márgenes, sin pasar de `maximo`.
    static func anchoDeColumna(disponible: CGFloat, maximo: CGFloat, margen: CGFloat = Esp.margen) -> CGFloat {
        min(max(disponible - 2 * margen, 0), maximo)
    }

    /// Ancho libre desde el que el Perfil pasa a dos columnas (iPad, iPhone acostado con riel). Con letra grande nunca.
    static let perfilDosColumnasDesde: CGFloat = 700
    /// El Perfil en dos columnas y las tres pestañas del promotor comparten este ancho máximo: el título empieza en la
    /// misma x en todas (PR3-02).
    static let perfilDosColumnasMax: CGFloat = 1040

    /// ¿El Perfil va en dos columnas con este ancho libre? Función pura (`ComunRonda7Tests`).
    static func perfilEnDosColumnas(ancho: CGFloat, letraGrande: Bool) -> Bool {
        !letraGrande && ancho >= perfilDosColumnasDesde
    }

    /// El ancho máximo de la columna del Perfil: `columnaUnica` (640 por omisión) en una columna, 1040 en dos. El promotor pasa
    /// 1040 también para una columna: sus tres pestañas empiezan en la misma x.
    static func columnaDePerfil(dosColumnas: Bool, columnaUnica: CGFloat = perfilMax) -> CGFloat {
        dosColumnas ? perfilDosColumnasMax : columnaUnica
    }
}

/// Reglas del teclado numérico de la taquilla: 4 filas de teclas de 56 a 96 pt. Si ni las 4 filas mínimas caben en el
/// alto libre (teléfono acostado, letra grande, teclado del sistema), en lugar del teclado va un campo con teclado decimal.
enum ReglasTeclado {
    static let filas = 4
    static let teclaMin: CGFloat = 56
    static let teclaMax: CGFloat = 96
    static let separacion: CGFloat = 8

    /// Alto que ocupan las 4 filas con sus teclas al mínimo.
    static var altoMinimo: CGFloat { CGFloat(filas) * teclaMin + CGFloat(filas - 1) * separacion }
    /// Alto con las teclas al máximo.
    static var altoMaximo: CGFloat { CGFloat(filas) * teclaMax + CGFloat(filas - 1) * separacion }

    /// ¿Caben las 4 filas de 56 pt en este alto?
    static func cabe(alto: CGFloat) -> Bool { alto >= altoMinimo }

    /// Alto de una tecla para el alto libre: reparte lo que hay, entre 56 y 96 pt.
    static func alturaDeTecla(alto: CGFloat) -> CGFloat {
        let reparto = (alto - CGFloat(filas - 1) * separacion) / CGFloat(filas)
        return min(max(reparto, teclaMin), teclaMax)
    }
}

// MARK: Avatar legible

/// Luminancia relativa de WCAG para un color `0xRRGGBB`.
func luminanciaRelativa(_ hex: UInt32) -> Double {
    func canal(_ valor: UInt32) -> Double {
        let c = Double(valor) / 255
        return c <= 0.03928 ? c / 12.92 : pow((c + 0.055) / 1.055, 2.4)
    }
    let r = canal((hex >> 16) & 0xFF)
    let g = canal((hex >> 8) & 0xFF)
    let b = canal(hex & 0xFF)
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/// Contraste de WCAG entre dos colores `0xRRGGBB` (de 1 a 21).
func contrasteWcag(_ a: UInt32, _ b: UInt32) -> Double {
    let la = luminanciaRelativa(a)
    let lb = luminanciaRelativa(b)
    return (max(la, lb) + 0.05) / (min(la, lb) + 0.05)
}

enum TintaAvatar {
    /// La tinta oscura del sistema de diseño (la misma de «sobre ámbar» de la taquilla).
    static let oscura: UInt32 = 0x1A1205
    /// Contraste mínimo del texto grande (WCAG AA para texto de más de 18 pt o negritas).
    static let contrasteMinimo = 3.0
}

/// Si la letra blanca no llega a 3:1 sobre el fondo del avatar y la tinta oscura sí lo hace mejor, va oscura (ámbar de la
/// taquilla, verde claro de la puerta). Sobre cobre, verdes oscuros y la tinta del admin se queda blanca.
func avatarUsaTintaOscura(fondo: UInt32) -> Bool {
    let conBlanco = contrasteWcag(0xFFFFFF, fondo)
    if conBlanco >= TintaAvatar.contrasteMinimo { return false }
    return contrasteWcag(TintaAvatar.oscura, fondo) > conBlanco
}

extension Color {
    /// El color en `0xRRGGBB` si se puede leer (los colores de los perfiles son sRGB fijos); `nil` si no.
    var hexSRGB: UInt32? {
        let ui = UIColor(self)
        var r: CGFloat = 0
        var g: CGFloat = 0
        var b: CGFloat = 0
        var a: CGFloat = 0
        guard ui.getRed(&r, green: &g, blue: &b, alpha: &a) else { return nil }
        func byte(_ v: CGFloat) -> UInt32 { UInt32((min(max(v, 0), 1) * 255).rounded()) }
        return (byte(r) << 16) | (byte(g) << 8) | byte(b)
    }
}

extension View {
    /// La letra de este bloque (barra, riel, teclas) crece con el sistema solo hasta 1.3 veces: más, y las etiquetas se
    /// cortan o se encimarían.
    func letraAcotada() -> some View {
        dynamicTypeSize(...MedidasEquipo.letraTopeDinamica)
    }

    /// Centra una columna con tope de ancho (por omisión, los 600 pt de las pantallas de equipo).
    func columnaCentrada(maximo: CGFloat = MedidasEquipo.columnaMax, alineacion: Alignment = .top) -> some View {
        frame(maxWidth: maximo)
            .frame(maxWidth: .infinity, alignment: alineacion)
    }
}
