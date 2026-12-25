import Foundation

// T5: vender sin señal. Una venta en EFECTIVO que no pudo llegar al servidor se guarda en el teléfono con su `clientSaleId` y
// se manda sola cuando vuelve la señal (`POST taquilla/offline/sync/:terminalId`). El servidor no cobra dos veces la misma
// venta: es idempotente por (organización, clientSaleId), así que un reintento, un doble envío o un corte a medias no duplican
// nada. Gemela de `TaquillaCola.kt` (Android).
//
// Lo que NO se vende sin señal: tarjeta y mixto (la cifra de la terminal del banco no se deshace y el total lo confirma el
// servidor), cortesías y códigos de descuento (piden el PIN del gerente, que se comprueba en el servidor) y boletos con tipo de
// comprador (su descuento lo calcula el servidor).
//
// Lógica pura: sin SwiftUI ni red (`TaquillaColaTests.swift`).

/// Una venta guardada en el teléfono a la espera de señal.
struct TaquillaVentaEnCola: Codable, Equatable, Identifiable {
    let clientSaleId: String
    let terminalId: String
    let sessionId: String
    /// `checkoutData` tal como lo manda el cobro normal, en texto JSON (un `[String: Any]` no es `Codable`).
    var checkoutJson: String
    /// Lo que se le dijo al cliente en pantalla. Con `expectedTotal` en `checkoutJson` el servidor no registra un total MAYOR sin
    /// confirmación (409 `ORDER_TOTAL_CHANGED`): la venta pasa a «Por revisar». Sin él (ventas guardadas antes de este cambio) el
    /// servidor fija el total final al registrar la venta.
    var total: Double
    /// ¿El total salió de una cuenta del teléfono (no de una cotización del servidor)? Se rotula «estimado».
    var estimado: Bool
    let boletos: Int
    /// «2 × Pista General»: para reconocer la venta en la lista de pendientes.
    let resumen: String
    /// Segundos desde 1970.
    let creada: Double
    var intentos: Int
    /// Por qué el servidor no la aceptó la última vez (en español). `nil` si aún no se intentó o solo faltó señal.
    var error: String?
    var recibido: Double?
    var cambio: Double?
    /// Por qué el servidor no la registró cuando fue uno de los tres 409 del cobro (total cambiado, por devolver, venta
    /// fallida). Con él la venta está «Por revisar»: el cliente ya pagó, no se envía sola ni se descarta sola.
    var conflicto: TaquillaConflictoDeCobro? = nil
    /// Solo con `conflicto.tipo == .enProceso` (`ORDER_PENDING`): desde cuándo, cuántos reintentos y cuándo toca el siguiente.
    /// Opcional: las ventas guardadas antes de este campo se leen igual.
    var seguimiento: TaquillaSeguimiento? = nil

    var id: String { return clientSaleId }

    /// El nombre del cliente si se tomó (`buyerName` de la venta), para reconocerla en «Por revisar».
    var cliente: String? {
        guard let crudo: Data = checkoutJson.data(using: .utf8),
              let objeto: [String: Any] = (try? JSONSerialization.jsonObject(with: crudo)) as? [String: Any],
              let nombre: String = objeto["buyerName"] as? String
        else { return nil }
        let limpio: String = nombre.trimmingCharacters(in: .whitespacesAndNewlines)
        return limpio.isEmpty ? nil : limpio
    }

    /// El cajero confirmó el total nuevo: la misma venta (mismo `clientSaleId`) vuelve a salir con `expectedTotal` igual al
    /// total del servidor, y el efectivo que recibió sube lo que cobró de más. Se vuelve a enviar sola.
    mutating func confirmarTotal(_ nuevo: Double) {
        let antes: Double = conflicto?.esperado ?? total
        let sube: Double = TaquillaDinero.redondear2(max(0, nuevo - antes))
        var datos: [String: Any] = [:]
        if let crudo: Data = checkoutJson.data(using: .utf8),
           let objeto: [String: Any] = (try? JSONSerialization.jsonObject(with: crudo)) as? [String: Any] {
            datos = objeto
        }
        datos["expectedTotal"] = TaquillaDinero.redondear2(nuevo)
        if sube > 0, let efectivo: Double = (datos["cashReceived"] as? NSNumber)?.doubleValue {
            datos["cashReceived"] = TaquillaDinero.redondear2(efectivo + sube)
        }
        if JSONSerialization.isValidJSONObject(datos),
           let crudo: Data = try? JSONSerialization.data(withJSONObject: datos),
           let texto: String = String(data: crudo, encoding: .utf8) {
            checkoutJson = texto
        }
        if sube > 0, let r = recibido { recibido = TaquillaDinero.redondear2(r + sube) }
        total = TaquillaDinero.redondear2(nuevo)
        estimado = false
        error = nil
        conflicto = nil
    }

