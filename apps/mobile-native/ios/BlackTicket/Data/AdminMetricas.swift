import Foundation

// Pestaña «Hoy» del admin. Cada forma de respuesta se leyó del servicio real:
//  - GET metrics/executive           -> metrics.service.ts `executive()` (L75-217) y metrics.helpers.ts `buildKpi`
//  - GET metrics/events/sales-pace   -> metrics.service.ts `salesPace()` (L219-289)
// Los importes llegan en PESOS (columnas Decimal(12,2) de Prisma), no en centavos.

// MARK: Periodo

/// Los tres periodos del selector. El API compara contra el periodo anterior de la misma duración.
enum AdminPeriodo: String, CaseIterable, Identifiable, Equatable {
    case hoy
    case sieteDias
    case treintaDias

    var id: String { rawValue }

    var titulo: String {
        switch self {
        case .hoy: return "Hoy"
        case .sieteDias: return "7 días"
        case .treintaDias: return "30 días"
        }
    }

    /// Días que cubre, contando hoy.
    var dias: Int {
        switch self {
        case .hoy: return 1
        case .sieteDias: return 7
        case .treintaDias: return 30
        }
    }

    /// Título de la tarjeta grande.
    var tituloVendido: String {
        switch self {
        case .hoy: return "Vendido hoy"
        case .sieteDias: return "Vendido en 7 días"
        case .treintaDias: return "Vendido en 30 días"
        }
    }

    /// Con qué se compara. «Hoy» se compara con ayer A ESTA MISMA HORA (la app pide ese corte aparte: la
    /// comparación del servidor es contra el día completo y a media jornada siempre sale negativa).
    var comparacion: String {
        switch self {
        case .hoy: return "vs. ayer a esta hora"
        case .sieteDias: return "vs. los 7 días anteriores"
        case .treintaDias: return "vs. los 30 días anteriores"
        }
    }

    /// Primer instante del periodo: las 00:00 de México del primer día.
    func desde(ahora: Date) -> Date {
        var calendario = Calendar(identifier: .gregorian)
        calendario.timeZone = Formato.zona
        let inicioDeHoy = calendario.startOfDay(for: ahora)
        return calendario.date(byAdding: .day, value: -(dias - 1), to: inicioDeHoy) ?? inicioDeHoy
    }
}

// MARK: Indicadores (KPI)

enum AdminUnidad: Equatable {
    case mxn
    case conteo
    case porcentaje
    case razon

    init(servidor: String?) {
        switch (servidor ?? "").lowercased() {
        case "mxn": self = .mxn
        case "percent": self = .porcentaje
        case "ratio": self = .razon
        default: self = .conteo
        }
    }
}

/// Hacia dónde fue un indicador contra el periodo anterior.
enum AdminTendencia: Equatable {
    case sube
    case baja
    case igual
    /// El periodo anterior valió 0: el API manda `deltaPercent: null`.
    case sinReferencia
}

/// Un indicador de `metrics/executive`: `{ key, label, value, previousValue, delta, deltaPercent, unit }`.
struct AdminKpi: Equatable {
    let clave: String
    let etiqueta: String
    let valor: Double
    let anterior: Double?
    let delta: Double?
    /// Cambio en % contra el periodo anterior. `nil` cuando el anterior fue 0.
    let deltaPorcentaje: Double?
    let unidad: AdminUnidad
}

extension AdminKpi: Decodable {
    private enum CodingKeys: String, CodingKey {
        case key, label, value, previousValue, delta, deltaPercent, unit
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        let valor = c.numero(.value) ?? 0
        let anterior = c.numero(.previousValue)
        self.clave = c.texto(.key) ?? ""
        self.etiqueta = c.texto(.label) ?? ""
        self.valor = valor
        self.anterior = anterior
        self.delta = c.numero(.delta) ?? anterior.map { valor - $0 }
        if let enviado = c.numero(.deltaPercent) {
            self.deltaPorcentaje = enviado
        } else if let anterior, anterior != 0 {
            self.deltaPorcentaje = (valor - anterior) / abs(anterior) * 100
        } else {
            self.deltaPorcentaje = nil
        }
        self.unidad = AdminUnidad(servidor: c.texto(.unit))
    }
}

