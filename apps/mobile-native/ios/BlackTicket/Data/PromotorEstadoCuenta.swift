import Foundation
import Observation

// Estado de cuenta del evento (M5), el mismo para el promotor y para el admin.
//  - GET promoter/events/:id/statement      -> `{ eventId, eventTitle, startsAt, currency, zones, rows, fees, courtesies,
//    ticketsSold, gross, net, reserve: { amount, releaseAt }, generatedAt }` (event-statement.service.ts).
//  - GET promoter/events/:id/statement.csv  -> el mismo con BOM, para Excel.
// Al promotor el servidor le quita los cargos de la plataforma (`fees` vacío y sin renglones `FEE_`): la app no los
// calcula ni los pide, solo enseña lo que llega. Los importes son PESOS; aquí van con centavos porque es contabilidad.

// MARK: Modelos

struct PromotorEstadoZona: Identifiable, Equatable {
    let zona: String
    let canal: String
    let boletos: Int
    let importe: Double

    var id: String { zona + "|" + canal }
}

extension PromotorEstadoZona: Decodable {
    init(from decoder: Decoder) throws {
        let c = try decoder.contenedorDinamico()
        self.zona = c.texto("zone") ?? "Sin zona"
        self.canal = c.texto("channel") ?? ""
        self.boletos = c.entero("tickets") ?? 0
        self.importe = c.numero("amount") ?? 0
    }
}

/// Un renglón de `rows`: positivo suma al neto del promotor, negativo resta, y los informativos no suman.
struct PromotorEstadoRenglon: Identifiable, Equatable {
    let clave: String
    let etiqueta: String
    let importe: Double
    let iva: Double?
    let cantidad: Int?
    let informativo: Bool
    let detalle: String?

    var id: String { clave + "|" + etiqueta }
}

extension PromotorEstadoRenglon: Decodable {
    init(from decoder: Decoder) throws {
        let c = try decoder.contenedorDinamico()
        let etiqueta: String = c.texto("label") ?? c.texto("key") ?? "Concepto"
        self.clave = c.texto("key") ?? etiqueta
        self.etiqueta = etiqueta
        self.importe = c.numero("amount") ?? 0
        self.iva = c.numero("vat")
        self.cantidad = c.entero("count")
        self.informativo = c.booleano("info") ?? false
        self.detalle = c.texto("detail")
    }
}

struct PromotorReserva: Equatable {
    let importe: Double
    let liberaEn: String?
}

extension PromotorReserva: Decodable {
    init(from decoder: Decoder) throws {
        let c = try decoder.contenedorDinamico()
        self.importe = c.numero("amount") ?? 0
        self.liberaEn = c.texto("releaseAt")
    }
}

/// Respuesta de `GET promoter/events/:id/statement`.
struct PromotorEstadoCuenta: Equatable {
    let eventoId: String
    let titulo: String
    let empieza: String?
    let moneda: String
    let zonas: [PromotorEstadoZona]
    let renglones: [PromotorEstadoRenglon]
    let cortesias: Int
    let boletosVendidos: Int
    let bruto: Double
    let neto: Double
    let reserva: PromotorReserva?
    let generado: String?
}

extension PromotorEstadoCuenta: Decodable {
    init(from decoder: Decoder) throws {
        let c = try decoder.contenedorDinamico()
        self.eventoId = c.texto("eventId") ?? ""
        self.titulo = c.texto("eventTitle") ?? "Evento"
        self.empieza = c.texto("startsAt")
        self.moneda = c.texto("currency") ?? "MXN"
        self.zonas = c.lista("zones", de: PromotorEstadoZona.self)
        self.renglones = c.lista("rows", de: PromotorEstadoRenglon.self)
        self.cortesias = c.entero("courtesies") ?? 0
        self.boletosVendidos = c.entero("ticketsSold") ?? 0
        self.bruto = c.numero("gross") ?? 0
        self.neto = c.numero("net") ?? 0
        self.reserva = c.objeto("reserve", de: PromotorReserva.self)
        self.generado = c.texto("generatedAt")
    }
}

// MARK: Cálculo y texto para compartir

enum PromotorEstadoCuentaCalculo {

    static func ruta(_ eventoId: String) -> String {
        "promoter/events/\(PromotorRutas.segmento(eventoId))/statement"
    }

    static func rutaCsv(_ eventoId: String) -> String {
        "promoter/events/\(PromotorRutas.segmento(eventoId))/statement.csv"
    }

    /// «$1,234.50» y, si es negativo, «−$1,234.50». Siempre con centavos: es contabilidad.
    static func importe(_ valor: Double) -> String {
        let v: Double = valor.isFinite ? valor : 0
        let texto: String = Formato.pesos(abs(v), decimales: 2)
        return v < 0 && abs(v) >= 0.005 ? "−" + texto : texto
    }

