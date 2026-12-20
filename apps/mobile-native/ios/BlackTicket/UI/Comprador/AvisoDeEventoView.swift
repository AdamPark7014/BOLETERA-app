import SwiftUI

/// El aviso de un evento que cambió («Evento cancelado» en rojo, «Nueva fecha» en ámbar): el título en negritas y debajo
/// el detalle, con su ícono. Sale en el boleto y no depende de ningún color solo (el título lo dice con palabras).
struct AvisoDeEventoView: View {
    @Environment(\.piel) private var piel
    let aviso: AvisoDeEvento

    private var color: Color { aviso.cancelado ? piel.peligro : piel.aviso }

    var body: some View {
        HStack(alignment: .top, spacing: 10) {
            IconoBT(aviso.cancelado ? "ph_x_circle" : "ph_calendar_dots", tam: 22, relleno: true)
                .foregroundStyle(color)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                Text(aviso.titulo)
                    .font(BtFuente.calloutSemibold)
                    .foregroundStyle(piel.tinta)
                Text(aviso.detalle)
                    .font(Tipo.secundario)
                    .foregroundStyle(piel.tinta)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .padding(12)
        .background(color.opacity(0.14), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier(aviso.cancelado ? "boleto.evento-cancelado" : "boleto.evento-reprogramado")
    }
}