extension AdminKpi {
    var tendencia: AdminTendencia {
        guard let p = deltaPorcentaje else { return .sinReferencia }
        if abs(p) < 0.05 { return .igual }
        return p > 0 ? .sube : .baja
    }

    /// Verde si subió, rojo si bajó, neutro si no hay con qué comparar. (Todos los indicadores de
    /// esta pantalla son «más es mejor».)
    var tono: AdminTono {
        switch tendencia {
        case .sube: return .exito
        case .baja: return .peligro
        case .igual, .sinReferencia: return .neutro
        }
    }

    /// «12 %» (sin signo; la flecha lo dice). `nil` si no hay con qué comparar.
    var variacionTexto: String? {
        guard let p = deltaPorcentaje else { return nil }
        if tendencia == .igual { return "Igual" }
        return AdminFormato.variacion(p)
    }

    /// El valor listo para pantalla, según su unidad.
    func valorTexto(centavos: Bool = false) -> String {
        switch unidad {
        case .mxn: return Formato.pesos(valor)
        case .conteo: return Formato.entero(valor.isFinite ? Int(valor.rounded()) : 0)
        case .porcentaje: return Formato.porcentaje(valor, decimales: 1)
        case .razon: return Formato.porcentaje(valor * 100, decimales: 1)
        }
    }

    /// El valor como entero (cuentas de boletos y órdenes).
    var enteroValor: Int { valor.isFinite ? Int(valor.rounded()) : 0 }

    /// El valor del periodo anterior listo para pantalla; `nil` si no vino.
    func anteriorTexto(centavos: Bool = false) -> String? {
        guard let anterior else { return nil }
        return AdminKpi(
            clave: clave, etiqueta: etiqueta, valor: anterior, anterior: nil, delta: nil,
            deltaPorcentaje: nil, unidad: unidad
        ).valorTexto(centavos: centavos)
    }
}

// MARK: Desglose, serie y proyección

/// Un renglón de `revenueByChannel.rows`.
struct AdminCanalIngreso: Equatable, Identifiable {
    let clave: String
    let valor: Double
    /// 0 a 100.
    let porcentaje: Double

    var id: String { clave }
    var etiqueta: String { AdminEtiquetas.canal(clave) }
}

private struct AdminFilaDesglose: Decodable {
    let clave: String
    let valor: Double
    let porcentaje: Double?

    init(from decoder: Decoder) throws {
        let c = try decoder.contenedorDinamico()
        guard let clave = c.texto("key") else {
            throw DecodingError.dataCorrupted(
                DecodingError.Context(codingPath: decoder.codingPath, debugDescription: "Renglón sin clave"))
        }
        self.clave = clave
        self.valor = c.numero("value") ?? 0
        self.porcentaje = c.numero("percentOfTotal")
    }
}

/// Un punto de la serie: `{ bucket, value }`.
struct AdminPuntoSerie: Equatable {
    /// Hora: «2026-12-12T14:00:00.000Z» (ya en hora de México aunque diga Z). Día: «2026-12-12».
    let bucket: String
    let valor: Double
}

extension AdminPuntoSerie: Decodable {
    init(from decoder: Decoder) throws {
        let c = try decoder.contenedorDinamico()
        guard let bucket = c.texto("bucket") else {
            throw DecodingError.dataCorrupted(
                DecodingError.Context(codingPath: decoder.codingPath, debugDescription: "Punto sin fecha"))
        }
        self.bucket = bucket
        self.valor = c.numero("value") ?? 0
    }
}

/// `series[]`: `{ key, label, granularity, unit, points }`.
struct AdminSerie: Equatable {
    let clave: String
    /// `hour`, `day`, `week` o `month`.
    let granularidad: String
    let puntos: [AdminPuntoSerie]
}

