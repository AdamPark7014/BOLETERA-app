import Foundation

/// Quién era la persona del equipo cuya sesión venció: con esto la pantalla de Entrar dice «Tu sesión venció» y no
/// «Cerraste sesión». Misma regla que Android (`SesionVencidaInfo`). No guarda nada secreto: el perfil, el correo y con
/// qué método había entrado.
struct SesionVencidaInfo: Equatable {
    let perfil: Perfil
    /// Su correo, para no volver a escribirlo; `nil` si no se sabe.
    let correo: String?
    /// Con qué había entrado: decide si la pantalla de Entrar ofrece Google o Apple además del correo.
    let metodo: MetodoReauth

    /// El proveedor social que se le ofrece (solo el suyo), o `nil` si entró con correo y contraseña.
    var proveedorSocial: ProveedorSocial? { metodo.proveedor }

    /// «Crea tu cuenta» no se le ofrece: ya tiene una.
    var ofreceCrearCuenta: Bool { return false }
}

/// Los textos de una sesión vencida. Sin jerga: no dicen «token», «401» ni «JWT».
enum TextosSesionVencida {
    static let titulo = "Tu sesión venció"

    /// Lo que se le dice a quien venció en cada interfaz: qué se quedó guardado en el teléfono.
    static func texto(perfil: Perfil) -> String {
        switch perfil {
        case .taquilla:
            return "Entra de nuevo para seguir. Tu turno y tus ventas siguen guardados en este teléfono."
        case .puerta:
            return "Entra de nuevo para seguir. Lo que escaneaste sin señal sigue guardado y se envía al entrar."
        default:
            return "Entra de nuevo para seguir donde te quedaste."
        }
    }
}

/// Dónde se anota quién era la persona cuya sesión venció. Vive en `UserDefaults` (no es un secreto) y sobrevive a que
/// se cierre la app; se borra al entrar de nuevo, al cerrar sesión por voluntad propia y al eliminar la cuenta.
struct AlmacenSesionVencida {
    static let clavePerfil = "sesionVencidaPerfil"
    static let claveCorreo = "sesionVencidaCorreo"
    static let claveMetodo = "sesionVencidaMetodo"

    let defaults: UserDefaults

    /// Anota quién era. Una sesión de comprador no se anota: su pantalla de Entrar es la de siempre.
    @discardableResult
    func marcar(perfil: Perfil, correo: String?, metodo: MetodoReauth) -> Bool {
        guard perfil != .comprador else { return false }
        defaults.set(perfil.rawValue, forKey: Self.clavePerfil)
        let limpio = correo?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        if limpio.isEmpty {
            defaults.removeObject(forKey: Self.claveCorreo)
        } else {
            defaults.set(limpio, forKey: Self.claveCorreo)
        }
        defaults.set(metodo.rawValue, forKey: Self.claveMetodo)
        return true
    }

    func leer() -> SesionVencidaInfo? {
        guard let crudo = defaults.string(forKey: Self.clavePerfil), let perfil = Perfil(rawValue: crudo),
              perfil != .comprador else { return nil }
        let correo = defaults.string(forKey: Self.claveCorreo).flatMap { $0.isEmpty ? nil : $0 }
        let metodo = defaults.string(forKey: Self.claveMetodo).flatMap { MetodoReauth(rawValue: $0) } ?? .contrasena
        return SesionVencidaInfo(perfil: perfil, correo: correo, metodo: metodo)
    }

    func limpiar() {
        defaults.removeObject(forKey: Self.clavePerfil)
        defaults.removeObject(forKey: Self.claveCorreo)
        defaults.removeObject(forKey: Self.claveMetodo)
    }
}
