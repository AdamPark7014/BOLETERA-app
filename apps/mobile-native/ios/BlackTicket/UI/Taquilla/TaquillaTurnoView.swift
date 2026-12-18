import SwiftUI

/// «Retomaste el turno de las 5:04 p. m.»: el servidor devolvió un turno que ya estaba abierto (por ejemplo, de
/// ayer o de otro aparato). Nunca se retoma en silencio: se dice desde cuándo y con cuánto fondo, y se puede
/// seguir con él o cerrarlo (Corte con el cierre ya abierto) para empezar uno nuevo.
///
/// La opción segura, «Seguir con este turno», es SIEMPRE la principal (aunque el turno lleve más de 12 horas: entonces
/// el aviso ámbar recomienda cerrarlo). «Cerrar ese turno y abrir uno nuevo» va en rojo, de peligro, y no actúa al
/// primer toque: pide confirmar y muestra cuánto efectivo debe haber en la caja (TQ-12).
///
/// El cuerpo se desplaza y los botones quedan fijos abajo: con letra grande o con el teléfono acostado el texto no
/// queda tapado por los botones.
@MainActor
struct TaquillaRetomadoHoja: View {
    @Environment(\.piel) private var piel
    let caja: TaquillaCaja
    let retomado: TaquillaRetomado
    /// El efectivo que debe haber en la caja según el servidor, si ya llegó el resumen del corte.
    var efectivoEsperado: Double? = nil
    /// El corte, para leer en vivo cuánto efectivo debe haber: el resumen puede llegar con la hoja ya abierta (TQ3-13: la
    /// tarjeta decía «fondo $0.00» en lugar del efectivo en caja).
    var corte: TaquillaCorteModelo? = nil

    @State private var confirmandoCierre = false

    private var largo: Bool { return retomado.demasiadoLargo() }

    /// El efectivo que debe haber: el del corte vivo y, si todavía no llegó, el que se pasó al abrir la hoja.
    private var esperado: Double? {
        return corte?.estado.valor?.efectivoEsperado ?? efectivoEsperado
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Image(systemName: largo ? "exclamationmark.triangle.fill" : "arrow.triangle.2.circlepath")
                    .font(.system(size: 44, weight: .semibold))
                    .foregroundStyle(largo ? piel.aviso : piel.acento)
                    .accessibilityHidden(true)
                Text(TaquillaTextos.tituloRetomado(inicio: retomado.inicio))
                    .font(Tipografia.texto(26, .bold))
                    .foregroundStyle(piel.tinta)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityAddTraits(.isHeader)
                Text(TaquillaTextos.cajaRetomada(fondo: retomado.fondo, efectivoEsperado: esperado))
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
            .columnaCentrada(maximo: MedidasEquipo.perfilMax)
        }
        .background(piel.fondo.ignoresSafeArea())
        .safeAreaInset(edge: .bottom, spacing: 0) { barra }
        .presentationDetents([.large])
        .presentationDragIndicator(.visible)
        .alert(TaquillaTextos.preguntaCerrarTurno, isPresented: $confirmandoCierre) {
            Button(TaquillaTextos.confirmarCerrarTurno, role: .destructive) {
                caja.cerrarTurnoRetomado()
            }
            Button(TaquillaTextos.volver, role: .cancel) {}
        } message: {
            Text(TaquillaTextos.advertenciaCerrarTurno(efectivoEsperado: esperado, fondo: retomado.fondo))
        }
    }

    private var barra: some View {
        TaquillaBarraInferior(enFilaApaisado: true) {
            BotonPrincipal(titulo: TaquillaTextos.seguirConTurno, icono: "checkmark", alto: 64, tamano: 19) {
                caja.seguirConTurnoRetomado()
            }
            .accessibilityIdentifier("taquilla.retomado.seguir")
            BotonSecundario(
                titulo: TaquillaTextos.cerrarTurnoRetomado,
                icono: "lock.fill",
                color: piel.peligroTexto,
                alto: 56,
                tamano: 17
            ) {
                confirmandoCierre = true
            }
            .accessibilityIdentifier("taquilla.retomado.cerrar")
        }
    }
}