extension AdminSerie: Decodable {
    init(from decoder: Decoder) throws {
        let c = try decoder.contenedorDinamico()
        self.clave = c.texto("key") ?? ""
        self.granularidad = c.texto("granularity") ?? "day"
        self.puntos = c.lista("points", de: AdminPuntoSerie.self)
    }
}

/// `projection`: extrapola lo vendido al periodo completo con ritmo lineal.
struct AdminProyeccion: Equatable {
    let ingresos: Double
    let boletos: Int
    let diasTranscurridos: Int
    let diasPeriodo: Int

    /// Con `to` = ahora el servidor ve el periodo ya cumplido y la proyección sale igual a lo vendido:
    /// solo vale enseñarla cuando de verdad extrapola.
    var esExtrapolacion: Bool { diasTranscurridos < diasPeriodo }
}

extension AdminProyeccion: Decodable {
    init(from decoder: Decoder) throws {
        let c = try decoder.contenedorDinamico()
        self.ingresos = c.numero("projectedGrossRevenue") ?? 0
        self.boletos = c.entero("projectedTicketsSold") ?? 0
        self.diasTranscurridos = c.entero("daysElapsed") ?? 0
        self.diasPeriodo = c.entero("daysInPeriod") ?? 0
    }
}

/// `dateRange`: `{ from, to }`.
struct AdminRango: Equatable {
    let desde: String?
    let hasta: String?
}

extension AdminRango: Decodable {
    init(from decoder: Decoder) throws {
        let c = try decoder.contenedorDinamico()
        self.desde = c.texto("from")
        self.hasta = c.texto("to")
    }
}

// MARK: Resumen ejecutivo

/// Respuesta de `GET metrics/executive`.
struct AdminResumen: Equatable {
    let ingresosBrutos: AdminKpi
    let ingresosNetos: AdminKpi?
    let boletos: AdminKpi
    let ordenes: AdminKpi
    let ticketPromedio: AdminKpi?
    let pagosAprobados: AdminKpi?
    /// De mayor a menor ingreso.
    let canales: [AdminCanalIngreso]
    let proyeccion: AdminProyeccion?
    /// La serie de ingresos (`key == "revenue"`).
    let serie: AdminSerie?
    let rango: AdminRango?
    let generadoEn: String?

    /// No hubo ni una orden completada en el periodo.
    var sinVentas: Bool { ingresosBrutos.valor == 0 && ordenes.valor == 0 }
}

extension AdminResumen: Decodable {
    init(from decoder: Decoder) throws {
        let c = try decoder.contenedorDinamico()
        let kpis = try c.nestedContainer(keyedBy: ClaveDinamica.self, forKey: ClaveDinamica("kpis"))
        guard let bruto = kpis.objeto("grossRevenue", de: AdminKpi.self),
              let boletos = kpis.objeto("ticketsSold", de: AdminKpi.self),
              let ordenes = kpis.objeto("ordersCompleted", de: AdminKpi.self)
        else {
            throw DecodingError.dataCorrupted(
                DecodingError.Context(codingPath: decoder.codingPath, debugDescription: "Faltan indicadores de ventas"))
        }
        self.ingresosBrutos = bruto
        self.boletos = boletos
        self.ordenes = ordenes
        self.ingresosNetos = kpis.objeto("netRevenue", de: AdminKpi.self)
        self.ticketPromedio = kpis.objeto("averageTicketPrice", de: AdminKpi.self)
        self.pagosAprobados = kpis.objeto("conversionRate", de: AdminKpi.self)

        // `revenueByChannel`: { dimension, label, total, rows: [{ key, label, value, percentOfTotal }] }
        var canales: [AdminCanalIngreso] = []
        if let desglose = try? c.nestedContainer(keyedBy: ClaveDinamica.self, forKey: ClaveDinamica("revenueByChannel")) {
            let total = desglose.numero("total") ?? 0
            let filas = desglose.lista("rows", de: AdminFilaDesglose.self)
            var sumaFilas: Double = 0
            for fila in filas { sumaFilas += fila.valor }
            let suma: Double = total > 0 ? total : sumaFilas
            for fila in filas {
                let pct: Double = fila.porcentaje ?? (suma > 0 ? fila.valor / suma * 100 : 0)
                canales.append(AdminCanalIngreso(clave: fila.clave, valor: fila.valor, porcentaje: pct))
            }
            canales.sort { (a: AdminCanalIngreso, b: AdminCanalIngreso) -> Bool in a.valor > b.valor }
        }
        self.canales = canales

        self.proyeccion = c.objeto("projection", de: AdminProyeccion.self)
        let series = c.lista("series", de: AdminSerie.self)
        self.serie = series.first(where: { $0.clave == "revenue" }) ?? series.first
        self.rango = c.objeto("dateRange", de: AdminRango.self)
        self.generadoEn = c.texto("generatedAt")
    }
}

