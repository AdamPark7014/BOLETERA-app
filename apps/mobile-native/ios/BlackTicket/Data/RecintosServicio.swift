import Foundation

// Las llamadas al API de recintos y mapas. Va por su propio cliente (`RecintosRed`) y no por `ApiClient` por tres razones, ninguna
// de capricho:
//  1. El mapa guardado pesa unos 7 MB y las rutas de IA tardan de 15 a 40 s: los tiempos de `ApiClient` (15 s sin datos, 40 s en
//     total) cortarían justo lo que más importa.
//  2. Guardar el mapa es un `PUT` y `ApiClient` solo tiene GET, POST, PATCH y DELETE.
//  3. Un 503 aquí es la respuesta («la IA no contestó», «no hay IA configurada»), no una saturación que se reintente sola.
// El token es el de la sesión abierta (Llavero) y un 401 cierra la sesión igual que en el resto de la app.

final class RecintosRed: @unchecked Sendable {
    private let sesion: URLSession
    private let base: URL
    private let host: String?
    private let token: @Sendable () -> String?
    private let alNoAutorizado: (@Sendable () -> Void)?

    init(
        base: URL = Configuracion.apiBase,
        web: URL = Configuracion.webBase,
        sesion: URLSession? = nil,
        token: @escaping @Sendable () -> String? = { Llavero.leerTexto("accessToken") },
        alNoAutorizado: (@Sendable () -> Void)? = nil
    ) {
        self.base = base
        self.host = Configuracion.hostDeLaTienda(api: base, web: web)
        self.token = token
        self.alNoAutorizado = alNoAutorizado
        if let sesion {
            self.sesion = sesion
        } else {
            let config = URLSessionConfiguration.default
            // 90 s sin recibir un solo byte y 5 min en total: cabe la lectura de un plano con IA y un mapa de 120,000 lugares.
            config.timeoutIntervalForRequest = 90
            config.timeoutIntervalForResource = 300
            config.waitsForConnectivity = false
            config.requestCachePolicy = .reloadIgnoringLocalCacheData
            self.sesion = URLSession(configuration: config)
        }
    }

    /// La red de la sesión abierta: lleva el aviso de «sesión vencida» del cliente normal.
    static func de(_ api: ApiClient) -> RecintosRed {
        RecintosRed(alNoAutorizado: api.alNoAutorizado)
    }

    private func armarURL(_ ruta: String) throws -> URL {
        var texto = base.absoluteString
        while texto.hasSuffix("/") { texto.removeLast() }
        let limpia = ruta.drop(while: { (c: Character) -> Bool in c == "/" })
        guard let url = URL(string: texto + "/" + limpia) else { throw ApiError.sinConexion }
        return url
    }

    func pedir(_ metodo: String, _ ruta: String, cuerpo: Data? = nil) async throws -> Data {
        let url = try armarURL(ruta)
        var peticion = URLRequest(url: url)
        peticion.httpMethod = metodo
        peticion.setValue("application/json", forHTTPHeaderField: "Accept")
        if let host { peticion.setValue(host, forHTTPHeaderField: "X-Tenant-Host") }
        if let cuerpo {
            peticion.httpBody = cuerpo
            peticion.setValue("application/json; charset=utf-8", forHTTPHeaderField: "Content-Type")
        }
        if let t = token(), !t.isEmpty { peticion.setValue("Bearer \(t)", forHTTPHeaderField: "Authorization") }

        let resultado: (Data, URLResponse)
        do {
            resultado = try await sesion.data(for: peticion)
        } catch let e as URLError where e.code == .cancelled {
            throw CancellationError()
        } catch is CancellationError {
            throw CancellationError()
        } catch let e as URLError where e.code == .timedOut {
            throw ApiError(
                codigo: 504, mensaje: "El servidor tardó demasiado en contestar. Revisa tu señal e inténtalo de nuevo.",
                mensajeServidor: nil, razon: nil, codigoError: nil, reintentarEnSegundos: nil, cuerpo: nil)
        } catch {
            throw ApiError.sinConexion
        }
        guard let http = resultado.1 as? HTTPURLResponse else { throw ApiError.sinConexion }
        if (200..<300).contains(http.statusCode) { return resultado.0 }
        let espera = http.value(forHTTPHeaderField: "Retry-After").flatMap { (t: String) -> Int? in Int(t) }
        let error = ApiError.desde(codigo: http.statusCode, cuerpo: resultado.0, reintentarEn: espera)
        if http.statusCode == 401 && !error.esDeOtroServidor { alNoAutorizado?() }
        throw error
    }
}

