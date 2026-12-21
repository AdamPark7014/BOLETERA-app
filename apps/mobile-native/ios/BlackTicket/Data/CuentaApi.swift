import Foundation

// «Mi cuenta» del comprador: compras, facturas, reembolsos, transferencias, perfil y sesiones. Gemelo de `data/CuentaApi.kt` y
// `data/Transferencias.kt` (Android). La regla de negocio vive en el API; aquí solo se arman las llamadas y se leen las
// respuestas. Todas pasan por `ApiClient`, que ya renueva la sesión sola y devuelve los errores en español.

// MARK: Transferencias

enum EstadoDeTransferencia: Equatable {
    case pendiente, aceptada, cancelada, vencida

    init(crudo: String?) {
        switch crudo?.uppercased() ?? "" {
        case "ACCEPTED": self = .aceptada
        case "CANCELLED", "CANCELED", "REJECTED": self = .cancelada
        case "EXPIRED": self = .vencida
        default: self = .pendiente
        }
    }

    func texto(enviada: Bool) -> String {
        switch self {
        case .pendiente: return enviada ? "Esperando a que la acepte" : "Por aceptar"
        case .aceptada: return "Aceptada"
        case .cancelada: return "Cancelada"
        case .vencida: return "Venció"
        }
    }
}

/// Una transferencia de boleto, mandada o recibida (`GET tickets/transfer/mine` → `{ sent, received }`).
struct Transferencia: Equatable, Identifiable {
    let id: String
    let codigo: String
    let estado: EstadoDeTransferencia
    let correo: String
    let mensaje: String?
    let venceEn: String?
    let creadaEn: String?
    let evento: String?
    let inicio: String?
    let zona: String?
    /// Zona horaria IANA del evento (`ticket.event.timezone`): la hora se lee en ella. `nil`: la de México.
    var zonaHorariaId: String? = nil
}

struct Transferencias: Equatable {
    let enviadas: [Transferencia]
    let recibidas: [Transferencia]

    var pendientesPorAceptar: [Transferencia] { recibidas.filter { $0.estado == .pendiente } }
    var enviadasPendientes: [Transferencia] { enviadas.filter { $0.estado == .pendiente } }
}

enum TransferenciasListaParser {

    static func leer(_ datos: Data) -> Transferencias {
        guard let o = (try? JSONSerialization.jsonObject(with: datos)) as? [String: Any] else {
            return Transferencias(enviadas: [], recibidas: [])
        }
        return Transferencias(enviadas: lista(o["sent"]), recibidas: lista(o["received"]))
    }

    private static func lista(_ valor: Any?) -> [Transferencia] {
        guard let filas = valor as? [[String: Any]] else { return [] }
        return filas.compactMap { transferencia($0) }
    }

    private static func texto(_ o: [String: Any]?, _ clave: String) -> String? {
        guard let s = o?[clave] as? String else { return nil }
        let t: String = s.trimmingCharacters(in: .whitespacesAndNewlines)
        return t.isEmpty ? nil : t
    }

    static func transferencia(_ o: [String: Any]) -> Transferencia? {
        guard let id = texto(o, "id") else { return nil }
        let boleto: [String: Any]? = o["ticket"] as? [String: Any]
        let evento: [String: Any]? = boleto?["event"] as? [String: Any]
        return Transferencia(
            id: id,
            codigo: texto(o, "transferCode") ?? "",
            estado: EstadoDeTransferencia(crudo: texto(o, "status")),
            correo: texto(o, "toEmail") ?? "",
            mensaje: texto(o, "message"),
            venceEn: texto(o, "expiresAt"),
            creadaEn: texto(o, "createdAt"),
            evento: texto(evento, "title"),
            inicio: texto(evento, "startsAt"),
            zona: texto(boleto, "section"),
            zonaHorariaId: texto(evento, "timezone")
        )
    }
}

