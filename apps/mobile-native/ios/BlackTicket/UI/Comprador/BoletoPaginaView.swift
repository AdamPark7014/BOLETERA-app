import SwiftUI

/// Una página del carrusel de boletos de un evento: el QR rotativo si el boleto sirve,
/// o una explicación clara de por qué ya no sirve. La clave de firma solo se pasa a `CodigoRotativoView`.
struct BoletoPaginaView: View {
    @Environment(\.piel) private var piel

    let boleto: WalletTicket
    let eventId: String
    let numero: Int
    let total: Int
    /// Espacio al pie para que los puntos del carrusel no tapen nada.
    var espacioInferior: CGFloat = 0

    private var titulo: String {
        total > 1 ? "Boleto \(numero) de \(total)" : "Tu boleto"
    }

    var body: some View {
        VStack(spacing: 10) {
            encabezado
            if boleto.esUtilizable {
                CodigoRotativoView(boleto: boleto, eventId: eventId, lado: 240)
            } else {
                BoletoInactivoView(boleto: boleto)
            }
            Text(boleto.ubicacion)
                .font(Tipografia.texto(14, .semibold))
                .foregroundStyle(piel.tintaSuave)
                .lineLimit(1)
                .minimumScaleFactor(0.8)
        }
        .padding(.top, 14)
        .padding(.bottom, 12 + espacioInferior)
        .padding(.horizontal, 12)
        .frame(maxWidth: .infinity)
        .background(piel.superficie, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 20, style: .continuous).stroke(piel.borde, lineWidth: 1)
        )
        .padding(.horizontal, 2)
        .accessibilityElement(children: .contain)
        .accessibilityLabel("\(titulo). \(boleto.ubicacion)")
    }

    private var encabezado: some View {
        HStack(spacing: 8) {
            Text(titulo)
                .font(Tipografia.texto(14, .bold))
                .foregroundStyle(piel.tinta)
            Spacer(minLength: 8)
            if boleto.esUtilizable {
                Insignia(texto: "Vigente", color: piel.exito)
            } else {
                Insignia(texto: CompradorBoletosLogica.estadoInactivo(boleto).titulo, color: BoletoInactivoView.color(de: boleto, piel: piel))
            }
        }
        .padding(.horizontal, 4)
    }
}

/// El lugar del QR cuando el boleto ya no abre la puerta: ícono, título y una frase.
struct BoletoInactivoView: View {
    @Environment(\.piel) private var piel
    let boleto: WalletTicket

    /// Color del estado: cada uno distinto y ninguno en gris.
    static func color(de boleto: WalletTicket, piel: Piel) -> Color {
        switch boleto.status.uppercased() {
        case "USED": return ColorModulo.turquesa
        case "REFUNDED": return ColorModulo.ambar
        case "CANCELLED": return piel.peligro
        case "TRANSFERRED": return ColorModulo.azul
        default: return piel.aviso
        }
    }

    var body: some View {
        let estado: EstadoBoletoInactivo = CompradorBoletosLogica.estadoInactivo(boleto)
        let color: Color = Self.color(de: boleto, piel: piel)
        VStack(spacing: 10) {
            Image(systemName: estado.icono)
                .font(.system(size: 56, weight: .semibold))
                .foregroundStyle(color)
            Text(estado.titulo)
                .font(Tipografia.texto(22, .bold))
                .foregroundStyle(piel.tinta)
            Text(estado.detalle)
                .font(Tipografia.texto(15))
                .foregroundStyle(piel.tintaSuave)
                .multilineTextAlignment(.center)
                .padding(.horizontal, 16)
        }
        .frame(maxWidth: .infinity, minHeight: 240)
        .accessibilityElement(children: .combine)
    }
}
