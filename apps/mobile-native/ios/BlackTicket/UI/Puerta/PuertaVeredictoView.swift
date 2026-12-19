import SwiftUI

/// El veredicto de un escaneo, en una hoja alta que sube desde abajo: verde grande «PASE» con el ocupante y su
/// lugar, ámbar con un aviso (o con un pase sin señal que no se pudo comprobar) o roja con el motivo en español. Un toque
/// la cierra, siempre («Toca para cerrar» en todos). Un pase limpio se cierra solo a los 1.5 s (4 s si trae algo que la
/// puerta debe revisar o se validó sin poder comprobar el código); UN RECHAZO Y UN AVISO NO SE CIERRAN SOLOS: se quedan
/// hasta tocarlos, para que nadie los pierda con la fila delante (capataz, ronda 1, hallazgo 14; ronda 2, PU-16). Arriba
/// lleva el modo con que se escaneó («ENTRADA» / «SALIDA», PU-01). No depende solo del color: lleva ícono y palabra, y el
/// ícono sale también con la hoja baja del teléfono acostado (PU-19).
///
/// Dos órdenes que NO se parecen (PU6-03): «REPITE EL ESCANEO» (aviso sin señal: café, wifi tachado; el pase NO se registró)
/// y «PASA SIN CONFIRMAR» (el pase sí se dejó pasar sin poder comprobar el código: verde oliva, candado y borde de rayas).
/// «SIN SEÑAL» es solo un chip debajo. Un pase con el código comprobado y sin señal sigue verde.
///
/// Tamaños (`ReglasVeredicto.medidas`): la palabra se mide con el ancho y el alto reales de la hoja y no crece con la
/// letra del teléfono (ya es enorme); el resto crece con la letra del sistema hasta 1.3 veces. En tableta, con el teléfono
/// acostado o con letra grande la hoja cubre TODA la pantalla (`HojaVeredicto`, PU6-08/PU4-11). Si el contenido no cabe, primero
/// se aprieta (`VeredictoApretado`, dos niveles, PU7-01) y solo si ni así cabe se desplaza, con aire abajo y un desvanecido;
/// «Toca para cerrar» va fijo debajo del desplazamiento. De pie y con letra normal deja libre el resto de arriba para que
/// la cámara siga viéndose y un código DISTINTO pueda leerse sin esperar.
@MainActor
struct VeredictoPuertaView: View {
    let veredicto: VeredictoPuerta
    let alCerrar: () -> Void
    @Environment(\.dynamicTypeSize) var tamanoDeLetra
    @Environment(\.accessibilityVoiceOverEnabled) var voiceOverActivo
    @Environment(\.accessibilityReduceMotion) var reducirMovimiento

    /// Cuánto tarda en cerrarse solo: un PASE sí; rechazo y aviso esperan el toque. Con VoiceOver o «reducir movimiento»
    /// ninguno se cierra solo (PU3-05).
    private var segundosParaCerrar: Double? {
        #if DEBUG
        // Solo en la versión de pruebas: `-BT_VEREDICTO_FIJO 1` deja el veredicto en pantalla hasta que se toca, para que la
        // captura del capataz alcance a verlo.
        if UserDefaults.standard.bool(forKey: "BT_VEREDICTO_FIJO") { return nil }
        #endif
        return CierreDeVeredicto.segundos(
            base: veredicto.segundosVisible, voiceOverActivo: voiceOverActivo, reducirMovimiento: reducirMovimiento
        )
    }

    /// El fondo. Un PASE que no se pudo comprobar (ámbar) NO usa el café del aviso «REPITE EL ESCANEO» ni el verde pleno de
    /// «PASE»: es un verde oliva con candado y borde de rayas (PU6-03), para que las dos órdenes opuestas no se confundan.
    private var color: Color {
        switch veredicto.tono {
        case .verde: return ColoresPuerta.fondoPase
        case .ambar:
            if veredicto.presentacionDePase != nil { return ColoresPuerta.fondoSinConfirmar }
            return ColoresPuerta.fondoAviso
        case .rojo: return ColoresPuerta.fondoRechazo
        }
    }

