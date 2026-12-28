import SwiftUI
import UIKit

// Piezas nuevas de la Puerta v2: elegir mi puerta (P1), lector externo (P2), código a mano (P3), el aviso para deshacer una
// entrada (P4) y los botones de ayuda de la cámara (P5).

// MARK: Tema de la puerta (Noche y Marfil)

/// La Puerta v2 se ve en Noche (la marca) y, si quien la usa lo elige, en Marfil: las mismas pieles del comprador. Sin elegir,
/// Noche: el portero trabaja de noche. `RootView` pone la piel azul de siempre; esta capa la cambia solo para la puerta
/// (la raíz de la app no se toca).
extension View {
    /// Lo que va sobre vidrio oscuro encima de la cámara (barra de la función, selector de modo) se lee siempre con la piel Noche:
    /// con Marfil la tinta es oscura y quedaba negra sobre el vidrio negro.
    func pielSobreCamara() -> some View {
        modifier(PielSobreCamaraModificador())
    }
}

/// La piel Noche solo cuando de verdad hay cámara debajo (`puertaSobreImagen`); sin cámara la pieza se queda con la piel de la pantalla.
private struct PielSobreCamaraModificador: ViewModifier {
    @Environment(\.puertaSobreImagen) private var sobreImagen

    func body(content: Content) -> some View {
        if sobreImagen {
            content
                .environment(\.piel, Pieles.de(.comprador, oscuro: true))
                .environment(\.colorScheme, ColorScheme.dark)
        } else {
            content
        }
    }
}

struct PielDePuertaModificador: ViewModifier {
    @Environment(\.colorScheme) private var esquemaDelSistema
    /// Lo que pide el veredicto mientras cubre la pantalla (letra negra del reloj sobre verde y ámbar, blanca sobre rojo).
    @State private var esquemaDelVeredicto: ColorScheme?

    func body(content: Content) -> some View {
        let apariencia: Apariencia = Apariencia.compartida
        let modo: ModoApariencia = apariencia.eligio ? apariencia.modo : ModoApariencia.oscuro
        let oscuro: Bool = modo.resolverOscuro(sistemaOscuro: esquemaDelSistema == .dark)
        let piel: Piel = Pieles.de(.comprador, oscuro: oscuro)
        let propio: ColorScheme = oscuro ? ColorScheme.dark : ColorScheme.light
        // Con «Automática» el tema se lee del sistema: cambiarlo aquí movería también la piel, así que se queda como está.
        let esquema: ColorScheme = modo == .automatico ? propio : (esquemaDelVeredicto ?? propio)
        return content
            .environment(\.piel, piel)
            .tint(piel.acento)
            .onPreferenceChange(EsquemaDeVeredicto.self) { (nuevo: ColorScheme?) in
                Task { @MainActor in esquemaDelVeredicto = nuevo }
            }
            .preferredColorScheme(esquema)
    }
}

/// El esquema que pide el veredicto a pantalla completa para que el reloj y la señal se lean sobre su color.
struct EsquemaDeVeredicto: PreferenceKey {
    static let defaultValue: ColorScheme? = nil
    static func reduce(value: inout ColorScheme?, nextValue: () -> ColorScheme?) {
        value = value ?? nextValue()
    }
}

extension View {
    /// La piel de la Puerta v2: Noche por omisión, Marfil si se eligió.
    func conPielDePuerta() -> some View {
        modifier(PielDePuertaModificador())
    }
}

// MARK: Mi puerta (P1)

/// El chip de «mi puerta» de Escanear: dice cuál es («Puerta Norte») o pide elegirla («Elige tu puerta»). Un toque abre la hoja.
@MainActor
struct ChipMiPuertaView: View {
    let modelo: PuertaModelo
    @Environment(\.piel) var piel
    @Environment(\.puertaSobreImagen) private var sobreImagen

