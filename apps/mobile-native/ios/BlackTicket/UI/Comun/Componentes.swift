import SwiftUI

// MARK: Botones

/// Efecto al apretar: se hunde un poco. Sin él, un botón sin reacción parece roto.
struct EstiloPresionado: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .opacity(configuration.isPressed ? 0.82 : 1)
            .scaleEffect(configuration.isPressed ? 0.985 : 1)
            .animation(.easeOut(duration: 0.12), value: configuration.isPressed)
    }
}

/// Botón principal (envoltorio de `BotonBT`, para el código que ya lo usaba): acento de la piel, 56 pt de alto.
/// Taquilla lo pide más grande: `alto: 64`, `tamano: 20`.
struct BotonPrincipal: View {
    let titulo: String
    var icono: String? = nil
    var cargando = false
    var alto: CGFloat = Alto.boton
    var tamano: CGFloat = 16
    var accion: () -> Void

    var body: some View {
        BotonBT(titulo: titulo, estilo: .primario, icono: icono, cargando: cargando, alto: alto, tamano: tamano, accion: accion)
    }
}

/// Botón secundario (envoltorio de `BotonBT`): contorno y letra de la piel; `color` lo tiñe (p. ej. de peligro).
struct BotonSecundario: View {
    let titulo: String
    var icono: String? = nil
    var color: Color? = nil
    var alto: CGFloat = Alto.boton
    var tamano: CGFloat = 16
    var accion: () -> Void

    var body: some View {
        BotonBT(titulo: titulo, estilo: .secundario, icono: icono, color: color, alto: alto, tamano: tamano, accion: accion)
    }
}

/// Texto que se toca (ligas dentro de un párrafo, «Actualizar»…), con alto táctil de 48.
struct BotonTexto: View {
    let titulo: String
    var color: Color? = nil
    var tamano: CGFloat = 16
    var accion: () -> Void

    var body: some View {
        // Ajustado a su texto si cabe en el ancho que le dan; si no (letra grande, textos largos como «Agotado · avisarme
        // si se libera»), toma el ancho disponible y el texto baja de renglón. Antes el ajuste era SIEMPRE a una línea y
        // la columna entera de la ficha con mapa quedaba más ancha que la pantalla (MAPA-R3-01).
        ViewThatFits(in: .horizontal) {
            BotonBT(titulo: titulo, estilo: .texto, color: color, tamano: tamano, accion: accion)
                .fixedSize(horizontal: true, vertical: false)
            BotonBT(titulo: titulo, estilo: .texto, color: color, tamano: tamano, accion: accion)
        }
    }
}

// MARK: Tarjetas

extension View {
    /// Superficie de la piel con borde fino: la «tarjeta» de todas las pantallas.
    func tarjeta(_ piel: Piel, relleno: CGFloat = Esp.m, radio: CGFloat = Radio.tarjeta) -> some View {
        modifier(TarjetaBT(piel: piel, relleno: relleno, radio: radio))
    }

    /// Aplica la piel de un perfil a toda la pantalla: colores, esquema claro u oscuro y acento.
    /// El admin respeta la preferencia de Apariencia (Automática, Clara u Oscura).
    func conPiel(_ perfil: Perfil) -> some View {
        modifier(ModificadorPiel(perfil: perfil))
    }
}

/// La tarjeta de todas las pantallas. Clásica: superficie con borde fino. v2 (comprador): superficie 2, esquina de 16, filete
/// de 1 px arriba y sin sombra en Noche; en Marfil, sombra suave y sin filete (SISTEMA-V2 §3.3).
struct TarjetaBT: ViewModifier {
    let piel: Piel
    let relleno: CGFloat
    let radio: CGFloat

