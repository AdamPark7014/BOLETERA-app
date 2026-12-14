import Foundation
import Observation

// Dos datos nuevos del portal del promotor, gemelos de Android (commit 9ef3aca):
//
// - Ventas por tipo de comprador (adulto, niño, INAPAM…): `GET promoter/events/:eventId/buyer-types`
//   (`promoter-portal.controller.ts`; roles PROMOTER, ADMIN y SUPER_ADMIN):
//     { eventId, totalTickets, totalRevenue,
//       types: [{ type, tickets, revenue, share (porcentaje con un decimal), zones: [{ zone, tickets, revenue }] }] }
//   La cuenta la hace el API (General primero, luego por boletos); aquí solo se lee y se decide si vale la pena enseñarla.
// - La puerta por día: `door: [{ day, entries, exits }]` dentro de `GET promoter/events/:id/summary`.
//
// Todo son funciones y modelos puros: se prueban sin pantalla (`PromotorTiposYPuertaTests`).

// MARK: Ventas por tipo de comprador

/// Un renglón de zona dentro de un tipo: cuántos boletos de ese tipo salieron en esa zona y cuánto dejaron.
struct PromotorZonaDeTipo: Decodable, Equatable {
    let zona: String
    let boletos: Int
    let ingreso: Double

    private enum CodingKeys: String, CodingKey {
        case zone, tickets, revenue
    }

    init(zona: String, boletos: Int = 0, ingreso: Double = 0) {
        self.zona = zona
        self.boletos = boletos
        self.ingreso = ingreso
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.init(
            zona: c.texto(.zone) ?? "Sin zona",
            boletos: c.entero(.tickets) ?? 0,
            ingreso: c.numero(.revenue) ?? 0
        )
    }
}

/// Un tipo de comprador: boletos, lo que dejó, su parte del total (0 a 100, como la calcula el API) y el detalle por zona.
struct PromotorTipoVendido: Decodable, Equatable {
    let tipo: String
    let boletos: Int
    let ingreso: Double
    let porcentaje: Double
    let zonas: [PromotorZonaDeTipo]

    private enum CodingKeys: String, CodingKey {
        case type, tickets, revenue, share, zones
    }

    init(tipo: String, boletos: Int = 0, ingreso: Double = 0, porcentaje: Double = 0, zonas: [PromotorZonaDeTipo] = []) {
        self.tipo = tipo
        self.boletos = boletos
        self.ingreso = ingreso
        self.porcentaje = porcentaje.isFinite ? porcentaje : 0
        self.zonas = zonas
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.init(
            tipo: c.texto(.type) ?? "General",
            boletos: c.entero(.tickets) ?? 0,
            ingreso: c.numero(.revenue) ?? 0,
            porcentaje: c.numero(.share) ?? 0,
            zonas: c.lista(.zones, de: PromotorZonaDeTipo.self)
        )
    }

    /// «Sin cobro»: hubo boletos pero no entró dinero (cortesías, por ejemplo).
    var sinCobro: Bool { boletos > 0 && ingreso <= 0 }
}

/// Respuesta de `GET promoter/events/:eventId/buyer-types`.
struct PromotorVentasPorTipo: Decodable, Equatable {
    let boletosTotales: Int
    let ingresoTotal: Double
    let tipos: [PromotorTipoVendido]

    private enum CodingKeys: String, CodingKey {
        case totalTickets, totalRevenue, types
    }

    init(boletosTotales: Int = 0, ingresoTotal: Double = 0, tipos: [PromotorTipoVendido] = []) {
        self.boletosTotales = boletosTotales
        self.ingresoTotal = ingresoTotal
        self.tipos = tipos
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.init(
            boletosTotales: c.entero(.totalTickets) ?? 0,
            ingresoTotal: c.numero(.totalRevenue) ?? 0,
            tipos: c.lista(.types, de: PromotorTipoVendido.self)
        )
    }

    /// Solo se enseña con dos tipos o más y con ventas: con un solo tipo (todo «General») o sin ventas no hay nada que
    /// comparar. Es la misma regla de la web del promotor.
    var seMuestra: Bool { tipos.count >= 2 && boletosTotales > 0 }
}

enum PromotorTiposLogica {
    /// Largo de la barra de un tipo (0 a 1) a partir de su porcentaje.
    static func avance(_ porcentaje: Double) -> Double {
        guard porcentaje.isFinite else { return 0 }
        return min(1, max(0, porcentaje / 100))
    }

    /// Porcentaje entero que se escribe junto al nombre: «67 %» (67 con una décima se redondea).
    static func porcentajeTexto(_ porcentaje: Double) -> String {
        guard porcentaje.isFinite else { return Formato.pctTexto(0) }
        return Formato.pctTexto(Formato.pct(porcentaje))
    }

    /// Lo que se escribe a la derecha de «N boletos»: el dinero, o «Sin cobro» si hubo boletos y no entró dinero.
    static func ingresoTexto(_ tipo: PromotorTipoVendido) -> String {
        tipo.sinCobro ? "Sin cobro" : Formato.pesos(tipo.ingreso)
    }

