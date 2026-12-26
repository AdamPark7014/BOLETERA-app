import Foundation
import SwiftUI

// Ronda 8 · taquilla. Lo que decide cada corrección vive aquí como función pura para probarlo sin pantalla
// (`TaquillaRonda8Tests`); las vistas de `UI/Taquilla` solo leen estos valores.
//
//  - TQ6-04 / TQ5-03 / TQ4-10 / TQ6-12: la barra fija de cada hoja deja un degradado corto de salida (el contenido que pasa
//    por debajo se desvanece en vez de cortarse) y el cuerpo desplazable termina SOBRE la barra.
//  - TQ3-12 / TQ5-11: letra de quiosco. En el iPad la letra nunca baja de «xxLarge» (≈ 20 pt de cuerpo); en el teléfono,
//    de «large». Toques de 48 pt como mínimo.
//  - TQ6-02: asientos apartados antes de cobrar (`POST taquilla/holds`, `POST taquilla/holds/release`).
//  - TQ6-01: cobro de tarjeta o mixto que el servidor rechaza = «COBRO SIN VENTA» (incidente guardado hasta resolverlo).
//  - TQ6-06: el desglose solo se enseña si dice algo que el total no dice.
//  - TQ6-07: el sello «Total confirmado por el servidor» sale con cualquier forma de pago (una sola regla).

// MARK: Quiosco

enum TaquillaQuiosco {
    /// Ninguna letra de la taquilla baja de 16 pt (`TamanosQuiosco.minimo` de Comun dice lo mismo).
    static let letraMinima: CGFloat = 16
    /// Ningún objetivo táctil de la taquilla mide menos de 48 pt de alto.
    static let toqueMinimo: CGFloat = 48
    /// Contraste mínimo del texto de la taquilla (WCAG AAA).
    static let contrasteMinimo: Double = 7
    /// Alto del degradado que baja del contenido hacia la barra fija.
    static let altoDegradado: CGFloat = 16

    /// El tamaño de letra más chico que acepta la taquilla: «xxLarge» en el iPad (se lee de pie, al otro lado del
    /// mostrador) y «large» (el de siempre) en el teléfono. Quien tenga más grande el sistema conserva el suyo.
    static func letraMinimaDinamica(tableta: Bool) -> DynamicTypeSize {
        return tableta ? DynamicTypeSize.xxLarge : DynamicTypeSize.large
    }

    /// `pedido` o 48 pt, lo que sea más alto.
    static func alto(_ pedido: CGFloat) -> CGFloat {
        return max(pedido, toqueMinimo)
    }
}

// MARK: Desglose del total (TQ6-06)

extension TaquillaDesglose {
    /// ¿El desglose dice algo más que el total? Sin cargos, IVA aparte ni descuento, «$500.00» repetiría el «Total $500.00»
    /// de arriba pero sin rótulo: no se enseña.
    static func aportaAlgo(cargos: Double, impuestos: Double, descuento: Double) -> Bool {
        return cargos > 0.004 || impuestos > 0.004 || descuento > 0.004
    }
}

extension TaquillaCotizacion {
    /// El desglose, o `nil` si solo repetiría el total (un único renglón «$500.00» sin rótulo).
    var desgloseSiAporta: String? {
        guard TaquillaDesglose.aportaAlgo(cargos: cargos, impuestos: impuestos, descuento: descuento) else { return nil }
        return desglose
    }
}

// MARK: Sello del total (TQ6-07)

enum TaquillaSelloTotal {
    /// El sello «Total confirmado por el servidor: $500.00». Sale con cualquier forma de pago cuando hay una cifra del
    /// servidor: tarjeta y mixto, cuando ya se confirmó contra el servidor; efectivo y cortesía, con la cotización. `nil` si
    /// todavía no hay cifra que sellar.
    static func texto(
        metodo: TaquillaMetodoPago,
        total: Double?,
        verificado: Bool,
        hayCotizacion: Bool
    ) -> String? {
        guard let total, hayCotizacion else { return nil }
        // En una cortesía no hay cobro que sellar.
        if metodo == .cortesia { return nil }
        let exigeVerificar: Bool = metodo == .tarjeta || metodo == .mixto
        if exigeVerificar && !verificado { return nil }
        return TaquillaTotalVerificado.confirmado(total: total)
    }
}