    /// Una transacción de `offline/sync`: `{checkoutData, sessionId, clientSaleId}`.
    func transaccion() -> [String: Any] {
        var datos: Any = [String: Any]()
        if let crudo: Data = checkoutJson.data(using: .utf8),
           let objeto: Any = try? JSONSerialization.jsonObject(with: crudo) {
            datos = objeto
        }
        return [
            "checkoutData": datos,
            "sessionId": sessionId,
            "clientSaleId": clientSaleId,
        ]
    }
}

/// La cola de ventas sin señal de UN cajero. Valor puro: quien la guarda es `TaquillaColaAlmacen`.
struct TaquillaCola: Equatable {
    private(set) var ventas: [TaquillaVentaEnCola] = []

    init(ventas: [TaquillaVentaEnCola] = []) {
        self.ventas = ventas.sorted { (a: TaquillaVentaEnCola, b: TaquillaVentaEnCola) in a.creada < b.creada }
    }

    var cantidad: Int { return ventas.count }

    var estaVacia: Bool { return ventas.isEmpty }

    /// Lo vendido sin señal que el servidor aún no registró: se suma al corte para que el cajero vea cuánto efectivo lleva.
    var totalPendiente: Double {
        var suma: Double = 0
        for venta in ventas { suma += venta.total }
        return TaquillaDinero.redondear2(suma)
    }

    /// Agrega la venta; si ya había una con el mismo `clientSaleId` se queda la primera (no se duplica). Devuelve si se agregó.
    @discardableResult
    mutating func agregar(_ venta: TaquillaVentaEnCola) -> Bool {
        if ventas.contains(where: { (v: TaquillaVentaEnCola) in v.clientSaleId == venta.clientSaleId }) { return false }
        ventas.append(venta)
        ventas.sort { (a: TaquillaVentaEnCola, b: TaquillaVentaEnCola) in a.creada < b.creada }
        return true
    }

    mutating func quitar(clientSaleId: String) {
        ventas.removeAll { (v: TaquillaVentaEnCola) in v.clientSaleId == clientSaleId }
    }

    /// Anota un intento que el servidor rechazó (con su motivo en español) sin sacar la venta de la cola.
    mutating func marcarRechazo(clientSaleId: String, motivo: String) {
        for i in ventas.indices where ventas[i].clientSaleId == clientSaleId {
            ventas[i].intentos += 1
            ventas[i].error = motivo
            // Otra causa de rechazo: ya no está «en proceso» ni «por revisar» por un 409 anterior.
            ventas[i].conflicto = nil
            ventas[i].seguimiento = nil
        }
    }

    /// El servidor la rechazó con uno de los tres 409 del cobro: pasa a «Por revisar» con qué hacer. No se envía sola ni se
    /// reintenta con «Reintentar»: la resuelve el cajero (`resolver`) o confirma el total nuevo (`confirmarTotal`).
    ///
    /// `ORDER_PENDING` (`.enProceso`) es distinto: la venta todavía puede completarse. Se anota cuándo empezó a estar en proceso,
    /// cuántas veces volvió a contestar lo mismo y cuándo toca el siguiente intento (espaciado); sigue saliendo sola con la misma
    /// `clientSaleId`.
    mutating func marcarConflicto(
        clientSaleId: String, conflicto: TaquillaConflictoDeCobro, ahora: Double = Date().timeIntervalSince1970
    ) {
        for i in ventas.indices where ventas[i].clientSaleId == clientSaleId {
            ventas[i].intentos += 1
            ventas[i].conflicto = conflicto
            ventas[i].error = TaquillaTextosConflicto.consejoPorRevisar(conflicto, monto: ventas[i].total)
            if conflicto.tipo == .enProceso {
                ventas[i].seguimiento = TaquillaSeguimiento.despuesDeOtraRespuesta(ventas[i].seguimiento, ahora: ahora)
            } else {
                ventas[i].seguimiento = nil
            }
        }
    }

