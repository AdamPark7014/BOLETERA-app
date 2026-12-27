import SwiftUI
import UIKit

/// El veredicto de un escaneo, a PANTALLA COMPLETA (Puerta v2, SISTEMA-V2 §5.6; sistema v4, maquetas `21-puerta-pase`, `22-puerta-ya-entro`
/// y `23-puerta-otra-puerta`): una palabra enorme que se lee a un metro, el nombre grande y, debajo, el lugar. Nada de hoja que sube:
/// cubre todo, también la barra de pestañas.
///
/// Cuatro familias, que se distinguen por LUMINANCIA (también en blanco y negro) además de por palabra e ícono:
///  - PASE (verde, letra negra): se cierra solo a los 1.5 s (el anillo de arriba es la cuenta regresiva). Con una nota para la puerta
///    lleva una franja negra «REVISA: …» y ya NO se cierra solo: espera «Ya revisé · siguiente».
///  - PIDE ID (ámbar, borde de rayas): el pase se dejó pasar sin señal y sin poder comprobar el código; hay que ver su ID.
///  - RECHAZO (rojo, letra blanca): «YA ENTRÓ» con la hora exacta de la primera lectura y la puerta; «PUERTA EQUIVOCADA» con la puerta
///    buena; o el motivo. «Entendido · siguiente».
///  - REPITE (pizarra): una falla que no es del boleto (sin señal, sesión vencida): no se marcó nada, vuelve a escanear.
///
/// La palabra mide el 88 % del ancho (`ReglasPalabra`) en Archivo ancho; un titular largo baja a dos renglones para salir más grande. Si
/// con letra grande el contenido no cabe, se desplaza: nada se corta. Un toque en cualquier parte lo cierra (el botón de abajo es la misma
/// acción, grande), y VoiceOver lo lee entero y lo cierra con doble toque.
@MainActor
struct VeredictoPuertaView: View {
    let veredicto: VeredictoPuerta
    /// Las puertas de la función: sirven para decir por cuál puerta entró antes un boleto («YA ENTRÓ»).
    var puertas: [PuertaDeAcceso] = []
    /// El evento de la función. La maqueta v4 ya no lo escribe arriba; se conserva por quien llama.
    var eventoTitulo: String? = nil
    /// «Entrada · Puerta Norte»: una línea chica arriba, para no confundir la puerta ni el modo.
    var contexto: String? = nil
    let alCerrar: () -> Void
    var alDejarPasar: (() -> Void)? = nil
    @Environment(\.accessibilityVoiceOverEnabled) var voiceOverActivo
    @Environment(\.accessibilityReduceMotion) var reducirMovimiento
    @Environment(\.verticalSizeClass) var altoClase
    @Environment(\.dynamicTypeSize) var tamanoDeLetra

    private var aspecto: AspectoVeredicto {
        ConstructorDeAspecto.de(veredicto, puertas: puertas, ahoraMs: PuertaSinRed.ahoraMs())
    }

    /// Cuánto tarda en cerrarse solo: solo un PASE limpio. Con VoiceOver o «reducir movimiento» ninguno se cierra solo.
    private func segundosParaCerrar(_ a: AspectoVeredicto) -> Double? {
        #if DEBUG
        // Solo en la versión de pruebas: `-BT_VEREDICTO_FIJO 1` deja el veredicto en pantalla hasta que se toca, para que la
        // captura del capataz alcance a verlo.
        if UserDefaults.standard.bool(forKey: "BT_VEREDICTO_FIJO") { return nil }
        #endif
        return CierreDeVeredicto.segundos(
            base: a.segundosParaCerrar, voiceOverActivo: voiceOverActivo, reducirMovimiento: reducirMovimiento
        )
    }

    private func colores(_ familia: FamiliaVeredicto) -> BtVeredictoColor {
        switch familia {
        case .pase: return BtVeredicto.pase
        case .pideId: return BtVeredicto.pideId
        case .rechazo: return BtVeredicto.rechazo
        case .repite: return BtVeredicto.repite
        }
    }

    /// El texto del botón de abajo: el del aspecto o, en un pase limpio (que se cierra solo), «Siguiente» (la maqueta lo dibuja).
    private func textoDelBoton(_ a: AspectoVeredicto) -> String? {
        if let boton = a.boton { return boton }
        return a.familia == .pase ? "Siguiente" : nil
    }