// MARK: Asientos apartados (TQ6-02)

/// Lo que devolvió el servidor al apartar: los apartados y cuándo vencen.
struct TaquillaApartado: Equatable {
    let holdIds: [String]
    let vence: Date
    /// La venta para la que se pidió (`ApartadoDeVenta.clave`); vacía si el servidor ya lo rechazó.
    var venta: String = ""
    /// Las butacas que apartó el servidor (también en venta por cantidad); `nil` si no las dijo, vacía en admisión general.
    var butacas: [String]? = nil

    func segundosRestantes(ahora: Date = Date()) -> Int {
        return max(0, Int(vence.timeIntervalSince(ahora).rounded(.down)))
    }

    func vigente(ahora: Date = Date()) -> Bool {
        return segundosRestantes(ahora: ahora) > 0
    }
}

/// En qué va el apartado de la venta que se está cobrando.
enum TaquillaEstadoApartado: Equatable {
    /// Todavía no se aparta nada (o ya se liberó).
    case ninguno
    case apartando
    case listo(TaquillaApartado)
    /// Otro aparato ya tomó esos lugares: no se puede cobrar.
    case ocupado(String)
    /// No se pudo apartar (sin señal, error del servidor): el cobro sigue, sin lugares apartados.
    case sinApartar(String)

    var apartado: TaquillaApartado? {
        if case .listo(let a) = self { return a }
        return nil
    }

    var estaOcupado: Bool {
        if case .ocupado = self { return true }
        return false
    }
}

/// Lo que responde `POST taquilla/holds`: `{ holdIds, expiresAt, ttlSeconds }`.
struct TaquillaRespuestaApartado: Decodable, Equatable {
    let holdIds: [String]
    let expiraEn: String?
    let segundos: Int?
    var seatIds: [String]? = nil

    private enum Llaves: String, CodingKey { case holdIds, expiresAt, ttlSeconds, seatIds }

    init(holdIds: [String], expiraEn: String?, segundos: Int?, seatIds: [String]? = nil) {
        self.holdIds = holdIds
        self.expiraEn = expiraEn
        self.segundos = segundos
        self.seatIds = seatIds
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Llaves.self)
        self.holdIds = c.lista(.holdIds, de: String.self)
        self.expiraEn = c.texto(.expiresAt)
        self.segundos = c.entero(.ttlSeconds)
        self.seatIds = c.contains(.seatIds) ? c.lista(.seatIds, de: String.self) : nil
    }
}

enum TaquillaApartados {
    static let sigueApartado = "Sigue apartado en esta venta."
    static let seLiberaSolo = "No se devolvieron los lugares apartados; se liberan solos al vencer."

    /// Devuelve lo apartado. Nil si quedó devuelto (o no había nada); si el servidor no pudo, el aviso para el cajero: el
    /// lugar sigue apartado y no se quita en silencio.
    static func devolver(_ ids: [String], liberar: ([String]) async throws -> Void) async -> String? {
        if ids.isEmpty { return nil }
        do {
            try await liberar(ids)
            return nil
        } catch {
            return TaquillaErrores.aviso(error, porOmision: "No se pudo quitar el lugar.") + " " + sigueApartado
        }
    }

    /// Con menos de 90 s de vida se le pide al servidor alargar el mismo apartado.
    static let renovarFaltando = 90

    static let rutaRenovar = "inventory/staff/holds/renew"
    static let rutaEstado = "inventory/staff/holds/status"

    /// `paraCobrar`: la terminal está a punto de abrirse; el servidor deja al menos el plazo de un cobro.
    static func cuerpoRenovar(sessionId: String, ids: [String], paraCobrar: Bool = false) -> [String: Any] {
        var cuerpo: [String: Any] = ["holdIds": ids, "sessionId": sessionId]
        if paraCobrar { cuerpo["paraCobrar"] = true }
        return cuerpo
    }