    /// Lo que lee VoiceOver de un renglón: «Niño: 25 por ciento, 30 boletos, 7,500 pesos».
    static func descripcion(_ tipo: PromotorTipoVendido) -> String {
        let pct: Int = Formato.pct(tipo.porcentaje.isFinite ? tipo.porcentaje : 0)
        let dinero: String = tipo.sinCobro ? "sin cobro" : Formato.pesos(tipo.ingreso)
        return "\(tipo.tipo): \(pct) por ciento, \(Formato.boletos(tipo.boletos)), \(dinero)"
    }

    /// El renglón abierto tras tocar `tipo`: si ya estaba abierto se cierra (solo uno a la vez).
    static func alternar(abierto: String?, tocado: String) -> String? {
        abierto == tocado ? nil : tocado
    }
}

/// Ventas por tipo de comprador del evento abierto. Se pide solo con Ventas a la vista y se refresca junto con el resumen.
///
/// Es un dato de apoyo: mientras carga no se enseña nada (no debe mover lo demás); si falla y nunca hubo datos, la
/// sección dice qué pasó con «Reintentar», salvo con un 403 (la cuenta no tiene permiso: no se enseña). Si ya había
/// datos y el refresco falla, se quedan los que había.
@MainActor
@Observable
final class PromotorTiposModelo {

    var estado: EstadoCarga<PromotorVentasPorTipo> = .inicial
    /// Evento al que pertenece `estado`.
    private(set) var eventoId: String?
    /// El servidor dijo 403: no se enseña la sección ni el error.
    private(set) var sinPermiso = false

    func cargar(api: ApiClient, eventoId: String) async {
        if self.eventoId != eventoId {
            // Otro evento: no se enseñan los tipos del anterior ni un momento.
            self.eventoId = eventoId
            estado = .cargando
            sinPermiso = false
        } else if estado.valor == nil {
            estado = .cargando
        }
        do {
            let datos = try await api.get(PromotorRutas.tiposDeComprador(eventoId), como: PromotorVentasPorTipo.self)
            guard self.eventoId == eventoId else { return }
            sinPermiso = false
            estado = .listo(datos)
        } catch {
            if esCancelacion(error) { return }
            guard self.eventoId == eventoId else { return }
            if estado.valor != nil { return }
            sinPermiso = (error as? ApiError)?.esSinPermiso ?? false
            estado = .desde(error)
        }
    }

    /// Carga y repite cada `PromotorAjustes.segundosRefresco` segundos, igual que el resumen. Se corta sola cuando la tarea
    /// se cancela (la pestaña sale de pantalla o la app pasa a segundo plano).
    func vigilar(api: ApiClient, eventoId: String) async {
        if self.eventoId != eventoId || estado.valor == nil {
            await cargar(api: api, eventoId: eventoId)
        }
        while !Task.isCancelled {
            do {
                try await Task.sleep(nanoseconds: UInt64(PromotorAjustes.segundosRefresco) * 1_000_000_000)
            } catch {
                return
            }
            await cargar(api: api, eventoId: eventoId)
        }
    }
}

// MARK: Puerta por día

/// Un día de puerta: cuántos entraron y cuántos salieron. «Adentro» es lo que queda: nunca baja de cero.
/// Solo cuentan las lecturas válidas; el reingreso cuenta como entrada.
struct PromotorDiaPuerta: Decodable, Equatable, Identifiable {
    /// «yyyy-MM-dd», ya en día de México.
    let dia: String
    let entradas: Int
    let salidas: Int

    var id: String { dia }
    var adentro: Int { max(0, entradas - salidas) }

    private enum CodingKeys: String, CodingKey {
        case day, entries, exits
    }

    init(dia: String, entradas: Int = 0, salidas: Int = 0) {
        self.dia = dia
        self.entradas = max(0, entradas)
        self.salidas = max(0, salidas)
    }

    /// Un día sin fecha no se puede poner en la tarjeta: lanza para que la lista lo salte.
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        guard let dia = c.texto(.day) else {
            throw DecodingError.dataCorrupted(
                DecodingError.Context(codingPath: decoder.codingPath, debugDescription: "Día de puerta sin fecha")
            )
        }
        self.init(dia: dia, entradas: c.entero(.entries) ?? 0, salidas: c.entero(.exits) ?? 0)
    }
}

enum PromotorPuertaLogica {
    /// Del día más viejo al más nuevo (el día es «yyyy-MM-dd»: ordenar el texto es ordenar la fecha).
    static func ordenar(_ dias: [PromotorDiaPuerta]) -> [PromotorDiaPuerta] {
        dias.sorted(by: { (a: PromotorDiaPuerta, b: PromotorDiaPuerta) -> Bool in a.dia < b.dia })
    }

    /// Lo que lee VoiceOver de un día: «vie 12 dic: entraron 120, salieron 120, adentro 0».
    static func descripcion(_ dia: PromotorDiaPuerta) -> String {
        "\(Formato.diaCorto(dia.dia)): entraron \(Formato.entero(dia.entradas)), "
            + "salieron \(Formato.entero(dia.salidas)), adentro \(Formato.entero(dia.adentro))"
    }
}
