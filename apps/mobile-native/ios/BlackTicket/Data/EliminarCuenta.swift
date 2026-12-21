import Foundation
import Observation

// Eliminar mi cuenta: `DELETE /auth/me` (`apps/api/src/modules/auth/account-deletion.service.ts`). Gemelo de
// `data/EliminarCuenta.kt` de Android.
//
// El API anonimiza la cuenta (no borra órdenes ni boletos, que son contabilidad). Para que no baste con tener el
// token, pide reconfirmar quién es: la contraseña o —si la cuenta solo entra con Google o con Apple— un ID token de
// menos de 5 minutos con un nonce nuevo.
//
// Reglas que esta app respeta:
//  - 403 NO cierra la sesión: es la contraseña o el token equivocados. Se marca en el campo. (El API usa 403 a
//    propósito: un 401 significa «sesión vencida» y la app saldría a Entrar.)
//  - 409 FUTURE_TICKETS trae los boletos que se perderían: se enseñan y, si la persona acepta, se manda OTRA vez con
//    `?confirmar=true`. Con Google o Apple, la segunda llamada necesita un token y un nonce NUEVOS (los de la primera
//    ya se gastaron aunque la baja no se hiciera).
//  - 409 SOLE_ADMIN, ACTIVE_RESALE, PENDING_PAYOUT y TRY_AGAIN: se muestra su mensaje.
//  - Con 200 sí se borra todo lo que hay en el teléfono (ver `LimpiezaLocal`).
//  - Una cuenta SIN contraseña (entra con código al correo) confirma con ese código: `POST auth/code/request` y luego la baja con
//    `{ code }`. El código es de un solo uso y el API lo gasta ANTES de revisar el resto: tras un rechazo de negocio (boletos
//    futuros, reventa activa…) la segunda llamada necesita un código NUEVO, igual que con Google o Apple.

/// Con qué se demuestra que la cuenta es de quien la pide borrar.
enum MetodoReauth: String, Equatable, CaseIterable {
    case contrasena
    case google
    case apple
    /// El código de 6 dígitos que llega al correo (cuentas sin contraseña). Su `rawValue` es el mismo «codigo» con que se guarda
    /// la forma de entrar (`SessionStore.metodoDeAcceso`).
    case codigo

    /// El proveedor social de este método, si lo es.
    var proveedor: ProveedorSocial? {
        switch self {
        case .contrasena, .codigo: return nil
        case .google: return .google
        case .apple: return .apple
        }
    }

    /// Lo que el API llama a este método en `methods` («password», «google», «apple», «code»).
    init?(claveDelApi: String) {
        switch claveDelApi.lowercased() {
        case "password": self = .contrasena
        case "google": self = .google
        case "apple": self = .apple
        case "code": self = .codigo
        default: return nil
        }
    }

    /// «Google», «Apple»; para la contraseña, «tu contraseña»; para el código, «el código de tu correo».
    var nombre: String {
        switch self {
        case .contrasena: return "tu contraseña"
        case .codigo: return "el código de tu correo"
        case .google, .apple: return proveedor?.nombre ?? "tu contraseña"
        }
    }
}

/// La reconfirmación que se manda. Nada de esto se imprime.
enum Reautenticacion: CustomStringConvertible, CustomDebugStringConvertible {
    case contrasena(String)
    case social(PruebaSocial)
    case codigo(String)

    var description: String {
        switch self {
        case .contrasena: return "Reautenticacion.contrasena(•••)"
        case .social(let prueba): return "Reautenticacion.social(\(prueba.proveedor.rawValue), •••)"
        case .codigo: return "Reautenticacion.codigo(•••)"
        }
    }
    var debugDescription: String { description }

    var esSocial: Bool { proveedor != nil }

    /// El proveedor de la prueba, si es una reconfirmación con Google o Apple.
    var proveedor: ProveedorSocial? {
        if case .social(let prueba) = self { return prueba.proveedor }
        return nil
    }

    var esContrasena: Bool {
        if case .contrasena = self { return true }
        return false
    }

    var esCodigo: Bool {
        if case .codigo = self { return true }
        return false
    }
}

/// Un boleto de un evento futuro que se perdería.
struct BoletoPorPerder: Equatable, Identifiable {
    var id: String
    var evento: String
    var iniciaIso: String?
    /// «Sección A · Fila 3 · Asiento 12», o `nil` si es entrada general.
    var lugar: String?

