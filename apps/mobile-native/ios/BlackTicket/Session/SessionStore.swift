import Foundation
import Observation

/// Cuenta que entró. Sale de `POST /auth/login`, `/auth/register` y `GET /auth/me`
/// (`auth.service.ts`: login:75, me:150).
struct Usuario: Codable, Equatable {
    let id: String
    let email: String
    let firstName: String?
    let lastName: String?
    let role: String
    let organizationId: String?
    let organizationName: String?
    let phone: String?

    enum CodingKeys: String, CodingKey {
        case id, email, firstName, lastName, role, organizationId, organizationName, phone
    }

    init(
        id: String, email: String, firstName: String? = nil, lastName: String? = nil, role: String = "CUSTOMER",
        organizationId: String? = nil, organizationName: String? = nil, phone: String? = nil
    ) {
        self.id = id
        self.email = email
        self.firstName = firstName
        self.lastName = lastName
        self.role = role
        self.organizationId = organizationId
        self.organizationName = organizationName
        self.phone = phone
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        guard let id = c.texto(.id), let email = c.texto(.email) else {
            throw DecodingError.dataCorrupted(.init(codingPath: decoder.codingPath, debugDescription: "Cuenta sin id o correo"))
        }
        self.id = id
        self.email = email
        self.firstName = c.texto(.firstName)
        self.lastName = c.texto(.lastName)
        self.role = c.texto(.role) ?? "CUSTOMER"
        self.organizationId = c.texto(.organizationId)
        self.organizationName = c.texto(.organizationName)
        self.phone = c.texto(.phone)
    }

    var nombreCompleto: String? {
        let nombre = [firstName, lastName].compactMap { $0 }.joined(separator: " ")
        return nombre.isEmpty ? nil : nombre
    }

    /// Para mostrar en el perfil: el nombre, o el correo si no hay nombre.
    var nombreOCorreo: String { nombreCompleto ?? email }

    /// «AP» para el círculo del perfil.
    var iniciales: String {
        let base = nombreCompleto ?? email
        let partes = base.split(whereSeparator: { $0 == " " || $0 == "@" }).prefix(2)
        let letras = partes.compactMap { $0.first.map { String($0).uppercased() } }.joined()
        return letras.isEmpty ? "?" : letras
    }
}

/// `{ accessToken, user }` de login y registro.
struct RespuestaAcceso: Decodable {
    let accessToken: String
    let user: Usuario
}

/// Sesión de la app: token, cuenta y la interfaz que está abierta.
///
/// - El token vive en el Llavero (Keychain), nunca en UserDefaults.
/// - El rol elige la interfaz; la cuenta puede pasar a otra de `perfilesDisponibles`.
/// - Un 401 en cualquier llamada con sesión cierra la sesión (Android: `SessionStore.refrescarCuenta`).
@MainActor
@Observable
final class SessionStore {

    private(set) var usuario: Usuario?
    private(set) var perfilElegido: Perfil?
    /// Aviso para la pantalla de Entrar tras cerrarse la sesión sola («Tu sesión venció»).
    var avisoDeEntrada: String?

    @ObservationIgnored let api: ApiClient
    @ObservationIgnored private let caja: CajaDeToken
    @ObservationIgnored private let almacen: AlmacenSeguro
    @ObservationIgnored private let defaults: UserDefaults

    private enum Clave {
        static let token = "accessToken"
        static let usuario = "usuario"
        static let perfil = "perfilElegido"
        /// Dueña de los boletos guardados. Sobrevive a una sesión vencida, no a un cierre voluntario.
        static let ultimaCuenta = "ultimaCuenta"
    }

    init(
        almacen: AlmacenSeguro = AlmacenLlavero(),
        defaults: UserDefaults = .standard,
        apiBase: URL = Configuracion.apiBase,
        urlSession: URLSession? = nil
    ) {
        #if DEBUG
        // SOLO EN LA VERSIÓN DE PRUEBAS: las pruebas de UI que sacan las capturas del capataz lanzan la app con
        // `-BT_REINICIAR_SESION 1` para empezar cada perfil sin sesión (el llavero del simulador sobrevive entre
        // lanzamientos). En una versión de tienda este bloque no existe.
        if UserDefaults.standard.bool(forKey: "BT_REINICIAR_SESION") {
            almacen.borrar(Clave.token)
            almacen.borrar(Clave.usuario)
            almacen.borrar(Clave.ultimaCuenta)
            defaults.removeObject(forKey: Clave.perfil)
            AlmacenCartera(almacen: almacen).borrarTodo()
            AlmacenCompra(almacen: almacen).borrarTodo()
            // El turno de caja, la terminal y los intentos de taquilla viven en UserDefaults (`taquilla.*`): sin
            // esto la segunda variante de capturas no vería la hoja «Abrir caja».
            for llave in defaults.dictionaryRepresentation().keys where llave.hasPrefix("taquilla.") {
                defaults.removeObject(forKey: llave)
            }
        }
        #endif
        let caja = CajaDeToken()
        self.caja = caja
        self.almacen = almacen
        self.defaults = defaults
        self.api = ApiClient(base: apiBase, caja: caja, sesion: urlSession)

        if let token = almacen.leerTexto(Clave.token), !token.isEmpty,
           let datos = almacen.leer(Clave.usuario),
           let u = try? JSONDecoder().decode(Usuario.self, from: datos) {
            caja.valor = token
            self.usuario = u
            self.perfilElegido = defaults.string(forKey: Clave.perfil).flatMap { Perfil(rawValue: $0) }
        } else {
            almacen.borrar(Clave.token)
            almacen.borrar(Clave.usuario)
        }
        self.api.alNoAutorizado = { [weak self] in
            Task { @MainActor [weak self] in self?.sesionVencida() }
        }
    }

