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

/// Interfaces a las que puede cambiar la cuenta desde su perfil, en el mismo orden que el menú. La primera es la
/// interfaz inicial del rol.
///
/// Regla de Adam (20-12-2026): solo se ofrece un modo al que la cuenta SÍ puede entrar, y ninguno termina en error.
/// Los de trabajo (Admin, Promotor, Taquilla, Puerta) siguen los permisos del API (`@Roles` de `taquilla/*` y de
/// `access/*`, que usa la Puerta): admin y súper admin venden y escanean; el gerente de recinto vende pero no escanea;
/// solo el cajero de taquilla también escanea (`GATE_ROLES` de `access`: SCANNER, TAQUILLA, ADMIN, SUPER_ADMIN). La
/// cartelera y los boletos propios no piden rol, así que Comprador lo tiene cualquier cuenta y va siempre al final.
func perfilesDisponibles(_ rol: String?) -> [Perfil] {
    let deTrabajo: [Perfil]
    switch rol?.uppercased() ?? "" {
    case "SUPER_ADMIN", "ADMIN":
        deTrabajo = [.admin, .taquilla, .puerta]
    case "VENUE_MANAGER":
        deTrabajo = [.admin, .taquilla]
    case "FINANCE", "MARKETING", "SUPPORT", "AUDITOR":
        deTrabajo = [.admin]
    case "PROMOTER":
        deTrabajo = [.promotor]
    case "TAQUILLA":
        deTrabajo = [.taquilla, .puerta]
    case "TAQUILLA_SUPERVISOR", "TAQUILLA_ADMIN":
        deTrabajo = [.taquilla]
    case "SCANNER":
        deTrabajo = [.puerta]
    default:
        deTrabajo = []
    }
    return deTrabajo + [.comprador]
}

/// ¿Puede esta cuenta darse de baja sola desde la app del comprador? Solo la que es de comprador de verdad. Las del
/// equipo las crea y gobierna el administrador (borrarlas a mitad de un turno dejaría dinero o puertas sin responsable) y
/// el súper administrador está protegido en el API: ahí la fila no se ofrece, aunque esté usando el modo Comprador.
func puedeBorrarseDesdeComprador(_ rol: String?) -> Bool {
    perfilDe(rol) == .comprador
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
