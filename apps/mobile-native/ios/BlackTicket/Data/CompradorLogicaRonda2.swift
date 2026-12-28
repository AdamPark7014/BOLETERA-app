import Foundation

// Lógica pura de la ronda 2 del capataz para el comprador: saludo, etiqueta de urgencia, carriles de Inicio,
// filtros de Buscar, zonas por nivel, desglose del precio y boletos agrupados por evento. Nada aquí toca la
// red ni la pantalla, así que se prueba sin simulador. Las reglas de negocio siguen viniendo del API.
// Port de Android: `ui/comprador/LogicaComprador.kt` y `Cartelera.kt`.

// MARK: Tipos

/// Una fila horizontal de Inicio («Esta semana», «Preventas», una categoría, «Más para ti»).
struct CompradorCarril: Identifiable, Equatable {
    let clave: String
    let titulo: String
    let eventos: [EventoCatalogo]

    var id: String { clave }
}

/// Lo que eligió la persona en Inicio: ciudad, «Esta semana» y categoría.
struct CompradorFiltroInicio: Equatable {
    var ciudad: String? = nil
    var estaSemana = false
    var categoria: String? = nil

    var hayFiltros: Bool { ciudad != nil || estaSemana || categoria != nil }
}

enum CompradorFiltroFecha: String, CaseIterable, Identifiable {
    case cualquiera, hoy, semana, finDeSemana, mes

    var id: String { rawValue }

    var etiqueta: String {
        switch self {
        case .cualquiera: return "Cualquier fecha"
        case .hoy: return "Hoy"
        case .semana: return "Esta semana"
        case .finDeSemana: return "Este fin de semana"
        case .mes: return "Este mes"
        }
    }
}

enum CompradorFiltroPrecio: String, CaseIterable, Identifiable {
    case cualquiera, hasta500, de500a1000, masDe1000

    var id: String { rawValue }

    var etiqueta: String {
        switch self {
        case .cualquiera: return "Cualquier precio"
        case .hasta500: return "Hasta $500"
        case .de500a1000: return "De $500 a $1,000"
        case .masDe1000: return "Más de $1,000"
        }
    }

    var minimo: Double? {
        switch self {
        case .de500a1000: return 500
        case .masDe1000: return 1000
        default: return nil
        }
    }

    var maximo: Double? {
        switch self {
        case .hasta500: return 500
        case .de500a1000: return 1000
        default: return nil
        }
    }
}

/// Filtros de Buscar: fecha, precio y ciudad. Se aplican a lo que ya devolvió el API.
struct CompradorFiltros: Equatable {
    var fecha: CompradorFiltroFecha = .cualquiera
    var precio: CompradorFiltroPrecio = .cualquiera
    var ciudad: String? = nil

    /// Cuántos filtros están puestos (el número que lleva el botón).
    var activos: Int {
        var cuenta = 0
        if fecha != .cualquiera { cuenta += 1 }
        if precio != .cualquiera { cuenta += 1 }
        if ciudad != nil { cuenta += 1 }
        return cuenta
    }
}

/// Una zona de la ficha ya leída: nivel («Nivel 300») y lo que la distingue dentro del nivel («301»).
struct CompradorZona: Identifiable, Equatable {
    let oferta: Oferta
    let nivel: String
    /// «301», «108»; vacío si el nivel es una sola zona.
    let detalle: String
    let visibilidadLimitada: Bool

    var id: String { oferta.id }

    /// «Sección 301», «Pista General»: lo que se lee en la fila (nombre de negocio, no la clave de la zona; igual que Android).
    var rotulo: String {
        if detalle.isEmpty { return nivel }
        if CompradorLogica.esNumeroDeZona(detalle) { return "Sección " + detalle }
        return detalle
    }
}

/// Las zonas de un mismo nivel, de la más barata a la más cara.
struct CompradorNivel: Identifiable, Equatable {
    let nombre: String
    let zonas: [CompradorZona]

    var id: String { nombre }

    private var vendibles: [CompradorZona] {
        zonas.filter { (z: CompradorZona) -> Bool in !z.oferta.agotada }
    }

    var agotado: Bool { vendibles.isEmpty }

    private var precios: [Double] {
        let base: [CompradorZona] = vendibles.isEmpty ? zonas : vendibles
        return base.map { (z: CompradorZona) -> Double in z.oferta.allInPrice }
    }

    var desde: Double { precios.min() ?? 0 }
    var hasta: Double { precios.max() ?? 0 }

    /// Un nivel con una sola zona sin detalle se pinta como una fila y no como carpeta.
    var esUnaZona: Bool { zonas.count == 1 && (zonas.first?.detalle.isEmpty ?? false) }
}

struct CompradorLineaDesglose: Equatable {
    let etiqueta: String
    let valor: String
    var esTotal = false
}

struct CompradorBoletoDeEvento: Identifiable, Hashable {
    let cartera: Wallet
    let boleto: WalletTicket

