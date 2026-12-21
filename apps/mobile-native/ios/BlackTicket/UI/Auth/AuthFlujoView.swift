import SwiftUI
import UIKit

/// Todo lo que se ve sin sesión: Entrar y Crear cuenta. Sistema v4 (láminas 24 a 26): el color de la piel del comprador (Noche por
/// omisión, Marfil si se eligió), letra Archivo ancha y Geist, botón principal plano y campos en tarjeta blanca o grafito.
@MainActor
struct AuthFlujoView: View {
    @Environment(SessionStore.self) private var sesion
    @Environment(\.scenePhase) private var fase
    @Environment(\.piel) private var piel

    @State private var creando = false
    /// El código que se mandó al correo y se espera: lo abren Entrar (con código) y Crear cuenta. La pantalla del código se
    /// apila encima de la que lo pidió; «Atrás» o «Cambiar correo» vuelven a ella.
    @State private var codigo: CodigoModelo? = AuthFlujoView.codigoDeCaptura()

    /// Solo en la compilación de pruebas y cuando el guion de capturas lo pide (`-BT_VISTA_CODIGO 1`): abre la pantalla del código con
    /// un correo de muestra, sin pedir un código al servidor, para fotografiarla (el guion no puede recibir códigos). En un teléfono
    /// de verdad (TestFlight y tiendas) no existe: devuelve `nil`.
    private static func codigoDeCaptura() -> CodigoModelo? {
        #if DEBUG
        guard UserDefaults.standard.bool(forKey: "BT_VISTA_CODIGO") else { return nil }
        return CodigoModelo(correo: "correo@ejemplo.com", deAlta: true, vigenciaSegundos: 600)
        #else
        return nil
        #endif
    }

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
        .tint(piel.v4.goldText)
        // La piel y el esquema vienen de `RootView` (`conPiel(.comprador)`): Noche si la persona no eligió otra apariencia, Marfil si
        // la eligió. El fondo, el botón de Apple y el de Google siguen esa piel (antes todo esto era negro fijo).
        // Apple y Google salen solo si el servidor dice que los atiende (`app/config`). Se pregunta al abrir Entrar y cada vez que
        // la app vuelve al frente; sin señal se queda lo último que se supo (y, sin nada que saber, los botones no salen).
        .task { await DisponibilidadSocial.compartida.refrescarConReintentos(api: sesion.api) }
        .onChange(of: fase) { _, nueva in
            if nueva == .active { Task { await DisponibilidadSocial.compartida.refrescar(api: sesion.api) } }
        }
    }
}

/// Fondo de acceso: el fondo del sistema v4 de la piel (grafito casi negro en Noche, gris perla en Marfil). Cubre TODA la pantalla,
/// también las áreas seguras de los lados (en un teléfono acostado terminaba en una costura vertical bajo el área segura).
struct FondoAcceso: View {
    @Environment(\.piel) private var piel

