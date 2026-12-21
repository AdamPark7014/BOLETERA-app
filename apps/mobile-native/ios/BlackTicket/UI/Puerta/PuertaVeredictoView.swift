import SwiftUI
import UIKit

/// El veredicto de un escaneo, a PANTALLA COMPLETA (Puerta v2, SISTEMA-V2 §5.6): una palabra enorme que se lee a un metro, el
/// nombre grande y, debajo, el lugar. Nada de hoja que sube: cubre todo, también la barra de pestañas.
///
/// Cuatro familias, que se distinguen por LUMINANCIA (también en blanco y negro) además de por palabra e ícono:
///  - PASE (verde, letra negra): se cierra solo a los 1.5 s. Con una nota para la puerta lleva una franja negra «REVISA: …» y
///    ya NO se cierra solo: espera «Ya revisé · siguiente».
///  - PIDE ID (ámbar, borde de rayas): el pase se dejó pasar sin señal y sin poder comprobar el código; hay que ver su ID.
///  - RECHAZO (rojo, letra blanca): «YA ENTRÓ» con la hora exacta de la primera lectura y la puerta; o el motivo. «Entendido ·
///    siguiente».
///  - REPITE (pizarra): una falla que no es del boleto (sin señal, sesión vencida): no se marcó nada, vuelve a escanear.
///
/// La palabra mide el 88 % del ancho (`ReglasPalabra`); un titular largo baja a dos renglones para salir más grande. Si con
/// letra grande el contenido no cabe, se desplaza: nada se corta. Un toque en cualquier parte lo cierra (los botones de abajo
/// son la misma acción, grandes de 64 pt), y VoiceOver lo lee entero y lo cierra con doble toque.
@MainActor
struct VeredictoPuertaView: View {
    let veredicto: VeredictoPuerta
    /// Las puertas de la función: sirven para decir por cuál puerta entró antes un boleto («YA ENTRÓ»).
    var puertas: [PuertaDeAcceso] = []
    /// Arriba a la izquierda (pantalla 12): el evento y «Entrada · Puerta Norte». Lo que no se sabe no se enseña.
    var eventoTitulo: String? = nil
    var contexto: String? = nil
    let alCerrar: () -> Void
    @Environment(\.accessibilityVoiceOverEnabled) var voiceOverActivo
    @Environment(\.accessibilityReduceMotion) var reducirMovimiento
    @Environment(\.verticalSizeClass) var altoClase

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

