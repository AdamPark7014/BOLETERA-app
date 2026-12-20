import Foundation

// M-ADMIN-2 (iOS) · Reportes: periodo, analítica de un evento, ocupación por zona, cupones, organizaciones y CSV.
//
// Gemelo de `data/AdminReportes.kt` de Android. Las ventas del periodo (`metrics/executive`) y el ritmo de cada evento
// (`metrics/events/sales-pace`) ya los lee Admin (`AdminResumen`, `AdminRitmo`): aquí se usan tal cual. Lo nuevo se lee con
// `JSONSerialization` (como Recintos) para que un campo que falte o llegue como texto no tire la pantalla entera.

// MARK: Lectura de JSON suelto

enum NegJSON {
    /// El cuerpo como objeto. Un cuerpo que no es un objeto JSON es un error de lectura, no una pantalla vacía.
    static func objeto(_ datos: Data) throws -> [String: Any] {
        guard let o = try JSONSerialization.jsonObject(with: datos) as? [String: Any] else {
            throw URLError(.cannotParseResponse)
        }
        return o
    }

    /// Texto sin espacios sobrantes; `nil` si falta o viene vacío.
    static func texto(_ v: Any?) -> String? {
        guard let s = v as? String else { return nil }
        let limpio = s.trimmingCharacters(in: .whitespacesAndNewlines)
        return limpio.isEmpty ? nil : limpio
    }

    /// Dinero: el API manda decimales como texto («1234.50») o como número. Falta = 0.
    static func dinero(_ v: Any?) -> Double { MapaJSON.numero(v) ?? 0 }

    static func dineroOpc(_ v: Any?) -> Double? { MapaJSON.numero(v) }

    static func entero(_ v: Any?) -> Int { MapaJSON.entero(v) ?? 0 }

    static func lista(_ v: Any?) -> [[String: Any]] {
        guard let arreglo = v as? [Any] else { return [] }
        var salida: [[String: Any]] = []
        for e in arreglo {
            if let o = e as? [String: Any] { salida.append(o) }
        }
        return salida
    }
}

// MARK: Consulta y periodo

enum NegConsulta {
    /// Los filtros comunes de las rutas de `metrics`: rango, organización (solo la plataforma) y evento. Solo va lo que trae valor.
    static func reporte(
        desde: String? = nil, hasta: String? = nil, organizacionId: String? = nil, eventoId: String? = nil
    ) -> [String: String?] {
        var q: [String: String?] = [:]
        if let d = desde, !d.isEmpty { q["from"] = d }
        if let h = hasta, !h.isEmpty { q["to"] = h }
        if let o = organizacionId, !o.isEmpty { q["organizationId"] = o }
        if let e = eventoId, !e.isEmpty { q["eventId"] = e }
        return q
    }
}

enum NegPeriodoLogica {
    /// El rango en ISO UTC: desde las 00:00 de México del primer día hasta ahora.
    static func rango(_ periodo: AdminPeriodo, ahora: Date) -> (desde: String, hasta: String) {
        (Formato.iso(periodo.desde(ahora: ahora)), Formato.iso(ahora))
    }

    /// Los días «yyyy-MM-dd» del periodo, del más viejo al de hoy (México): la base de la gráfica sin huecos.
    static func dias(_ periodo: AdminPeriodo, ahora: Date) -> [String] {
        let calendario = Formato.calendarioMx
        var dia = Formato.inicioDelDiaMx(ahora, diasAtras: periodo.dias - 1)
        var salida: [String] = []
        while dia <= ahora && salida.count < 400 {
            salida.append(Formato.fechaIsoDelDiaMx(dia))
            guard let siguiente = calendario.date(byAdding: .day, value: 1, to: dia) else { break }
            dia = siguiente
        }
        return salida
    }

    private static let mesesCortos: [String] = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"]

    /// «2026-12-07» a «7 dic»; lo que no es una fecha se devuelve igual.
    static func etiquetaDeDia(_ iso: String) -> String {
        let partes: [String] = String(iso.prefix(10)).split(separator: "-").map { (s: Substring) -> String in String(s) }
        guard partes.count == 3, let mes = Int(partes[1]), let dia = Int(partes[2]), (1...12).contains(mes) else { return iso }
        return "\(dia) \(mesesCortos[mes - 1])"
    }