/// Lo que la persona escribió o pegó → el código como lo guarda el servidor («TRF-1A2B3C4D»). Acepta minúsculas, espacios,
/// guiones de más y también la liga completa del correo (`…/cuenta?transfer=TRF-…`). `nil` si no tiene la forma de un código.
func normalizarCodigoDeTransferencia(_ texto: String) -> String? {
    let t: String = texto.trimmingCharacters(in: .whitespacesAndNewlines)
    var base: String = t
    if let rango = t.range(of: "transfer=([A-Za-z0-9-]+)", options: .regularExpression) {
        base = String(t[rango]).replacingOccurrences(of: "transfer=", with: "")
    }
    let limpio: String = String(base.uppercased().filter { $0.isLetter || $0.isNumber })
    let cuerpo: String = limpio.hasPrefix("TRF") ? String(limpio.dropFirst(3)) : limpio
    guard cuerpo.count == 8, cuerpo.allSatisfy({ ("0"..."9").contains($0) || ("A"..."F").contains($0) }) else { return nil }
    return "TRF-" + cuerpo
}

/// «ju***@gmail.com»: se reconoce a quién se mandó sin dejar el correo entero en una captura.
func correoEnmascaradoParaMostrar(_ correo: String) -> String {
    guard let arroba = correo.firstIndex(of: "@"), arroba != correo.startIndex else { return correo }
    let usuario: String = String(correo[correo.startIndex..<arroba])
    let visibles: Int = usuario.count <= 2 ? 1 : 2
    return String(usuario.prefix(visibles)) + "***" + String(correo[arroba...])
}

// MARK: Repartir boletos

/// Un boleto que se manda a una persona.
struct EnvioDeBoleto: Equatable {
    let ticketId: String
    let correo: String
    var mensaje: String? = nil
}

struct ResultadoDeEnvio: Equatable {
    let ticketId: String
    let ok: Bool
    let error: String?
}

struct ResultadoDeReparto: Equatable {
    let enviados: Int
    let fallidos: Int
    let resultados: [ResultadoDeEnvio]

    /// Lo que se le dice a la persona al terminar de repartir.
    var resumen: String {
        if fallidos == 0 && enviados == 1 { return "Mandamos 1 boleto. Le mandamos un correo con el código." }
        if fallidos == 0 { return "Mandamos \(enviados) boletos. A cada quien le mandamos su correo con el código." }
        if enviados == 0 { return "No pudimos mandar ningún boleto." }
        return "Mandamos \(enviados) y \(fallidos) no salieron. Revisa los correos marcados."
    }

    static func leer(_ datos: Data) -> ResultadoDeReparto {
        guard let o = (try? JSONSerialization.jsonObject(with: datos)) as? [String: Any] else {
            return ResultadoDeReparto(enviados: 0, fallidos: 0, resultados: [])
        }
        let filas: [[String: Any]] = (o["results"] as? [[String: Any]]) ?? []
        let resultados: [ResultadoDeEnvio] = filas.map { fila in
            ResultadoDeEnvio(
                ticketId: (fila["ticketId"] as? String) ?? "",
                ok: (fila["ok"] as? Bool) ?? false,
                error: fila["error"] as? String
            )
        }
        let enviados: Int = (o["sent"] as? NSNumber)?.intValue ?? resultados.filter { $0.ok }.count
        let fallidos: Int = (o["failed"] as? NSNumber)?.intValue ?? resultados.filter { !$0.ok }.count
        return ResultadoDeReparto(enviados: enviados, fallidos: fallidos, resultados: resultados)
    }
}

// MARK: Reglas de la cuenta

/// Reglas de lo que la persona escribe en «Datos y seguridad», titular y repartir. Funciones puras (`CuentaPerfilTests`).
enum ReglasDeCuenta {

    /// Cuántos boletos caben en un reparto (lo manda el servidor: 20).
    static let maximoDeReparto = 20

    enum CampoDePerfil: Equatable { case nombre, celular }

    struct ErrorDePerfil: Equatable {
        let campo: CampoDePerfil
        let mensaje: String
    }

    /// Espacios de más fuera: «  Ana   Pérez » → «Ana Pérez».
    static func nombreLimpio(_ texto: String) -> String {
        texto.split(whereSeparator: { $0.isWhitespace }).joined(separator: " ")
    }

