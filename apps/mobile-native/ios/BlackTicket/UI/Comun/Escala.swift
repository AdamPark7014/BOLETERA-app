import SwiftUI

/// Escala común de la app (gemela de `ui/comun/Escala.kt` de Android): espaciado, esquinas, alturas y siete
/// tamaños de letra. Ninguna pantalla pone números sueltos: usa estos nombres.

/// Espaciado: solo múltiplos de 8 (y la mitad, 4, para pegar una ayuda a su campo).
enum Esp {
    static let mini: CGFloat = 4
    static let s: CGFloat = 8
    static let m: CGFloat = 16
    static let l: CGFloat = 24
    static let xl: CGFloat = 32
    static let xxl: CGFloat = 48

    /// Margen lateral de toda pantalla de contenido. Igual en los cinco perfiles.
    static let margen: CGFloat = 16
    /// Margen de Entrar y Crear cuenta: formularios a pantalla completa, con más aire.
    static let margenForma: CGFloat = 24
}

/// Esquinas: un solo valor por tipo de pieza.
enum Radio {
    static let campo: CGFloat = 14
    static let boton: CGFloat = 14
    static let chip: CGFloat = 20
    static let tarjeta: CGFloat = 20
    static let hoja: CGFloat = 28
}

/// Alturas mínimas. El área táctil mínima es 48 pt en todo (Apple pide 44).
enum Alto {
    static let campo: CGFloat = 56
    static let boton: CGFloat = 56
    static let fila: CGFloat = 56
    static let toque: CGFloat = 48
}

/// Los siete tamaños de letra y ninguno más: 48 · 28 · 24 · 20 · 16 · 14 · 12.
/// Crecen con el tamaño de letra del sistema (Dynamic Type) cada uno relativo a su estilo.
enum TamanoTipo: CGFloat, CaseIterable {
    case display = 48
    case titulo = 28
    case grande = 24
    case subtitulo = 20
    case cuerpo = 16
    case secundario = 14
    case etiqueta = 12

    /// Estilo de Dynamic Type con el que crece este tamaño.
    var estilo: Font.TextStyle {
        switch self {
        case .display: return .largeTitle
        case .titulo: return .title
        case .grande: return .title2
        case .subtitulo: return .title3
        case .cuerpo: return .body
        case .secundario: return .subheadline
        case .etiqueta: return .caption
        }
    }

    /// El tamaño de la escala más cercano a uno cualquiera. Así el código viejo, que pedía 13, 15 o 17, cae en la escala.
    static func masCercano(a valor: CGFloat) -> TamanoTipo {
        if valor <= 12.5 { return .etiqueta }
        if valor <= 15 { return .secundario }
        if valor <= 18 { return .cuerpo }
        if valor <= 22 { return .subtitulo }
        if valor <= 26 { return .grande }
        if valor <= 38 { return .titulo }
        return .display
    }
}

/// Letra por rol, con Archivo. `Tipo.cuerpo` es el texto corrido; `Tipo.titulo` el título de pantalla en condensada.
enum Tipo {
    /// 48: pantalla de bienvenida.
    static let display = Tipografia.titulo(.display)
    /// 28: título de pantalla (`TopBarBT`).
    static let titulo = Tipografia.titulo(.titulo)
    /// 24: nombre de persona, cifra grande.
    static let grande = Tipografia.texto(.grande, .bold)
    /// 20: encabezado de sección.
    static let subtitulo = Tipografia.texto(.subtitulo, .semibold)
    /// 16: texto corrido, botones, campos.
    static let cuerpo = Tipografia.texto(.cuerpo, .regular)
    /// 14: texto secundario, ayudas, subtítulos.
    static let secundario = Tipografia.texto(.secundario, .regular)
    /// 12: etiquetas y pies. Nada va más chico.
    static let etiqueta = Tipografia.texto(.etiqueta, .medium)

    /// Variantes en negritas de uso común.
    static let cuerpoNegrita = Tipografia.texto(.cuerpo, .bold)
    static let cuerpoSemi = Tipografia.texto(.cuerpo, .semibold)
    static let secundarioNegrita = Tipografia.texto(.secundario, .bold)
    static let secundarioSemi = Tipografia.texto(.secundario, .semibold)
    static let etiquetaNegrita = Tipografia.texto(.etiqueta, .bold)
}

extension View {
    /// Cifras tabulares: los dígitos miden lo mismo y las columnas no bailan.
    func tnum() -> some View { self.monospacedDigit() }
}