    /// ¿Es el pase que se dejó pasar sin poder confirmarlo? Lleva borde de rayas.
    private var esSinConfirmar: Bool {
        veredicto.tono == .ambar && veredicto.presentacionDePase != nil
    }

    var body: some View {
        GeometryReader { (geo: GeometryProxy) in
            let apaisado = geo.size.width > geo.size.height
            let tableta = ReglasVeredicto.esTableta(ancho: geo.size.width, alto: geo.size.height)
            // Teléfono acostado (PU-05): la hoja cubre el visor y deja libre la columna de controles de la derecha.
            let sobreElVisor = apaisado && !tableta
            let margenIzquierdo: CGFloat = sobreElVisor ? margenDeVentana(\.left) : 0
            // La columna de controles también se retira de la muesca/borde de la derecha: sin restarlo, la hoja le comía
            // ese margen a la columna y le cortaba la función y el aforo.
            let margenDerecho: CGFloat = sobreElVisor ? margenDeVentana(\.right) : 0
            let anchoHoja: CGFloat = sobreElVisor
                ? ReglasVeredicto.anchoHojaApaisada(
                    total: geo.size.width - margenDerecho, columnaLateral: MedidasPuerta.columnaLateral)
                : geo.size.width
            let escala = Adaptable.escalaDeLetra(tamanoDeLetra)
            // PU6-08 / PU4-11: en tableta, con el teléfono acostado o con letra grande la hoja cubre TODA la pantalla: una hoja
            // parcial dejaba asomar cortados el chip «Función de hoy», los contadores y «Perfil».
            let completa = HojaVeredicto.cubreTodo(apaisado: apaisado, escalaDeLetra: escala, tableta: tableta)
            let margenArriba: CGFloat = completa ? margenDeVentana(\.top) : 0
            let margenAbajo: CGFloat = margenDeVentana(\.bottom)
            let fraccion = HojaVeredicto.fraccion(
                apaisado: apaisado, escalaDeLetra: escala, tableta: tableta, conAviso: traeCajaDeTexto
            )
            let altoHoja = geo.size.height * fraccion
            let altoUtil = HojaVeredicto.altoUtil(
                altoHoja: altoHoja, margenArriba: margenArriba, margenAbajo: margenAbajo
            )
            // En tableta la palabra se mide con el titular completo: «SIN SEÑAL» y «YA ENTRÓ» van en UNA línea (PU-15).
            let palabra = tableta
                ? PalabraDeVeredicto.titular(veredicto: veredicto)
                : PalabraDeVeredicto.masLarga(veredicto: veredicto)
            let medidas = ReglasVeredicto.medidas(ancho: anchoHoja - margenIzquierdo, alto: altoUtil, palabra: palabra)
            VStack(spacing: 0) {
                Spacer(minLength: 0)
                HStack(spacing: 0) {
                    tarjeta(
                        medidas: medidas, altoHoja: altoHoja, altoUtil: altoUtil, margenIzquierdo: margenIzquierdo,
                        margenArriba: margenArriba, margenAbajo: margenAbajo, completa: completa
                    )
                    .frame(width: sobreElVisor ? anchoHoja : nil, height: altoHoja)
                    if sobreElVisor { Spacer(minLength: 0) }
                }
            }
            .frame(maxWidth: .infinity)
        }
        .ignoresSafeArea()
    }

    /// ¿El veredicto trae una caja de texto además de la palabra y el titular? (nota del boleto, explicación sin señal,
    /// consejo del rechazo, aviso): pide más alto de hoja.
    private var traeCajaDeTexto: Bool {
        switch veredicto.resultado {
        case .pase(_, let boleto):
            return !(boleto.nota ?? "").isEmpty || veredicto.presentacionDePase?.explicacion != nil
        case .rechazo(let rechazo):
            return rechazo.consejo != nil
        case .aviso:
            return true
        }
    }