    func body(content: Content) -> some View {
        if piel.v2 {
            let forma = RoundedRectangle(cornerRadius: min(radio, BtRadio.md + 4), style: .continuous)
            content
                .padding(relleno)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(piel.bt.surface2, in: forma)
                .overlay(forma.stroke(piel.bt.hairline, lineWidth: 1))
                .shadow(color: piel.oscura ? Color.clear : Color.black.opacity(0.06), radius: 10, x: 0, y: 3)
        } else {
            content
                .padding(relleno)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(piel.superficie, in: RoundedRectangle(cornerRadius: radio, style: .continuous))
                .overlay(
                    RoundedRectangle(cornerRadius: radio, style: .continuous).stroke(piel.borde, lineWidth: 1)
                )
        }
    }
}

/// Insignia pequeña («Niño», «En vivo», «Riesgo alto»).
struct Insignia: View {
    @Environment(\.piel) private var piel
    let texto: String
    let color: Color
    var tamano: CGFloat = 12

    var body: some View {
        Text(texto)
            // En la taquilla y la puerta ninguna letra baja de 16 pt (`TamanosQuiosco`).
            .font(piel.v2 ? BtFuente.captionSemibold : Tipografia.texto(TamanosQuiosco.tamano(tamano, quiosco: piel.esQuiosco), .bold))
            .foregroundStyle(color)
            .padding(.horizontal, 8)
            .padding(.vertical, 3)
            .background(color.opacity(piel.v2 ? 0.14 : 0.16), in: Capsule())
    }
}

/// Recuadro con ícono de color para encabezar una tarjeta o un renglón.
struct IconoCuadro: View {
    @Environment(\.piel) private var piel
    let sistema: String
    let color: Color
    var lado: CGFloat = 40

    var body: some View {
        if piel.v2 {
            // v2: sin mosaicos de color. Superficie 3 y el glifo en el oro de la marca (el color que se pida no pinta).
            IconoBT(sistema, tam: max(16, (lado * 0.5).rounded()))
                .foregroundStyle(piel.bt.acentoGlifo)
                .frame(width: lado, height: lado)
                .background(piel.bt.surface3, in: RoundedRectangle(cornerRadius: lado * 0.3, style: .continuous))
                .accessibilityHidden(true)
        } else {
            Image(systemName: sistema)
                .font(.system(size: lado * 0.45, weight: .semibold))
                .foregroundStyle(.white)
                .frame(width: lado, height: lado)
                .background(color, in: RoundedRectangle(cornerRadius: lado * 0.3, style: .continuous))
                .accessibilityHidden(true)
        }
    }
}

// MARK: Campos

/// Campo de texto con su nombre arriba (no solo marcador: el marcador desaparece al escribir), 56 pt de alto,
/// esquina de 14. El error sale debajo, con ícono y en el color de peligro; la ayuda también.
/// `formato` reescribe lo que se teclea (celular 3-3-4); `alPerderEnfoque` es donde se valida el campo.
struct CampoBT: View {
    @Environment(\.piel) private var piel
    let titulo: String
    @Binding var texto: String
    var marcador = ""
    var teclado: UIKeyboardType = .default
    var contenido: UITextContentType? = nil
    var mayusculas: TextInputAutocapitalization = .sentences
    /// `false` para códigos y folios: sin autocorrección del teclado.
    var corregir = true
    var error: String? = nil
    /// Texto de ayuda pegado debajo del campo («Ahí te llegan tus boletos»).
    var ayuda: String? = nil
    /// Tamaño del texto de ayuda; `nil` es el secundario de siempre. La taquilla lo sube a 16 pt (TQ5-11: se lee de pie).
    var tamanoAyuda: CGFloat? = nil
    /// Prefijo fijo a la izquierda («+52»).
    var prefijo: String? = nil
    var segura = false
    var tamano: CGFloat = 16
    var formato: ((String) -> String)? = nil
    var alPerderEnfoque: (() -> Void)? = nil
    var alAceptar: (() -> Void)? = nil

    @State private var visible = false
    @FocusState private var enfocado: Bool

