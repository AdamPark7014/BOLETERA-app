import CryptoKit
import Foundation

// Entrar con Apple y con Google. Contrato en `apps/api/src/modules/auth` (auth.controller, social-auth.service,
// social-proof.service y social-token.verifier). Gemelo de `data/SocialAuth.kt` de Android.
//
// Aquí NO hay pantallas ni SDK: solo lo que se puede probar sin red ni ventanas: leer las respuestas, traducir cada
// código de error a palabras, el orden del flujo (nonce → proveedor → servidor, con UN reintento si el servidor
// pide pruebas nuevas) y la parte criptográfica (sha256 del nonce de Apple, PKCE de Google).
//
// Los ID tokens y los nonces son credenciales: ningún `description` los imprime, así no acaban en un registro.

/// Quién da la prueba de identidad.
enum ProveedorSocial: String, Equatable, Sendable {
    case google
    case apple

    /// Cómo se dice en pantalla.
    var nombre: String { self == .google ? "Google" : "Apple" }

    /// Cuerpo de `provider` en `DELETE /auth/me`.
    var clave: String { rawValue }

    /// Ruta para entrar: `POST auth/google` o `POST auth/apple`.
    var rutaDeEntrada: String { "auth/\(rawValue)" }
}

/// Respuesta de `POST /auth/google|apple`: la sesión (que lee `SessionStore`) más dos avisos.
struct AccesoSocial: Equatable {
    /// La cuenta se creó ahora mismo con este proveedor.
    var cuentaNueva: Bool
    /// El proveedor se ligó a una cuenta cuyo correo NO estaba verificado: por seguridad el servidor le quitó la
    /// contraseña y cerró sus otras sesiones. Hay que avisarlo una vez.
    var contrasenaQuitada: Bool
}

/// La prueba que dejó el proveedor: el ID token y el nonce con el que se pidió. El nombre solo lo manda Apple, y
/// solo la primera vez que la persona entra con esa cuenta de Apple.
struct PruebaSocial: Equatable, CustomStringConvertible, CustomDebugStringConvertible {
    var proveedor: ProveedorSocial
    var idToken: String
    var nonce: String
    var nombre: String? = nil
    var apellido: String? = nil

    var description: String { "PruebaSocial(\(proveedor.rawValue), idToken=•••, nonce=•••)" }
    var debugDescription: String { description }
}

/// Lo que devuelve el paso del proveedor (Apple o Google).
enum ResultadoProveedor: Equatable {
    case listo(PruebaSocial)
    /// La persona cerró la hoja. No es un error: no se muestra nada.
    case cancelado
    case falla(String)
}

/// Qué hacer con un error de entrar (o de reconfirmar la cuenta) con Apple o Google.
struct ErrorSocial: Equatable {
    var mensaje: String
    /// Pedir nonce y token nuevos y probar otra vez (una sola vez).
    var reintentable = false
    /// 503: el API no tiene ese proveedor configurado. El botón se esconde.
    var ocultarBoton = false
}

enum SocialAuth {

    static let mensajeSinConexion = "No hay conexión. Revisa tu señal e inténtalo de nuevo."

    /// `POST /auth/google|apple` → la sesión más `isNewAccount` y `passwordRemoved`.
    static func leerAcceso(_ datos: Data) -> AccesoSocial {
        let objeto = (try? JSONSerialization.jsonObject(with: datos)) as? [String: Any]
        return AccesoSocial(
            cuentaNueva: (objeto?["isNewAccount"] as? Bool) ?? false,
            contrasenaQuitada: (objeto?["passwordRemoved"] as? Bool) ?? false
        )
    }