    /// «Boleto BT-4F8K2Q»: el aspecto solo lo trae sin señal; la maqueta lo pone también en un pase con señal.
    private func codigoDelBoleto(_ a: AspectoVeredicto) -> String? {
        if let codigo = a.codigo { return codigo }
        if case .pase(_, let boleto) = veredicto.resultado {
            let legible: String = ReglasPuerta.codigoLegible(boleto.codigo)
            return legible.isEmpty ? nil : "Boleto " + legible
        }
        return nil
    }

    var body: some View {
        let a: AspectoVeredicto = aspecto
        let col: BtVeredictoColor = colores(a.familia)
        let cierre: Double? = segundosParaCerrar(a)
        return ZStack {
            fondoDelVeredicto(a, col)
            VStack(spacing: 0) {
                if let franja = a.franja {
                    FranjaDeVeredicto(texto: franja)
                }
                if altoClase != .compact, let contexto, !contexto.isEmpty {
                    Text(contexto)
                        .font(Font.custom(V4Fuente.medium, size: 15, relativeTo: .subheadline))
                        .foregroundStyle(col.letra.opacity(0.82))
                        .lineLimit(1)
                        .padding(.horizontal, Esp.l)
                        .padding(.top, Esp.s)
                        .accessibilityHidden(true)
                }
                GeometryReader { (geo: GeometryProxy) in
                    cuerpo(a, col, cierre: cierre, ancho: geo.size.width, alto: geo.size.height)
                }
                // Acostado, lo de arriba no se pega a la orilla (ni al borde de rayas).
                .padding(.top, altoClase == .compact ? Esp.m : 0)
                if let boton = textoDelBoton(a) {
                    BotonDeVeredicto(texto: boton, familia: a.familia, colores: col)
                }
                if a.puedeDejarPasar, let alDejarPasar = alDejarPasar {
                    Button(action: alDejarPasar) {
                        Text("Dejar pasar a mano")
                            .font(Font.custom(V4Fuente.semibold, size: 17, relativeTo: .body))
                            .foregroundStyle(col.letra)
                            .frame(maxWidth: .infinity, minHeight: 56)
                            .background(Capsule(style: .continuous).strokeBorder(col.letra.opacity(0.55), lineWidth: 1.5))
                            .contentShape(Capsule())
                    }
                    .buttonStyle(.plain)
                    .padding(.horizontal, Esp.l)
                    .padding(.bottom, Esp.m)
                    .accessibilityIdentifier("puerta.veredicto.dejarPasar")
                }
            }
            // El pase que no se pudo comprobar lleva un borde de rayas: además del color, la forma lo distingue.
            if a.bordeRayado {
                Rectangle()
                    .strokeBorder(col.letra.opacity(0.75), style: StrokeStyle(lineWidth: 6, dash: [18, 10]))
                    .ignoresSafeArea()
                    .allowsHitTesting(false)
                    .accessibilityHidden(true)
            }
        }
        .preference(
            key: EsquemaDeVeredicto.self,
            value: (a.franja == nil && (a.familia == .pase || a.familia == .pideId)) ? ColorScheme.light : ColorScheme.dark
        )
        .contentShape(Rectangle())
        .onTapGesture { alCerrar() }
        .dynamicTypeSize(...DynamicTypeSize.accessibility3)
        .task(id: veredicto.id) {
            guard let segundos = cierre else { return }
            try? await Task.sleep(nanoseconds: UInt64(segundos * 1_000_000_000))
            if !Task.isCancelled { alCerrar() }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(etiquetaDeVoz(a))
        .accessibilityHint("Toca dos veces para cerrar")
        .accessibilityIdentifier("puerta.veredicto")
        .accessibilityAddTraits(.isButton)
        .accessibilityAction { alCerrar() }
        .accessibilityActions {
            if a.puedeDejarPasar, let alDejarPasar = alDejarPasar {
                Button("Dejar pasar a mano", action: alDejarPasar)
            }
        }
    }

    /// El color de la familia con un halo de luz arriba y un poco de sombra abajo (el degradado de las maquetas 21 a 23).
    private func fondoDelVeredicto(_ a: AspectoVeredicto, _ col: BtVeredictoColor) -> some View {
        let claro: Bool = a.familia == .pase || a.familia == .pideId
        return ZStack {
            col.fondo
            RadialGradient(
                colors: [Color.white.opacity(claro ? 0.32 : 0.14), Color.white.opacity(0)],
                center: UnitPoint(x: 0.5, y: 0.1), startRadius: 0, endRadius: 520
            )
            LinearGradient(
                colors: [Color.black.opacity(0), Color.black.opacity(0.24)],
                startPoint: UnitPoint(x: 0.5, y: 0.45), endPoint: .bottom
            )
        }
        .ignoresSafeArea()
    }

    /// Lo que lee VoiceOver: el resultado, lo que hay que revisar y la hora de la primera lectura.
    private func etiquetaDeVoz(_ a: AspectoVeredicto) -> String {
        var texto = veredicto.textoParaVoz
        if let franja = a.franja { texto += ". " + franja }
        if let cuando = a.cuando { texto += ". Entró a las " + cuando }
        if let puerta = a.puertaDeLaPrimera { texto += ", por " + puerta }
        if let boton = textoDelBoton(a) { texto += ". " + boton }
        return texto
    }

    // MARK: Cuerpo

    /// El cuerpo, centrado si cabe y desplazable si no (letra grande, teléfono acostado): primero se prueba centrado. Con el
    /// teléfono acostado, si todo no cabe en una columna, la palabra va a la izquierda y los datos a la derecha.
    private func cuerpo(_ a: AspectoVeredicto, _ col: BtVeredictoColor, cierre: Double?, ancho: CGFloat, alto: CGFloat) -> some View {
        let lineas: [String] = ReglasPalabra.lineas(V4PuertaTextos.palabraVisible(a.palabra))
        var masAncha: CGFloat = 100
        for linea in lineas { masAncha = max(masAncha, V4PuertaMedidor.anchoA100(linea)) }
        let puntos: CGFloat = ReglasPalabra.puntos(
            anchoA100: masAncha, anchoDisponible: ancho, altoDisponible: alto, renglones: lineas.count
        )
        // Con letra grande el anillo se achica: el motivo y qué hacer valen más que el dibujo.
        let lado: CGFloat = Adaptable.esLetraGrande(tamanoDeLetra) ? 60 : min(a.familia == .pase ? 134 : 106, max(64, alto * 0.17))
        let columna = VStack(spacing: 0) {
            Spacer(minLength: 0)
            contenido(a, col, lineas: lineas, puntos: puntos, lado: lado, cierre: cierre)
            Spacer(minLength: 0)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        if altoClase == .compact {
            return AnyView(
                ViewThatFits(in: .vertical) {
                    columna
                    dosColumnas(a, col, lineas: lineas, masAncha: masAncha, ancho: ancho, alto: alto)
                }
            )
        }
        return AnyView(
            ViewThatFits(in: .vertical) {
                columna
                ScrollView {
                    contenido(a, col, lineas: lineas, puntos: puntos, lado: lado, cierre: cierre)
                        .padding(.top, Esp.s)
                        .padding(.bottom, Esp.xl)
                        .frame(maxWidth: .infinity)
                }
                .scrollBounceBehavior(.basedOnSize)
                .scrollIndicators(.visible)
                // Lo que sigue abajo se desvanece: un renglón cortado a la mitad parece un error.
                .mask {
                    VStack(spacing: 0) {
                        Rectangle()
                        LinearGradient(colors: [Color.black, Color.black.opacity(0)], startPoint: .top, endPoint: .bottom).frame(height: 28)
                    }
                }
            }
        )
    }

    /// Teléfono acostado con muchos datos: la palabra grande a la izquierda y todo lo demás a la derecha (se desplaza si hace falta).
    private func dosColumnas(
        _ a: AspectoVeredicto, _ col: BtVeredictoColor, lineas: [String], masAncha: CGFloat, ancho: CGFloat, alto: CGFloat
    ) -> some View {
        let anchoPalabra: CGFloat = ancho * 0.46
        // `alto * 1.6`: con la palabra sola en su columna el techo de altura de una sola columna sobra.
        let puntos: CGFloat = ReglasPalabra.puntos(
            anchoA100: masAncha, anchoDisponible: anchoPalabra - Esp.m, altoDisponible: alto * 1.6, renglones: lineas.count
        )
        return HStack(alignment: .center, spacing: 0) {
            V4PuertaPalabra(lineas: lineas, puntos: puntos, color: col.letra)
                .frame(width: anchoPalabra)
                .padding(.leading, Esp.m)
            ScrollView {
                textosDeApoyo(a, col)
                    .padding(.vertical, Esp.s)
                    .frame(maxWidth: .infinity)
            }
            .scrollBounceBehavior(.basedOnSize)
            .scrollIndicators(.visible)
        }
    }

    private func contenido(
        _ a: AspectoVeredicto, _ col: BtVeredictoColor, lineas: [String], puntos: CGFloat, lado: CGFloat, cierre: Double?
    ) -> some View {
        VStack(spacing: Adaptable.esLetraGrande(tamanoDeLetra) ? V4Espacio.s3 : V4Espacio.s5) {
            // Con el teléfono acostado no sobra altura: el anillo se omite (la palabra y el color ya lo dicen).
            if altoClase != .compact {
                anilloDelVeredicto(a, col, lado: lado, cierre: cierre)
            }
            V4PuertaPalabra(lineas: lineas, puntos: puntos, color: col.letra)
            textosDeApoyo(a, col)
        }
        .frame(maxWidth: .infinity)
    }

    /// El pase lleva la palomita dentro de un anillo que se vacía (la cuenta regresiva para cerrarse); lo demás, un aro lleno con su glifo.
    private func anilloDelVeredicto(_ a: AspectoVeredicto, _ col: BtVeredictoColor, lado: CGFloat, cierre: Double?) -> some View {
        let glifo: (nombre: String, peso: V4Peso) = V4PuertaTextos.glifo(deIcono: a.icono)
        return V4PuertaAnillo(
            lado: lado, color: col.letra, glifo: glifo.nombre, peso: glifo.peso,
            segundos: a.familia == .pase ? cierre : nil, lleno: a.familia != .pase
        )
        .id(veredicto.id)
    }

    private func tamanoDelDetalle(_ familia: FamiliaVeredicto) -> CGFloat {
        switch familia {
        case .pideId: return 28
        case .rechazo, .repite: return 22
        case .pase: return 17
        }
    }

    /// «Sección · Fila · Asiento»: la zona en negrita y, debajo, la fila y el asiento (dicen exactamente lo que dijo el servidor).
    @ViewBuilder
    private func lugar(_ a: AspectoVeredicto, _ col: BtVeredictoColor) -> some View {
        if let seccion = a.seccion {
            Text(seccion)
                .font(Font.custom(V4Fuente.semibold, size: 22, relativeTo: .title3))
                .foregroundStyle(col.letra)
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
        }
        if let fila = a.filaYAsiento {
            Text(fila)
                .font(Font.custom(V4Fuente.medium, size: 19, relativeTo: .body))
                .foregroundStyle(col.letra.opacity(0.92))
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
        }
    }

    /// Todo lo que va debajo de la palabra (con aire a los lados: la palabra sí llega al 88 % del ancho).
    private func textosDeApoyo(_ a: AspectoVeredicto, _ col: BtVeredictoColor) -> some View {
        let puertaBuena: String? = V4PuertaTextos.puertaCorrecta(titulo: a.palabra, detalle: a.detalle)
        return VStack(spacing: Esp.s) {
            if let chip = a.chip {
                ChipDeVeredictoV2(texto: chip, color: col.letra)
            }
            if let nombre = a.nombre {
                // Pase: el nombre grande, en Archivo ancho, en uno o dos renglones.
                Text(nombre)
                    .font(Font.custom(V4Fuente.anchoBold, size: 34, relativeTo: .title))
                    .tracking(-0.8)
                    .foregroundStyle(col.letra)
                    .multilineTextAlignment(.center)
                    .lineLimit(2)
                    .minimumScaleFactor(0.5)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.top, Esp.s)
            }
            lugar(a, col)
            if let tipo = a.tipoDeBoleto {
                Text(tipo)
                    .font(Font.custom(V4Fuente.semibold, size: 17, relativeTo: .callout))
                    .foregroundStyle(a.familia == .rechazo || a.familia == .repite ? col.letra : V4Oro.c200)
                    .padding(.horizontal, 16)
                    .padding(.vertical, 7)
                    .background(
                        Capsule(style: .continuous)
                            .fill(a.familia == .rechazo || a.familia == .repite ? col.letra.opacity(0.16) : Color.black)
                    )
                    .multilineTextAlignment(.center)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.top, 2)
            }
            // YA ENTRÓ: la hora de la primera lectura, la puerta y «ya se usó hace N min» (el «hace» se dice una sola vez, abajo).
            if let cuando = a.cuando {
                let hora: String = V4PuertaTextos.yaSeUso(cuando: cuando) == nil ? cuando : (cuando.components(separatedBy: " · ").first ?? cuando)
                Text("Entró a las " + V4Hora.a24(hora))
                    .font(Font.custom(V4Fuente.medium, size: 19, relativeTo: .body))
                    .foregroundStyle(col.letra.opacity(0.92))
                    .multilineTextAlignment(.center)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier("puerta.veredicto.cuando")
            }
            if let puerta = a.puertaDeLaPrimera {
                HStack(spacing: 8) {
                    V4Glifo("door", .regular, tam: 22)
                    Text(puerta)
                        .font(Font.custom(V4Fuente.semibold, size: 20, relativeTo: .body))
                        .multilineTextAlignment(.center)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .foregroundStyle(col.letra)
                .accessibilityIdentifier("puerta.veredicto.puerta")
            }
            if let yaSeUso = V4PuertaTextos.yaSeUso(cuando: a.cuando) {
                Text(yaSeUso)
                    .font(Font.custom(V4Fuente.semibold, size: 22, relativeTo: .title3))
                    .foregroundStyle(col.letra)
                    .multilineTextAlignment(.center)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.top, Esp.s)
            }
            // PUERTA EQUIVOCADA: la tarjeta blanca con la puerta buena.
            if let puertaBuena {
                TarjetaPuertaBuena(puerta: puertaBuena, colores: col)
                    .padding(.top, Esp.s)
            } else if let detalle = a.detalle {
                V4TextoEntero(PuertaFormatos.delAparato(V4Hora.a24(detalle), aparato: TextosSalida.aparatoActual())) { (t: Text) in
                    // Lo que se lee a un metro: la orden de PIDE ID (28), el motivo de un rechazo o aviso (22). En un pase el detalle
                    // es de apoyo (17).
                    t.font(Font.custom(a.familia == .pase ? V4Fuente.medium : V4Fuente.semibold, size: tamanoDelDetalle(a.familia), relativeTo: .body))
                        .foregroundStyle(col.letra.opacity(a.familia == .pase ? 0.9 : 1))
                        .multilineTextAlignment(.center)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .padding(.top, Esp.s)
            }
            if let textoConsejo = V4PuertaTextos.consejo(puertaBuena: puertaBuena, consejo: a.consejo) {
                Text(PuertaFormatos.delAparato(V4Hora.a24(textoConsejo), aparato: TextosSalida.aparatoActual()))
                    .font(Font.custom(V4Fuente.regular, size: a.familia == .pideId ? 17 : 18, relativeTo: .body))
                    .foregroundStyle(col.letra.opacity(0.92))
                    .multilineTextAlignment(.center)
                    .fixedSize(horizontal: false, vertical: true)
            }
            if let codigo = codigoDelBoleto(a) {
                Text(codigo)
                    .font(Font.custom(V4Fuente.mono, size: 15, relativeTo: .footnote))
                    .foregroundStyle(col.letra.opacity(0.85))
                    .multilineTextAlignment(.center)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.top, 2)
            }
        }
        .padding(.horizontal, Esp.l)
        .frame(maxWidth: .infinity)
    }
}

