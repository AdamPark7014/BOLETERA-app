import SwiftUI

/// «Retomaste el turno de las 11:22»: el servidor devolvió un turno que ya estaba abierto (por ejemplo, de
/// ayer o de otro teléfono). Nunca se retoma en silencio: se dice desde cuándo y con cuánto fondo, y se puede
/// seguir con él o cerrarlo (Corte con el cierre ya abierto) para empezar uno nuevo.
///
/// Si lleva más de 12 horas abierto, lo que conviene es cerrarlo: ese es el botón principal.
@MainActor
struct TaquillaRetomadoHoja: View {
    @Environment(\.piel) private var piel
    let caja: TaquillaCaja
    let retomado: TaquillaRetomado

    private var largo: Bool { return retomado.demasiadoLargo() }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Image(systemName: largo ? "exclamationmark.triangle.fill" : "arrow.triangle.2.circlepath")
                    .font(.system(size: 44, weight: .semibold))
                    .foregroundStyle(largo ? piel.aviso : piel.acento)
                    .accessibilityHidden(true)
                Text(retomado.titulo())
                    .font(Tipografia.texto(26, .bold))
                    .foregroundStyle(piel.tinta)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityAddTraits(.isHeader)
                Text("Ya tenías una caja abierta con \(Formato.moneda(retomado.fondo)) de fondo. Lo que vendas se suma a ese corte.")
                    .font(Tipografia.texto(19))
                    .foregroundStyle(piel.tintaSuave)
                    .fixedSize(horizontal: false, vertical: true)
                if largo {
                    BannerAviso(
                        texto: "Lleva más de \(TaquillaTurno.horasTurnoLargo) horas abierto. Conviene cerrarlo y empezar uno nuevo.",
                        tipo: .aviso,
                        tamano: 17
                    )
                }
            }
            .padding(20)
        }
        .background(piel.fondo.ignoresSafeArea())
        .safeAreaInset(edge: .bottom, spacing: 0) { barra }
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
    }

    private var barra: some View {
        TaquillaBarraInferior {
            if largo {
                BotonPrincipal(titulo: "Cerrar ese turno y abrir uno nuevo", icono: "lock.fill", alto: 64, tamano: 19) {
                    caja.cerrarTurnoRetomado()
                }
                BotonSecundario(titulo: "Seguir con este turno", alto: 56, tamano: 17) {
                    caja.seguirConTurnoRetomado()
                }
            } else {
                BotonPrincipal(titulo: "Seguir con este turno", icono: "checkmark", alto: 64, tamano: 19) {
                    caja.seguirConTurnoRetomado()
                }
                BotonSecundario(titulo: "Cerrar ese turno y abrir uno nuevo", alto: 56, tamano: 17) {
                    caja.cerrarTurnoRetomado()
                }
            }
        }
    }
}
