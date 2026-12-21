import AuthenticationServices
import Observation
import SwiftUI
import UIKit

// Apple y Google por dentro: las hojas del sistema que dan la prueba de identidad. Lo que se puede probar sin
// ventanas (nonce, PKCE, errores, el orden del flujo) está en `Data/SocialAuth.swift` y `Data/GoogleOAuth.swift`.
//
// - Apple: `ASAuthorizationController` con `request.nonce = sha256(nonce)`. El nonce del servidor se manda TAL CUAL
//   a `POST /auth/apple`; el token de Apple trae el hash y el servidor acepta las dos formas.
// - Google: SIN SDK. `ASWebAuthenticationSession` abre Google con OAuth2 + PKCE; el código que regresa por el
//   esquema `com.googleusercontent.apps.<id>` se canjea en `oauth2.googleapis.com/token` por el ID token. El nonce
//   va en la solicitud y Google lo copia al token.

/// Qué proveedores se ofrecen. Un botón se esconde si el servidor dijo `false` en `social` de `GET app/config`, si la
/// compilación no trae el cliente de iOS de Google, o si al intentar entrar el servidor contestó 503
/// `SOCIAL_LOGIN_NOT_CONFIGURED` (esto último solo en esta sesión: el servidor puede configurarse después). Sin dato (un
/// servidor anterior que no manda `social`, sin respuesta de red o primer arranque) el botón SALE: ese servidor puede tener
/// Google y Apple bien configurados y esconderlos dejaba a Adam sin entrar (20-12-2026). Lo último que dijo el servidor se
/// recuerda en el teléfono, para que Entrar salga ya armado al abrir la app y no brinque cuando llega la respuesta.
@MainActor
@Observable
final class DisponibilidadSocial {
    static let compartida = DisponibilidadSocial()

    static let claveGoogle = "social_servidor_google"
    static let claveApple = "social_servidor_apple"

    /// Lo que el servidor dijo la última vez que contestó (`nil` = no lo dijo).
    private(set) var servidor: ConfigSocial
    /// Los que contestaron 503 al intentar entrar: no salen en esta sesión.
    private(set) var ocultosEnSesion: Set<ProveedorSocial> = []
    @ObservationIgnored private let clienteGoogle: Bool
    @ObservationIgnored private let almacen: UserDefaults

    init(clientIdGoogle: String = Configuracion.googleIosClientId, almacen: UserDefaults = .standard) {
        self.clienteGoogle = GoogleOAuth.estaConfigurado(clientId: clientIdGoogle)
        self.almacen = almacen
        self.servidor = ConfigSocial(
            google: almacen.object(forKey: DisponibilidadSocial.claveGoogle) as? Bool,
            apple: almacen.object(forKey: DisponibilidadSocial.claveApple) as? Bool
        )
    }

    var google: Bool { clienteGoogle && servidor.google != false && !ocultosEnSesion.contains(.google) }
    var apple: Bool { servidor.apple != false && !ocultosEnSesion.contains(.apple) }

    func disponible(_ proveedor: ProveedorSocial) -> Bool {
        proveedor == .google ? google : apple
    }

    /// Los proveedores que se dibujan, en el orden de la pantalla (Apple arriba). Con `solo` (sesión vencida) únicamente ese.
    func visibles(solo: ProveedorSocial? = nil) -> [ProveedorSocial] {
        [ProveedorSocial.apple, ProveedorSocial.google].filter { disponible($0) && (solo == nil || solo == $0) }
    }

    /// La respuesta del servidor. Un dato que no trae se olvida (vuelve a «sin dato»: el botón sale).
    func aplicar(_ config: ConfigSocial) {
        servidor = config
        guardar(config.google, DisponibilidadSocial.claveGoogle)
        guardar(config.apple, DisponibilidadSocial.claveApple)
    }

    private func guardar(_ valor: Bool?, _ clave: String) {
        if let valor { almacen.set(valor, forKey: clave) } else { almacen.removeObject(forKey: clave) }
    }

    /// Pregunta al servidor. Sin señal o con un error se queda lo último que se supo (y, sin nada, los botones salen).
    /// `true` si el servidor contestó.
    @discardableResult
    func refrescar(api: ApiClient) async -> Bool {
        guard let config = await api.configSocial() else { return false }
        aplicar(config)
        return true
    }

    /// Al abrir Entrar: pregunta y, si no hubo respuesta (sin señal al arrancar), lo vuelve a intentar un par de veces.
    func refrescarConReintentos(api: ApiClient, esperas: [Double] = [3, 8]) async {
        if await refrescar(api: api) { return }
        for espera in esperas {
            try? await Task.sleep(nanoseconds: UInt64(espera * 1_000_000_000))
            if Task.isCancelled { return }
            if await refrescar(api: api) { return }
        }
    }

