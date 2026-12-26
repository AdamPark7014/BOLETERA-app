import Foundation

// Llamadas al API de la taquilla y lo que el teléfono recuerda de la caja.
// Rutas reales: `apps/api/src/modules/taquilla-pos/taquilla-pos.controller.ts` (prefijo `taquilla`).

/// Turno abierto que recuerda el teléfono: id del turno y fondo con el que empezó.
struct TaquillaTurnoLocal: Equatable {
    let sessionId: String
    let fondo: Double
    /// Cuándo se abrió el turno en el servidor (ISO). En un turno retomado es de hace horas o días.
    var inicio: String? = nil
}

/// Lo que el teléfono guarda de la caja. NO hay secretos: son identificadores (terminal, turno),
/// la última función elegida y el intento de cobro en curso. Por eso va en `UserDefaults` y no en el Llavero.
/// Terminal por organización; turno, función e intento por cuenta (dos cajeros en el mismo teléfono no
/// comparten turno).
struct TaquillaAlmacen {
    private let defaults: UserDefaults
    /// Los cobros de terminal sin terminar (25-12-2026). En el teléfono van a un archivo forzado a disco; con otros `defaults`
    /// (pruebas) viven con ellos.
    let cobros: AlmacenDeCobros
    /// Las devoluciones por hacer o por registrar de este teléfono.
    let devoluciones: TaquillaDevolucionesAlmacen

    init(defaults: UserDefaults = .standard, cobros: AlmacenDeCobros? = nil) {
        self.defaults = defaults
        if let otro = cobros {
            self.cobros = otro
        } else if defaults === UserDefaults.standard {
            self.cobros = AlmacenDeCobrosEnArchivo()
        } else {
            self.cobros = AlmacenDeCobrosEnDefaults(defaults)
        }
        self.devoluciones = TaquillaDevolucionesAlmacen(defaults: defaults)
    }

    private func clave(_ nombre: String, _ id: String) -> String {
        return "taquilla.\(nombre).\(id)"
    }

    // Terminal

    func terminal(organizacionId: String) -> TaquillaTerminal? {
        guard let id = defaults.string(forKey: clave("terminalId", organizacionId)), !id.isEmpty else { return nil }
        let nombre = defaults.string(forKey: clave("terminalNombre", organizacionId)) ?? "Caja 1"
        return TaquillaTerminal(id: id, nombre: nombre)
    }

    func guardarTerminal(_ terminal: TaquillaTerminal, organizacionId: String) {
        defaults.set(terminal.id, forKey: clave("terminalId", organizacionId))
        defaults.set(terminal.nombre, forKey: clave("terminalNombre", organizacionId))
    }

    func borrarTerminal(organizacionId: String) {
        defaults.removeObject(forKey: clave("terminalId", organizacionId))
        defaults.removeObject(forKey: clave("terminalNombre", organizacionId))
    }

    // Turno

    func turno(usuarioId: String) -> TaquillaTurnoLocal? {
        guard let id = defaults.string(forKey: clave("sessionId", usuarioId)), !id.isEmpty else { return nil }
        let inicio: String? = defaults.string(forKey: clave("inicio", usuarioId))
        return TaquillaTurnoLocal(
            sessionId: id,
            fondo: defaults.double(forKey: clave("fondo", usuarioId)),
            inicio: (inicio?.isEmpty ?? true) ? nil : inicio
        )
    }

    func guardarTurno(_ turno: TaquillaTurnoLocal, usuarioId: String) {
        defaults.set(turno.sessionId, forKey: clave("sessionId", usuarioId))
        defaults.set(turno.fondo, forKey: clave("fondo", usuarioId))
        if let inicio = turno.inicio, !inicio.isEmpty {
            defaults.set(inicio, forKey: clave("inicio", usuarioId))
        } else {
            defaults.removeObject(forKey: clave("inicio", usuarioId))
        }
    }

    func borrarTurno(usuarioId: String) {
        defaults.removeObject(forKey: clave("sessionId", usuarioId))
        defaults.removeObject(forKey: clave("fondo", usuarioId))
        defaults.removeObject(forKey: clave("inicio", usuarioId))
    }

    // Referencia de la terminal bancaria (últimos 4 o autorización), por orden. El API no la guarda: solo queda
    // en este teléfono, para verla en el Corte.

