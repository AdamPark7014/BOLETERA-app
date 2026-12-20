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

    private var grande: Bool { Adaptable.esLetraGrande(tamano) }

    /// «Boleto 2 de 3» o «Tu boleto». Ya no lleva un fragmento del código («#CONCIERTODEP»): el lugar de cada boleto (zona,
    /// fila, asiento) va bajo el QR y el número legible en los datos (COMP-R3-02).
    private var titulo: String {
        BoletoLegible.titulo(numero: numero, de: total)
    }

    var body: some View {
        if piel.v2 { pase } else { clasica }
    }

    // MARK: v2: el boleto como un pase de Wallet

    /// Un talón dorado arriba («Boleto 1 de 3» y «EN VIVO»), el QR sobre una placa blanca de 300 pt y el lugar abajo en grande.
    /// El talón es dorado en Noche y en Marfil (es la marca del pase); la tarjeta lleva la superficie del tema.
    private var pase: some View {
        let talon: BtColores = BtTemas.noche
        return VStack(spacing: 0) {
            HStack(spacing: Esp.s) {
                Text(titulo.uppercased())
                    .btRol(BtLetra.overline)
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
                Spacer(minLength: Esp.s)
                estadoV2
            }
            .foregroundStyle(talon.onPrimary)
            .padding(.horizontal, Esp.m)
            .frame(minHeight: 44)
            .background(talon.primaryFill)
            VStack(spacing: Esp.m) {
                if boleto.esUtilizable {
                    CodigoRotativoView(boleto: boleto, eventId: eventId, lado: lado)
                } else {
                    BoletoInactivoView(boleto: boleto, alto: lado)
                }
                Text(boleto.ubicacion)
                    .btRol(BtLetra.headline)
                    .foregroundStyle(piel.bt.text1)
                    .lineLimit(grande ? nil : 2)
                    .minimumScaleFactor(grande ? 1 : 0.8)
                    .multilineTextAlignment(.center)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .padding(.horizontal, Esp.m)
            .padding(.top, Esp.m)
            .padding(.bottom, Esp.m + espacioInferior)
        }
        .frame(maxWidth: .infinity)
        .background(piel.bt.surface2)
        .clipShape(RoundedRectangle(cornerRadius: BtRadio.lg, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: BtRadio.lg, style: .continuous).stroke(piel.bt.hairline, lineWidth: 1))
        // Sin sombra: la página del carrusel recorta lo que sobra de su marco y la sombra quedaba como un cuadro gris detrás de la
        // tarjeta en Marfil (captura de CI 20-12). El borde fino de arriba basta para separarla del fondo.
        .padding(.horizontal, 2)
        .accessibilityElement(children: .contain)
        .accessibilityLabel("\(titulo). \(boleto.ubicacion)")
    }

    /// «EN VIVO» con un punto (el QR cambia solo) o el estado del boleto cuando ya no sirve.
    @ViewBuilder
    private var estadoV2: some View {
        if boleto.esUtilizable {
            HStack(spacing: 6) {
                Circle().fill(BtTemas.noche.onPrimary).frame(width: 8, height: 8)
                Text("EN VIVO").btRol(BtLetra.overline)
            }
            .accessibilityElement(children: .combine)
        } else {
            Text(CompradorBoletosLogica.estadoInactivo(boleto).titulo.uppercased())
                .btRol(BtLetra.overline)
        }
    }

    private var clasica: some View {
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
        // En un renglón mientras quepan los dos (también con letra ampliada); solo si no caben, el estado baja debajo
        // del título (antes bajaba siempre con letra grande, COMP-R3-02).
        ViewThatFits(in: .horizontal) {
            HStack(alignment: .center, spacing: Esp.s) {
                tituloDelBoleto
                Spacer(minLength: Esp.s)
                estadoDelBoleto
            }
            VStack(alignment: .leading, spacing: Esp.s) {
                tituloDelBoleto
                estadoDelBoleto
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, Esp.mini)
    }

    private var tituloDelBoleto: some View {
        Text(titulo)
            .font(Tipografia.cifra(14, .bold))
            .foregroundStyle(piel.tinta)
            .fixedSize(horizontal: false, vertical: true)
    }

    @ViewBuilder
    private var estadoDelBoleto: some View {
        if boleto.esUtilizable {
            Insignia(texto: "Vigente", color: piel.exito)
        } else {
            Insignia(texto: CompradorBoletosLogica.estadoInactivo(boleto).titulo, color: BoletoInactivoView.color(de: boleto, piel: piel))
        }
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
        case "USED": return BtAccion.neutro
        case "REFUNDED": return BtAccion.aviso
        case "CANCELLED": return piel.peligro
        case "TRANSFERRED": return BtAccion.marca
        default: return piel.aviso
        }
    }

    var body: some View {
        let estado: EstadoBoletoInactivo = CompradorBoletosLogica.estadoInactivo(boleto)
        let color: Color = Self.color(de: boleto, piel: piel)
        VStack(spacing: 10) {
            IconoBT(estado.icono, tam: 62)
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