    var body: some View {
        if let texto = modelo.textoDeMiPuerta {
            let pide: Bool = modelo.pideElegirPuerta
            let c: V4Colores = sobreImagen ? V4Paleta.noche : piel.v4
            Button {
                modelo.mostrandoPuertas = true
            } label: {
                HStack(spacing: 8) {
                    V4Glifo("door", .regular, tam: 22)
                        .accessibilityHidden(true)
                    Text(texto)
                        .font(Font.custom(V4Fuente.semibold, size: 18, relativeTo: .body))
                        .lineLimit(1)
                        .minimumScaleFactor(0.7)
                    V4Glifo("caret-down", .negrita, tam: 16)
                        .accessibilityHidden(true)
                }
                .letraAcotada()
                .foregroundStyle(pide ? c.onInk : c.tx)
                .padding(.horizontal, 16)
                .frame(minHeight: 56)
                .background {
                    if pide {
                        Capsule(style: .continuous).fill(c.ink)
                    } else {
                        V4PuertaSuperficie(forma: Capsule(style: .continuous), radio: 28)
                    }
                }
                .contentShape(Capsule(style: .continuous))
            }
            .buttonStyle(EstiloPresionado())
            .accessibilityLabel(pide ? "Elige tu puerta" : "Mi puerta: \(texto). Toca para cambiarla")
            .accessibilityIdentifier("puerta.puertas.chip")
        }
    }
}

/// «Elige tu puerta»: la lista de puertas de la función. La que se elige se manda en cada escaneo (`zoneId`) y se guarda en
/// el teléfono por función; con reglas por puerta, un boleto en la puerta equivocada rebota.
@MainActor
struct HojaPuertasPuertaView: View {
    let modelo: PuertaModelo
    @Environment(\.piel) var piel
    @Environment(\.dismiss) var cerrar
    @Environment(\.dynamicTypeSize) var tamanoDeLetra
    @Environment(\.verticalSizeClass) var altoClase

    private var detentes: Set<PresentationDetent> {
        Adaptable.esLetraGrande(tamanoDeLetra) ? Set<PresentationDetent>([.large]) : Set<PresentationDetent>([.medium, .large])
    }

    var body: some View {
        let acostado: Bool = altoClase == .compact
        VStack(alignment: .leading, spacing: acostado ? Esp.s : Esp.m) {
            HStack(alignment: .firstTextBaseline, spacing: Esp.m) {
                Text("Elige tu puerta")
                    .font(Tipo.grande)
                    .foregroundStyle(piel.tinta)
                    .lineLimit(2)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityAddTraits(.isHeader)
                if acostado {
                    Spacer(minLength: 0)
                    Button("Cerrar") { cerrar() }
                        .font(Tipo.cuerpoSemi)
                        .foregroundStyle(piel.acento)
                        .frame(minWidth: Alto.toque, minHeight: Alto.toque)
                        .accessibilityIdentifier("puerta.puertas.cerrar")
                }
            }
            // Acostado no sobra altura: la explicación se quita y las puertas ocupan el lugar.
            if !acostado {
                Text(PuertaTextosV2.explicacionDePuertas(reglas: modelo.reglasDePuerta))
                    .font(Tipo.cuerpo)
                    .foregroundStyle(piel.tintaSuave)
                    .fixedSize(horizontal: false, vertical: true)
            }
            ScrollView {
                VStack(spacing: Esp.s) {
                    ForEach(modelo.puertas) { (puerta: PuertaDeAcceso) in
                        fila(puerta)
                    }
                }
                .padding(.vertical, 2)
            }
            if modelo.puertaElegidaId != nil {
                V4Boton(titulo: "Quitar mi puerta", estilo: .secundario) {
                    modelo.elegirPuerta(nil)
                }
                .accessibilityIdentifier("puerta.puertas.quitar")
            }
            if !acostado {
                V4Boton(titulo: "Cerrar", estilo: .secundario) { cerrar() }
                    .accessibilityIdentifier("puerta.puertas.cerrar")
            }
        }
        .padding(acostado ? Esp.m : Esp.l)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .background(piel.fondo.ignoresSafeArea())
        .presentationDetents(detentes)
        .presentationDragIndicator(.visible)
        .accessibilityIdentifier("puerta.puertas.hoja")
    }