    /// Pone en cero los días sin ventas: el API solo manda los días con movimiento y la gráfica necesita todos.
    static func rellenar(_ puntos: [NegPuntoDia], dias: [String]) -> [NegPuntoDia] {
        if dias.isEmpty { return puntos }
        var porDia: [String: NegPuntoDia] = [:]
        for p in puntos {
            let clave: String = String(p.dia.prefix(10))
            if let previo = porDia[clave] {
                porDia[clave] = NegPuntoDia(dia: clave, valor: previo.valor + p.valor, boletos: previo.boletos + p.boletos)
            } else {
                porDia[clave] = NegPuntoDia(dia: clave, valor: p.valor, boletos: p.boletos)
            }
        }
        return dias.map { (d: String) -> NegPuntoDia in porDia[d] ?? NegPuntoDia(dia: d, valor: 0, boletos: 0) }
    }

    /// Para nombrar los archivos que se comparten: «reportes-30-dias-2026-12-20.csv».
    static func nombreDeArchivo(prefijo: String, periodo: AdminPeriodo, ahora: Date) -> String {
        let sufijo: String = periodo.titulo.lowercased()
            .replacingOccurrences(of: " ", with: "-")
            .replacingOccurrences(of: "í", with: "i")
        return "\(prefijo)-\(sufijo)-\(Formato.fechaIsoDelDiaMx(ahora)).csv"
    }
}

// MARK: Ventas por día

struct NegPuntoDia: Equatable {
    /// «yyyy-MM-dd».
    let dia: String
    let valor: Double
    let boletos: Int
}

/// Los puntos de ingresos por día de `metrics/executive` (la serie `revenue`, con buckets de día).
enum NegSerieLogica {
    static func porDia(_ serie: AdminSerie?) -> [NegPuntoDia] {
        guard let serie else { return [] }
        var salida: [NegPuntoDia] = []
        for p in serie.puntos {
            salida.append(NegPuntoDia(dia: String(p.bucket.prefix(10)), valor: p.valor, boletos: 0))
        }
        return salida
    }
}

// MARK: Reparto (por canal, método o zona)

/// Una fila de un reparto: cuánto y qué parte del total.
struct NegFilaReparto: Equatable, Identifiable {
    let clave: String
    let etiqueta: String
    let valor: Double
    /// 0 a 100.
    let porcentaje: Double
    let ordenes: Int
    let boletos: Int

    var id: String { clave }
}

enum NegReparto {
    /// Lee filas `{ key, label, <valorClave>, percentOfTotal?, orders?, tickets? }`, de mayor a menor valor.
    static func filas(
        _ v: Any?, valorClave: String, etiqueta: (String, String?) -> String
    ) -> [NegFilaReparto] {
        let crudas: [[String: Any]] = NegJSON.lista(v)
        var suma: Double = 0
        for r in crudas { suma += max(0, NegJSON.dinero(r[valorClave])) }
        var salida: [NegFilaReparto] = []
        for r in crudas {
            let clave: String = MapaJSON.texto(r["key"])
            let valor: Double = NegJSON.dinero(r[valorClave])
            let porcentaje: Double
            if let p = MapaJSON.numero(r["percentOfTotal"]) {
                porcentaje = p
            } else {
                porcentaje = suma > 0 ? valor / suma * 100 : 0
            }
            salida.append(NegFilaReparto(
                clave: clave, etiqueta: etiqueta(clave, NegJSON.texto(r["label"])), valor: valor, porcentaje: porcentaje,
                ordenes: NegJSON.entero(r["orders"]), boletos: NegJSON.entero(r["tickets"])))
        }
        salida.sort { (a: NegFilaReparto, b: NegFilaReparto) -> Bool in a.valor > b.valor }
        return salida
    }
}

// MARK: Analítica de un evento

struct NegEmbudo: Equatable {
    let visitas: Int
    let apartados: Int
    let ordenes: Int
    let pagadas: Int
}

struct NegAnalitica: Equatable {
    let titulo: String
    let porDia: [NegPuntoDia]
    let embudo: NegEmbudo
    let porCanal: [NegFilaReparto]
    let porMetodo: [NegFilaReparto]
    let porZona: [NegFilaReparto]
    let metaBoletos: Int?
    let metaIngresos: Double?
    let boletos: Int
    let ingresos: Double
    /// 0 a 100 (o más: pasó la meta).
    let avanceBoletos: Double
    let avanceIngresos: Double

    var hayVentas: Bool { ingresos > 0 || embudo.pagadas > 0 }