    var body: some View {
        let a: AspectoVeredicto = aspecto
        let col: BtVeredictoColor = colores(a.familia)
        let cierre: Double? = segundosParaCerrar(a)
        return ZStack {
            col.fondo.ignoresSafeArea()
            VStack(spacing: 0) {
                if let franja = a.franja {
                    FranjaDeVeredicto(texto: franja)
                }
                if altoClase != .compact, eventoTitulo != nil || contexto != nil {
                    encabezadoDelVeredicto(col)
                }
                GeometryReader { (geo: GeometryProxy) in
                    cuerpo(a, col, ancho: geo.size.width, alto: geo.size.height)
                }
                if let boton = a.boton {
                    BotonDeVeredicto(texto: boton, colores: col)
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
    }

    /// El evento y «Entrada · Puerta Norte», arriba a la izquierda: quien escanea sabe en qué puerta y de qué evento es el veredicto.
    /// VoiceOver ya lee el veredicto entero: esto no se repite.
    private func encabezadoDelVeredicto(_ col: BtVeredictoColor) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            if let titulo = eventoTitulo, !titulo.isEmpty {
                Text(titulo)
                    .font(letraV2(20, .bold))
                    .foregroundStyle(col.letra)
                    .lineLimit(2)
            }
            if let contexto, !contexto.isEmpty {
                Text(contexto)
                    .font(letraV2(17, .semibold))
                    .foregroundStyle(col.letra)
                    .lineLimit(1)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, Esp.l)
        .padding(.top, Esp.s)
        .accessibilityHidden(true)
    }

    /// Lo que lee VoiceOver: el resultado, lo que hay que revisar y la hora de la primera lectura.
    private func etiquetaDeVoz(_ a: AspectoVeredicto) -> String {
        var texto = veredicto.textoParaVoz
        if let franja = a.franja { texto += ". " + franja }
        if let cuando = a.cuando { texto += ". Entró a las " + cuando }
        if let puerta = a.puertaDeLaPrimera { texto += ", por " + puerta }
        if let boton = a.boton { texto += ". " + boton }
        return texto
    }

    // MARK: Cuerpo

    /// El cuerpo, centrado si cabe y desplazable si no (letra grande, teléfono acostado): primero se prueba centrado. Con el
    /// teléfono acostado, si todo no cabe en una columna, la palabra va a la izquierda y los datos a la derecha.
    private func cuerpo(_ a: AspectoVeredicto, _ col: BtVeredictoColor, ancho: CGFloat, alto: CGFloat) -> some View {
        let lineas: [String] = ReglasPalabra.lineas(a.palabra)
        var masAncha: CGFloat = 100
        for linea in lineas { masAncha = max(masAncha, MedidorDePalabra.anchoA100(linea)) }
        let puntos: CGFloat = ReglasPalabra.puntos(
            anchoA100: masAncha, anchoDisponible: ancho, altoDisponible: alto, renglones: lineas.count
        )
        let columna = VStack(spacing: 0) {
            Spacer(minLength: 0)
            contenido(a, col, lineas: lineas, puntos: puntos)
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
                    contenido(a, col, lineas: lineas, puntos: puntos)
                        .padding(.vertical, Esp.m)
                        .frame(maxWidth: .infinity)
                }
                .scrollBounceBehavior(.basedOnSize)
                .scrollIndicators(.visible)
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
            PalabraDeVeredictoV2(lineas: lineas, puntos: puntos, color: col.letra)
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

    private func contenido(_ a: AspectoVeredicto, _ col: BtVeredictoColor, lineas: [String], puntos: CGFloat) -> some View {
        VStack(spacing: Esp.s) {
            // Con el teléfono acostado no sobra altura: el ícono se omite (la palabra y el color ya lo dicen).
            if altoClase != .compact {
                iconoDelVeredicto(a, col, puntos: puntos)
            }
            PalabraDeVeredictoV2(lineas: lineas, puntos: puntos, color: col.letra)
            textosDeApoyo(a, col)
        }
        .frame(maxWidth: .infinity)
    }

    /// El pase lleva una palomita en un círculo del color de la letra (negro sobre verde); lo demás, su ícono de siempre.
    @ViewBuilder
    private func iconoDelVeredicto(_ a: AspectoVeredicto, _ col: BtVeredictoColor, puntos: CGFloat) -> some View {
        if a.familia == .pase {
            let lado: CGFloat = min(88, max(56, puntos * 0.55))
            Image(systemName: "checkmark")
                .font(.system(size: lado * 0.5, weight: .heavy))
                .foregroundStyle(col.fondo)
                .frame(width: lado, height: lado)
                .background(col.letra, in: Circle())
                .accessibilityHidden(true)
        } else {
            Image(systemName: a.icono)
                .font(.system(size: min(72, max(40, puntos * 0.45)), weight: .bold))
                .foregroundStyle(col.letra)
                .accessibilityHidden(true)
        }
    }

    private func tamanoDelDetalle(_ familia: FamiliaVeredicto) -> CGFloat {
        switch familia {
        case .pideId: return 32
        case .rechazo, .repite: return 28
        case .pase: return 22
        }
    }

    /// «Sección · Fila · Asiento» en columnas (etiqueta chica, valor grande) si caben en el ancho; si no (letra enorme, una sección con
    /// nombre largo), en renglones como siempre. Los dos dicen exactamente lo que dijo el servidor.
    @ViewBuilder
    private func lugar(_ a: AspectoVeredicto, _ col: BtVeredictoColor) -> some View {
        let columnas: [ColumnaDeLugar] = ConstructorDeAspecto.columnasDeLugar(seccion: a.seccion, filaYAsiento: a.filaYAsiento)
        if columnas.count >= 2 && columnas.count <= 3 {
            ViewThatFits(in: .horizontal) {
                HStack(alignment: .top, spacing: Esp.l) {
                    ForEach(columnas) { (c: ColumnaDeLugar) in
                        columnaDeLugar(c, col)
                    }
                }
                lugarEnRenglones(a, col)
            }
        } else {
            lugarEnRenglones(a, col)
        }
    }

    private func columnaDeLugar(_ c: ColumnaDeLugar, _ col: BtVeredictoColor) -> some View {
        VStack(spacing: 2) {
            if let etiqueta = c.etiqueta {
                Text(etiqueta)
                    .font(letraV2(16, .semibold))
                    .foregroundStyle(col.letra)
                    .lineLimit(1)
                    .fixedSize(horizontal: true, vertical: false)
            }
            Text(c.valor)
                .font(letraV2(36, .bold))
                .foregroundStyle(col.letra)
                .lineLimit(1)
                .fixedSize(horizontal: true, vertical: false)
        }
    }

    @ViewBuilder
    private func lugarEnRenglones(_ a: AspectoVeredicto, _ col: BtVeredictoColor) -> some View {
        if let seccion = a.seccion {
            Text(seccion)
                .font(letraV2(32, .semibold))
                .foregroundStyle(col.letra)
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
        }
        if let fila = a.filaYAsiento {
            Text(fila)
                .font(letraV2(24, .semibold))
                .foregroundStyle(col.letra)
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
        }
    }

    /// Todo lo que va debajo de la palabra (con aire a los lados: la palabra sí llega al 88 % del ancho).
    private func textosDeApoyo(_ a: AspectoVeredicto, _ col: BtVeredictoColor) -> some View {
        VStack(spacing: Esp.s) {
            if let chip = a.chip {
                ChipDeVeredictoV2(texto: chip, color: col.letra)
            }
            if let cuando = a.cuando {
                Text(cuando)
                    .font(letraV2(32, .bold))
                    .foregroundStyle(col.letra)
                    .multilineTextAlignment(.center)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.top, Esp.s)
                    .accessibilityIdentifier("puerta.veredicto.cuando")
            }
            if let puerta = a.puertaDeLaPrimera {
                Text("Por " + puerta)
                    .font(letraV2(24, .bold))
                    .foregroundStyle(col.letra)
                    .multilineTextAlignment(.center)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier("puerta.veredicto.puerta")
            }
            if let nombre = a.nombre {
                // Pantalla 12: el nombre en mayúsculas y letra angosta, como la palabra grande; con dos renglones si es larguísimo.
                Text(nombre)
                    .font(Tipografia.fijo(44, .heavy, condensada: true))
                    .textCase(.uppercase)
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
                    .font(letraV2(20, .bold))
                    .foregroundStyle(col.letra)
                    .padding(.horizontal, 14)
                    .padding(.vertical, 6)
                    .background(col.letra.opacity(0.16), in: Capsule())
                    .multilineTextAlignment(.center)
                    .fixedSize(horizontal: false, vertical: true)
            }
            if let detalle = a.detalle {
                Text(detalle)
                    // Lo que se lee a un metro: la orden de PIDE ID (32), el motivo de un rechazo o aviso (28). En un pase el detalle
                    // es de apoyo (22). Antes todo iba a 20 pt en una pantalla con media altura vacía (capturas iPhone, ronda 1).
                    .font(letraV2(tamanoDelDetalle(a.familia), a.familia == .pase ? .semibold : .bold))
                    .foregroundStyle(col.letra)
                    .multilineTextAlignment(.center)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.top, Esp.s)
            }
            if let consejo = a.consejo {
                Text(consejo)
                    .font(letraV2(a.familia == .pideId ? 20 : 24, .regular))
                    .foregroundStyle(col.letra)
                    .multilineTextAlignment(.center)
                    .fixedSize(horizontal: false, vertical: true)
            }
            if let codigo = a.codigo {
                Text(codigo)
                    .font(letraV2(18, .semibold))
                    .foregroundStyle(col.letra.opacity(0.9))
                    .multilineTextAlignment(.center)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.top, 2)
            }
        }
        .padding(.horizontal, Esp.l)
        .frame(maxWidth: .infinity)
    }
}