    /// La respuesta de renovar o consultar: los segundos del servidor mandan, también el 0 (último segundo); la fecha no,
    /// porque el reloj del iPhone puede andar adelantado. `nil` sin ids o sin segundos.
    static func apartadoConTiempo(_ respuesta: TaquillaRespuestaApartado, ahora: Date = Date()) -> TaquillaApartado? {
        let ids: [String] = respuesta.holdIds.filter { (id: String) in !id.isEmpty }
        guard !ids.isEmpty, let segundos = respuesta.segundos else { return nil }
        return TaquillaApartado(
            holdIds: ids, vence: ahora.addingTimeInterval(Double(max(0, segundos))), butacas: respuesta.seatIds
        )
    }
    /// Lo que dura un apartado si el servidor no lo dice (300 s en el API).
    static let segundosPorOmision = 300

    /// `POST taquilla/holds` con zona y cantidad: `offerId` + `quantity` (el cajero y la organización salen del token).
    ///
    /// T7: con `asientos` (ids de asiento elegidos en el plano) se aparta ESE lugar: `seatIds` y sin `quantity` (el servidor cuenta
    /// los asientos).
    static func cuerpoApartar(
        terminalId: String,
        sessionId: String,
        eventId: String,
        offerId: String,
        cantidad: Int,
        asientos: [String] = [],
        heredaDe: [String] = []
    ) -> [String: Any] {
        var cuerpo: [String: Any] = [
            "terminalId": terminalId,
            "sessionId": sessionId,
            "eventId": eventId,
            "offerId": offerId,
        ]
        if asientos.isEmpty {
            cuerpo["quantity"] = cantidad
        } else {
            cuerpo["seatIds"] = asientos
        }
        // Volver a apartar en la misma hoja hereda el reloj del primer apartado (el tope lo pone el servidor).
        if !heredaDe.isEmpty { cuerpo["heredaDe"] = heredaDe }
        return cuerpo
    }

    /// `POST taquilla/holds/release`.
    static func cuerpoLiberar(_ ids: [String]) -> [String: Any] {
        return ["holdIds": ids]
    }

    /// El apartado a partir de la respuesta; `nil` si el servidor no devolvió ningún id.
    static func apartado(de respuesta: TaquillaRespuestaApartado, ahora: Date = Date()) -> TaquillaApartado? {
        let ids: [String] = respuesta.holdIds.filter { (id: String) in !id.isEmpty }
        if ids.isEmpty { return nil }
        if let fecha = Formato.fecha(respuesta.expiraEn), fecha > ahora {
            return TaquillaApartado(holdIds: ids, vence: fecha, butacas: respuesta.seatIds)
        }
        let segundos: Int = (respuesta.segundos ?? 0) > 0 ? (respuesta.segundos ?? 0) : segundosPorOmision
        return TaquillaApartado(
            holdIds: ids, vence: ahora.addingTimeInterval(Double(segundos)), butacas: respuesta.seatIds
        )
    }

    /// ¿Toca renovar? Faltan menos de `renovarFaltando` s (o ya venció).
    static func debeRenovar(_ apartado: TaquillaApartado, ahora: Date = Date()) -> Bool {
        return apartado.segundosRestantes(ahora: ahora) <= renovarFaltando
    }

    /// La caja renueva solo si la cajera sigue en el cobro: con la hoja abierta sin uso, el reloj corre.
    static func tocaRenovar(_ apartado: TaquillaApartado, ahora: Date = Date(), ultimaActividad: Date?) -> Bool {
        return debeRenovar(apartado, ahora: ahora) && ActividadEnElPago.sigue(ultimaActividad, ahora: ahora)
    }

    /// «Asientos apartados · 5 min». Los minutos se redondean hacia arriba: «menos de 1 min» cuando falta menos de uno.
    static func etiqueta(segundos: Int) -> String {
        if segundos <= 60 { return "Asientos apartados · menos de 1 min" }
        let minutos: Int = (segundos + 59) / 60
        return "Asientos apartados · \(minutos) min"
    }

    static let apartando = "Apartando los asientos…"

    /// Otro aparato (o la web) ya se quedó con esos lugares.
    static func textoOcupado(cantidad: Int, conAsientos: Bool = false) -> String {
        if conAsientos {
            return cantidad == 1
                ? "Otro aparato ya tomó ese asiento. Vuelve al plano y elige otro."
                : "Otro aparato ya tomó uno de esos asientos. Vuelve al plano y elige de nuevo."
        }
        if cantidad == 1 {
            return "Otro aparato ya tomó ese asiento. Elige otro lugar o cambia la zona."
        }
        return "Otro aparato ya tomó esos asientos. Baja la cantidad o cambia la zona."
    }