    /// El servidor contestó 503 `SOCIAL_LOGIN_NOT_CONFIGURED` al intentar entrar: ese botón ya no sale en esta sesión.
    func ocultar(_ proveedor: ProveedorSocial) {
        ocultosEnSesion.insert(proveedor)
    }

    /// Los métodos de reconfirmación que esta compilación sabe usar (la contraseña y el código al correo siempre).
    var metodosDeReauth: Set<MetodoReauth> {
        var metodos: Set<MetodoReauth> = [.contrasena, .codigo]
        if google { metodos.insert(.google) }
        if apple { metodos.insert(.apple) }
        return metodos
    }

    var hayAlguno: Bool { google || apple }
}

/// La ventana donde se presentan las hojas de Apple y Google.
@MainActor
enum VentanaActual {
    static func ventana() -> UIWindow {
        let escenas = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        let activa = escenas.first(where: { $0.activationState == .foregroundActive }) ?? escenas.first
        if let llave = activa?.windows.first(where: { $0.isKeyWindow }) { return llave }
        if let primera = activa?.windows.first { return primera }
        if let escena = activa { return UIWindow(windowScene: escena) }
        return UIWindow()
    }
}

/// Reanuda una continuación UNA sola vez, aunque dos caminos (el regreso y un fallo al abrir) lleguen a la vez.
private final class UnaVez<Valor>: @unchecked Sendable {
    private let cerrojo = NSLock()
    private var continuacion: CheckedContinuation<Valor, Never>?

    init(_ continuacion: CheckedContinuation<Valor, Never>) {
        self.continuacion = continuacion
    }

    func resumir(_ valor: Valor) {
        cerrojo.lock()
        let pendiente = continuacion
        continuacion = nil
        cerrojo.unlock()
        pendiente?.resume(returning: valor)
    }
}

// MARK: Pedir la prueba (nonce → proveedor)

/// Los dos primeros pasos de Apple o Google para una pantalla: pide el nonce al servidor y abre la hoja del proveedor.
/// Lo usan Entrar, Crear cuenta y la reconfirmación de «Eliminar mi cuenta».
@MainActor
enum PruebaDeProveedor {
    static func obtener(_ proveedor: ProveedorSocial, sesion: SessionStore) async -> ResultadoProveedor {
        switch proveedor {
        case .apple:
            let apple = ProveedorApple()
            return await SocialAuth.obtenerPrueba(
                proveedor: .apple,
                pedirNonce: { try await sesion.nonceSocial() },
                pedirToken: { nonce in await apple.pedirPrueba(nonce: nonce) }
            )
        case .google:
            let google = ProveedorGoogle()
            return await SocialAuth.obtenerPrueba(
                proveedor: .google,
                pedirNonce: { try await sesion.nonceSocial() },
                pedirToken: { nonce in await google.pedirPrueba(nonce: nonce) }
            )
        }
    }
}

// MARK: Apple

@MainActor
final class ProveedorApple: NSObject, ASAuthorizationControllerDelegate, ASAuthorizationControllerPresentationContextProviding {
    private var continuacion: CheckedContinuation<ResultadoProveedor, Never>?
    private var controlador: ASAuthorizationController?
    private var nonce = ""

    func pedirPrueba(nonce: String) async -> ResultadoProveedor {
        self.nonce = nonce
        let peticion = ASAuthorizationAppleIDProvider().createRequest()
        peticion.requestedScopes = [.fullName, .email]
        // Apple copia este valor en el token: el hash del nonce, no el nonce.
        peticion.nonce = CriptoSocial.sha256Hex(nonce)
        let controlador = ASAuthorizationController(authorizationRequests: [peticion])
        controlador.delegate = self
        controlador.presentationContextProvider = self
        self.controlador = controlador
        return await withCheckedContinuation { (continuacion: CheckedContinuation<ResultadoProveedor, Never>) in
            self.continuacion = continuacion
            controlador.performRequests()
        }
    }

    private func terminar(_ resultado: ResultadoProveedor) {
        let pendiente = continuacion
        continuacion = nil
        controlador = nil
        pendiente?.resume(returning: resultado)
    }

    func authorizationController(controller: ASAuthorizationController, didCompleteWithAuthorization authorization: ASAuthorization) {
        guard let credencial = authorization.credential as? ASAuthorizationAppleIDCredential,
              let datos = credencial.identityToken,
              let token = String(data: datos, encoding: .utf8), !token.isEmpty else {
            terminar(.falla("No pudimos verificar tu cuenta de Apple. Inténtalo de nuevo."))
            return
        }
        // El nombre solo llega la primera vez que la persona entra con esta cuenta de Apple.
        terminar(.listo(PruebaSocial(
            proveedor: .apple, idToken: token, nonce: nonce,
            nombre: credencial.fullName?.givenName, apellido: credencial.fullName?.familyName
        )))
    }