    /// Lo que la muesca, la isla o el borde le quitan a un lado con el teléfono acostado.
    private func margenDeVentana(_ lado: KeyPath<UIEdgeInsets, CGFloat>) -> CGFloat {
        let escenas: [UIWindowScene] = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        let ventana: UIWindow? = escenas.flatMap { $0.windows }.first(where: { $0.isKeyWindow })
        return ventana?.safeAreaInsets[keyPath: lado] ?? 0
    }

    private func tarjeta(
        medidas: MedidasVeredicto,
        altoHoja: CGFloat,
        altoUtil: CGFloat,
        margenIzquierdo: CGFloat,
        margenArriba: CGFloat,
        margenAbajo: CGFloat,
        completa: Bool
    ) -> some View {
        // «Toca para cerrar» va FIJO debajo del desplazamiento (PU6-04): con letra enorme el contenido se desplaza y la pista
        // nunca queda fuera de la pantalla. Lo que queda para el contenido es el alto útil menos esa franja.
        let altoDePista: CGFloat = medidas.compacta ? 44 : 60
        let altoDelContenido: CGFloat = max(altoUtil - altoDePista, 120)
        return VStack(spacing: 0) {
            areaDelContenido(
                medidas: medidas,
                conIcono: HojaVeredicto.iconoArriba(altoUtil: altoUtil),
                altoMinimo: altoDelContenido + margenArriba,
                margenIzquierdo: margenIzquierdo,
                margenArriba: margenArriba
            )
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            // Se cierra con un toque en cualquier parte; el pase además se cierra solo y lo dice.
            // PU3-05: blanco pleno (el 92 % daba 6.7:1 sobre el café del aviso); ahora 7.6:1 o más sobre los fondos.
            Text(CierreDeVeredicto.pista(cierraSolo: segundosParaCerrar != nil))
                .font(Tipografia.texto(.subtitulo, .semibold))
                .foregroundStyle(Color.white)
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, minHeight: altoDePista - 16)
                .padding(.top, 6)
                .padding(.bottom, 10 + margenAbajo)
                .accessibilityIdentifier("puerta.veredicto.pista")
        }
        .background {
            UnevenRoundedRectangle(
                topLeadingRadius: completa ? 0 : 32, bottomLeadingRadius: 0,
                bottomTrailingRadius: 0, topTrailingRadius: completa ? 0 : 32,
                style: .continuous
            )
            .fill(color)
            .ignoresSafeArea(edges: .bottom)
        }
        .overlay {
            // El pase sin confirmar lleva un borde de rayas blancas: además del color, la forma lo distingue (PU6-03).
            if esSinConfirmar {
                Rectangle()
                    .strokeBorder(Color.white.opacity(0.9), style: StrokeStyle(lineWidth: 5, dash: [16, 10]))
                    .allowsHitTesting(false)
                    .accessibilityHidden(true)
            }
        }
        .contentShape(Rectangle())
        .onTapGesture { alCerrar() }
        .letraAcotada()
        .task(id: veredicto.id) {
            guard let segundos = segundosParaCerrar else { return }
            try? await Task.sleep(nanoseconds: UInt64(segundos * 1_000_000_000))
            if !Task.isCancelled { alCerrar() }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(etiquetaDeVoz)
        .accessibilityHint("Toca dos veces para cerrar")
        .accessibilityIdentifier("puerta.veredicto")
        .accessibilityAddTraits(.isButton)
        .accessibilityAction { alCerrar() }
    }

