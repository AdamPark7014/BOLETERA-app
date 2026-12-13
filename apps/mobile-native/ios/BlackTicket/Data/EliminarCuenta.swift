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

/// Con qué se demuestra que la cuenta es de quien la pide borrar.
enum MetodoReauth: String, Equatable, CaseIterable {
    case contrasena
    case google
    case apple

    /// El proveedor social de este método, si lo es.
    var proveedor: ProveedorSocial? {
        switch self {
        case .contrasena: return nil
        case .google: return .google
        case .apple: return .apple
        }
    }

    /// Lo que el API llama a este método en `methods` («password», «google», «apple»).
    init?(claveDelApi: String) {
        switch claveDelApi.lowercased() {
        case "password": self = .contrasena
        case "google": self = .google
        case "apple": self = .apple
        default: return nil
        }
    }

    /// «Google», «Apple»; para la contraseña, «tu contraseña».
    var nombre: String { proveedor?.nombre ?? "tu contraseña" }
}

/// La reconfirmación que se manda. Nada de esto se imprime.
enum Reautenticacion: CustomStringConvertible, CustomDebugStringConvertible {
    case contrasena(String)
    case social(PruebaSocial)

    var description: String {
        switch self {
        case .contrasena: return "Reautenticacion.contrasena(•••)"
        case .social(let prueba): return "Reautenticacion.social(\(prueba.proveedor.rawValue), •••)"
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
        }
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
            let nombre: String = usada?.proveedor?.nombre ?? "Google"
            return .rechazada(RechazoBaja(
                motivo: .proveedorNoDisponible,
                mensaje: "Confirmar con \(nombre) todavía no está disponible. Escribe a soporte para eliminar tu cuenta.",
                soloSoporte: true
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
}

struct BajaApi: ServicioBaja {
    let api: ApiClient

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
}

/// Lo que pasa en la hoja de «Eliminar mi cuenta», sin pantallas ni red: se prueba sin Mac ni simulador de red.
/// Un envío a la vez (el doble toque no manda dos bajas) y un reintento con Google o Apple si el nonce se gastó.
@MainActor
@Observable
final class FlujoBaja {

    private(set) var estado: EstadoBaja

    @ObservationIgnored private let servicio: ServicioBaja
    /// Con qué métodos sociales esta compilación puede confirmar (Google necesita su cliente; Apple siempre).
    @ObservationIgnored private let disponibles: Set<MetodoReauth>
    /// Se llama UNA vez, en cuanto el servidor dice que la cuenta ya no existe: aquí se borra todo lo del teléfono, sin
    /// depender de que la hoja siga en pantalla.
    @ObservationIgnored private let alEliminada: () -> Void

    init(
        servicio: ServicioBaja,
        metodoInicial: MetodoReauth,
        disponibles: Set<MetodoReauth>,
        alEliminada: @escaping () -> Void = {}
    ) {
        self.servicio = servicio
        self.disponibles = disponibles
        self.alEliminada = alEliminada
        self.estado = FlujoBaja.estadoInicial(metodo: metodoInicial, disponibles: disponibles)
    }

    private static func disponible(_ metodo: MetodoReauth, _ disponibles: Set<MetodoReauth>) -> Bool {
        metodo == .contrasena || disponibles.contains(metodo)
    }

    private static func mensajeSinProveedor(_ metodo: MetodoReauth) -> String {
        "Tu cuenta entra con \(metodo.nombre), y confirmar con \(metodo.nombre) no está disponible en esta versión. "
            + "Escribe a soporte para eliminar tu cuenta."
    }

    private static func estadoInicial(metodo: MetodoReauth, disponibles: Set<MetodoReauth>) -> EstadoBaja {
        var inicial = EstadoBaja(metodo: metodo)
        if !disponible(metodo, disponibles) {
            inicial.soloSoporte = true
            inicial.mensaje = mensajeSinProveedor(metodo)
        }
        return inicial
    }

    func escribirContrasena(_ texto: String) {
        estado.contrasena = texto
        estado.errorContrasena = nil
        estado.mensaje = nil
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
    }

    /// Vuelve al principio (la persona cerró la hoja o dijo «Conservar mi cuenta»).
    func reiniciar() {
        guard !estado.enviando else { return }
        estado = FlujoBaja.estadoInicial(metodo: estado.metodo, disponibles: disponibles)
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
        case .rechazada(let rechazo):
            switch rechazo.motivo {
            case .contrasenaIncorrecta:
                // Si ya estaba en la lista de boletos, vuelve al campo para que se vea dónde falló.
                estado.paso = .pedirCredencial
                estado.errorContrasena = rechazo.mensaje
            case .sesionVencida:
                estado.sesionVencida = true
                estado.mensaje = rechazo.mensaje
            case .faltaCredencial:
                cambiarDeMetodo(rechazo)
            default:
                estado.mensaje = rechazo.mensaje
                estado.soloSoporte = rechazo.soloSoporte
            }
        }
    }

    /// El API pidió otra forma de confirmar que la que se usó (la cuenta tiene o no contraseña).
    private func cambiarDeMetodo(_ rechazo: RechazoBaja) {
        var nuevo: MetodoReauth?
        if rechazo.metodos.contains(.contrasena) {
            nuevo = .contrasena
        } else {
            nuevo = rechazo.metodos.first(where: { FlujoBaja.disponible($0, disponibles) })
        }
        if let nuevo {
            estado.metodo = nuevo
            estado.mensaje = rechazo.mensaje
            estado.contrasena = ""
            estado.paso = .pedirCredencial
        } else {
            let pedido = rechazo.metodos.first ?? .google
            estado.mensaje = FlujoBaja.mensajeSinProveedor(pedido)
            estado.soloSoporte = true
        }
    }
}