    /// `GET metrics/events/:id/analytics`.
    static func leer(_ datos: Data) throws -> NegAnalitica {
        let o: [String: Any] = try NegJSON.objeto(datos)
        let serie = o["series"] as? [String: Any]
        var dias: [NegPuntoDia] = []
        for d in NegJSON.lista(serie?["day"]) {
            dias.append(NegPuntoDia(
                dia: String(MapaJSON.texto(d["bucket"]).prefix(10)), valor: NegJSON.dinero(d["revenue"]), boletos: NegJSON.entero(d["tickets"])))
        }
        let f = o["funnel"] as? [String: Any]
        let g = o["goal"] as? [String: Any]
        let embudo = NegEmbudo(
            visitas: NegJSON.entero(f?["visits"]), apartados: NegJSON.entero(f?["holds"]),
            ordenes: NegJSON.entero(f?["orders"]), pagadas: NegJSON.entero(f?["paid"]))
        let metaBoletos: Int? = MapaJSON.entero(g?["ticketsTarget"]).flatMap { (n: Int) -> Int? in n > 0 ? n : nil }
        let metaIngresos: Double? = MapaJSON.numero(g?["revenueTarget"]).flatMap { (n: Double) -> Double? in n > 0 ? n : nil }
        return NegAnalitica(
            titulo: MapaJSON.texto(o["title"]),
            porDia: dias,
            embudo: embudo,
            porCanal: NegReparto.filas(o["byChannel"], valorClave: "revenue") { (clave: String, _: String?) -> String in AdminEtiquetas.canal(clave) },
            porMetodo: NegReparto.filas(o["byPaymentMethod"], valorClave: "revenue") { (clave: String, etiqueta: String?) -> String in
                let propia: String = AdminEtiquetas.metodoPago(clave)
                return propia.isEmpty ? (etiqueta ?? clave) : propia
            },
            porZona: NegReparto.filas(o["byZone"], valorClave: "revenue") { (clave: String, etiqueta: String?) -> String in etiqueta ?? clave },
            metaBoletos: metaBoletos,
            metaIngresos: metaIngresos,
            boletos: NegJSON.entero(g?["ticketsSold"]),
            ingresos: NegJSON.dinero(g?["revenue"]),
            avanceBoletos: NegJSON.dinero(g?["ticketsProgress"]),
            avanceIngresos: NegJSON.dinero(g?["revenueProgress"]))
    }
}

// MARK: Ocupación por zona (inventario)

struct NegOcupacionZona: Equatable, Identifiable {
    let eventoId: String
    let zona: String
    let total: Int
    let vendidos: Int
    let apartados: Int
    let disponibles: Int

    var id: String { eventoId + "|" + zona }

    /// 0 a 100: lo vendido sobre el cupo; un cupo en cero no dice nada.
    var ocupacion: Double { total > 0 ? Double(vendidos) * 100 / Double(total) : 0 }

    /// `GET metrics/inventory`: las zonas, con su cupo, lo vendido y lo apartado (de un evento si se manda `eventoId`).
    static func leer(_ datos: Data, eventoId: String?) throws -> [NegOcupacionZona] {
        let o: [String: Any] = try NegJSON.objeto(datos)
        var salida: [NegOcupacionZona] = []
        for z in NegJSON.lista(o["byZone"]) {
            let evento: String = MapaJSON.texto(z["eventId"])
            if let eventoId, evento != eventoId { continue }
            let nombre: String = NegJSON.texto(z["tierName"]) ?? MapaJSON.texto(z["zone"])
            salida.append(NegOcupacionZona(
                eventoId: evento, zona: nombre, total: NegJSON.entero(z["totalQuantity"]), vendidos: NegJSON.entero(z["soldQuantity"]),
                apartados: NegJSON.entero(z["holdQuantity"]), disponibles: NegJSON.entero(z["remainingQuantity"])))
        }
        return salida
    }
}

// MARK: Cupones

struct NegCupon: Equatable, Identifiable {
    let codigo: String
    let nombre: String
    let usos: Int
    let limite: Int?
    let ordenes: Int
    let ingresos: Double
    let descuento: Double

    var id: String { codigo + "|" + nombre }

