import SwiftUI

/// El veredicto de un escaneo, en una hoja alta que sube desde abajo: verde grande «PASE» con el ocupante y su
/// lugar, ámbar con un aviso (o con un pase sin señal que no se pudo comprobar) o roja con el motivo en español. Un toque
/// la cierra, siempre («Toca para cerrar» en todos). Un pase se cierra solo a los 2.5 s (4 s si trae algo que la puerta
/// debe revisar o se validó sin poder comprobar el código) y un aviso a los 4 s; UN RECHAZO NO SE CIERRA SOLO: se queda
/// hasta tocarlo, para que nadie lo pierda con la fila delante (capataz, ronda 1, hallazgo 14). No depende solo del color:
/// lleva ícono y palabra.
///
/// Un PASE sin señal NUNCA se ve verde completo si el código no se pudo comprobar: sale ámbar «PASE · SIN SEÑAL», con la
/// hora de la lista del teléfono y la pista de pedir identificación. Verde con «SIN SEÑAL» solo si el código se comprobó.
///
/// Tamaños (`ReglasVeredicto.medidas`): la palabra se mide con el ancho y el alto reales de la hoja y no crece con la
/// letra del teléfono (ya es enorme); el resto crece con la letra del sistema hasta 1.3 veces. Con letra grande la hoja
/// sube a 0.86 del alto y se desplaza: con letra enorme nada queda fuera. Deja libre el resto de arriba para que la
/// cámara siga viéndose y un código DISTINTO pueda leerse sin esperar.
@MainActor
struct VeredictoPuertaView: View {
    let veredicto: VeredictoPuerta
    let alCerrar: () -> Void
    @Environment(\.dynamicTypeSize) var tamanoDeLetra

    private var color: Color {
        switch veredicto.tono {
        case .verde: return ColoresPuerta.fondoPase
        case .ambar: return ColoresPuerta.fondoAviso
        case .rojo: return ColoresPuerta.fondoRechazo
        }
    }

    var body: some View {
        GeometryReader { (geo: GeometryProxy) in
            let apaisado = geo.size.width > geo.size.height
            let fraccion = ReglasVeredicto.fraccionDeAlto(
                apaisado: apaisado, escalaDeLetra: Adaptable.escalaDeLetra(tamanoDeLetra)
            )
            let altoHoja = geo.size.height * fraccion
            let medidas = ReglasVeredicto.medidas(
                ancho: geo.size.width, alto: altoHoja, palabra: PalabraDeVeredicto.masLarga(veredicto.resultado)
            )
            VStack(spacing: 0) {
                Spacer(minLength: 0)
                tarjeta(medidas: medidas, altoHoja: altoHoja)
                    .frame(height: altoHoja)
            }
            .frame(maxWidth: .infinity)
        }
        .ignoresSafeArea()
    }

    private func tarjeta(medidas: MedidasVeredicto, altoHoja: CGFloat) -> some View {
        ScrollView {
            VStack(spacing: 0) {
                Spacer(minLength: 0)
                VStack(spacing: 0) {
                    contenido(medidas: medidas, conIcono: altoHoja >= 380)
                    Spacer().frame(height: 14)
                    // Se cierra con un toque en cualquier parte, también el pase y el aviso (que se cierran solos).
                    Text("Toca para cerrar")
                        .font(Tipografia.texto(.subtitulo, .semibold))
                        .foregroundStyle(Color.white.opacity(0.92))
                        .multilineTextAlignment(.center)
                }
                .frame(maxWidth: medidas.anchoTexto)
                Spacer(minLength: 0)
            }
            .padding(.horizontal, 24)
            .padding(.vertical, 20)
            .frame(maxWidth: .infinity, minHeight: altoHoja)
        }
        .scrollBounceBehavior(.basedOnSize)
        .scrollIndicators(.hidden)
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
        .onTapGesture { alCerrar() }
        .letraAcotada()
        .task(id: veredicto.id) {
            guard let segundos = veredicto.segundosVisible else { return }
            try? await Task.sleep(nanoseconds: UInt64(segundos * 1_000_000_000))
            if !Task.isCancelled { alCerrar() }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(veredicto.textoParaVoz)
        .accessibilityHint("Toca dos veces para cerrar")
        .accessibilityAddTraits(.isButton)
        .accessibilityAction { alCerrar() }
    }

    @ViewBuilder private func contenido(medidas: MedidasVeredicto, conIcono: Bool) -> some View {
        switch veredicto.resultado {
        case .pase(_, let boleto):
            if let presentacion = veredicto.presentacionDePase {
                ContenidoPasePuerta(
                    presentacion: presentacion, boleto: boleto, sinRed: veredicto.sinRed, m: medidas, conIcono: conIcono
                )
            }
        case .rechazo(let rechazo):
            ContenidoRechazoPuerta(rechazo: rechazo, m: medidas, conIcono: conIcono)
        case .aviso(let aviso):
            ContenidoAvisoPuerta(aviso: aviso, m: medidas, conIcono: conIcono)
        }
    }
}

/// La palabra más larga del titular: de ella depende el tamaño (un titular de varias palabras baja de renglón).
enum PalabraDeVeredicto {
    static func masLarga(_ resultado: ResultadoPuerta) -> String {
        let titular: String
        switch resultado {
        case .pase(let accion, _): titular = accion.titulo
        case .rechazo(let r): titular = r.titulo
        case .aviso(let a): titular = a.titulo
        }
        let palabras = titular.split(separator: " ").map(String.init)
        return palabras.max(by: { (a: String, b: String) -> Bool in a.count < b.count }) ?? titular
    }
}

// MARK: Piezas

/// Letra de la hoja: crece con el sistema, y la hoja la acota a 1.3 veces.
private func letra(_ puntos: CGFloat, _ peso: Font.Weight = .regular) -> Font {
    .custom(Tipografia.nombreTexto(peso), size: puntos, relativeTo: .body)
}

/// La palabra grande del veredicto: su tamaño ya viene medido para el hueco de la hoja y NO crece con la letra del
/// sistema (ya es enorme). Un titular de varias palabras baja de renglón en vez de cortarse con «…».
@MainActor
private struct PalabraGrandeView: View {
    let texto: String
    let puntos: CGFloat