    /// El cajero confirmó el total nuevo de una venta por revisar: queda lista para enviarse con la misma `clientSaleId`.
    @discardableResult
    mutating func confirmarTotal(clientSaleId: String) -> Bool {
        var hecha: Bool = false
        for i in ventas.indices where ventas[i].clientSaleId == clientSaleId {
            guard let c = ventas[i].conflicto, c.tipo == .totalCambio, let nuevo = c.total, nuevo > 0 else { continue }
            ventas[i].confirmarTotal(nuevo)
            hecha = true
        }
        return hecha
    }

    /// Una venta «en proceso» se acaba de mandar: cuentan los 5 s y su espera (`TaquillaSeguimiento.anotarEnvio`).
    mutating func anotarEnvio(clientSaleId: String, ahora: Double) {
        for i in ventas.indices where ventas[i].clientSaleId == clientSaleId {
            ventas[i].seguimiento?.anotarEnvio(ahora: ahora)
        }
    }

    /// Anota un intento que no llegó (sin señal): no es un rechazo, la venta sigue igual de válida.
    mutating func marcarIntento(clientSaleId: String) {
        for i in ventas.indices where ventas[i].clientSaleId == clientSaleId {
            ventas[i].intentos += 1
        }
    }

    /// ¿Hay alguna que el servidor ya rechazó? Esas piden a una persona.
    var rechazadas: [TaquillaVentaEnCola] {
        return ventas.filter { (v: TaquillaVentaEnCola) in v.error != nil }
    }

    /// Las rechazadas con un 409 del cobro: «Por revisar», visibles en el Corte hasta que el cajero las resuelve.
    var porRevisar: [TaquillaVentaEnCola] {
        return ventas.filter { (v: TaquillaVentaEnCola) in v.conflicto != nil }
    }

    /// Las rechazadas por otra causa (turno, lugares…): se reintentan con «Reintentar».
    var rechazadasSinConflicto: [TaquillaVentaEnCola] {
        return ventas.filter { (v: TaquillaVentaEnCola) in v.error != nil && v.conflicto == nil }
    }

    /// Las que el servidor todavía está terminando (`ORDER_PENDING`): salen solas, espaciadas, con la misma clave.
    var enProceso: [TaquillaVentaEnCola] {
        return ventas.filter { (v: TaquillaVentaEnCola) in v.conflicto?.tipo == .enProceso }
    }

    /// ¿Alguna «en proceso» ya toca reintentarse sola?
    func hayEnProcesoPorReintentar(ahora: Double) -> Bool {
        return ventas.contains { (v: TaquillaVentaEnCola) -> Bool in
            guard v.conflicto?.tipo == .enProceso else { return false }
            return v.seguimiento?.tocaReintentar(ahora: ahora) ?? true
        }
    }

    /// Las «por revisar» que SÍ piden una acción del cajero (devolver, confirmar el total, resolver): las de «en proceso» no.
    var porRevisarConAccion: [TaquillaVentaEnCola] {
        return porRevisar.filter { (v: TaquillaVentaEnCola) in v.conflicto?.tipo != .enProceso }
    }

    /// ¿Esta venta debe salir en este envío?
    ///  - Una «por revisar» con acción (total cambiado, por devolver, venta fallida): nunca sola ni con «Reintentar».
    ///  - Una «en proceso»: sola cuando toca su turno (reintentos espaciados); con «Reintentar ahora» (`ahoraManual`) sin esperar
    ///    al plazo, pero nunca dos envíos pegados de la misma venta (un doble toque no manda dos).
    ///  - Una rechazada por otra causa: solo con «Reintentar» (`reintentarRechazadas`).
    ///  - Una sin respuesta todavía: sí.
    static func puedeEnviarse(
        _ venta: TaquillaVentaEnCola, ahora: Double, reintentarRechazadas: Bool, ahoraManual: Bool
    ) -> Bool {
        if let c = venta.conflicto {
            guard c.tipo == .enProceso else { return false }
            guard let s = venta.seguimiento else { return true }
            return ahoraManual ? s.puedeReintentarYa(ahora: ahora) : s.tocaReintentar(ahora: ahora)
        }
        return reintentarRechazadas || venta.error == nil
    }
}

// MARK: Ventas en proceso (`ORDER_PENDING`)

/// El rastro de una venta que el servidor todavía está terminando.
struct TaquillaSeguimiento: Codable, Equatable {
    /// Cuándo contestó «sigue en proceso» por primera vez (segundos desde 1970).
    let desde: Double
    /// Cuántas veces volvió a contestar lo mismo después de la primera.
    let reintentos: Int
    /// El último envío (o su respuesta): de aquí cuentan los 5 s entre envíos y la espera del siguiente.
    var ultima: Double
    /// Antes de esto no se reenvía sola.
    var proximo: Double