    func guardarReferencia(_ referencia: String, orderId: String) {
        let limpia = String(referencia.trimmingCharacters(in: .whitespacesAndNewlines).prefix(24))
        if limpia.isEmpty { return }
        defaults.set(limpia, forKey: clave("ref", orderId))
    }

    func referencia(orderId: String) -> String? {
        guard let texto = defaults.string(forKey: clave("ref", orderId)), !texto.isEmpty else { return nil }
        return texto
    }

    // Venta mixta de esta caja. El API de «Últimas ventas» marca la orden como `CASH` aunque parte sea tarjeta y todavía no manda
    // `paymentParts`: se anota al cobrar para no rotularla «Efectivo» (igual que Android).

    func guardarMixto(orderId: String) {
        if orderId.isEmpty { return }
        defaults.set(true, forKey: clave("mixto", orderId))
    }

    func esMixto(orderId: String) -> Bool {
        return defaults.bool(forKey: clave("mixto", orderId))
    }

    /// Las ventas con la marca de «esta caja la cobró mixta»; las demás quedan igual.
    func conMixtoLocal(_ ventas: [TaquillaVentaReciente]) -> [TaquillaVentaReciente] {
        return ventas.map { (v: TaquillaVentaReciente) -> TaquillaVentaReciente in
            guard esMixto(orderId: v.id) else { return v }
            var marcada: TaquillaVentaReciente = v
            marcada.mixtoLocal = true
            return marcada
        }
    }

    // Última función vendida

    func ultimaFuncion(usuarioId: String) -> String? {
        return defaults.string(forKey: clave("ultimaFuncion", usuarioId))
    }

    func guardarUltimaFuncion(_ id: String, usuarioId: String) {
        defaults.set(id, forKey: clave("ultimaFuncion", usuarioId))
    }

    // Funciones y precios para vender sin señal (T5): lo último que contestó el servidor, tal cual.

    /// Lo que se guarda de `taquilla/events`: hasta 900 KB; más que eso no se guarda (UserDefaults no es para archivos).
    private static let topeDeCache = 900_000

    func funcionesEnCache(usuarioId: String) -> Data? {
        return defaults.data(forKey: clave("funcionesCache", usuarioId))
    }

    func guardarFuncionesEnCache(_ datos: Data, usuarioId: String) {
        if datos.count > TaquillaAlmacen.topeDeCache { return }
        defaults.set(datos, forKey: clave("funcionesCache", usuarioId))
        defaults.set(Date().timeIntervalSince1970, forKey: clave("funcionesCacheMomento", usuarioId))
    }

    /// Cuándo se guardó la copia de las funciones (segundos desde 1970), si hay.
    func momentoDeLasFunciones(usuarioId: String) -> Double? {
        let valor: Double = defaults.double(forKey: clave("funcionesCacheMomento", usuarioId))
        return valor > 0 ? valor : nil
    }

    /// El precio por boleto de la última cotización de cada zona (cargos e IVA incluidos): con él se estima el total sin señal.
    func porBoleto(usuarioId: String) -> [String: Double] {
        guard let datos: Data = defaults.data(forKey: clave("porBoleto", usuarioId)),
              let tabla: [String: Double] = try? JSONDecoder().decode([String: Double].self, from: datos)
        else { return [:] }
        return tabla
    }

    func guardarPorBoleto(_ tabla: [String: Double], usuarioId: String) {
        if let datos: Data = try? JSONEncoder().encode(tabla) {
            defaults.set(datos, forKey: clave("porBoleto", usuarioId))
        }
    }

    // Intento de cobro en curso (sobrevive a cerrar la app a media señal)

    func intento(usuarioId: String) -> TaquillaIntento? {
        guard let datos = defaults.data(forKey: clave("intento", usuarioId)) else { return nil }
        return try? JSONDecoder().decode(TaquillaIntento.self, from: datos)
    }

    func guardarIntento(_ intento: TaquillaIntento, usuarioId: String) {
        if intento.clientSaleId == nil {
            defaults.removeObject(forKey: clave("intento", usuarioId))
            return
        }
        if let datos = try? JSONEncoder().encode(intento) {
            defaults.set(datos, forKey: clave("intento", usuarioId))
        }
    }
}

/// Las llamadas al API. Cada una devuelve el modelo ya leído; los errores son `ApiError` (en español).
struct TaquillaServicio {
    let api: ApiClient