    func authorizationController(controller: ASAuthorizationController, didCompleteWithError error: Error) {
        if let e = error as? ASAuthorizationError, e.code == .canceled {
            terminar(.cancelado)
        } else {
            terminar(.falla("No pudimos entrar con Apple. Inténtalo de nuevo."))
        }
    }

    func presentationAnchor(for controller: ASAuthorizationController) -> ASPresentationAnchor {
        VentanaActual.ventana()
    }
}

// MARK: Google

@MainActor
final class ProveedorGoogle: NSObject, ASWebAuthenticationPresentationContextProviding {

    private enum Regreso {
        case url(URL)
        case cancelado
        case falla(String)
    }

    private var sesionWeb: ASWebAuthenticationSession?
    private static let mensajeGeneral = "No pudimos entrar con Google. Inténtalo de nuevo."

    func pedirPrueba(nonce: String) async -> ResultadoProveedor {
        let clientId = Configuracion.googleIosClientId
        guard let solicitud = GoogleOAuth.armarSolicitud(
            clientId: clientId, nonce: nonce,
            verificador: CriptoSocial.aleatorio(bytes: 32), estado: CriptoSocial.aleatorio(bytes: 16)
        ) else {
            return .falla(ErroresSociales.mensajeNoDisponible(.google))
        }
        switch await abrir(solicitud) {
        case .cancelado:
            return .cancelado
        case .falla(let mensaje):
            return .falla(mensaje)
        case .url(let url):
            switch GoogleOAuth.leerRegreso(url, estadoEsperado: solicitud.estado) {
            case .cancelado:
                return .cancelado
            case .falla(let mensaje):
                return .falla(mensaje)
            case .codigo(let codigo):
                return await canjear(codigo, solicitud: solicitud, clientId: clientId, nonce: nonce)
            }
        }
    }

    private func abrir(_ solicitud: SolicitudGoogle) async -> Regreso {
        await withCheckedContinuation { (continuacion: CheckedContinuation<Regreso, Never>) in
            let unaVez = UnaVez<Regreso>(continuacion)
            // El regreso de Google no corre en el actor principal: no toca nada de la clase.
            let mensaje = ProveedorGoogle.mensajeGeneral
            let sesion = ASWebAuthenticationSession(url: solicitud.url, callbackURLScheme: solicitud.esquema) { url, error in
                if let url {
                    unaVez.resumir(.url(url))
                } else if let e = error as? ASWebAuthenticationSessionError, e.code == .canceledLogin {
                    unaVez.resumir(.cancelado)
                } else {
                    unaVez.resumir(.falla(mensaje))
                }
            }
            sesion.presentationContextProvider = self
            sesion.prefersEphemeralWebBrowserSession = false
            self.sesionWeb = sesion
            if !sesion.start() {
                unaVez.resumir(.falla(mensaje))
            }
        }
    }

    /// Canjea el código por el ID token (`POST oauth2.googleapis.com/token`, sin secreto: va el `code_verifier`).
    private func canjear(_ codigo: String, solicitud: SolicitudGoogle, clientId: String, nonce: String) async -> ResultadoProveedor {
        var peticion = URLRequest(url: GoogleOAuth.direccionToken)
        peticion.httpMethod = "POST"
        peticion.timeoutInterval = 20
        peticion.setValue("application/x-www-form-urlencoded", forHTTPHeaderField: "Content-Type")
        peticion.setValue("application/json", forHTTPHeaderField: "Accept")
        peticion.httpBody = GoogleOAuth.cuerpoDelCanje(clientId: clientId, codigo: codigo, solicitud: solicitud)
        // Sin caché ni cookies: la respuesta trae el token.
        let sesion = URLSession(configuration: .ephemeral)
        defer { sesion.finishTasksAndInvalidate() }
        do {
            let (datos, respuesta) = try await sesion.data(for: peticion)
            guard let http = respuesta as? HTTPURLResponse, (200..<300).contains(http.statusCode),
                  let token = GoogleOAuth.leerIdToken(datos) else {
                return .falla(ProveedorGoogle.mensajeGeneral)
            }
            return .listo(PruebaSocial(proveedor: .google, idToken: token, nonce: nonce))
        } catch is CancellationError {
            return .cancelado
        } catch {
            if let e = error as? URLError, e.code == .cancelled { return .cancelado }
            return .falla(SocialAuth.mensajeSinConexion)
        }
    }

    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        VentanaActual.ventana()
    }
}
