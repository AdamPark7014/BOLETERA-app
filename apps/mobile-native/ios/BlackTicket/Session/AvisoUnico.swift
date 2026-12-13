import Foundation

/// Un aviso que se enseña UNA sola vez, en una hoja, justo después de entrar («Tu cuenta ahora entra con Google»).
/// Lo deja `SessionStore` y lo muestra `RootView`; al cerrarlo se borra.
struct AvisoUnico: Identifiable, Equatable {
    var titulo: String
    var texto: String
    var id: String { titulo }

    /// El servidor ligó Google o Apple a una cuenta cuyo correo no estaba verificado: por seguridad le quitó la
    /// contraseña y cerró sus otras sesiones (`passwordRemoved` en la respuesta de `POST /auth/google|apple`).
    static func contrasenaQuitada(_ proveedor: ProveedorSocial) -> AvisoUnico {
        AvisoUnico(
            titulo: "Tu cuenta ahora entra con \(proveedor.nombre)",
            texto: "Por seguridad quitamos tu contraseña y cerramos tus otras sesiones. "
                + "Si quieres contraseña, usa «¿Olvidaste tu contraseña?» en la pantalla de Entrar."
        )
    }
}