    static let textoSinApartar = "No se pudieron apartar los asientos. En efectivo puedes cobrar, pero otro aparato podría vender esos lugares."
    static let textoVencido = "Los asientos apartados vencieron y se volvieron a apartar. Toca «Cobrar» otra vez."
    /// Con la terminal ya abierta: «Cobrar» otra vez se leería como cobrar de nuevo la tarjeta.
    static let vencidoConTerminal = "Los lugares apartados vencieron y se volvieron a apartar. No cobres otra vez en la terminal: registra el cobro aprobado."

    /// 409 del servidor: «Seat … held by another user», «Only N of M tickets available…».
    static func esOcupado(_ error: Error) -> Bool {
        guard let api = error as? ApiError else { return false }
        return api.codigo == 409
    }

    /// 400 al cobrar con apartados que ya no existen («Some holds expired or missing», «Invalid or expired holds»).
    static func esApartadoVencido(_ error: Error) -> Bool {
        guard let api = error as? ApiError, api.codigo == 400 else { return false }
        let texto: String = (api.mensajeServidor ?? api.mensaje).lowercased()
        return texto.contains("hold")
    }
}

extension TaquillaServicio {
    /// `POST taquilla/holds` (controlador L104): aparta lo de la venta. 409 si otro aparato ya lo tiene.
    func apartar(
        terminalId: String,
        sessionId: String,
        eventId: String,
        offerId: String,
        cantidad: Int,
        asientos: [String] = [],
        heredaDe: [String] = []
    ) async throws -> TaquillaRespuestaApartado {
        let cuerpo: [String: Any] = TaquillaApartados.cuerpoApartar(
            terminalId: terminalId, sessionId: sessionId, eventId: eventId, offerId: offerId, cantidad: cantidad,
            asientos: asientos, heredaDe: heredaDe
        )
        return try await api.post("taquilla/holds", json: cuerpo, como: TaquillaRespuestaApartado.self)
    }

    /// `POST inventory/staff/holds/renew`: alarga el MISMO apartado (sin soltarlo). 404 = API anterior; 409 con su código.
    func renovarApartado(sessionId: String, holdIds: [String], paraCobrar: Bool = false) async throws -> TaquillaApartado {
        let cuerpo = TaquillaApartados.cuerpoRenovar(sessionId: sessionId, ids: holdIds, paraCobrar: paraCobrar)
        let respuesta = try await api.post(TaquillaApartados.rutaRenovar, json: cuerpo, como: TaquillaRespuestaApartado.self)
        guard let apartado = TaquillaApartados.apartadoConTiempo(respuesta) else { throw ApiError.sinConexion }
        return apartado
    }

    /// `GET inventory/staff/holds/status`: cuánto le queda al apartado de esta caja, sin alargarlo.
    func estadoApartado(sessionId: String, holdIds: [String]) async throws -> TaquillaApartado {
        let respuesta = try await api.get(
            TaquillaApartados.rutaEstado, consulta: ["ids": holdIds.joined(separator: ","), "sessionId": sessionId],
            como: TaquillaRespuestaApartado.self
        )
        guard let apartado = TaquillaApartados.apartadoConTiempo(respuesta) else { throw ApiError.sinConexion }
        return apartado
    }

    /// `POST taquilla/holds/release`: devuelve los lugares apartados (sin motivo: el servidor anota «Quitado de la venta»).
    /// Si no se puede, lanza: quien llama lo dice en pantalla (ver `TaquillaApartados.devolver`).
    func liberar(holdIds: [String]) async throws {
        if holdIds.isEmpty { return }
        _ = try await api.post("taquilla/holds/release", json: TaquillaApartados.cuerpoLiberar(holdIds))
    }
}

// MARK: Cobro sin venta (TQ6-01)

