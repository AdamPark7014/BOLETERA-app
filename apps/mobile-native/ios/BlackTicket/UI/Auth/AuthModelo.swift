import Observation
import SwiftUI

/// Estado de las pantallas de acceso: qué se está haciendo y qué avisar.
/// Sin cuenta no hay acceso: toda la app vive detrás de este flujo.
@MainActor
@Observable
final class AuthModelo {
    var ocupado = false
    var error: String?
    var aviso: String?

    /// Evita el doble toque: mientras haya una llamada en curso, otra no entra.
    func entrar(sesion: SessionStore, correo: String, contrasena: String) async {
        guard !ocupado else { return }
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

    func registrar(sesion: SessionStore, datos: DatosRegistro) async {
        guard !ocupado else { return }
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
