import SwiftUI

/// Letra de la marca en el diseño v4: títulos en Archivo ancho y texto en Geist, igual que Android. Los .ttf están en
/// `Resources/Fonts` y se registran en `Info.plist` (`UIAppFonts`). Todo crece con Dynamic Type.
///
/// Para pantallas nuevas usa `Tipo` (`Escala.swift`). Las funciones de tamaño libre (`titulo(_:)`, `texto(_:_:)`)
/// siguen existiendo para el código anterior: ajustan el tamaño pedido al de la escala más cercano.
enum Tipografia {

    // MARK: Nombres de las fuentes (PostScript)

    enum Familia {
        static let regular = "Geist-Regular"
        static let medium = "Geist-Medium"
        static let semibold = "Geist-SemiBold"
        /// Geist no trae negrita: de seminegrita para arriba se queda en seminegrita.
        static let bold = "Geist-SemiBold"
        static let condSemibold = "ArchivoAncho-SemiBold"
        static let condBold = "ArchivoAncho-Bold"
        static let condExtrabold = "ArchivoAncho-Bold"
    }

    /// Nombre de la fuente de texto para un peso.
    static func nombreTexto(_ peso: Font.Weight) -> String {
        switch peso {
        case .ultraLight, .thin, .light, .regular: return Familia.regular
        case .medium: return Familia.medium
        case .semibold: return Familia.semibold
        default: return Familia.bold
        }
    }

    /// Nombre de la fuente de títulos para un peso.
    static func nombreTitulo(_ peso: Font.Weight) -> String {
        switch peso {
        case .ultraLight, .thin, .light, .regular, .medium, .semibold: return Familia.condSemibold
        case .bold: return Familia.condBold
        default: return Familia.condExtrabold
        }
    }

    // MARK: Escala

    /// Archivo ancho ocupa más que la condensada para la que se midió la escala: el título baja en la misma proporción.
    static let proporcionTitulo: CGFloat = 0.84

    /// Título en Archivo ancho, en un tamaño de la escala.
    static func titulo(_ t: TamanoTipo, _ peso: Font.Weight = .heavy) -> Font {
        .custom(nombreTitulo(peso), size: (t.rawValue * proporcionTitulo).rounded(), relativeTo: t.estilo)
    }

    /// Texto en Geist, en un tamaño de la escala.
    static func texto(_ t: TamanoTipo, _ peso: Font.Weight = .regular) -> Font {
        .custom(nombreTexto(peso), size: t.rawValue, relativeTo: t.estilo)
    }

    // MARK: Tamaño libre (código anterior)

    /// Títulos de pantalla («HOY», «BOLETOS»): Archivo ancho y pesada.
    static func titulo(_ tamano: CGFloat) -> Font {
        titulo(TamanoTipo.masCercano(a: tamano))
    }

    /// Texto corriente.
    static func texto(_ tamano: CGFloat, _ peso: Font.Weight = .regular) -> Font {
        texto(TamanoTipo.masCercano(a: tamano), peso)
    }

    /// Cifras (ventas, totales): las grandes en Archivo ancho y las chicas en Geist, con dígitos del mismo ancho para que no «bailen».
    static func cifra(_ tamano: CGFloat, _ peso: Font.Weight = .bold) -> Font {
        let grande: Bool = tamano >= 20 && peso != .regular
        let t: TamanoTipo = TamanoTipo.masCercano(a: tamano)
        return (grande ? titulo(t, peso) : texto(t, peso)).monospacedDigit()
    }

    /// Códigos de boleto y folios.
    static func codigo(_ tamano: CGFloat) -> Font {
        .system(size: tamano, weight: .medium, design: .monospaced)
    }

    /// Tamaño exacto que NO está en la escala y que no crece con Dynamic Type: solo para el monto de cobro de la
    /// taquilla y el veredicto de la puerta, que ya son enormes por diseño.
    static func fijo(_ tamano: CGFloat, _ peso: Font.Weight = .bold, condensada: Bool = false) -> Font {
        .custom(condensada ? nombreTitulo(peso) : nombreTexto(peso), fixedSize: tamano)
    }
}

/// Título de pantalla con subtítulo, en la letra de la marca.
struct EncabezadoPantalla: View {
    @Environment(\.piel) private var piel
    let titulo: String
    var subtitulo: String? = nil
    var tamano: CGFloat = 28

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(titulo.uppercased())
                .font(Tipografia.titulo(tamano))
                .foregroundStyle(piel.tinta)
                .accessibilityAddTraits(.isHeader)
            if let subtitulo {
                Text(subtitulo)
                    .font(Tipo.secundario)
                    .foregroundStyle(piel.tintaSuave)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}