// MARK: Gráfica

/// Una barra de la mini-gráfica.
struct AdminPuntoGrafica: Identifiable, Equatable {
    let id: Int
    let etiqueta: String
    let valor: Double
    let esUltimo: Bool
}

enum AdminSerieLogica {

    /// Hora (0 a 23) de un bucket horario «2026-12-12T14:00:00.000Z». `nil` si no tiene esa forma.
    static func hora(deBucket bucket: String) -> Int? {
        guard bucket.count >= 13 else { return nil }
        let separador = bucket.index(bucket.startIndex, offsetBy: 10)
        guard bucket[separador] == "T" else { return nil }
        let inicio = bucket.index(bucket.startIndex, offsetBy: 11)
        let fin = bucket.index(bucket.startIndex, offsetBy: 13)
        guard let h = Int(bucket[inicio..<fin]), (0...23).contains(h) else { return nil }
        return h
    }

    /// «12 a. m.», «1 a. m.», «12 p. m.»…
    static func etiquetaHora(_ hora: Int) -> String {
        let h12 = hora % 12 == 0 ? 12 : hora % 12
        let sufijo = hora < 12 ? "a. m." : "p. m."
        return "\(h12) \(sufijo)"
    }

    private static func calendarioMexico() -> Calendar {
        var calendario = Calendar(identifier: .gregorian)
        calendario.timeZone = Formato.zona
        return calendario
    }

    /// Hora del día en México de un instante ISO.
    static func horaDeMexico(_ iso: String?) -> Int? {
        guard let fecha = Formato.fecha(iso) else { return nil }
        return calendarioMexico().component(.hour, from: fecha)
    }

    /// Las barras de la gráfica, sin huecos: el API solo manda los periodos que tuvieron ventas.
    /// - Por hora: de las 12 a. m. hasta la hora actual.
    /// - Por día: del primer al último día del periodo.
    static func puntos(de serie: AdminSerie?, rango: AdminRango?, generadoEn: String?) -> [AdminPuntoGrafica] {
        guard let serie else { return [] }
        switch serie.granularidad {
        case "hour": return porHora(serie, generadoEn: generadoEn)
        case "day": return porDia(serie, rango: rango)
        default: return sinRelleno(serie)
        }
    }

    private static func porHora(_ serie: AdminSerie, generadoEn: String?) -> [AdminPuntoGrafica] {
        var horas: [Int: Double] = [:]
        for punto in serie.puntos {
            if let h = hora(deBucket: punto.bucket) {
                horas[h, default: 0] += punto.valor
            }
        }
        let ultimaConVentas = horas.keys.max() ?? 0
        let horaActual = horaDeMexico(generadoEn) ?? ultimaConVentas
        let tope = min(23, max(horaActual, ultimaConVentas))
        var salida: [AdminPuntoGrafica] = []
        for h in 0...tope {
            salida.append(AdminPuntoGrafica(id: h, etiqueta: etiquetaHora(h), valor: horas[h] ?? 0, esUltimo: h == tope))
        }
        return salida
    }

