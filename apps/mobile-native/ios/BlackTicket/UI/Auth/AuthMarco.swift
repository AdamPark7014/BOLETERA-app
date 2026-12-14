import SwiftUI

// El marco común de Entrar y Crear cuenta (ronda 3 del capataz, AUTH-01 a AUTH-10): decide cómo se reparte la pantalla
// según la ventana real, ancla el botón principal abajo en teléfono, esconde el enlace de alta con el teclado, achica la
// cabecera con el teclado o la letra grande y centra el campo enfocado sobre el teclado. Todo lo que decide está en
// `AuthDisposicion` (funciones puras).

// MARK: Centrar el campo enfocado

private struct CentrarCampoClave: EnvironmentKey {
    static let defaultValue: (AuthCampo) -> Void = { (_: AuthCampo) in }
}

extension EnvironmentValues {
    /// Pide al marco que desplace el formulario para dejar el campo a la vista sobre el teclado.
    var centrarCampo: (AuthCampo) -> Void {
        get { self[CentrarCampoClave.self] }
        set { self[CentrarCampoClave.self] = newValue }
    }
}

private struct VentanaAccesoClave: PreferenceKey {
    static let defaultValue = CGSize.zero

    static func reduce(value: inout CGSize, nextValue: () -> CGSize) {
        let siguiente = nextValue()
        if siguiente.width > 0 { value = siguiente }
    }
}

// MARK: Marca (logo y nombre)

/// El logo con el nombre «Black Ticket» al lado, en un renglón.
struct MarcaAcceso: View {
    @Environment(\.piel) private var piel
    let cabecera: CabeceraAuth

    var body: some View {
        HStack(spacing: Esp.s) {
            LogoMarca(lado: AuthDisposicion.ladoLogo(cabecera))
            Text("Black Ticket")
                .font(cabecera == .completa ? Tipografia.titulo(.grande) : Tipografia.titulo(.subtitulo))
                .foregroundStyle(piel.tinta)
                .lineLimit(2)
                .fixedSize(horizontal: false, vertical: true)
        }
        .accessibilityElement(children: .combine)
        .accessibilityLabel("Black Ticket")
    }
}

/// Franja del mensaje (el del servidor, un aviso o el texto de apoyo). Con el teclado abierto solo sale si hay un error o un
/// aviso: el texto de apoyo no le quita sitio al formulario.
struct MensajeAcceso: View {
    let cabecera: CabeceraAuth
    let intro: String
    var error: String? = nil
    var aviso: String? = nil
    var altoMin: CGFloat = Esp.xxl + Esp.l

    var body: some View {
        if cabecera == .minima {
            if error != nil || aviso != nil {
                ZonaMensaje(intro: intro, error: error, aviso: aviso, altoMin: 0)
            }
        } else {
            ZonaMensaje(intro: intro, error: error, aviso: aviso, altoMin: altoMin)
        }
    }
}

// MARK: Campo

/// Campo de texto de las pantallas de acceso. Como `CampoBT`, pero: el marcador va a 4.5:1 (AUTH-06), el borde de foco gana
/// al del error (AUTH-10), el enfoque lo lleva la pantalla (`FocusState` de `AuthCampo`) para poder enfocar un campo desde el
/// código, al enfocarse se centra sobre el teclado (AUTH-01) y lleva su identificador de accesibilidad.
struct CampoAcceso: View {
    @Environment(\.piel) private var piel
    @Environment(\.centrarCampo) private var centrar

    let id: AuthCampo
    let identificador: String
    var enfoque: FocusState<AuthCampo?>.Binding
    let titulo: String
    @Binding var texto: String
    var marcador = ""
    var teclado: UIKeyboardType = .default
    var contenido: UITextContentType? = nil
    var mayusculas: TextInputAutocapitalization = .sentences
    var error: String? = nil
    var ayuda: String? = nil
    var prefijo: String? = nil
    var segura = false
    var formato: ((String) -> String)? = nil
    /// El campo al que pasa el foco con la tecla «Siguiente».
    var siguiente: AuthCampo? = nil
    var alPerderEnfoque: (() -> Void)? = nil
    var alAceptar: (() -> Void)? = nil

    @State private var visible = false

    private var enfocado: Bool { enfoque.wrappedValue == id }

    private var colorMarcador: Color {
        Color(hex: AuthDisposicion.marcadorLegible(sobre: piel.hex.superficie))
    }

    private func colorBorde(_ borde: BordeCampo) -> Color {
        switch borde {
        case .reposo: return piel.borde
        case .foco: return piel.acento
        case .error: return piel.peligro
        }
    }

    private var etiquetaDeTecla: SubmitLabel {
        if alAceptar != nil { return .go }
        return siguiente != nil ? .next : .done
    }

