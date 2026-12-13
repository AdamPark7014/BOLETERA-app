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
        .tint(Marca.dorado)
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
            .font(Tipografia.titulo(lado * 0.62))
            .foregroundStyle(Color.black)
            .frame(width: lado, height: lado)
            .background(Marca.dorado, in: RoundedRectangle(cornerRadius: lado * 0.25, style: .continuous))
            .accessibilityHidden(true)
    }
}

/// Entrar: correo, contraseña y dos salidas («¿Olvidaste tu contraseña?» y «Crea tu cuenta»).
@MainActor
struct EntrarView: View {
    @Environment(SessionStore.self) private var sesion
    @Environment(\.piel) private var piel

    let alCrearCuenta: () -> Void

    @State private var modelo = AuthModelo()
    @State private var correo = ""
    @State private var contrasena = ""
    @State private var olvidando = false

    private var puedeEntrar: Bool {
        ValidadorRegistro.correoValido(correo) && contrasena.count >= 1 && !modelo.ocupado
    }

    var body: some View {
        ZStack {
            FondoAcceso()
            ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    LogoMarca().padding(.top, 36)
                    encabezado.padding(.top, 20)
                    formulario.padding(.top, 28)
                    avisos.padding(.top, 12)
                    BotonPrincipal(titulo: "Entrar", cargando: modelo.ocupado, accion: entrar)
                        .disabled(!puedeEntrar)
                        .padding(.top, 12)
                    pie.padding(.top, 36)
                }
                .padding(.horizontal, 28)
                .padding(.bottom, 24)
            }
            .scrollDismissesKeyboard(.interactively)
        }
        .navigationBarHidden(true)
        .sheet(isPresented: $olvidando) {
            OlvideContrasenaHoja(correoInicial: correo)
        }
        .onAppear {
            if let aviso = sesion.avisoDeEntrada { modelo.aviso = aviso }
        }
    }

    private var encabezado: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("TU LUGAR\nTE ESPERA")
                .font(Tipografia.titulo(50))
                .foregroundStyle(piel.tinta)
                .lineSpacing(-4)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityAddTraits(.isHeader)
            Text("Entra con tu cuenta. Compradores, promotores y equipo usan la misma app.")
                .font(Tipografia.texto(16))
                .foregroundStyle(piel.tintaSuave)
                .fixedSize(horizontal: false, vertical: true)
        }
    }

    private var formulario: some View {
        VStack(alignment: .leading, spacing: 14) {
            CampoBT(
                titulo: "Correo", texto: $correo, marcador: "tucorreo@ejemplo.com",
                teclado: .emailAddress, contenido: .username, mayusculas: .never
            )
            CampoBT(
                titulo: "Contraseña", texto: $contrasena, marcador: "Tu contraseña",
                contenido: .password, mayusculas: .never, segura: true,
                alAceptar: { if puedeEntrar { entrar() } }
            )
            HStack {
                Spacer()
                BotonTexto(titulo: "¿Olvidaste tu contraseña?", color: Marca.doradoSuave) { olvidando = true }
            }
        }
    }

    @ViewBuilder
    private var avisos: some View {
        VStack(spacing: 8) {
            if let error = modelo.error {
                BannerAviso(texto: error, tipo: .error)
            }
            if let aviso = modelo.aviso {
                BannerAviso(texto: aviso, tipo: .aviso)
            }
        }
    }

    private var pie: some View {
        HStack(spacing: 4) {
            Spacer()
            Text("¿Primera vez?")
                .font(Tipografia.texto(15))
                .foregroundStyle(piel.tintaSuave)
            Button(action: alCrearCuenta) {
                Text("Crea tu cuenta")
                    .font(Tipografia.texto(15, .bold))
                    .foregroundStyle(Marca.doradoSuave)
                    .frame(minHeight: 44)
                    .contentShape(Rectangle())
            }
            .buttonStyle(EstiloPresionado())
            Spacer()
        }
    }

    private func entrar() {
        guard puedeEntrar else { return }
        let c = correo
        let p = contrasena
        Task { await modelo.entrar(sesion: sesion, correo: c, contrasena: p) }
    }
}

/// Hoja «¿Olvidaste tu contraseña?»: pide el correo y manda las instrucciones.
@MainActor
struct OlvideContrasenaHoja: View {
    @Environment(SessionStore.self) private var sesion
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar

    let correoInicial: String

    @State private var modelo = AuthModelo()
    @State private var correo = ""
    @State private var enviado = false

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            Text("Recupera tu contraseña")
                .font(Tipografia.texto(22, .bold))
                .foregroundStyle(piel.tinta)
                .padding(.top, 24)
            if enviado {
                BannerAviso(texto: "Si el correo existe, te enviamos instrucciones. Revisa tu bandeja y la carpeta de spam.", tipo: .exito)
                Spacer(minLength: 0)
                BotonPrincipal(titulo: "Listo") { cerrar() }
            } else {
                Text("Escribe el correo de tu cuenta y te mandamos cómo crear una contraseña nueva.")
                    .font(Tipografia.texto(15))
                    .foregroundStyle(piel.tintaSuave)
                CampoBT(
                    titulo: "Correo", texto: $correo, marcador: "tucorreo@ejemplo.com",
                    teclado: .emailAddress, contenido: .emailAddress, mayusculas: .never,
                    error: nil, alAceptar: enviar
                )
                if let error = modelo.error {
                    BannerAviso(texto: error, tipo: .error)
                }
                Spacer(minLength: 0)
                BotonPrincipal(titulo: "Enviar instrucciones", cargando: modelo.ocupado, accion: enviar)
                    .disabled(!ValidadorRegistro.correoValido(correo) || modelo.ocupado)
            }
        }
        .padding(.horizontal, 24)
        .padding(.bottom, 16)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .background(piel.fondo.ignoresSafeArea())
        .presentationDetents([.height(420), .large])
        .presentationDragIndicator(.visible)
        .onAppear { correo = correoInicial }
    }

    private func enviar() {
        guard ValidadorRegistro.correoValido(correo), !modelo.ocupado else { return }
        let c = correo
        Task {
            if await modelo.olvideContrasena(sesion: sesion, correo: c) {
                enviado = true
                Haptica.exito()
            }
        }
    }
}