/// Un cobro de tarjeta (o la parte de tarjeta de un mixto) que ya pasó en la terminal del banco y del que el servidor no
/// registró la venta. Se guarda en el teléfono hasta que la persona lo resuelve.
struct TaquillaIncidenteCobro: Codable, Equatable, Identifiable {
    enum Tipo: String, Codable {
        /// El servidor rechazó la orden: el dinero está en la terminal y no hay venta.
        case sinVenta
        /// No se sabe si el servidor registró la venta (sin señal o error del servidor).
        case sinConfirmar
        /// El total subió (409 `ORDER_TOTAL_CHANGED`) con la terminal ya cobrada: faltan `totalNuevo - total` o hay que devolver.
        case totalCambio
        /// El servidor dijo que esa venta no se completó (409 `ORDER_FAILED`) y la terminal ya había cobrado: hay que volver a
        /// registrarla (no cobrarla otra vez) o devolver el cobro.
        case ventaFallida
    }

    /// El `clientSaleId` del cobro: reintentar el mismo cobro reemplaza el aviso y venderlo lo borra.
    let id: String
    let tipo: Tipo
    /// Lo que cobró la terminal del banco.
    let monto: Double
    let metodo: String
    let referencia: String?
    /// Cuándo se registró el incidente (ISO).
    let hora: String
    /// El total de la venta que se intentó registrar.
    let total: Double
    /// Cuando el servidor anuló la orden porque la tarjeta cobró de más: el total real de la venta (el 400 lo trae en el
    /// texto). Opcional: los incidentes guardados antes de este campo se leen igual.
    var ventaReal: Double? = nil
    /// `totalCambio`: el total que pide el servidor ahora (`total` es el que se había cobrado en la terminal).
    var totalNuevo: Double? = nil
}

/// Las cifras del 400 que devuelve `POST taquilla/checkout` cuando la tarjeta cobró de más en un mixto
/// (taquilla-pos.service.ts ~l.417): «…la tarjeta cobró $600.00 y la venta es de $500.00. Cancela ese cobro en la terminal.»
struct TaquillaTarjetaDeMas: Equatable {
    /// Lo que cobró la terminal del banco (todo ese cargo quedó sin venta: la orden se anuló).
    let tarjeta: Double
    /// El total real de la venta.
    let venta: Double

    /// Cuánto de más cobró la tarjeta.
    var excedente: Double { return TaquillaDinero.redondear2(max(0, tarjeta - venta)) }
}

enum TaquillaCobroPerdido {

    /// Lo que cobró la terminal del banco: todo el total con tarjeta; en el mixto, el total menos el efectivo. En efectivo y
    /// cortesía no hay terminal.
    static func montoEnTerminal(metodo: TaquillaMetodoPago, total: Double, efectivoMixto: Double?) -> Double {
        switch metodo {
        case .tarjeta:
            return TaquillaDinero.redondear2(max(0, total))
        case .mixto:
            let efectivo: Double = min(max(efectivoMixto ?? 0, 0), max(0, total))
            return TaquillaDinero.redondear2(max(0, total - efectivo))
        case .efectivo, .cortesia:
            return 0
        }
    }

    /// Lee las cifras del texto del 400 de «tarjeta cobró de más». `nil` si el texto no es ese (o no trae las cifras).
    static func cifras(en texto: String?) -> TaquillaTarjetaDeMas? {
        guard let texto, !texto.isEmpty else { return nil }
        let patron = "tarjeta cobró \\$([0-9][0-9,]*(?:\\.[0-9]+)?) y la venta es de \\$([0-9][0-9,]*(?:\\.[0-9]+)?)"
        guard let regex = try? NSRegularExpression(pattern: patron, options: [.caseInsensitive]) else { return nil }
        let todo = NSRange(texto.startIndex..., in: texto)
        guard let m = regex.firstMatch(in: texto, options: [], range: todo), m.numberOfRanges == 3,
              let r1 = Range(m.range(at: 1), in: texto), let r2 = Range(m.range(at: 2), in: texto) else { return nil }
        let a: String = String(texto[r1]).replacingOccurrences(of: ",", with: "")
        let b: String = String(texto[r2]).replacingOccurrences(of: ",", with: "")
        guard let tarjeta = Double(a), let venta = Double(b) else { return nil }
        return TaquillaTarjetaDeMas(tarjeta: tarjeta, venta: venta)
    }

