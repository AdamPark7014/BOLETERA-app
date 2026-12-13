import SwiftUI

/// Letra de la marca: Archivo, igual que la web y Android. Los títulos van en Archivo condensado y el resto en
/// Archivo a ancho normal. Los .ttf están en `Resources/Fonts` (salen de los de Android, con nombres PostScript
/// únicos) y se registran en `Info.plist` (`UIAppFonts`). Todo crece con Dynamic Type.
///
/// Para pantallas nuevas usa `Tipo` (`Escala.swift`). Las funciones de tamaño libre (`titulo(_:)`, `texto(_:_:)`)
/// siguen existiendo para el código anterior: ajustan el tamaño pedido al de la escala más cercano.
enum Tipografia {

    // MARK: Nombres de las fuentes (PostScript)

    enum Familia {
        static let regular = "Archivo-Regular"
        static let medium = "Archivo-Medium"
        static let semibold = "Archivo-SemiBold"
        static let bold = "Archivo-Bold"
        static let condSemibold = "ArchivoCondensed-SemiBold"
        static let condBold = "ArchivoCondensed-Bold"
        static let condExtrabold = "ArchivoCondensed-ExtraBold"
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

    /// Título en condensada, en un tamaño de la escala.
    static func titulo(_ t: TamanoTipo, _ peso: Font.Weight = .heavy) -> Font {
        .custom(nombreTitulo(peso), size: t.rawValue, relativeTo: t.estilo)
    }

    /// Texto en Archivo, en un tamaño de la escala.
    static func texto(_ t: TamanoTipo, _ peso: Font.Weight = .regular) -> Font {
        .custom(nombreTexto(peso), size: t.rawValue, relativeTo: t.estilo)
    }

    // MARK: Tamaño libre (código anterior)

    /// Títulos de pantalla («HOY», «BOLETOS»): condensada y pesada.
    static func titulo(_ tamano: CGFloat) -> Font {
        titulo(TamanoTipo.masCercano(a: tamano))
    }

    /// Texto corriente.
    static func texto(_ tamano: CGFloat, _ peso: Font.Weight = .regular) -> Font {
        texto(TamanoTipo.masCercano(a: tamano), peso)
    }

    /// Cifras grandes (ventas, totales): Archivo con dígitos del mismo ancho para que no «bailen».
    static func cifra(_ tamano: CGFloat, _ peso: Font.Weight = .bold) -> Font {
        texto(TamanoTipo.masCercano(a: tamano), peso).monospacedDigit()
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