    private static func porDia(_ serie: AdminSerie, rango: AdminRango?) -> [AdminPuntoGrafica] {
        var valores: [String: Double] = [:]
        for punto in serie.puntos {
            valores[String(punto.bucket.prefix(10)), default: 0] += punto.valor
        }
        guard let desde = Formato.fecha(rango?.desde), let hasta = Formato.fecha(rango?.hasta) else {
            return sinRelleno(serie)
        }
        let calendario = calendarioMexico()
        let formato = DateFormatter()
        formato.locale = Locale(identifier: "en_US_POSIX")
        formato.timeZone = Formato.zona
        formato.dateFormat = "yyyy-MM-dd"

        var claves: [String] = []
        var dia = calendario.startOfDay(for: desde)
        let ultimo = calendario.startOfDay(for: hasta)
        while dia <= ultimo && claves.count < 400 {
            claves.append(formato.string(from: dia))
            guard let siguiente = calendario.date(byAdding: .day, value: 1, to: dia) else { break }
            dia = siguiente
        }
        if claves.isEmpty { return sinRelleno(serie) }
        var salida: [AdminPuntoGrafica] = []
        for (indice, clave) in claves.enumerated() {
            salida.append(AdminPuntoGrafica(
                id: indice, etiqueta: Formato.diaMes(clave), valor: valores[clave] ?? 0,
                esUltimo: indice == claves.count - 1))
        }
        return salida
    }

    private static func sinRelleno(_ serie: AdminSerie) -> [AdminPuntoGrafica] {
        let ordenados = serie.puntos.sorted { $0.bucket < $1.bucket }
        var salida: [AdminPuntoGrafica] = []
        for (indice, punto) in ordenados.enumerated() {
            salida.append(AdminPuntoGrafica(
                id: indice, etiqueta: Formato.diaMes(punto.bucket), valor: punto.valor,
                esUltimo: indice == ordenados.count - 1))
        }
        return salida
    }
}

// MARK: Ritmo de ventas por evento

/// `riskLevel` del API: `on_track | watch | at_risk | critical`.
enum AdminNivelRiesgo: Equatable {
    case alCorriente
    case vigilar
    case enRiesgo
    case critico

    /// Manda la diferencia (los mismos cortes que el panel, `ritmoDe` de `sistema-hoy.ts`); sin ella, la palabra del servidor.
    init(servidor: String?, diferencia: Double?) {
        if let diferencia {
            self = AdminNivelRiesgo.desde(diferencia: diferencia)
            return
        }
        switch (servidor ?? "").lowercased() {
        case "watch", "at_risk": self = .vigilar
        case "critical": self = .enRiesgo
        default: self = .alCorriente
        }
    }

    /// Diferencia = ritmo real - ritmo esperado, en puntos enteros: 30 o más abajo va atrasado; de 10 a 29, hay que vigilarlo.
    static func desde(diferencia: Double) -> AdminNivelRiesgo {
        let puntos: Double = (diferencia * 100).rounded()
        if puntos <= -30 { return .enRiesgo }
        if puntos <= -10 { return .vigilar }
        return .alCorriente
    }

    var etiqueta: String {
        switch self {
        case .alCorriente: return "Va bien"
        case .vigilar: return "Vigilar"
        case .enRiesgo: return "Va abajo de su meta"
        case .critico: return "Muy abajo de su meta"
        }
    }

    var etiquetaCorta: String {
        switch self {
        case .alCorriente: return "Al corriente"
        case .vigilar: return "Vigilar"
        case .enRiesgo, .critico: return "Atrasado"
        }
    }

    var esAlerta: Bool { self == .enRiesgo || self == .critico }

    var tono: AdminTono {
        switch self {
        case .alCorriente: return .exito
        case .vigilar: return .aviso
        case .enRiesgo, .critico: return .peligro
        }
    }

    /// Ícono SF Symbols (el color solo no basta: cada nivel tiene su forma).
    var icono: String {
        switch self {
        case .alCorriente: return "checkmark.circle.fill"
        case .vigilar: return "eye.fill"
        case .enRiesgo: return "exclamationmark.triangle.fill"
        case .critico: return "exclamationmark.octagon.fill"
        }
    }
}

