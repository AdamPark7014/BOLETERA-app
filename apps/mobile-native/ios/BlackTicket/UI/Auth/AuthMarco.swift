import SwiftUI

// El marco común de Entrar y Crear cuenta (ronda 3 del capataz, AUTH-01 a AUTH-10; ronda 4, AUTH-R3-01 a -07): decide
// cómo se reparte la pantalla según la ventana real, ancla SOLO el botón principal abajo en un teléfono (el pie mide lo
// justo y el enlace de alta va en línea, así no tapa «¿Olvidaste tu contraseña?»; acostado, el pie queda al pie de la
// columna del formulario y Apple y Google pasan a la columna de la marca), esconde el enlace de alta con el teclado, achica
// la cabecera con el teclado o la letra grande y centra el campo enfocado sobre el teclado. Todo lo que decide está en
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

private struct FormaAuthClave: EnvironmentKey {
    static let defaultValue: FormaAuth = .telefono
}

extension EnvironmentValues {
    /// La forma que el marco eligió para la ventana. Lo que el marco dibuja la lee con `SegunForma`.
    var formaAuth: FormaAuth {
        get { self[FormaAuthClave.self] }
        set { self[FormaAuthClave.self] = newValue }
    }
}

private struct TecladoAuthClave: EnvironmentKey {
    static let defaultValue = false
}

extension EnvironmentValues {
    /// El teclado está abierto sobre la pantalla de acceso (lo pone `MarcoAcceso`). Con él, lo que no es un campo cede su sitio.
    var tecladoAuth: Bool {
        get { self[TecladoAuthClave.self] }
        set { self[TecladoAuthClave.self] = newValue }
    }
}

/// Dibuja su contenido según la forma que eligió `MarcoAcceso`. El marco la pone en el entorno de lo que dibuja, no en el de
/// la pantalla que lo usa; por eso una pantalla que quiere acomodar sus campos según la forma lo hace con esta vista.
struct SegunForma<Contenido: View>: View {
    @Environment(\.formaAuth) private var forma
    let contenido: (FormaAuth) -> Contenido

    init(@ViewBuilder _ contenido: @escaping (FormaAuth) -> Contenido) {
        self.contenido = contenido
    }