    var body: some View {
        let borde: BordeCampo = AuthDisposicion.borde(enfocado: enfocado, hayError: error != nil)
        VStack(alignment: .leading, spacing: Esp.s) {
            Text(titulo)
                .font(Tipo.secundarioSemi)
                .foregroundStyle(piel.tintaSuave)
            HStack(spacing: Esp.s) {
                if let prefijo {
                    Text(prefijo).font(Tipo.cuerpoSemi).foregroundStyle(piel.tinta)
                }
                entrada
                if segura {
                    Button { visible.toggle() } label: {
                        Image(systemName: visible ? "eye.slash.fill" : "eye.fill")
                            .foregroundStyle(piel.tintaSuave)
                            .frame(width: Alto.toque, height: Alto.toque)
                    }
                    .accessibilityLabel(visible ? "Ocultar contraseña" : "Mostrar contraseña")
                    .accessibilityIdentifier(identificador + "-mostrar")
                }
            }
            .padding(.horizontal, Esp.m)
            .frame(minHeight: Alto.campo)
            .background(piel.superficie, in: RoundedRectangle(cornerRadius: Radio.campo, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: Radio.campo, style: .continuous)
                    .stroke(colorBorde(borde), lineWidth: AuthDisposicion.grosor(borde))
            )
            .contentShape(Rectangle())
            .onTapGesture { enfoque.wrappedValue = id }
            if let error {
                Label {
                    Text(error).font(Tipo.secundario)
                } icon: {
                    Image(systemName: "exclamationmark.circle.fill").font(.system(size: 14))
                }
                .foregroundStyle(piel.peligro)
                .accessibilityLabel("Error: \(error)")
            } else if let ayuda {
                Text(ayuda).font(Tipo.secundario).foregroundStyle(piel.tintaSuave)
            }
        }
        .id(id)
        .onChange(of: texto) { (_: String, nuevo: String) in
            if let formato {
                let f: String = formato(nuevo)
                if f != nuevo { texto = f }
            }
        }
        .onChange(of: enfoque.wrappedValue) { (anterior: AuthCampo?, nuevo: AuthCampo?) in
            if nuevo == id { centrar(id) }
            if anterior == id && nuevo != id { alPerderEnfoque?() }
        }
    }

    @ViewBuilder
    private var entrada: some View {
        let ayudaMarcador: Text = Text(marcador).foregroundStyle(colorMarcador)
        Group {
            if segura && !visible {
                SecureField("", text: $texto, prompt: ayudaMarcador)
            } else {
                TextField("", text: $texto, prompt: ayudaMarcador)
            }
        }
        .focused(enfoque, equals: id)
        .font(Tipo.cuerpo)
        .foregroundStyle(piel.tinta)
        .keyboardType(teclado)
        .textContentType(contenido)
        .textInputAutocapitalization(segura ? .never : mayusculas)
        .autocorrectionDisabled(segura || teclado == .emailAddress)
        .submitLabel(etiquetaDeTecla)
        .onSubmit {
            if let alAceptar {
                alAceptar()
            } else if let siguiente {
                enfoque.wrappedValue = siguiente
            }
        }
        .accessibilityLabel(titulo)
        .accessibilityIdentifier(identificador)
    }
}

// MARK: Marco

