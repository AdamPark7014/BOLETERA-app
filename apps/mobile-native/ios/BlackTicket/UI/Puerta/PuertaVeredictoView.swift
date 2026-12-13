import SwiftUI

/// El veredicto de un escaneo, en una hoja alta que sube desde abajo: verde grande «PASE» con el ocupante y su
/// lugar, o roja con el motivo en español. Un toque la cierra. Un pase se cierra solo a los 2.5 s (4 s si trae algo
/// que la puerta debe revisar) y un aviso a los 4 s; UN RECHAZO NO SE CIERRA SOLO: se queda hasta tocarlo, para que
/// nadie lo pierda con la fila delante (capataz, ronda 1, hallazgo 14). No depende solo del color: lleva ícono y palabra.
///
/// Los fondos son oscuros a propósito (letra blanca a más de 7:1, se lee de lejos y con sol). Sin señal, una franja
/// dice que se validó en el teléfono y que no se pudo comprobar la firma del QR.
///
/// Deja libre el cuarto de arriba de la pantalla para que la cámara siga viéndose y un código DISTINTO pueda leerse
/// sin esperar. En teléfono horizontal la hoja sube más y las letras se encogen.
@MainActor
struct VeredictoPuertaView: View {
    let veredicto: VeredictoPuerta
    let alCerrar: () -> Void
    @Environment(\.piel) var piel
    @Environment(\.verticalSizeClass) var altoClase

    private var compacto: Bool { altoClase == .compact }
    private var escala: CGFloat { compacto ? 0.62 : 1 }

    private var color: Color {
        switch veredicto.resultado {
        case .pase:
            return ColoresPuerta.fondoPase
        case .rechazo:
            return ColoresPuerta.fondoRechazo
        case .aviso(let aviso):
            // Sin señal se dice en rojo: nunca debe parecer que el boleto pasó.
            return aviso.tipo == .sinSenal ? ColoresPuerta.fondoRechazo : ColoresPuerta.fondoAviso
        }
    }

    /// El rechazo se queda hasta que se toca.
    private var seCierraSolo: Bool { veredicto.resultado.segundosVisible != nil }

    var body: some View {
        GeometryReader { (geo: GeometryProxy) in
            VStack(spacing: 0) {
                Spacer(minLength: 0)
                tarjeta
                    .frame(maxWidth: 720)
                    .frame(height: geo.size.height * (compacto ? 0.92 : 0.74))
            }
            .frame(maxWidth: .infinity)
        }
        .ignoresSafeArea()
    }

