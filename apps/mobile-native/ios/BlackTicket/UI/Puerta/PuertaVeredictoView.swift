import SwiftUI

/// El veredicto de un escaneo, en una hoja alta que sube desde abajo: verde grande «PASE» con el
/// ocupante y su lugar, o roja con el motivo en español. Un toque la cierra; un pase se cierra solo
/// a los 2.5 s (4 s si trae algo que la puerta debe revisar). No depende solo del color: lleva ícono y palabra.
///
/// Deja libre el cuarto de arriba de la pantalla para que la cámara siga viéndose y un código
/// DISTINTO pueda leerse sin esperar.
@MainActor
struct VeredictoPuertaView: View {
    let veredicto: VeredictoPuerta
    let alCerrar: () -> Void
    @Environment(\.piel) var piel

    private var color: Color {
        switch veredicto.resultado {
        case .pase:
            return piel.exito
        case .rechazo:
            return piel.peligro
        case .aviso(let aviso):
            // Sin señal se dice en rojo: nunca debe parecer que el boleto pasó.
            return aviso.tipo == .sinSenal ? piel.peligro : piel.aviso
        }
    }

    var body: some View {
        GeometryReader { geo in
            VStack(spacing: 0) {
                Spacer(minLength: 0)
                tarjeta
                    .frame(height: geo.size.height * 0.74)
            }
        }
        .ignoresSafeArea()
    }

    private var tarjeta: some View {
        Button(action: alCerrar) {
            VStack(spacing: 12) {
                Spacer(minLength: 0)
                contenido
                Spacer(minLength: 0)
                Text("Toca para cerrar")
                    .font(Tipografia.texto(14, .medium))
                    .foregroundStyle(piel.tinta.opacity(0.8))
                    .padding(.bottom, 24)
            }
            .padding(.horizontal, 24)
            .padding(.top, 20)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background {
                UnevenRoundedRectangle(
                    topLeadingRadius: 32, bottomLeadingRadius: 0,
                    bottomTrailingRadius: 0, topTrailingRadius: 32,
                    style: .continuous
                )
                .fill(color)
                .ignoresSafeArea(edges: .bottom)
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .task(id: veredicto.id) {
            let nanosegundos = UInt64(veredicto.resultado.segundosVisible * 1_000_000_000)
            try? await Task.sleep(nanoseconds: nanosegundos)
            if !Task.isCancelled { alCerrar() }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(veredicto.resultado.textoParaVoz)
        .accessibilityHint("Toca dos veces para cerrar")
        .accessibilityAddTraits(.isButton)
    }

    @ViewBuilder private var contenido: some View {
        switch veredicto.resultado {
        case .pase(let accion, let boleto):
            ContenidoPasePuerta(accion: accion, boleto: boleto)
        case .rechazo(let rechazo):
            ContenidoRechazoPuerta(rechazo: rechazo)
        case .aviso(let aviso):
            ContenidoAvisoPuerta(aviso: aviso)
        }
    }
}

// MARK: Pase

@MainActor
private struct ContenidoPasePuerta: View {
    let accion: AccionPuerta
    let boleto: PuertaBoleto
    @Environment(\.piel) var piel

    var body: some View {
        VStack(spacing: 10) {
            Image(systemName: "checkmark.circle.fill")
                .font(.system(size: 56, weight: .bold))
            Text(accion.titulo)
                .font(Tipografia.titulo(92))
                .lineLimit(1)
                .minimumScaleFactor(0.5)
            Text(boleto.titular ?? "Sin nombre en el boleto")
                .font(Tipografia.texto(30, .bold))
                .multilineTextAlignment(.center)
                .lineLimit(2)
                .minimumScaleFactor(0.7)
            Text(boleto.lugar)
                .font(Tipografia.texto(24, .semibold))
                .multilineTextAlignment(.center)
            detalles
            if let nota = boleto.nota, !nota.isEmpty {
                NotaDePuerta(nota: nota)
                    .padding(.top, 8)
            }
        }
        .foregroundStyle(piel.tinta)
        .frame(maxWidth: .infinity)
    }

    @ViewBuilder private var detalles: some View {
        if let tipo = boleto.tipo {
            Text(tipo)
                .font(Tipografia.texto(20))
                .multilineTextAlignment(.center)
        }
        if let funcion = boleto.funcion {
            Text(funcion)
                .font(Tipografia.texto(16))
                .foregroundStyle(piel.tinta.opacity(0.85))
                .lineLimit(1)
        }
    }
}

/// «Revisa antes de dejar pasar: Credencial INAPAM vigente».
@MainActor
private struct NotaDePuerta: View {
    let nota: String
    @Environment(\.piel) var piel

    var body: some View {
        VStack(spacing: 4) {
            Text("Revisa antes de dejar pasar")
                .font(Tipografia.texto(15, .medium))
                .foregroundStyle(piel.tinta.opacity(0.9))
            Text(nota)
                .font(Tipografia.texto(21, .bold))
                .foregroundStyle(piel.tinta)
                .multilineTextAlignment(.center)
        }
        .padding(14)
        .frame(maxWidth: .infinity)
        .background(Color.black.opacity(0.28), in: RoundedRectangle(cornerRadius: 16, style: .continuous))
    }
}

// MARK: Rechazo y aviso

@MainActor
private struct ContenidoRechazoPuerta: View {
    let rechazo: RechazoPuerta
    @Environment(\.piel) var piel

    var body: some View {
        VStack(spacing: 12) {
            Image(systemName: "xmark.octagon.fill")
                .font(.system(size: 56, weight: .bold))
            Text(rechazo.titulo)
                .font(Tipografia.titulo(52))
                .multilineTextAlignment(.center)
                .lineLimit(2)
                .minimumScaleFactor(0.5)
            Text(rechazo.detalle)
                .font(Tipografia.texto(26, .bold))
                .multilineTextAlignment(.center)
                .minimumScaleFactor(0.7)
            if let consejo = rechazo.consejo {
                Text(consejo)
                    .font(Tipografia.texto(19))
                    .foregroundStyle(piel.tinta.opacity(0.92))
                    .multilineTextAlignment(.center)
            }
            if let codigo = rechazo.codigoBoleto {
                Text("Boleto \(codigo)")
                    .font(Tipografia.codigo(16))
                    .foregroundStyle(piel.tinta.opacity(0.8))
            }
        }
        .foregroundStyle(piel.tinta)
        .frame(maxWidth: .infinity)
    }
}

@MainActor
private struct ContenidoAvisoPuerta: View {
    let aviso: AvisoPuerta
    @Environment(\.piel) var piel

    private var icono: String {
        aviso.tipo == .sinSenal ? "wifi.slash" : "exclamationmark.triangle.fill"
    }

    var body: some View {
        VStack(spacing: 12) {
            Image(systemName: icono)
                .font(.system(size: 56, weight: .bold))
            Text(aviso.titulo)
                .font(Tipografia.titulo(48))
                .multilineTextAlignment(.center)
                .lineLimit(2)
                .minimumScaleFactor(0.5)
            Text(aviso.detalle)
                .font(Tipografia.texto(24, .semibold))
                .multilineTextAlignment(.center)
                .minimumScaleFactor(0.7)
        }
        .foregroundStyle(piel.tinta)
        .frame(maxWidth: .infinity)
    }
}