    private func fila(_ puerta: PuertaDeAcceso) -> some View {
        let elegida: Bool = puerta.id == modelo.puertaElegidaId
        let forma = RoundedRectangle(cornerRadius: Radio.campo, style: .continuous)
        return Button {
            modelo.elegirPuerta(puerta.id)
        } label: {
            HStack(spacing: Esp.m) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(puerta.nombre)
                        .font(Tipo.cuerpoNegrita)
                        .foregroundStyle(piel.tinta)
                        .multilineTextAlignment(.leading)
                        .fixedSize(horizontal: false, vertical: true)
                    if let etiqueta = puerta.etiqueta {
                        Text(etiqueta)
                            .font(Tipo.secundario)
                            .foregroundStyle(piel.tintaSuave)
                            .multilineTextAlignment(.leading)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                if elegida {
                    Image(systemName: "checkmark.circle.fill")
                        .font(.system(size: 24, weight: .semibold))
                        .foregroundStyle(piel.acento)
                        .accessibilityHidden(true)
                }
            }
            .padding(.horizontal, Esp.m)
            .padding(.vertical, Esp.s)
            .frame(maxWidth: .infinity, minHeight: Alto.fila, alignment: .leading)
            .background(piel.superficie, in: forma)
            .overlay(forma.stroke(elegida ? piel.acento : piel.borde, lineWidth: elegida ? 2 : 1))
            .contentShape(forma)
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(puerta.nombre + (puerta.etiqueta.map { (e: String) -> String in ". " + e } ?? ""))
        .accessibilityAddTraits(elegida ? AccessibilityTraits([.isSelected, .isButton]) : AccessibilityTraits.isButton)
        .accessibilityIdentifier("puerta.puertas.fila.\(puerta.id)")
    }
}

// MARK: Código a mano (P3)

/// «Código a mano»: para el boleto que no se deja leer (pantalla rota, papel arrugado). Se escribe el código del boleto
/// («BT-7K2M9») y va al servidor como `ticketCode`; el veredicto sale igual que con la cámara. Necesita señal: un código
/// escrito no lleva firma que se pueda comprobar en el teléfono.
@MainActor
struct HojaCodigoManualPuertaView: View {
    let modelo: PuertaModelo
    @Environment(\.piel) var piel
    @Environment(\.dismiss) var cerrar
    @Environment(\.verticalSizeClass) var altoClase
    @State private var texto = ""
    @FocusState private var enfocado: Bool

    private var codigo: String { CodigoManual.normalizar(texto) }
    private var valido: Bool { CodigoManual.esValido(codigo) }

    var body: some View {
        Group {
            if altoClase == .compact {
                disposicionAcostada
            } else {
                disposicionVertical
            }
        }
        .padding(altoClase == .compact ? Esp.m : Esp.l)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .background(piel.fondo.ignoresSafeArea())
        .letraAcotada()
        .presentationDetents([.large])
        .presentationDragIndicator(.visible)
        .task {
            try? await Task.sleep(nanoseconds: 450_000_000)
            enfocado = true
        }
    }