    /// El rechazo del servidor por tarjeta cobrada de más (400 con las cifras en el texto), o `nil` si fue otra causa.
    static func tarjetaDeMas(_ error: Error) -> TaquillaTarjetaDeMas? {
        guard let api = error as? ApiError, api.codigo == 400 else { return nil }
        return cifras(en: api.mensajeServidor ?? api.mensaje)
    }

    /// Lo que hay que devolver en la terminal. Si el servidor dijo cuánto cobró la tarjeta, esa cifra: la orden se anuló y
    /// ese cargo completo quedó sin venta (el texto del servidor lo dice: «Cancela ese cobro»). Si no, lo que la app mandó
    /// cobrar (`montoEnTerminal`).
    static func montoPerdido(
        metodo: TaquillaMetodoPago,
        total: Double,
        efectivoMixto: Double?,
        error: Error
    ) -> Double {
        if metodo == .mixto || metodo == .tarjeta, let d = tarjetaDeMas(error) {
            return TaquillaDinero.redondear2(max(0, d.tarjeta))
        }
        return montoEnTerminal(metodo: metodo, total: total, efectivoMixto: efectivoMixto)
    }

    /// El tipo de incidente que deja un cobro que falló, o `nil` si no se perdió dinero (efectivo y cortesía no pasan por la
    /// terminal; y una tarjeta de $0 no cobró nada).
    /// - Rechazo definitivo del servidor tras tarjeta o mixto → `.sinVenta`.
    /// - Sin señal, 5xx o envío interrumpido tras tarjeta o mixto → `.sinConfirmar`.
    static func tipo(metodo: TaquillaMetodoPago, monto: Double, error: Error) -> TaquillaIncidenteCobro.Tipo? {
        guard metodo == .tarjeta || metodo == .mixto else { return nil }
        guard monto > 0.004 else { return nil }
        if esCancelacion(error) || TaquillaErrores.esIncierto(error) { return .sinConfirmar }
        return .sinVenta
    }

    /// El incidente de un cobro de tarjeta (o la parte de tarjeta de un mixto) que la terminal ya hizo cuando el servidor contestó
    /// un 409 que NO es un fallo cualquiera: `ORDER_TOTAL_CHANGED`, `ORDER_FAILED` u `ORDER_PENDING`. `nil` si la terminal no cobró nada.
    static func incidente(
        conflicto: TaquillaConflictoDeCobro,
        metodo: TaquillaMetodoPago,
        total: Double,
        efectivoMixto: Double?,
        referencia: String,
        clientSaleId: String,
        ahora: Date = Date()
    ) -> TaquillaIncidenteCobro? {
        guard metodo == .tarjeta || metodo == .mixto else { return nil }
        let monto: Double = montoEnTerminal(metodo: metodo, total: total, efectivoMixto: efectivoMixto)
        guard monto > 0.004 else { return nil }
        let ref: String = String(referencia.trimmingCharacters(in: .whitespacesAndNewlines).prefix(24))
        switch conflicto.tipo {
        case .totalCambio:
            return TaquillaIncidenteCobro(
                id: clientSaleId, tipo: .totalCambio, monto: monto, metodo: metodo.rawValue, referencia: ref.isEmpty ? nil : ref,
                hora: Formato.iso(ahora), total: total, totalNuevo: conflicto.total
            )
        case .ventaFallida:
            return TaquillaIncidenteCobro(
                id: clientSaleId, tipo: .ventaFallida, monto: monto, metodo: metodo.rawValue, referencia: ref.isEmpty ? nil : ref,
                hora: Formato.iso(ahora), total: total
            )
        case .enProceso:
            // El servidor todavía puede completar la venta: el cobro de la terminal queda «sin confirmar», nunca «sin venta».
            return TaquillaIncidenteCobro(
                id: clientSaleId, tipo: .sinConfirmar, monto: monto, metodo: metodo.rawValue, referencia: ref.isEmpty ? nil : ref,
                hora: Formato.iso(ahora), total: total
            )
        case .porDevolver:
            return nil
        }
    }