    /// `POST /auth/social/nonce` → `{ nonce, expiresInSeconds }`. El nonce se manda tal cual al servidor.
    static func leerNonce(_ datos: Data) throws -> String {
        let objeto = (try? JSONSerialization.jsonObject(with: datos)) as? [String: Any]
        let nonce = ((objeto?["nonce"] as? String) ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        guard !nonce.isEmpty else {
            throw ApiError(
                codigo: 502, mensaje: "El servidor no mandó el código de seguridad.",
                mensajeServidor: nil, razon: "NONCE_VACIO", codigoError: nil, reintentarEnSegundos: nil, cuerpo: nil
            )
        }
        return nonce
    }

    /// Los dos primeros pasos de cualquier uso de Apple o Google (entrar o reconfirmar la cuenta): pide el nonce al
    /// servidor y se lo pasa al proveedor. Nunca lanza: una falla de red o del servidor sale como `.falla` con su
    /// mensaje en palabras. El nonce de la prueba es el mismo que se le dio al proveedor.
    static func obtenerPrueba(
        proveedor: ProveedorSocial,
        pedirNonce: () async throws -> String,
        pedirToken: (_ nonce: String) async -> ResultadoProveedor
    ) async -> ResultadoProveedor {
        let nonce: String
        do {
            nonce = try await pedirNonce()
        } catch {
            return .falla(ErroresSociales.deFalla(error, proveedor: proveedor).mensaje)
        }
        let resultado = await pedirToken(nonce)
        if case .listo(let prueba) = resultado {
            var igual = prueba
            igual.nonce = nonce
            return .listo(igual)
        }
        return resultado
    }

    /// Cuerpo de `POST /auth/google|apple`. El nombre solo sale si Apple lo mandó.
    static func cuerpoDeEntrada(_ prueba: PruebaSocial) -> [String: Any] {
        var cuerpo: [String: Any] = ["idToken": prueba.idToken, "nonce": prueba.nonce]
        if let nombre = prueba.nombre?.trimmingCharacters(in: .whitespacesAndNewlines), !nombre.isEmpty {
            cuerpo["firstName"] = nombre
        }
        if let apellido = prueba.apellido?.trimmingCharacters(in: .whitespacesAndNewlines), !apellido.isEmpty {
            cuerpo["lastName"] = apellido
        }
        return cuerpo
    }
}

// MARK: Errores en palabras

enum ErroresSociales {

    /// ¿Sirve pedir un nonce y un token nuevos? Sí con `NONCE_*` (falta, no existe, ya se usó, caducó o no
    /// coincide), `INVALID_NONCE`, `ID_TOKEN_REUSED` e `ID_TOKEN_EXPIRED`. El código vale con cualquier estado
    /// HTTP: al reconfirmar la cuenta el servidor manda los mismos códigos con 403.
    static func esReintentable(_ codigo: String?) -> Bool {
        guard let c = codigo?.uppercased(), !c.isEmpty else { return false }
        return c.hasPrefix("NONCE_") || c == "INVALID_NONCE" || c == "ID_TOKEN_REUSED" || c == "ID_TOKEN_EXPIRED"
    }

    /// Lo que se dice cuando el servidor no atiende a ese proveedor (o la compilación no lo trae): con la salida, que es el
    /// correo (le mandamos un código; no hace falta contraseña). Nunca un código ni una palabra en inglés.
    static func mensajeNoDisponible(_ proveedor: ProveedorSocial) -> String {
        "Entrar con \(proveedor.nombre) no está disponible por ahora. Entra con tu correo: te mandamos un código."
    }

    static func deApi(_ e: ApiError, proveedor: ProveedorSocial) -> ErrorSocial {
        let codigo = e.codigoError?.uppercased()
        let nombre = proveedor.nombre
        if codigo == "SOCIAL_LOGIN_NOT_CONFIGURED" {
            // El API no tiene este proveedor configurado (503): el botón no debe volver a salir.
            return ErrorSocial(mensaje: mensajeNoDisponible(proveedor), ocultarBoton: true)
        }
        if esReintentable(codigo) {
            return ErrorSocial(mensaje: "No pudimos confirmar tu cuenta de \(nombre). Inténtalo de nuevo.", reintentable: true)
        }
        switch codigo ?? "" {
        case "INVALID_ID_TOKEN":
            return ErrorSocial(mensaje: "No pudimos verificar tu cuenta de \(nombre). Inténtalo de nuevo.")
        case "EMAIL_NOT_VERIFIED":
            return ErrorSocial(mensaje: "Tu correo de \(nombre) no está verificado. Verifícalo con \(nombre) e inténtalo de nuevo.")
        case "EMAIL_REQUIRED":
            return ErrorSocial(mensaje: "\(nombre) no nos compartió un correo verificado. Usa otra cuenta de \(nombre).")
        case "LINK_REQUIRES_PASSWORD":
            return ErrorSocial(mensaje: "Esta cuenta es del equipo de tu organización. Entra con tu correo y contraseña.")
        case "AMBIGUOUS_EMAIL":
            return ErrorSocial(mensaje: "Hay más de una cuenta con ese correo. Entra con tu contraseña o escribe a soporte.")
        case "IDENTITY_CONFLICT":
            return ErrorSocial(mensaje: "Ese correo ya está ligado a otra cuenta de \(nombre). Entra con esa cuenta o con tu contraseña.")
        case "IDENTITY_TAKEN":
            return ErrorSocial(mensaje: "Esa cuenta de \(nombre) ya está ligada a otro usuario.")
        case "ACCOUNT_INACTIVE":
            return ErrorSocial(mensaje: "Esta cuenta ya no está activa.")
        default:
            break
        }
        if e.codigo == 429 { return ErrorSocial(mensaje: "Demasiados intentos. Espera un minuto e inténtalo de nuevo.") }
        if e.codigo == 0 { return ErrorSocial(mensaje: SocialAuth.mensajeSinConexion) }
        if (500...599).contains(e.codigo) { return ErrorSocial(mensaje: "El servidor no responde. Inténtalo en un momento.") }
        // Un código que no conocemos: el texto del servidor ya viene en español.
        let texto = e.mensaje.trimmingCharacters(in: .whitespacesAndNewlines)
        if !texto.isEmpty { return ErrorSocial(mensaje: texto) }
        return ErrorSocial(mensaje: "No pudimos entrar con \(nombre). Inténtalo de nuevo.")
    }

