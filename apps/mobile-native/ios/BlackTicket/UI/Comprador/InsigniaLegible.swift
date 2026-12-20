import SwiftUI

/// Etiqueta de color («Música», «Agotado», «Esta semana») con el texto SIEMPRE a 4.5:1 o más sobre su relleno
/// (`CarteleraChipLegible`). Como `Insignia`, pero con relleno plano, un solo renglón (la etiqueta no se parte: si no cabe,
/// baja la fila entera, ver `CompradorFlujo`) y sin depender de la opacidad de la tarjeta que la lleva.
struct InsigniaLegible: View {
    @Environment(\.piel) private var piel

    let texto: String
    /// Color del tema en `0xRRGGBB`.
    let hex: UInt32
    var tamano: CGFloat = 12

    var body: some View {
        if piel.v2 { v2 } else { clasica }
    }

    /// v2: sin tonos por categoría. El estado manda (rojo si es de peligro, ámbar si apura); cualquier otra cosa es una
    /// pastilla neutra de superficie 3 con letra secundaria.
    @ViewBuilder
    private var v2: some View {
        let colores: BtColores = piel.bt
        let esPeligro: Bool = hex == piel.hex.peligro
        let esAviso: Bool = hex == HexModulo.ambar
        Text(texto)
            .font(BtFuente.captionSemibold)
            .foregroundStyle(esPeligro ? colores.danger : (esAviso ? colores.warn : colores.text2))
            .lineLimit(1)
            .fixedSize(horizontal: true, vertical: true)
            .padding(.horizontal, 8)
            .padding(.vertical, 3)
            .background(esPeligro ? colores.dangerWash : (esAviso ? colores.warnWash : colores.surface3), in: Capsule())
    }

    @ViewBuilder
    private var clasica: some View {
        let relleno: UInt32 = CarteleraChipLegible.relleno(color: hex, sobre: piel.hex.superficie)
        let tinta: UInt32 = CarteleraChipLegible.texto(color: hex, sobre: piel.hex.superficie)
        Text(texto)
            .font(Tipografia.texto(tamano, .bold))
            .foregroundStyle(Color(hex: tinta))
            .lineLimit(1)
            .fixedSize(horizontal: true, vertical: true)
            .padding(.horizontal, 8)
            .padding(.vertical, 3)
            .background(Color(hex: relleno), in: Capsule())
    }
}