/// El mapa guardado de un recinto, con su estado de publicación y el candado de ventas.
struct CapaMapa {
    var recintoId: String
    var layoutId: String
    var version: Int
    var estado: EstadoMapaRecinto
    /// `nil` si el recinto todavía no tiene mapa.
    var doc: MapaDoc?
    var ventasBloqueadas: Bool
    var boletosVendidos: Int
    var eventosLigados: Int
    var actualizado: String

    /// Lee la respuesta de `GET venues/:id/layout` (y la de PUT, from-template y suggest, que traen la misma forma).
    /// Pesa unos 7 MB: se llama fuera del hilo principal.
    static func desde(_ datos: Data, recintoId: String) throws -> CapaMapa {
        guard let j = try JSONSerialization.jsonObject(with: datos) as? [String: Any] else {
            throw URLError(.cannotParseResponse)
        }
        let layout = (j["layout"] as? [String: Any]) ?? j
        var doc: MapaDoc? = nil
        if let mapData = layout["mapData"] as? [String: Any], let d = MapaDoc(json: mapData), !d.secciones.isEmpty {
            doc = d
        }
        return CapaMapa(
            recintoId: recintoId,
            layoutId: MapaJSON.texto(layout["id"]),
            version: MapaJSON.entero(layout["version"]) ?? 1,
            estado: doc == nil ? .sinMapa : EstadoMapaRecinto(servidor: MapaJSON.texto(layout["publishStatus"])),
            doc: doc,
            ventasBloqueadas: MapaJSON.booleano(layout["salesLocked"]),
            boletosVendidos: MapaJSON.entero(layout["soldTicketCount"]) ?? 0,
            eventosLigados: MapaJSON.entero(layout["linkedEventCount"]) ?? 0,
            actualizado: MapaJSON.texto(layout["updatedAt"])
        )
    }
}

/// Lo que devuelve «Leer un plano con IA»: el mapa propuesto (sin guardar) y lo que la IA entendió.
struct PropuestaPlano {
    var doc: MapaDoc
    /// Una línea por zona que la IA leyó: «Platea · con butacas · 1,200 lugares».
    var zonas: [String]
}

/// Respuesta del chat: lo que dice la IA y las operaciones que propone (ya limpias en el servidor).
struct RespuestaIA {
    var respuesta: String
    var ops: [OpMapa]
}

/// Un bloqueo de butaca de un evento (`InventoryBlock`).
struct BloqueoLugar: Identifiable, Hashable {
    let id: String
    var asientoId: String
    var etiqueta: String
    var seccionId: String
    var motivo: String
    var categoria: String
}

struct EventoDelRecinto: Identifiable, Hashable {
    let id: String
    var titulo: String
    var fecha: String
    var estado: String
}

enum CategoriaBloqueo: String, CaseIterable, Identifiable {
    case cortesia = "CORTESIA"
    case produccion = "PRODUCCION"
    case incidencia = "INCIDENCIA"
    case tecnico = "TECNICO"
    case otro = "OTRO"

    var id: String { rawValue }

    var titulo: String {
        switch self {
        case .cortesia: return "Cortesía"
        case .produccion: return "Producción"
        case .incidencia: return "Incidencia"
        case .tecnico: return "Técnico"
        case .otro: return "Otro"
        }
    }
}