    /// `GET metrics/campaigns`: lo que dejó cada cupón en el periodo (órdenes, ingreso y descuento dado).
    static func leer(_ datos: Data) throws -> [NegCupon] {
        let o: [String: Any] = try NegJSON.objeto(datos)
        var salida: [NegCupon] = []
        for c in NegJSON.lista(o["promotions"]) {
            let limite: Int? = MapaJSON.entero(c["usageLimit"]).flatMap { (n: Int) -> Int? in n > 0 ? n : nil }
            salida.append(NegCupon(
                codigo: MapaJSON.texto(c["code"]), nombre: MapaJSON.texto(c["name"]), usos: NegJSON.entero(c["usageCount"]), limite: limite,
                ordenes: NegJSON.entero(c["ordersAttributed"]), ingresos: NegJSON.dinero(c["revenueAttributed"]),
                descuento: NegJSON.dinero(c["discountGiven"])))
        }
        salida.sort { (a: NegCupon, b: NegCupon) -> Bool in a.ingresos > b.ingresos }
        return salida
    }
}

// MARK: Organizaciones (solo plataforma)

struct NegOrganizacion: Equatable, Identifiable {
    let id: String
    let nombre: String
    let eventos: Int

    /// `GET platform/super/overview`: las organizaciones que la plataforma puede mirar.
    static func leer(_ datos: Data) throws -> [NegOrganizacion] {
        let o: [String: Any] = try NegJSON.objeto(datos)
        var salida: [NegOrganizacion] = []
        for e in NegJSON.lista(o["organizations"]) {
            guard let id = NegJSON.texto(e["id"]) else { continue }
            salida.append(NegOrganizacion(id: id, nombre: NegJSON.texto(e["name"]) ?? id, eventos: NegJSON.entero(e["events"])))
        }
        salida.sort { (a: NegOrganizacion, b: NegOrganizacion) -> Bool in
            a.nombre.localizedCaseInsensitiveCompare(b.nombre) == .orderedAscending
        }
        return salida
    }
}

// MARK: Liquidaciones (solo lectura)

struct NegResumenLiquidaciones: Equatable {
    let ventasBrutas: Double
    let reembolsos: Double
    let comision: Double
    let netoAPagar: Double
    let pagosPendientes: Double
    let pagosCompletados: Double
}

struct NegLiquidacionEvento: Equatable, Identifiable {
    let eventoId: String
    let titulo: String
    let vendido: Double
    let comisiones: Double
    let reembolsos: Double
    let neto: Double

    var id: String { eventoId }
}

struct NegPagoLiquidacion: Equatable, Identifiable {
    let id: String
    let estado: String
    let desde: String?
    let hasta: String?
    let bruto: Double
    let comision: Double
    let neto: Double
    let referencia: String?
    let procesado: String?
}

struct NegLiquidaciones: Equatable {
    let resumen: NegResumenLiquidaciones
    let porEvento: [NegLiquidacionEvento]
    let pagos: [NegPagoLiquidacion]

    var vacia: Bool { resumen.ventasBrutas <= 0 && porEvento.isEmpty && pagos.isEmpty }