/// Un renglón de `events` en `metrics/events/sales-pace`.
struct AdminRitmoEvento: Equatable, Identifiable {
    let id: String
    let titulo: String
    let estado: String
    let inicia: String?
    let diasParaEvento: Int
    /// Boletos a la venta (suma de las zonas), no el aforo del recinto.
    let capacidad: Int
    let vendidos: Int
    let disponibles: Int
    /// 0 a 100.
    let ocupacion: Double
    let ingresos: Double
    /// Fracción del aforo vendida (0 a 1).
    let ritmoReal: Double
    /// Fracción que ya debería estar vendida por la fecha (0 a 1).
    let ritmoEsperado: Double
    /// `ritmoReal - ritmoEsperado`: negativo = atrasado.
    let diferencia: Double
    let riesgo: AdminNivelRiesgo

    var terminado: Bool {
        let e = estado.uppercased()
        return e == "COMPLETED" || e == "CANCELLED"
    }

    /// Sin boletos a la venta no hay ritmo que medir: no se avisa como atrasado.
    var enAlerta: Bool { riesgo.esAlerta && capacidad > 0 }

    /// Avance 0 a 1 para la barra.
    var avance: Double { min(max(ocupacion / 100, 0), 1) }
}

extension AdminRitmoEvento: Decodable {
    init(from decoder: Decoder) throws {
        let c = try decoder.contenedorDinamico()
        guard let id = c.texto("eventId") else {
            throw DecodingError.dataCorrupted(
                DecodingError.Context(codingPath: decoder.codingPath, debugDescription: "Evento sin id"))
        }
        let real = c.numero("actualPace") ?? 0
        let esperado = c.numero("expectedPace") ?? 0
        let diferencia = c.numero("paceDelta") ?? (real - esperado)
        self.id = id
        self.titulo = c.texto("title") ?? "Evento sin nombre"
        self.estado = c.texto("status") ?? ""
        self.inicia = c.texto("startsAt")
        let capacidad: Int = c.entero("totalCapacity") ?? 0
        let vendidos: Int = c.entero("ticketsSold") ?? 0
        let faltan: Int = max(0, capacidad - vendidos)
        self.diasParaEvento = c.entero("daysUntilEvent") ?? 0
        self.capacidad = capacidad
        self.vendidos = vendidos
        self.disponibles = c.entero("remainingCapacity") ?? faltan
        self.ocupacion = c.numero("occupancyPercent") ?? 0
        self.ingresos = c.numero("grossRevenue") ?? 0
        self.ritmoReal = real
        self.ritmoEsperado = esperado
        self.diferencia = diferencia
        self.riesgo = AdminNivelRiesgo(servidor: c.texto("riskLevel"), diferencia: diferencia)
    }
}

/// Respuesta de `GET metrics/events/sales-pace`: solo se usa `events` (hasta 50, por fecha).
struct AdminRitmo: Equatable {
    let eventos: [AdminRitmoEvento]
    let generadoEn: String?
}

extension AdminRitmo: Decodable {
    init(from decoder: Decoder) throws {
        let c = try decoder.contenedorDinamico()
        self.eventos = c.lista("events", de: AdminRitmoEvento.self)
        self.generadoEn = c.texto("generatedAt")
    }
}

enum AdminRitmoLogica {

    /// Los eventos que van abajo de su meta, el más grave primero: crítico antes que en riesgo y,
    /// dentro de cada uno, el que más se atrasó.
    static func eventosEnAlerta(_ lista: [AdminRitmoEvento]) -> [AdminRitmoEvento] {
        lista
            .filter { $0.enAlerta && !$0.terminado }
            .sorted { a, b in
                if (a.riesgo == .critico) != (b.riesgo == .critico) { return a.riesgo == .critico }
                return a.diferencia < b.diferencia
            }
    }

    /// Los que todavía no terminan, en el orden de fecha que manda el API.
    static func proximos(_ lista: [AdminRitmoEvento]) -> [AdminRitmoEvento] {
        lista.filter { !$0.terminado }
    }
}