    /// El contenido de la hoja (PU7-01). Primero se intenta con las medidas de siempre; si no cabe, se APRIETA (nivel 1: todo al
    /// 85 %; nivel 2: al 70 % y con la letra del sistema acotada a `xLarge`); solo si ni así cabe se desplaza. Antes se
    /// desplazaba de inmediato y la caja de abajo («Pasa según la lista del teléfono…», «Sin señal: se revisó…») quedaba
    /// cortada a media línea o plana por abajo en cuanto la letra era grande o el teléfono iba acostado. Los pisos de
    /// `VeredictoApretado` mantienen toda letra en 16 pt o más.
    private func areaDelContenido(
        medidas: MedidasVeredicto,
        conIcono: Bool,
        altoMinimo: CGFloat,
        margenIzquierdo: CGFloat,
        margenArriba: CGFloat
    ) -> some View {
        let nivel1: MedidasVeredicto = VeredictoApretado.medidas(medidas, nivel: 1)
        let nivel2: MedidasVeredicto = VeredictoApretado.medidas(medidas, nivel: 2)
        let tope2: DynamicTypeSize = VeredictoApretado.topeDeLetra(nivel: 2)
        return ViewThatFits(in: .vertical) {
            cuerpo(medidas: medidas, conIcono: conIcono, margenIzquierdo: margenIzquierdo, margenArriba: margenArriba)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            cuerpo(medidas: nivel1, conIcono: conIcono, margenIzquierdo: margenIzquierdo, margenArriba: margenArriba)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            cuerpo(medidas: nivel2, conIcono: conIcono, margenIzquierdo: margenIzquierdo, margenArriba: margenArriba)
                .dynamicTypeSize(...tope2)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            // Último recurso: se desplaza, con aire abajo y un desvanecido que avisa que hay más (no se corta a media frase).
            ScrollView {
                cuerpo(medidas: nivel2, conIcono: conIcono, margenIzquierdo: margenIzquierdo, margenArriba: margenArriba)
                    .dynamicTypeSize(...tope2)
                    .padding(.bottom, VeredictoApretado.aireAbajoConScroll)
                    .frame(maxWidth: .infinity, minHeight: altoMinimo)
            }
            .scrollBounceBehavior(.basedOnSize)
            .scrollIndicators(.visible)
            .overlay(alignment: .bottom) {
                LinearGradient(
                    colors: [color.opacity(0), color],
                    startPoint: .top,
                    endPoint: .bottom
                )
                .frame(height: VeredictoApretado.altoDelDesvanecido)
                .allowsHitTesting(false)
                .accessibilityHidden(true)
            }
        }
    }

    /// El modo, la palabra y el resto, centrados, con el aire de la hoja. Sin altura propia: crece con lo que lleva.
    private func cuerpo(
        medidas: MedidasVeredicto,
        conIcono: Bool,
        margenIzquierdo: CGFloat,
        margenArriba: CGFloat
    ) -> some View {
        VStack(spacing: 0) {
            Spacer(minLength: 0)
            VStack(spacing: 0) {
                if let modo = veredicto.modoMostrado {
                    ModoEnVeredicto(modo: modo, compacta: medidas.compacta)
                }
                contenido(medidas: medidas, conIcono: conIcono)
            }
            // PU7-01 (7c): lo que no pide un tope propio (el modo y el chip sí, de un renglón) no hereda uno del entorno.
            .lineLimit(nil)
            .frame(maxWidth: medidas.anchoTexto)
            Spacer(minLength: 0)
        }
        .padding(.leading, 24 + margenIzquierdo)
        .padding(.trailing, 24)
        .padding(.top, margenArriba + (medidas.compacta ? 12 : 20))
        .padding(.bottom, medidas.compacta ? 6 : 10)
    }