    var body: some View {
        Text(texto)
            .font(Tipografia.fijo(puntos, .heavy, condensada: true))
            .foregroundStyle(Color.white)
            .multilineTextAlignment(.center)
            .lineLimit(3)
            .minimumScaleFactor(0.5)
            .frame(maxWidth: .infinity)
            .accessibilityAddTraits(.isHeader)
    }
}

/// El ícono del veredicto: la forma también dice el resultado, no solo el color.
@MainActor
private struct IconoDeVeredicto: View {
    let nombre: String
    var puntos: CGFloat = 64

    var body: some View {
        Image(systemName: nombre)
            .font(.system(size: puntos, weight: .bold))
            .foregroundStyle(Color.white)
            .padding(.bottom, 4)
            .accessibilityHidden(true)
    }
}

/// Una caja oscura de texto sobre el fondo del veredicto (lo que hay que revisar, lo que hay que hacer).
@MainActor
private struct CajaDeVeredicto<Contenido: View>: View {
    var opacidad = 0.30
    var radio: CGFloat = 14
    var relleno: CGFloat = 12
    @ViewBuilder var contenido: () -> Contenido

    var body: some View {
        contenido()
            .padding(relleno)
            .frame(maxWidth: .infinity)
            .background(Color.black.opacity(opacidad), in: RoundedRectangle(cornerRadius: radio, style: .continuous))
    }
}

// MARK: Pase

@MainActor
private struct ContenidoPasePuerta: View {
    let presentacion: PresentacionPase
    let boleto: PuertaBoleto
    let sinRed: Bool
    let m: MedidasVeredicto
    let conIcono: Bool

    private var nombre: String {
        if let titular = boleto.titular, !titular.isEmpty { return titular }
        return sinRed ? "Sin datos del titular (sin señal)" : "Sin nombre en el boleto"
    }

