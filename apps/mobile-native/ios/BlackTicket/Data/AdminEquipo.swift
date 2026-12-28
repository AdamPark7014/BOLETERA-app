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

    /// Quién ve la lista del equipo (`GET organization/:id/team`: `@Roles` ADMIN, SUPER_ADMIN, PROMOTER y VENUE_MANAGER). El
    /// promotor está en esa lista, pero `RolesGuard` (`roles.guard.ts:29`) solo lo deja entrar a las rutas de su portal
    /// (`@PromoterPortal`) y `organization/:id/team` no lo es: a un promotor le da 403, así que la fila no se ofrece. Finanzas,
    /// Mercadotecnia, Soporte y Auditoría tampoco pasan. Queda administración y el gerente de recinto, que solo mira.
    static func puedeVer(rol: String?) -> Bool {
        modulosDe(rol).contains("admin.equipo")
    }

    /// Quién invita, da de alta o de baja (`POST` y `PATCH organization/:id/team`: `@Roles` ADMIN, SUPER_ADMIN y PROMOTER; el
    /// promotor queda fuera por la misma razón de arriba). El gerente de recinto ve al equipo, pero no lo maneja.
    static func puedeAdministrar(rol: String?) -> Bool {
        let r: String = (rol ?? "").uppercased()
        return r == "ADMIN" || r == "SUPER_ADMIN"
    }

    /// Lo que se le dice a quien solo mira.
    static let soloLectura = "Tu rol puede ver al equipo, pero solo quien administra la organización invita o da de baja."

    /// Lo que dice la fila «Equipo» del Perfil según lo que puede hacer ahí.
    static func subtituloDeLaFila(rol: String?) -> String {
        puedeAdministrar(rol: rol) ? "Altas, bajas y quién puede entrar" : "Quién está en tu equipo"
    }

    /// Los roles que quien da el alta puede conceder: ninguno por encima del suyo.
    static func rolesQueSePuedenDar(actor: String?) -> [String] {
        let tope: Int = rangoDe(actor)
        return rolesDeAlta.filter { (r: String) -> Bool in rangoDe(r) <= tope }
    }

    /// Por qué NO se puede dar de baja ni reactivar a esa persona; `nil` si se puede. Son las reglas de `team-role.ts`
    /// (`assertCanModifyMember`): nadie se da de baja a sí mismo, solo un súper administrador toca a otro y nadie modifica a
    /// alguien de su mismo rango o más alto (un administrador no da de baja a otro administrador). El súper administrador
    /// puede con todos, menos consigo mismo.
    static func motivoSinCambiar(actor: String?, miembro: AdminMiembro, esYo: Bool) -> String? {
        if esYo { return "No puedes dar de baja tu propia cuenta." }
        if (actor ?? "").uppercased() == "SUPER_ADMIN" { return nil }
        if miembro.rol.uppercased() == "SUPER_ADMIN" { return "Solo un súper administrador modifica a otro." }
        if rangoDe(miembro.rol) >= rangoDe(actor) { return "No puedes modificar a alguien de tu mismo rango o superior." }
        return nil
    }

    /// Dar de baja o reactivar: lo que dejan las reglas de arriba.
    static func puedeCambiar(actor: String?, miembro: AdminMiembro, esYo: Bool) -> Bool {
        motivoSinCambiar(actor: actor, miembro: miembro, esYo: esYo) == nil
    }

    /// Lo que la fila de una persona puede hacer para quien mira la pantalla: nada (con el motivo) o dar de baja o reactivar.
    /// Quien solo mira (gerente de recinto) no actúa sobre nadie, aunque su rango sea mayor.
    static func motivoSinActuar(actor: String?, miembro: AdminMiembro, esYo: Bool) -> String? {
        if !puedeAdministrar(rol: actor) { return soloLectura }
        return motivoSinCambiar(actor: actor, miembro: miembro, esYo: esYo)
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

    /// El módulo que da color al círculo de cada persona del equipo: el de su trabajo.
    static func moduloDeRol(_ rol: String) -> String {
        switch rol.uppercased() {
        case "TAQUILLA", "TAQUILLA_SUPERVISOR", "TAQUILLA_ADMIN": return "taquilla"
        case "SCANNER": return "puerta"
        case "PROMOTER": return "promotor"
        case "VENUE_MANAGER": return "recintos"
        case "FINANCE": return "reportes"
        case "SUPPORT": return "transferencias"
        case "CUSTOMER": return "compradores"
        default: return "equipo"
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

// MARK: Invitar por correo

/// `POST auth/invitations` `{ organizationId, email, role }` → la invitación + `emailed`. Es la puerta que el API deja para
/// subir de rol: la persona entra con su correo y queda en el equipo. El correo solo sale si el servidor lo tiene
/// encendido (`TEAM_INVITE_EMAILS_ENABLED`); apagado, la invitación igual queda guardada y `emailed` es `false`.
struct AdminInvitacionResultado: Equatable {
    let enviado: Bool
}

extension AdminInvitacionResultado: Decodable {
    init(from decoder: Decoder) throws {
        let c = try decoder.contenedorDinamico()
        self.enviado = c.booleano("emailed") ?? false
    }
}

/// Lo que se enseña al terminar una invitación.
struct AdminInvitacionHecha: Identifiable, Equatable {
    let id = UUID()
    let correo: String
    let rol: String
    let enviado: Bool
}

enum AdminInvitacionCalculo {
    static let ruta = "auth/invitations"

    /// El cuerpo del API; el correo va limpio y en minúsculas.
    static func cuerpo(organizacionId: String, correo: String, rol: String) -> [String: Any] {
        [
            "organizationId": organizacionId,
            "email": correo.trimmingCharacters(in: .whitespacesAndNewlines).lowercased(),
            "role": rol,
        ]
    }

    static func problema(correo: String, rol: String) -> String? {
        if !AdminEquipoCalculo.correoValido(correo) { return "Revisa el correo: parece incompleto." }
        if rol.isEmpty { return "Elige un rol." }
        return nil
    }

    /// Lo que se le dice a quien invita: honesto sobre si el correo salió o no.
    static func texto(correo: String, enviado: Bool) -> String {
        if enviado {
            return "Le mandamos la invitación a \(correo). Al entrar con ese correo queda en el equipo."
        }
        return "Quedó guardada la invitación para \(correo), pero el correo de invitaciones está apagado y no salió ningún aviso. "
            + "Avísale tú: al entrar con ese correo queda en el equipo."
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
    var invitacionHecha: AdminInvitacionHecha?

    func cargar(api: ApiClient, organizacionId: String) async {
        let clave: String = "equipo-\(organizacionId)"
        if pantalla.valor == nil { pantalla.estado = MemoriaDePantallas.estado(clave) }
        do {
            let datos = try await api.get(AdminEquipoCalculo.rutaEquipo(organizacionId), como: [AdminMiembro].self)
            let ordenados: [AdminMiembro] = AdminEquipoCalculo.ordenar(datos)
            pantalla.exito(ordenados)
            MemoriaDePantallas.guardar(clave, ordenados)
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

    /// Invita por correo (`auth/invitations`). `true` si quedó guardada la invitación; el resultado dice si el correo salió.
    func invitar(api: ApiClient, organizacionId: String, borrador: AdminMiembroBorrador) async -> Bool {
        guard !creando else { return false }
        if let problema = AdminInvitacionCalculo.problema(correo: borrador.correo, rol: borrador.rol) {
            mensaje = MensajeHoja.error(problema, titulo: "Revisa los datos")
            return false
        }
        creando = true
        defer { creando = false }
        do {
            let cuerpo: [String: Any] = AdminInvitacionCalculo.cuerpo(
                organizacionId: organizacionId, correo: borrador.correo, rol: borrador.rol)
            let resultado: AdminInvitacionResultado = try await api.post(
                AdminInvitacionCalculo.ruta, json: cuerpo, como: AdminInvitacionResultado.self)
            Haptica.exito()
            invitacionHecha = AdminInvitacionHecha(
                correo: borrador.correo.trimmingCharacters(in: .whitespacesAndNewlines).lowercased(),
                rol: borrador.rol, enviado: resultado.enviado)
            return true
        } catch {
            if esCancelacion(error) { return false }
            Haptica.error()
            mensaje = MensajeHoja.error(AdminErrores.mensaje(error), titulo: "No se pudo invitar")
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
