import Foundation

// Modelos de lo que responde el portal del promotor (`apps/api/src/modules/promoter-portal`).
//
// - `GET promoter/events`               -> arreglo de eventos (promoter-portal.service.ts `listEvents`, L83-108).
// - `GET promoter/events/:id/summary`   -> ventas, zonas, aforo, entradas y ventas por día (`summary`, L110-251).
//
// Dinero: el servicio manda PESOS (no centavos), redondeados a 2 decimales (`money()`, L23-26).
// Se lee con `Double` y se enseña con `Formato.moneda`.
//
// `internal` (cobrado, cargos por servicio, comisión, margen de la boletera, neto del promotor) solo lo arma el
// servicio para roles que no son PROMOTER (L234-250). La interfaz Promotor NO lo modela a propósito: ningún tipo de
// este archivo tiene un campo para él, así que aunque llegue en el JSON se descarta al decodificar y no puede
// llegar a una pantalla.

// MARK: Sede

/// Recinto de un evento (`venue`): puede venir sin ciudad o ser `null`.
struct PromotorSede: Decodable, Equatable, Hashable {
    let nombre: String?
    let ciudad: String?
    /// La zona horaria del recinto (`venue.timezone`); `nil` si el servidor no la manda.
    let zona: String?

    private enum CodingKeys: String, CodingKey {
        case name, city, timezone
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.nombre = c.texto(.name)
        self.ciudad = c.texto(.city)
        self.zona = c.texto(.timezone)
    }
}

// MARK: Lista de eventos

/// Un evento de `GET promoter/events`: `{ id, title, image, status, startsAt, venue, capacity, sold }`.
struct PromotorEvento: Decodable, Identifiable, Equatable, Hashable {
    let id: String
    let titulo: String
    let imagen: String?
    /// `DRAFT`, `SCHEDULED`, `LIVE`, `COMPLETED`, `CANCELLED` o `RESCHEDULED`.
    let estado: String
    /// Fecha ISO 8601 tal como la manda el servidor.
    let empieza: String?
    let sede: String?
    let ciudad: String?
    let capacidad: Int
    let vendidos: Int
    /// `empieza` ya convertida a fecha (se calcula una sola vez para no repetirlo al ordenar).
    let inicio: Date?
    /// La zona horaria del evento (`timezone` o la de su recinto); `nil` = Ciudad de México.
    let zona: String?

    private enum CodingKeys: String, CodingKey {
        case id, title, image, status, startsAt, venue, capacity, sold, timezone
    }

    init(
        id: String,
        titulo: String,
        imagen: String? = nil,
        estado: String = "",
        empieza: String? = nil,
        sede: String? = nil,
        ciudad: String? = nil,
        capacidad: Int = 0,
        vendidos: Int = 0,
        zona: String? = nil
    ) {
        self.id = id
        self.titulo = titulo
        self.imagen = imagen
        self.estado = estado
        self.empieza = empieza
        self.sede = sede
        self.ciudad = ciudad
        self.capacidad = max(0, capacidad)
        self.vendidos = max(0, vendidos)
        self.inicio = Formato.fecha(empieza)
        let limpia: String = (zona ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        self.zona = limpia.isEmpty ? nil : limpia
    }

    /// Un evento sin `id` no se puede abrir: lanza para que la lista lo salte.
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        guard let id = c.texto(.id) else {
            throw DecodingError.dataCorrupted(
                DecodingError.Context(codingPath: decoder.codingPath, debugDescription: "Evento sin id")
            )
        }
        let venue = c.objeto(.venue, de: PromotorSede.self)
        let titulo = c.texto(.title) ?? "Evento sin nombre"
        let capacidad = c.entero(.capacity) ?? 0
        let vendidos = c.entero(.sold) ?? 0
        self.init(
            id: id,
            titulo: titulo,
            imagen: c.texto(.image),
            estado: c.texto(.status) ?? "",
            empieza: c.texto(.startsAt),
            sede: venue?.nombre,
            ciudad: venue?.ciudad,
            capacidad: capacidad,
            vendidos: vendidos,
            zona: c.texto(.timezone) ?? venue?.zona
        )
    }

    /// «Auditorio Nacional · Puebla».
    var lugar: String { PromotorTexto.lugar(sede: sede, ciudad: ciudad) }
    var terminado: Bool { PromotorEstados.esTerminado(estado) }
    var etiquetaEstado: String { PromotorEstados.etiqueta(estado) }
    var porcentajeVendido: Int { PromotorCalculo.porcentaje(vendidos, de: capacidad) }
}

