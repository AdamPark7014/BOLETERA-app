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
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    let caja: TaquillaCaja
    let retomado: TaquillaRetomado
    /// El efectivo que debe haber en la caja según el servidor, si ya llegó el resumen del corte.
    var efectivoEsperado: Double? = nil
    /// El corte, para leer en vivo cuánto efectivo debe haber: el resumen puede llegar con la hoja ya abierta (TQ3-13: la
    /// tarjeta decía «fondo $0.00» en lugar del efectivo en caja).
    var corte: TaquillaCorteModelo? = nil

    @State private var confirmandoCierre = false

    private var largo: Bool { return retomado.demasiadoLargo() }

    /// TQ3-13: con letra grande la hoja se compacta (sin ícono grande, cifra más chica y sin el párrafo explicativo) para que
    /// «Cerrar ese turno y abrir uno nuevo» quede a la vista sin pasar el pliegue.
    private var compacta: Bool { return Adaptable.esLetraGrande(tamanoLetra) }

    /// El efectivo que debe haber: el del corte vivo y, si todavía no llegó, el que se pasó al abrir la hoja.
    private var esperado: Double? {
        return corte?.estado.valor?.efectivoEsperado ?? efectivoEsperado
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                if !compacta {
                    Image(systemName: largo ? "exclamationmark.triangle.fill" : "arrow.triangle.2.circlepath")
                        .font(.system(size: 44, weight: .semibold))
                        .foregroundStyle(largo ? piel.aviso : piel.acento)
                        .accessibilityHidden(true)
                }
                Text(TaquillaTextos.tituloRetomado(inicio: retomado.inicio))
                    .font(V4Taq.texto(26, .bold))
                    .foregroundStyle(piel.tinta)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityAddTraits(.isHeader)
                tarjetaDeCaja
                if !compacta {
                    Text(TaquillaTextos.ventasSeSuman)
                        .font(V4Taq.texto(19))
                        .foregroundStyle(piel.tintaSuave)
                        .fixedSize(horizontal: false, vertical: true)
                }
                if largo {
                    BannerAviso(
                        texto: "Lleva más de \(TaquillaTurno.horasTurnoLargo) horas abierto. Conviene cerrarlo y empezar uno nuevo.",
                        tipo: .aviso,
                        tamano: 17
                    )
                }
                zonaDePeligro
            }
            .padding(20)
            .padding(.bottom, TaquillaMostrador.separacionDeDestructivo)
            .columnaCentrada(maximo: MedidasEquipo.perfilMax)
        }
        .background(piel.fondo.ignoresSafeArea())
        .safeAreaInset(edge: .bottom, spacing: 0) { barra }
        .scrimBarraEstado()
        .presentationDetents([.large])
        .taquillaHojaAlta()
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

    /// TQ5-05: lo que dice la hoja es cuánto dinero hay en la caja y desde cuándo. El efectivo que debe haber sale del corte
    /// del servidor (si todavía no llega, no se escribe ninguna cifra inventada); el fondo y la hora salen del turno.
    private var tarjetaDeCaja: some View {
        VStack(alignment: .leading, spacing: 12) {
            if let esperado {
                VStack(alignment: .leading, spacing: 2) {
                    Text(TaquillaTextos.etiquetaEnCaja)
                        .font(V4Taq.texto(19, .semibold))
                        .foregroundStyle(piel.tintaSuave)
                    // Corte v2: lo que debe haber en la caja es un dato, en blanco y con cifras tabulares (no dorado).
                    Text(Formato.moneda(esperado))
                        .btCifra(compacta ? BtLetra.money : BtLetra.moneyXL)
                        .foregroundStyle(piel.bt.text1)
                        .lineLimit(1)
                        .minimumScaleFactor(0.5)
                }
            }
            TaquillaFilaDato(titulo: TaquillaTextos.etiquetaFondo, valor: Formato.moneda(retomado.fondo))
            Text(TaquillaTextos.desdeDelTurnoRetomado(inicio: retomado.inicio))
                .font(V4Taq.texto(17))
                .foregroundStyle(piel.tintaSuave)
                .fixedSize(horizontal: false, vertical: true)
        }
        .taqTarjeta(piel)
        .accessibilityElement(children: .combine)
    }

    /// «Cerrar ese turno y abrir uno nuevo» va al final del cuerpo, lejos de «Seguir con este turno» (que es lo único de la
    /// barra de abajo): cerrar un turno con dinero adentro no debe quedar a un dedazo del botón que se toca por reflejo.
    /// Está separado por una línea, un aviso y al menos 32 pt, y es secundario y rojo (contorno), no principal.
    private var zonaDePeligro: some View {
        VStack(alignment: .leading, spacing: 12) {
            Divider().overlay(piel.borde)
            Text(TaquillaTextos.zonaDePeligroRetomado)
                .font(V4Taq.texto(17))
                .foregroundStyle(piel.tintaSuave)
                .fixedSize(horizontal: false, vertical: true)
            TaqBotonSecundario(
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
        .padding(.top, TaquillaMostrador.separacionDeDestructivo)
    }

    private var barra: some View {
        TaquillaBarraInferior(enFilaApaisado: true) {
            TaqBotonPrincipal(titulo: TaquillaTextos.seguirConTurno, icono: "checkmark", alto: 64, tamano: 19) {
                caja.seguirConTurnoRetomado()
            }
            .frame(maxWidth: TaquillaMostrador.anchoBoton)
            .accessibilityIdentifier("taquilla.retomado.seguir")
        }
    }
}