    private var tarjeta: some View {
        Button(action: alCerrar) {
            VStack(spacing: 12 * escala) {
                Spacer(minLength: 0)
                contenido
                if veredicto.sinRed {
                    FranjaSinRedPuerta(firmaVerificada: veredicto.firmaVerificada, esPase: esPase)
                }
                Spacer(minLength: 0)
                Text(seCierraSolo ? "Toca para cerrar" : "Toca para cerrar · se queda hasta que lo cierres")
                    .font(Tipografia.texto(seCierraSolo ? 14 : 16, seCierraSolo ? .medium : .bold))
                    .foregroundStyle(piel.tinta.opacity(0.9))
                    .multilineTextAlignment(.center)
                    .padding(.bottom, compacto ? 12 : 24)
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
            guard let segundos = veredicto.resultado.segundosVisible else { return }
            try? await Task.sleep(nanoseconds: UInt64(segundos * 1_000_000_000))
            if !Task.isCancelled { alCerrar() }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(veredicto.textoParaVoz)
        .accessibilityHint("Toca dos veces para cerrar")
        .accessibilityAddTraits(.isButton)
    }

    private var esPase: Bool {
        if case .pase = veredicto.resultado { return true }
        return false
    }

    @ViewBuilder private var contenido: some View {
        switch veredicto.resultado {
        case .pase(let accion, let boleto):
            ContenidoPasePuerta(accion: accion, boleto: boleto, sinRed: veredicto.sinRed, escala: escala)
        case .rechazo(let rechazo):
            ContenidoRechazoPuerta(rechazo: rechazo, escala: escala)
        case .aviso(let aviso):
            ContenidoAvisoPuerta(aviso: aviso, escala: escala)
        }
    }
}

// MARK: Sin señal

/// «Sin señal · validado en el teléfono». Si es un pase, dice además si la firma del QR se comprobó (la lista trae la
/// clave del boleto: solo el día del evento y a la puerta de la organización) o no se pudo comprobar sin señal.
@MainActor
private struct FranjaSinRedPuerta: View {
    let firmaVerificada: Bool
    let esPase: Bool
    @Environment(\.piel) var piel

    var body: some View {
        VStack(spacing: 2) {
            HStack(spacing: 8) {
                Image(systemName: "icloud.slash.fill")
                    .font(.system(size: 18, weight: .bold))
                Text("Sin señal · validado en el teléfono")
                    .font(Tipografia.texto(16, .bold))
                    .multilineTextAlignment(.center)
            }
            if esPase {
                Text(firmaVerificada ? "Firma del QR comprobada." : "No se pudo comprobar la firma del QR sin señal.")
                    .font(Tipografia.texto(14, .medium))
                    .multilineTextAlignment(.center)
                    .foregroundStyle(piel.tinta.opacity(0.92))
            }
        }
        .foregroundStyle(piel.tinta)
        .padding(.horizontal, 14)
        .padding(.vertical, 8)
        .frame(maxWidth: .infinity)
        .background(Color.black.opacity(0.28), in: RoundedRectangle(cornerRadius: 14, style: .continuous))
    }
}

// MARK: Pase

@MainActor
private struct ContenidoPasePuerta: View {
    let accion: AccionPuerta
    let boleto: PuertaBoleto
    let sinRed: Bool
    let escala: CGFloat
    @Environment(\.piel) var piel

    /// Sin señal el pase sale de la lista del teléfono, que no trae el nombre ni el lugar.
    private var sinDatos: Bool { sinRed && boleto.titular == nil }

    var body: some View {
        VStack(spacing: 10 * escala) {
            Image(systemName: "checkmark.circle.fill")
                .font(.system(size: 56 * escala, weight: .bold))
            Text(accion.titulo)
                .font(Tipografia.titulo(92 * escala))
                .lineLimit(1)
                .minimumScaleFactor(0.5)
            if sinDatos {
                Text("Sin datos del titular (sin señal)")
                    .font(Tipografia.texto(24 * escala, .bold))
                    .multilineTextAlignment(.center)
                    .minimumScaleFactor(0.7)
                if !boleto.codigo.isEmpty {
                    Text("Boleto \(boleto.codigo)")
                        .font(Tipografia.codigo(20 * escala))
                }
            } else {
                Text(boleto.titular ?? "Sin nombre en el boleto")
                    .font(Tipografia.texto(30 * escala, .bold))
                    .multilineTextAlignment(.center)
                    .lineLimit(2)
                    .minimumScaleFactor(0.7)
                Text(boleto.lugar)
                    .font(Tipografia.texto(24 * escala, .semibold))
                    .multilineTextAlignment(.center)
                detalles
            }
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
                .font(Tipografia.texto(20 * escala))
                .multilineTextAlignment(.center)
        }
        if let funcion = boleto.funcion {
            Text(funcion)
                .font(Tipografia.texto(16 * escala))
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
    let escala: CGFloat
    @Environment(\.piel) var piel

    var body: some View {
        VStack(spacing: 12 * escala) {
            Image(systemName: "xmark.octagon.fill")
                .font(.system(size: 56 * escala, weight: .bold))
            Text(rechazo.titulo)
                .font(Tipografia.titulo(52 * escala))
                .multilineTextAlignment(.center)
                .lineLimit(2)
                .minimumScaleFactor(0.5)
            Text(rechazo.detalle)
                .font(Tipografia.texto(26 * escala, .bold))
                .multilineTextAlignment(.center)
                .minimumScaleFactor(0.7)
            if let consejo = rechazo.consejo {
                Text(consejo)
                    .font(Tipografia.texto(19 * escala))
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
    let escala: CGFloat
    @Environment(\.piel) var piel

    private var icono: String {
        aviso.tipo == .sinSenal ? "wifi.slash" : "exclamationmark.triangle.fill"
    }

    var body: some View {
        VStack(spacing: 12 * escala) {
            Image(systemName: icono)
                .font(.system(size: 56 * escala, weight: .bold))
            Text(aviso.titulo)
                .font(Tipografia.titulo(48 * escala))
                .multilineTextAlignment(.center)
                .lineLimit(2)
                .minimumScaleFactor(0.5)
            Text(aviso.detalle)
                .font(Tipografia.texto(24 * escala, .semibold))
                .multilineTextAlignment(.center)
                .minimumScaleFactor(0.7)
        }
        .foregroundStyle(piel.tinta)
        .frame(maxWidth: .infinity)
    }
}

// MARK: Destello de pantalla completa

/// Un destello de color sobre toda la pantalla (~300 ms) cada vez que llega un veredicto, para que se note aunque
/// la persona no esté mirando el teléfono (capataz, ronda 1, hallazgo 14). Con «reducir movimiento» no se anima: se
/// queda un tono tenue y se va.
@MainActor
struct DestelloPuertaView: View {
    let veredicto: VeredictoPuerta?
    @Environment(\.accessibilityReduceMotion) var reducirMovimiento
    @State private var opacidad: Double = 0
    @State private var color: Color = ColoresPuerta.destelloPase

    var body: some View {
        color
            .opacity(opacidad)
            .ignoresSafeArea()
            .allowsHitTesting(false)
            .accessibilityHidden(true)
            .onChange(of: veredicto?.id) { _, _ in
                guard let actual = veredicto else { return }
                destellar(actual.resultado)
            }
    }

    private func tono(_ resultado: ResultadoPuerta) -> Color {
        switch resultado {
        case .pase: return ColoresPuerta.destelloPase
        case .rechazo: return ColoresPuerta.destelloRechazo
        case .aviso: return ColoresPuerta.destelloAviso
        }
    }

    private func destellar(_ resultado: ResultadoPuerta) {
        color = tono(resultado)
        opacidad = reducirMovimiento ? 0.2 : 0.55
        // El apagado va en otra vuelta: si fuera en la misma, SwiftUI juntaría los dos cambios y no se vería nada.
        Task { @MainActor in
            try? await Task.sleep(nanoseconds: 40_000_000)
            withAnimation(.easeOut(duration: 0.3)) {
                opacidad = 0
            }
        }
    }
}