    /// Espera entre reintentos automáticos: 15 s, 30 s, 1 min, 2 min y luego cada 5 min.
    static let esperas: [Double] = [15, 30, 60, 120, 300]
    /// Entre dos envíos de la misma venta (incluido «Reintentar ahora») pasan al menos 5 s.
    static let esperaMinima: Double = 5
    /// Para que un supervisor pueda cerrar con la venta todavía en proceso: más de 15 minutos y al menos 3 reintentos.
    static let minutosParaCerrar: Double = 15
    static let reintentosParaCerrar: Int = 3

    static func espera(reintentos: Int) -> Double {
        let i: Int = min(max(0, reintentos), esperas.count - 1)
        return esperas[i]
    }

    /// El seguimiento después de una respuesta más de «sigue en proceso».
    static func despuesDeOtraRespuesta(_ anterior: TaquillaSeguimiento?, ahora: Double) -> TaquillaSeguimiento {
        let reintentos: Int = anterior.map { (s: TaquillaSeguimiento) -> Int in s.reintentos + 1 } ?? 0
        return TaquillaSeguimiento(
            desde: anterior?.desde ?? ahora, reintentos: reintentos, ultima: ahora, proximo: ahora + espera(reintentos: reintentos)
        )
    }

    /// ¿Toca el reintento automático? También si el reloj del teléfono se atrasó (el `proximo` quedó más lejos que cualquier espera):
    /// nunca se queda esperando para siempre.
    func tocaReintentar(ahora: Double) -> Bool {
        return ahora >= proximo || proximo - ahora > (Self.esperas.last ?? 300)
    }

    /// «Reintentar ahora»: sin esperar al plazo, pero con 5 s entre envíos de la misma venta (y con el reloj atrasado, sí).
    func puedeReintentarYa(ahora: Double) -> Bool {
        return ahora < ultima || ahora - ultima >= Self.esperaMinima
    }

    /// Se acaba de mandar la venta (sea cual sea la respuesta, incluso un fallo de red o un 5xx): cuentan los 5 s y vuelve a esperar
    /// su turno. Si la respuesta es otra vez «en proceso», `despuesDeOtraRespuesta` recalcula con un reintento más.
    mutating func anotarEnvio(ahora: Double) {
        ultima = ahora
        proximo = ahora + Self.espera(reintentos: reintentos)
    }

    /// ¿Ya pasaron los plazos para que un supervisor cierre la caja con esta venta todavía en proceso?
    func plazoCumplido(ahora: Double) -> Bool {
        return ahora - desde > Self.minutosParaCerrar * 60 && reintentos >= Self.reintentosParaCerrar
    }
}

enum TaquillaCierreConPendientes {

    /// Un supervisor puede cerrar (con su PIN) solo si TODO lo que bloquea el cierre son ventas «en proceso» que ya pasaron los
    /// plazos. Una venta sin enviar normal, una rechazada o una «por revisar» con acción siguen bloqueando.
    static func puedeCerrarConSupervisor(ventas: [TaquillaVentaEnCola], ahora: Double) -> Bool {
        if ventas.isEmpty { return false }
        for v in ventas {
            guard v.conflicto?.tipo == .enProceso, let s = v.seguimiento, s.plazoCumplido(ahora: ahora) else { return false }
        }
        return true
    }
}

/// Dónde se guarda la cola: `UserDefaults`, una por cuenta (dos cajeros en el mismo teléfono no comparten ventas). Son
/// identificadores y cifras, no secretos.
struct TaquillaColaAlmacen {
    private let defaults: UserDefaults

    init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
    }

    private func clave(_ usuarioId: String) -> String {
        return "taquilla.cola.\(usuarioId)"
    }

    func leer(usuarioId: String) -> TaquillaCola {
        guard let datos: Data = defaults.data(forKey: clave(usuarioId)),
              let ventas: [TaquillaVentaEnCola] = try? JSONDecoder().decode([TaquillaVentaEnCola].self, from: datos)
        else { return TaquillaCola() }
        return TaquillaCola(ventas: ventas)
    }

    func guardar(_ cola: TaquillaCola, usuarioId: String) {
        if cola.estaVacia {
            defaults.removeObject(forKey: clave(usuarioId))
            return
        }
        if let datos: Data = try? JSONEncoder().encode(cola.ventas) {
            defaults.set(datos, forKey: clave(usuarioId))
        }
    }
}

