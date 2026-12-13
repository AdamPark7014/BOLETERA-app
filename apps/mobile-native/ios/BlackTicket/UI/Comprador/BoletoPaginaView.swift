import SwiftUI

/// Una página del carrusel de boletos de un evento: el QR rotativo si el boleto sirve,
/// o una explicación clara de por qué ya no sirve. La clave de firma solo se pasa a `CodigoRotativoView`.
struct BoletoPaginaView: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamano

    let boleto: WalletTicket
    let eventId: String
    let numero: Int
    let total: Int
    /// Espacio al pie para que los puntos del carrusel no tapen nada.
    var espacioInferior: CGFloat = 0
    /// Lado del QR. En horizontal en teléfono se achica para que quepa sin tener que deslizar.
    var lado: CGFloat = 240
    /// Número corto del boleto («#D899»): distingue un boleto de otro cuando hay varios.
    var etiqueta: String? = nil

    private var grande: Bool { Adaptable.esLetraGrande(tamano) }

    private var titulo: String {
        let base: String = CompradorLogica.etiquetaBoleto(numero, de: total)
        if total > 1, let etiqueta, !etiqueta.isEmpty { return base + " · " + etiqueta }
        return base
    }

    var body: some View {
        VStack(spacing: 10) {
            encabezado
            if boleto.esUtilizable {
                CodigoRotativoView(boleto: boleto, eventId: eventId, lado: lado)
            } else {
                BoletoInactivoView(boleto: boleto, alto: lado)
            }
            Text(boleto.ubicacion)
                .font(Tipografia.cifra(14, .semibold))
                .foregroundStyle(piel.tintaSuave)
                .lineLimit(grande ? nil : 1)
                .minimumScaleFactor(grande ? 1 : 0.8)
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
        }
        .padding(.top, lado < 240 ? 8 : 14)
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

    /// «Boleto 2 de 3» y su estado en una fila; con letra grande, uno debajo del otro para que ninguno se corte.
    private var encabezado: some View {
        let disposicion: AnyLayout = CompradorMedidas.filaOColumna(
            apilar: grande, horizontal: .leading, vertical: .center, espacio: Esp.s
        )
        return disposicion {
            Text(titulo)
                .font(Tipografia.cifra(14, .bold))
                .foregroundStyle(piel.tinta)
                .fixedSize(horizontal: false, vertical: true)
            if !grande { Spacer(minLength: Esp.s) }
            if boleto.esUtilizable {
                Insignia(texto: "Vigente", color: piel.exito)
            } else {
                Insignia(texto: CompradorBoletosLogica.estadoInactivo(boleto).titulo, color: BoletoInactivoView.color(de: boleto, piel: piel))
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, Esp.mini)
    }
}

/// El lugar del QR cuando el boleto ya no abre la puerta: ícono, título y una frase.
struct BoletoInactivoView: View {
    @Environment(\.piel) private var piel
    let boleto: WalletTicket
    /// Alto mínimo: el mismo que el QR, para que la página no cambie de tamaño.
    var alto: CGFloat = 240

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
        .frame(maxWidth: .infinity, minHeight: alto)
        .accessibilityElement(children: .combine)
    }
}
