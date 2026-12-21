import SwiftUI

// Letra del sistema v4: Archivo ANCHO (ancho 112, la de los títulos y las cifras) y Geist (el resto), con Geist Mono para folios y
// códigos. Los .ttf son instancias estáticas de las fuentes variables de la maqueta (SIL Open Font License; ver
// `apps/mobile-native/licencias`), con nombres PostScript únicos, y se registran en `Info.plist` (`UIAppFonts`).
// Todo crece con Dynamic Type (`relativeTo`); el interlineado y el rastro salen de `tokens.css` (papeles `.t-*`).

enum V4Fuente {
    static let anchoBold = "ArchivoAncho-Bold"
    static let anchoSemibold = "ArchivoAncho-SemiBold"
    static let regular = "Geist-Regular"
    static let medium = "Geist-Medium"
    static let semibold = "Geist-SemiBold"
    static let mono = "GeistMono-Medium"

    /// Las seis, para la prueba que comprueba que quedaron registradas.
    static let todas: [String] = [anchoBold, anchoSemibold, regular, medium, semibold, mono]
}

/// Un papel tipográfico: fuente, tamaño, interlínea y rastro (en em). Mismos números que `.t-*` de `tokens.css`.
struct V4Rol {
    let fuente: String
    let tam: CGFloat
    let estilo: Font.TextStyle
    /// Interlínea de diseño, en pt.
    let linea: CGFloat
    /// Rastro en em (negativo aprieta).
    let rastro: CGFloat
    /// Alto natural de la fuente por pt de tamaño: Archivo 1.088, Geist 1.3.
    let natural: CGFloat
    var cifras = false

    var font: Font {
        let base: Font = Font.custom(fuente, size: tam, relativeTo: estilo)
        return cifras ? base.monospacedDigit() : base
    }

    /// Lo que falta para llegar a la interlínea de diseño (nunca negativo: el texto no se encima).
    var interlinea: CGFloat { max(0, linea - tam * natural) }
}

extension V4Rol {
    private static let ancho: CGFloat = 1.088
    private static let texto: CGFloat = 1.3

    /// Título del evento.
    static let display = V4Rol(fuente: V4Fuente.anchoBold, tam: 40, estilo: .largeTitle, linea: 42, rastro: -0.03, natural: ancho)
    /// Título de pantalla y saludo.
    static let titulo = V4Rol(fuente: V4Fuente.anchoBold, tam: 32, estilo: .title, linea: 36, rastro: -0.028, natural: ancho)
    /// Título de sección.
    static let seccion = V4Rol(fuente: V4Fuente.anchoSemibold, tam: 20, estilo: .title3, linea: 24, rastro: -0.015, natural: ancho)
    /// Cifras: extra grande, grande y media (dígitos del mismo ancho).
    static let cifraXL = V4Rol(fuente: V4Fuente.anchoBold, tam: 48, estilo: .largeTitle, linea: 48, rastro: -0.035, natural: ancho, cifras: true)
    static let cifraL = V4Rol(fuente: V4Fuente.anchoBold, tam: 32, estilo: .title, linea: 34, rastro: -0.03, natural: ancho, cifras: true)
    static let cifraM = V4Rol(fuente: V4Fuente.anchoBold, tam: 22, estilo: .title3, linea: 26, rastro: -0.02, natural: ancho, cifras: true)
    /// Cifra chica de las tarjetas (precio de una zona, total de una fila).
    static let cifraS = V4Rol(fuente: V4Fuente.anchoBold, tam: 17, estilo: .headline, linea: 22, rastro: -0.015, natural: ancho, cifras: true)
    static let cuerpo = V4Rol(fuente: V4Fuente.regular, tam: 16, estilo: .body, linea: 23, rastro: 0, natural: texto)
    static let fuerte = V4Rol(fuente: V4Fuente.semibold, tam: 16, estilo: .body, linea: 22, rastro: 0, natural: texto)
    static let etiqueta = V4Rol(fuente: V4Fuente.medium, tam: 14, estilo: .subheadline, linea: 18, rastro: 0, natural: texto)
    static let meta = V4Rol(fuente: V4Fuente.regular, tam: 13, estilo: .footnote, linea: 18, rastro: 0, natural: texto)
    /// Etiqueta de la barra inferior (12 pt: el mínimo del sistema en apps).
    static let pestana = V4Rol(fuente: V4Fuente.semibold, tam: 12, estilo: .caption, linea: 14, rastro: 0, natural: texto)
    /// Folios, referencias y códigos.
    static let mono = V4Rol(fuente: V4Fuente.mono, tam: 13, estilo: .footnote, linea: 18, rastro: 0.01, natural: texto)
}

extension Text {
    /// Aplica un papel del sistema v4: fuente, rastro e interlínea.
    func v4(_ rol: V4Rol) -> some View {
        self
            .font(rol.font)
            .tracking(rol.rastro * rol.tam)
            .lineSpacing(rol.interlinea)
    }
}