/// Reparte la pantalla de acceso. `marca` es la cabecera, `formulario` los campos y `acciones` el botón principal (y el
/// enlace de alta, que se aparta con el teclado: el parámetro dice si el teclado está abierto en un teléfono).
@MainActor
struct MarcoAcceso<Marca: View, Formulario: View, Acciones: View>: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoLetra

    let marca: (CabeceraAuth) -> Marca
    let formulario: () -> Formulario
    let acciones: (Bool) -> Acciones

    /// Hasta que se mide, se supone un iPhone de pie: el primer cuadro nunca queda vacío.
    @State private var ventana = CGSize(width: 390, height: 844)
    @State private var teclado = false

    init(
        @ViewBuilder marca: @escaping (CabeceraAuth) -> Marca,
        @ViewBuilder formulario: @escaping () -> Formulario,
        @ViewBuilder acciones: @escaping (Bool) -> Acciones
    ) {
        self.marca = marca
        self.formulario = formulario
        self.acciones = acciones
    }

    var body: some View {
        let forma: FormaAuth = AuthDisposicion.forma(ancho: ventana.width, alto: ventana.height)
        let cabecera: CabeceraAuth = AuthDisposicion.cabecera(
            forma: forma, letraGrande: Adaptable.esLetraGrande(tamanoLetra), tecladoVisible: teclado)
        ZStack {
            FondoAcceso()
            ScrollViewReader { (proxy: ScrollViewProxy) in
                disposicion(forma: forma, cabecera: cabecera)
                    .environment(\.centrarCampo, { (campo: AuthCampo) in
                        centrar(campo, con: proxy, ancla: AuthDisposicion.ancla(forma: forma))
                    })
            }
        }
        // La ventana se mide SIN el teclado: que se abra no cambia el acomodo (un iPad acostado no pasa a «teléfono»).
        .background(
            GeometryReader { (geo: GeometryProxy) in
                Color.clear.preference(key: VentanaAccesoClave.self, value: geo.size)
            }
            .ignoresSafeArea(.keyboard)
        )
        .onPreferenceChange(VentanaAccesoClave.self) { (nueva: CGSize) in
            if nueva.width > 0 && nueva != ventana { ventana = nueva }
        }
        .siguiendoTeclado($teclado)
    }

    private func centrar(_ campo: AuthCampo, con proxy: ScrollViewProxy, ancla: UnitPoint) {
        DispatchQueue.main.asyncAfter(deadline: .now() + AuthDisposicion.esperaCentrado) {
            withAnimation(.easeOut(duration: 0.2)) {
                proxy.scrollTo(campo, anchor: ancla)
            }
        }
    }

    // MARK: Disposiciones

    @ViewBuilder
    private func disposicion(forma: FormaAuth, cabecera: CabeceraAuth) -> some View {
        switch forma {
        case .telefono:
            telefono(forma: forma, cabecera: cabecera)
        case .telefonoAcostado:
            acostado(forma: forma, cabecera: cabecera)
        case .tabletaVertical:
            tableta(cabecera: cabecera, horizontal: false)
        case .tabletaHorizontal:
            tableta(cabecera: cabecera, horizontal: true)
        }
    }

    /// Una columna: cabecera y formulario se desplazan; el botón principal queda fijo abajo.
    private func telefono(forma: FormaAuth, cabecera: CabeceraAuth) -> some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Esp.m) {
                marca(cabecera)
                formulario()
            }
            .padding(.horizontal, Esp.margenForma)
            .padding(.top, Esp.s)
            .padding(.bottom, Esp.m)
            .frame(maxWidth: Adaptable.anchoForma, alignment: .topLeading)
            .frame(maxWidth: .infinity, alignment: .top)
        }
        .scrollDismissesKeyboard(.interactively)
        .scrollBounceBehavior(.basedOnSize)
        .safeAreaInset(edge: .bottom, spacing: 0) {
            barraAnclada(forma: forma, horizontal: Esp.margenForma)
        }
    }

    /// Teléfono acostado: la marca a la izquierda y el formulario, con su propio desplazamiento, a la derecha.
    private func acostado(forma: FormaAuth, cabecera: CabeceraAuth) -> some View {
        HStack(alignment: .top, spacing: Esp.xl) {
            ScrollView {
                marca(cabecera)
                    .padding(.top, Esp.s)
                    .frame(maxWidth: .infinity, alignment: .topLeading)
            }
            .scrollBounceBehavior(.basedOnSize)
            .frame(maxWidth: .infinity)
            ScrollView {
                formulario()
                    .padding(.top, Esp.s)
                    .padding(.bottom, Esp.m)
                    .frame(maxWidth: .infinity, alignment: .topLeading)
            }
            .scrollDismissesKeyboard(.interactively)
            .scrollBounceBehavior(.basedOnSize)
            .frame(maxWidth: AuthDisposicion.anchoColumna)
            .safeAreaInset(edge: .bottom, spacing: 0) {
                barraAnclada(forma: forma, horizontal: 0)
            }
        }
        .padding(.horizontal, Esp.margenForma)
    }

    /// iPad: una columna de ancho fijo y centrada; el botón y el enlace de alta pegados bajo el formulario.
    private func tableta(cabecera: CabeceraAuth, horizontal: Bool) -> some View {
        ScrollView {
            Group {
                if horizontal {
                    HStack(alignment: .center, spacing: Esp.xl) {
                        marca(cabecera)
                            .frame(maxWidth: .infinity, alignment: .leading)
                        columnaTableta
                    }
                    .frame(maxWidth: Adaptable.anchoContenido)
                } else {
                    VStack(alignment: .leading, spacing: Esp.l) {
                        marca(cabecera)
                        columnaTableta
                    }
                    .frame(maxWidth: AuthDisposicion.anchoColumna)
                }
            }
            .padding(.horizontal, Esp.margenForma)
            .padding(.vertical, Esp.l)
            .frame(maxWidth: .infinity, minHeight: ventana.height, alignment: .center)
        }
        .scrollDismissesKeyboard(.interactively)
        .scrollBounceBehavior(.basedOnSize)
    }

    private var columnaTableta: some View {
        VStack(alignment: .leading, spacing: Esp.l) {
            formulario()
            acciones(false)
        }
        .frame(maxWidth: AuthDisposicion.anchoColumna)
    }

    /// El botón principal (y el enlace de alta) fijos sobre el borde de abajo, encima del teclado cuando está abierto.
    private func barraAnclada(forma: FormaAuth, horizontal: CGFloat) -> some View {
        let ocultarEnlace: Bool = !AuthDisposicion.mostrarEnlaceAlta(forma: forma, tecladoVisible: teclado)
        return VStack(spacing: Esp.s) {
            acciones(ocultarEnlace)
        }
        .padding(.horizontal, horizontal)
        .padding(.top, Esp.s)
        .padding(.bottom, Esp.s)
        .frame(maxWidth: .infinity)
        .background(piel.fondo.ignoresSafeArea(edges: .bottom))
        .overlay(alignment: .top) { Rectangle().fill(piel.borde).frame(height: 1) }
    }
}
