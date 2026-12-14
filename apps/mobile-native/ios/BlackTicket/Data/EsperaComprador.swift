import Foundation

// Lista de espera del comprador: el aviso «se liberó tu lugar» (`GET waitlist/claim/:token`).
//
// El aviso NO cobra por su cuenta: dice qué evento, cuántos boletos y cuánto tiempo hay, y lleva a la ficha del evento con
// esa zona y esa cantidad ya elegidas. Ahí corre la compra de siempre (apartar → pago), con «¿Quiénes van?» (adulto, niño,
// INAPAM…) y el precio que cotiza el API para cada tipo. Es la gemela de `data/EsperaComprador.kt` de Android (commit
// 9ef3aca). Todo son funciones puras: se prueban sin pantalla (`EsperaCompradorTests`).
//
// Aquí ya no hay un «convertidor»: `POST waitlist/claim/:token/convert` gasta la liga sin apartar nada, y por eso se quitó
// de la app (igual que en Android).

/// Por qué no se pudo abrir el aviso, en lo que importa para decirlo con palabras claras.
enum FallaEspera: Equatable {
    /// 404: el enlace ya se usó o está mal copiado.
    case noEncontrada
    /// 400: se acabó el tiempo del turno.
    case vencida
    /// Sin señal: se puede reintentar.
    case sinSenal
    /// Cualquier otra: se puede reintentar.
    case otra

    /// Con un enlace que ya no sirve no tiene caso reintentar: se manda a la cartelera.
    var sePuedeReintentar: Bool { self == .sinSenal || self == .otra }

    var titulo: String {
        switch self {
        case .noEncontrada: return "No encontramos ese enlace"
        case .vencida: return "Se acabó el tiempo"
        case .sinSenal: return "Sin señal"
        case .otra: return "No pudimos cargar tu lugar"
        }
    }

    var detalle: String {
        switch self {
        case .noEncontrada: return "Puede que ya se haya usado o que el enlace esté mal copiado."
        case .vencida: return "Tu turno venció. Si siguen liberándose boletos, pasamos al siguiente de la lista."
        case .sinSenal: return "Revisa tu conexión e inténtalo de nuevo."
        case .otra: return "Inténtalo de nuevo en unos segundos."
        }
    }

    /// Texto del botón de la pantalla de falla.
    var boton: String { sePuedeReintentar ? "Reintentar" : "Ver cartelera" }
}

enum EsperaComprador {

    /// Tiempo que queda por debajo del cual el reloj se pone en rojo (igual que la web y Android: 2 minutos).
    static let segundosDeAviso = 120

    /// 404 = el enlace ya se usó o está mal copiado; 400 = se acabó el tiempo del turno.
    static func falla(_ error: Error) -> FallaEspera {
        guard let api = error as? ApiError else { return .otra }
        switch api.codigo {
        case 404: return .noEncontrada
        case 400: return .vencida
        case 0: return .sinSenal
        default: return .otra
        }
    }

    /// El API contestó 200 pero con un estado final (ya comprada, cancelada o vencida): para la persona es un enlace usado.
    static func fallaDeEstadoFinal(_ reclamo: CompraReclamo) -> FallaEspera? {
        CompraReclamoLogica.estaActivo(reclamo) ? nil : .noEncontrada
    }

    /// Con qué se abre la ficha del evento: el slug, o el id si el API no manda slug. `nil` = no hay a dónde ir.
    static func destino(_ reclamo: CompraReclamo) -> String? {
        let slug = (reclamo.slugEvento ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        if !slug.isEmpty { return slug }
        let id = (reclamo.eventoId ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        return id.isEmpty ? nil : id
    }

    /// La zona que se ofreció, si todavía se puede comprar; si ya se agotó, la ficha deja la de siempre.
    static func oferta(_ ofertas: [Oferta], id: String?) -> Oferta? {
        let buscada = (id ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        if buscada.isEmpty { return nil }
        return ofertas.first(where: { (o: Oferta) -> Bool in o.id == buscada && !o.agotada })
    }

    /// Cuántos boletos se ofrecieron (mínimo 1).
    static func cantidad(_ cantidad: Int?) -> Int { max(1, cantidad ?? 1) }

    /// Zona y cantidad con las que abre la ficha: la zona ofrecida y sus boletos si todavía se pueden comprar; si no, la
    /// zona de siempre y 1 boleto. La cantidad respeta el tope de la zona (8 por compra, los que queden…).
    static func seleccionInicial(
        evento: EventoCatalogo, ofertaSugerida: String?, cantidadSugerida: Int?
    ) -> (oferta: Oferta?, cantidad: Int) {
        if let ofrecida = oferta(evento.offers, id: ofertaSugerida) {
            let pedida: Int = cantidad(cantidadSugerida)
            return (ofrecida, CompraZonas.ajustarCantidad(pedida, oferta: ofrecida))
        }
        let porOmision: Oferta? = CompraZonas.porOmision(evento)
        return (porOmision, CompraZonas.ajustarCantidad(1, oferta: porOmision))
    }

    /// «59:07», «0:45». Una hora o más sale como «1:02:03». Nunca negativo.
    static func tiempoRestanteTexto(_ segundos: Int) -> String {
        let s: Int = max(0, segundos)
        let h: Int = s / 3600
        let m: Int = (s % 3600) / 60
        let r: Int = s % 60
        if h > 0 { return String(format: "%d:%02d:%02d", h, m, r) }
        return String(format: "%d:%02d", m, r)
    }

    /// Lo que lee VoiceOver en lugar del reloj: «Quedan 59 minutos con 30 segundos».
    static func tiempoHablado(_ segundos: Int) -> String {
        let s: Int = max(0, segundos)
        if s == 0 { return "Se acabó el tiempo" }
        let h: Int = s / 3600
        let m: Int = (s % 3600) / 60
        let r: Int = s % 60
        var partes: [String] = []
        if h > 0 { partes.append(h == 1 ? "1 hora" : "\(h) horas") }
        if m > 0 { partes.append(m == 1 ? "1 minuto" : "\(m) minutos") }
        if r > 0 || partes.isEmpty { partes.append(r == 1 ? "1 segundo" : "\(r) segundos") }
        switch partes.count {
        case 1: return "Quedan " + partes[0]
        case 2: return "Quedan \(partes[0]) con \(partes[1])"
        default: return "Quedan \(partes[0]), \(partes[1]) y \(partes[2])"
        }
    }

    /// El reloj se pone en rojo con menos de 2 minutos o ya vencido.
    static func esUrgente(_ segundos: Int?) -> Bool {
        guard let segundos else { return false }
        return segundos < segundosDeAviso
    }
}