struct RecintosServicio {
    let red: RecintosRed

    init(red: RecintosRed) {
        self.red = red
    }

    // MARK: Lista y mapa

    func listar() async throws -> [RecintoResumen] {
        let datos = try await red.pedir("GET", "admin/venues")
        return try RecintoResumen.lista(datos)
    }

    /// `POST admin/venues`. El API de hoy NO trae esta ruta (la web también falla): un 404 o 405 se dice con claridad.
    func crearRecinto(_ borrador: RecintoBorrador) async throws -> RecintoResumen {
        let cuerpo = try JSONSerialization.data(withJSONObject: borrador.json())
        do {
            let datos = try await red.pedir("POST", "admin/venues", cuerpo: cuerpo)
            guard let j = try JSONSerialization.jsonObject(with: datos) as? [String: Any],
                  let recinto = RecintoResumen.desde(j) else { throw URLError(.cannotParseResponse) }
            return recinto
        } catch let e as ApiError where e.codigo == 404 || e.codigo == 405 {
            throw ApiError(
                codigo: e.codigo,
                mensaje: "Crear recintos nuevos todavía no está disponible en el servidor. Pídele a quien administra el sistema que lo active.",
                mensajeServidor: e.mensajeServidor, razon: "CREAR_RECINTO_NO_DISPONIBLE", codigoError: nil,
                reintentarEnSegundos: nil, cuerpo: e.cuerpo)
        }
    }

    func cargarCapa(_ recintoId: String) async throws -> CapaMapa {
        do {
            let datos = try await red.pedir("GET", "venues/\(recintoId)/layout")
            return try await Self.leerCapa(datos, recintoId: recintoId)
        } catch let e as ApiError where e.codigo == 404 {
            // Un recinto nuevo todavía no tiene mapa guardado.
            return CapaMapa(
                recintoId: recintoId, layoutId: "", version: 1, estado: .sinMapa, doc: nil, ventasBloqueadas: false,
                boletosVendidos: 0, eventosLigados: 0, actualizado: "")
        }
    }

    private static func leerCapa(_ datos: Data, recintoId: String) async throws -> CapaMapa {
        try await Task.detached(priority: .userInitiated) { () throws -> CapaMapa in
            try CapaMapa.desde(datos, recintoId: recintoId)
        }.value
    }

    /// Guarda el mapa (`PUT venues/:id/layout`). Devuelve lo que el servidor dejó guardado.
    func guardar(_ recintoId: String, doc: MapaDoc) async throws -> CapaMapa {
        let cuerpo = try await Task.detached(priority: .userInitiated) { () throws -> Data in
            let objeto: [String: Any] = ["mapData": doc.json()]
            guard JSONSerialization.isValidJSONObject(objeto) else {
                throw ApiError(
                    codigo: 422, mensaje: "El mapa tiene un valor que no se puede guardar. Deshaz el último cambio.",
                    mensajeServidor: nil, razon: "MAPA_INVALIDO", codigoError: nil, reintentarEnSegundos: nil, cuerpo: nil)
            }
            return try JSONSerialization.data(withJSONObject: objeto)
        }.value
        let datos = try await red.pedir("PUT", "venues/\(recintoId)/layout", cuerpo: cuerpo)
        return try await Self.leerCapa(datos, recintoId: recintoId)
    }

    /// Reemplaza el mapa guardado por una plantilla (`from-template`). GUARDA en el servidor.
    func desdePlantilla(_ recintoId: String, plantilla: PlantillaRecinto, capacidad: Int) async throws -> CapaMapa {
        let cuerpo = try JSONSerialization.data(withJSONObject: ["template": plantilla.rawValue, "capacity": capacidad] as [String: Any])
        let datos = try await red.pedir("POST", "venues/\(recintoId)/layout/from-template", cuerpo: cuerpo)
        return try await Self.leerCapa(datos, recintoId: recintoId)
    }