    /// «sáb 14 dic · 8:00 p. m. · Sección A · Fila 3 · Asiento 12».
    var detalle: String {
        var partes: [String] = []
        if iniciaIso != nil { partes.append(Formato.fechaHora(iniciaIso)) }
        if let lugar { partes.append(lugar) }
        return partes.joined(separator: " · ")
    }
}

enum MotivoBaja: Equatable {
    case contrasenaIncorrecta
    case identidadIncorrecta
    /// El código del correo no coincide, venció o se agotaron los intentos.
    case codigoIncorrecto
    case faltaCredencial
    case adminUnico
    case reventaActiva
    case depositoPendiente
    case reintentar
    case sinMetodo
    case superAdmin
    case sesionVencida
    case sinPermiso
    case sinSenal
    case demasiadosIntentos
    case proveedorNoDisponible
    case servidor
    case otro
}

/// Un rechazo de la baja con lo que la pantalla necesita para seguir.
struct RechazoBaja: Equatable {
    var motivo: MotivoBaja
    var mensaje: String
    /// Con `faltaCredencial`: lo que el API acepta para esta cuenta.
    var metodos: [MetodoReauth] = []
    /// Con Google o Apple: el nonce o el token ya no sirven; pedir otros y probar una vez más.
    var reintentable = false
    /// Lo que el API pidió no está en esta app: solo soporte puede ayudar.
    var soloSoporte = false
    /// Con `proveedorNoDisponible`: el proveedor (Google o Apple) que el servidor no atiende; su botón deja de salir.
    var proveedor: ProveedorSocial? = nil
}

enum ResultadoBaja: Equatable {
    case eliminada(boletosPerdidos: Int)
    /// 409 FUTURE_TICKETS: `total` es el número real; `boletos` trae hasta 50.
    case confirmarBoletos(total: Int, boletos: [BoletoPorPerder])
    case rechazada(RechazoBaja)
}

enum BajaLogica {

    static let mensajeSinSenal = "Sin señal. No se eliminó tu cuenta; revisa tu conexión e inténtalo de nuevo."

    /// Cuerpo JSON de `DELETE /auth/me`.
    static func cuerpoDeBaja(_ reauth: Reautenticacion) -> [String: Any] {
        switch reauth {
        case .contrasena(let clave):
            return ["password": clave]
        case .social(let prueba):
            return ["provider": prueba.proveedor.clave, "idToken": prueba.idToken, "nonce": prueba.nonce]
        case .codigo(let codigo):
            return ["code": String(codigo.filter { $0.isASCII && $0.isNumber })]
        }
    }

    /// Los 6 dígitos que se escriben: solo cifras, sin espacios ni guiones (aunque se pegue «123 456»).
    static func codigoLimpio(_ texto: String) -> String {
        String(String(texto.filter { $0.isASCII && $0.isNumber }).prefix(6))
    }

    /// `confirmar=true` acepta perder los boletos de eventos que aún no pasan.
    static func rutaDeBaja(confirmar: Bool) -> String {
        confirmar ? "auth/me?confirmar=true" : "auth/me"
    }

    /// `forfeitedTickets` de la respuesta 200. Un 200 ya es «eliminada»: si la respuesta viniera rara no cambia eso.
    static func leerPerdidos(_ datos: Data) -> Int {
        let objeto = (try? JSONSerialization.jsonObject(with: datos)) as? [String: Any]
        return (objeto?["forfeitedTickets"] as? Int) ?? 0
    }

    private static func lugarDe(_ t: [String: Any]) -> String? {
        func texto(_ clave: String) -> String? {
            if let s = t[clave] as? String, !s.isEmpty { return s }
            if let n = t[clave] as? Int { return String(n) }
            return nil
        }
        var partes: [String] = []
        if let s = texto("section") { partes.append("Sección \(s)") }
        if let f = texto("row") { partes.append("Fila \(f)") }
        if let a = texto("seatNumber") { partes.append("Asiento \(a)") }
        return partes.isEmpty ? nil : partes.joined(separator: " · ")
    }

