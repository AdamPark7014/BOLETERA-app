import SwiftUI
import UIKit

/// Todo lo que se ve sin sesión: Entrar y Crear cuenta. Fondo negro con brillo dorado, la marca de siempre.
@MainActor
struct AuthFlujoView: View {
    @Environment(SessionStore.self) private var sesion
    @Environment(\.scenePhase) private var fase

    @State private var creando = false
    /// El código que se mandó al correo y se espera: lo abren Entrar (con código) y Crear cuenta. La pantalla del código se
    /// apila encima de la que lo pidió; «Atrás» o «Cambiar correo» vuelven a ella.
    @State private var codigo: CodigoModelo?

    var body: some View {
        NavigationStack {
            EntrarView(alCrearCuenta: { creando = true }, alCodigo: { (m: CodigoModelo) in codigo = m })
                .navigationDestination(isPresented: $creando) {
                    CrearCuentaView(alCodigo: { (m: CodigoModelo) in codigo = m })
                }
                .navigationDestination(item: $codigo) { (m: CodigoModelo) in
                    CodigoView(modelo: m)
                }
        }
        .tint(Marca.doradoSuave)
        // Estas pantallas son SIEMPRE oscuras (`FondoAcceso` es negro y el botón de Apple es el blanco del sistema): con la piel
        // Marfil del comprador la tinta oscura caía sobre el negro y el título y los textos no se leían. Se fuerza la piel Noche y el
        // esquema oscuro aquí adentro; el resto de la app sigue la apariencia que la persona eligió.
        .environment(\.piel, Pieles.comprador)
        .environment(\.colorScheme, .dark)
        .preferredColorScheme(.dark)
        // Apple y Google salen solo si el servidor dice que los atiende (`app/config`). Se pregunta al abrir Entrar y cada vez que
        // la app vuelve al frente; sin señal se queda lo último que se supo (y, sin nada que saber, los botones no salen).
        .task { await DisponibilidadSocial.compartida.refrescarConReintentos(api: sesion.api) }
        .onChange(of: fase) { _, nueva in
            if nueva == .active { Task { await DisponibilidadSocial.compartida.refrescar(api: sesion.api) } }
        }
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

/// El logo de la marca: el del ícono de la app, de frente y sin fondo (`LogoMarca` en `Assets.xcassets`, boleto negro con la
/// «B» dorada). Sin logo de prueba: si el activo faltara, se dibuja el boleto de Phosphor en oro, nunca una «B» suelta.
struct LogoMarca: View {
    var lado: CGFloat = 56

    /// La imagen se busca una sola vez.
    private static let imagenCanon: UIImage? = UIImage(named: "LogoMarca")

    var body: some View {
        if let imagen = Self.imagenCanon {
            Image(uiImage: imagen)
                .resizable()
                .scaledToFit()
                .frame(width: lado, height: lado)
                .accessibilityHidden(true)
        } else {
            IconoBT("ph_ticket", tam: lado * 0.8, relleno: true)
                .foregroundStyle(Marca.oro)
                .frame(width: lado, height: lado)
                .accessibilityHidden(true)
        }
    }
}

/// Franja con el mensaje del servidor o un aviso, bajo el título. Con `altoMin` mide lo mismo con o sin mensaje, para que un
/// error corto no baje los campos.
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
                BannerAviso(texto: aviso, tipo: AvisoDeEntradaRonda8.esDeSesionVencida(aviso) ? .aviso : .exito, tamano: 14)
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

/// Cómo se entra: con el código de 6 dígitos que llega al correo (lo principal, desde el 20-12-2026) o con la contraseña (la
/// alternativa: la usa el equipo —taquilla, puerta, promotor, admin— y quien ya tenía contraseña).
enum ModoEntrada: Equatable {
    case codigo
    case contrasena
}

/// Entrar: correo y «Enviar código» (lo principal); «Entrar con contraseña» abre la contraseña con «¿Olvidaste tu contraseña?».
/// Sale también «Crea tu cuenta». Los errores salen por campo, después de tocarlo o de intentar entrar; el botón nunca se apaga.
///
/// El acomodo lo decide `MarcoAcceso`: en teléfono el botón «Entrar» queda fijo abajo (nunca tapado por el teclado) y
/// «¿Olvidaste tu contraseña?» y el enlace de alta van en línea, a la vista; acostado, la marca con Apple y Google a un lado y
/// los campos al otro, con el botón fijo al pie de esa columna; en iPad, una columna de ancho fijo sobre un panel.
@MainActor
struct EntrarView: View {
    @Environment(SessionStore.self) private var sesion
    @Environment(\.piel) private var piel

    let alCrearCuenta: () -> Void
    /// Se llamó a `auth/code/request` y salió: la pantalla del código va encima.
    let alCodigo: (CodigoModelo) -> Void

    @State private var modelo = AuthModelo()
    /// Lo que eligió la persona; sin elegir, el código, salvo para quien venció su sesión del equipo (esas cuentas entran con
    /// contraseña).
    @State private var modoElegido: ModoEntrada?
    @State private var correo = ""
    @State private var contrasena = ""
    @State private var tocoCorreo = false
    @State private var tocoClave = false
    /// «¿Olvidaste tu contraseña?» con el correo vacío: se enfoca el correo y se explica con un texto de apoyo (no un error).
    @State private var ayudaOlvide = false
    /// AUTH-R7-03: al fallar «Entrar», el marco lleva el primer campo con error a la vista (aunque el foco ya estuviera ahí).
    @State private var peticion: AuthRonda8.PeticionDesplazo?
    @FocusState private var enfoque: AuthCampo?

    /// La persona del equipo cuya sesión venció; `nil` en la pantalla de siempre.
    private var vencida: SesionVencidaInfo? { sesion.sesionVencidaInfo }

    private var modo: ModoEntrada { modoElegido ?? (vencida != nil ? .contrasena : .codigo) }

    private var errCorreo: String? {
        tocoCorreo ? ValidadorRegistro.errorCorreo(correo) : nil
    }

    private var errClave: String? {
        tocoClave ? ValidadorRegistro.errorTexto(contrasena, falta: "Escribe tu contraseña.") : nil
    }

    var body: some View {
        MarcoAcceso(
            peticion: peticion,
            marca: { (cabecera: CabeceraAuth) in marcaEntrar(cabecera) },
            formulario: { accesos },
            acciones: { (parte: ParteAcciones) in botonesEntrar(parte) }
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
                intro: vencida.map { TextosSesionVencida.texto(perfil: $0.perfil) }
                    ?? (modo == .codigo
                        ? "Escribe tu correo y te mandamos un código para entrar."
                        : "Entra con tu correo y tu contraseña."),
                error: modelo.error, aviso: modelo.aviso,
                esencial: vencida != nil
            )
            .padding(.top, Esp.s)
            // Acostado, Apple y Google van aquí, bajo el título: la columna de los campos cabe sin desplazar.
            bloqueSocial(lateral: true)
        }
    }

    /// Apple y Google arriba y luego el formulario (acostado, Apple y Google van en la columna de la marca).
    private var accesos: some View {
        VStack(alignment: .leading, spacing: 0) {
            bloqueSocial(lateral: false)
            formulario.padding(.top, Esp.s)
        }
    }

    /// Apple y Google. Con la sesión vencida, solo el proveedor con el que había entrado (y nada si entró con correo).
    @ViewBuilder private func bloqueSocial(lateral: Bool) -> some View {
        if let vencida {
            if let proveedor = vencida.proveedorSocial {
                BloqueSocialAcceso(modelo: modelo, lateral: lateral, solo: proveedor)
            }
        } else {
            BloqueSocialAcceso(modelo: modelo, lateral: lateral)
        }
    }

    @ViewBuilder private var formulario: some View {
        if modo == .codigo {
            formularioCodigo
        } else {
            formularioContrasena
        }
    }

    /// Lo principal: solo el correo. El código llega ahí; sin contraseña que recordar.
    private var formularioCodigo: some View {
        VStack(alignment: .leading, spacing: Esp.s) {
            CampoAcceso(
                id: .correo, identificador: "auth-entrar-correo", enfoque: $enfoque,
                titulo: "Correo", texto: $correo, marcador: "tucorreo@ejemplo.com",
                teclado: .emailAddress, contenido: .emailAddress, mayusculas: .never,
                error: errCorreo,
                alPerderEnfoque: { if !correo.isEmpty { tocoCorreo = true } },
                alAceptar: { enviarCodigo() }
            )
            enlaceDeModo(titulo: "Entrar con contraseña", identificador: "auth-entrar-modo-contrasena", destino: .contrasena)
        }
    }

    /// La alternativa: correo y contraseña, con «¿Olvidaste tu contraseña?» pegado bajo el campo (AUTH-R3-03).
    private var formularioContrasena: some View {
        VStack(alignment: .leading, spacing: Esp.m) {
            CampoAcceso(
                id: .correo, identificador: "auth-entrar-correo", enfoque: $enfoque,
                titulo: "Correo", texto: $correo, marcador: "tucorreo@ejemplo.com",
                teclado: .emailAddress, contenido: .username, mayusculas: .never,
                error: errCorreo,
                // AUTH-R3-09: una sola frase que dice qué hacer (ver `AuthRonda8.ayudaOlvideSinCorreo`).
                ayuda: ayudaOlvide ? AuthRonda8.ayudaOlvideSinCorreo : nil,
                ayudaEsencial: true,
                siguiente: .contrasena,
                alPerderEnfoque: { if !correo.isEmpty { tocoCorreo = true } }
            )
            VStack(alignment: .leading, spacing: 0) {
                CampoAcceso(
                    id: .contrasena, identificador: "auth-entrar-contrasena", enfoque: $enfoque,
                    titulo: "Contraseña", texto: $contrasena, marcador: "Tu contraseña",
                    contenido: .password, mayusculas: .never, error: errClave, segura: true,
                    alPerderEnfoque: { if !contrasena.isEmpty { tocoClave = true } },
                    alAceptar: { entrar() }
                )
                // «Entrar con código» a la izquierda y «¿Olvidaste…?» a la derecha; con letra grande, uno bajo el otro.
                ViewThatFits(in: .horizontal) {
                    HStack(spacing: Esp.m) {
                        enlaceDeModo(titulo: "Entrar con código", identificador: "auth-entrar-modo-codigo", destino: .codigo)
                            .fixedSize()
                        Spacer(minLength: 0)
                        botonOlvide
                    }
                    VStack(alignment: .leading, spacing: 0) {
                        enlaceDeModo(titulo: "Entrar con código", identificador: "auth-entrar-modo-codigo", destino: .codigo)
                        botonOlvide
                    }
                }
            }
        }
    }

    private var botonOlvide: some View {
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

    /// El texto que cambia de código a contraseña y al revés. Conserva el correo escrito.
    private func enlaceDeModo(titulo: String, identificador: String, destino: ModoEntrada) -> some View {
        Button {
            modoElegido = destino
            modelo.error = nil
            modelo.aviso = nil
            ayudaOlvide = false
            tocoClave = false
        } label: {
            Text(titulo)
                .font(Tipo.secundarioSemi)
                .foregroundStyle(piel.acento)
                .frame(minHeight: Alto.toque, alignment: .leading)
                .contentShape(Rectangle())
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityIdentifier(identificador)
    }

    /// «Entrar» y/o «¿Primera vez? Crea tu cuenta» (no se le ofrece a quien ya tiene cuenta y solo venció su sesión). El marco
    /// pide solo el botón para el pie fijo y el enlace para ponerlo en línea; con el teclado abierto el enlace se aparta.
    private func botonesEntrar(_ parte: ParteAcciones) -> some View {
        VStack(spacing: Esp.s) {
            if parte != .enlace {
                // El mismo identificador en los dos modos: es «el botón principal de Entrar».
                BotonBT(
                    titulo: modo == .codigo ? "Enviar código" : "Entrar", cargando: modelo.ocupado,
                    accion: modo == .codigo ? enviarCodigo : entrar
                )
                .accessibilityIdentifier("auth-entrar-boton")
            }
            if parte != .boton && vencida == nil {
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

    /// «Enviar código»: valida el correo en el teléfono y pide el código. Si salió, la pantalla del código va encima.
    private func enviarCodigo() {
        tocoCorreo = true
        ayudaOlvide = false
        guard ValidadorRegistro.errorCorreo(correo) == nil, !modelo.ocupado else {
            if ValidadorRegistro.errorCorreo(correo) != nil {
                enfoque = .correo
                peticion = AuthRonda8.siguientePeticion(campo: .correo, anterior: peticion)
                Haptica.aviso()
            }
            return
        }
        let c = correo.trimmingCharacters(in: .whitespacesAndNewlines)
        Task {
            if let vigencia = await modelo.pedirCodigo(sesion: sesion, correo: c) {
                alCodigo(CodigoModelo(correo: c, deAlta: false, vigenciaSegundos: vigencia))
            }
        }
    }

    private func entrar() {
        tocoCorreo = true
        tocoClave = true
        ayudaOlvide = false
        guard ValidadorRegistro.errorCorreo(correo) == nil, !contrasena.isEmpty, !modelo.ocupado else {
            // El foco va al primer campo que falta: el marco lo desplaza a la vista y se lee su error (AUTH-R3-01). Además se
            // pide el desplazamiento por separado, porque con el foco ya puesto en ese campo el cambio de foco no lo mueve
            // (AUTH-R7-03).
            var conError = Set<AuthCampo>()
            if ValidadorRegistro.errorCorreo(correo) != nil { conError.insert(.correo) }
            if contrasena.isEmpty || ValidadorRegistro.errorTexto(contrasena, falta: "") != nil { conError.insert(.contrasena) }
            let primero: AuthCampo? = AuthRonda8.primerCampoConError(enOrden: AuthRonda8.ordenEntrar, conError: conError)
            if let primero { enfoque = primero }
            peticion = AuthRonda8.siguientePeticion(campo: primero, anterior: peticion)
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
        guard !AuthRonda8.olvidePideCorreo(correoValido: ValidadorRegistro.correoValido(correo)) else {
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