    /// El texto de ejemplo con un color que se lee: 7:1 en los quioscos y 4.5:1 en las demás pieles (TQ6-05, PU6-05). El
    /// marcador del sistema valía 2.45:1 sobre el campo de la taquilla.
    private var textoMarcador: Text {
        Text(marcador).foregroundStyle(piel.marcadorCampo)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: Esp.s) {
            Text(titulo)
                .font(piel.tipoSecundarioSemi)
                .foregroundStyle(piel.tintaSuave)
            HStack(spacing: Esp.s) {
                if let prefijo {
                    Text(prefijo).font(Tipografia.texto(tamano, .semibold)).foregroundStyle(piel.tinta)
                }
                Group {
                    if segura && !visible {
                        SecureField(marcador, text: $texto, prompt: textoMarcador)
                    } else {
                        TextField(marcador, text: $texto, prompt: textoMarcador)
                    }
                }
                .focused($enfocado)
                .font(Tipografia.texto(tamano))
                .foregroundStyle(piel.tinta)
                .keyboardType(teclado)
                .textContentType(contenido)
                .textInputAutocapitalization(segura ? .never : mayusculas)
                .autocorrectionDisabled(!corregir || segura || teclado == .emailAddress)
                .submitLabel(alAceptar == nil ? .done : .go)
                .onSubmit { alAceptar?() }
                if segura {
                    Button { visible.toggle() } label: {
                        Image(systemName: visible ? "eye.slash.fill" : "eye.fill")
                            .foregroundStyle(piel.tintaSuave)
                            .frame(width: Alto.toque, height: Alto.toque)
                    }
                    .accessibilityLabel(visible ? "Ocultar contraseña" : "Mostrar contraseña")
                }
            }
            .padding(.horizontal, Esp.m)
            .frame(minHeight: Alto.campo)
            .background(piel.superficie, in: RoundedRectangle(cornerRadius: Radio.campo, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: Radio.campo, style: .continuous)
                    .stroke(error != nil ? piel.peligro : (enfocado ? piel.acento : piel.borde), lineWidth: enfocado || error != nil ? 2 : 1)
            )
            .contentShape(Rectangle())
            .onTapGesture { enfocado = true }
            if let error {
                Label {
                    Text(error).font(piel.tipoSecundario)
                } icon: {
                    Image(systemName: "exclamationmark.circle.fill").font(.system(size: 14))
                }
                .foregroundStyle(piel.peligro)
                .accessibilityLabel("Error: \(error)")
            } else if let ayuda {
                Text(ayuda)
                    .font(tamanoAyuda.map { (t: CGFloat) -> Font in Tipografia.texto(t) } ?? piel.tipoSecundario)
                    .foregroundStyle(piel.tintaSuave)
            }
        }
        .onChange(of: texto) { _, nuevo in
            if let formato {
                let f = formato(nuevo)
                if f != nuevo { texto = f }
            }
        }
        .onChange(of: enfocado) { _, ahora in
            if !ahora { alPerderEnfoque?() }
        }
    }
}

// MARK: Estados de pantalla (cargando, vacío, error, sin señal)

struct EstadoCargandoView: View {
    @Environment(\.piel) private var piel
    var texto = "Cargando…"

    var body: some View {
        VStack(spacing: 12) {
            ProgressView().controlSize(.large).tint(piel.acento)
            Text(texto).font(Tipografia.texto(TamanosQuiosco.tamano(EstadosRonda8.tamanoTexto, quiosco: piel.esQuiosco)))
                .foregroundStyle(piel.tintaSuave)
                .multilineTextAlignment(.center)
        }
        .frame(maxWidth: .infinity, minHeight: 220)
        .accessibilityElement(children: .combine)
    }
}

struct EstadoVacioView: View {
    @Environment(\.piel) private var piel
    let icono: String
    let titulo: String
    var detalle: String? = nil
    var color: Color? = nil
    var accionTitulo: String? = nil
    var accion: (() -> Void)? = nil
    /// Clave del ícono 3D; sin ella, el ícono plano.
    var modulo: String? = nil