    /// El incidente listo para guardar, o `nil` si no se perdió dinero.
    static func incidente(
        metodo: TaquillaMetodoPago,
        total: Double,
        efectivoMixto: Double?,
        referencia: String,
        clientSaleId: String,
        error: Error,
        ahora: Date = Date()
    ) -> TaquillaIncidenteCobro? {
        let monto: Double = montoPerdido(metodo: metodo, total: total, efectivoMixto: efectivoMixto, error: error)
        guard let tipo = tipo(metodo: metodo, monto: monto, error: error) else { return nil }
        let ref: String = String(referencia.trimmingCharacters(in: .whitespacesAndNewlines).prefix(24))
        return TaquillaIncidenteCobro(
            id: clientSaleId,
            tipo: tipo,
            monto: monto,
            metodo: metodo.rawValue,
            referencia: ref.isEmpty ? nil : ref,
            hora: Formato.iso(ahora),
            total: total,
            ventaReal: tarjetaDeMas(error)?.venta
        )
    }

    // MARK: Textos

    /// El aviso grande de la hoja de cobro.
    static func titulo(_ i: TaquillaIncidenteCobro) -> String {
        switch i.tipo {
        case .sinVenta: return "COBRO SIN VENTA: devuelve " + Formato.moneda(i.monto) + " en la terminal"
        case .sinConfirmar: return "Cobro sin confirmar: " + Formato.moneda(i.monto) + " en la terminal"
        case .totalCambio: return "El total cambió: la terminal ya cobró " + Formato.moneda(i.monto)
        case .ventaFallida: return "Venta no completada: la terminal ya cobró " + Formato.moneda(i.monto)
        }
    }

    /// Qué hacer, en una frase.
    static func detalle(_ i: TaquillaIncidenteCobro) -> String {
        switch i.tipo {
        case .sinVenta:
            if let venta = i.ventaReal {
                return "La tarjeta cobró " + Formato.moneda(i.monto) + " y la venta es de " + Formato.moneda(venta)
                    + ": el servidor anuló la orden. Cancela ese cobro en la terminal y vuelve a cobrar."
            }
            return "La terminal ya cobró la tarjeta y el servidor no registró la venta. Anula o devuelve el cobro en la terminal. "
                + "Si vuelves a registrar la venta, la terminal cobrará otra vez."
        case .sinConfirmar:
            return "No sabemos si el servidor registró la venta. Toca «Cobrar» otra vez: no se cobra doble. "
                + "Si no la registra, devuelve el cobro en la terminal."
        case .totalCambio:
            let nuevo: Double = i.totalNuevo ?? i.total
            if nuevo < i.total - 0.004 {
                let sobra: Double = TaquillaDinero.redondear2(max(0, i.monto - nuevo))
                return "El total bajó a " + Formato.moneda(nuevo)
                    + (sobra > 0.004 ? ": devuelve " + Formato.moneda(sobra) + " en la terminal" : "")
                    + ". Registra la venta, o cancela y devuelve el cobro en la terminal."
            }
            let falta: Double = TaquillaDinero.redondear2(max(0, nuevo - i.total))
            return "El total ahora es " + Formato.moneda(nuevo) + ": faltan " + Formato.moneda(falta)
                + ". Cobra la diferencia y registra la venta, o cancela y devuelve el cobro en la terminal."
        case .ventaFallida:
            return TaquillaTextosConflicto.ventaFallida(metodo: .tarjeta, terminalCobro: true)
        }
    }

    /// El renglón del Corte: «Devuelve $500.00 · Tarjeta · ref 4821 · 11:55 p. m.».
    static func linea(_ i: TaquillaIncidenteCobro) -> String {
        var partes: [String] = []
        switch i.tipo {
        case .sinVenta: partes.append("Devuelve " + Formato.moneda(i.monto))
        case .sinConfirmar: partes.append("Sin confirmar " + Formato.moneda(i.monto))
        case .totalCambio: partes.append("Total cambió · cobrado " + Formato.moneda(i.monto))
        case .ventaFallida: partes.append("Venta no completada · cobrado " + Formato.moneda(i.monto))
        }
        partes.append(i.metodo == TaquillaMetodoPago.mixto.rawValue ? "Mixto (parte de tarjeta)" : "Tarjeta")
        if let ref = i.referencia, !ref.isEmpty { partes.append("ref " + ref) }
        let hora: String = Formato.hora(iso: i.hora)
        if !hora.isEmpty { partes.append(hora) }
        return partes.joined(separator: " · ")
    }

