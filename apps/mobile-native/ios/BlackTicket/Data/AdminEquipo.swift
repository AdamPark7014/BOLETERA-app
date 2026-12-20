import Foundation
import Observation

// Equipo de la organización (M9).
//  - GET   organization/:orgId/team          -> arreglo `{ id, email, firstName, lastName, role, active, lastLogin, createdAt }`.
//  - POST  organization/:orgId/team          -> alta `{ email, firstName, lastName, role, password }` (409 si el correo ya existe).
//  - PATCH organization/:orgId/team/:userId  -> `{ role?, active? }`: dar de baja o reactivar sin borrar nada.
// El API decide quién puede dar qué rol (un promotor no da administrador, nadie toca a quien manda más que él): la app
// solo esconde lo que el API va a rechazar, para no ofrecer botones que fallan.

// MARK: Modelo

struct AdminMiembro: Identifiable, Equatable {
    let id: String
    let correo: String
    let nombre: String
    let apellido: String
    let rol: String
    let activo: Bool
    let ultimoAcceso: String?

    /// Nombre y apellido; si faltan, el correo.
    var nombreCompleto: String {
        let junto: String = (nombre + " " + apellido).trimmingCharacters(in: .whitespaces)
        return junto.isEmpty ? correo : junto
    }
}

extension AdminMiembro: Decodable {
    init(from decoder: Decoder) throws {
        let c = try decoder.contenedorDinamico()
        guard let id = c.texto("id") else {
            throw DecodingError.dataCorrupted(
                DecodingError.Context(codingPath: decoder.codingPath, debugDescription: "Persona sin id"))
        }
        self.id = id
        self.correo = c.texto("email") ?? ""
        self.nombre = c.texto("firstName") ?? ""
        self.apellido = c.texto("lastName") ?? ""
        self.rol = (c.texto("role") ?? "").uppercased()
        self.activo = c.booleano("active") ?? true
        self.ultimoAcceso = c.texto("lastLogin")
    }
}

/// Lo que se escribe al dar de alta a alguien.
struct AdminMiembroBorrador: Equatable {
    var nombre: String = ""
    var apellido: String = ""
    var correo: String = ""
    var rol: String = "TAQUILLA"
}

enum AdminEquipoCalculo {

    static func rutaEquipo(_ organizacionId: String) -> String {
        "organization/\(PromotorRutas.segmento(organizacionId))/team"
    }

    static func rutaMiembro(_ organizacionId: String, _ usuarioId: String) -> String {
        "organization/\(PromotorRutas.segmento(organizacionId))/team/\(PromotorRutas.segmento(usuarioId))"
    }

    /// Roles que el API acepta al dar de alta, de menor a mayor rango.
    static let rolesDeAlta: [String] = ["SCANNER", "TAQUILLA", "VENUE_MANAGER", "PROMOTER", "ADMIN"]

    private static let rango: [String: Int] = [
        "CUSTOMER": 0, "AFFILIATE": 1, "SCANNER": 1, "TAQUILLA": 2, "ARTIST": 2, "SUPPORT": 2,
        "TAQUILLA_SUPERVISOR": 3, "TAQUILLA_ADMIN": 3, "MARKETING": 3, "AUDITOR": 3, "VENUE_MANAGER": 3,
        "FINANCE": 4, "PROMOTER": 4, "ADMIN": 5, "SUPER_ADMIN": 6,
    ]

    static func rangoDe(_ rol: String?) -> Int { rango[(rol ?? "").uppercased()] ?? 0 }

    /// Quién ve y maneja el equipo: los roles del API.
    static func puedeAdministrar(rol: String?) -> Bool {
        let r: String = (rol ?? "").uppercased()
        return r == "ADMIN" || r == "SUPER_ADMIN" || r == "PROMOTER"
    }

    /// Los roles que quien da el alta puede conceder: ninguno por encima del suyo.
    static func rolesQueSePuedenDar(actor: String?) -> [String] {
        let tope: Int = rangoDe(actor)
        return rolesDeAlta.filter { (r: String) -> Bool in rangoDe(r) <= tope }
    }

    /// Dar de baja o reactivar: no a uno mismo y no a quien manda más.
    static func puedeCambiar(actor: String?, miembro: AdminMiembro, esYo: Bool) -> Bool {
        if esYo { return false }
        return rangoDe(miembro.rol) <= rangoDe(actor)
    }

    /// Texto de un rol en palabras de la operación («Taquilla», «Administración»…).
    static func rolTexto(_ rol: String) -> String {
        switch rol.uppercased() {
        case "TAQUILLA": return "Taquilla"
        case "SCANNER": return "Puerta"
        case "VENUE_MANAGER": return "Recinto"
        case "PROMOTER": return "Promotor"
        default: return nombreDeRol(rol)
        }
    }

    static func correoValido(_ texto: String) -> Bool {
        let limpio: String = texto.trimmingCharacters(in: .whitespacesAndNewlines)
        return limpio.range(of: "^[^\\s@]+@[^\\s@]+\\.[^\\s@]{2,}$", options: .regularExpression) != nil
    }