    var body: some View {
        VStack(spacing: 12) {
            if let modulo, V4IconoModulo.tieneImagen(modulo) {
                V4IconoModulo(modulo, lado: 72)
            } else if piel.v2 {
                IconoBT(icono, tam: BtTamano.iconoVacio)
                    .foregroundStyle(color ?? piel.acento)
            } else {
                Image(systemName: icono)
                    .font(.system(size: EstadosRonda8.tamanoIcono, weight: .semibold))
                    .foregroundStyle(color ?? piel.acento)
                    .accessibilityHidden(true)
            }
            Text(titulo).font(Tipografia.texto(EstadosRonda8.tamanoTitulo, .bold)).foregroundStyle(piel.tinta)
                .multilineTextAlignment(.center)
            if let detalle {
                Text(detalle).font(Tipografia.texto(TamanosQuiosco.tamano(EstadosRonda8.tamanoTexto, quiosco: piel.esQuiosco)))
                    .foregroundStyle(piel.tintaSuave).multilineTextAlignment(.center)
            }
            if let accionTitulo, let accion {
                BotonBT(titulo: accionTitulo, estilo: .secundario, accion: accion)
                    .frame(maxWidth: 280)
            }
        }
        .padding(.horizontal, 28)
        .padding(.vertical, 32)
        .frame(maxWidth: .infinity)
        .accessibilityElement(children: .combine)
    }
}

/// Error con salida: «Sin señal» se distingue de un error del servidor y siempre ofrece reintentar.
struct EstadoErrorView: View {
    @Environment(\.piel) private var piel
    let mensaje: String
    var sinSenal = false
    var reintentar: (() -> Void)? = nil

    var body: some View {
        VStack(spacing: 12) {
            if piel.v2 {
                IconoBT(sinSenal ? "ph_wifi_slash" : "ph_warning", tam: BtTamano.iconoVacio, relleno: !sinSenal)
                    .foregroundStyle(sinSenal ? piel.aviso : piel.peligro)
            } else {
                Image(systemName: sinSenal ? "wifi.slash" : "exclamationmark.triangle.fill")
                    .font(.system(size: EstadosRonda8.tamanoIcono, weight: .semibold))
                    .foregroundStyle(sinSenal ? piel.aviso : piel.peligro)
                    .accessibilityHidden(true)
            }
            Text(sinSenal ? "Sin señal" : "No se pudo cargar")
                .font(Tipo.subtitulo).foregroundStyle(piel.tinta)
                .multilineTextAlignment(.center)
            Text(mensaje).font(Tipografia.texto(TamanosQuiosco.tamano(EstadosRonda8.tamanoTexto, quiosco: piel.esQuiosco)))
                .foregroundStyle(piel.tintaSuave).multilineTextAlignment(.center)
            if let reintentar {
                BotonBT(titulo: "Reintentar", estilo: .secundario, icono: "arrow.clockwise", accion: reintentar)
                    .frame(maxWidth: 280)
            }
        }
        .padding(.horizontal, 28)
        .padding(.vertical, 32)
        .frame(maxWidth: .infinity)
        .accessibilityElement(children: .combine)
    }
}

/// Franja de aviso dentro de una pantalla («Sin conexión · copia guardada»).
struct BannerAviso: View {
    enum Tipo { case info, exito, aviso, error }

    @Environment(\.piel) private var piel
    let texto: String
    var tipo: Tipo = .info
    var tamano: CGFloat = 14

    private var color: Color {
        switch tipo {
        case .info: return piel.acento
        case .exito: return piel.exito
        case .aviso: return piel.aviso
        case .error: return piel.peligro
        }
    }

    private var icono: String {
        switch tipo {
        case .info: return "info.circle.fill"
        case .exito: return "checkmark.circle.fill"
        case .aviso: return "exclamationmark.circle.fill"
        case .error: return "xmark.octagon.fill"
        }
    }