    static func validarPerfil(nombreCompleto: String, celular: String) -> ErrorDePerfil? {
        let nombre: String = nombreLimpio(nombreCompleto)
        if nombre.isEmpty || nombre.count > 160 {
            return ErrorDePerfil(campo: .nombre, mensaje: "Escribe tu nombre completo.")
        }
        let hayCelular: Bool = !celular.trimmingCharacters(in: .whitespaces).isEmpty
        if hayCelular && ValidadorRegistro.celularDiezDigitos(celular) == nil {
            return ErrorDePerfil(campo: .celular, mensaje: "El celular lleva 10 dígitos.")
        }
        return nil
    }

    /// Cuerpo de `PATCH auth/me`: nombre completo y celular con la lada (+52), o `NSNull` para quitarlo.
    static func cuerpoDePerfil(nombreCompleto: String, celular: String) -> [String: Any] {
        var cuerpo: [String: Any] = ["fullName": nombreLimpio(nombreCompleto)]
        if let diez = ValidadorRegistro.celularDiezDigitos(celular) {
            cuerpo["phone"] = "+52" + diez
        } else {
            cuerpo["phone"] = NSNull()
        }
        return cuerpo
    }

    /// «55 1234 5678» para mostrarlo.
    static func celularLegible(_ texto: String?) -> String {
        guard let texto, let n = ValidadorRegistro.celularDiezDigitos(texto) else { return texto ?? "" }
        return String(n.prefix(2)) + " " + String(n.dropFirst(2).prefix(4)) + " " + String(n.suffix(4))
    }

    /// Contraseña nueva: lo mismo que pide el servidor (8 a 128), más que no sea igual a la actual.
    static func validarContrasenaNueva(actual: String, nueva: String, repetida: String, conCodigo: Bool, codigo: String) -> String? {
        if !conCodigo && actual.isEmpty { return "Escribe tu contraseña actual." }
        if conCodigo && codigo.filter({ $0.isASCII && $0.isNumber }).count != 6 {
            return "Escribe el código de 6 dígitos que llegó a tu correo."
        }
        if nueva.count < 8 { return "La contraseña nueva necesita 8 caracteres o más." }
        if nueva.count > 128 { return "La contraseña nueva es muy larga." }
        if !conCodigo && nueva == actual { return "La contraseña nueva es igual a la actual." }
        if nueva != repetida { return "Las dos contraseñas nuevas no coinciden." }
        return nil
    }

    /// Cuerpo de `POST auth/me/password`: con la actual, o con el código del correo si la cuenta no tenía contraseña.
    static func cuerpoDeContrasena(actual: String?, nueva: String, codigo: String?) -> [String: Any] {
        var cuerpo: [String: Any] = ["newPassword": nueva]
        if let actual, !actual.isEmpty { cuerpo["currentPassword"] = actual }
        if let codigo, !codigo.isEmpty { cuerpo["code"] = codigo.filter { $0.isASCII && $0.isNumber } }
        return cuerpo
    }

    /// Nombre del titular del boleto: lo mismo que pide el servidor (2 a 120 letras, sin espacios de más).
    static func validarTitular(_ nombre: String) -> String? {
        let n: String = nombreLimpio(nombre)
        return (n.count < 2 || n.count > 120) ? "Escribe el nombre completo de quien va a entrar." : nil
    }

    /// Revisa los correos de un reparto antes de mandarlo: solo salen los boletos cuyo correo está mal («Revisa este correo.»).
    /// Los boletos sin correo se dejan fuera (el reparto manda solo los que tienen uno).
    static func erroresDeReparto(_ correos: [String: String]) -> [String: String] {
        var errores: [String: String] = [:]
        for (id, correo) in correos where !correo.trimmingCharacters(in: .whitespaces).isEmpty {
            if !CompradorBoletosLogica.correoValido(correo) { errores[id] = "Revisa este correo." }
        }
        return errores
    }

