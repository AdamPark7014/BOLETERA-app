import SwiftUI

/// Todo lo que se ve sin sesión: Entrar y Crear cuenta. Fondo negro con brillo dorado, la marca de siempre.
struct AuthFlujoView: View {
    @State private var creando = false

    var body: some View {
        NavigationStack {
            EntrarView(alCrearCuenta: { creando = true })
                .navigationDestination(isPresented: $creando) {
                    CrearCuentaView()
                }
        }
        .tint(Marca.doradoSuave)
    }
}

/// Fondo de acceso: negro con un resplandor dorado que se apaga antes del borde.
struct FondoAcceso: View {
    var body: some View {
        ZStack(alignment: .top) {
            Color.black.ignoresSafeArea()
            RadialGradient(
                colors: [Color(hex: 0x3A2F22), Color(hex: 0x120F0B), Color.black],
                center: .topTrailing,
                startRadius: 0,
                endRadius: 520
            )
            .frame(height: 560)
            .ignoresSafeArea(edges: .top)
            .allowsHitTesting(false)
        }
    }
}

/// Cuadro dorado con la «B» de la marca.
struct LogoMarca: View {
    var lado: CGFloat = 56

    var body: some View {
        Text("B")
            .font(.custom(Tipografia.Familia.condExtrabold, fixedSize: lado * 0.62))
            .foregroundStyle(Color.black)
            .frame(width: lado, height: lado)
            .background(Marca.dorado, in: RoundedRectangle(cornerRadius: lado * 0.25, style: .continuous))
            .accessibilityHidden(true)
    }
}

/// Franja con el mensaje del servidor o un aviso, bajo el título. Mide lo mismo con o sin mensaje (`altoMin`) para que
/// un error nunca baje los campos ni el botón.
struct ZonaMensaje: View {
    @Environment(\.piel) private var piel
    let intro: String
    var error: String? = nil
    var aviso: String? = nil
    var altoMin: CGFloat = Esp.xxl + Esp.l