/// Cuánto mide un renglón de la palabra grande con la letra a 100 pt (para que ocupe el 88 % del ancho de cualquier pantalla).
enum MedidorDePalabra {
    static func anchoA100(_ texto: String) -> CGFloat {
        let nombre: String = Tipografia.nombreTitulo(.heavy)
        let fuente: UIFont = UIFont(name: nombre, size: 100) ?? UIFont.systemFont(ofSize: 100, weight: .heavy)
        let atributos: [NSAttributedString.Key: Any] = [NSAttributedString.Key.font: fuente]
        let medida: CGSize = (texto as NSString).size(withAttributes: atributos)
        return max(medida.width, 1)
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

    /// El titular completo, para medir la palabra de una sola línea en una tableta.
    static func titular(_ resultado: ResultadoPuerta) -> String {
        switch resultado {
        case .pase(let accion, _): return accion.titulo
        case .rechazo(let r): return r.titulo
        case .aviso(let a): return a.titulo
        }
    }
}

// MARK: Piezas

/// «SIN SEÑAL» y parecidos: un dato corto debajo de la palabra, nunca la palabra gigante.
@MainActor
private struct ChipDeVeredictoV2: View {
    let texto: String
    let color: Color

    var body: some View {
        V4TextoConPunto(texto)
            .font(Font.custom(V4Fuente.semibold, size: 15, relativeTo: .subheadline))
            .foregroundStyle(color)
            .multilineTextAlignment(.center)
            .fixedSize(horizontal: false, vertical: true)
            .padding(.horizontal, 14)
            .padding(.vertical, 6)
            .overlay(Capsule(style: .continuous).stroke(color.opacity(0.75), lineWidth: 1.5))
            .accessibilityIdentifier("puerta.veredicto.chip")
    }
}

/// La tarjeta blanca de PUERTA EQUIVOCADA: «Este boleto entra por» y la puerta buena con una flecha.
@MainActor
private struct TarjetaPuertaBuena: View {
    let puerta: String
    let colores: BtVeredictoColor