    /// Teléfono vertical: título, explicación y campo, que se desplazan si no caben, y los dos botones siempre a la vista
    /// encima del teclado.
    private var disposicionVertical: some View {
        VStack(alignment: .leading, spacing: Esp.m) {
            ScrollView {
                VStack(alignment: .leading, spacing: Esp.m) {
                    titulo
                    Text("Escribe el código que viene en el boleto, por ejemplo BT-7K2M9.")
                        .font(Tipo.cuerpo)
                        .foregroundStyle(piel.tintaSuave)
                        .fixedSize(horizontal: false, vertical: true)
                    campo
                    avisos
                }
                .padding(2)
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .scrollBounceBehavior(.basedOnSize)
            .scrollIndicators(.hidden)
            botonValidar
            V4Boton(titulo: "Cancelar", estilo: .secundario) { cerrar() }
                .accessibilityIdentifier("puerta.codigo.cancelar")
        }
    }

    /// Teléfono acostado: con el teclado puesto no sobra altura. «Cancelar» sube junto al título, y el campo y el botón van en
    /// el mismo renglón: todo se ve sin desplazar.
    private var disposicionAcostada: some View {
        VStack(alignment: .leading, spacing: Esp.s) {
            HStack(alignment: .firstTextBaseline, spacing: Esp.m) {
                titulo
                Spacer(minLength: 0)
                Button("Cancelar") { cerrar() }
                    .font(Tipo.cuerpoSemi)
                    .foregroundStyle(piel.acento)
                    .frame(minWidth: Alto.toque, minHeight: Alto.toque)
                    .accessibilityIdentifier("puerta.codigo.cancelar")
            }
            HStack(spacing: Esp.m) {
                campo
                botonValidar
                    .frame(maxWidth: 280)
            }
            avisos
            Spacer(minLength: 0)
        }
    }

    private var titulo: some View {
        Text("Código a mano")
            .font(Tipo.grande)
            .foregroundStyle(piel.tinta)
            .lineLimit(2)
            .fixedSize(horizontal: false, vertical: true)
            .accessibilityAddTraits(.isHeader)
    }

    private var campo: some View {
        TextField("BT-7K2M9", text: $texto)
            .font(Tipo.subtitulo)
            .foregroundStyle(piel.tinta)
            .textInputAutocapitalization(.characters)
            .autocorrectionDisabled(true)
            .keyboardType(.asciiCapable)
            .submitLabel(.go)
            .focused($enfocado)
            .onSubmit { enviar() }
            .padding(.horizontal, Esp.m)
            .frame(minHeight: Alto.campo)
            .background(piel.superficie, in: RoundedRectangle(cornerRadius: Radio.campo, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: Radio.campo, style: .continuous)
                    .stroke(enfocado ? piel.acento : piel.borde, lineWidth: enfocado ? 2 : 1)
            )
            .accessibilityLabel("Código del boleto")
            .accessibilityIdentifier("puerta.codigo.campo")
    }

    private var botonValidar: some View {
        V4Boton(titulo: modelo.modo == .entrada ? "Validar entrada" : "Registrar salida", glifo: "check-circle", estilo: .principal) {
            enviar()
        }
        .disabled(!valido)
        .accessibilityIdentifier("puerta.codigo.enviar")
    }

    @ViewBuilder private var avisos: some View {
        if let problema = CodigoManual.problema(codigo) {
            Text(problema)
                .font(Tipo.secundario)
                .foregroundStyle(piel.peligro)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityIdentifier("puerta.codigo.problema")
        }
        if !modelo.hayRed {
            Text(PuertaFormatos.delAparato(
                "Sin señal: un código escrito necesita señal. Con la cámara se valida con la lista del teléfono.",
                aparato: TextosSalida.aparatoActual()))
                .font(Tipo.secundario)
                .foregroundStyle(piel.aviso)
                .fixedSize(horizontal: false, vertical: true)
        }
    }

    private func enviar() {
        let listo: String = codigo
        guard CodigoManual.esValido(listo) else { return }
        cerrar()
        _ = modelo.leidoPorCodigo(listo)
    }
}

// MARK: Deshacer una entrada (P4)

/// La altura mínima de la tarjeta de deshacer: el botón «Deshacer» (48) más el aire de arriba y de abajo.
enum TarjetaDeshacerMedidas {
    static let altoMinimo: CGFloat = Alto.toque + Esp.s * 2
}

/// «Entrada marcada · Deshacer»: queda a la vista unos segundos después de cada entrada, para corregir un error al momento.
/// Si ya pasó, la fila del historial lo sigue ofreciendo mientras el API lo permita (10 min).
@MainActor
struct BarraDeshacerPuertaView: View {
    let modelo: PuertaModelo
    @Environment(\.piel) var piel
    @Environment(\.dynamicTypeSize) var tamanoDeLetra

    /// Va encima de la cámara unos segundos: con letra enorme tapaba el visor y su texto se cortaba.
    var body: some View {
        contenido
            .fixedSize(horizontal: false, vertical: true)
            .dynamicTypeSize(...DynamicTypeSize.accessibility1)
    }