    static func etiquetaDeEstadoDePago(_ estado: String?) -> String {
        switch (estado ?? "").uppercased() {
        case "PENDING": return "Pendiente"
        case "PROCESSING": return "En proceso"
        case "COMPLETED": return "Pagada"
        case "FAILED": return "Fallida"
        case "CANCELLED": return "Cancelada"
        default:
            let limpio: String = (estado ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            return limpio.isEmpty ? "Sin estado" : limpio
        }
    }

    /// `GET metrics/settlements`: resumen del periodo, lo que deja cada evento y las liquidaciones del rango.
    static func leer(_ datos: Data) throws -> NegLiquidaciones {
        let o: [String: Any] = try NegJSON.objeto(datos)
        let s = o["summary"] as? [String: Any]
        let resumen = NegResumenLiquidaciones(
            ventasBrutas: NegJSON.dinero(s?["grossRevenue"]), reembolsos: NegJSON.dinero(s?["refunds"]),
            comision: NegJSON.dinero(s?["commission"]), netoAPagar: NegJSON.dinero(s?["netPayable"]),
            pagosPendientes: NegJSON.dinero(s?["pendingPayouts"]), pagosCompletados: NegJSON.dinero(s?["completedPayouts"]))
        var eventos: [NegLiquidacionEvento] = []
        for e in NegJSON.lista(o["byEvent"]) {
            let m = e["meta"] as? [String: Any]
            eventos.append(NegLiquidacionEvento(
                eventoId: MapaJSON.texto(e["key"]), titulo: MapaJSON.texto(e["label"]),
                vendido: MapaJSON.numero(m?["sold"]) ?? NegJSON.dinero(e["value"]),
                comisiones: NegJSON.dinero(m?["commissions"]), reembolsos: NegJSON.dinero(m?["refunds"]),
                neto: MapaJSON.numero(m?["net"]) ?? NegJSON.dinero(e["value"])))
        }
        eventos.sort { (a: NegLiquidacionEvento, b: NegLiquidacionEvento) -> Bool in a.vendido > b.vendido }
        var pagos: [NegPagoLiquidacion] = []
        for p in NegJSON.lista(o["payouts"]) {
            pagos.append(NegPagoLiquidacion(
                id: MapaJSON.texto(p["id"]), estado: MapaJSON.texto(p["status"]), desde: NegJSON.texto(p["periodStart"]),
                hasta: NegJSON.texto(p["periodEnd"]), bruto: NegJSON.dinero(p["grossRevenue"]), comision: NegJSON.dinero(p["commission"]),
                neto: NegJSON.dinero(p["netAmount"]), referencia: NegJSON.texto(p["referenceId"]), procesado: NegJSON.texto(p["processedAt"])))
        }
        return NegLiquidaciones(resumen: resumen, porEvento: eventos, pagos: pagos)
    }
}

// MARK: Conciliación (solo lectura)

/// El cuadre de una moneda: lo esperado por las órdenes contra lo que la pasarela dice haber cobrado.
struct NegCuadreMoneda: Equatable, Identifiable {
    let moneda: String
    let ordenes: Int
    let esperado: Double
    let liquidado: Double
    let reembolsado: Double
    let reembolsosPendientes: Double
    let diferencia: Double
    let neto: Double
    let sinPago: Int
    let descuadradas: Int
    let cuadra: Bool

    var id: String { moneda }
}

struct NegDescuadre: Equatable, Identifiable {
    let ordenId: String
    let folio: String
    let estado: String
    let motivo: String
    let esperado: Double?
    let liquidado: Double?
    let diferencia: Double?
    let moneda: String

    var id: String { ordenId.isEmpty ? folio : ordenId }
}

/// Una de las comprobaciones de `admin/reconciliation`: «Órdenes completadas sin pago», etc. `estado`: ok, warn o error.
struct NegRevisionConciliacion: Equatable, Identifiable {
    let id: String
    let etiqueta: String
    let descripcion: String
    let estado: String
    let cantidad: Int
}

struct NegConciliacion: Equatable {
    let monedas: [NegCuadreMoneda]
    let descuadres: [NegDescuadre]
    let ordenesRevisadas: Int
    let incompleta: Bool
    let nota: String?
    var revisiones: [NegRevisionConciliacion] = []

    var cuadra: Bool {
        for m in monedas where !m.cuadra { return false }
        return descuadres.isEmpty
    }

    /// `GET payments/reconciliation`.
    static func leer(_ datos: Data) throws -> NegConciliacion {
        let o: [String: Any] = try NegJSON.objeto(datos)
        var monedas: [NegCuadreMoneda] = []
        for m in NegJSON.lista(o["byCurrency"]) {
            let moneda: String = NegJSON.texto(m["currency"]) ?? "MXN"
            monedas.append(NegCuadreMoneda(
                moneda: moneda, ordenes: NegJSON.entero(m["orders"]), esperado: NegJSON.dinero(m["expected"]),
                liquidado: NegJSON.dinero(m["settled"]), reembolsado: NegJSON.dinero(m["refunded"]),
                reembolsosPendientes: NegJSON.dinero(m["pendingRefunds"]), diferencia: NegJSON.dinero(m["difference"]),
                neto: NegJSON.dinero(m["net"]), sinPago: NegJSON.entero(m["ordersWithoutPayment"]),
                descuadradas: NegJSON.entero(m["mismatchedOrders"]), cuadra: MapaJSON.booleano(m["balanced"])))
        }
        var descuadres: [NegDescuadre] = []
        for d in NegJSON.lista(o["mismatches"]) {
            descuadres.append(NegDescuadre(
                ordenId: MapaJSON.texto(d["orderId"]), folio: MapaJSON.texto(d["publicId"]), estado: MapaJSON.texto(d["status"]),
                motivo: MapaJSON.texto(d["reason"]), esperado: NegJSON.dineroOpc(d["expected"]), liquidado: NegJSON.dineroOpc(d["settled"]),
                diferencia: NegJSON.dineroOpc(d["difference"]), moneda: NegJSON.texto(d["expectedCurrency"]) ?? "MXN"))
        }
        let incompleta: Bool = MapaJSON.booleano(o["truncated"]) || MapaJSON.booleano(o["mismatchesTruncated"])
        return NegConciliacion(
            monedas: monedas, descuadres: descuadres, ordenesRevisadas: NegJSON.entero(o["ordersScanned"]),
            incompleta: incompleta, nota: NegJSON.texto(o["note"]))
    }

