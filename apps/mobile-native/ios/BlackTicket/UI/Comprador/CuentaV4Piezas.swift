import SwiftUI
import UIKit

// Piezas de las pantallas de la cuenta del comprador (láminas 147–152: Guardados, Mis compras, el recibo, Datos y seguridad y la
// hoja de contraseña). Usan los colores y medidas del sistema v4; con letra grande nada se corta: las filas pasan a columna.

/// Los tamaños de letra de las láminas que no son un papel del sistema v4. Todos crecen con Dynamic Type.
enum V4CuentaLetra {
    static let filaTitulo = Font.custom(V4Fuente.semibold, size: 17, relativeTo: .headline)
    static let filaDetalle = Font.custom(V4Fuente.regular, size: 14, relativeTo: .subheadline)
    static let insignia = Font.custom(V4Fuente.semibold, size: 13, relativeTo: .footnote)
    static let etiquetaDeCampo = Font.custom(V4Fuente.semibold, size: 14, relativeTo: .subheadline)
    static let renglon = Font.custom(V4Fuente.regular, size: 15, relativeTo: .subheadline)
    static let importe = Font.custom(V4Fuente.semibold, size: 16, relativeTo: .body).monospacedDigit()
    static let total = Font.custom(V4Fuente.semibold, size: 17, relativeTo: .headline).monospacedDigit()
    static let folio = Font.custom(V4Fuente.mono, size: 16, relativeTo: .body)
    static let tituloDeHoja = Font.custom(V4Fuente.anchoBold, size: 24, relativeTo: .title2)
}

extension View {
    /// El marco de una pantalla de la cuenta: fondo v4, sin barra del sistema (el volver va en el encabezado) y con el gesto de
    /// volver deslizando. Cada una lleva el color de su módulo.
    func paginaDeCuentaV4(_ modulo: String) -> some View {
        self
            .scrollIndicators(.hidden)
            .v4Fondo()
            .v4ScrimBarraEstado()
            .modifier(V4CuentaBarraFija())
            .v4Modulo(modulo)
            .ocultaBarraInferior()
            .toolbar(.hidden, for: .navigationBar)
            .background { HabilitarGestoDeVolver() }
    }
}

/// `nil` mientras el encabezado se ve; vacío cuando ya se fue el botón de volver, y el título cuando también se fue el título grande.
private struct V4CuentaTituloFuera: PreferenceKey {
    static let defaultValue: String? = nil
    static func reduce(value: inout String?, nextValue: () -> String?) { 
        let otro: String? = nextValue()
        if (otro?.count ?? -1) > (value?.count ?? -1) { value = otro }
    }
}

/// Al bajar, volver y el nombre de la pantalla se quedan arriba en una barra compacta, como en las listas del sistema: antes el botón
/// se iba con el contenido y a media pantalla no había salida a la vista.
private struct V4CuentaBarraFija: ViewModifier {
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar
    @State private var titulo: String?

    func body(content: Content) -> some View {
        let c: V4Colores = piel.v4
        content
            .onPreferenceChange(V4CuentaTituloFuera.self) { (nuevo: String?) in
                Task { @MainActor in titulo = nuevo }
            }
            .overlay(alignment: .top) {
                if let titulo {
                    HStack(spacing: V4Espacio.s3) {
                        V4BotonRedondo(glifo: "caret-left", etiqueta: "Volver", peso: .negrita, lado: 44) { cerrar() }
                        Text(titulo)
                            .font(V4Rol.fuerte.font)
                            .foregroundStyle(c.tx)
                            .lineLimit(1)
                            .dynamicTypeSize(...DynamicTypeSize.xxLarge)
                            .accessibilityHidden(true)
                        Spacer(minLength: 0)
                    }
                    .padding(.horizontal, V4Espacio.margen)
                    .padding(.vertical, V4Espacio.s1)
                    .frame(maxWidth: .infinity)
                    .background { V4FondoLavado().ignoresSafeArea(edges: .top) }
                    .v4CabeceraFundida()
                    .transition(.opacity)
                }
            }
            .animation(V4Mov.suave, value: titulo)
    }
}

/// El círculo de volver, el título grande y su frase (lámina: 31 pt).
struct V4CuentaEncabezado: View {
    @Environment(\.piel) private var piel
    let titulo: String
    var subtitulo: String = ""
    let alVolver: () -> Void