    var body: some View {
        HStack(alignment: .top, spacing: 10) {
            Image(systemName: icono).foregroundStyle(color)
            Text(texto).font(Tipografia.texto(TamanosQuiosco.tamano(tamano, quiosco: piel.esQuiosco))).foregroundStyle(piel.tinta)
                .frame(maxWidth: .infinity, alignment: .leading)
        }
        .padding(12)
        .background(color.opacity(0.14), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
        .accessibilityElement(children: .combine)
    }
}

// MARK: Hojas (en lugar de alertas centradas)

/// Mensaje para una hoja inferior: éxito, aviso o error, con un solo botón.
struct MensajeHoja: Identifiable, Equatable {
    enum Tipo { case exito, aviso, error, info }
    let id = UUID()
    var tipo: Tipo = .info
    var titulo: String
    var detalle: String? = nil
    var boton = "Entendido"

    static func error(_ detalle: String, titulo: String = "No se pudo completar") -> MensajeHoja {
        MensajeHoja(tipo: .error, titulo: titulo, detalle: detalle)
    }

    static func exito(_ titulo: String, detalle: String? = nil) -> MensajeHoja {
        MensajeHoja(tipo: .exito, titulo: titulo, detalle: detalle)
    }
}

struct HojaMensajeView: View {
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar
    let mensaje: MensajeHoja

    private var color: Color {
        switch mensaje.tipo {
        case .exito: return piel.exito
        case .aviso: return piel.aviso
        case .error: return piel.peligro
        case .info: return piel.acento
        }
    }

    private var icono: String {
        switch mensaje.tipo {
        case .exito: return "checkmark.circle.fill"
        case .aviso: return "exclamationmark.triangle.fill"
        case .error: return "xmark.octagon.fill"
        case .info: return "info.circle.fill"
        }
    }

    var body: some View {
        VStack(spacing: 14) {
            Image(systemName: icono).font(.system(size: 40)).foregroundStyle(color).padding(.top, 8)
            Text(mensaje.titulo).font(Tipografia.texto(20, .bold)).foregroundStyle(piel.tinta).multilineTextAlignment(.center)
            if let detalle = mensaje.detalle {
                Text(detalle).font(Tipografia.texto(16)).foregroundStyle(piel.tintaSuave).multilineTextAlignment(.center)
            }
            Spacer(minLength: 4)
            BotonPrincipal(titulo: mensaje.boton) { cerrar() }
        }
        .padding(20)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(piel.fondo.ignoresSafeArea())
        .presentationDetents([.height(300), .medium])
        .presentationDragIndicator(.visible)
    }
}

extension View {
    /// Muestra un mensaje en una hoja inferior (no una alerta centrada).
    func hojaMensaje(_ mensaje: Binding<MensajeHoja?>) -> some View {
        sheet(item: mensaje) { HojaMensajeView(mensaje: $0) }
    }
}

// MARK: Barra inferior propia

struct ItemPestana: Identifiable, Hashable {
    let id: String
    let titulo: String
    let icono: String
    let color: Color
}

/// Barra inferior de 3 o 4 destinos con ícono SIEMPRE a color. Taquilla y puerta la piden más alta.
struct BarraPestanas: View {
    @Environment(\.piel) private var piel
    let items: [ItemPestana]
    @Binding var seleccion: String
    var alto: CGFloat = 54
    var tamanoTexto: CGFloat = 11
    var tamanoIcono: CGFloat = 22