    var id: String { boleto.id }
}

struct CompradorGrupoBoletos: Identifiable, Equatable {
    let evento: WalletEvent
    let boletos: [CompradorBoletoDeEvento]
    let pasado: Bool

    var id: String { evento.id }
}

// MARK: Lógica

enum CompradorLogica {

    // MARK: Precios

    /// «$983», «$982.80», «$1,965.60»: el único formato de precio de la interfaz del comprador.
    static func precio(_ valor: Double) -> String { Formato.precio(valor) }

    // MARK: Textos de fecha (hora de México)

    private static let cerrojo = NSLock()
    private static var formateadores: [String: DateFormatter] = [:]

    /// En hora de México o, si se pide, en la `zona` del recinto del evento (la del teléfono nunca cuenta).
    private static func formatear(_ patron: String, _ fecha: Date, zona z: TimeZone? = nil) -> String {
        cerrojo.lock()
        defer { cerrojo.unlock() }
        let f: DateFormatter
        let clave: String = patron + "|" + (z?.identifier ?? "mx")
        if let guardado = formateadores[clave] {
            f = guardado
        } else {
            f = DateFormatter()
            f.locale = Formato.idioma
            f.timeZone = z ?? Formato.zona
            f.dateFormat = patron
            formateadores[clave] = f
        }
        return f.string(from: fecha).replacingOccurrences(of: ".", with: "")
    }

    private static func conMayuscula(_ texto: String) -> String {
        guard let primera = texto.first else { return texto }
        return String(primera).uppercased(with: Formato.idioma) + String(texto.dropFirst())
    }