/// `GET promoter/events` es un arreglo. Un elemento dañado se salta; los demás se conservan.
struct PromotorListaEventos: Decodable {
    let eventos: [PromotorEvento]

    init(from decoder: Decoder) throws {
        var contenedor = try decoder.unkeyedContainer()
        var salida: [PromotorEvento] = []
        while !contenedor.isAtEnd {
            if let evento = try? contenedor.decode(PromotorEvento.self) {
                salida.append(evento)
            } else {
                // Avanza el cursor sin interpretar el elemento dañado.
                _ = try? contenedor.decode(PromotorIgnorado.self)
            }
        }
        self.eventos = salida
    }
}

/// Sirve para saltar un elemento de una lista sin leerlo.
private struct PromotorIgnorado: Decodable {
    init(from decoder: Decoder) throws {}
}

// MARK: Resumen de un evento

/// El bloque `event` del resumen. A diferencia de la lista, trae `slug` y no trae aforo.
struct PromotorEventoResumen: Decodable, Equatable {
    let id: String
    let titulo: String
    let slug: String?
    let imagen: String?
    let estado: String
    let empieza: String?
    let sede: String?
    let ciudad: String?

    private enum CodingKeys: String, CodingKey {
        case id, title, slug, image, status, startsAt, venue
    }

    init(
        id: String = "",
        titulo: String = "Evento",
        slug: String? = nil,
        imagen: String? = nil,
        estado: String = "",
        empieza: String? = nil,
        sede: String? = nil,
        ciudad: String? = nil
    ) {
        self.id = id
        self.titulo = titulo
        self.slug = slug
        self.imagen = imagen
        self.estado = estado
        self.empieza = empieza
        self.sede = sede
        self.ciudad = ciudad
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        let venue = c.objeto(.venue, de: PromotorSede.self)
        self.init(
            id: c.texto(.id) ?? "",
            titulo: c.texto(.title) ?? "Evento",
            slug: c.texto(.slug),
            imagen: c.texto(.image),
            estado: c.texto(.status) ?? "",
            empieza: c.texto(.startsAt),
            sede: venue?.nombre,
            ciudad: venue?.ciudad
        )
    }
}

/// `totals` del resumen. Todo es del servicio (L215-225):
/// - `ticketRevenue` (`ingresoBoletos`): subtotal de las órdenes COMPLETADAS que no son cortesía, menos descuentos.
///   Es lo que es de los boletos; NO incluye cargo por servicio ni comisión.
/// - `soldValue` (`valorVendido`): boletos vendidos por precio de lista. Incluye taquilla y ventas fuera de línea
///   que no pasan por una orden en línea; no es dinero cobrado.
/// - `checkedIn` (`adentro`): boletos ya escaneados en la puerta; `checkedInLastHour`: los de los últimos 60 min.
struct PromotorTotales: Decodable, Equatable {
    let capacidad: Int
    let vendidos: Int
    let apartados: Int
    let disponibles: Int
    let ordenes: Int
    let ingresoBoletos: Double
    let valorVendido: Double
    let adentro: Int
    let adentroUltimaHora: Int

    private enum CodingKeys: String, CodingKey {
        case capacity, sold, held, available, orders, ticketRevenue, soldValue, checkedIn, checkedInLastHour
    }

    init(
        capacidad: Int = 0,
        vendidos: Int = 0,
        apartados: Int = 0,
        disponibles: Int? = nil,
        ordenes: Int = 0,
        ingresoBoletos: Double = 0,
        valorVendido: Double = 0,
        adentro: Int = 0,
        adentroUltimaHora: Int = 0
    ) {
        self.capacidad = max(0, capacidad)
        self.vendidos = max(0, vendidos)
        self.apartados = max(0, apartados)
        // El servicio calcula `available = max(0, capacity - sold - held)`; si faltara, se calcula igual.
        self.disponibles = max(0, disponibles ?? (capacidad - vendidos - apartados))
        self.ordenes = max(0, ordenes)
        self.ingresoBoletos = ingresoBoletos
        self.valorVendido = valorVendido
        self.adentro = max(0, adentro)
        self.adentroUltimaHora = max(0, adentroUltimaHora)
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.init(
            capacidad: c.entero(.capacity) ?? 0,
            vendidos: c.entero(.sold) ?? 0,
            apartados: c.entero(.held) ?? 0,
            disponibles: c.entero(.available),
            ordenes: c.entero(.orders) ?? 0,
            ingresoBoletos: c.numero(.ticketRevenue) ?? 0,
            valorVendido: c.numero(.soldValue) ?? 0,
            adentro: c.entero(.checkedIn) ?? 0,
            adentroUltimaHora: c.entero(.checkedInLastHour) ?? 0
        )
    }

