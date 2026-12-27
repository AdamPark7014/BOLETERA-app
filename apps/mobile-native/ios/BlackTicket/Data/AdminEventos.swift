import Foundation

// Pestaña «Eventos» del admin (solo lectura).
//  - GET admin/events -> admin.controller.ts L135 y admin.service.ts `listEvents()` (L131-137):
//    un ARREGLO de eventos de Prisma con `venue` completo y `_count: { orders }`. No trae boletos
//    vendidos: esas cifras salen de `metrics/events/sales-pace` (ver AdminMetricas.swift).

/// Un evento de `admin/events`.
struct AdminEvento: Equatable, Identifiable {
    let id: String
    let titulo: String
    let estado: String
    let inicia: String?
    let termina: String?
    let recinto: String?
    let ciudad: String?
    /// Aforo del evento (`totalCapacity` del evento, no lo que está a la venta).
    let aforo: Int?
    /// Órdenes registradas en cualquier estado (`_count.orders`), no solo las pagadas.
    let ordenesRegistradas: Int?
    /// El cartel del evento (`image`): una URL completa o una ruta de la web. `nil` si el evento no tiene.
    var imagen: String? = nil
    /// El arte del evento que publica el API (`artwork`: matiz del tema y recortes con su punto focal); `nil` si el evento aún no lo trae.
    /// Lo usa el diseño v4 del admin (cartel con foco y tinte del evento); sin él se usa `imagen`.
    var artwork: EventoArte? = nil
    /// La zona horaria del evento (IANA): la de su recinto y, si falta, la del evento. Sin ninguna, México. Sus fechas se dicen en ella.
    var zonaHoraria: String = AdminEvFecha.zonaPorOmision

    var tieneFoto: Bool { artwork != nil || Configuracion.urlImagen(imagen) != nil }
}

/// `venue`: el nombre, la ciudad y la zona horaria.
private struct AdminRecintoRef: Decodable {
    let nombre: String?
    let ciudad: String?
    let zona: String?

    init(from decoder: Decoder) throws {
        let c = try decoder.contenedorDinamico()
        self.nombre = c.texto("name")
        self.ciudad = c.texto("city")
        self.zona = c.texto("timezone")
    }
}

/// `_count`: `{ orders }`.
private struct AdminConteoRef: Decodable {
    let ordenes: Int?

    init(from decoder: Decoder) throws {
        let c = try decoder.contenedorDinamico()
        self.ordenes = c.entero("orders")
    }
}

extension AdminEvento: Decodable {
    init(from decoder: Decoder) throws {
        let c = try decoder.contenedorDinamico()
        guard let id = c.texto("id") else {
            throw DecodingError.dataCorrupted(
                DecodingError.Context(codingPath: decoder.codingPath, debugDescription: "Evento sin id"))
        }
        self.id = id
        self.titulo = c.texto("title") ?? "Evento sin nombre"
        self.estado = c.texto("status") ?? ""
        self.inicia = c.texto("startsAt")
        self.termina = c.texto("endsAt")
        let recinto = c.objeto("venue", de: AdminRecintoRef.self)
        self.recinto = recinto?.nombre
        self.ciudad = recinto?.ciudad
        self.aforo = c.entero("totalCapacity")
        self.ordenesRegistradas = c.objeto("_count", de: AdminConteoRef.self)?.ordenes
        self.imagen = c.texto("image")
        self.artwork = c.objeto("artwork", de: EventoArte.self)
        self.zonaHoraria = AdminEvFecha.idDeLaZonaDelEvento(recinto: recinto?.zona, evento: c.texto("timezone"))
    }
}

/// Respuesta de `GET admin/events`: un arreglo suelto (se acepta también `{ data: [...] }`).
/// Los elementos dañados se saltan.
struct AdminListaEventos: Decodable {
    let eventos: [AdminEvento]

    init(from decoder: Decoder) throws {
        if var sinLlave = try? decoder.unkeyedContainer() {
            self.eventos = adminLeerLista(&sinLlave, de: AdminEvento.self)
        } else {
            let c = try decoder.contenedorDinamico()
            self.eventos = c.lista("data", de: AdminEvento.self)
        }
    }
}

// MARK: Ficha (lo que enseña la hoja de un evento)