    // MARK: Estado

    var estaAutenticado: Bool { usuario != nil }

    var rol: String { usuario?.role ?? "CUSTOMER" }

    /// Interfaz abierta ahora: la elegida si el rol la permite, o la del rol.
    var perfilActivo: Perfil {
        if let elegido = perfilElegido, perfilesDisponibles(rol).contains(elegido) { return elegido }
        return perfilDe(rol)
    }

    var perfilesAlcanzables: [Perfil] { perfilesDisponibles(rol) }

    /// Rutas del comprador (cartelera, compra, reventa, cartera) ya atadas a esta sesión.
    var comprador: ApiComprador { ApiComprador(api: api, almacen: almacen) }

    // MARK: Acciones

    func entrar(correo: String, contrasena: String) async throws {
        do {
            let datos = try await api.post(
                "auth/login",
                json: ["email": correo.trimmingCharacters(in: .whitespacesAndNewlines), "password": contrasena],
                auth: false
            )
            try guardarAcceso(datos)
        } catch let e as ApiError where e.codigo == 401 {
            throw ApiError(
                codigo: 401, mensaje: "Correo o contraseña incorrectos.", mensajeServidor: e.mensajeServidor,
                razon: e.razon, codigoError: e.codigoError, reintentarEnSegundos: nil, cuerpo: e.cuerpo
            )
        }
    }

    func registrar(_ datos: DatosRegistro) async throws {
        let respuesta = try await api.post("auth/register", json: ValidadorRegistro.cuerpo(datos), auth: false)
        try guardarAcceso(respuesta)
    }

    /// `POST /auth/forgot-password`. Responde siempre igual para no revelar qué correos existen.
    func olvideContrasena(correo: String) async throws {
        _ = try await api.post(
            "auth/forgot-password",
            json: ["email": correo.trimmingCharacters(in: .whitespacesAndNewlines)],
            auth: false
        )
    }

    /// Relee la cuenta: si un admin cambió el rol, la app abre la interfaz nueva sin cerrar sesión.
    /// Un 401 cierra la sesión (lo hace `ApiClient`).
    func refrescarCuenta() async {
        guard estaAutenticado else { return }
        if let u = try? await api.get("auth/me", como: Usuario.self) {
            asignar(u)
        }
    }

    func elegirPerfil(_ perfil: Perfil) {
        guard perfilesDisponibles(rol).contains(perfil) else { return }
        perfilElegido = perfil
        defaults.set(perfil.rawValue, forKey: Clave.perfil)
    }

    /// Cierre voluntario: se van la sesión y las claves de firma de los boletos (son de esta cuenta).
    func cerrarSesion() {
        salir(borrarBoletos: true)
    }

    /// Un 401 no borra los boletos guardados: si es la misma cuenta, al volver a entrar siguen ahí.
    private func sesionVencida() {
        guard estaAutenticado else { return }
        salir(borrarBoletos: false)
        avisoDeEntrada = "Tu sesión venció. Vuelve a entrar."
    }

    private func salir(borrarBoletos: Bool) {
        caja.valor = nil
        usuario = nil
        perfilElegido = nil
        almacen.borrar(Clave.token)
        almacen.borrar(Clave.usuario)
        defaults.removeObject(forKey: Clave.perfil)
        if borrarBoletos {
            almacen.borrar(Clave.ultimaCuenta)
            AlmacenCartera(almacen: almacen).borrarTodo()
            AlmacenCompra(almacen: almacen).borrarTodo()
        }
    }

    // MARK: Interno

    private func guardarAcceso(_ datos: Data) throws {
        let acceso = try api.decodificar(RespuestaAcceso.self, de: datos)
        // Otra cuenta en el mismo teléfono no hereda los boletos de la anterior.
        if let anterior = almacen.leerTexto(Clave.ultimaCuenta), anterior != acceso.user.id {
            AlmacenCartera(almacen: almacen).borrarTodo()
            AlmacenCompra(almacen: almacen).borrarTodo()
        }
        almacen.guardarTexto(acceso.user.id, clave: Clave.ultimaCuenta)
        caja.valor = acceso.accessToken
        almacen.guardarTexto(acceso.accessToken, clave: Clave.token)
        perfilElegido = nil
        defaults.removeObject(forKey: Clave.perfil)
        avisoDeEntrada = nil
        asignar(acceso.user)
    }

    private func asignar(_ u: Usuario) {
        usuario = u
        if let datos = try? JSONEncoder().encode(u) {
            almacen.guardar(datos, clave: Clave.usuario)
        }
    }
}