    /// Lo que suma o resta al neto (sin los informativos).
    static func queSuman(_ e: PromotorEstadoCuenta) -> [PromotorEstadoRenglon] {
        e.renglones.filter { (r: PromotorEstadoRenglon) -> Bool in !r.informativo }
    }

    /// Lo que solo informa (por ejemplo el impuesto municipal).
    static func informativos(_ e: PromotorEstadoCuenta) -> [PromotorEstadoRenglon] {
        e.renglones.filter { (r: PromotorEstadoRenglon) -> Bool in r.informativo }
    }

    /// Las zonas que más dejaron, de mayor a menor, sin repetir zona (una zona puede venir por varios canales).
    static func zonasTop(_ e: PromotorEstadoCuenta, maximo: Int = 3) -> [PromotorEstadoZona] {
        var porZona: [String: (boletos: Int, importe: Double)] = [:]
        var orden: [String] = []
        for z in e.zonas {
            if porZona[z.zona] == nil { orden.append(z.zona) }
            let actual: (boletos: Int, importe: Double) = porZona[z.zona] ?? (0, 0)
            porZona[z.zona] = (actual.boletos + z.boletos, actual.importe + z.importe)
        }
        let juntas: [PromotorEstadoZona] = orden.map { (nombre: String) -> PromotorEstadoZona in
            let datos: (boletos: Int, importe: Double) = porZona[nombre] ?? (0, 0)
            return PromotorEstadoZona(zona: nombre, canal: "", boletos: datos.boletos, importe: datos.importe)
        }
        let ordenadas: [PromotorEstadoZona] = juntas.sorted { (a: PromotorEstadoZona, b: PromotorEstadoZona) -> Bool in
            a.importe > b.importe
        }
        return Array(ordenadas.prefix(max(0, maximo)))
    }

    /// «15 dic 2026» a partir de una fecha ISO; «» si no hay.
    static func fechaCorta(_ iso: String?) -> String {
        guard let d = Formato.fecha(iso) else { return "" }
        let f = DateFormatter()
        f.locale = Formato.idioma
        f.timeZone = Formato.zona
        f.dateFormat = "d MMM yyyy"
        return f.string(from: d)
    }

    /// El resumen en texto, para mandarlo por WhatsApp, correo o notas. Va completo: lo que ve la persona es lo que se manda.
    static func texto(_ e: PromotorEstadoCuenta) -> String {
        var lineas: [String] = []
        lineas.append("Estado de cuenta · \(e.titulo)")
        let cuando: String = fechaCorta(e.empieza)
        if !cuando.isEmpty { lineas.append("Evento: \(cuando)") }
        lineas.append("")
        lineas.append("Boletos vendidos: \(Formato.entero(e.boletosVendidos))")
        if e.cortesias > 0 { lineas.append("Cortesías: \(Formato.entero(e.cortesias))") }
        lineas.append("Venta bruta: \(importe(e.bruto))")
        let suman: [PromotorEstadoRenglon] = queSuman(e)
        if !suman.isEmpty {
            lineas.append("")
            for r in suman { lineas.append("\(r.etiqueta): \(importe(r.importe))") }
        }
        lineas.append("")
        lineas.append("Neto: \(importe(e.neto))")
        if let reserva = e.reserva, reserva.importe > 0 {
            let libera: String = fechaCorta(reserva.liberaEn)
            let sufijo: String = libera.isEmpty ? "" : " (se libera el \(libera))"
            lineas.append("Reserva retenida: \(importe(reserva.importe))\(sufijo)")
        }
        let info: [PromotorEstadoRenglon] = informativos(e)
        if !info.isEmpty {
            lineas.append("")
            lineas.append("Solo informativo:")
            for r in info { lineas.append("\(r.etiqueta): \(importe(r.importe))") }
        }
        let generado: String = fechaCorta(e.generado)
        if !generado.isEmpty {
            lineas.append("")
            lineas.append("Generado el \(generado)")
        }
        return lineas.joined(separator: "\n")
    }

    /// Asunto al compartir.
    static func asunto(_ e: PromotorEstadoCuenta) -> String { "Estado de cuenta · \(e.titulo)" }
}

// MARK: Modelo

@MainActor
@Observable
final class PromotorEstadoCuentaModelo {
    var pantalla = AdminPantallaEstado<PromotorEstadoCuenta>()
    private(set) var eventoId: String?

    func cargar(api: ApiClient, eventoId: String) async {
        if self.eventoId != eventoId {
            // Otro evento: lo del anterior no se queda a la vista.
            pantalla = AdminPantallaEstado<PromotorEstadoCuenta>()
            self.eventoId = eventoId
        }
        pantalla.empezar()
        do {
            let datos = try await api.get(PromotorEstadoCuentaCalculo.ruta(eventoId), como: PromotorEstadoCuenta.self)
            if self.eventoId != eventoId { return }
            pantalla.exito(datos)
        } catch {
            if esCancelacion(error) { return }
            if self.eventoId != eventoId { return }
            pantalla.fallo(error)
        }
    }
}
