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
    /// Los módulos que el servidor le da a esta cuenta. Solo vienen en `GET auth/me`; nil = vale la copia de la app.
    var modules: [String]?

    enum CodingKeys: String, CodingKey {
        case id, email, firstName, lastName, role, organizationId, organizationName, phone, modules
    }

    init(
        id: String, email: String, firstName: String? = nil, lastName: String? = nil, role: String = "CUSTOMER",
        organizationId: String? = nil, organizationName: String? = nil, phone: String? = nil,
        modules: [String]? = nil
    ) {
        self.id = id
        self.email = email
        self.firstName = firstName
        self.lastName = lastName
        self.role = role
        self.organizationId = organizationId
        self.organizationName = organizationName
        self.phone = phone
        self.modules = modules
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
        self.modules = try? c.decodeIfPresent([String].self, forKey: .modules)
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
    /// Token de renovación (de un solo uso). Falta en una respuesta de un servidor viejo: esa sesión no se renueva.
    let refreshToken: String?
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
    /// Quién era la persona del equipo (taquilla, puerta, promotor, admin) cuya sesión venció: la pantalla de Entrar dice
    /// «Tu sesión venció», trae su correo y no ofrece «Crea tu cuenta». `nil` para un comprador y tras un cierre voluntario.
    private(set) var sesionVencidaInfo: SesionVencidaInfo?
    /// Aviso de una sola vez tras entrar (por ejemplo, «Tu cuenta ahora entra con Google»). `RootView` lo muestra.
    var avisoUnico: AvisoUnico?

    @ObservationIgnored let api: ApiClient
    @ObservationIgnored private let caja: CajaDeToken
    @ObservationIgnored private let almacen: AlmacenSeguro
    @ObservationIgnored private let defaults: UserDefaults

    private enum Clave {
        static let token = "accessToken"
        /// Token de renovación: con él un 401 se cambia por una sesión nueva sin volver a Entrar (`ApiClient`).
        static let renovacion = "refreshToken"
        static let usuario = "usuario"
        static let perfil = "perfilElegido"
        /// Dueña de los boletos guardados. Sobrevive a una sesión vencida, no a un cierre voluntario.
        static let ultimaCuenta = "ultimaCuenta"
        /// Con qué entró esta sesión: `password`, `google` o `apple`. Al eliminar la cuenta decide qué se pide para
        /// reconfirmar. Una sesión vieja (de antes de esta versión) no lo trae. No es un secreto.
        static let metodo = "metodoDeAcceso"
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
            almacen.borrar(Clave.renovacion)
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
            AlmacenSesionVencida(defaults: defaults).limpiar()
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
            caja.renovacion = almacen.leerTexto(Clave.renovacion)
            ModulosDelServidor.poner(rol: u.role, modulos: u.modules)
            self.usuario = u
            self.perfilElegido = defaults.string(forKey: Clave.perfil).flatMap { Perfil(rawValue: $0) }
            AlmacenSesionVencida(defaults: defaults).limpiar()
        } else {
            almacen.borrar(Clave.token)
            almacen.borrar(Clave.renovacion)
            almacen.borrar(Clave.usuario)
            // Si la app se cerró con la sesión vencida, al abrirla sigue diciendo «Tu sesión venció».
            self.sesionVencidaInfo = AlmacenSesionVencida(defaults: defaults).leer()
        }
        self.api.alNoAutorizado = { [weak self] in
            Task { @MainActor [weak self] in self?.sesionVencida() }
        }
        // La sesión renovada se guarda EN EL MOMENTO y en el mismo hilo: el token de renovación anterior ya se quemó en el
        // servidor y, si la app se cerrara antes de guardar el nuevo, la persona tendría que volver a Entrar.
        let guardan: AlmacenSeguro = almacen
        self.api.alRenovarSesion = { (nueva: SesionRenovada) in
            guardan.guardarTexto(nueva.accessToken, clave: Clave.token)
            if let renovacion = nueva.refreshToken {
                guardan.guardarTexto(renovacion, clave: Clave.renovacion)
            } else {
                guardan.borrar(Clave.renovacion)
            }
        }
        self.api.alOlvidarRenovacion = {
            guardan.borrar(Clave.renovacion)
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

    /// Quien administra y además vende o escanea elige con qué perfil entra. Se pregunta una vez, hasta que cierre sesión; un cajero,
    /// un promotor o quien solo escanea entran directo a lo suyo.
    var debeElegirPerfil: Bool {
        guard estaAutenticado, perfilElegido == nil, perfilDe(rol) == .admin else { return false }
        return perfilesAlcanzables.filter { (p: Perfil) -> Bool in p != .comprador }.count > 1
    }

    /// Rutas del comprador (cartelera, compra, reventa, cartera) ya atadas a esta sesión.
    var comprador: ApiComprador { ApiComprador(api: api, almacen: almacen) }

    /// Rutas de «Mi cuenta» (compras, facturas, reembolsos, transferencias, perfil) ya atadas a esta sesión.
    var cuenta: ApiCuenta { ApiCuenta(api: api) }

    /// El servidor ya guardó el nombre o el celular nuevos (`PATCH auth/me`): la app muestra lo nuevo sin volver a Entrar.
    func aplicarCuenta(_ u: Usuario) {
        guard u.id == usuario?.id else { return }
        asignar(u)
    }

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

    /// `POST /auth/code/request`: manda al correo el código de 6 dígitos. El servidor responde igual exista o no la cuenta (no
    /// revela correos). Devuelve cuántos segundos vive el código. Un 503 aquí es «no podemos mandar códigos», no saturación: sin
    /// reintentos.
    @discardableResult
    func pedirCodigo(correo: String) async throws -> Int {
        let datos = try await api.post(
            "auth/code/request",
            json: ["email": correo.trimmingCharacters(in: .whitespacesAndNewlines)],
            auth: false,
            reintentar503: false
        )
        return ReglasCodigo.vigencia(de: datos)
    }

    /// `POST /auth/code/verify`: cambia el código por la misma sesión que da `auth/login`.
    func verificarCodigo(correo: String, codigo: String) async throws {
        let datos = try await api.post(
            "auth/code/verify",
            json: [
                "email": correo.trimmingCharacters(in: .whitespacesAndNewlines),
                "code": ReglasCodigo.soloDigitos(codigo),
            ],
            auth: false,
            reintentar503: false
        )
        try guardarAcceso(datos, metodo: "codigo")
    }

    /// Confirmar el correo ya con sesión (Mis boletos): el mismo `POST /auth/code/verify`, pero la cuenta, el perfil elegido
    /// y los boletos del teléfono se quedan como están; solo cambian los tokens (el servidor cierra las sesiones anteriores
    /// y quita la contraseña puesta antes de confirmar, así que la cuenta queda entrando con código).
    func confirmarCorreo(correo: String, codigo: String) async throws {
        let datos = try await api.post(
            "auth/code/verify",
            json: [
                "email": correo.trimmingCharacters(in: .whitespacesAndNewlines),
                "code": ReglasCodigo.soloDigitos(codigo),
            ],
            auth: false,
            reintentar503: false
        )
        guardarSesionNueva(datos)
        defaults.set("codigo", forKey: Clave.metodo)
    }

    /// Alta sin contraseña (Adam, 20-12-2026): nombre completo y correo. El API crea la cuenta si falta y manda el código; la
    /// sesión sale de `verificarCodigo`. Devuelve cuántos segundos vive el código.
    @discardableResult
    func registrarSinClave(nombre: String, correo: String) async throws -> Int {
        let datos = try await api.post(
            "auth/register",
            json: ReglasAlta.cuerpo(nombre: nombre, correo: correo),
            auth: false,
            reintentar503: false
        )
        return ReglasCodigo.vigencia(de: datos)
    }

    func registrar(_ datos: DatosRegistro) async throws {
        let respuesta = try await api.post("auth/register", json: ValidadorRegistro.cuerpo(datos), auth: false)
        try guardarAcceso(respuesta)
    }

    /// `POST /auth/social/nonce`: el código de un solo uso que va dentro de la prueba de Apple o Google. Un 503 aquí
    /// es «no configurado», no saturación: sin reintentos.
    func nonceSocial() async throws -> String {
        let datos = try await api.post("auth/social/nonce", auth: false, reintentar503: false)
        return try SocialAuth.leerNonce(datos)
    }

    /// `POST /auth/google|apple` con la prueba que dejó el proveedor. Guarda la sesión igual que el correo y la
    /// contraseña, y deja el aviso de una vez si el servidor quitó la contraseña de la cuenta.
    func entrarConProveedor(_ prueba: PruebaSocial) async throws -> AccesoSocial {
        let datos = try await api.post(
            prueba.proveedor.rutaDeEntrada,
            json: SocialAuth.cuerpoDeEntrada(prueba),
            auth: false,
            reintentar503: false
        )
        let acceso = SocialAuth.leerAcceso(datos)
        try guardarAcceso(datos, metodo: prueba.proveedor.rawValue)
        if acceso.contrasenaQuitada { avisoUnico = AvisoUnico.contrasenaQuitada(prueba.proveedor) }
        return acceso
    }

    /// Con qué entró esta sesión (decide qué se pide al eliminar la cuenta). Sin dato: contraseña.
    var metodoDeAcceso: MetodoReauth {
        switch defaults.string(forKey: Clave.metodo) {
        case "google": return .google
        case "apple": return .apple
        // Entró con el código del correo: si la cuenta no tiene contraseña, así confirma la baja.
        case "codigo": return .codigo
        default: return .contrasena
        }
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
        olvidarSesionVencida()
    }

    /// Un 401 no borra los boletos guardados: si es la misma cuenta, al volver a entrar siguen ahí.
    ///
    /// Si era alguien del equipo se anota ANTES de cerrar quién era (perfil, correo y método, nada secreto): así la pantalla
    /// de Entrar dice «Tu sesión venció» con su correo ya puesto. El turno de caja y la cola de la puerta no se tocan: viven
    /// aparte y siguen en el teléfono.
    private func sesionVencida() {
        guard estaAutenticado else { return }
        let almacenVencida = AlmacenSesionVencida(defaults: defaults)
        let perfil = perfilActivo
        let correo = usuario?.email
        let metodo = metodoDeAcceso
        salir(borrarBoletos: false)
        avisoDeEntrada = "Tu sesión venció. Vuelve a entrar."
        if almacenVencida.marcar(perfil: perfil, correo: correo, metodo: metodo) {
            sesionVencidaInfo = almacenVencida.leer()
        } else {
            sesionVencidaInfo = nil
        }
    }

    private func olvidarSesionVencida() {
        AlmacenSesionVencida(defaults: defaults).limpiar()
        sesionVencidaInfo = nil
    }

    /// La baja ya se hizo en el servidor (`DELETE /auth/me` dio 200): borra TODO lo de esta cuenta en el teléfono (boletos,
    /// listas y claves de la puerta, turno de caja, búsquedas, archivos) y deja la app en Entrar con «Tu cuenta se
    /// eliminó.». Cada paso es independiente; los tokens se quitan al final, pase lo que pase.
    func borrarTodoPorBaja() {
        LimpiezaLocal.alEliminarCuenta(
            usuarioId: usuario?.id,
            cartera: AlmacenCartera(almacen: almacen),
            compra: AlmacenCompra(almacen: almacen),
            defaults: defaults
        )
        caja.valor = nil
        caja.renovacion = nil
        almacen.borrar(Clave.token)
        almacen.borrar(Clave.renovacion)
        almacen.borrar(Clave.usuario)
        almacen.borrar(Clave.ultimaCuenta)
        defaults.removeObject(forKey: Clave.perfil)
        defaults.removeObject(forKey: Clave.metodo)
        perfilElegido = nil
        avisoUnico = nil
        olvidarSesionVencida()
        avisoDeEntrada = "Tu cuenta se eliminó."
        usuario = nil
    }

    private func salir(borrarBoletos: Bool) {
        MemoriaDePantallas.borrar()
        // Todo cierre (el botón, un 401, volver a entrar) borra la lista y las claves de la puerta de esta persona. La
        // cola sin subir sí se queda: sigue ahí hasta que llegue al servidor. Va ANTES de quitar el id.
        BorradoPuerta.cerrarSesion(usuarioId: usuario?.id)
        defaults.removeObject(forKey: Clave.metodo)
        caja.valor = nil
        caja.renovacion = nil
        ModulosDelServidor.poner(rol: nil, modulos: nil)
        usuario = nil
        perfilElegido = nil
        almacen.borrar(Clave.token)
        almacen.borrar(Clave.renovacion)
        almacen.borrar(Clave.usuario)
        defaults.removeObject(forKey: Clave.perfil)
        if borrarBoletos {
            almacen.borrar(Clave.ultimaCuenta)
            AlmacenCartera(almacen: almacen).borrarTodo()
            AlmacenCompra(almacen: almacen).borrarTodo()
            // Los guardados con el corazón son de la cuenta: otra persona en este teléfono no debe ver los de la anterior.
            GuardadosModelo.compartido.olvidar()
            // Y sus recordatorios de eventos: este teléfono ya no le avisa a esa cuenta.
            Task { await RecordatoriosLocales.olvidar() }
        }
    }

    // MARK: Interno

    private func guardarAcceso(_ datos: Data, metodo: String = "password") throws {
        let acceso = try api.decodificar(RespuestaAcceso.self, de: datos)
        // Otra cuenta en el mismo teléfono no hereda los boletos de la anterior.
        if let anterior = almacen.leerTexto(Clave.ultimaCuenta), anterior != acceso.user.id {
            AlmacenCartera(almacen: almacen).borrarTodo()
            AlmacenCompra(almacen: almacen).borrarTodo()
        }
        almacen.guardarTexto(acceso.user.id, clave: Clave.ultimaCuenta)
        caja.valor = acceso.accessToken
        almacen.guardarTexto(acceso.accessToken, clave: Clave.token)
        caja.renovacion = acceso.refreshToken
        if let renovacion = acceso.refreshToken {
            almacen.guardarTexto(renovacion, clave: Clave.renovacion)
        } else {
            almacen.borrar(Clave.renovacion)
        }
        perfilElegido = nil
        defaults.removeObject(forKey: Clave.perfil)
        defaults.set(metodo, forKey: Clave.metodo)
        avisoDeEntrada = nil
        olvidarSesionVencida()
        asignar(acceso.user)
    }

    /// La sesión nueva que devuelve un cambio de contraseña (`POST auth/me/password`): el servidor cierra las demás y emite
    /// tokens nuevos. Cambia solo los tokens: la cuenta, el perfil elegido y los boletos se quedan como están.
    func guardarSesionNueva(_ datos: Data) {
        guard let nueva = SesionRenovada.leer(datos) else { return }
        caja.valor = nueva.accessToken
        caja.renovacion = nueva.refreshToken
        almacen.guardarTexto(nueva.accessToken, clave: Clave.token)
        if let renovacion = nueva.refreshToken {
            almacen.guardarTexto(renovacion, clave: Clave.renovacion)
        } else {
            almacen.borrar(Clave.renovacion)
        }
    }

    private func asignar(_ nueva: Usuario) {
        var u = nueva
        // Solo `auth/me` trae los módulos: una respuesta sin ellos (editar el nombre) conserva los que ya se sabían.
        if u.modules == nil, let antes = usuario, antes.id == u.id, antes.role == u.role { u.modules = antes.modules }
        // Antes de avisar a las pantallas: al redibujarse ya leen la lista nueva.
        ModulosDelServidor.poner(rol: u.role, modulos: u.modules)
        usuario = u
        if let datos = try? JSONEncoder().encode(u) {
            almacen.guardar(datos, clave: Clave.usuario)
        }
    }
}