    /// `GET taquilla/events` (controlador L113): funciones de la organización del cajero con sus zonas y tipos.
    /// Solo lo que se vende hoy (`TaquillaFunciones.paraHoy`): una función de dentro de tres meses no queda
    /// arriba de la de esta noche.
    func funciones() async throws -> [TaquillaFuncion] {
        let lista = try await api.get("taquilla/events", como: TaquillaLista<TaquillaFuncion>.self)
        return TaquillaFunciones.paraHoy(TaquillaFuncion.ordenadas(lista.elementos))
    }

    /// Lo mismo que `funciones()` y además los bytes que contestó el servidor, para guardarlos y poder vender sin señal.
    func funcionesConDatos() async throws -> (lista: [TaquillaFuncion], datos: Data) {
        let datos: Data = try await api.get("taquilla/events")
        let lista: [TaquillaFuncion] = try TaquillaServicio.leerFunciones(datos, api: api)
        return (lista: lista, datos: datos)
    }

    /// Las funciones de una respuesta de `taquilla/events` (la del servidor o la guardada en el teléfono).
    static func leerFunciones(_ datos: Data, api: ApiClient) throws -> [TaquillaFuncion] {
        let lista: TaquillaLista<TaquillaFuncion> = try api.decodificar(TaquillaLista<TaquillaFuncion>.self, de: datos)
        return TaquillaFunciones.paraHoy(TaquillaFuncion.ordenadas(lista.elementos))
    }

    /// `POST pricing/calculate-cart` (pricing.controller L108): el total real con cargos, IVA y descuentos.
    /// Con `codigoPromo` (autorizado por el gerente) el servidor aplica el descuento del código.
    func cotizar(
        eventId: String,
        offerId: String,
        cantidad: Int,
        tipos: [String: Int],
        codigoPromo: String = "",
        metodo: TaquillaMetodoPago = .efectivo
    ) async throws -> TaquillaCotizacion {
        let cuerpo = TaquillaCuerpos.cotizacion(
            eventId: eventId, offerId: offerId, cantidad: cantidad, tipos: tipos, codigoPromo: codigoPromo, metodo: metodo
        )
        return try await api.post("pricing/calculate-cart", json: cuerpo, como: TaquillaCotizacion.self)
    }

    /// Lo que cobraría ESTA venta con sus lugares apartados, sin crear nada. `nil` = API anterior (404).
    func ensayar(_ cuerpo: [String: Any]) async throws -> TaquillaCotizacion? {
        do {
            return try await api.post(TaquillaEnsayo.ruta, json: cuerpo, como: TaquillaCotizacion.self)
        } catch let error as ApiError where TaquillaEnsayo.rutaInexistente(error) {
            // Solo un API sin la ruta deja caer a la cotización del carrito; un 404 de negocio no abre la terminal.
            return nil
        }
    }

    /// El servidor queda sabiendo de la venta que la terminal cobró y todavía no se registra.
    /// `nil` = contestó algo que no se entiende.
    @discardableResult
    func anotarVenta(clientSaleId: String, cuerpo: [String: Any]) async throws -> VentaDeCaja? {
        let datos: Data = try await api.post("taquilla/ventas/\(clientSaleId)/anotar", json: cuerpo)
        return try? api.decodificar(VentaDeCaja.self, de: datos)
    }

    /// La devolución de una venta de caja: la deja DEVUELTA.
    func devolverVenta(clientSaleId: String, cuerpo: [String: Any]) async throws -> RespuestaDevolucion {
        return RespuestaDevolucion.leer(try await api.post("taquilla/ventas/\(clientSaleId)/devolver", json: cuerpo))
    }

    /// El gerente registra lo que el API ya tiene sin registrar: no asienta dinero nuevo. `nil` = contestó algo que no se
    /// entiende.
    func registrarDevolucion(clientSaleId: String, terminalId: String, motivo: String, pin: String) async throws -> VentaDeCaja? {
        let cuerpo: [String: Any] = ["terminalId": terminalId, "motivo": motivo, "managerPin": pin]
        let datos: Data = try await api.post("taquilla/ventas/\(clientSaleId)/registrar", json: cuerpo)
        return try? api.decodificar(VentaDeCaja.self, de: datos)
    }