    var body: some View {
        let c: V4Colores = piel.v4
        VStack(alignment: .leading, spacing: V4Espacio.s4) {
            V4BotonRedondo(glifo: "caret-left", etiqueta: "Volver", peso: .negrita, lado: 44, accion: alVolver)
                .background {
                    GeometryReader { (g: GeometryProxy) in
                        let arriba: CGFloat = MainActor.assumeIsolated { AreaSegura.arriba }
                        Color.clear.preference(
                            key: V4CuentaTituloFuera.self, value: g.frame(in: .global).midY < arriba ? "" : nil)
                    }
                }
            VStack(alignment: .leading, spacing: V4Espacio.s1) {
                V4TextoSinCortes(titulo, rol: .titulo, maxLineas: 3)
                    .foregroundStyle(c.tx)
                    .background {
                        GeometryReader { (g: GeometryProxy) in
                            let arriba: CGFloat = MainActor.assumeIsolated { AreaSegura.arriba }
                            Color.clear.preference(
                                key: V4CuentaTituloFuera.self, value: g.frame(in: .global).maxY < arriba + 52 ? titulo : nil)
                        }
                    }
                    .accessibilityAddTraits(.isHeader)
                if !subtitulo.isEmpty {
                    Text(subtitulo)
                        .font(V4Rol.cuerpo.font)
                        .foregroundStyle(c.tx3)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// «En curso», «Tus datos»: el mismo título de sección que lleva el resto de la app.
struct V4CuentaSeccion: View {
    @Environment(\.piel) private var piel
    let titulo: String

    var body: some View {
        Text(titulo)
            .font(V4Rol.seccion.font)
            .foregroundStyle(piel.v4.tx)
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityAddTraits(.isHeader)
    }
}

/// La insignia de color de una fila. A diferencia de `V4Chip`, con letra grande pasa a dos renglones.
struct V4CuentaInsignia: View {
    @Environment(\.piel) private var piel
    let insignia: InsigniaDeCuenta

    var body: some View {
        let c: V4Colores = piel.v4
        let par: (fondo: Color, letra: Color) = colores(c)
        Text(insignia.texto)
            .font(V4CuentaLetra.insignia)
            .foregroundStyle(par.letra)
            .multilineTextAlignment(.leading)
            .padding(.horizontal, 10)
            .padding(.vertical, V4Espacio.s1)
            .background(par.fondo, in: RoundedRectangle(cornerRadius: V4Radio.sm, style: .continuous))
            .fixedSize(horizontal: false, vertical: true)
    }

    private func colores(_ c: V4Colores) -> (fondo: Color, letra: Color) {
        switch insignia.tono {
        case .info: return (c.infoBg, c.info)
        case .oro: return (c.oscuro ? V4Oro.c300.opacity(0.16) : V4Oro.c100, c.goldText)
        case .gris: return (c.bg2, c.tx2)
        case .ok: return (c.okBg, c.ok)
        case .aviso: return (c.warnBg, c.warn)
        case .malo: return (c.badBg, c.bad)
        }
    }
}

/// El estado vacío de estas pantallas (lámina 148): el tile del módulo, el título, una frase y una sola acción.
struct V4CuentaVacio: View {
    @Environment(\.piel) private var piel
    let clave: String
    let glifo: String
    let color: Color
    let titulo: String
    let detalle: String
    var accionTitulo: String? = nil
    var accion: (() -> Void)? = nil

    var body: some View {
        let c: V4Colores = piel.v4
        VStack(spacing: V4Espacio.s4) {
            V4IconoDeAccion(clave: clave, glifo: glifo, color: color, lado: 88)
                .padding(.bottom, V4Espacio.s2)
            Text(titulo)
                .font(V4CuentaLetra.tituloDeHoja)
                .foregroundStyle(c.tx)
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityAddTraits(.isHeader)
            Text(detalle)
                .font(V4Rol.cuerpo.font)
                .foregroundStyle(c.tx3)
                .multilineTextAlignment(.center)
                .frame(maxWidth: 300)
                .fixedSize(horizontal: false, vertical: true)
            if let accionTitulo, let accion {
                V4Boton(titulo: accionTitulo, ancho: false, accion: accion)
                    .padding(.top, V4Espacio.s2)
            }
        }
        .padding(.horizontal, V4Espacio.s4)
        .padding(.vertical, V4Espacio.s8)
        .frame(maxWidth: .infinity)
    }
}

/// Un aviso de éxito o de error dentro de una pantalla o de una hoja.
struct V4CuentaAviso: View {
    @Environment(\.piel) private var piel
    let texto: String
    var error = true

    var body: some View {
        let c: V4Colores = piel.v4
        HStack(alignment: .top, spacing: V4Espacio.s3) {
            V4Glifo(error ? "warning-circle" : "check-circle", error ? .regular : .relleno, tam: 22)
                .foregroundStyle(error ? c.bad : c.ok)
            Text(texto)
                .font(V4Rol.etiqueta.font)
                .foregroundStyle(c.tx)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
        }
        .padding(V4Espacio.s4)
        .background(error ? c.badBg : c.okBg, in: RoundedRectangle(cornerRadius: V4Radio.md, style: .continuous))
        .accessibilityElement(children: .combine)
    }
}

/// Un campo del sistema v4 (lámina 151): etiqueta arriba, caja de 52 pt, filo champaña al escribir, y ayuda o error debajo.
/// `alMostrar` acomoda lo que se ve cuando el campo NO se está escribiendo (el celular con espacios); mientras se escribe va tal cual.
struct V4CuentaCampo: View {
    @Environment(\.piel) private var piel
    let titulo: String
    @Binding var texto: String
    var marcador: String = ""
    var teclado: UIKeyboardType = .default
    var contenido: UITextContentType? = nil
    var mayusculas: TextInputAutocapitalization = .sentences
    var corregir: Bool = true
    var error: String? = nil
    var ayuda: String? = nil
    var segura: Bool = false
    var alMostrar: ((String) -> String)? = nil

    @State private var visible = false
    @FocusState private var enfocado: Bool

    private var enlace: Binding<String> {
        guard let alMostrar else { return $texto }
        return Binding(get: { enfocado ? texto : alMostrar(texto) }, set: { texto = $0 })
    }

    var body: some View {
        let c: V4Colores = piel.v4
        let forma: RoundedRectangle = RoundedRectangle(cornerRadius: V4Radio.md, style: .continuous)
        let filo: Color = error != nil ? c.bad : (enfocado ? V4Oro.c500 : c.line2)
        let grosor: CGFloat = enfocado || error != nil ? 2 : 1
        VStack(alignment: .leading, spacing: 6) {
            Text(titulo)
                .font(V4CuentaLetra.etiquetaDeCampo)
                .foregroundStyle(c.tx2)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityHidden(true)
            HStack(spacing: V4Espacio.s2) {
                Group {
                    if segura && !visible {
                        SecureField("", text: enlace, prompt: Text(marcador).foregroundStyle(c.tx3))
                    } else {
                        TextField("", text: enlace, prompt: Text(marcador).foregroundStyle(c.tx3))
                    }
                }
                .focused($enfocado)
                .font(V4Rol.cuerpo.font)
                .foregroundStyle(c.tx)
                .keyboardType(teclado)
                .textContentType(contenido)
                .textInputAutocapitalization(segura ? .never : mayusculas)
                .autocorrectionDisabled(!corregir || segura || teclado == .emailAddress)
                .accessibilityLabel(titulo)
                if segura {
                    Button {
                        visible.toggle()
                    } label: {
                        V4Glifo(visible ? "eye-slash" : "eye", tam: 20)
                            .foregroundStyle(c.tx3)
                            .frame(width: V4Espacio.toqueMinimo, height: V4Espacio.toqueMinimo)
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(visible ? "Ocultar contraseña" : "Mostrar contraseña")
                }
            }
            .padding(.leading, V4Espacio.s4)
            .padding(.trailing, segura ? V4Espacio.s1 : V4Espacio.s4)
            .frame(minHeight: 52)
            .background(c.card, in: forma)
            .overlay(forma.strokeBorder(filo, lineWidth: grosor))
            .contentShape(forma)
            .onTapGesture { enfocado = true }
            if let error {
                Text(error)
                    .font(V4CuentaLetra.filaDetalle)
                    .foregroundStyle(c.bad)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityLabel("Error: \(error)")
            } else if let ayuda {
                Text(ayuda)
                    .font(V4CuentaLetra.filaDetalle)
                    .foregroundStyle(c.tx3)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
    }
}

private struct V4CuentaAltoDeHojaKey: PreferenceKey {
    static var defaultValue: CGFloat = 0
    static func reduce(value: inout CGFloat, nextValue: () -> CGFloat) { value = max(value, nextValue()) }
}

/// La hoja de la lámina 152: fondo de pantalla, esquinas de 28 y el alto de su contenido (con letra de accesibilidad, alta).
struct V4CuentaHoja<Contenido: View>: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    @State private var alto: CGFloat = 480
    @ViewBuilder var contenido: () -> Contenido

    var body: some View {
        let c: V4Colores = piel.v4
        let detentes: Set<PresentationDetent> = tamanoLetra.isAccessibilitySize
            ? [.large]
            : [.height(DetentesHojaR8.altoDeAjuste(contenido: alto)), .large]
        ScrollView {
            contenido()
                .padding(.horizontal, V4Espacio.margen)
                .padding(.top, V4Espacio.s8)
                .padding(.bottom, V4Espacio.s4)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(
                    GeometryReader { (g: GeometryProxy) in
                        Color.clear.preference(key: V4CuentaAltoDeHojaKey.self, value: g.size.height)
                    }
                )
        }
        .scrollBounceBehavior(.basedOnSize)
        .scrollDismissesKeyboard(.interactively)
        .onPreferenceChange(V4CuentaAltoDeHojaKey.self) { alto = $0 + 12 }
        .background(c.bg.ignoresSafeArea())
        .presentationDetents(detentes)
        .presentationDragIndicator(.visible)
        .presentationCornerRadius(V4Radio.xl)
        .presentationBackground(c.bg)
    }
}