    private static func limpio(_ texto: String?) -> String? {
        let t = (texto ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        return t.isEmpty ? nil : t
    }

    /// «Vie 19» (en hora de México, o en la `zona` del recinto del evento).
    static func diaCorto(_ iso: String?, zona z: TimeZone? = nil) -> String {
        guard let fecha = Formato.fecha(iso) else { return "" }
        return conMayuscula(formatear("EEE d", fecha, zona: z))
    }

    /// «Sáb 20 dic».
    static func diaLargo(_ iso: String?, zona z: TimeZone? = nil) -> String {
        guard let fecha = Formato.fecha(iso) else { return "" }
        return conMayuscula(formatear("EEE d MMM", fecha, zona: z))
    }

    /// «20:30».
    static func horaDe(_ iso: String?, zona z: TimeZone? = nil) -> String {
        guard let fecha = Formato.fecha(iso) else { return "" }
        return formatear("HH:mm", fecha, zona: z)
    }

    /// «Sáb 20 dic · 20:30».
    static func diaYHora(_ iso: String?, zona z: TimeZone? = nil) -> String {
        let dia = diaLargo(iso, zona: z)
        return dia.isEmpty ? "" : dia + " · " + horaDe(iso, zona: z)
    }

    /// «Sáb 20 dic · 20:30» en la hora del recinto del evento, con «· hora de Cancún» detrás si no es la de México.
    static func diaYHoraDelEvento(_ iso: String?, zonaId: String?, conNota: Bool = true) -> String {
        let z: TimeZone = Formato.zonaDelEvento(zonaId)
        let texto: String = diaYHora(iso, zona: z)
        guard conNota, !texto.isEmpty, let nota = Formato.notaDeZona(z, en: Formato.fecha(iso)) else { return texto }
        return texto + " · " + nota
    }

    // MARK: Lugar

    /// «Arena Ciudad de México» → «Arena CDMX»: cabe en una línea de tarjeta.
    static func recintoCorto(_ recinto: String?) -> String? {
        guard let texto = limpio(recinto) else { return nil }
        return texto.replacingOccurrences(of: "Ciudad de México", with: "CDMX", options: .caseInsensitive)
    }

    /// «Arena CDMX · desde $983», «Arena CDMX · Agotado» o solo lo que haya.
    static func lugarYPrecio(_ evento: EventoCatalogo) -> String {
        var partes: [String] = []
        if let lugar = CarteleraFechas.fechas(evento) ?? recintoCorto(evento.venueName) ?? limpio(evento.city) {
            partes.append(lugar)
        }
        if CarteleraLogica.estaAgotado(evento) {
            partes.append("Agotado")
        } else if evento.minPriceAllIn > 0 {
            partes.append("desde " + Formato.precio(evento.minPriceAllIn))
        }
        return partes.joined(separator: " · ")
    }

    /// «Vie 19 dic · Arena CDMX».
    static func lineaTarjeta(_ evento: EventoCatalogo) -> String {
        var partes: [String] = []
        let dia = diaLargo(evento.startsAt, zona: Formato.zonaDelEvento(evento.timezone))
        if !dia.isEmpty { partes.append(dia) }
        if let lugar = CarteleraFechas.fechas(evento) ?? recintoCorto(evento.venueName) { partes.append(lugar) }
        return partes.joined(separator: " · ")
    }

    // MARK: Saludo

    private static let palabrasDeRol: Set<String> = [
        "comprador", "compradora", "cliente", "usuario", "usuaria", "admin", "administrador", "administradora",
        "promotor", "promotora", "taquilla", "taquillero", "scanner", "puerta", "demo", "invitado", "invitada",
        "customer", "user",
    ]

    /// El primer nombre de la persona; `nil` cuando lo que hay es un rol («Comprador», «Admin»), nunca el nombre.
    static func nombreParaSaludo(_ nombre: String?) -> String? {
        let palabras: [String] = (nombre ?? "")
            .components(separatedBy: .whitespacesAndNewlines)
            .filter { (p: String) -> Bool in !p.isEmpty }
        guard let primero = palabras.first else { return nil }
        let plano: String = primero.folding(options: .diacriticInsensitive, locale: Formato.idioma).lowercased()
        return palabrasDeRol.contains(plano) ? nil : primero
    }

    /// «Hola, Ana» con nombre; si no hay nombre real, un saludo que no inventa uno.
    static func saludo(_ nombre: String?) -> String {
        if let n = nombreParaSaludo(nombre) { return "Hola, " + n }
        return "Hola, ¿qué vemos hoy?"
    }

    // MARK: Urgencia del cartel

    private static let sieteDias: TimeInterval = 7 * 24 * 3600

    /// El evento empieza dentro de los próximos 7 días.
    static func esDeEstaSemana(_ inicio: String?, ahora: Date) -> Bool {
        guard let fecha = Formato.fecha(inicio) else { return false }
        return fecha >= ahora && fecha <= ahora.addingTimeInterval(sieteDias)
    }

    /// «Venta abre hoy 11:00», «Venta abre mañana 11:00» o «Venta abre vie 19 · 11:00»; `nil` si ya abrió.
    static func etiquetaVenta(_ ventaAbre: String?, ahora: Date, zona z: TimeZone? = nil) -> String? {
        guard let abre = Formato.fecha(ventaAbre), abre > ahora else { return nil }
        let dias: Int = Formato.diaDelCalendarioMx(abre, zona: z) - Formato.diaDelCalendarioMx(ahora, zona: z)
        let hora: String = formatear("HH:mm", abre, zona: z)
        switch dias {
        case 0: return "Venta abre hoy " + hora
        case 1: return "Venta abre mañana " + hora
        default: return "Venta abre " + diaCorto(ventaAbre, zona: z).lowercased() + " · " + hora
        }
    }

    /// Lo que apura al comprador: la venta que abre pronto, que ya se agotó, que es hoy, mañana o esta semana.
    /// `nil` cuando no hay nada que apurar (el evento está lejos).
    static func etiquetaUrgencia(_ evento: EventoCatalogo, ahora: Date) -> String? {
        // Todo en la hora del recinto del evento: «Hoy 20:00» es hoy y a las 20:00 allá, no en el teléfono.
        let zona: TimeZone = Formato.zonaDelEvento(evento.timezone)
        if let venta = etiquetaVenta(evento.salesStartAt, ahora: ahora, zona: zona) { return venta }
        if CarteleraLogica.estaAgotado(evento) { return "Agotado" }
        guard let inicio = Formato.fecha(evento.startsAt) else { return nil }
        if CompradorBoletosLogica.eventoYaPaso(evento.startsAt, ahora: ahora) { return nil }
        let dias: Int = Formato.diaDelCalendarioMx(inicio, zona: zona) - Formato.diaDelCalendarioMx(ahora, zona: zona)
        if dias == 0 { return "Hoy " + horaDe(evento.startsAt, zona: zona) }
        if dias == 1 { return "Mañana " + horaDe(evento.startsAt, zona: zona) }
        if esDeEstaSemana(evento.startsAt, ahora: ahora) { return "Esta semana" }
        return nil
    }

    /// «Hoy» o «Mañana» para un evento que todavía no pasó (los boletos de esos días se enseñan primero).
    static func etiquetaDia(_ inicio: String?, ahora: Date, zona z: TimeZone? = nil) -> String? {
        guard let dias = Formato.diasDeCalendarioHasta(inicio, ahora: ahora, zona: z) else { return nil }
        if CompradorBoletosLogica.eventoYaPaso(inicio, ahora: ahora) { return nil }
        if dias == 0 { return "Hoy" }
        if dias == 1 { return "Mañana" }
        return nil
    }

    // MARK: Inicio: destacados, filtros y carriles

    /// Hasta `maximo` eventos para el carrusel grande: con cartel y boletos primero, en el orden de fechas.
    static func elegirDestacados(_ eventos: [EventoCatalogo], maximo: Int = 5) -> [EventoCatalogo] {
        let conCartel: [EventoCatalogo] = eventos.filter { (e: EventoCatalogo) -> Bool in
            !CarteleraLogica.estaAgotado(e) && Configuracion.urlImagen(e.image) != nil
        }
        var base: [EventoCatalogo] = conCartel
        if conCartel.count < 3 {
            let ids: Set<String> = Set(conCartel.map { (e: EventoCatalogo) -> String in e.id })
            let otros: [EventoCatalogo] = eventos.filter { (e: EventoCatalogo) -> Bool in
                !ids.contains(e.id) && !CarteleraLogica.estaAgotado(e)
            }
            base = conCartel + otros
        }
        let elegidos: [EventoCatalogo] = base.isEmpty ? eventos : base
        return Array(elegidos.prefix(maximo))
    }

    static func mismaCiudad(_ a: String?, _ b: String?) -> Bool {
        guard let x = limpio(a), let y = limpio(b) else { return false }
        return x.caseInsensitiveCompare(y) == .orderedSame
    }

    /// Eventos que pasan los filtros de Inicio, en el orden en que vienen (el API ya los ordena por fecha).
    static func filtrarInicio(_ eventos: [EventoCatalogo], _ filtro: CompradorFiltroInicio, ahora: Date) -> [EventoCatalogo] {
        eventos.filter { (e: EventoCatalogo) -> Bool in
            if let ciudad = filtro.ciudad, !mismaCiudad(e.city, ciudad) { return false }
            if filtro.estaSemana, !esDeEstaSemana(e.startsAt, ahora: ahora) { return false }
            if let categoria = filtro.categoria, CarteleraLogica.claveCategoria(e) != categoria.uppercased() { return false }
            return true
        }
    }

    /// Ciudades que hay en la cartelera, de la que más eventos tiene a la que menos (empate: por nombre).
    static func ciudadesPresentes(_ eventos: [EventoCatalogo]) -> [String] {
        var cuentas: [String: Int] = [:]
        for evento in eventos {
            if let ciudad = limpio(evento.city) { cuentas[ciudad, default: 0] += 1 }
        }
        return cuentas.keys.sorted { (a: String, b: String) -> Bool in
            let ca = cuentas[a] ?? 0
            let cb = cuentas[b] ?? 0
            if ca != cb { return ca > cb }
            return a < b
        }
    }

    /// Título de la lista según lo que filtró la persona.
    static func tituloLista(_ filtro: CompradorFiltroInicio) -> String {
        if let categoria = filtro.categoria { return CategoriaEvento.nombre(categoria) }
        if filtro.estaSemana { return "Esta semana" }
        if filtro.ciudad != nil { return "Cerca de ti" }
        return "Próximos eventos"
    }

    /// Carriles de Inicio sin repetir nada: cada evento sale en un solo lugar. `yaMostrados` son los destacados
    /// del carrusel grande. Orden: esta semana, preventas, una por categoría (con 2 o más eventos) y lo que
    /// sobre en «Más para ti».
    static func armarCarriles(_ eventos: [EventoCatalogo], ahora: Date, yaMostrados: Set<String>) -> [CompradorCarril] {
        var vistos: Set<String> = yaMostrados
        var carriles: [CompradorCarril] = []

        func tomar(_ clave: String, _ titulo: String, minimo: Int, _ cumple: (EventoCatalogo) -> Bool) {
            let lista: [EventoCatalogo] = eventos.filter { (e: EventoCatalogo) -> Bool in
                !vistos.contains(e.id) && cumple(e)
            }
            if lista.count >= minimo {
                carriles.append(CompradorCarril(clave: clave, titulo: titulo, eventos: lista))
                for e in lista { vistos.insert(e.id) }
            }
        }

        tomar("semana", "Esta semana", minimo: 1) { (e: EventoCatalogo) -> Bool in
            esDeEstaSemana(e.startsAt, ahora: ahora)
        }
        tomar("preventa", "Preventas", minimo: 1) { (e: EventoCatalogo) -> Bool in
            etiquetaVenta(e.salesStartAt, ahora: ahora) != nil
        }
        for categoria in CarteleraLogica.categoriasPresentes(eventos) {
            tomar("cat-" + categoria, CategoriaEvento.nombre(categoria), minimo: 2) { (e: EventoCatalogo) -> Bool in
                CarteleraLogica.claveCategoria(e) == categoria
            }
        }
        let titulo: String = carriles.isEmpty ? "Próximos eventos" : "Más para ti"
        tomar("mas", titulo, minimo: 1) { (_: EventoCatalogo) -> Bool in true }
        return carriles
    }

    // MARK: Buscar: filtros de fecha, precio y ciudad

    /// Domingo es 1 y sábado 7 en el calendario gregoriano.
    private static func esFinDeSemanaMx(_ fecha: Date, zona z: TimeZone? = nil) -> Bool {
        let dia: Int = Formato.calendario(z).component(.weekday, from: fecha)
        return dia == 6 || dia == 7 || dia == 1
    }

    static func aplicarFiltros(_ eventos: [EventoCatalogo], _ filtros: CompradorFiltros, ahora: Date) -> [EventoCatalogo] {
        eventos.filter { (e: EventoCatalogo) -> Bool in
            let inicio: Date? = Formato.fecha(e.startsAt)
            let yaPaso: Bool = CompradorBoletosLogica.eventoYaPaso(e.startsAt, ahora: ahora)
            // «Hoy», «fin de semana» y «este mes» se cuentan con el calendario del recinto, el mismo que dice la tarjeta.
            let zona: TimeZone = Formato.zonaDelEvento(e.timezone)
            var fechaOk = true
            switch filtros.fecha {
            case .cualquiera:
                fechaOk = true
            case .hoy:
                if let inicio {
                    fechaOk = !yaPaso && Formato.fechaIsoDelDiaMx(inicio, zona: zona) == Formato.fechaIsoDelDiaMx(ahora, zona: zona)
                } else {
                    fechaOk = false
                }
            case .semana:
                fechaOk = esDeEstaSemana(e.startsAt, ahora: ahora)
            case .finDeSemana:
                if let inicio {
                    fechaOk = esDeEstaSemana(e.startsAt, ahora: ahora) && esFinDeSemanaMx(inicio, zona: zona)
                } else {
                    fechaOk = false
                }
            case .mes:
                if let inicio {
                    let mesEvento: String = String(Formato.fechaIsoDelDiaMx(inicio, zona: zona).prefix(7))
                    let mesHoy: String = String(Formato.fechaIsoDelDiaMx(ahora, zona: zona).prefix(7))
                    fechaOk = !yaPaso && mesEvento == mesHoy
                } else {
                    fechaOk = false
                }
            }
            if !fechaOk { return false }

            if filtros.precio != .cualquiera {
                guard e.minPriceAllIn > 0 else { return false }
                if let minimo = filtros.precio.minimo, e.minPriceAllIn < minimo { return false }
                if let maximo = filtros.precio.maximo, e.minPriceAllIn > maximo { return false }
            }
            if let ciudad = filtros.ciudad, !mismaCiudad(e.city, ciudad) { return false }
            return true
        }
    }

    /// Quita de la búsqueda lo que dice un chip («Rock», «sábado 12»). Si el texto del chip no está tal cual en lo
    /// escrito, se limpia toda la búsqueda: es lo único que no deja un resultado engañoso.
    static func quitarChip(consulta: String, chip: String) -> String {
        let c: String = consulta.trimmingCharacters(in: .whitespacesAndNewlines)
        let q: String = chip.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !q.isEmpty, let rango = c.range(of: q, options: .caseInsensitive) else { return "" }
        let unido: String = String(c[c.startIndex..<rango.lowerBound]) + " " + String(c[rango.upperBound...])
        let palabras: [String] = unido
            .components(separatedBy: .whitespacesAndNewlines)
            .filter { (p: String) -> Bool in !p.isEmpty }
        return palabras.joined(separator: " ").trimmingCharacters(in: CharacterSet(charactersIn: ", "))
    }

    /// Búsquedas recientes: la última arriba, sin repetir y con tope.
    static func recientesCon(_ lista: [String], nueva: String, maximo: Int = 5) -> [String] {
        var salida: [String] = []
        var vistos = Set<String>()
        for texto in [nueva] + lista {
            let t: String = texto.trimmingCharacters(in: .whitespacesAndNewlines)
            if t.isEmpty { continue }
            if vistos.insert(t.lowercased()).inserted { salida.append(t) }
            if salida.count >= maximo { break }
        }
        return salida
    }

    // MARK: Ficha: zonas por nivel, sin claves internas

    private static func sinAcentos(_ texto: String) -> String {
        texto.folding(options: .diacriticInsensitive, locale: Formato.idioma)
    }

    private static func dice(_ texto: String, _ frase: String) -> Bool {
        sinAcentos(texto).lowercased().contains(frase)
    }

    /// «301», «108», «12B»: dígitos con una letra opcional al final.
    static func esNumeroDeZona(_ texto: String) -> Bool {
        var caracteres: [Character] = Array(texto)
        if caracteres.count > 1, let ultimo = caracteres.last, ultimo.isASCII, ultimo.isLetter {
            caracteres.removeLast()
        }
        guard !caracteres.isEmpty else { return false }
        return caracteres.allSatisfy { (c: Character) -> Bool in c.isASCII && c.isNumber }
    }

    /// Lee el nombre que manda el API («Nivel 300 · 301 · Visibilidad limitada», «Platea Preferente 108»,
    /// «Pista General») y lo parte en nivel y zona. La clave interna (`zone`, «vl-n300-301») no se usa.
    static func interpretarZona(_ oferta: Oferta) -> CompradorZona {
        let partes: [String] = oferta.name
            .components(separatedBy: "·")
            .map { (p: String) -> String in p.trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { (p: String) -> Bool in !p.isEmpty }
        let limitada: Bool = partes.contains { (p: String) -> Bool in dice(p, "visibilidad limitada") }
        let nucleo: [String] = partes.filter { (p: String) -> Bool in !dice(p, "visibilidad limitada") }

        var nivel: String
        var detalle = ""
        if nucleo.isEmpty {
            let nombre: String = oferta.name.trimmingCharacters(in: .whitespacesAndNewlines)
            nivel = nombre.isEmpty ? "Zona" : nombre
        } else if nucleo.count >= 2 {
            nivel = nucleo[0]
            detalle = nucleo.dropFirst().joined(separator: " · ")
        } else {
            nivel = nucleo[0]
            // «Platea Preferente 108»: la última palabra es el número de zona.
            let texto: String = nucleo[0]
            if let corte = texto.lastIndex(of: " ") {
                let cabeza: String = String(texto[texto.startIndex..<corte])
                    .trimmingCharacters(in: .whitespacesAndNewlines)
                let ultimaPalabra: String = String(texto[texto.index(after: corte)...])
                if !cabeza.isEmpty, esNumeroDeZona(ultimaPalabra) {
                    nivel = cabeza
                    detalle = ultimaPalabra
                }
            }
        }
        return CompradorZona(oferta: oferta, nivel: nivel, detalle: detalle, visibilidadLimitada: limitada)
    }

    private static func numeroDeDetalle(_ detalle: String) -> Int {
        let digitos: String = detalle.filter { (c: Character) -> Bool in c.isNumber }
        return Int(digitos) ?? Int.max
    }

    private static let lados: Set<String> = [
        "central", "centro", "derecha", "derecho", "izquierda", "izquierdo", "norte", "sur", "oriente", "poniente",
    ]

    /// «Luneta Derecha» → («Luneta», «Derecha»); `nil` si el nombre no termina en un lado.
    static func partirLado(_ nivel: String) -> (base: String, lado: String)? {
        guard let corte = nivel.lastIndex(of: " ") else { return nil }
        let base: String = String(nivel[nivel.startIndex..<corte]).trimmingCharacters(in: .whitespacesAndNewlines)
        let lado: String = String(nivel[nivel.index(after: corte)...])
        guard !base.isEmpty, lados.contains(lado.lowercased()) else { return nil }
        return (base, lado)
    }

    /// Junta los lados de una misma zona cuando cuestan lo mismo, como en la web (`juntarLados`): «Luneta Central, Derecha e
    /// Izquierda» a un solo precio es un nivel, «Luneta», y el lado se elige adentro. Con otro precio, o si el lado ya trae secciones,
    /// se quedan separadas.
    private static func juntarLados(_ zonas: [CompradorZona]) -> [CompradorZona] {
        var porBase: [String: [CompradorZona]] = [:]
        for z in zonas { porBase[partirLado(z.nivel)?.base ?? z.nivel, default: []].append(z) }
        return zonas.map { (z: CompradorZona) -> CompradorZona in
            guard let partes = partirLado(z.nivel), let suyas = porBase[partes.base], suyas.count > 1 else { return z }
            let nombres = Set(suyas.map { (s: CompradorZona) -> String in s.nivel })
            let precios = Set(suyas.map { (s: CompradorZona) -> Double in s.oferta.allInPrice })
            let sinSecciones: Bool = suyas.allSatisfy { (s: CompradorZona) -> Bool in s.detalle.isEmpty }
            guard nombres.count == suyas.count, precios.count == 1, sinSecciones else { return z }
            return CompradorZona(
                oferta: z.oferta, nivel: partes.base, detalle: partes.lado, visibilidadLimitada: z.visibilidadLimitada
            )
        }
    }

    /// Niveles del más barato al más caro (los agotados al final); dentro de cada uno, las zonas por precio y
    /// luego por número. `juntandoLados: false` donde tocar el nivel elige una zona sin preguntar cuál (el recinto sin plano).
    static func agruparZonas(_ ofertas: [Oferta], juntandoLados: Bool = true) -> [CompradorNivel] {
        var orden: [String] = []
        var porNivel: [String: [CompradorZona]] = [:]
        let leidas: [CompradorZona] = ofertas.map { (o: Oferta) -> CompradorZona in interpretarZona(o) }
        for zona in juntandoLados ? juntarLados(leidas) : leidas {
            if porNivel[zona.nivel] == nil { orden.append(zona.nivel) }
            porNivel[zona.nivel, default: []].append(zona)
        }
        var niveles: [CompradorNivel] = []
        for nombre in orden {
            let zonas: [CompradorZona] = (porNivel[nombre] ?? []).sorted { (a: CompradorZona, b: CompradorZona) -> Bool in
                if a.oferta.allInPrice != b.oferta.allInPrice { return a.oferta.allInPrice < b.oferta.allInPrice }
                let na = numeroDeDetalle(a.detalle)
                let nb = numeroDeDetalle(b.detalle)
                if na != nb { return na < nb }
                return a.detalle < b.detalle
            }
            niveles.append(CompradorNivel(nombre: nombre, zonas: zonas))
        }
        return niveles.sorted { (a: CompradorNivel, b: CompradorNivel) -> Bool in
            if a.agotado != b.agotado { return !a.agotado }
            if a.desde != b.desde { return a.desde < b.desde }
            return a.nombre < b.nombre
        }
    }

    /// «Agotada» o «Últimos 12»; `nil` cuando hay de sobra (no se enseñan cifras grandes).
    static func etiquetaDisponibilidad(_ oferta: Oferta) -> String? {
        if oferta.agotada { return "Agotada" }
        guard let resta = oferta.remainingQuantity else { return nil }
        if resta == 1 { return "Último boleto" }
        return resta <= 20 ? "Últimos \(resta)" : nil
    }

    /// «Comprar · 2 boletos · $1,965.60»: el único botón principal de la ficha.
    static func textoComprar(cantidad: Int, total: Double) -> String {
        "Comprar · " + Formato.boletos(cantidad) + " · " + Formato.precio(total)
    }

    /// Total que se muestra antes de pagar: el precio final por boleto por la cantidad.
    static func totalVisible(_ oferta: Oferta, cantidad: Int) -> Double {
        (oferta.desglose?.total ?? oferta.allInPrice) * Double(cantidad)
    }

    /// Líneas del desglose de la compra: lo que se paga, de qué se compone y el total.
    static func lineasDesglose(_ oferta: Oferta, cantidad: Int) -> [CompradorLineaDesglose] {
        let total: Double = totalVisible(oferta, cantidad: cantidad)
        let boletos: String = Formato.boletos(cantidad)
        guard let d = oferta.desglose else {
            return [
                CompradorLineaDesglose(
                    etiqueta: boletos + " × " + Formato.precio(oferta.allInPrice),
                    valor: Formato.precio(total)
                ),
            ]
        }
        let n = Double(cantidad)
        var lineas: [CompradorLineaDesglose] = [
            CompradorLineaDesglose(etiqueta: boletos + " × " + Formato.precio(d.base), valor: Formato.precio(d.base * n)),
        ]
        if d.fees > 0 {
            lineas.append(CompradorLineaDesglose(etiqueta: "Cargo por servicio", valor: Formato.precio(d.fees * n)))
        }
        if d.taxes > 0 {
            lineas.append(CompradorLineaDesglose(etiqueta: "IVA", valor: Formato.precio(d.taxes * n)))
        }
        lineas.append(CompradorLineaDesglose(etiqueta: "Total", valor: Formato.precio(total), esTotal: true))
        return lineas
    }

    // MARK: Boletos agrupados por evento

    private static func fechaParaOrden(_ evento: WalletEvent, siFalta: Date) -> Date {
        Formato.fecha(evento.startsAt) ?? siFalta
    }

    /// Un grupo por evento (aunque los boletos vengan de la cuenta y de una orden guardada) y sin repetir ningún
    /// boleto. Próximos por fecha ascendente y pasados al final, los más recientes primero.
    static func agruparBoletos(_ carteras: [Wallet], ahora: Date) -> [CompradorGrupoBoletos] {
        var vistos = Set<String>()
        var orden: [String] = []
        var eventos: [String: WalletEvent] = [:]
        var porEvento: [String: [CompradorBoletoDeEvento]] = [:]
        for cartera in carteras {
            for boleto in cartera.tickets {
                if !vistos.insert(boleto.id).inserted { continue }
                if eventos[cartera.event.id] == nil {
                    eventos[cartera.event.id] = cartera.event
                    orden.append(cartera.event.id)
                }
                porEvento[cartera.event.id, default: []].append(CompradorBoletoDeEvento(cartera: cartera, boleto: boleto))
            }
        }
        var grupos: [CompradorGrupoBoletos] = []
        for id in orden {
            guard let evento = eventos[id], let lista = porEvento[id] else { continue }
            let pasado: Bool = CompradorBoletosLogica.eventoYaPaso(evento.startsAt, ahora: ahora)
            grupos.append(CompradorGrupoBoletos(evento: evento, boletos: lista, pasado: pasado))
        }
        let posiciones: [Int] = Array(grupos.indices)
        let proximos: [Int] = posiciones
            .filter { (i: Int) -> Bool in !grupos[i].pasado }
            .sorted { (a: Int, b: Int) -> Bool in
                let fa: Date = fechaParaOrden(grupos[a].evento, siFalta: Date.distantFuture)
                let fb: Date = fechaParaOrden(grupos[b].evento, siFalta: Date.distantFuture)
                return fa != fb ? fa < fb : a < b
            }
        let anteriores: [Int] = posiciones
            .filter { (i: Int) -> Bool in grupos[i].pasado }
            .sorted { (a: Int, b: Int) -> Bool in
                let fa: Date = fechaParaOrden(grupos[a].evento, siFalta: Date.distantPast)
                let fb: Date = fechaParaOrden(grupos[b].evento, siFalta: Date.distantPast)
                return fa != fb ? fa > fb : a < b
            }
        return (proximos + anteriores).map { (i: Int) -> CompradorGrupoBoletos in grupos[i] }
    }

    /// Boletos vigentes cuyo evento es hoy (día del recinto del evento; en México si el API no dice la zona) y todavía no
    /// termina: el atajo de Inicio.
    static func boletosDeHoy(_ carteras: [Wallet], ahora: Date) -> [CompradorBoletoDeEvento] {
        var salida: [CompradorBoletoDeEvento] = []
        for grupo in agruparBoletos(carteras, ahora: ahora) where !grupo.pasado {
            let zona: TimeZone = Formato.zonaDelEvento(grupo.evento.timezone)
            guard let inicio = Formato.fecha(grupo.evento.startsAt),
                  Formato.fechaIsoDelDiaMx(inicio, zona: zona) == Formato.fechaIsoDelDiaMx(ahora, zona: zona) else { continue }
            salida.append(contentsOf: grupo.boletos.filter { (b: CompradorBoletoDeEvento) -> Bool in b.boleto.esUtilizable })
        }
        return salida
    }

    /// Boletos vigentes de eventos que no han pasado, sin repetir: el número que lleva la insignia de la barra.
    static func boletosProximos(_ carteras: [Wallet], ahora: Date) -> Int {
        var vistos = Set<String>()
        for cartera in carteras where !CompradorBoletosLogica.eventoYaPaso(cartera.event.startsAt, ahora: ahora) {
            for boleto in cartera.tickets where boleto.esUtilizable {
                vistos.insert(boleto.id)
            }
        }
        return vistos.count
    }

    private static func parteTrasGuion(_ codigo: String) -> String {
        guard let i = codigo.firstIndex(of: "-") else { return codigo }
        return String(codigo[codigo.index(after: i)...])
    }

    private static func numeroCorto(_ codigo: String, _ largo: Int) -> String {
        "#" + String(parteTrasGuion(codigo).prefix(largo)).uppercased()
    }

    /// «#D899» para cada boleto, sacado de su código («BLT-D899F81A…»). Crece de 2 en 2 caracteres hasta que ningún
    /// boleto del grupo se parezca a otro.
    static func numerosDeBoleto(_ codigos: [String]) -> [String] {
        let distintos: Int = Set(codigos).count
        var largo = 4
        while largo < 12 {
            let cortos: Set<String> = Set(codigos.map { (c: String) -> String in numeroCorto(c, largo) })
            if cortos.count >= distintos { break }
            largo += 2
        }
        return codigos.map { (c: String) -> String in numeroCorto(c, largo) }
    }

    // MARK: Perfil

    /// Las tres cifras del perfil del comprador: boletos próximos, eventos pasados y anuncios en reventa
    /// («–» mientras no se sepa cuántos hay en reventa).
    static func cifrasPerfil(carteras: [Wallet], ventas: [ReventaMiVenta]?, ahora: Date) -> [CifraPerfil] {
        let proximos: Int = boletosProximos(carteras, ahora: ahora)
        let pasados: Int = agruparBoletos(carteras, ahora: ahora)
            .filter { (g: CompradorGrupoBoletos) -> Bool in g.pasado }
            .count
        var enReventa = "–"
        if let ventas {
            enReventa = Formato.entero(ventas.filter { (v: ReventaMiVenta) -> Bool in v.estaActiva }.count)
        }
        return [
            CifraPerfil(valor: Formato.entero(proximos), etiqueta: "Próximos"),
            CifraPerfil(valor: Formato.entero(pasados), etiqueta: "Pasados"),
            CifraPerfil(valor: enReventa, etiqueta: "En reventa"),
        ]
    }
}

// MARK: Búsquedas recientes

/// Las últimas búsquedas, guardadas en el teléfono (no llevan nada personal más que lo que se escribió).
enum CompradorRecientes {
    static let clave = "comprador.buscar.recientes"

    static func leer(_ defaults: UserDefaults = .standard) -> [String] {
        defaults.stringArray(forKey: clave) ?? []
    }

    @discardableResult
    static func guardar(_ texto: String, _ defaults: UserDefaults = .standard) -> [String] {
        let nuevas: [String] = CompradorLogica.recientesCon(leer(defaults), nueva: texto)
        defaults.set(nuevas, forKey: clave)
        return nuevas
    }

    static func borrar(_ defaults: UserDefaults = .standard) {
        defaults.removeObject(forKey: clave)
    }
}
