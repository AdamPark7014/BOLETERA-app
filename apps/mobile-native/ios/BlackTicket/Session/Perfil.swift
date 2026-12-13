import Foundation

/// Una sola app, un solo login: el rol de la cuenta decide qué interfaz se abre.
/// El servidor sigue siendo quien autoriza cada llamada; esto solo elige pantallas.
///
/// Es la MISMA tabla que Android (`data/Perfil.kt`). Si cambia una, cambia la otra.
enum Perfil: String, CaseIterable, Identifiable, Hashable {
    case comprador = "COMPRADOR"
    case admin = "ADMIN"
    case promotor = "PROMOTOR"
    case taquilla = "TAQUILLA"
    case puerta = "PUERTA"

    var id: String { rawValue }

    var etiqueta: String {
        switch self {
        case .comprador: return "Comprador"
        case .admin: return "Admin"
        case .promotor: return "Promotor"
        case .taquilla: return "Taquilla"
        case .puerta: return "Puerta"
        }
    }

    /// Frase corta para el selector de interfaz del perfil.
    var descripcion: String {
        switch self {
        case .comprador: return "Cartelera y tus boletos"
        case .admin: return "Ventas en vivo, eventos y órdenes"
        case .promotor: return "Las ventas de tus eventos"
        case .taquilla: return "Vender y cobrar en ventanilla"
        case .puerta: return "Escanear boletos en el acceso"
        }
    }
}

private let rolesAdmin: Set<String> = [
    "SUPER_ADMIN", "ADMIN", "FINANCE", "MARKETING", "SUPPORT", "AUDITOR", "VENUE_MANAGER",
]
private let rolesTaquilla: Set<String> = ["TAQUILLA", "TAQUILLA_SUPERVISOR", "TAQUILLA_ADMIN"]

/// Interfaz que abre la app al entrar con este rol. Rol desconocido = comprador.
func perfilDe(_ rol: String?) -> Perfil {
    let r = rol?.uppercased() ?? ""
    if rolesAdmin.contains(r) { return .admin }
    if r == "PROMOTER" { return .promotor }
    if rolesTaquilla.contains(r) { return .taquilla }
    if r == "SCANNER" { return .puerta }
    return .comprador
}

/// Interfaces a las que puede cambiar la cuenta desde su perfil, en el mismo orden
/// que el menú. La primera siempre es la interfaz inicial del rol.
func perfilesDisponibles(_ rol: String?) -> [Perfil] {
    switch rol?.uppercased() ?? "" {
    case "SUPER_ADMIN", "ADMIN":
        return [.admin, .taquilla, .puerta, .comprador]
    case "VENUE_MANAGER":
        return [.admin, .taquilla, .puerta]
    case "FINANCE", "MARKETING", "SUPPORT", "AUDITOR":
        return [.admin]
    case "PROMOTER":
        return [.promotor, .comprador]
    case "TAQUILLA", "TAQUILLA_SUPERVISOR", "TAQUILLA_ADMIN":
        return [.taquilla, .puerta]
    case "SCANNER":
        return [.puerta]
    default:
        return [.comprador]
    }
}

/// Nombre del rol para enseñarlo en el perfil, en palabras de la operación.
func nombreDeRol(_ rol: String?) -> String {
    switch rol?.uppercased() ?? "" {
    case "SUPER_ADMIN": return "Súper admin"
    case "ADMIN": return "Administración"
    case "FINANCE": return "Finanzas"
    case "MARKETING": return "Mercadotecnia"
    case "SUPPORT": return "Atención a clientes"
    case "AUDITOR": return "Auditoría"
    case "VENUE_MANAGER": return "Gerente de recinto"
    case "PROMOTER": return "Promotor"
    case "TAQUILLA": return "Taquilla"
    case "TAQUILLA_SUPERVISOR": return "Supervisor de taquilla"
    case "TAQUILLA_ADMIN": return "Jefe de taquilla"
    case "SCANNER": return "Control de acceso"
    case "ARTIST": return "Artista"
    default: return "Comprador"
    }
}