    /// `GET admin/reconciliation`: las comprobaciones automáticas (órdenes sin pago, boletos sin orden…).
    static func leerRevisiones(_ datos: Data) throws -> [NegRevisionConciliacion] {
        let o: [String: Any] = try NegJSON.objeto(datos)
        var salida: [NegRevisionConciliacion] = []
        for c in NegJSON.lista(o["checks"]) {
            salida.append(NegRevisionConciliacion(
                id: MapaJSON.texto(c["id"]), etiqueta: MapaJSON.texto(c["label"]), descripcion: MapaJSON.texto(c["description"]),
                estado: MapaJSON.texto(c["status"]), cantidad: NegJSON.entero(c["count"])))
        }
        return salida
    }
}

// MARK: CSV para compartir

enum NegCSV {
    /// Una celda: comillas si lleva coma, comilla o salto de línea; y un apóstrofo delante si empieza con `=`, `+`, `-`, `@`
    /// (Excel la leería como fórmula: un título de evento con «=…» no debe ejecutarse al abrir el archivo).
    static func celda(_ valor: String) -> String {
        var seguro: String = valor
        if let primero = valor.unicodeScalars.first, "=+-@\t\r".unicodeScalars.contains(primero), Double(valor) == nil {
            seguro = "'" + valor
        }
        let necesitaComillas: Bool = seguro.contains(",") || seguro.contains("\"") || seguro.contains("\n") || seguro.contains("\r")
        if necesitaComillas { return "\"" + seguro.replacingOccurrences(of: "\"", with: "\"\"") + "\"" }
        return seguro
    }

    private static func texto(_ c: Any?) -> String {
        guard let c else { return "" }
        if let d = c as? Double {
            if d == d.rounded() && abs(d) < 1e12 { return String(Int64(d)) }
            return String(format: "%.2f", d)
        }
        if let i = c as? Int { return String(i) }
        return celda(String(describing: c))
    }

    static func fila(_ celdas: [Any?]) -> String {
        celdas.map { (c: Any?) -> String in texto(c) }.joined(separator: ",")
    }

    private static func pct(_ v: Double) -> String { String(format: "%.1f", v) }

    /// El reporte de ventas en CSV: cifras, ventas por día, por canal, ocupación por evento y cupones. Para Excel y para WhatsApp.
    static func reporteDeVentas(
        periodo: AdminPeriodo, organizacion: String?, resumen: AdminResumen, dias: [NegPuntoDia],
        eventos: [AdminRitmoEvento], cupones: [NegCupon]
    ) -> String {
        var l: [String] = []
        l.append(fila(["seccion", "clave", "etiqueta", "valor", "anterior", "variacion_pct"]))
        l.append(fila(["periodo", periodo.rawValue, periodo.titulo, nil, nil, nil]))
        if let org = organizacion, !org.isEmpty { l.append(fila(["organizacion", "", org, nil, nil, nil])) }
        var kpis: [AdminKpi] = [resumen.ingresosBrutos]
        if let n = resumen.ingresosNetos { kpis.append(n) }
        kpis.append(resumen.boletos)
        kpis.append(resumen.ordenes)
        if let p = resumen.ticketPromedio { kpis.append(p) }
        if let c = resumen.pagosAprobados { kpis.append(c) }
        for k in kpis {
            l.append(fila(["cifra", k.clave, k.etiqueta, k.valor, k.anterior, k.deltaPorcentaje]))
        }
        for d in dias { l.append(fila(["dia", d.dia, NegPeriodoLogica.etiquetaDeDia(d.dia), d.valor, nil, nil])) }
        for c in resumen.canales { l.append(fila(["canal", c.clave, c.etiqueta, c.valor, nil, pct(c.porcentaje)])) }
        for e in eventos { l.append(fila(["evento", e.id, e.titulo, e.ingresos, e.vendidos, pct(e.ocupacion)])) }
        for c in cupones { l.append(fila(["cupon", c.codigo, c.nombre, c.ingresos, c.ordenes, c.descuento])) }
        return l.joined(separator: "\n") + "\n"
    }