/// Letra de la hoja: crece con el sistema (acotada arriba por `dynamicTypeSize`).
private func letraV2(_ puntos: CGFloat, _ peso: Font.Weight = .regular) -> Font {
    .custom(Tipografia.nombreTexto(peso), size: puntos, relativeTo: .body)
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

/// La palabra grande: su tamaño ya viene medido para el ancho de la pantalla y NO crece con la letra del sistema (ya es
/// enorme). Un titular largo va en dos renglones, cada uno en una sola línea.
@MainActor
private struct PalabraDeVeredictoV2: View {
    let lineas: [String]
    let puntos: CGFloat
    let color: Color

    var body: some View {
        VStack(spacing: -(puntos * 0.12)) {
            ForEach(lineas.indices, id: \.self) { (i: Int) in
                Text(lineas[i])
                    .font(Tipografia.fijo(puntos, .heavy, condensada: true))
                    .foregroundStyle(color)
                    .lineLimit(1)
                    .minimumScaleFactor(0.4)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .multilineTextAlignment(.center)
        .frame(maxWidth: .infinity)
        .accessibilityAddTraits(.isHeader)
    }
}

/// «SIN SEÑAL» y parecidos: un dato corto debajo de la palabra, nunca la palabra gigante.
@MainActor
private struct ChipDeVeredictoV2: View {
    let texto: String
    let color: Color

    var body: some View {
        Text(texto)
            .font(letraV2(16, .bold))
            .foregroundStyle(color)
            .multilineTextAlignment(.center)
            .fixedSize(horizontal: false, vertical: true)
            .padding(.horizontal, 14)
            .padding(.vertical, 6)
            .overlay(Capsule().stroke(color.opacity(0.75), lineWidth: 2))
            .accessibilityIdentifier("puerta.veredicto.chip")
    }
}

/// La franja negra de arriba, de UNA línea: «REVISA: Credencial INAPAM vigente». Se extiende bajo la barra de estado.
@MainActor
private struct FranjaDeVeredicto: View {
    let texto: String

    var body: some View {
        Text(texto)
            .font(letraV2(18, .bold))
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

/// El botón grande de abajo (64 pt): hace lo mismo que tocar la pantalla. Va con los colores invertidos del veredicto.
@MainActor
private struct BotonDeVeredicto: View {
    let texto: String
    let colores: BtVeredictoColor

    var body: some View {
        Text(texto)
            .font(letraV2(20, .bold))
            .foregroundStyle(colores.fondo)
            .multilineTextAlignment(.center)
            .fixedSize(horizontal: false, vertical: true)
            // Aire propio: con letra grande el texto pasa a dos renglones y no debe tocar el borde del botón.
            .padding(.horizontal, Esp.m)
            .padding(.vertical, Esp.s)
            .frame(maxWidth: .infinity, minHeight: 64)
            .background(colores.letra, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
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
