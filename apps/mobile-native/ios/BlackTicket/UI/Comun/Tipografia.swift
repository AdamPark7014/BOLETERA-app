import SwiftUI

/// Letra de la marca. En la web los títulos van en Bebas Neue y el texto en Space Grotesk; aquí no se
/// empaqueta ninguna fuente (no se descarga nada), así que los títulos usan la del sistema en peso
/// pesado y ancho condensado, que se parece. Para cambiarla basta tocar este archivo.
enum Tipografia {

    /// Títulos grandes de pantalla («HOY», «BOLETOS»): condensada y pesada.
    static func titulo(_ tamano: CGFloat) -> Font {
        .system(size: tamano, weight: .heavy).width(.condensed)
    }

    /// Texto corriente.
    static func texto(_ tamano: CGFloat, _ peso: Font.Weight = .regular) -> Font {
        .system(size: tamano, weight: peso)
    }

    /// Cifras grandes (ventas, totales): redondeada y con dígitos del mismo ancho para que no «bailen».
    static func cifra(_ tamano: CGFloat, _ peso: Font.Weight = .bold) -> Font {
        .system(size: tamano, weight: peso, design: .rounded).monospacedDigit()
    }

    /// Códigos de boleto y folios.
    static func codigo(_ tamano: CGFloat) -> Font {
        .system(size: tamano, weight: .medium, design: .monospaced)
    }
}

/// Título de pantalla con subtítulo, en la letra de la marca.
struct EncabezadoPantalla: View {
    @Environment(\.piel) private var piel
    let titulo: String
    var subtitulo: String? = nil
    var tamano: CGFloat = 34

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(titulo.uppercased())
                .font(Tipografia.titulo(tamano))
                .foregroundStyle(piel.tinta)
                .accessibilityAddTraits(.isHeader)
            if let subtitulo {
                Text(subtitulo)
                    .font(Tipografia.texto(14))
                    .foregroundStyle(piel.tintaSuave)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}