// MARK: Respuesta de offline/sync

/// Lo que contestó `offline/sync`: cuántas quedaron registradas y cuántas no (con su motivo).
struct TaquillaResultadoSync: Equatable {
    let enviadas: Int
    let rechazadas: Int
    let errores: [String]
    /// `failures` (aditivo a `errores`): el código de cada rechazo. Vacío si el API todavía no lo manda.
    var fallas: [TaquillaFallaDeSync] = []

    /// Se envió una sola venta: aceptada si el servidor la contó como sincronizada.
    var aceptada: Bool { return enviadas >= 1 && rechazadas == 0 }

    /// El 409 del cobro que rechazó esta venta, si lo fue: por el código de `failures` y, mientras no llegue, por el texto del
    /// primer error. `nil` = otra causa (turno, lugares…).
    func conflicto(para clientSaleId: String) -> TaquillaConflictoDeCobro? {
        let suyas: [TaquillaFallaDeSync] = fallas.filter { (f: TaquillaFallaDeSync) in
            f.clientSaleId == nil || f.clientSaleId == clientSaleId
        }
        for falla in suyas {
            if let c = falla.conflicto { return c }
            if let c = TaquillaConflictoDeCobro.desde(texto: falla.mensaje) { return c }
        }
        for texto in errores {
            if let c = TaquillaConflictoDeCobro.desde(texto: texto) { return c }
        }
        return nil
    }
}

extension TaquillaResultadoSync: Decodable {
    private enum Llaves: String, CodingKey { case synced, failed, errors, failures }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Llaves.self)
        self.enviadas = c.entero(.synced) ?? 0
        // `failed` es un número en el API; si algún día manda la lista, se cuenta.
        if let numero: Int = c.entero(.failed) {
            self.rechazadas = numero
        } else {
            self.rechazadas = c.lista(.failed, de: String.self).count
        }
        self.errores = c.lista(.errors, de: String.self)
        self.fallas = c.lista(.failures, de: TaquillaFallaDeSync.self)
    }
}

extension TaquillaServicio {

    /// `POST taquilla/offline/sync/:terminalId`: manda las ventas guardadas. Cada una lleva su `clientSaleId`: repetir el
    /// envío no duplica nada.
    func sincronizar(terminalId: String, ventas: [TaquillaVentaEnCola]) async throws -> TaquillaResultadoSync {
        var transacciones: [[String: Any]] = []
        for venta in ventas { transacciones.append(venta.transaccion()) }
        let cuerpo: [String: Any] = ["transactions": transacciones]
        let ruta: String = "taquilla/offline/sync/\(terminalId)"
        return try await api.post(ruta, json: cuerpo, como: TaquillaResultadoSync.self)
    }
}

// MARK: Qué se puede vender sin señal

enum TaquillaSinSenal {
    static let pieReintentando = "Sin señal · reintentando…"
    static let seEnviaSola = "Se envía sola cuando vuelva la señal."
    static let totalEstimado = "Total estimado: el servidor lo confirma al enviar la venta."
    static let soloEfectivo = "Sin señal solo se vende en efectivo."
    static let copiaDeFunciones = "Funciones guardadas de la última vez que hubo señal."
    /// Cuánto sirve la copia de las funciones guardada en el teléfono: 36 horas (un fin de semana de eventos).
    static let vigenciaDeLasFunciones: TimeInterval = 36 * 3600
    static let guardadaTitulo = "Venta guardada"
    static let guardadaDetalle = "Sin señal: la venta quedó en este teléfono y se envía sola cuando vuelva. Los boletos se entregan después."
    static let estimadoRotulo = "Total estimado"