    /// Lo que lee VoiceOver: el modo con que se escaneó y luego el resultado.
    private var etiquetaDeVoz: String {
        guard let modo = veredicto.modoMostrado else { return veredicto.textoParaVoz }
        return "\(modo.etiqueta). " + veredicto.textoParaVoz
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
        // En UNA línea cuando cabe (tableta); si no, baja de renglón palabra por palabra.
        ViewThatFits(in: .horizontal) {
            Text(texto)
                .font(Tipografia.fijo(puntos, .heavy, condensada: true))
                .lineLimit(1)
            Text(texto)
                .font(Tipografia.fijo(puntos, .heavy, condensada: true))
                .lineLimit(3)
                .minimumScaleFactor(0.5)
                // PU7-01 (7c): nunca se comprime a menos renglones de los que necesita; si no cabe, se achica la palabra.
                .fixedSize(horizontal: false, vertical: true)
        }
        .foregroundStyle(Color.white)
        .multilineTextAlignment(.center)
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

/// Ícono + palabra grande. Con la hoja alta el ícono va arriba; con la hoja baja (teléfono acostado) va a la izquierda de
/// la palabra y más chico: el segundo canal para quien no distingue colores nunca falta (PU-19).
@MainActor
private struct CabezaDeVeredicto: View {
    let icono: String
    let palabra: String
    let puntos: CGFloat
    let conIcono: Bool

    var body: some View {
        if conIcono {
            VStack(spacing: 0) {
                IconoDeVeredicto(nombre: icono)
                PalabraGrandeView(texto: palabra, puntos: puntos)
            }
        } else {
            HStack(spacing: 12) {
                IconoDeVeredicto(nombre: icono, puntos: min(56, max(32, puntos * 0.6)))
                PalabraGrandeView(texto: palabra, puntos: puntos)
            }
        }
    }
}

/// El modo con que se escaneó, arriba del veredicto: «ENTRADA» o «SALIDA», con palabra e ícono (PU-01).
@MainActor
private struct ModoEnVeredicto: View {
    let modo: ModoPuerta
    var compacta = false

    var body: some View {
        HStack(spacing: 8) {
            Image(systemName: modo.iconoDeModo)
                .font(.system(size: 18, weight: .bold))
                .accessibilityHidden(true)
            Text(modo.palabraGrande)
                .font(letra(18, .bold))
                .lineLimit(1)
        }
        .foregroundStyle(Color.white)
        .padding(.horizontal, 14)
        .padding(.vertical, 6)
        .background(Color.black.opacity(0.32), in: Capsule())
        .overlay(Capsule().stroke(Color.white.opacity(0.6), lineWidth: 1.5))
        .padding(.bottom, compacta ? 6 : 10)
        .accessibilityHidden(true)
        .accessibilityIdentifier("puerta.veredicto.modo")
    }
}

/// «Sección Cielo 301 · Fila C · Asiento 14» sin «·» ni letras sueltas al final del renglón (PU-18): en una línea si
/// cabe; si no, un dato por renglón. Cada dato lleva su valor pegado a su nombre («Fila C» no se parte).
@MainActor
private struct LugarDeBoletoView: View {
    let lugar: String
    let puntos: CGFloat

    private var partes: [String] { ReglasPuerta.partesDeLugar(lugar) }

    var body: some View {
        ViewThatFits(in: .horizontal) {
            Text(partes.joined(separator: " · "))
                .font(letra(puntos))
                .lineLimit(1)
            // Dos renglones antes que tres: la sección arriba y «Fila C · Asiento 14» abajo (cada dato con su nombre).
            if partes.count > 2 {
                VStack(spacing: 2) {
                    Text(partes[0]).font(letra(puntos))
                    Text(partes.dropFirst().joined(separator: " · ")).font(letra(puntos)).lineLimit(1)
                }
            }
            // Último recurso: un dato por renglón y, si uno solo no cabe, baja de renglón sin comprimirse (PU7-01, 7c).
            VStack(spacing: 2) {
                ForEach(partes, id: \.self) { (parte: String) in
                    Text(parte)
                        .font(letra(puntos))
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
        }
        .multilineTextAlignment(.center)
        .foregroundStyle(Color.white)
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

/// «SIN SEÑAL» como dato chico del veredicto (cápsula con borde blanco), nunca como la palabra gigante.
@MainActor
private struct ChipDeVeredicto: View {
    let texto: String
    var icono: String? = nil

    var body: some View {
        HStack(spacing: 8) {
            if let icono {
                Image(systemName: icono)
                    .font(.system(size: 18, weight: .bold))
                    .accessibilityHidden(true)
            }
            Text(texto)
                .font(letra(18, .bold))
                .lineLimit(1)
        }
        .foregroundStyle(Color.white)
        .padding(.horizontal, 14)
        .padding(.vertical, 6)
        .background(Color.black.opacity(0.32), in: Capsule())
        .overlay(Capsule().stroke(Color.white.opacity(0.6), lineWidth: 1.5))
        .accessibilityIdentifier("puerta.veredicto.chip")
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
    /// La letra con que de verdad se dibuja la hoja (ya acotada por la hoja y por el nivel de apretado).
    @Environment(\.dynamicTypeSize) var tamanoDeLetra

    private var nombre: String {
        if let titular = boleto.titular, !titular.isEmpty { return titular }
        return sinRed ? "Sin datos del titular" : "Sin nombre en el boleto"
    }

    /// Renglones del nombre, del tipo de boleto y de la función: con letra normal los de siempre; con letra grande, sin tope
    /// (PU7-01, 7c): el nombre de quien está en la puerta nunca se corta con «…».
    private func renglones(_ normal: Int) -> Int? {
        TextosDelVeredictoR9.renglones(conLetraNormal: normal, escalaDeLetra: Adaptable.escalaDeLetra(tamanoDeLetra))
    }

    var body: some View {
        VStack(spacing: 0) {
            // PU6-03: sin poder comprobar el código el titular es «PASA SIN CONFIRMAR» (con candado) y «SIN SEÑAL» va debajo como
            // chip; «REPITE EL ESCANEO» es otro veredicto, con otro color y otro ícono.
            let cabecera: CabeceraDePase = presentacion.cabecera
            CabezaDeVeredicto(
                icono: presentacion.tono == .ambar ? SinSenalPuerta.iconoSinConfirmar : "checkmark.circle.fill",
                palabra: cabecera.palabra,
                puntos: m.palabra,
                conIcono: conIcono
            )
            if let sub = cabecera.segunda {
                ChipDeVeredicto(texto: sub, icono: nil)
                    .padding(.top, 6)
            }
            // Lo que hay que revisar va justo debajo de la palabra: es lo que cambia lo que hace la persona de la puerta.
            if let nota = boleto.nota, !nota.isEmpty {
                CajaDeVeredicto(opacidad: 0.32, radio: 16, relleno: m.compacta ? 8 : 14) {
                    VStack(spacing: m.compacta ? 2 : 4) {
                        Text("Revisa antes de dejar pasar")
                            .font(letra(16))
                            .fixedSize(horizontal: false, vertical: true)
                        Text(nota)
                            .font(letra(m.detalle * 0.95, .bold))
                            .multilineTextAlignment(.center)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    .foregroundStyle(Color.white)
                }
                .padding(.top, m.compacta ? 8 : 12)
            }
            Text(nombre)
                .font(letra(m.titular, .bold))
                .foregroundStyle(Color.white)
                .multilineTextAlignment(.center)
                .lineLimit(renglones(2))
                .fixedSize(horizontal: false, vertical: true)
                .padding(.top, m.compacta ? 6 : 10)
            if !sinRed {
                VStack(spacing: 2) {
                    LugarDeBoletoView(lugar: boleto.lugar, puntos: m.detalle * 1.05)
                    if let tipo = boleto.tipo {
                        Text(tipo)
                            .font(letra(m.detalle * 0.9))
                            .multilineTextAlignment(.center)
                            .lineLimit(renglones(2))
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    if let funcion = boleto.funcion {
                        Text(funcion)
                            .font(letra(17))
                            .multilineTextAlignment(.center)
                            .lineLimit(renglones(1))
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
                .foregroundStyle(Color.white)
                .padding(.top, m.compacta ? 4 : 6)
            } else {
                let codigo = ReglasPuerta.codigoLegible(boleto.codigo)
                Text(codigo.isEmpty ? "Boleto" : "Boleto \(codigo)")
                    .font(letra(m.detalle * 0.9))
                    .foregroundStyle(Color.white)
                    .multilineTextAlignment(.center)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.top, 6)
            }
            // Sin señal: qué se hizo y qué sigue, con palabras de la puerta (sin «firma del QR»).
            if let explicacion = presentacion.explicacion {
                CajaDeVeredicto {
                    Text(PuertaFormatos.delAparato(PuertaFormatos.unificarHoras(explicacion), aparato: TextosSalida.aparatoActual()))
                        .font(letra(max(m.detalle * 0.85, 17), .semibold))
                        .foregroundStyle(Color.white)
                        .multilineTextAlignment(.center)
                        .fixedSize(horizontal: false, vertical: true)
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
            CabezaDeVeredicto(icono: "xmark.octagon.fill", palabra: rechazo.titulo, puntos: m.palabra, conIcono: conIcono)
            // PU7-01 (7c): todo texto de aquí baja de renglón y NUNCA se comprime a menos renglones de los que pide (sin «…»).
            Text(PuertaFormatos.unificarHoras(rechazo.detalle))
                .font(letra(m.titular * 0.9, .bold))
                .foregroundStyle(Color.white)
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.top, 10)
            if let consejo = rechazo.consejo {
                Text(PuertaFormatos.unificarHoras(consejo))
                    .font(letra(max(m.detalle * 0.85, 17)))
                    .foregroundStyle(Color.white)
                    .multilineTextAlignment(.center)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.top, 10)
            }
            if let codigo = rechazo.codigoBoleto, !ReglasPuerta.codigoLegible(codigo).isEmpty {
                Text("Boleto \(ReglasPuerta.codigoLegible(codigo))")
                    .font(letra(17))
                    .foregroundStyle(Color.white)
                    .multilineTextAlignment(.center)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.top, 8)
            }
            if rechazo.sinRed {
                CajaDeVeredicto(relleno: 10) {
                    Text(PuertaFormatos.delAparato("Sin señal: se revisó con la lista del teléfono.", aparato: TextosSalida.aparatoActual()))
                        .font(letra(17))
                        .foregroundStyle(Color.white)
                        .multilineTextAlignment(.center)
                        .fixedSize(horizontal: false, vertical: true)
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
        aviso.tipo == .sinSenal ? SinSenalPuerta.iconoRepite : "exclamationmark.triangle.fill"
    }

    var body: some View {
        // PU6-03: sin señal el titular es la ORDEN («REPITE EL ESCANEO») y «SIN SEÑAL» un chip chico; los demás avisos conservan
        // su titular y llevan la orden en una caja.
        let cabecera: CabeceraDeAviso = SinSenalPuerta.cabecera(de: aviso)
        VStack(spacing: 0) {
            CabezaDeVeredicto(icono: icono, palabra: cabecera.palabra, puntos: m.palabra, conIcono: conIcono)
            if let chip = cabecera.chip {
                ChipDeVeredicto(texto: chip, icono: nil).padding(.top, 6)
            }
            if let accion = cabecera.accion {
                CajaDeVeredicto(opacidad: 0.32, radio: 16) {
                    Text(accion)
                        .font(letra(m.titular, .bold))
                        .foregroundStyle(Color.white)
                        .multilineTextAlignment(.center)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .padding(.top, 12)
            }
            Text(PuertaFormatos.unificarHoras(aviso.detalle))
                .font(letra(m.detalle * 0.95, .semibold))
                .foregroundStyle(Color.white)
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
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