    @ViewBuilder private var contenido: some View {
        if let aviso = modelo.avisoDeshacer {
            tarjeta {
                Text(aviso)
                    .font(Tipo.cuerpoSemi)
                    .foregroundStyle(piel.tinta)
                    .fixedSize(horizontal: false, vertical: true)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
            .task(id: aviso) {
                try? await Task.sleep(nanoseconds: 4_000_000_000)
                if !Task.isCancelled { modelo.limpiarAvisoDeshacer() }
            }
            .accessibilityIdentifier("puerta.deshacer.aviso")
        } else if let entrada = modelo.entradaDeshacible {
            tarjeta {
                if Adaptable.esLetraGrande(tamanoDeLetra) {
                    // Con letra grande el texto va arriba, completo, y el botón debajo a todo el ancho: nada se corta con «…».
                    VStack(alignment: .leading, spacing: Esp.s) {
                        textos(entrada, unRenglon: false)
                        botonDeshacer
                    }
                } else {
                    HStack(spacing: Esp.s) {
                        textos(entrada, unRenglon: true)
                            .frame(maxWidth: .infinity, alignment: .leading)
                        botonDeshacer
                            .layoutPriority(1)
                    }
                }
            }
            .task(id: entrada.id) {
                #if DEBUG
                // Solo en pruebas: con `-BT_VEREDICTO_FIJO 1` el aviso se queda hasta que se toque (la captura del capataz tarda
                // más de 10 s en llegar a él).
                if UserDefaults.standard.bool(forKey: "BT_VEREDICTO_FIJO") { return }
                #endif
                try? await Task.sleep(nanoseconds: UInt64(ReglasDeshacer.segundosDelAviso * 1_000_000_000))
                if !Task.isCancelled { modelo.soltarDeshacer(entrada.id) }
            }
            .accessibilityIdentifier("puerta.deshacer.barra")
        }
    }

    private func textos(_ entrada: EntradaDeshacible, unRenglon: Bool) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(entrada.accion == .reingreso ? "Reingreso marcado" : "Entrada marcada")
                .font(Tipo.cuerpoNegrita)
                .foregroundStyle(piel.tinta)
                .fixedSize(horizontal: false, vertical: true)
            if let nombre = entrada.nombre, !nombre.isEmpty {
                Text(nombre)
                    .font(Tipo.secundario)
                    .foregroundStyle(piel.tintaSuave)
                    .lineLimit(unRenglon ? 1 : nil)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private var botonDeshacer: some View {
        Button {
            Task { await modelo.deshacerUltimaEntrada() }
        } label: {
            HStack(spacing: 6) {
                if modelo.deshaciendo {
                    ProgressView().tint(piel.sobreAcento)
                } else {
                    Image(systemName: "arrow.uturn.backward")
                        .font(.system(size: 16, weight: .bold))
                        .accessibilityHidden(true)
                }
                Text("Deshacer")
                    .font(Tipo.cuerpoNegrita)
                    // Una sola palabra: nunca se parte («Deshac / er»).
                    .lineLimit(1)
                    .minimumScaleFactor(0.7)
            }
            .foregroundStyle(piel.sobreAcento)
            .padding(.horizontal, 16)
            .frame(maxWidth: Adaptable.esLetraGrande(tamanoDeLetra) ? CGFloat.infinity : nil, minHeight: Alto.toque)
            .background(piel.acento, in: Capsule())
        }
        .buttonStyle(EstiloPresionado())
        .disabled(modelo.deshaciendo)
        .accessibilityLabel("Deshacer la entrada")
        .accessibilityIdentifier("puerta.deshacer.boton")
    }

    private func tarjeta<Contenido: View>(@ViewBuilder _ contenido: () -> Contenido) -> some View {
        contenido()
            .padding(.horizontal, Esp.m)
            .padding(.vertical, Esp.s)
            // Misma altura mínima en los dos estados (el aviso de una línea y la barra con el botón): antes uno medía 56 y el otro
            // 64 y, al pasar de «Entrada marcada · Deshacer» al aviso, todo lo de abajo saltaba 8 pt (capturas iPhone, ronda 1).
            .frame(maxWidth: .infinity, minHeight: TarjetaDeshacerMedidas.altoMinimo)
            .background(piel.superficie, in: RoundedRectangle(cornerRadius: Radio.tarjeta, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: Radio.tarjeta, style: .continuous).stroke(piel.borde, lineWidth: 1))
            .shadow(color: Color.black.opacity(0.25), radius: 12, x: 0, y: 4)
    }
}

// MARK: Lector externo (P2)

/// Una vista invisible que recibe lo que teclea un lector externo (pistola Bluetooth o USB en modo teclado, o un teclado de
/// iPad): junta las teclas y, al llegar Enter, entrega la lectura completa. No molesta a nadie: no se ve ni se toca. Solo
/// escucha mientras `activo` y mientras ningún campo de texto tenga el teclado.
struct LectorExternoPuertaView: UIViewRepresentable {
    var activo: Bool
    let alLeer: (String) -> Void

    func makeUIView(context: Context) -> VistaLectorExterno {
        let vista = VistaLectorExterno()
        vista.alLeer = alLeer
        vista.activo = activo
        return vista
    }

    func updateUIView(_ vista: VistaLectorExterno, context: Context) {
        vista.alLeer = alLeer
        vista.activo = activo
        vista.reclamarFoco()
    }
}

final class VistaLectorExterno: UIView {
    var alLeer: ((String) -> Void)?
    var activo = true
    private var buffer = BufferLectorExterno()

    override var canBecomeFirstResponder: Bool { true }

    override init(frame: CGRect) {
        super.init(frame: frame)
        isAccessibilityElement = false
        backgroundColor = UIColor.clear
    }

    required init?(coder: NSCoder) {
        super.init(coder: coder)
        isAccessibilityElement = false
    }

    override func didMoveToWindow() {
        super.didMoveToWindow()
        if window != nil {
            // Cuando el teclado de pantalla se va (un campo soltó el foco), esta vista vuelve a escuchar al lector.
            NotificationCenter.default.addObserver(
                self, selector: #selector(elTecladoSeFue), name: UIResponder.keyboardDidHideNotification, object: nil
            )
        } else {
            NotificationCenter.default.removeObserver(self, name: UIResponder.keyboardDidHideNotification, object: nil)
        }
        reclamarFoco()
    }

    @objc private func elTecladoSeFue() {
        reclamarFoco()
    }

    /// Pide ser quien recibe las teclas, pero NUNCA le quita el foco a un campo de texto: si alguno lo tiene (el campo de
    /// demostración, el de una hoja), se espera a que lo suelte.
    func reclamarFoco() {
        guard activo, window != nil, !isFirstResponder else { return }
        DispatchQueue.main.async { [weak self] in
            guard let yo = self, yo.activo, let ventana = yo.window, !yo.isFirstResponder else { return }
            if VistaLectorExterno.hayCampoConElFoco(en: ventana) { return }
            _ = yo.becomeFirstResponder()
        }
    }

    /// ¿Algún campo de texto (UITextField, UITextView) de la ventana tiene el foco ahora?
    static func hayCampoConElFoco(en vista: UIView) -> Bool {
        if vista.isFirstResponder && vista is UITextInput { return true }
        for hija in vista.subviews {
            if hayCampoConElFoco(en: hija) { return true }
        }
        return false
    }

    override func pressesBegan(_ presses: Set<UIPress>, with event: UIPressesEvent?) {
        guard activo else {
            super.pressesBegan(presses, with: event)
            return
        }
        var atendida = false
        for press in presses {
            guard let tecla = press.key else { continue }
            var caracteres: String = tecla.characters
            if tecla.keyCode == UIKeyboardHIDUsage.keyboardReturnOrEnter || tecla.keyCode == UIKeyboardHIDUsage.keypadEnter {
                caracteres = "\n"
            }
            if caracteres.isEmpty { continue }
            atendida = true
            let ahoraMs = Int64(ProcessInfo.processInfo.systemUptime * 1000)
            if let lectura = buffer.agregar(caracteres, ahoraMs: ahoraMs) {
                alLeer?(lectura)
            }
        }
        if !atendida { super.pressesBegan(presses, with: event) }
    }
}

// MARK: Botones de ayuda de la cámara (P3, P5)

/// Un botón de 56 pt en forma de píldora sobre la cámara: ícono y rótulo («1×», «Código»).
@MainActor
struct BotonPildoraPuerta: View {
    let icono: String
    let rotulo: String
    /// Lo que lee VoiceOver.
    let etiqueta: String
    var activo = false
    /// Teléfono acostado: sin rótulo, solo el ícono (la columna es angosta y no sobra altura).
    var soloIcono = false
    let identificador: String
    /// El glifo Phosphor del sistema v4; sin él se usa el símbolo del sistema de `icono`.
    var glifo: String? = nil
    let accion: () -> Void
    @Environment(\.piel) var piel
    @Environment(\.puertaSobreImagen) private var sobreImagen

    var body: some View {
        let c: V4Colores = sobreImagen ? V4Paleta.noche : piel.v4
        Button(action: accion) {
            HStack(spacing: 8) {
                if let glifo {
                    V4Glifo(glifo, .regular, tam: 22)
                        .accessibilityHidden(true)
                } else {
                    Image(systemName: icono)
                        .font(.system(size: 20, weight: .semibold))
                        .accessibilityHidden(true)
                }
                if !soloIcono {
                    Text(rotulo)
                        .font(Font.custom(V4Fuente.semibold, size: 17, relativeTo: .body))
                        .lineLimit(1)
                        .minimumScaleFactor(0.7)
                }
            }
            .letraAcotada()
            .foregroundStyle(activo ? c.onInk : c.tx)
            .padding(.horizontal, 16)
            .frame(minWidth: 56, minHeight: 56)
            .background {
                if activo {
                    Capsule(style: .continuous).fill(c.ink)
                } else {
                    V4PuertaSuperficie(forma: Capsule(style: .continuous), radio: 28)
                }
            }
            .contentShape(Capsule(style: .continuous))
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityLabel(etiqueta)
        .accessibilityIdentifier(identificador)
    }
}