    /// Porcentaje entero de boletos vendidos sobre el aforo (0 si no hay aforo).
    var porcentajeVendido: Int { PromotorCalculo.porcentaje(vendidos, de: capacidad) }
    var fraccionVendida: Double { PromotorCalculo.fraccion(vendidos, de: capacidad) }
    /// Porcentaje de boletos vendidos que ya pasaron por la puerta.
    var porcentajeAdentro: Int { PromotorCalculo.porcentaje(adentro, de: vendidos) }
    var fraccionAdentro: Double { PromotorCalculo.fraccion(adentro, de: vendidos) }
    /// Boletos vendidos que todavía no entran (nunca negativo).
    var porEntrar: Int { PromotorCalculo.porEntrar(vendidos: vendidos, adentro: adentro) }
}

/// Una zona (oferta) del resumen: `{ offerId, name, price, capacity, sold, held, available, revenue, soldValue }`.
struct PromotorZona: Decodable, Identifiable, Equatable {
    let id: String
    let nombre: String
    let precio: Double
    let capacidad: Int
    let vendidos: Int
    let apartados: Int
    let disponibles: Int
    /// `revenue`: subtotal de las órdenes pagadas de esta zona.
    let ingreso: Double
    /// `soldValue`: vendidos por precio de lista.
    let valorVendido: Double

    private enum CodingKeys: String, CodingKey {
        case offerId, name, price, capacity, sold, held, available, revenue, soldValue
    }

    init(
        id: String,
        nombre: String,
        precio: Double = 0,
        capacidad: Int = 0,
        vendidos: Int = 0,
        apartados: Int = 0,
        disponibles: Int? = nil,
        ingreso: Double = 0,
        valorVendido: Double = 0
    ) {
        self.id = id
        self.nombre = nombre
        self.precio = max(0, precio)
        self.capacidad = max(0, capacidad)
        self.vendidos = max(0, vendidos)
        self.apartados = max(0, apartados)
        self.disponibles = max(0, disponibles ?? (capacidad - vendidos - apartados))
        self.ingreso = ingreso
        self.valorVendido = valorVendido
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        let nombre = c.texto(.name) ?? "Zona sin nombre"
        self.init(
            id: c.texto(.offerId) ?? "zona-\(nombre)",
            nombre: nombre,
            precio: c.numero(.price) ?? 0,
            capacidad: c.entero(.capacity) ?? 0,
            vendidos: c.entero(.sold) ?? 0,
            apartados: c.entero(.held) ?? 0,
            disponibles: c.entero(.available),
            ingreso: c.numero(.revenue) ?? 0,
            valorVendido: c.numero(.soldValue) ?? 0
        )
    }

    var fraccionVendida: Double { PromotorCalculo.fraccion(vendidos, de: capacidad) }
    var porcentajeVendido: Int { PromotorCalculo.porcentaje(vendidos, de: capacidad) }
}

/// Ventas de un día de México: `{ day: "2026-12-12", orders, tickets, revenue }`.
/// `revenue` es la suma de los subtotales de las partidas (antes de descuentos de la orden).
struct PromotorDia: Decodable, Identifiable, Equatable {
    /// «yyyy-MM-dd», ya en día de México.
    let dia: String
    let ordenes: Int
    let boletos: Int
    let ingreso: Double

    var id: String { dia }

    private enum CodingKeys: String, CodingKey {
        case day, orders, tickets, revenue
    }

    init(dia: String, ordenes: Int = 0, boletos: Int = 0, ingreso: Double = 0) {
        self.dia = dia
        self.ordenes = max(0, ordenes)
        self.boletos = max(0, boletos)
        self.ingreso = ingreso
    }

    /// Un día sin fecha no se puede poner en la gráfica: lanza para que la lista lo salte.
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        guard let dia = c.texto(.day) else {
            throw DecodingError.dataCorrupted(
                DecodingError.Context(codingPath: decoder.codingPath, debugDescription: "Día sin fecha")
            )
        }
        self.init(
            dia: dia,
            ordenes: c.entero(.orders) ?? 0,
            boletos: c.entero(.tickets) ?? 0,
            ingreso: c.numero(.revenue) ?? 0
        )
    }
}

/// Una hora con venta de `hourly.rows` (día y hora de México, ya sin cortesías ni reventa).
struct PromotorVentaHora: Decodable, Equatable {
    let dia: String
    let hora: Int
    let ordenes: Int
    let boletos: Int
    let ingreso: Double