/// Lo que se sabe de un evento juntando las dos fuentes: la lista (`admin/events`) y el ritmo de
/// ventas (`metrics/events/sales-pace`). Cualquiera de las dos puede faltar.
struct AdminEventoFicha: Identifiable, Equatable {
    let id: String
    let titulo: String
    let estado: String
    let inicia: String?
    let recinto: String?
    let ciudad: String?
    /// Boletos a la venta si hay ritmo; si no, el aforo del evento.
    let capacidad: Int?
    let capacidadEsDeVenta: Bool
    let vendidos: Int?
    let disponibles: Int?
    /// 0 a 100.
    let ocupacion: Double?
    let ingresos: Double?
    let riesgo: AdminNivelRiesgo?
    let ritmoReal: Double?
    let ritmoEsperado: Double?
    let diasParaEvento: Int?
    let ordenesRegistradas: Int?
    /// El cartel del evento, si la lista lo trae (el ritmo de ventas solo no lo tiene).
    var imagen: String? = nil
    /// El arte del evento (matiz y recortes), si la lista lo trae.
    var artwork: EventoArte? = nil
    /// La zona horaria del evento (la de su recinto): sus fechas se dicen en ella.
    var zonaHoraria: String = AdminEvFecha.zonaPorOmision

    /// Hay cifras de venta (viene del ritmo de ventas).
    var tieneVentas: Bool { vendidos != nil }

    static func combinar(evento: AdminEvento?, ritmo: AdminRitmoEvento?) -> AdminEventoFicha? {
        if evento == nil && ritmo == nil { return nil }
        let id = evento?.id ?? ritmo?.id ?? ""
        let capacidad: Int? = ritmo?.capacidad ?? evento?.aforo
        return AdminEventoFicha(
            id: id,
            titulo: evento?.titulo ?? ritmo?.titulo ?? "Evento sin nombre",
            estado: evento?.estado ?? ritmo?.estado ?? "",
            inicia: evento?.inicia ?? ritmo?.inicia,
            recinto: evento?.recinto,
            ciudad: evento?.ciudad,
            capacidad: capacidad,
            capacidadEsDeVenta: ritmo != nil,
            vendidos: ritmo?.vendidos,
            disponibles: ritmo?.disponibles,
            ocupacion: ritmo?.ocupacion,
            ingresos: ritmo?.ingresos,
            riesgo: (ritmo?.capacidad ?? 0) > 0 ? ritmo?.riesgo : nil,
            ritmoReal: ritmo?.ritmoReal,
            ritmoEsperado: ritmo?.ritmoEsperado,
            diasParaEvento: ritmo?.diasParaEvento,
            ordenesRegistradas: evento?.ordenesRegistradas,
            imagen: evento?.imagen,
            artwork: evento?.artwork,
            zonaHoraria: evento?.zonaHoraria ?? AdminEvFecha.zonaPorOmision
        )
    }
}

// MARK: Lógica de la lista

enum AdminEventosLogica {

    /// «Próximo» = todavía no termina: en curso, o con fecha de hoy en adelante. Los terminados y
    /// cancelados siempre son anteriores.
    static func esProximo(_ evento: AdminEvento, ahora: Date = Date()) -> Bool {
        switch evento.estado.uppercased() {
        case "LIVE": return true
        case "COMPLETED", "CANCELLED": return false
        default: break
        }
        guard let inicio = Formato.fecha(evento.inicia) else { return true }
        return inicio >= Formato.inicioDeHoy(ahora: ahora)
    }

    /// Filtra por pestaña y por texto, y ordena: próximos del más cercano al más lejano; anteriores
    /// del más reciente al más viejo.
    static func visibles(
        _ eventos: [AdminEvento], proximos: Bool, texto: String, ahora: Date = Date()
    ) -> [AdminEvento] {
        var pares: [(evento: AdminEvento, fecha: Date)] = []
        for evento in eventos {
            guard esProximo(evento, ahora: ahora) == proximos else { continue }
            if !texto.isEmpty {
                let coincide = AdminTexto.coincide(evento.titulo, texto)
                    || AdminTexto.coincide(evento.recinto, texto)
                    || AdminTexto.coincide(evento.ciudad, texto)
                if !coincide { continue }
            }
            let fecha = Formato.fecha(evento.inicia) ?? Date.distantFuture
            pares.append((evento: evento, fecha: fecha))
        }
        pares.sort { (a: (evento: AdminEvento, fecha: Date), b: (evento: AdminEvento, fecha: Date)) -> Bool in
            proximos ? a.fecha < b.fecha : a.fecha > b.fecha
        }
        return pares.map { $0.evento }
    }
}