    static func tituloDelCorte(cantidad: Int) -> String {
        return cantidad == 1 ? "1 cobro sin venta por resolver" : "\(cantidad) cobros sin venta por resolver"
    }

    static let resolver = "Ya lo resolví"
    static let ayudaDelCorte = "Devuelve el dinero en la terminal del banco y toca «Ya lo resolví»."
}

enum TaquillaIncidentes {
    /// Agrega el incidente; si ya había uno del mismo cobro, lo reemplaza (el último dato manda).
    static func agregar(_ nuevo: TaquillaIncidenteCobro, a lista: [TaquillaIncidenteCobro]) -> [TaquillaIncidenteCobro] {
        var salida: [TaquillaIncidenteCobro] = lista.filter { (i: TaquillaIncidenteCobro) in i.id != nuevo.id }
        salida.append(nuevo)
        return salida
    }

    static func quitar(id: String, de lista: [TaquillaIncidenteCobro]) -> [TaquillaIncidenteCobro] {
        return lista.filter { (i: TaquillaIncidenteCobro) in i.id != id }
    }
}

/// Los incidentes de cobro del cajero, en el teléfono (`UserDefaults`; sin secretos: cantidades, referencia y hora).
struct TaquillaIncidentesAlmacen {
    private let defaults: UserDefaults

    init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
    }

    private func clave(_ usuarioId: String) -> String {
        return "taquilla.incidentes." + usuarioId
    }

    func lista(usuarioId: String) -> [TaquillaIncidenteCobro] {
        guard let datos = defaults.data(forKey: clave(usuarioId)) else { return [] }
        return (try? JSONDecoder().decode([TaquillaIncidenteCobro].self, from: datos)) ?? []
    }

    func guardar(_ lista: [TaquillaIncidenteCobro], usuarioId: String) {
        if lista.isEmpty {
            defaults.removeObject(forKey: clave(usuarioId))
            return
        }
        if let datos = try? JSONEncoder().encode(lista) {
            defaults.set(datos, forKey: clave(usuarioId))
        }
    }
}

// MARK: Vender: acomodo con el teléfono acostado y con letra grande (TQ4-03 / TQ4-12 / TQ6-09)

enum TaquillaVistaVender {

    /// ¿La forma de pago `[Efectivo | Tarjeta | Mixto]` va anclada en la barra de abajo? Sí con letra normal, de pie o
    /// acostado: acostado la barra lleva el selector (48 pt) y el botón de cobrar (56 pt) apilados y el selector ya no queda
    /// partido por la mitad en el desplazamiento. Con letra grande no cabe y pasa al desplazamiento.
    static func pagoEnBarra(letraGrande: Bool) -> Bool {
        return !letraGrande
    }

    /// El encabezado de Vender (título, subtítulo y tarjeta de la función) se compacta con el teléfono acostado y con letra
    /// grande: así las zonas, que son lo que se toca, quedan a la vista sin desplazar.
    static func encabezadoCompacto(telefonoApaisado: Bool, letraGrande: Bool) -> Bool {
        return telefonoApaisado || letraGrande
    }

    /// Alto de los controles de la barra de cobro: 56/64 pt de pie; acostado, 48 y 56 pt.
    static func altoDelSelector(apaisado: Bool, grande: Bool) -> CGFloat {
        if grande { return 72 }
        return apaisado ? TaquillaQuiosco.toqueMinimo : 56
    }

    static func altoDelBotonDeCobro(apaisado: Bool, grande: Bool) -> CGFloat {
        if grande { return 80 }
        return apaisado ? 56 : 64
    }

    /// Cuántas ventas recientes se enseñan en el panel del iPad.
    static let ventasRecientesEnIPad = 5

    /// Las ventas recientes del turno que se enseñan en el panel del iPad (las que manda el servidor, sin inventar).
    static func ventasParaElPanel(_ recientes: [TaquillaVentaReciente]) -> [TaquillaVentaReciente] {
        return Array(recientes.prefix(ventasRecientesEnIPad))
    }
}
