import Foundation

/// Una sola app, un solo login: el rol de la cuenta decide qué interfaz se abre.
/// El servidor sigue siendo quien autoriza cada llamada; esto solo elige pantallas.
///
/// Los módulos de cada rol los manda el servidor (`modules` de `auth/me`); abajo va la copia para cuando no hay señal.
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

/// Qué módulos ve cada rol cuando el servidor todavía no los dijo (sin señal, o un servidor anterior). La lista que manda es
/// `packages/shared/src/modulos-por-perfil.ts`; una prueba del API revisa que esta copia sea idéntica. Un módulo por línea.
private let modulosPorPerfil: [String: Set<String>] = [
    // MODULOS-INICIO
    "admin.hoy": ["ADMIN", "SUPER_ADMIN", "VENUE_MANAGER", "FINANCE", "MARKETING", "AUDITOR"],
    "admin.eventos": ["ADMIN", "SUPER_ADMIN", "VENUE_MANAGER"],
    "admin.calendario": ["ADMIN", "SUPER_ADMIN"],
    "admin.recintos": ["ADMIN", "SUPER_ADMIN", "VENUE_MANAGER"],
    "admin.inventario": ["ADMIN", "SUPER_ADMIN", "VENUE_MANAGER"],
    "admin.ordenes": ["ADMIN", "SUPER_ADMIN", "FINANCE"],
    "admin.reembolsos": ["ADMIN", "SUPER_ADMIN", "FINANCE"],
    "admin.compradores": ["ADMIN", "SUPER_ADMIN"],
    "admin.reportes": ["ADMIN", "SUPER_ADMIN", "VENUE_MANAGER", "FINANCE", "MARKETING", "AUDITOR"],
    "admin.liquidaciones": ["ADMIN", "SUPER_ADMIN", "FINANCE", "AUDITOR"],
    "admin.conciliacion": ["ADMIN", "SUPER_ADMIN"],
    "admin.comisiones": ["ADMIN", "SUPER_ADMIN", "FINANCE"],
    "admin.facturacion": ["ADMIN", "SUPER_ADMIN", "FINANCE"],
    "admin.salas": ["ADMIN", "SUPER_ADMIN", "SUPPORT", "FINANCE", "VENUE_MANAGER"],
    "admin.equipo": ["ADMIN", "SUPER_ADMIN", "VENUE_MANAGER"],
    "admin.pagos": ["ADMIN", "SUPER_ADMIN", "FINANCE"],
    "admin.cajas": ["ADMIN", "SUPER_ADMIN", "VENUE_MANAGER"],
    "admin.artistas": ["ADMIN", "SUPER_ADMIN", "VENUE_MANAGER"],
    "admin.promotores": ["ADMIN", "SUPER_ADMIN"],
    "admin.abonos": ["ADMIN", "SUPER_ADMIN", "VENUE_MANAGER"],
    "admin.marca": ["ADMIN", "SUPER_ADMIN"],
    "promotor.eventos": ["PROMOTER"],
    "promotor.salas": ["PROMOTER"],
    "taquilla.vender": ["ADMIN", "SUPER_ADMIN", "VENUE_MANAGER", "TAQUILLA", "TAQUILLA_SUPERVISOR", "TAQUILLA_ADMIN"],
    "taquilla.entregar": ["ADMIN", "SUPER_ADMIN", "TAQUILLA", "TAQUILLA_SUPERVISOR", "TAQUILLA_ADMIN"],
    "puerta.escanear": ["ADMIN", "SUPER_ADMIN", "TAQUILLA", "SCANNER"],
    // MODULOS-FIN
]

/// Los módulos que mandó el servidor para el rol de la sesión. Los pone `SessionStore`.
enum ModulosDelServidor {
    private static let candado = NSLock()
    private static var actual: (rol: String, modulos: Set<String>)?

    static func poner(rol: String?, modulos: [String]?) {
        let r = rol?.trimmingCharacters(in: .whitespacesAndNewlines).uppercased() ?? ""
        candado.lock()
        defer { candado.unlock() }
        if let modulos, !modulos.isEmpty, !r.isEmpty {
            actual = (r, Set(modulos))
        } else {
            actual = nil
        }
    }

    /// Nil si no hay lista para ESE rol: entonces vale la copia de la app.
    static func de(_ rol: String) -> Set<String>? {
        candado.lock()
        defer { candado.unlock() }
        guard let actual, actual.rol == rol else { return nil }
        return actual.modulos
    }
}

/// Entraron a la tabla el 28-12-2026. Un servidor publicado antes no manda ninguno: esos salen de la copia, para no esconderlos.
private let modulosRecientes: Set<String> = [
    "admin.equipo", "admin.pagos", "admin.cajas", "admin.artistas", "admin.promotores", "admin.abonos", "admin.marca",
]

/// Los módulos de este rol: los del servidor o, si no los ha dicho, los de la copia.
func modulosDe(_ rol: String?) -> Set<String> {
    let r = rol?.trimmingCharacters(in: .whitespacesAndNewlines).uppercased() ?? ""
    let copia: Set<String> = Set(modulosPorPerfil.filter { $0.value.contains(r) }.keys)
    guard let suyos: Set<String> = ModulosDelServidor.de(r) else { return copia }
    return suyos.isDisjoint(with: modulosRecientes) ? suyos.union(copia.intersection(modulosRecientes)) : suyos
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
/// solo el cajero de taquilla también escanea (`GATE_ROLES` de `access`: SCANNER, TAQUILLA, ADMIN, SUPER_ADMIN).
/// Comprador va al final y lo tienen todas menos las de administración: «Una cuenta admin no debería tener perfil de
/// comprador» (Adam, 28-12-2026). Quien lo traía guardado abre en Admin al actualizar.
func perfilesDisponibles(_ rol: String?) -> [Perfil] {
    let modulos = modulosDe(rol)
    let deTrabajo = [Perfil.admin, .promotor, .taquilla, .puerta].filter { (modo: Perfil) -> Bool in
        modulos.contains { $0.hasPrefix("\(modo.rawValue.lowercased()).") }
    }
    guard perfilDe(rol) == .admin else { return deTrabajo + [.comprador] }
    return deTrabajo.isEmpty ? [.admin] : deTrabajo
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