    private enum CodingKeys: String, CodingKey {
        case day, hour, orders, tickets, revenue
    }

    init(dia: String, hora: Int, ordenes: Int = 0, boletos: Int = 0, ingreso: Double = 0) {
        self.dia = dia
        self.hora = hora
        self.ordenes = ordenes
        self.boletos = boletos
        self.ingreso = ingreso
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        guard let dia = c.texto(.day), let hora = c.entero(.hour), (0...23).contains(hora) else {
            throw DecodingError.dataCorrupted(
                DecodingError.Context(codingPath: decoder.codingPath, debugDescription: "Hora sin día o fuera de 0 a 23")
            )
        }
        self.init(
            dia: dia, hora: hora, ordenes: c.entero(.orders) ?? 0, boletos: c.entero(.tickets) ?? 0, ingreso: c.numero(.revenue) ?? 0
        )
    }
}

/// `hourly` del resumen: lo vendido hora por hora de HOY y los 7 días anteriores. `hoy` y `hora` son el día y la hora de México de
/// «ahora» según el SERVIDOR: con ellos se corta la curva de hoy, sin depender de la zona del teléfono. Un API anterior no manda
/// `hourly` y entonces `PromotorResumen.porHora` es `nil` y no hay curva por hora.
struct PromotorVentasPorHora: Decodable, Equatable {
    let zonaHoraria: String
    let hoy: String
    let hora: Int
    let filas: [PromotorVentaHora]

    private enum CodingKeys: String, CodingKey {
        case timezone, today, hour, rows
    }

    init(zonaHoraria: String = "America/Mexico_City", hoy: String, hora: Int, filas: [PromotorVentaHora]) {
        self.zonaHoraria = zonaHoraria
        self.hoy = hoy
        self.hora = hora
        self.filas = filas
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        guard let hoy = c.texto(.today), let hora = c.entero(.hour), (0...23).contains(hora) else {
            throw DecodingError.dataCorrupted(
                DecodingError.Context(codingPath: decoder.codingPath, debugDescription: "hourly sin hoy u hora")
            )
        }
        self.init(
            zonaHoraria: c.texto(.timezone) ?? "America/Mexico_City", hoy: hoy, hora: hora,
            filas: c.lista(.rows, de: PromotorVentaHora.self)
        )
    }
}

/// `GET promoter/events/:id/summary`, SIN el bloque `internal` (ver el comentario de arriba).
/// `totals` es obligatorio: sin él la respuesta no es un resumen y se enseña el error entendible de `ApiClient`.
struct PromotorResumen: Decodable, Equatable {
    let evento: PromotorEventoResumen
    let totales: PromotorTotales
    let zonas: [PromotorZona]
    let dias: [PromotorDia]
    /// `door`: entradas y salidas por día, del más viejo al más nuevo. Vacío si no hubo lecturas (o si el API es de antes
    /// de que existiera).
    let puerta: [PromotorDiaPuerta]
    /// `hourly`: lo vendido por hora (hoy y los 7 días anteriores). `nil` si el API es anterior o el bloque viene dañado.
    let porHora: PromotorVentasPorHora?

    private enum CodingKeys: String, CodingKey {
        case event, totals, zones, daily, door, hourly
    }

    init(
        evento: PromotorEventoResumen = PromotorEventoResumen(),
        totales: PromotorTotales = PromotorTotales(),
        zonas: [PromotorZona] = [],
        dias: [PromotorDia] = [],
        puerta: [PromotorDiaPuerta] = [],
        porHora: PromotorVentasPorHora? = nil
    ) {
        self.porHora = porHora
        self.evento = evento
        self.totales = totales
        self.zonas = zonas
        self.dias = dias
        self.puerta = PromotorPuertaLogica.ordenar(puerta)
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        guard let totales = c.objeto(.totals, de: PromotorTotales.self) else {
            throw DecodingError.dataCorrupted(
                DecodingError.Context(codingPath: decoder.codingPath, debugDescription: "Resumen sin totales")
            )
        }
        self.init(
            evento: c.objeto(.event, de: PromotorEventoResumen.self) ?? PromotorEventoResumen(),
            totales: totales,
            zonas: c.lista(.zones, de: PromotorZona.self),
            dias: c.lista(.daily, de: PromotorDia.self),
            puerta: c.lista(.door, de: PromotorDiaPuerta.self),
            porHora: c.objeto(.hourly, de: PromotorVentasPorHora.self)
        )
    }
}