    static func deFalla(_ error: Error, proveedor: ProveedorSocial) -> ErrorSocial {
        if let e = error as? ApiError { return deApi(e, proveedor: proveedor) }
        if error is URLError { return ErrorSocial(mensaje: SocialAuth.mensajeSinConexion) }
        return ErrorSocial(mensaje: "No pudimos entrar con \(proveedor.nombre). Inténtalo de nuevo.")
    }
}

// MARK: El orden de entrar

/// Cómo terminó un intento de entrar con Apple o Google.
enum ResultadoEntradaSocial: Equatable {
    case exito(AccesoSocial)
    /// Cerró la hoja: la pantalla no dice nada.
    case cancelado
    case falla(ErrorSocial)
}

/// El orden de entrar con un proveedor, con cada paso inyectado para probarlo sin red ni ventanas:
///  1. `POST /auth/social/nonce`;
///  2. el proveedor (Apple o Google) con ese nonce (ver `SocialAuth.obtenerPrueba`);
///  3. `POST /auth/apple|google` con `{ idToken, nonce }`.
/// Si el servidor dice que el nonce o el token ya no sirven (`NONCE_*`, `ID_TOKEN_REUSED`…), se repite TODO desde el
/// paso 1 una sola vez: un nonce y un token usados no se vuelven a mandar.
struct EntradaSocial {
    /// El intento original más UN reintento.
    static let maxIntentos = 2

    let proveedor: ProveedorSocial
    /// Pasos 1 y 2 juntos.
    let obtener: () async -> ResultadoProveedor
    /// Paso 3.
    let entrar: (_ prueba: PruebaSocial) async throws -> AccesoSocial

    func ejecutar() async -> ResultadoEntradaSocial {
        var ultimo: ErrorSocial?
        for _ in 1...EntradaSocial.maxIntentos {
            let resultado = await obtener()
            switch resultado {
            case .cancelado:
                return .cancelado
            case .falla(let mensaje):
                return .falla(ErrorSocial(mensaje: mensaje))
            case .listo(let prueba):
                do {
                    return .exito(try await entrar(prueba))
                } catch is CancellationError {
                    return .cancelado
                } catch {
                    let traducido = ErroresSociales.deFalla(error, proveedor: proveedor)
                    if !traducido.reintentable { return .falla(traducido) }
                    ultimo = traducido
                }
            }
        }
        return .falla(ultimo ?? ErrorSocial(mensaje: "No pudimos entrar con \(proveedor.nombre). Inténtalo de nuevo."))
    }
}

// MARK: Criptografía de las pruebas

enum CriptoSocial {

    /// sha256 en hexadecimal minúscula, como lo pide Apple para `request.nonce` (el token trae ese mismo hash).
    static func sha256Hex(_ texto: String) -> String {
        SHA256.hash(data: Data(texto.utf8)).map { String(format: "%02x", $0) }.joined()
    }

    /// Base64 «seguro para URL» (RFC 4648 §5), sin relleno: lo que pide PKCE (RFC 7636).
    static func base64Url(_ datos: Data) -> String {
        datos.base64EncodedString()
            .replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "=", with: "")
    }

    /// Texto al azar, seguro para criptografía, ya en base64 de URL: el verificador de PKCE y el `state`.
    static func aleatorio(bytes: Int = 32) -> String {
        var generador = SystemRandomNumberGenerator()
        let datos = Data((0..<bytes).map { _ in UInt8.random(in: UInt8.min...UInt8.max, using: &generador) })
        return base64Url(datos)
    }

    /// `code_challenge` con el método S256: base64url(sha256(verificador)).
    static func desafioPkce(verificador: String) -> String {
        base64Url(Data(SHA256.hash(data: Data(verificador.utf8))))
    }
}