    var body: some View {
        HStack(spacing: 4) {
            ForEach(items) { item in
                let activo = item.id == seleccion
                Button {
                    if !activo { Haptica.toque(.light) }
                    seleccion = item.id
                } label: {
                    VStack(spacing: 3) {
                        Image(systemName: item.icono)
                            .font(.system(size: tamanoIcono, weight: .semibold))
                            .foregroundStyle(item.color)
                            // Alto fijo: cada símbolo mide distinto y, sin él, las etiquetas quedaban a distinta altura.
                            .frame(height: tamanoIcono + 4)
                        Text(item.titulo)
                            // Taquilla y puerta: la letra de la barra nunca baja de 16 pt (`TamanosQuiosco`).
                            .font(Tipografia.texto(TamanosQuiosco.tamano(tamanoTexto, quiosco: piel.esQuiosco), activo ? .bold : .medium))
                            .foregroundStyle(activo ? piel.tinta : piel.tintaSuave)
                    }
                    .frame(maxWidth: .infinity, minHeight: alto)
                    .background(
                        RoundedRectangle(cornerRadius: 14, style: .continuous)
                            .fill(activo ? item.color.opacity(0.16) : Color.clear)
                    )
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel(item.titulo)
                .accessibilityAddTraits(activo ? AccessibilityTraits([.isSelected, .isButton]) : AccessibilityTraits.isButton)
            }
        }
        .padding(.horizontal, 8)
        .padding(.top, 6)
        .padding(.bottom, 2)
        .background(piel.superficie.ignoresSafeArea(edges: .bottom))
        .overlay(alignment: .top) { Rectangle().fill(piel.borde).frame(height: 1) }
    }
}

/// Lo que mide la ventana donde vive una interfaz de equipo (sin el teclado: que se abra no cambia el acomodo).
private struct VentanaEquipoClave: PreferenceKey {
    static let defaultValue = CGSize.zero

    static func reduce(value: inout CGSize, nextValue: () -> CGSize) {
        let siguiente = nextValue()
        if siguiente.width > 0 { value = siguiente }
    }
}

/// Marco común de una interfaz de equipo (Promotor, Taquilla y Puerta). Con menos de 600 pt de ancho y el aparato de pie,
/// el contenido arriba y la barra inferior fija; desde 600 pt (iPad) o con el aparato acostado, un riel a la izquierda con
/// los mismos destinos (`MedidasEquipo.usaRiel`). La letra de la barra y del riel no crece más de 1.3 veces.
struct MarcoConBarra<Contenido: View>: View {
    @Environment(\.piel) private var piel
    let items: [ItemPestana]
    @Binding var seleccion: String
    var alto: CGFloat = 54
    var tamanoTexto: CGFloat = 11
    var tamanoIcono: CGFloat = 22
    @ViewBuilder var contenido: () -> Contenido
    /// Hasta que se mide, se supone un teléfono de pie: el primer cuadro nunca queda vacío.
    @State private var ventana = CGSize(width: 390, height: 844)

    private var conRiel: Bool {
        MedidasEquipo.usaRiel(ancho: ventana.width, alto: ventana.height)
    }

    var body: some View {
        HStack(spacing: 0) {
            if conRiel {
                AdminRielNavegacion(items: items, seleccion: $seleccion)
            }
            // La barra ocupa su propio renglón (no un `safeAreaInset`): el contenido termina arriba de ella y sus
            // barras de acción y listas ya cuentan con ella. Ver `BarraInferior.swift`.
            ContenidoConBarraInferior(conRiel: conRiel) {
                BarraPestanas(
                    items: items, seleccion: $seleccion, alto: alto, tamanoTexto: tamanoTexto, tamanoIcono: tamanoIcono
                )
                .letraAcotada()
            } contenido: {
                contenido()
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(piel.fondo.ignoresSafeArea())
        .background(
            GeometryReader { (geo: GeometryProxy) in
                Color.clear.preference(key: VentanaEquipoClave.self, value: geo.size)
            }
            .ignoresSafeArea(.keyboard)
        )
        .onPreferenceChange(VentanaEquipoClave.self) { (nueva: CGSize) in
            if nueva.width > 0 && nueva != ventana { ventana = nueva }
        }
    }
}