    /// «Describe la sala»: la IA lee el texto y el motor dibuja el mapa (`suggest`). GUARDA en el servidor.
    func describir(_ recintoId: String, texto: String) async throws -> CapaMapa {
        let cuerpo = try JSONSerialization.data(withJSONObject: ["prompt": texto] as [String: Any])
        let datos = try await red.pedir("POST", "venues/\(recintoId)/layout/suggest", cuerpo: cuerpo)
        return try await Self.leerCapa(datos, recintoId: recintoId)
    }

    /// «Desde un plano»: la IA lee la foto o el PDF y propone el mapa completo. NO guarda nada.
    func leerPlano(_ recintoId: String, archivo: String, capacidad: Int, notas: String) async throws -> PropuestaPlano {
        var json: [String: Any] = ["file": archivo, "capacity": capacidad]
        let n = notas.trimmingCharacters(in: .whitespacesAndNewlines)
        if !n.isEmpty { json["notes"] = String(n.prefix(1500)) }
        let cuerpo = try JSONSerialization.data(withJSONObject: json)
        let datos = try await red.pedir("POST", "venues/\(recintoId)/layout/from-plan", cuerpo: cuerpo)
        return try await Task.detached(priority: .userInitiated) { () throws -> PropuestaPlano in
            guard let j = try JSONSerialization.jsonObject(with: datos) as? [String: Any],
                  let mapData = j["mapData"] as? [String: Any], let doc = MapaDoc(json: mapData), !doc.secciones.isEmpty else {
                throw ApiError(
                    codigo: 422, mensaje: "No pudimos leer las zonas del plano. Prueba con una foto más clara o cuéntanos cómo es la sala.",
                    mensajeServidor: nil, razon: nil, codigoError: nil, reintentarEnSegundos: nil, cuerpo: nil)
            }
            let brief = j["brief"] as? [String: Any]
            let zonas: [String] = ((brief?["zones"] as? [Any]) ?? []).compactMap { (v: Any) -> String? in
                guard let z = v as? [String: Any] else { return nil }
                let nombre = MapaJSON.texto(z["name"])
                if nombre.isEmpty { return nil }
                let tipo = MapaJSON.booleano(z["seated"]) ? "con butacas" : "de pie"
                if let c = MapaJSON.entero(z["capacity"]), c > 0 { return "\(nombre) · \(tipo) · \(MotorMapa.numero(c)) lugares" }
                return "\(nombre) · \(tipo)"
            }
            return PropuestaPlano(doc: doc, zonas: zonas)
        }.value
    }

    /// El chat del mapa (`ai-edit`): manda el pedido y el resumen del mapa que se ve; la IA contesta con operaciones. No guarda.
    func editarConIA(
        _ recintoId: String, mensaje: String, zonas: [[String: Any]], historial: [(rol: String, texto: String)]
    ) async throws -> RespuestaIA {
        let turnos: [[String: Any]] = historial.suffix(8).map { (t: (rol: String, texto: String)) -> [String: Any] in
            ["role": t.rol, "text": String(t.texto.prefix(800))]
        }
        let json: [String: Any] = ["message": String(mensaje.prefix(1500)), "zones": zonas, "history": turnos]
        let cuerpo = try JSONSerialization.data(withJSONObject: json)
        let datos = try await red.pedir("POST", "venues/\(recintoId)/layout/ai-edit", cuerpo: cuerpo)
        guard let j = try JSONSerialization.jsonObject(with: datos) as? [String: Any] else { throw URLError(.cannotParseResponse) }
        return RespuestaIA(respuesta: MapaJSON.texto(j["reply"]), ops: OpMapa.lista(j["ops"]))
    }

    // MARK: Flujo de publicación

    func flujo(_ recintoId: String) async throws -> FlujoMapa {
        let datos = try await red.pedir("GET", "venues/\(recintoId)/layout/workflow")
        return try FlujoMapa.desde(datos)
    }