    /// Una sola venta de caja, como la tiene el servidor ahora.
    func ventaDeCaja(clientSaleId: String, terminalId: String) async throws -> VentaDeCaja {
        return try await api.get("taquilla/ventas/\(clientSaleId)", consulta: ["terminalId": terminalId], como: VentaDeCaja.self)
    }

    /// Las ventas de caja del turno con su estado (lo usa el corte).
    func ventasDelTurno(sessionId: String) async throws -> [VentaDeCaja] {
        return try await api.get("taquilla/ventas", consulta: ["sessionId": sessionId], como: VentasDeCaja.self).ventas
    }

    /// `POST taquilla/terminal/init-org` (controlador L131).
    func abrirTerminal(organizacionId: String) async throws -> TaquillaTerminal {
        let cuerpo = TaquillaCuerpos.iniciarTerminal(organizacionId: organizacionId)
        return try await api.post("taquilla/terminal/init-org", json: cuerpo, como: TaquillaTerminal.self)
    }

    /// `POST taquilla/session/start` (controlador L85).
    func abrirTurno(terminalId: String, fondo: Double) async throws -> TaquillaTurnoAbierto {
        let cuerpo = TaquillaCuerpos.abrirTurno(terminalId: terminalId, fondo: fondo)
        return try await api.post("taquilla/session/start", json: cuerpo, como: TaquillaTurnoAbierto.self)
    }

    /// `POST taquilla/checkout` (controlador L120). Un 2xx significa que la orden existe.
    func cobrar(_ cuerpo: [String: Any]) async throws -> TaquillaCobro {
        return try await api.post("taquilla/checkout", json: cuerpo, como: TaquillaCobro.self)
    }

    /// `GET taquilla/session/summary?sessionId=` (controlador L303).
    func resumen(sessionId: String) async throws -> TaquillaResumen {
        return try await api.get("taquilla/session/summary", consulta: ["sessionId": sessionId], como: TaquillaResumen.self)
    }

    /// `POST taquilla/session/end` (controlador L290).
    func cerrarTurno(
        sessionId: String, contado: Double, pin: String?, pendientes: [[String: Any]] = [], motivo: String? = nil,
        sinLeer: Bool = false
    ) async throws -> TaquillaCierre {
        let cuerpo = TaquillaCuerpos.cerrarTurno(
            sessionId: sessionId, contado: contado, pin: pin, pendientes: pendientes, motivo: motivo, sinLeer: sinLeer
        )
        return try await api.post("taquilla/session/end", json: cuerpo, como: TaquillaCierre.self)
    }

    /// `POST taquilla/session/cash-drop` (controlador L214): retiro de efectivo a media jornada, con el PIN de
    /// gerente. Devuelve el corte al día.
    func retirar(sessionId: String, cajeroId: String?, monto: Double, nota: String, pin: String) async throws -> TaquillaResumen {
        let cuerpo = TaquillaCuerpos.retiro(sessionId: sessionId, cajeroId: cajeroId, monto: monto, nota: nota, pin: pin)
        return try await api.post("taquilla/session/cash-drop", json: cuerpo, como: TaquillaResumen.self)
    }

    /// `POST taquilla/manager-pin/verify` (controlador L240): lanza un error 403 si el PIN no es del gerente.
    func verificarPin(organizacionId: String, pin: String) async throws {
        let cuerpo = TaquillaCuerpos.verificarPin(organizacionId: organizacionId, pin: pin)
        _ = try await api.post("taquilla/manager-pin/verify", json: cuerpo)
    }

    /// `POST taquilla/willcall/lookup` (controlador L191): hasta 20 órdenes.
    func buscarOrdenes(_ q: String) async throws -> [TaquillaOrden] {
        let cuerpo = TaquillaCuerpos.buscar(q)
        let lista = try await api.post("taquilla/willcall/lookup", json: cuerpo, como: TaquillaLista<TaquillaOrden>.self)
        return lista.elementos
    }

    /// `POST taquilla/willcall/fulfill` (controlador L197).
    func entregar(orderId: String, cajeroId: String, terminalId: String?) async throws -> TaquillaEntrega {
        let cuerpo = TaquillaCuerpos.entregar(orderId: orderId, cajeroId: cajeroId, terminalId: terminalId)
        return try await api.post("taquilla/willcall/fulfill", json: cuerpo, como: TaquillaEntrega.self)
    }
}