    /// `nil` si esta venta puede guardarse sin señal; si no, por qué no (en palabras de ventanilla).
    static func razonQueNoPuede(_ venta: TaquillaVenta) -> String? {
        if venta.metodo == .cortesia { return "Las cortesías piden el PIN del gerente y necesitan señal." }
        if !venta.asientos.isEmpty { return TaquillaAsientos.sinSenal }
        if !venta.codigoPromo.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            return "Los códigos de descuento necesitan señal."
        }
        if venta.metodo != .efectivo { return soloEfectivo }
        if !TaquillaTipos.partidas(venta.tipos).isEmpty { return "Los boletos con descuento necesitan señal." }
        return nil
    }

    /// El total que se le dice al cliente sin señal. Si hay una cotización del servidor para esta misma venta se usa tal cual
    /// (`aproximado` falso); si no, el precio por boleto de la última cotización de la zona (cargos e IVA incluidos) y, a falta
    /// de ella, el precio de lista (que puede no traer cargos).
    static func estimar(
        totalCotizado: Double?, porBoletoUltimo: Double?, precioLista: Double, cantidad: Int
    ) -> (total: Double, aproximado: Bool) {
        if let totalCotizado, totalCotizado > 0 { return (TaquillaDinero.redondear2(totalCotizado), false) }
        let porBoleto: Double = porBoletoUltimo ?? precioLista
        return (TaquillaDinero.redondear2(porBoleto * Double(max(0, cantidad))), true)
    }

    /// El «por boleto» de una cotización normal (una zona, sin descuentos): el total entre los boletos.
    static func porBoleto(total: Double, cantidad: Int) -> Double? {
        if cantidad > 0 && total > 0 { return total / Double(cantidad) }
        return nil
    }

    /// «3 por enviar», «1 por enviar».
    static func textoPendientes(_ n: Int) -> String {
        return "\(n) por enviar"
    }

    /// Con ventas sin enviar el corte no cuadra con el servidor: no se cierra el turno hasta que se envíen.
    static func textoNoCerrar(_ n: Int) -> String {
        if n == 1 { return "Hay 1 venta sin enviar. Espera a que se envíe antes de cerrar el turno." }
        return "Hay \(n) ventas sin enviar. Espera a que se envíen antes de cerrar el turno."
    }

    /// Los mensajes del servidor al rechazar una venta guardada, dichos para el cajero (llegan en inglés o técnicos).
    static func motivoDeRechazo(_ errores: [String]) -> String {
        let primero: String = errores.first ?? ""
        let t: String = primero.lowercased()
        if t.contains("turno") || t.contains("session") {
            return "El turno de esa venta ya no existe en el servidor. Avisa a tu supervisor."
        }
        if t.contains("hold") || t.contains("held") || t.contains("available") || t.contains("agot") || t.contains("sold out") {
            return "Los lugares ya no estaban disponibles. Avisa a tu supervisor."
        }
        if t.isEmpty { return "El servidor no aceptó la venta. Avisa a tu supervisor." }
        if TaquillaErrores.parecenEspanol(primero) { return String(primero.prefix(140)) }
        return "El servidor no aceptó la venta. Avisa a tu supervisor."
    }
}

// MARK: Cuando el envío falla: ¿consta que no llegó? (coordinador, 25-12-2026)

/// Que la respuesta no venga de nuestro servidor NO prueba que la venta no llegó: un 502/504 de Cloudflare o del proxy, o un tiempo
/// de respuesta agotado, pueden salir después de que la API ya la registró. Solo es «no llegó» si no hubo conexión o fue un portal
/// de wifi. Lo demás queda «en proceso» sin confirmar (en «Por revisar»), con la MISMA `clientSaleId`: se reenvía sola y con
/// «Reintentar ahora», no se resuelve a mano y el servidor no la cobra dos veces. Igual que Android (`destinoDeFallaDeEnvio`).
enum TaquillaFallaDeEnvio: Equatable {
    /// Consta que no llegó (sin conexión, portal, 429): se reintenta en silencio con la misma clave.
    case noLlego
    /// No se sabe si llegó: «en proceso» sin confirmar.
    case sinConfirmar(motivo: String)
    /// Un 4xx del servidor: un rechazo de verdad.
    case rechazo

    static func de(_ error: Error) -> TaquillaFallaDeEnvio {
        guard let api = error as? ApiError else {
            // Una respuesta que no se pudo leer (no era el JSON del API): no prueba nada.
            return .sinConfirmar(motivo: "la respuesta no se pudo leer")
        }
        if api.codigo == 0 {
            return api.razon == ApiError.razonSinConfirmar ? .sinConfirmar(motivo: "se cortó la conexión esperando la respuesta") : .noLlego
        }
        if api.codigo == 429 { return .noLlego }
        if api.codigo >= 500 || api.codigo == 408 { return .sinConfirmar(motivo: "el servidor contestó \(api.codigo)") }
        return .rechazo
    }

    /// El «en proceso» sin confirmar que queda en la cola.
    static func conflictoSinConfirmar(_ motivo: String) -> TaquillaConflictoDeCobro {
        return TaquillaConflictoDeCobro(
            tipo: .enProceso,
            mensaje: "No sabemos si la venta llegó al servidor (\(motivo)). Se vuelve a enviar sola con la misma clave: no se cobra dos veces."
        )
    }
}