    var body: some View {
        HStack(spacing: Esp.m) {
            VStack(alignment: .leading, spacing: 2) {
                Text("Este boleto entra por")
                    .font(Font.custom(V4Fuente.medium, size: 15, relativeTo: .subheadline))
                    .foregroundStyle(colores.fondo.opacity(0.85))
                Text(puerta)
                    .font(Font.custom(V4Fuente.anchoBold, size: 26, relativeTo: .title2))
                    .foregroundStyle(colores.fondo)
                    .lineLimit(2)
                    .minimumScaleFactor(0.6)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            V4Glifo("arrow-right", .negrita, tam: 28)
                .foregroundStyle(colores.fondo)
        }
        .padding(.horizontal, Esp.m + 2)
        .padding(.vertical, Esp.m)
        .frame(maxWidth: 420)
        .background(RoundedRectangle(cornerRadius: V4Radio.lg, style: .continuous).fill(colores.letra))
        .accessibilityIdentifier("puerta.veredicto.puertaBuena")
    }
}

/// La franja negra de arriba, de UNA línea: «REVISA: Credencial INAPAM vigente». Se extiende bajo la barra de estado.
@MainActor
private struct FranjaDeVeredicto: View {
    let texto: String

    var body: some View {
        Text(texto)
            .font(Font.custom(V4Fuente.semibold, size: 17, relativeTo: .callout))
            .foregroundStyle(BtVeredicto.franja.letra)
            .lineLimit(2)
            .multilineTextAlignment(.center)
            .minimumScaleFactor(0.8)
            .frame(maxWidth: .infinity, minHeight: 48)
            .padding(.horizontal, Esp.m)
            .padding(.vertical, Esp.s)
            .background(BtVeredicto.franja.fondo.ignoresSafeArea(edges: [.top, .horizontal]))
            .accessibilityIdentifier("puerta.veredicto.franja")
    }
}

/// El botón grande de abajo (60 pt): hace lo mismo que tocar la pantalla. En un pase es negro con letra champaña (como en la maqueta);
/// en un rechazo, blanco con la letra del color del veredicto.
@MainActor
private struct BotonDeVeredicto: View {
    let texto: String
    let familia: FamiliaVeredicto
    let colores: BtVeredictoColor

    private var claro: Bool { familia == .pase || familia == .pideId }

    var body: some View {
        V4TextoConPunto(texto)
            .font(Font.custom(V4Fuente.semibold, size: 18, relativeTo: .body))
            .foregroundStyle(claro ? V4Oro.c200 : colores.fondo)
            .multilineTextAlignment(.center)
            .fixedSize(horizontal: false, vertical: true)
            // Aire propio: con letra grande el texto pasa a dos renglones y no debe tocar el borde del botón.
            .padding(.horizontal, Esp.m)
            .padding(.vertical, Esp.s)
            .frame(maxWidth: .infinity, minHeight: 60)
            .background(Capsule(style: .continuous).fill(claro ? Color.black : colores.letra))
            .padding(.horizontal, Esp.l)
            .padding(.top, Esp.s)
            .padding(.bottom, Esp.m)
            .accessibilityIdentifier("puerta.veredicto.boton")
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