    static func problema(_ b: AdminMiembroBorrador) -> String? {
        if b.nombre.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { return "Escribe el nombre." }
        if b.apellido.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { return "Escribe el apellido." }
        if !correoValido(b.correo) { return "Revisa el correo: parece incompleto." }
        if b.rol.isEmpty { return "Elige un rol." }
        return nil
    }

    /// Contraseña provisional de 12 caracteres sin letras que se confunden (sin 0, O, 1, l, I). Se enseña UNA vez para que
    /// se la pases a la persona; en cuanto entre debe cambiarla. El generador es el del sistema.
    static func contrasenaProvisional(longitud: Int = 12) -> String {
        let letras: [Character] = Array("ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789")
        var generador = SystemRandomNumberGenerator()
        var salida: String = ""
        for _ in 0..<max(8, longitud) {
            salida.append(letras[Int.random(in: 0..<letras.count, using: &generador)])
        }
        return salida
    }

    static func cuerpoAlta(_ b: AdminMiembroBorrador, contrasena: String) -> [String: Any] {
        [
            "email": b.correo.trimmingCharacters(in: .whitespacesAndNewlines).lowercased(),
            "firstName": b.nombre.trimmingCharacters(in: .whitespacesAndNewlines),
            "lastName": b.apellido.trimmingCharacters(in: .whitespacesAndNewlines),
            "role": b.rol,
            "password": contrasena,
        ]
    }

    /// Activos primero y, dentro de cada grupo, por nombre.
    static func ordenar(_ lista: [AdminMiembro]) -> [AdminMiembro] {
        lista.sorted { (a: AdminMiembro, b: AdminMiembro) -> Bool in
            if a.activo != b.activo { return a.activo }
            return a.nombreCompleto.localizedCaseInsensitiveCompare(b.nombreCompleto) == .orderedAscending
        }
    }
}

// MARK: Modelo

/// Lo que se muestra una sola vez tras dar de alta.
struct AdminAltaCreada: Identifiable, Equatable {
    let id = UUID()
    let nombre: String
    let correo: String
    let contrasena: String
}

@MainActor
@Observable
final class AdminEquipoModelo {
    var pantalla = AdminPantallaEstado<[AdminMiembro]>()
    private(set) var enCurso: String?
    private(set) var creando = false
    var mensaje: MensajeHoja?
    var altaCreada: AdminAltaCreada?

    func cargar(api: ApiClient, organizacionId: String) async {
        pantalla.empezar()
        do {
            let datos = try await api.get(AdminEquipoCalculo.rutaEquipo(organizacionId), como: [AdminMiembro].self)
            pantalla.exito(AdminEquipoCalculo.ordenar(datos))
        } catch {
            if esCancelacion(error) { return }
            pantalla.fallo(error)
        }
    }

    /// Da de alta con una contraseña provisional. `true` si quedó creada.
    func agregar(api: ApiClient, organizacionId: String, borrador: AdminMiembroBorrador) async -> Bool {
        guard !creando else { return false }
        if let problema = AdminEquipoCalculo.problema(borrador) {
            mensaje = MensajeHoja.error(problema, titulo: "Revisa los datos")
            return false
        }
        creando = true
        defer { creando = false }
        let contrasena: String = AdminEquipoCalculo.contrasenaProvisional()
        do {
            let cuerpo: [String: Any] = AdminEquipoCalculo.cuerpoAlta(borrador, contrasena: contrasena)
            _ = try await api.post(AdminEquipoCalculo.rutaEquipo(organizacionId), json: cuerpo)
            Haptica.exito()
            let nombre: String = (borrador.nombre + " " + borrador.apellido).trimmingCharacters(in: .whitespaces)
            altaCreada = AdminAltaCreada(nombre: nombre, correo: borrador.correo.lowercased(), contrasena: contrasena)
            await cargar(api: api, organizacionId: organizacionId)
            return true
        } catch {
            if esCancelacion(error) { return false }
            Haptica.error()
            let texto: String
            if let fallo = error as? ApiError, fallo.codigo == 409 {
                texto = "Ese correo ya tiene una cuenta. Pídele que entre con ella y cámbiale el rol desde aquí."
            } else {
                texto = AdminErrores.mensaje(error)
            }
            mensaje = MensajeHoja.error(texto, titulo: "No se pudo dar de alta")
            return false
        }
    }

    /// Da de baja (`activo: false`) o reactiva. La cuenta no se borra: su historial se queda.
    func cambiarActivo(api: ApiClient, organizacionId: String, miembro: AdminMiembro, activo: Bool) async {
        guard enCurso == nil else { return }
        enCurso = miembro.id
        defer { enCurso = nil }
        do {
            _ = try await api.patch(AdminEquipoCalculo.rutaMiembro(organizacionId, miembro.id), json: ["active": activo])
            Haptica.exito()
            await cargar(api: api, organizacionId: organizacionId)
        } catch {
            if esCancelacion(error) { return }
            Haptica.error()
            mensaje = MensajeHoja.error(
                AdminErrores.mensaje(error), titulo: activo ? "No se pudo reactivar" : "No se pudo dar de baja")
        }
    }
}