    var body: some View {
        contenido(forma)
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
    @Environment(\.formaAuth) private var forma
    let cabecera: CabeceraAuth

    var body: some View {
        HStack(spacing: Esp.s) {
            LogoMarca(lado: AuthDisposicion.ladoLogo(cabecera, forma: forma))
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

/// Franja del mensaje (el del servidor, un aviso o el texto de apoyo). Con el teclado abierto en un teléfono solo sale si hay un
/// error o un aviso: el texto de apoyo no le quita sitio al formulario. Con letra grande el apoyo SÍ se ve (ronda 8, AUTH-R6-03;
/// `AuthDisposicion.mostrarApoyo`).
struct MensajeAcceso: View {
    @Environment(\.dynamicTypeSize) private var tamanoLetra

    let cabecera: CabeceraAuth
    let intro: String
    var error: String? = nil
    var aviso: String? = nil
    var altoMin: CGFloat = Esp.xxl
    /// El texto de apoyo explica algo que hay que saber (la sesión vencida): no se esconde con letra grande.
    var esencial = false

    var body: some View {
        let letraGrande: Bool = Adaptable.esLetraGrande(tamanoLetra)
        let hayMensaje: Bool = error != nil || aviso != nil
        if AuthDisposicion.mostrarApoyo(
            cabecera: cabecera, letraGrande: letraGrande, esencial: esencial, hayMensaje: hayMensaje) {
            // Con el teclado o con letra grande no se reserva alto: solo ocupa lo que dice.
            let reservar: Bool = cabecera != .minima && !letraGrande
            ZonaMensaje(intro: intro, error: error, aviso: aviso, altoMin: reservar ? altoMin : 0)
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
    @Environment(\.formaAuth) private var forma
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    /// Lado del glifo del ojo, escalado con la letra (el tope lo pone `AuthRonda8.ladoIconoOjo`).
    @ScaledMetric(relativeTo: .body) private var ladoOjoBase: CGFloat = AuthRonda8.ladoIconoOjoBase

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
    /// La ayuda responde a algo que la persona acaba de tocar: sale también en un teléfono acostado.
    var ayudaEsencial = false
    var prefijo: String? = nil
    var segura = false
    /// Limpia lo escrito (por ejemplo, dejar solo dígitos). Debe devolver el MISMO texto cuando ya está limpio: si el campo se
    /// reescribe a media captura, los dígitos que siguen se pierden (AUTH-R4-01).
    var formato: ((String) -> String)? = nil
    /// Cómo se ve lo escrito al salir del campo (el celular: «222 123 4567»). Al volver a entrar se deja otra vez sin formato.
    var formatoAlSalir: ((String) -> String)? = nil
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
            // AUTH-R7: con el ojo, el texto (o su marcador) queda al menos a 12 pt del botón; el glifo del ojo lleva tamaño propio
            // con tope (antes, con la letra máxima, medía más de 100 pt y el marcador tocaba el botón) y la zona táctil sigue en 48 pt.
            HStack(spacing: AuthRonda8.separacionDelCampo(segura: segura)) {
                if let prefijo {
                    Text(prefijo).font(Tipo.cuerpoSemi).foregroundStyle(piel.tinta)
                }
                entrada
                    .minimumScaleFactor(AuthRonda8.escalaMinimaCampo)
                if segura {
                    Button { visible.toggle() } label: {
                        Image(systemName: visible ? "eye.slash.fill" : "eye.fill")
                            .font(.system(size: AuthRonda8.ladoIconoOjo(escalado: ladoOjoBase), weight: .regular))
                            .foregroundStyle(piel.tintaSuave)
                            .frame(width: AuthRonda8.zonaToqueOjo, height: AuthRonda8.zonaToqueOjo)
                            .contentShape(Rectangle())
                    }
                    .fixedSize()
                    .layoutPriority(1)
                    .accessibilityLabel(visible ? "Ocultar contraseña" : "Mostrar contraseña")
                    .accessibilityIdentifier(identificador + "-mostrar")
                }
            }
            .padding(.horizontal, Esp.m)
            .frame(minHeight: AuthRonda8.altoCampo(forma: forma))
            .background(piel.superficie, in: RoundedRectangle(cornerRadius: Radio.campo, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: Radio.campo, style: .continuous)
                    .stroke(colorBorde(borde), lineWidth: AuthDisposicion.grosor(borde))
            )
            .contentShape(Rectangle())
            .onTapGesture { enfoque.wrappedValue = id }
            if let error {
                // AUTH-R6-02: el ícono crece con la letra pero con tope; antes, con la letra grande, el «!» salía gigante.
                ErrorDeCampo(texto: error)
            } else if let ayuda, AuthDisposicion.mostrarAyuda(forma: forma, esencial: ayudaEsencial) {
                Text(ayuda)
                    .font(Tipo.secundario)
                    .foregroundStyle(piel.tintaSuave)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        // AUTH-R5-01: cuando el campo se ancla ARRIBA del área visible (teléfono acostado o letra grande), su etiqueta lleva
        // aire encima: sin él quedaba pegada y cortada al borde de arriba. Va DENTRO del `id`, así el desplazamiento la respeta.
        .padding(.top, AuthRonda8.aireSuperiorCampo(forma: forma, letraGrande: Adaptable.esLetraGrande(tamanoLetra)))
        .id(id)
        .onChange(of: texto) { (_: String, nuevo: String) in
            // Solo con el campo en uso: el formato de salida (con espacios) no se deshace al aplicarlo.
            if let formato, enfocado {
                let f: String = formato(nuevo)
                if f != nuevo { texto = f }
            }
        }
        .onChange(of: enfoque.wrappedValue) { (anterior: AuthCampo?, nuevo: AuthCampo?) in
            if nuevo == id {
                limpiarAlEntrar()
                centrar(id)
            }
            if anterior == id && nuevo != id {
                acomodarAlSalir()
                alPerderEnfoque?()
            }
        }
    }

    /// Al entrar al campo se quita el formato de salida: así lo que se escribe después no se reacomoda en vivo.
    private func limpiarAlEntrar() {
        guard let formato else { return }
        let limpio: String = formato(texto)
        if limpio != texto { texto = limpio }
    }

    /// Al salir del campo se le da su formato de lectura («222 123 4567»).
    private func acomodarAlSalir() {
        guard let formatoAlSalir else { return }
        let acomodado: String = formatoAlSalir(texto)
        if acomodado != texto { texto = acomodado }
    }

    @ViewBuilder
    private var entrada: some View {
        // AUTH-R7-02: con letra de accesibilidad el marcador va en su versión corta y cabe entero (antes: «Crea una contra…»).
        let textoMarcador: String = AuthRonda8.marcador(marcador, letraGrande: Adaptable.esLetraGrande(tamanoLetra))
        let ayudaMarcador: Text = Text(textoMarcador).foregroundStyle(colorMarcador)
        // AUTH-R6-01: solo en la compilación de capturas (`-BT_PUNTOS_PROPIOS 1`; ver `AuthRonda8.puntosPropiosActivos`) el campo
        // seguro lleva el texto transparente y los puntos los dibuja SwiftUI encima (`PuntosDeClave`). En un teléfono de verdad
        // no hay capa propia: el campo del sistema trae sus puntos, su cursor y el autorrelleno, y nada se «encima» (Adam,
        // 20-12-2026).
        let puntosPropios: Bool = AuthRonda8.puntosPropiosActivos
            && AuthRonda8.mostrarPuntos(segura: segura, visible: visible, cantidad: texto.count)
        Group {
            if segura && !visible {
                SecureField("", text: $texto, prompt: ayudaMarcador)
            } else {
                TextField("", text: $texto, prompt: ayudaMarcador)
            }
        }
        .focused(enfoque, equals: id)
        .font(Tipo.cuerpo)
        .foregroundStyle(puntosPropios ? Color.clear : piel.tinta)
        // AUTH-R6: los puntos de la contraseña salían NEGROS sobre el campo casi negro (la captura con la contraseña escrita
        // parecía un campo vacío): el campo seguro los pinta con el esquema del sistema y no con `foregroundStyle`. Se le da
        // el esquema de la piel (oscuro en el comprador) para que el cursor y el teclado salgan del mismo esquema.
        .environment(\.colorScheme, piel.esquema)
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
        // El campo llena TODO el alto de la caja (56 pt o más con letra grande) y su contenido va centrado en ese alto: el
        // texto, los puntos y el marcador quedan en el mismo eje que el ojo (el `HStack` los centra a todos), y no cambian de
        // altura al mostrar u ocultar la contraseña (el campo seguro y el de texto miden distinto por sí solos). Los puntos
        // propios (solo en capturas) se dibujan sobre esa misma caja, no sobre el alto que cada campo quiera.
        .frame(maxWidth: .infinity, minHeight: AuthRonda8.altoCampo(forma: forma), alignment: .leading)
        .overlay(alignment: .leading) {
            if puntosPropios {
                PuntosDeClave(cantidad: texto.count)
            }
        }
    }
}

// MARK: Marco

/// Reparte la pantalla de acceso. `marca` es la cabecera, `formulario` los campos y `acciones` el botón principal y/o el
/// enlace de alta (el parámetro dice qué parte se pide: el pie fijo pide solo el botón, y el enlace se dibuja en línea).
@MainActor
struct MarcoAcceso<Marca: View, Formulario: View, Acciones: View>: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoLetra

    let marca: (CabeceraAuth) -> Marca
    let formulario: () -> Formulario
    let acciones: (ParteAcciones) -> Acciones
    /// AUTH-R7-03: la pantalla pide llevar un campo a la vista (el primer error tras tocar «Entrar» o «Continuar»), aunque el
    /// foco no cambie. Cada petición lleva un folio nuevo.
    let peticion: AuthRonda8.PeticionDesplazo?

    /// Hasta que se mide, se supone un iPhone de pie: el primer cuadro nunca queda vacío.
    @State private var ventana = CGSize(width: 390, height: 844)
    @State private var teclado = false

    init(
        peticion: AuthRonda8.PeticionDesplazo? = nil,
        @ViewBuilder marca: @escaping (CabeceraAuth) -> Marca,
        @ViewBuilder formulario: @escaping () -> Formulario,
        @ViewBuilder acciones: @escaping (ParteAcciones) -> Acciones
    ) {
        self.peticion = peticion
        self.marca = marca
        self.formulario = formulario
        self.acciones = acciones
    }

    var body: some View {
        let forma: FormaAuth = AuthDisposicion.forma(ancho: ventana.width, alto: ventana.height)
        let cabecera: CabeceraAuth = AuthDisposicion.cabecera(
            forma: forma, letraGrande: Adaptable.esLetraGrande(tamanoLetra), tecladoVisible: teclado)
        let letraGrande: Bool = Adaptable.esLetraGrande(tamanoLetra)
        ZStack {
            FondoAcceso()
            ScrollViewReader { (proxy: ScrollViewProxy) in
                disposicion(forma: forma, cabecera: cabecera)
                    .environment(\.centrarCampo, { (campo: AuthCampo) in
                        centrar(campo, con: proxy, ancla: AuthDisposicion.ancla(forma: forma, letraGrande: letraGrande))
                    })
                    .environment(\.formaAuth, forma)
                    .environment(\.tecladoAuth, teclado)
                    // AUTH-R7-03: al fallar el envío, el primer campo con error se ancla arriba del área visible (con el aire
                    // de su etiqueta) y queda por encima del pie fijo: «Escribe tu correo.» se lee completo.
                    .onChange(of: peticion) { (_: AuthRonda8.PeticionDesplazo?, nueva: AuthRonda8.PeticionDesplazo?) in
                        guard let nueva else { return }
                        centrar(nueva.campo, con: proxy, ancla: AuthDisposicion.ancla(forma: forma, letraGrande: letraGrande))
                    }
            }
        }
        // AUTH-R6-04: el marco ocupa SIEMPRE toda la ventana; el pie fijo se apoya en el borde de abajo (o sobre el teclado) y
        // no a media pantalla con un hueco negro debajo.
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        // Lo que se desplaza no choca con el reloj ni con las señales (AUTH-R3-05).
        .scrimBarraEstado()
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

    /// Una columna: cabecera, formulario y enlace de alta se desplazan; el botón principal queda fijo abajo. El pie mide solo
    /// el botón: `safeAreaInset` deja ese alto como margen inferior real del desplazamiento, así nada queda tapado.
    private func telefono(forma: FormaAuth, cabecera: CabeceraAuth) -> some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Esp.m) {
                marca(cabecera)
                formulario()
                accionesEnLinea(forma: forma)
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

    /// Teléfono acostado: la marca (con Apple y Google), angosta, a la izquierda y el formulario, con su propio
    /// desplazamiento, a la derecha. El botón principal va FIJO al pie de la columna del formulario: con el teclado abierto
    /// (la mitad de la altura) ya no queda debajo de él (AUTH-R5-01). El enlace de alta va en línea y se aparta con el teclado.
    /// La marca mide como mucho `anchoMarcaAcostado`: el resto es del formulario, y el correo y el celular no se cortan
    /// (AUTH-R5-02).
    private func acostado(forma: FormaAuth, cabecera: CabeceraAuth) -> some View {
        HStack(alignment: .top, spacing: Esp.xl) {
            ScrollView {
                // Aire arriba (AUTH-R4-02, AUTH-R6): acostado no hay barra de estado y el logo quedaba pegado al borde; ahora
                // queda a 24 pt como mínimo.
                marca(cabecera)
                    .padding(.top, AuthRonda8.margenSuperiorLogoAcostado)
                    .padding(.bottom, Esp.m)
                    .frame(maxWidth: .infinity, alignment: .topLeading)
            }
            .scrollBounceBehavior(.basedOnSize)
            .frame(maxWidth: AuthDisposicion.anchoMarcaAcostado)
            ScrollView {
                VStack(alignment: .leading, spacing: Esp.m) {
                    formulario()
                    accionesEnLinea(forma: forma)
                }
                .padding(.top, Esp.m)
                .padding(.bottom, Esp.m)
                .frame(maxWidth: .infinity, alignment: .topLeading)
            }
            .scrollDismissesKeyboard(.interactively)
            .scrollBounceBehavior(.basedOnSize)
            .safeAreaInset(edge: .bottom, spacing: 0) {
                barraAnclada(forma: forma, horizontal: 0)
            }
            .frame(maxWidth: AuthDisposicion.anchoColumna)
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
                    .frame(maxWidth: AuthRonda8.anchoColumnaTableta)
                }
            }
            .padding(.horizontal, Esp.margenForma)
            .padding(.vertical, Esp.l)
            // AUTH-R6-06: en iPad la letra sube dos pasos (hasta xxLarge) para que el formulario no parezca un teléfono
            // estirado; con una letra que ya es grande no cambia nada.
            .dynamicTypeSize(AuthRonda8.tamanoLetraTableta(tamanoLetra))
            .frame(maxWidth: .infinity, minHeight: ventana.height, alignment: .center)
        }
        .scrollDismissesKeyboard(.interactively)
        .scrollBounceBehavior(.basedOnSize)
    }

    /// El formulario de iPad sobre un panel propio (un tono más claro que el fondo y filo fino): ya no es una columna suelta
    /// sobre negro, y los campos se despegan del panel (AUTH-R3-08).
    private var columnaTableta: some View {
        VStack(alignment: .leading, spacing: Esp.l) {
            formulario()
            acciones(.todo)
        }
        .padding(Esp.xl)
        .frame(maxWidth: AuthRonda8.anchoColumnaTableta)
        .background(
            piel.tinta.opacity(0.04),
            in: RoundedRectangle(cornerRadius: Radio.tarjeta, style: .continuous)
        )
        .overlay(
            RoundedRectangle(cornerRadius: Radio.tarjeta, style: .continuous)
                .stroke(piel.borde, lineWidth: 1)
        )
    }

    /// Lo que va en línea al final del formulario según la forma y el teclado (el enlace de alta; en iPad, también el botón
    /// principal).
    @ViewBuilder
    private func accionesEnLinea(forma: FormaAuth) -> some View {
        if let parte = AuthDisposicion.accionesEnLinea(forma: forma, tecladoVisible: teclado) {
            acciones(parte)
        }
    }

    /// El botón principal fijo sobre el borde de abajo (encima del teclado cuando está abierto). Solo el botón: el enlace de
    /// alta va en línea, para que el pie mida lo justo.
    private func barraAnclada(forma: FormaAuth, horizontal: CGFloat) -> some View {
        let parte: ParteAcciones = AuthDisposicion.accionesEnPie(forma: forma) ?? .boton
        let relleno: CGFloat = AuthRonda8.rellenoBarra(forma: forma, letraGrande: Adaptable.esLetraGrande(tamanoLetra))
        return VStack(spacing: Esp.s) {
            acciones(parte)
        }
        .padding(.horizontal, horizontal)
        .padding(.top, relleno)
        .padding(.bottom, relleno)
        .frame(maxWidth: .infinity)
        .background(piel.fondo.ignoresSafeArea(edges: .bottom))
        .overlay(alignment: .top) { Rectangle().fill(piel.borde).frame(height: 1) }
        // AUTH-R6-03: lo que queda tras el pie se desvanece hacia el fondo: se lee como contenido que sigue, no como un corte.
        .overlay(alignment: .top) {
            if AuthRonda8.llevaDesvanecido(forma: forma) {
                DesvanecidoPie().offset(y: -AuthRonda8.altoDesvanecido)
            }
        }
    }
}
