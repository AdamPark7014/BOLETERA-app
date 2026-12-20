import Observation
import SwiftUI

/// Estado de las pantallas de acceso: qué se está haciendo y qué avisar.
/// Sin cuenta no hay acceso: toda la app vive detrás de este flujo.
@MainActor
@Observable
final class AuthModelo {
    var ocupado = false
    /// Quién tiene la entrada con Apple o Google en curso (el girador del botón y el doble toque).
    var ocupadoSocial: ProveedorSocial?
    var error: String?
    var aviso: String?

    /// Evita el doble toque: mientras haya una llamada en curso, otra no entra.
    func entrar(sesion: SessionStore, correo: String, contrasena: String) async {
        guard !ocupado, ocupadoSocial == nil else { return }
        ocupado = true
        error = nil
        aviso = nil
        defer { ocupado = false }
        do {
            try await sesion.entrar(correo: correo, contrasena: contrasena)
            Haptica.exito()
        } catch {
            if esCancelacion(error) { return }
            self.error = mensajeDe(error)
            Haptica.error()
        }
    }

    /// «Enviar código»: manda el código de 6 dígitos al correo. Devuelve cuántos segundos vive, o `nil` si no salió (el motivo
    /// queda en `error`, con la frase de `ErrorCodigo`). Un solo envío a la vez.
    func pedirCodigo(sesion: SessionStore, correo: String) async -> Int? {
        guard !ocupado, ocupadoSocial == nil else { return nil }
        ocupado = true
        error = nil
        aviso = nil
        defer { ocupado = false }
        do {
            let vigencia: Int = try await sesion.pedirCodigo(correo: correo)
            Haptica.exito()
            return vigencia
        } catch {
            if esCancelacion(error) { return nil }
            self.error = ErrorCodigo.desde(error).mensaje
            Haptica.error()
            return nil
        }
    }

    /// «Crear cuenta» sin contraseña: nombre completo y correo; el API crea la cuenta y manda el código. Devuelve cuántos
    /// segundos vive el código, o `nil` si no salió.
    func registrarSinClave(sesion: SessionStore, nombre: String, correo: String) async -> Int? {
        guard !ocupado, ocupadoSocial == nil else { return nil }
        ocupado = true
        error = nil
        aviso = nil
        defer { ocupado = false }
        do {
            let vigencia: Int = try await sesion.registrarSinClave(nombre: nombre, correo: correo)
            Haptica.exito()
            return vigencia
        } catch {
            if esCancelacion(error) { return nil }
            // Un 400 del alta («Escribe un correo válido.») trae su propia frase; lo demás, la del código.
            self.error = mensajeDeAlta(error)
            Haptica.error()
            return nil
        }
    }

    private func mensajeDeAlta(_ error: Error) -> String {
        if let api = error as? ApiError, api.codigo == 400 { return api.mensaje }
        return ErrorCodigo.desde(error).mensaje
    }

    func registrar(sesion: SessionStore, datos: DatosRegistro) async {
        guard !ocupado, ocupadoSocial == nil else { return }
        ocupado = true
        error = nil
        aviso = nil
        defer { ocupado = false }
        do {
            try await sesion.registrar(datos)
            Haptica.exito()
        } catch {
            if esCancelacion(error) { return }
            self.error = mensajeDe(error)
            Haptica.error()
        }
    }

    /// «Continuar con Apple» o «Continuar con Google»: nonce → hoja del proveedor → `POST /auth/apple|google`, con UN
    /// reintento si el servidor pide pruebas nuevas. Cerrar la hoja no es un error: no se dice nada. Un solo intento a la
    /// vez (el doble toque no abre dos hojas). Si el API dice que el proveedor no está configurado, su botón se esconde.
    func entrarSocial(_ proveedor: ProveedorSocial, sesion: SessionStore) async {
        guard !ocupado, ocupadoSocial == nil else { return }
        ocupadoSocial = proveedor
        error = nil
        aviso = nil
        defer { ocupadoSocial = nil }
        let entrada = EntradaSocial(
            proveedor: proveedor,
            obtener: { await PruebaDeProveedor.obtener(proveedor, sesion: sesion) },
            entrar: { prueba in try await sesion.entrarConProveedor(prueba) }
        )
        switch await entrada.ejecutar() {
        case .exito:
            Haptica.exito()
        case .cancelado:
            break
        case .falla(let falla):
            self.error = falla.mensaje
            if falla.ocultarBoton { DisponibilidadSocial.compartida.ocultar(proveedor) }
            Haptica.error()
        }
    }

    /// `POST auth/forgot-password`. El servidor responde igual exista o no el correo.
    func olvideContrasena(sesion: SessionStore, correo: String) async -> Bool {
        guard !ocupado else { return false }
        ocupado = true
        error = nil
        defer { ocupado = false }
        do {
            try await sesion.olvideContrasena(correo: correo)
            return true
        } catch {
            if esCancelacion(error) { return false }
            self.error = mensajeDe(error)
            return false
        }
    }
}
