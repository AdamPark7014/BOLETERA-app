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

/// Fondo de acceso: negro con un resplandor dorado arriba a la derecha y otro, más tenue, abajo a la izquierda (la
/// atmósfera de una sala de noche). Cubre TODA la pantalla, también las áreas seguras de los lados (en un teléfono
/// acostado el degradado terminaba en una costura vertical bajo el área segura).
struct FondoAcceso: View {
    var body: some View {
        ZStack {
            Color.black
            RadialGradient(
                colors: [Color(hex: 0x3A2F22), Color(hex: 0x120F0B), Color.black.opacity(0)],
                center: .topTrailing,
                startRadius: 0,
                endRadius: 520
            )
            RadialGradient(
                colors: [Color(hex: 0x241C13), Color.black.opacity(0)],
                center: .bottomLeading,
                startRadius: 0,
                endRadius: 420
            )
        }
        .ignoresSafeArea()
        .allowsHitTesting(false)
        .accessibilityHidden(true)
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
///
/// El acomodo lo decide `MarcoAcceso`: en teléfono el botón «Entrar» y el enlace de alta quedan fijos abajo (nunca bajo el
/// pliegue ni tapados por el teclado); acostado, marca y formulario en dos columnas; en iPad, una columna de ancho fijo.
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
    /// «¿Olvidaste tu contraseña?» con el correo vacío: se enfoca el correo y se explica con un texto de apoyo (no un error).
    @State private var ayudaOlvide = false
    @FocusState private var enfoque: AuthCampo?

    /// La persona del equipo cuya sesión venció; `nil` en la pantalla de siempre.
    private var vencida: SesionVencidaInfo? { sesion.sesionVencidaInfo }

    private var errCorreo: String? {
        tocoCorreo ? ValidadorRegistro.errorCorreo(correo) : nil
    }

    private var errClave: String? {
        tocoClave ? ValidadorRegistro.errorTexto(contrasena, falta: "Escribe tu contraseña.") : nil
    }

    var body: some View {
        MarcoAcceso(
            marca: { (cabecera: CabeceraAuth) in marcaEntrar(cabecera) },
            formulario: { accesos },
            acciones: { (compacto: Bool) in acciones(compacto: compacto) }
        )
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

    /// Logo con el nombre, título y el mensaje (el del servidor o el aviso), siempre arriba.
    private func marcaEntrar(_ cabecera: CabeceraAuth) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            MarcaAcceso(cabecera: cabecera)
            if cabecera != .minima {
                Text(vencida == nil ? "Tu lugar\nte espera" : TextosSesionVencida.titulo)
                    .font(vencida == nil && cabecera == .completa ? Tipo.display : Tipo.titulo)
                    .foregroundStyle(piel.tinta)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.top, Esp.m)
                    .accessibilityAddTraits(.isHeader)
            }
            MensajeAcceso(
                cabecera: cabecera,
                intro: vencida.map { TextosSesionVencida.texto(perfil: $0.perfil) } ?? "Entra para ver y mostrar tus boletos.",
                error: modelo.error, aviso: modelo.aviso
            )
            .padding(.top, Esp.s)
        }
    }

    /// Apple y Google arriba y luego el formulario.
    private var accesos: some View {
        VStack(alignment: .leading, spacing: 0) {
            bloqueSocial
            formulario.padding(.top, Esp.s)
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

    private var formulario: some View {
        VStack(alignment: .leading, spacing: Esp.m) {
            CampoAcceso(
                id: .correo, identificador: "auth-entrar-correo", enfoque: $enfoque,
                titulo: "Correo", texto: $correo, marcador: "tucorreo@ejemplo.com",
                teclado: .emailAddress, contenido: .username, mayusculas: .never,
                error: errCorreo,
                ayuda: ayudaOlvide ? "Escribe tu correo y toca «¿Olvidaste tu contraseña?» otra vez." : nil,
                siguiente: .contrasena,
                alPerderEnfoque: { if !correo.isEmpty { tocoCorreo = true } }
            )
            CampoAcceso(
                id: .contrasena, identificador: "auth-entrar-contrasena", enfoque: $enfoque,
                titulo: "Contraseña", texto: $contrasena, marcador: "Tu contraseña",
                contenido: .password, mayusculas: .never, error: errClave, segura: true,
                alPerderEnfoque: { if !contrasena.isEmpty { tocoClave = true } },
                alAceptar: { entrar() }
            )
            HStack {
                Spacer(minLength: 0)
                Button(action: olvide) {
                    Text("¿Olvidaste tu contraseña?")
                        .font(Tipo.secundarioSemi)
                        .foregroundStyle(piel.acento)
                        .multilineTextAlignment(.trailing)
                        .frame(minHeight: Alto.toque)
                        .contentShape(Rectangle())
                }
                .buttonStyle(EstiloPresionado())
                .accessibilityIdentifier("auth-entrar-olvide")
            }
        }
    }

    /// «Entrar» y, debajo, «¿Primera vez? Crea tu cuenta» (no se le ofrece a quien ya tiene cuenta y solo venció su sesión).
    /// Con el teclado abierto en un teléfono el enlace se aparta y queda «Entrar».
    private func acciones(compacto: Bool) -> some View {
        VStack(spacing: Esp.s) {
            BotonBT(titulo: "Entrar", cargando: modelo.ocupado, accion: entrar)
                .accessibilityIdentifier("auth-entrar-boton")
            if vencida == nil && !compacto {
                enlaceCrearCuenta
            }
        }
    }

    private var enlaceCrearCuenta: some View {
        Button(action: alCrearCuenta) {
            (Text("¿Primera vez? ").foregroundStyle(piel.tintaSuave)
                + Text("Crea tu cuenta").foregroundStyle(piel.acento))
                .font(Tipo.secundarioSemi)
                .multilineTextAlignment(.center)
                .frame(maxWidth: .infinity, minHeight: Alto.toque)
                .contentShape(Rectangle())
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityLabel("¿Primera vez? Crea tu cuenta")
        .accessibilityIdentifier("auth-entrar-crear-cuenta")
    }

    private func limpiarMensajes() {
        ayudaOlvide = false
        if modelo.error != nil { modelo.error = nil }
        if modelo.aviso != nil { modelo.aviso = nil }
    }

    private func entrar() {
        tocoCorreo = true
        tocoClave = true
        ayudaOlvide = false
        guard ValidadorRegistro.errorCorreo(correo) == nil, !contrasena.isEmpty, !modelo.ocupado else {
            Haptica.aviso()
            return
        }
        let c = correo.trimmingCharacters(in: .whitespacesAndNewlines)
        let p = contrasena
        Task { await modelo.entrar(sesion: sesion, correo: c, contrasena: p) }
    }

    /// Sin un correo válido no hay a dónde mandar las instrucciones: se enfoca el campo del correo (un toque, no tres) y la
    /// contraseña NO se marca con un error que nadie provocó. Con un correo ya escrito pero mal puesto, el campo lo explica.
    private func olvide() {
        guard ValidadorRegistro.correoValido(correo) else {
            tocoClave = false
            tocoCorreo = !correo.isEmpty
            ayudaOlvide = correo.isEmpty
            enfoque = .correo
            Haptica.aviso()
            return
        }
        ayudaOlvide = false
        let c = correo.trimmingCharacters(in: .whitespacesAndNewlines)
        Task {
            if await modelo.olvideContrasena(sesion: sesion, correo: c) {
                modelo.aviso = "Si el correo existe, te enviamos instrucciones. Revisa tu bandeja y la carpeta de spam."
                Haptica.exito()
            }
        }
    }
}
