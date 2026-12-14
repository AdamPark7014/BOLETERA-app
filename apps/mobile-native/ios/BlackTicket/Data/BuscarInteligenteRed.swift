import Foundation

// Las llamadas de red del buscador inteligente y del asistente. Los contratos y las reglas viven en
// `BuscarInteligente.swift` y `AsistenteComprador.swift`; aquí solo se arman y se mandan las peticiones.
// Todas son públicas (sin sesión): el API resuelve la organización por el dominio, igual que la cartelera.

extension ApiComprador {

    /// `POST smart-search`. Sin reintento ante un 503: si el servidor está saturado se cae a la búsqueda normal, no se
    /// espera. `catalogo` (id → evento de la cartelera) pone el precio final a los resultados que ya se conocen.
    func busquedaInteligente(
        frase: String,
        sesionId: String?,
        catalogo: [String: EventoCatalogo] = [:]
    ) async throws -> BusquedaEntendida {
        guard let limpia = BuscarInteligenteLogica.frasePermitida(frase) else {
            throw ApiError.desde(codigo: 400, cuerpo: nil)
        }
        let cuerpo: [String: Any] = BuscarInteligenteLogica.cuerpo(frase: limpia, sesionId: sesionId)
        let datos: Data = try await api.post("smart-search", json: cuerpo, auth: false, reintentar503: false)
        return try BuscarInteligenteLogica.interpretar(datos, consulta: limpia, catalogo: catalogo)
    }

    /// `GET smart-search/suggest?q=&limit=`: eventos, artistas reales, recintos y ciudades que coinciden.
    func sugerencias(
        texto: String,
        limite: Int = BuscarInteligenteLogica.sugerenciasPorTipo
    ) async throws -> SugerenciasBusqueda {
        guard let limpia = BuscarInteligenteLogica.frasePermitida(texto) else { return .vacia }
        let consulta: [String: String?] = ["q": limpia, "limit": String(limite)]
        let datos: Data = try await api.get("smart-search/suggest", consulta: consulta, auth: false)
        return try api.decodificar(SugerenciasBusqueda.self, de: datos)
    }

    /// `GET smart-search/status`: ¿el servidor tiene el asistente encendido? Cualquier fallo cuenta como «no»: el acceso
    /// al asistente simplemente no aparece.
    func asistenteDisponible() async -> Bool {
        struct Estado: Decodable {
            let assistant: Bool
            enum CodingKeys: String, CodingKey { case assistant }
            init(from decoder: Decoder) throws {
                let c = try decoder.container(keyedBy: CodingKeys.self)
                assistant = c.booleano(.assistant) ?? false
            }
        }
        guard let datos = try? await api.get("smart-search/status", auth: false),
              let estado = try? JSONDecoder().decode(Estado.self, from: datos) else { return false }
        return estado.assistant
    }

    /// `POST smart-search/assistant`: las líneas de la respuesta a medida que llegan.
    func lineasDelAsistente(eventoId: String, pregunta: String, sesionId: String?) -> AsyncThrowingStream<String, Error> {
        let cuerpo: [String: Any] = AsistenteLogica.cuerpo(eventoId: eventoId, pregunta: pregunta, sesionId: sesionId)
        return api.flujoDeLineas("smart-search/assistant", json: cuerpo)
    }
}

/// Si el asistente está encendido, recordado un rato para no preguntarlo en cada ficha.
@MainActor
enum AsistenteDisponibilidad {
    private static var guardado: (valor: Bool, hasta: Date)?

    /// Un «sí» dura 10 minutos; un «no» (apagado o sin señal) solo 1, para que vuelva pronto.
    static func consultar(api: ApiComprador, ahora: Date = Date()) async -> Bool {
        if let recordado = guardado, recordado.hasta > ahora { return recordado.valor }
        let valor: Bool = await api.asistenteDisponible()
        guardado = (valor, ahora.addingTimeInterval(valor ? 600 : 60))
        return valor
    }

    static func olvidar() { guardado = nil }
}