    static func cuerpoDeReparto(_ envios: [EnvioDeBoleto]) -> [String: Any] {
        let filas: [[String: Any]] = envios.map { envio in
            var fila: [String: Any] = ["ticketId": envio.ticketId, "toEmail": envio.correo.trimmingCharacters(in: .whitespaces)]
            if let mensaje = envio.mensaje?.trimmingCharacters(in: .whitespacesAndNewlines), !mensaje.isEmpty {
                fila["message"] = mensaje
            }
            return fila
        }
        return ["transfers": filas]
    }
}

// MARK: Llamadas

/// Las llamadas de «Mi cuenta». Se arma con `sesion.cuenta`.
struct ApiCuenta {
    let api: ApiClient

    private func segmento(_ texto: String) -> String { ApiComprador.segmento(texto) }

    func compras() async throws -> [Compra] {
        ComprasParser.compras(try await api.get("orders/mine"))
    }

    func pedirFactura(folio: String, rfc: String, nombre: String, usoCfdi: String) async throws -> ComprasParser.FacturaPedida {
        let cuerpo: [String: Any] = [
            "receptorRfc": rfc.trimmingCharacters(in: .whitespaces).uppercased(),
            "receptorNombre": ReglasDeCuenta.nombreLimpio(nombre),
            "receptorUsoCfdi": usoCfdi,
        ]
        let datos = try await api.post("orders/\(segmento(folio))/cfdi", json: cuerpo)
        return ComprasParser.facturaPedida(datos)
    }

    func guardarCuentaDeReembolso(folio: String, reembolsoId: String, clabe: String, titular: String) async throws {
        let cuerpo: [String: Any] = [
            "clabe": CompradorBoletosLogica.clabeLimpia(clabe),
            "accountHolder": ReglasDeCuenta.nombreLimpio(titular),
        ]
        _ = try await api.patch("orders/\(segmento(folio))/refunds/\(segmento(reembolsoId))/clabe", json: cuerpo)
    }

    func reintentarPago(folio: String) async throws -> ComprasParser.ReintentoDePago {
        let datos = try await api.post("orders/\(segmento(folio))/retry-payment", json: [:])
        return ComprasParser.reintentoDePago(datos)
    }

    func transferencias() async throws -> Transferencias {
        TransferenciasListaParser.leer(try await api.get("tickets/transfer/mine"))
    }

    func cancelarTransferencia(id: String) async throws {
        _ = try await api.post("tickets/transfer/\(segmento(id))/cancel", json: [:])
    }

    func aceptarTransferencia(codigo: String) async throws {
        _ = try await api.post("tickets/transfer/accept", json: ["transferCode": codigo])
    }

    /// `PATCH auth/me`: guarda nombre y celular y devuelve la cuenta ya al día.
    func guardarPerfil(nombreCompleto: String, celular: String) async throws -> Usuario? {
        let datos = try await api.patch("auth/me", json: ReglasDeCuenta.cuerpoDePerfil(nombreCompleto: nombreCompleto, celular: celular))
        return try? JSONDecoder().decode(Usuario.self, from: datos)
    }

    /// Pide el código al correo para crear una contraseña en una cuenta que entraba solo con código o con Google.
    func pedirCodigoParaContrasena(correo: String) async throws {
        _ = try await api.post("auth/code/request", json: ["email": correo], auth: false, reintentar503: false)
    }

    /// Devuelve la respuesta cruda con la sesión nueva (el servidor cierra las demás): quien llama la guarda.
    func cambiarContrasena(actual: String?, nueva: String, codigo: String?) async throws -> Data {
        try await api.post("auth/me/password", json: ReglasDeCuenta.cuerpoDeContrasena(actual: actual, nueva: nueva, codigo: codigo))
    }

    func ponerTitular(ticketId: String, nombre: String) async throws {
        _ = try await api.patch("tickets/transfer/holder/\(segmento(ticketId))", json: ["name": ReglasDeCuenta.nombreLimpio(nombre)])
    }

    func repartir(_ envios: [EnvioDeBoleto]) async throws -> ResultadoDeReparto {
        ResultadoDeReparto.leer(try await api.post("tickets/transfer/bulk", json: ReglasDeCuenta.cuerpoDeReparto(envios)))
    }

    func cerrarSesionEnTodosLados() async throws {
        _ = try await api.post("auth/sessions/revoke-all", json: [:])
    }
}