    var body: some View {
        piel.v4.bg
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
    var centrado = false

    var body: some View {
        ZStack(alignment: centrado ? .top : .topLeading) {
            if let error {
                BannerAviso(texto: error, tipo: .error, tamano: 14)
            } else if let aviso {
                BannerAviso(texto: aviso, tipo: AvisoDeEntradaRonda8.esDeSesionVencida(aviso) ? .aviso : .exito, tamano: 14)
            } else {
                Text(intro).v4(V4Rol.cuerpo).foregroundStyle(piel.v4.tx2)
                    .multilineTextAlignment(centrado ? .center : .leading)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .frame(maxWidth: .infinity, minHeight: altoMin, alignment: centrado ? .top : .topLeading)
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
            heroe: AnyView(HeroeEntrar(titulo: tituloEntrar)),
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

    /// El título grande de Entrar (en el héroe, o bajo el logo cuando no hay héroe).
    private var tituloEntrar: String {
        vencida == nil ? "Tu lugar\nte espera" : TextosSesionVencida.titulo
    }

    /// Logo con el nombre, título y el mensaje (el del servidor o el aviso), siempre arriba. Con el héroe (teléfono de pie) el logo y el
    /// título van en él; aquí solo queda el mensaje cuando hay un error, un aviso o la sesión venció (el texto de apoyo de siempre baja
    /// bajo Apple y Google, como en la lámina 24).
    private func marcaEntrar(_ cabecera: CabeceraAuth) -> some View {
        ConHeroe { (conHeroe: Bool) in
            VStack(alignment: .leading, spacing: 0) {
                if conHeroe {
                    if vencida != nil || modelo.error != nil || modelo.aviso != nil {
                        mensajeEntrar(cabecera)
                    } else {
                        Color.clear.frame(height: 0)
                    }
                } else {
                    MarcaAcceso(cabecera: cabecera)
                    if cabecera != .minima {
                        V4TextoSinCortes(
                            tituloEntrar, rol: vencida == nil && cabecera == .completa ? V4Rol.display : V4Rol.titulo,
                            maxLineas: 3, minimo: 0.5)
                            .foregroundStyle(piel.v4.tx)
                            .padding(.top, Esp.m)
                            .accessibilityAddTraits(.isHeader)
                    }
                    mensajeEntrar(cabecera)
                        .padding(.top, Esp.s)
                    // Acostado, Apple y Google van aquí, bajo el título: la columna de los campos cabe sin desplazar.
                    bloqueSocial(lateral: true)
                }
            }
        }
    }

    /// El texto de apoyo de Entrar (o el mensaje del servidor, o el aviso).
    private func mensajeEntrar(_ cabecera: CabeceraAuth) -> some View {
        MensajeAcceso(
            cabecera: cabecera,
            intro: vencida.map { TextosSesionVencida.texto(perfil: $0.perfil) }
                ?? (modo == .codigo
                    ? "Escribe tu correo y te mandamos un código para entrar."
                    : "Entra con tu correo y tu contraseña."),
            error: modelo.error, aviso: modelo.aviso,
            esencial: vencida != nil
        )
    }

    /// Apple y Google arriba y luego el formulario (acostado, Apple y Google van en la columna de la marca).
    private var accesos: some View {
        VStack(alignment: .leading, spacing: 0) {
            bloqueSocial(lateral: false)
            // Con el héroe, el texto de apoyo va aquí, bajo «o» y encima del campo (lámina 24).
            ConHeroe { (conHeroe: Bool) in
                if conHeroe && vencida == nil && modelo.error == nil && modelo.aviso == nil {
                    mensajeEntrar(CabeceraAuth.completa)
                        .padding(.bottom, Esp.s)
                }
            }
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
            // «Entrar con contraseña» a la derecha, bajo el campo (lámina 24).
            enlaceDeModo(
                titulo: "Entrar con contraseña", identificador: "auth-entrar-modo-contrasena", destino: .contrasena,
                alineacion: .trailing)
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
                .font(AuthLetra.enlace)
                .foregroundStyle(piel.v4.goldText)
                .multilineTextAlignment(.trailing)
                .frame(minHeight: Alto.toque)
                .contentShape(Rectangle())
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityIdentifier("auth-entrar-olvide")
    }

    /// El texto que cambia de código a contraseña y al revés. Conserva el correo escrito.
    private func enlaceDeModo(
        titulo: String, identificador: String, destino: ModoEntrada, alineacion: Alignment = .leading
    ) -> some View {
        Button {
            modoElegido = destino
            modelo.error = nil
            modelo.aviso = nil
            ayudaOlvide = false
            tocoClave = false
        } label: {
            Text(titulo)
                .font(AuthLetra.enlace)
                .foregroundStyle(piel.v4.goldText)
                .frame(maxWidth: alineacion == .trailing ? CGFloat.infinity : nil, minHeight: Alto.toque, alignment: alineacion)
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
                V4Boton(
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
            (Text("¿Primera vez? ").font(V4Rol.etiqueta.font).foregroundStyle(piel.v4.tx3)
                + Text("Crea tu cuenta").font(AuthLetra.enlace).foregroundStyle(piel.v4.tx))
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