    var body: some View {
        ZStack(alignment: .topLeading) {
            if let error {
                BannerAviso(texto: error, tipo: .error, tamano: 14)
            } else if let aviso {
                BannerAviso(texto: aviso, tipo: .exito, tamano: 14)
            } else {
                Text(intro).font(Tipo.cuerpo).foregroundStyle(piel.tintaSuave)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .frame(maxWidth: .infinity, minHeight: altoMin, alignment: .topLeading)
        .animation(.easeInOut(duration: 0.15), value: error)
        .animation(.easeInOut(duration: 0.15), value: aviso)
    }
}

/// Entrar: correo, contraseña y dos salidas («¿Olvidaste tu contraseña?» y «Crea tu cuenta»).
/// Los errores salen por campo, después de tocarlo o de intentar entrar; el botón nunca se apaga.
@MainActor
struct EntrarView: View {
    @Environment(SessionStore.self) private var sesion
    @Environment(\.piel) private var piel

    let alCrearCuenta: () -> Void

    @State private var modelo = AuthModelo()
    @State private var correo = ""
    @State private var contrasena = ""
    @State private var tocoCorreo = false
    @State private var tocoClave = false
    @State private var avisoOlvide: String?

    /// La persona del equipo cuya sesión venció; `nil` en la pantalla de siempre.
    private var vencida: SesionVencidaInfo? { sesion.sesionVencidaInfo }

    private var errCorreo: String? {
        if let avisoOlvide { return avisoOlvide }
        return tocoCorreo ? ValidadorRegistro.errorCorreo(correo) : nil
    }

    private var errClave: String? {
        tocoClave ? ValidadorRegistro.errorTexto(contrasena, falta: "Escribe tu contraseña.") : nil
    }

    var body: some View {
        ZStack {
            FondoAcceso()
            GeometryReader { geo in
                let medidas = MedidasBT(geo)
                ScrollView {
                    // Una columna con tope de ancho (iPhone vertical, ventana angosta); dos paneles si hay ancho
                    // y está acostado: la marca a un lado y el formulario al otro.
                    Group {
                        if medidas.dosPaneles {
                            dosColumnas(alto: geo.size.height)
                        } else {
                            unaColumna(alto: geo.size.height)
                        }
                    }
                    .padding(.horizontal, Esp.margenForma)
                    .frame(maxWidth: .infinity, alignment: .top)
                }
                .scrollDismissesKeyboard(.interactively)
            }
        }
        .navigationBarHidden(true)
        .onAppear {
            if let vencida {
                // Sesión vencida de alguien del equipo: su correo ya puesto y el texto de su interfaz (no un aviso verde).
                if correo.isEmpty, let c = vencida.correo { correo = c }
            } else if let aviso = sesion.avisoDeEntrada {
                modelo.aviso = aviso
            }
        }
        // El mensaje del servidor es del intento anterior: en cuanto se corrige algo, deja de verse.
        .onChange(of: correo) { _, _ in limpiarMensajes() }
        .onChange(of: contrasena) { _, _ in limpiarMensajes() }
    }

    // MARK: Disposición

    /// Logo, título y el mensaje (el del servidor o el aviso), siempre arriba.
    private var cabecera: some View {
        VStack(alignment: .leading, spacing: 0) {
            LogoMarca().padding(.top, Esp.xl)
            Text(vencida == nil ? "Tu lugar\nte espera" : TextosSesionVencida.titulo)
                .font(vencida == nil ? Tipo.display : Tipo.titulo)
                .foregroundStyle(piel.tinta)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.top, Esp.m)
                .accessibilityAddTraits(.isHeader)
            ZonaMensaje(
                intro: vencida.map { TextosSesionVencida.texto(perfil: $0.perfil) } ?? "Entra para ver y mostrar tus boletos.",
                error: modelo.error, aviso: modelo.aviso
            )
            .padding(.top, Esp.s)
        }
    }

    /// Apple y Google arriba, luego el formulario y el botón Entrar.
    private var accesos: some View {
        VStack(alignment: .leading, spacing: 0) {
            bloqueSocial
            formulario.padding(.top, Esp.s)
            BotonBT(titulo: "Entrar", cargando: modelo.ocupado, accion: entrar)
                .padding(.top, Esp.l)
        }
    }

    /// Apple y Google. Con la sesión vencida, solo el proveedor con el que había entrado (y nada si entró con correo).
    @ViewBuilder private var bloqueSocial: some View {
        if let vencida {
            if let proveedor = vencida.proveedorSocial {
                BloqueSocialView(modelo: modelo, solo: proveedor)
            }
        } else {
            BloqueSocialView(modelo: modelo)
        }
    }

    private func unaColumna(alto: CGFloat) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            cabecera
            accesos.padding(.top, Esp.m)
            Spacer(minLength: Esp.l)
            pie.padding(.bottom, Esp.m)
        }
        .frame(maxWidth: Adaptable.anchoForma, minHeight: alto, alignment: .topLeading)
    }

    private func dosColumnas(alto: CGFloat) -> some View {
        HStack(alignment: .top, spacing: Esp.xl) {
            cabecera
                .frame(maxWidth: .infinity, alignment: .topLeading)
            VStack(alignment: .leading, spacing: 0) {
                accesos.padding(.top, Esp.xl)
                Spacer(minLength: Esp.l)
                pie.padding(.bottom, Esp.m)
            }
            .frame(maxWidth: Adaptable.anchoFormaPanel, minHeight: alto, alignment: .topLeading)
        }
        .frame(maxWidth: Adaptable.anchoContenido, alignment: .topLeading)
    }

    private var formulario: some View {
        VStack(alignment: .leading, spacing: Esp.m) {
            CampoBT(
                titulo: "Correo", texto: $correo, marcador: "tucorreo@ejemplo.com",
                teclado: .emailAddress, contenido: .username, mayusculas: .never,
                error: errCorreo,
                alPerderEnfoque: { if !correo.isEmpty { tocoCorreo = true } },
                alAceptar: nil
            )
            CampoBT(
                titulo: "Contraseña", texto: $contrasena, marcador: "Tu contraseña",
                contenido: .password, mayusculas: .never, error: errClave, segura: true,
                alPerderEnfoque: { if !contrasena.isEmpty { tocoClave = true } },
                alAceptar: { entrar() }
            )
            HStack {
                Spacer()
                Button(action: olvide) {
                    Text("¿Olvidaste tu contraseña?")
                        .font(Tipo.secundarioSemi)
                        .foregroundStyle(piel.acento)
                        .frame(minHeight: Alto.toque)
                        .contentShape(Rectangle())
                }
                .buttonStyle(EstiloPresionado())
            }
        }
    }

    /// «¿Primera vez? Crea tu cuenta»: no se le ofrece a quien ya tiene cuenta y solo venció su sesión.
    @ViewBuilder private var pie: some View {
        if vencida == nil { pieCrearCuenta }
    }

    private var pieCrearCuenta: some View {
        HStack(spacing: Esp.mini) {
            Spacer()
            Text("¿Primera vez?").font(Tipo.secundario).foregroundStyle(piel.tintaSuave)
            Button(action: alCrearCuenta) {
                Text("Crea tu cuenta")
                    .font(Tipo.secundarioSemi)
                    .foregroundStyle(piel.acento)
                    .frame(minHeight: Alto.toque)
                    .contentShape(Rectangle())
            }
            .buttonStyle(EstiloPresionado())
            Spacer()
        }
    }

    private func limpiarMensajes() {
        avisoOlvide = nil
        if modelo.error != nil { modelo.error = nil }
        if modelo.aviso != nil { modelo.aviso = nil }
    }

    private func entrar() {
        tocoCorreo = true
        tocoClave = true
        avisoOlvide = nil
        guard ValidadorRegistro.errorCorreo(correo) == nil, !contrasena.isEmpty, !modelo.ocupado else {
            Haptica.aviso()
            return
        }
        let c = correo.trimmingCharacters(in: .whitespacesAndNewlines)
        let p = contrasena
        Task { await modelo.entrar(sesion: sesion, correo: c, contrasena: p) }
    }

    private func olvide() {
        guard ValidadorRegistro.correoValido(correo) else {
            tocoCorreo = true
            avisoOlvide = "Escribe tu correo y vuelve a tocar «¿Olvidaste tu contraseña?»."
            Haptica.aviso()
            return
        }
        let c = correo.trimmingCharacters(in: .whitespacesAndNewlines)
        Task {
            if await modelo.olvideContrasena(sesion: sesion, correo: c) {
                modelo.aviso = "Si el correo existe, te enviamos instrucciones. Revisa tu bandeja y la carpeta de spam."
                Haptica.exito()
            }
        }
    }
}