    /// El cuerpo del 409 FUTURE_TICKETS: `{ total, tickets:[{ id, eventTitle, startsAt, section, row, seatNumber }] }`.
    static func leerBoletosFuturos(_ cuerpo: Data?) -> ResultadoBaja {
        let objeto = cuerpo.flatMap { (try? JSONSerialization.jsonObject(with: $0)) as? [String: Any] } ?? [:]
        let lista = (objeto["tickets"] as? [[String: Any]]) ?? []
        var boletos: [BoletoPorPerder] = []
        for t in lista {
            guard let id = t["id"] as? String, !id.isEmpty else { continue }
            let titulo = (t["eventTitle"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? "Evento"
            let inicia = (t["startsAt"] as? String).flatMap { $0.isEmpty ? nil : $0 }
            boletos.append(BoletoPorPerder(id: id, evento: titulo, iniciaIso: inicia, lugar: lugarDe(t)))
        }
        // `total` es el número real aunque la lista llegue recortada a 50.
        let total = max((objeto["total"] as? Int) ?? boletos.count, boletos.count)
        return .confirmarBoletos(total: total, boletos: boletos)
    }

    /// Los métodos que el API pidió en `REAUTH_REQUIRED` (`methods`), en minúsculas.
    static func metodosPedidos(_ cuerpo: Data?) -> [String] {
        let objeto = cuerpo.flatMap { (try? JSONSerialization.jsonObject(with: $0)) as? [String: Any] }
        return ((objeto?["methods"] as? [Any]) ?? []).compactMap { ($0 as? String)?.lowercased() }
    }

    /// Traduce un error de `DELETE /auth/me` a lo que la pantalla sabe hacer. `usada` es la reconfirmación que se
    /// mandó: un 403 REAUTH_FAILED con contraseña se marca en el campo de contraseña; con Google o Apple, no.
    static func interpretar(_ error: Error, usada: Reautenticacion? = nil) -> ResultadoBaja {
        guard let e = error as? ApiError else {
            if error is URLError {
                return .rechazada(RechazoBaja(motivo: .sinSenal, mensaje: mensajeSinSenal))
            }
            return .rechazada(RechazoBaja(
                motivo: .otro, mensaje: "No se pudo eliminar tu cuenta. No se borró nada. Inténtalo de nuevo."
            ))
        }
        let codigo: String = e.codigoError?.uppercased() ?? ""
        let delServidor: String? = {
            let texto = e.mensajeServidor?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
            return texto.isEmpty ? nil : texto
        }()

        func rechazo(_ motivo: MotivoBaja, _ local: String, soloSoporte: Bool = false) -> ResultadoBaja {
            .rechazada(RechazoBaja(motivo: motivo, mensaje: delServidor ?? local, soloSoporte: soloSoporte))
        }

        switch codigo {
        case "FUTURE_TICKETS":
            return leerBoletosFuturos(e.cuerpo)
        case "SOLE_ADMIN":
            return rechazo(
                .adminUnico,
                "Eres el único administrador de tu organización. Nombra a otro administrador antes de eliminar tu cuenta."
            )
        case "ACTIVE_RESALE":
            return rechazo(
                .reventaActiva,
                "Tienes boletos publicados en reventa. Cancela las publicaciones antes de eliminar tu cuenta."
            )
        case "PENDING_PAYOUT":
            return rechazo(
                .depositoPendiente,
                "Tienes un depósito pendiente (venta en reventa o reembolso). Espera a que se pague y vuelve a intentarlo."
            )
        case "TRY_AGAIN":
            return rechazo(.reintentar, "Tu cuenta cambió mientras se eliminaba. Inténtalo de nuevo.")
        case "SUPER_ADMIN_PROTECTED":
            return rechazo(
                .superAdmin, "Una cuenta de súper administrador no se puede eliminar desde la app.", soloSoporte: true
            )
        case "NO_REAUTH_METHOD":
            return rechazo(
                .sinMetodo,
                "No podemos confirmar tu identidad desde la app. Escribe a soporte para eliminar tu cuenta.",
                soloSoporte: true
            )
        case "SOCIAL_LOGIN_NOT_CONFIGURED":
            // El servidor no atiende a ese proveedor: la persona confirma con el código que llega a su correo (el API lo acepta
            // para toda cuenta sin contraseña), no se queda sin salida.
            let proveedor: ProveedorSocial = usada?.proveedor ?? .google
            return .rechazada(RechazoBaja(
                motivo: .proveedorNoDisponible,
                mensaje: "Confirmar con \(proveedor.nombre) no está disponible por ahora. Confirma con un código que te mandamos a tu correo.",
                metodos: [.codigo],
                proveedor: proveedor
            ))
        case "REAUTH_REQUIRED":
            let pedidos = metodosPedidos(e.cuerpo)
            let metodos = pedidos.compactMap { MetodoReauth(claveDelApi: $0) }
            if metodos.isEmpty && !pedidos.isEmpty {
                return .rechazada(RechazoBaja(
                    motivo: .sinMetodo,
                    mensaje: "Tu cuenta entra con otro servicio, que esta app no puede usar. Escribe a soporte para eliminar tu cuenta.",
                    soloSoporte: true
                ))
            }
            let texto: String
            if metodos.contains(.contrasena) {
                texto = "Escribe tu contraseña para eliminar tu cuenta."
            } else if metodos.contains(.codigo) && !metodos.contains(.apple) && !metodos.contains(.google) {
                texto = "Te mandamos un código a tu correo. Escríbelo para eliminar tu cuenta."
            } else if metodos.contains(.apple) && !metodos.contains(.google) {
                texto = "Tu cuenta entra con Apple. Confírmala con Apple para eliminarla."
            } else {
                texto = "Tu cuenta entra con Google. Confírmala con Google para eliminarla."
            }
            return .rechazada(RechazoBaja(motivo: .faltaCredencial, mensaje: texto, metodos: metodos))
        default:
            break
        }

        // 401: el token de SESIÓN ya no vale. Es lo único que sí manda a Entrar.
        if e.codigo == 401 {
            return .rechazada(RechazoBaja(motivo: .sesionVencida, mensaje: "Tu sesión venció. Vuelve a entrar."))
        }
        // 403 con un código de Google o Apple (nonce, token reusado…): el API ya lo trae como 403, no 401.
        if ErroresSociales.esReintentable(codigo) {
            let nombre: String = usada?.proveedor?.nombre ?? "Google"
            return .rechazada(RechazoBaja(
                motivo: .identidadIncorrecta,
                mensaje: "No pudimos confirmar tu cuenta de \(nombre). Inténtalo de nuevo.",
                reintentable: true
            ))
        }
        if codigo == "REAUTH_FAILED" {
            if usada?.esContrasena == true {
                return .rechazada(RechazoBaja(motivo: .contrasenaIncorrecta, mensaje: "La contraseña no es correcta."))
            }
            if usada?.esCodigo == true {
                return .rechazada(RechazoBaja(
                    motivo: .codigoIncorrecto, mensaje: delServidor ?? "No pudimos validar el código. Pide uno nuevo."
                ))
            }
            return .rechazada(RechazoBaja(
                motivo: .identidadIncorrecta,
                mensaje: delServidor ?? "No pudimos confirmar tu identidad. Inténtalo de nuevo."
            ))
        }
        if codigo == "INVALID_ID_TOKEN" || codigo == "EMAIL_NOT_VERIFIED" || codigo == "EMAIL_REQUIRED" {
            let proveedor: ProveedorSocial = usada?.proveedor ?? .google
            return .rechazada(RechazoBaja(
                motivo: .identidadIncorrecta, mensaje: ErroresSociales.deApi(e, proveedor: proveedor).mensaje
            ))
        }
        // El código del correo que no coincide, venció o se agotó llega como un 400 con su texto («El código no coincide. Te
        // quedan 2 intentos.»), sin `code`: se marca en el campo del código.
        if e.codigo == 400 && usada?.esCodigo == true {
            return .rechazada(RechazoBaja(
                motivo: .codigoIncorrecto, mensaje: delServidor ?? "El código no coincide. Pide uno nuevo."
            ))
        }
        if e.codigo == 403 {
            return .rechazada(RechazoBaja(motivo: .sinPermiso, mensaje: delServidor ?? "No tienes permiso para esto."))
        }
        if e.codigo == 429 {
            return .rechazada(RechazoBaja(
                motivo: .demasiadosIntentos, mensaje: "Demasiados intentos. Espera un minuto e inténtalo de nuevo."
            ))
        }
        if e.codigo == 0 {
            return .rechazada(RechazoBaja(motivo: .sinSenal, mensaje: mensajeSinSenal))
        }
        if (500...599).contains(e.codigo) {
            return .rechazada(RechazoBaja(
                motivo: .servidor, mensaje: "El servidor no responde. No se eliminó tu cuenta; inténtalo en un momento."
            ))
        }
        return .rechazada(RechazoBaja(motivo: .otro, mensaje: e.mensaje))
    }
}

// MARK: Llamada al API

protocol ServicioBaja {
    func eliminar(_ reauth: Reautenticacion, confirmar: Bool) async throws -> ResultadoBaja
    /// Manda al correo de la cuenta el código de 6 dígitos con el que se confirma la baja (cuentas sin contraseña).
    func pedirCodigo() async throws
    /// ¿Esta sesión sabe el correo de la cuenta? Si no, la hoja lo pide en lugar de mandar a soporte.
    var sabeElCorreo: Bool { get }
    /// Lo mismo que `pedirCodigo()` pero al correo que la persona escribió (la sesión no sabía el de la cuenta).
    func pedirCodigo(a correo: String) async throws
}

extension ServicioBaja {
    func pedirCodigo() async throws {}
    var sabeElCorreo: Bool { true }
    func pedirCodigo(a correo: String) async throws { try await pedirCodigo() }
}

struct BajaApi: ServicioBaja {
    let api: ApiClient
    /// El correo de la cuenta: a él llega el código.
    var correo: String? = nil

    var sabeElCorreo: Bool {
        !(correo ?? "").trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    /// `POST auth/code/request`. Un 503 aquí es «no podemos mandar códigos», no saturación: sin reintentos.
    func pedirCodigo() async throws {
        try await pedirCodigo(a: correo ?? "")
    }

    func pedirCodigo(a destino: String) async throws {
        let limpio = destino.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !limpio.isEmpty else {
            throw ApiError(
                codigo: 400, mensaje: "No encontramos el correo de tu cuenta. Escribe a soporte para eliminarla.",
                mensajeServidor: nil, razon: nil, codigoError: nil, reintentarEnSegundos: nil, cuerpo: nil
            )
        }
        _ = try await api.post("auth/code/request", json: ["email": limpio], auth: false, reintentar503: false)
    }

    func eliminar(_ reauth: Reautenticacion, confirmar: Bool) async throws -> ResultadoBaja {
        do {
            let datos = try await api.delete(
                "auth/me",
                json: BajaLogica.cuerpoDeBaja(reauth),
                consulta: confirmar ? ["confirmar": "true"] : [:],
                // Con Google o Apple, un 503 es «no está configurado»; con contraseña es saturación y sí se reintenta.
                reintentar503: !reauth.esSocial
            )
            return .eliminada(boletosPerdidos: BajaLogica.leerPerdidos(datos))
        } catch {
            if esCancelacion(error) { throw error }
            return BajaLogica.interpretar(error, usada: reauth)
        }
    }
}

// MARK: El flujo, paso a paso

enum PasoBaja: Equatable {
    case pedirCredencial
    case confirmarBoletos
    case eliminada
}

struct EstadoBaja: Equatable {
    var paso: PasoBaja = .pedirCredencial
    var metodo: MetodoReauth = .contrasena
    var contrasena = ""
    var enviando = false
    /// Error que se marca EN el campo de contraseña.
    var errorContrasena: String?
    /// Cualquier otro mensaje (arriba de los botones).
    var mensaje: String?
    /// Lo que el API acepta no está en esta app: solo queda escribir a soporte.
    var soloSoporte = false
    var sesionVencida = false
    var boletos: [BoletoPorPerder] = []
    var totalBoletos = 0
    /// Los 6 dígitos que se escriben (método `.codigo`).
    var codigo = ""
    /// Ya se mandó un código al correo (y todavía no se gastó).
    var codigoPedido = false
    var pidiendoCodigo = false
    /// Error que se marca EN el campo del código.
    var errorCodigo: String?
    /// El código del correo es una forma válida de confirmar para esta cuenta (entró con código, o el API lo ofreció).
    var ofreceCodigo = false
    /// Esta sesión no sabe el correo de la cuenta: la persona lo escribe para recibir el código en lugar de ir a soporte.
    var faltaCorreo = false
    /// El correo que la persona escribió (solo con `faltaCorreo`).
    var correo = ""
    /// Error que se marca EN el campo del correo.
    var errorCorreo: String?
    /// A dónde salió el código, ya enmascarado («an***@correo.com»), cuando el correo lo escribió la persona.
    var correoDelCodigo: String?
}

/// Lo que pasa en la hoja de «Eliminar mi cuenta», sin pantallas ni red: se prueba sin Mac ni simulador de red.
/// Un envío a la vez (el doble toque no manda dos bajas) y un reintento con Google o Apple si el nonce se gastó.
@MainActor
@Observable
final class FlujoBaja {

    private(set) var estado: EstadoBaja

    @ObservationIgnored private let servicio: ServicioBaja
    /// Con qué métodos sociales se puede confirmar ahora (los que el servidor atiende y esta compilación trae). Cambia si
    /// llega una respuesta nueva de `app/config` con la hoja ya abierta (`actualizarDisponibles`).
    @ObservationIgnored private var disponibles: Set<MetodoReauth>
    /// Cómo entró la cuenta: de ahí parte la hoja (si ese método ya no se puede usar, ofrece el código al correo).
    @ObservationIgnored private let metodoInicial: MetodoReauth
    /// Esta sesión no sabe el correo de la cuenta (se decide al abrir la hoja).
    @ObservationIgnored private let faltaCorreo: Bool
    /// Se llama UNA vez, en cuanto el servidor dice que la cuenta ya no existe: aquí se borra todo lo del teléfono, sin
    /// depender de que la hoja siga en pantalla.
    @ObservationIgnored private let alEliminada: () -> Void
    /// El servidor dijo que no atiende a este proveedor: su botón deja de salir en toda la app.
    @ObservationIgnored private let alProveedorNoDisponible: (ProveedorSocial) -> Void

    init(
        servicio: ServicioBaja,
        metodoInicial: MetodoReauth,
        disponibles: Set<MetodoReauth>,
        alEliminada: @escaping () -> Void = {},
        alProveedorNoDisponible: @escaping (ProveedorSocial) -> Void = { _ in }
    ) {
        self.servicio = servicio
        self.disponibles = disponibles
        self.metodoInicial = metodoInicial
        self.alEliminada = alEliminada
        self.alProveedorNoDisponible = alProveedorNoDisponible
        let falta = !servicio.sabeElCorreo
        self.faltaCorreo = falta
        self.estado = FlujoBaja.estadoInicial(metodo: metodoInicial, disponibles: disponibles, faltaCorreo: falta)
    }

    private static func disponible(_ metodo: MetodoReauth, _ disponibles: Set<MetodoReauth>) -> Bool {
        metodo == .contrasena || metodo == .codigo || disponibles.contains(metodo)
    }

    private static func mensajeSinProveedor(_ metodo: MetodoReauth) -> String {
        "Tu cuenta entra con \(metodo.nombre), y confirmar con \(metodo.nombre) no está disponible en esta versión. "
            + "Escribe a soporte para eliminar tu cuenta."
    }

    /// Arranque de la hoja. Si la cuenta entraba con Google o Apple y esa vía no se puede usar (el servidor no la atiende, o
    /// esta compilación no la trae), nadie se queda sin forma de confirmar: se parte del código de 6 dígitos al correo, que el
    /// API acepta para cualquier cuenta sin contraseña.
    private static func estadoInicial(
        metodo: MetodoReauth, disponibles: Set<MetodoReauth>, faltaCorreo: Bool
    ) -> EstadoBaja {
        if !disponible(metodo, disponibles) {
            var porCodigo = EstadoBaja(metodo: .codigo)
            porCodigo.ofreceCodigo = true
            porCodigo.faltaCorreo = faltaCorreo
            return porCodigo
        }
        var inicial = EstadoBaja(metodo: metodo)
        inicial.ofreceCodigo = metodo == .codigo
        inicial.faltaCorreo = faltaCorreo
        return inicial
    }

    /// Llegó una respuesta nueva de `app/config` con la hoja abierta. Mientras la persona no haya escrito ni pedido nada, se
    /// vuelve a armar el arranque (por ejemplo, de «código» de vuelta a «Confirmar con Google» si ya se supo que sí funciona).
    func actualizarDisponibles(_ nuevos: Set<MetodoReauth>) {
        guard nuevos != disponibles else { return }
        disponibles = nuevos
        let intacta: Bool = estado.paso == .pedirCredencial && !estado.enviando && !estado.codigoPedido
            && !estado.pidiendoCodigo && estado.contrasena.isEmpty && estado.codigo.isEmpty && estado.correo.isEmpty
        if intacta {
            estado = FlujoBaja.estadoInicial(metodo: metodoInicial, disponibles: nuevos, faltaCorreo: faltaCorreo)
        }
    }

    func escribirContrasena(_ texto: String) {
        estado.contrasena = texto
        estado.errorContrasena = nil
        estado.mensaje = nil
    }

    func escribirCodigo(_ texto: String) {
        estado.codigo = BajaLogica.codigoLimpio(texto)
        estado.errorCodigo = nil
        estado.mensaje = nil
    }

    /// El correo que la persona escribe cuando esta sesión no sabe el de la cuenta. Con el correo conocido no se toca.
    func escribirCorreo(_ texto: String) {
        guard faltaCorreo else { return }
        estado.correo = texto.filter { !$0.isWhitespace }
        estado.errorCorreo = nil
        estado.mensaje = nil
    }

    /// «Usar otro correo»: el código salió a un correo equivocado; se vuelve al campo del correo.
    func usarOtroCorreo() {
        guard faltaCorreo, !estado.pidiendoCodigo, !estado.enviando, estado.paso != .eliminada else { return }
        estado.codigoPedido = false
        estado.codigo = ""
        estado.errorCodigo = nil
        estado.mensaje = nil
        estado.correoDelCodigo = nil
    }

    private static func conPunto(_ texto: String) -> String {
        let t = texto.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let ultimo = t.last else { return t }
        return ".!?…".contains(ultimo) ? t : t + "."
    }

    static let mensajeCorreoIncompleto = "Escribe el correo completo, como nombre@correo.com."
    static let pistaCorreoDeLaCuenta = "Revisa que sea el correo con el que creaste tu cuenta."

    /// «Mandarme el código» / «Mandar otro código»: un código nuevo al correo de la cuenta. Un envío a la vez.
    func pedirCodigo() async {
        guard !estado.pidiendoCodigo, !estado.enviando, estado.paso != .eliminada, !estado.soloSoporte else { return }
        let destino = estado.correo.trimmingCharacters(in: .whitespacesAndNewlines)
        if faltaCorreo && !CompradorBoletosLogica.correoValido(destino) {
            estado.errorCorreo = FlujoBaja.mensajeCorreoIncompleto
            return
        }
        estado.pidiendoCodigo = true
        estado.mensaje = nil
        estado.errorCodigo = nil
        estado.errorCorreo = nil
        defer { estado.pidiendoCodigo = false }
        do {
            if faltaCorreo {
                try await servicio.pedirCodigo(a: destino)
                estado.correoDelCodigo = correoEnmascaradoParaMostrar(destino)
            } else {
                try await servicio.pedirCodigo()
            }
            estado.codigoPedido = true
            estado.codigo = ""
        } catch {
            if esCancelacion(error) { return }
            estado.mensaje = (error as? ApiError)?.mensaje ?? "No pudimos mandarte el código. Inténtalo de nuevo."
        }
    }

    /// La persona escoge con qué confirmar (una cuenta que tiene contraseña Y Google pide la contraseña aunque haya
    /// entrado con Google). Con un proveedor no disponible en esta versión no se puede escoger.
    func cambiarMetodo(_ nuevo: MetodoReauth) {
        guard FlujoBaja.disponible(nuevo, disponibles) else { return }
        guard !estado.enviando, estado.paso != .eliminada else { return }
        estado.metodo = nuevo
        estado.mensaje = nil
        estado.errorContrasena = nil
        estado.soloSoporte = false
        estado.contrasena = ""
        estado.codigo = ""
        estado.codigoPedido = false
        estado.errorCodigo = nil
    }

    /// Vuelve al principio (la persona cerró la hoja o dijo «Conservar mi cuenta»).
    func reiniciar() {
        guard !estado.enviando else { return }
        estado = FlujoBaja.estadoInicial(metodo: estado.metodo, disponibles: disponibles, faltaCorreo: faltaCorreo)
    }

    /// El botón de la hoja. Con contraseña usa la escrita; con Google o Apple pide una prueba nueva con
    /// `obtenerPrueba` (cada vez: la de una llamada anterior ya se gastó).
    func confirmar(obtenerPrueba: (ProveedorSocial) async -> ResultadoProveedor) async {
        let inicio = estado
        if inicio.enviando || inicio.paso == .eliminada || inicio.soloSoporte { return }
        if inicio.metodo == .contrasena && inicio.contrasena.isEmpty {
            estado.errorContrasena = "Escribe tu contraseña."
            return
        }
        if inicio.metodo == .codigo {
            // Primero se pide el código; después se escribe y se confirma.
            if !inicio.codigoPedido {
                await pedirCodigo()
                return
            }
            if inicio.codigo.count != 6 {
                estado.errorCodigo = "Escribe los 6 dígitos del código."
                return
            }
        }
        estado.enviando = true
        estado.mensaje = nil
        estado.errorContrasena = nil
        defer { estado.enviando = false }

        let confirmar = inicio.paso == .confirmarBoletos
        var intento = 0
        while true {
            intento += 1
            let reauth: Reautenticacion
            if let proveedor = estado.metodo.proveedor {
                switch await obtenerPrueba(proveedor) {
                case .listo(let prueba):
                    reauth = .social(prueba)
                case .cancelado:
                    // Cerró la hoja del proveedor: no hay error que mostrar.
                    return
                case .falla(let mensaje):
                    estado.mensaje = mensaje
                    return
                }
            } else if estado.metodo == .codigo {
                reauth = .codigo(estado.codigo)
            } else {
                reauth = .contrasena(estado.contrasena)
            }
            let resultado: ResultadoBaja
            do {
                resultado = try await servicio.eliminar(reauth, confirmar: confirmar)
            } catch {
                // Solo llega una cancelación (la pantalla salió): no se cambia nada.
                return
            }
            if case .rechazada(let rechazo) = resultado, rechazo.reintentable, reauth.esSocial, intento < 2 { continue }
            aplicar(resultado)
            return
        }
    }

    private func aplicar(_ resultado: ResultadoBaja) {
        switch resultado {
        case .eliminada:
            estado.paso = .eliminada
            alEliminada()
        case .confirmarBoletos(let total, let boletos):
            estado.paso = .confirmarBoletos
            estado.boletos = boletos
            estado.totalBoletos = total
            // El API gastó el código antes de contar los boletos: la segunda llamada pide uno nuevo.
            quemarCodigo()
        case .rechazada(let rechazo):
            switch rechazo.motivo {
            case .codigoIncorrecto:
                // Con un correo escrito a mano, lo más probable es que no sea el de la cuenta: se dice.
                estado.errorCodigo = faltaCorreo
                    ? FlujoBaja.conPunto(rechazo.mensaje) + " " + FlujoBaja.pistaCorreoDeLaCuenta
                    : rechazo.mensaje
                // Si el código se agotó o venció hay que pedir otro; si solo no coincidía, se puede volver a escribir.
                let texto: String = rechazo.mensaje.lowercased()
                if texto.contains("nuevo") || texto.contains("venci") {
                    estado.codigoPedido = false
                    estado.codigo = ""
                }
            case .adminUnico, .reventaActiva, .depositoPendiente, .reintentar:
                estado.mensaje = rechazo.mensaje
                estado.soloSoporte = rechazo.soloSoporte
                quemarCodigo()
            case .contrasenaIncorrecta:
                // Si ya estaba en la lista de boletos, vuelve al campo para que se vea dónde falló.
                estado.paso = .pedirCredencial
                estado.errorContrasena = rechazo.mensaje
            case .sesionVencida:
                estado.sesionVencida = true
                estado.mensaje = rechazo.mensaje
            case .faltaCredencial:
                cambiarDeMetodo(rechazo)
            case .proveedorNoDisponible:
                // El servidor no atiende a ese proveedor: su botón se esconde y se sigue con el código al correo.
                if let proveedor = rechazo.proveedor { alProveedorNoDisponible(proveedor) }
                cambiarDeMetodo(rechazo)
            default:
                estado.mensaje = rechazo.mensaje
                estado.soloSoporte = rechazo.soloSoporte
            }
        }
    }

    /// El código del correo es de un solo uso: ya se gastó, hay que pedir otro.
    private func quemarCodigo() {
        guard estado.metodo == .codigo else { return }
        estado.codigo = ""
        estado.codigoPedido = false
        estado.errorCodigo = nil
    }

    /// El API pidió otra forma de confirmar que la que se usó (la cuenta tiene o no contraseña).
    private func cambiarDeMetodo(_ rechazo: RechazoBaja) {
        var nuevo: MetodoReauth?
        if rechazo.metodos.contains(.codigo) { estado.ofreceCodigo = true }
        if rechazo.metodos.contains(.contrasena) {
            nuevo = .contrasena
        } else {
            nuevo = rechazo.metodos.first(where: { FlujoBaja.disponible($0, disponibles) })
        }
        if let nuevo {
            estado.metodo = nuevo
            estado.mensaje = rechazo.mensaje
            estado.contrasena = ""
            estado.codigo = ""
            estado.codigoPedido = false
            estado.errorCodigo = nil
            estado.paso = .pedirCredencial
        } else {
            let pedido = rechazo.metodos.first ?? .google
            estado.mensaje = FlujoBaja.mensajeSinProveedor(pedido)
            estado.soloSoporte = true
        }
    }
}