    /// Enviar a revisión, publicar, volver a borrador o archivar. Devuelve el flujo ya actualizado.
    func hacer(_ accion: AccionFlujo, recintoId: String) async throws -> FlujoMapa {
        let datos = try await red.pedir("POST", "venues/\(recintoId)/layout/\(accion.ruta)", cuerpo: Data("{}".utf8))
        return try FlujoMapa.desde(datos)
    }

    func restaurar(_ recintoId: String, version: VersionMapa) async throws -> FlujoMapa {
        let datos = try await red.pedir("POST", "venues/\(recintoId)/layout/rollback/\(version.id)", cuerpo: Data("{}".utf8))
        return try FlujoMapa.desde(datos)
    }

    // MARK: Bloquear lugares de un evento

    func eventos(delRecinto recintoId: String) async throws -> [EventoDelRecinto] {
        let datos = try await red.pedir("GET", "admin/events")
        guard let arreglo = try JSONSerialization.jsonObject(with: datos) as? [Any] else { return [] }
        let lista: [EventoDelRecinto] = arreglo.compactMap { (v: Any) -> EventoDelRecinto? in
            guard let e = v as? [String: Any], MapaJSON.texto(e["venueId"]) == recintoId else { return nil }
            let estado = MapaJSON.texto(e["status"]).uppercased()
            if estado == "CANCELLED" || estado == "COMPLETED" || estado == "ENDED" { return nil }
            let id = MapaJSON.texto(e["id"])
            if id.isEmpty { return nil }
            return EventoDelRecinto(id: id, titulo: MapaJSON.texto(e["title"]), fecha: MapaJSON.texto(e["startsAt"]), estado: estado)
        }
        return lista.sorted { (a: EventoDelRecinto, b: EventoDelRecinto) -> Bool in a.fecha < b.fecha }
    }

    func bloqueos(deEvento eventoId: String) async throws -> [BloqueoLugar] {
        let datos = try await red.pedir("GET", "layouts/events/\(eventoId)/blocks")
        guard let j = try JSONSerialization.jsonObject(with: datos) as? [String: Any] else { return [] }
        return ((j["blocks"] as? [Any]) ?? []).compactMap { (v: Any) -> BloqueoLugar? in
            guard let b = v as? [String: Any] else { return nil }
            let id = MapaJSON.texto(b["id"])
            if id.isEmpty { return nil }
            let asiento = b["seat"] as? [String: Any]
            return BloqueoLugar(
                id: id,
                asientoId: MapaJSON.texto(b["seatId"]),
                etiqueta: MapaJSON.texto(asiento?["label"]),
                seccionId: MapaJSON.texto(asiento?["sectionId"]),
                motivo: MapaJSON.texto(b["reason"]),
                categoria: MapaJSON.texto(b["category"]))
        }
    }

    func bloquear(
        layoutId: String, eventoId: String, asientos: [String], motivo: String, categoria: CategoriaBloqueo, etiqueta: String
    ) async throws {
        var json: [String: Any] = [
            "eventId": eventoId, "seatIds": asientos, "reason": motivo, "category": categoria.rawValue,
        ]
        if !etiqueta.isEmpty { json["label"] = etiqueta }
        let cuerpo = try JSONSerialization.data(withJSONObject: json)
        _ = try await red.pedir("POST", "layouts/\(layoutId)/seats/block", cuerpo: cuerpo)
    }

    func liberar(
        layoutId: String, eventoId: String, bloqueos: [String], motivo: String, categoria: CategoriaBloqueo
    ) async throws {
        let json: [String: Any] = [
            "eventId": eventoId, "blockIds": bloqueos, "reason": motivo, "category": categoria.rawValue,
        ]
        let cuerpo = try JSONSerialization.data(withJSONObject: json)
        _ = try await red.pedir("POST", "layouts/\(layoutId)/seats/unblock", cuerpo: cuerpo)
    }
}
