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

/// Botón principal: color de acento de la piel, esquinas redondeadas, alto táctil.
/// Taquilla lo pide más grande: `alto: 64`, `tamano: 19`.
struct BotonPrincipal: View {
    @Environment(\.piel) private var piel
    @Environment(\.isEnabled) private var habilitado

    let titulo: String
    var icono: String? = nil
    var cargando = false
    var alto: CGFloat = 52
    var tamano: CGFloat = 17
    var accion: () -> Void

    var body: some View {
        Button {
            guard !cargando else { return }
            accion()
        } label: {
            HStack(spacing: 8) {
                if cargando {
                    ProgressView().tint(piel.sobreAcento)
                } else if let icono {
                    Image(systemName: icono).font(.system(size: tamano, weight: .bold))
                }
                Text(titulo).font(Tipografia.texto(tamano, .bold)).lineLimit(1).minimumScaleFactor(0.8)
            }
            .foregroundStyle(piel.sobreAcento)
            .frame(maxWidth: .infinity, minHeight: alto)
            .background(piel.acento, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
            .opacity(habilitado ? 1 : 0.4)
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityLabel(titulo)
    }
}

/// Botón secundario: contorno y letra de la piel.
struct BotonSecundario: View {
    @Environment(\.piel) private var piel
    @Environment(\.isEnabled) private var habilitado

    let titulo: String
    var icono: String? = nil
    var color: Color? = nil
    var alto: CGFloat = 52
    var tamano: CGFloat = 16
    var accion: () -> Void

    var body: some View {
        let tono = color ?? piel.tinta
        Button(action: accion) {
            HStack(spacing: 8) {
                if let icono { Image(systemName: icono).font(.system(size: tamano, weight: .semibold)) }
                Text(titulo).font(Tipografia.texto(tamano, .semibold)).lineLimit(1).minimumScaleFactor(0.8)
            }
            .foregroundStyle(tono)
            .frame(maxWidth: .infinity, minHeight: alto)
            .background(
                RoundedRectangle(cornerRadius: 14, style: .continuous)
                    .stroke(color ?? piel.borde, lineWidth: 1.5)
            )
            .opacity(habilitado ? 1 : 0.4)
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityLabel(titulo)
    }
}

/// Texto que se toca (ligas dentro de un párrafo, «Actualizar»…), con alto táctil de 44.
struct BotonTexto: View {
    @Environment(\.piel) private var piel
    let titulo: String
    var color: Color? = nil
    var tamano: CGFloat = 15
    var accion: () -> Void

    var body: some View {
        Button(action: accion) {
            Text(titulo)
                .font(Tipografia.texto(tamano, .semibold))
                .foregroundStyle(color ?? piel.acento)
                .frame(minHeight: 44)
                .contentShape(Rectangle())
        }
        .buttonStyle(EstiloPresionado())
    }
}

// MARK: Tarjetas

extension View {
    /// Superficie de la piel con borde fino: la «tarjeta» de todas las pantallas.
    func tarjeta(_ piel: Piel, relleno: CGFloat = 16, radio: CGFloat = 16) -> some View {
        self
            .padding(relleno)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(piel.superficie, in: RoundedRectangle(cornerRadius: radio, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: radio, style: .continuous).stroke(piel.borde, lineWidth: 1)
            )
    }

    /// Aplica la piel de un perfil a toda la pantalla: colores, esquema claro u oscuro y acento.
    func conPiel(_ perfil: Perfil) -> some View {
        let piel = Pieles.de(perfil)
        return self
            .environment(\.piel, piel)
            .tint(piel.acento)
            .preferredColorScheme(piel.esquema)
    }
}

/// Insignia pequeña («Niño», «En vivo», «Riesgo alto»).
struct Insignia: View {
    let texto: String
    let color: Color
    var tamano: CGFloat = 12

    var body: some View {
        Text(texto)
            .font(Tipografia.texto(tamano, .bold))
            .foregroundStyle(color)
            .padding(.horizontal, 8)
            .padding(.vertical, 3)
            .background(color.opacity(0.16), in: Capsule())
    }
}

/// Recuadro con ícono de color para encabezar una tarjeta o un renglón.
struct IconoCuadro: View {
    let sistema: String
    let color: Color
    var lado: CGFloat = 40

    var body: some View {
        Image(systemName: sistema)
            .font(.system(size: lado * 0.45, weight: .semibold))
            .foregroundStyle(.white)
            .frame(width: lado, height: lado)
            .background(color, in: RoundedRectangle(cornerRadius: lado * 0.3, style: .continuous))
            .accessibilityHidden(true)
    }
}

// MARK: Campos

/// Campo de texto con su nombre arriba (no solo marcador: el marcador desaparece al escribir).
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
    var segura = false
    var tamano: CGFloat = 17
    var alAceptar: (() -> Void)? = nil

    @State private var visible = false
    @FocusState private var enfocado: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(titulo)
                .font(Tipografia.texto(max(13, tamano - 3), .semibold))
                .foregroundStyle(piel.tintaSuave)
            HStack(spacing: 8) {
                Group {
                    if segura && !visible {
                        SecureField(marcador, text: $texto)
                    } else {
                        TextField(marcador, text: $texto)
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
                            .frame(width: 36, height: 36)
                    }
                    .accessibilityLabel(visible ? "Ocultar contraseña" : "Mostrar contraseña")
                }
            }
            .padding(.horizontal, 14)
            .frame(minHeight: max(50, tamano * 2.8))
            .background(piel.superficie, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: 12, style: .continuous)
                    .stroke(error != nil ? piel.peligro : (enfocado ? piel.acento : piel.borde), lineWidth: enfocado ? 2 : 1)
            )
            if let error {
                Text(error).font(Tipografia.texto(13)).foregroundStyle(piel.peligro)
            }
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
            Text(texto).font(Tipografia.texto(15)).foregroundStyle(piel.tintaSuave)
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

    var body: some View {
        VStack(spacing: 12) {
            Image(systemName: icono)
                .font(.system(size: 40, weight: .semibold))
                .foregroundStyle(color ?? piel.acento)
            Text(titulo).font(Tipografia.texto(18, .bold)).foregroundStyle(piel.tinta).multilineTextAlignment(.center)
            if let detalle {
                Text(detalle).font(Tipografia.texto(15)).foregroundStyle(piel.tintaSuave).multilineTextAlignment(.center)
            }
            if let accionTitulo, let accion {
                BotonTexto(titulo: accionTitulo, accion: accion)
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
            Image(systemName: sinSenal ? "wifi.slash" : "exclamationmark.triangle.fill")
                .font(.system(size: 38, weight: .semibold))
                .foregroundStyle(sinSenal ? piel.aviso : piel.peligro)
            Text(sinSenal ? "Sin señal" : "No se pudo cargar")
                .font(Tipografia.texto(18, .bold)).foregroundStyle(piel.tinta)
            Text(mensaje).font(Tipografia.texto(15)).foregroundStyle(piel.tintaSuave).multilineTextAlignment(.center)
            if let reintentar {
                BotonTexto(titulo: "Reintentar", accion: reintentar)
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
            Text(texto).font(Tipografia.texto(tamano)).foregroundStyle(piel.tinta)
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
                        Text(item.titulo)
                            .font(Tipografia.texto(tamanoTexto, activo ? .bold : .medium))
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

/// Marco común de una interfaz de equipo: el contenido arriba y la barra inferior fija.
struct MarcoConBarra<Contenido: View>: View {
    @Environment(\.piel) private var piel
    let items: [ItemPestana]
    @Binding var seleccion: String
    var alto: CGFloat = 54
    var tamanoTexto: CGFloat = 11
    var tamanoIcono: CGFloat = 22
    @ViewBuilder var contenido: () -> Contenido

    var body: some View {
        contenido()
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(piel.fondo.ignoresSafeArea())
            .safeAreaInset(edge: .bottom, spacing: 0) {
                BarraPestanas(items: items, seleccion: $seleccion, alto: alto, tamanoTexto: tamanoTexto, tamanoIcono: tamanoIcono)
            }
    }
}