    var body: some View {
        VStack(spacing: 0) {
            if conIcono {
                IconoDeVeredicto(nombre: presentacion.tono == .ambar ? "exclamationmark.triangle.fill" : "checkmark.circle.fill")
            }
            PalabraGrandeView(texto: presentacion.palabra, puntos: m.palabra)
            if let sub = presentacion.subpalabra {
                Text(sub)
                    .font(letra(m.titular * 0.9, .bold))
                    .foregroundStyle(Color.white)
                    .multilineTextAlignment(.center)
                    .padding(.top, 2)
            }
            // Lo que hay que revisar va justo debajo de la palabra: es lo que cambia lo que hace la persona de la puerta.
            if let nota = boleto.nota, !nota.isEmpty {
                CajaDeVeredicto(opacidad: 0.32, radio: 16, relleno: 14) {
                    VStack(spacing: 4) {
                        Text("Revisa antes de dejar pasar")
                            .font(letra(16))
                        Text(nota)
                            .font(letra(m.detalle * 0.95, .bold))
                            .multilineTextAlignment(.center)
                    }
                    .foregroundStyle(Color.white)
                }
                .padding(.top, 12)
            }
            Text(nombre)
                .font(letra(m.titular, .bold))
                .foregroundStyle(Color.white)
                .multilineTextAlignment(.center)
                .lineLimit(2)
                .padding(.top, 10)
            if !sinRed {
                VStack(spacing: 2) {
                    Text(boleto.lugar)
                        .font(letra(m.detalle * 1.05))
                        .multilineTextAlignment(.center)
                        .lineLimit(2)
                    if let tipo = boleto.tipo {
                        Text(tipo)
                            .font(letra(m.detalle * 0.9))
                            .multilineTextAlignment(.center)
                            .lineLimit(2)
                    }
                    if let funcion = boleto.funcion {
                        Text(funcion)
                            .font(letra(17))
                            .multilineTextAlignment(.center)
                            .lineLimit(1)
                    }
                }
                .foregroundStyle(Color.white)
                .padding(.top, 6)
            } else {
                let codigo = ReglasPuerta.codigoLegible(boleto.codigo)
                Text(codigo.isEmpty ? "Boleto" : "Boleto \(codigo)")
                    .font(letra(m.detalle * 0.9))
                    .foregroundStyle(Color.white)
                    .multilineTextAlignment(.center)
                    .padding(.top, 6)
            }
            // Sin señal: qué se hizo y qué sigue, con palabras de la puerta (sin «firma del QR»).
            if let explicacion = presentacion.explicacion {
                CajaDeVeredicto {
                    Text(explicacion)
                        .font(letra(max(m.detalle * 0.85, 17), .semibold))
                        .foregroundStyle(Color.white)
                        .multilineTextAlignment(.center)
                }
                .padding(.top, 12)
            }
        }
        .frame(maxWidth: .infinity)
    }
}

// MARK: Rechazo y aviso

@MainActor
private struct ContenidoRechazoPuerta: View {
    let rechazo: RechazoPuerta
    let m: MedidasVeredicto
    let conIcono: Bool

    var body: some View {
        VStack(spacing: 0) {
            if conIcono { IconoDeVeredicto(nombre: "xmark.octagon.fill") }
            PalabraGrandeView(texto: rechazo.titulo, puntos: m.palabra)
            Text(rechazo.detalle)
                .font(letra(m.titular * 0.9, .bold))
                .foregroundStyle(Color.white)
                .multilineTextAlignment(.center)
                .padding(.top, 10)
            if let consejo = rechazo.consejo {
                Text(consejo)
                    .font(letra(max(m.detalle * 0.85, 17)))
                    .foregroundStyle(Color.white)
                    .multilineTextAlignment(.center)
                    .padding(.top, 10)
            }
            if let codigo = rechazo.codigoBoleto, !ReglasPuerta.codigoLegible(codigo).isEmpty {
                Text("Boleto \(ReglasPuerta.codigoLegible(codigo))")
                    .font(letra(17))
                    .foregroundStyle(Color.white)
                    .multilineTextAlignment(.center)
                    .padding(.top, 8)
            }
            if rechazo.sinRed {
                CajaDeVeredicto(relleno: 10) {
                    Text("Sin señal: se revisó con la lista del teléfono.")
                        .font(letra(17))
                        .foregroundStyle(Color.white)
                        .multilineTextAlignment(.center)
                }
                .padding(.top, 10)
            }
        }
        .frame(maxWidth: .infinity)
    }
}

/// Un aviso no es del boleto: el titular tiene el mismo tamaño que los demás veredictos, abajo va en grande lo que hay
/// que hacer («REPITE EL ESCANEO») y luego la explicación con palabras claras.
@MainActor
private struct ContenidoAvisoPuerta: View {
    let aviso: AvisoPuerta
    let m: MedidasVeredicto
    let conIcono: Bool

    private var icono: String {
        aviso.tipo == .sinSenal ? "wifi.slash" : "exclamationmark.triangle.fill"
    }

    var body: some View {
        VStack(spacing: 0) {
            if conIcono { IconoDeVeredicto(nombre: icono) }
            PalabraGrandeView(texto: aviso.titulo, puntos: m.palabra)
            CajaDeVeredicto(opacidad: 0.32, radio: 16) {
                Text(ReglasPuerta.accionDeAviso(aviso.tipo))
                    .font(letra(m.titular, .bold))
                    .foregroundStyle(Color.white)
                    .multilineTextAlignment(.center)
            }
            .padding(.top, 12)
            Text(aviso.detalle)
                .font(letra(m.detalle * 0.95, .semibold))
                .foregroundStyle(Color.white)
                .multilineTextAlignment(.center)
                .padding(.top, 10)
        }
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
                destellar(actual.tono)
            }
    }

    private func colorDe(_ tono: TonoVeredicto) -> Color {
        switch tono {
        case .verde: return ColoresPuerta.destelloPase
        case .rojo: return ColoresPuerta.destelloRechazo
        case .ambar: return ColoresPuerta.destelloAviso
        }
    }

    private func destellar(_ tono: TonoVeredicto) {
        color = colorDe(tono)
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