    /// El CSV de la analítica de un evento hecho en el teléfono (el del servidor es `analytics.csv`; este sirve sin señal).
    static func analiticaLocal(_ a: NegAnalitica) -> String {
        var l: [String] = []
        l.append(fila(["seccion", "clave", "etiqueta", "ordenes", "boletos", "ingresos"]))
        l.append(fila(["embudo", "visitas", "Visitas a la ficha", nil, nil, a.embudo.visitas]))
        l.append(fila(["embudo", "apartados", "Apartados", nil, nil, a.embudo.apartados]))
        l.append(fila(["embudo", "ordenes", "Órdenes", nil, nil, a.embudo.ordenes]))
        l.append(fila(["embudo", "pagadas", "Pagadas", nil, nil, a.embudo.pagadas]))
        for c in a.porCanal { l.append(fila(["canal", c.clave, c.etiqueta, c.ordenes, c.boletos, c.valor])) }
        for c in a.porMetodo { l.append(fila(["pago", c.clave, c.etiqueta, c.ordenes, c.boletos, c.valor])) }
        for c in a.porZona { l.append(fila(["zona", c.clave, c.etiqueta, c.ordenes, c.boletos, c.valor])) }
        for d in a.porDia { l.append(fila(["dia", d.dia, NegPeriodoLogica.etiquetaDeDia(d.dia), nil, d.boletos, d.valor])) }
        return l.joined(separator: "\n") + "\n"
    }

    static func liquidaciones(_ liq: NegLiquidaciones, periodo: AdminPeriodo, organizacion: String?) -> String {
        let r = liq.resumen
        var f: [String] = [fila(["seccion", "clave", "etiqueta", "vendido", "comisiones", "reembolsos", "neto"])]
        f.append(fila(["periodo", periodo.rawValue, periodo.titulo, nil, nil, nil, nil]))
        if let org = organizacion, !org.isEmpty { f.append(fila(["organizacion", "", org, nil, nil, nil, nil])) }
        f.append(fila(["resumen", "total", "Total del periodo", r.ventasBrutas, r.comision, r.reembolsos, r.netoAPagar]))
        f.append(fila(["resumen", "pendientes", "Pagos pendientes", nil, nil, nil, r.pagosPendientes]))
        f.append(fila(["resumen", "pagados", "Pagos completados", nil, nil, nil, r.pagosCompletados]))
        for e in liq.porEvento { f.append(fila(["evento", e.eventoId, e.titulo, e.vendido, e.comisiones, e.reembolsos, e.neto])) }
        for p in liq.pagos {
            let nombre: String = "\(NegLiquidaciones.etiquetaDeEstadoDePago(p.estado)) \(String((p.desde ?? "").prefix(10))) a \(String((p.hasta ?? "").prefix(10)))"
            f.append(fila(["liquidacion", p.id, nombre, p.bruto, p.comision, nil, p.neto]))
        }
        return f.joined(separator: "\n") + "\n"
    }

    static func conciliacion(_ c: NegConciliacion, periodo: AdminPeriodo, organizacion: String?) -> String {
        var f: [String] = [fila(["seccion", "clave", "etiqueta", "ordenes", "esperado", "liquidado", "reembolsado", "diferencia"])]
        f.append(fila(["periodo", periodo.rawValue, periodo.titulo, nil, nil, nil, nil, nil]))
        if let org = organizacion, !org.isEmpty { f.append(fila(["organizacion", "", org, nil, nil, nil, nil, nil])) }
        for m in c.monedas {
            f.append(fila(["moneda", m.moneda, m.cuadra ? "Cuadra" : "No cuadra", m.ordenes, m.esperado, m.liquidado, m.reembolsado, m.diferencia]))
        }
        for d in c.descuadres { f.append(fila(["descuadre", d.folio, d.motivo, nil, d.esperado, d.liquidado, nil, d.diferencia])) }
        for r in c.revisiones { f.append(fila(["revision", r.id, "\(r.etiqueta): \(r.estado)", r.cantidad, nil, nil, nil, nil])) }
        return f.joined(separator: "\n") + "\n"
    }
}
