import Foundation

// Lógica pura de la ficha del evento v4 (sin pantalla): qué se enseña y con qué texto. Los precios y la disponibilidad vienen del API;
// aquí solo se agrupan y se redactan.

/// Un nivel de la leyenda de zonas («Luneta», «Platea baja»…): su precio más bajo, cuántos lugares quedan y, si el mapa lo dice, de
/// cuántos. La barra de disponibilidad solo se dibuja cuando se conocen las dos cifras.
struct V4NivelLeyenda: Identifiable, Equatable {
    let nombre: String
    /// 0 = el más caro (el color más intenso de la rampa del evento).
    let puesto: Int
    let desde: Double
    /// Lugares libres; `nil` si el API no dijo cuántos quedan.
    let libres: Int?
    /// Lugares que tiene el nivel según el mapa; `nil` sin mapa o sin asientos numerados.
    let capacidad: Int?
    let agotado: Bool
    /// El color con que el plano pinta el nivel (`0xRRGGBB`); `nil` si el mapa no lo trae.
    var color: UInt32? = nil

    var id: String { nombre }

    /// De 0 a 1: la parte del nivel que sigue libre.
    var fraccionLibre: Double? {
        guard let libres, let capacidad, capacidad > 0 else { return nil }
        return min(1, max(0, Double(libres) / Double(capacidad)))
    }

    /// «39 libres», «1 libre», «Agotado»; `nil` si no se sabe cuántos quedan (no se inventa una cifra).
    var textoLibres: String? {
        if agotado { return "Agotado" }
        guard let libres else { return nil }
        return libres == 1 ? "1 libre" : "\(V4EventoLogica.miles(libres)) libres"
    }
}

enum V4EventoLogica {
    /// «Daniel Boaventura · En Casa Tour» → («Daniel Boaventura», «En Casa Tour»). Sin separador claro, todo es el título.
    static func partirTitulo(_ titulo: String) -> (principal: String, secundario: String?) {
        let limpio: String = titulo.trimmingCharacters(in: .whitespacesAndNewlines)
        for separador in [" · ", " — ", " – ", " - "] {
            guard let corte = limpio.range(of: separador) else { continue }
            let principal: String = String(limpio[limpio.startIndex..<corte.lowerBound]).trimmingCharacters(in: .whitespacesAndNewlines)
            let resto: String = String(limpio[corte.upperBound...]).trimmingCharacters(in: .whitespacesAndNewlines)
            if !principal.isEmpty, !resto.isEmpty { return (principal, resto) }
        }
        return (limpio, nil)
    }

    /// «Sábado 27 de febrero 2027» (día en la zona del recinto; en la de la Ciudad de México si no se sabe); vacío si la fecha no llegó.
    static func fechaLarga(_ iso: String?, zonaId: String? = nil) -> String {
        guard let fecha = Formato.fecha(iso) else { return "" }
        return CompraTextos.primeraMayuscula(
            V4InicioLogica.formatear("EEEE d 'de' MMMM yyyy", fecha, zona: Formato.zonaDelEvento(zonaId)))
    }

    /// «hoy», «mañana», «en 7 días»; `nil` si el evento ya pasó o no hay fecha.
    static func cuando(dias: Int?) -> String? {
        guard let dias, dias >= 0 else { return nil }
        if dias == 0 { return "hoy" }
        if dias == 1 { return "mañana" }
        return "en \(dias) días"
    }

    /// «21:00 h · hoy», «21:00 h · mañana» o solo «21:00 h»: los días que faltan los dice la cuenta regresiva de arriba, que descuenta
    /// horas («8 días 20 horas») y con «en 9 días» al lado parecía un error. Con un recinto que no es de la Ciudad de México: «21:00 h ·
    /// hora de Cancún · mañana», todo en la hora y el calendario del recinto.
    static func lineaDeHora(_ iso: String?, ahora: Date, zonaId: String? = nil) -> String {
        var partes: [String] = []
        let zona: TimeZone = Formato.zonaDelEvento(zonaId)
        let hora: String = CompradorLogica.horaDe(iso, zona: zona)
        if !hora.isEmpty {
            partes.append(hora + " h")
            if let nota = Formato.notaDeZona(zona, en: Formato.fecha(iso)) { partes.append(nota) }
        }
        if let dias = Formato.diasDeCalendarioHasta(iso, ahora: ahora, zona: zona), dias <= 1, let texto = cuando(dias: dias) { partes.append(texto) }
        return partes.joined(separator: " · ")
    }

    /// Ciudad y, solo si aporta, la dirección: «Puebla, Pue.».
    static func detalleDelRecinto(_ evento: EventoCatalogo) -> String? {
        if let ciudad = evento.city?.trimmingCharacters(in: .whitespacesAndNewlines), !ciudad.isEmpty { return ciudad }
        return CompradorLogica.direccionSinRepetir(evento.venueAddress, evento.city)
    }

    /// Con menos de estos lugares la zona lo dice en dorado.
    static let pocosLugares: Int = 100

    /// «Quedan 54», «Queda 1», «1,240 disponibles» o «Agotada»; `nil` si el API no dijo cuántos quedan (no se inventa una cifra).
    static func lugaresQueQuedan(_ oferta: Oferta) -> (texto: String, pocos: Bool)? {
        if oferta.agotada { return ("Agotada", false) }
        guard let quedan = oferta.remainingQuantity, quedan > 0 else { return nil }
        if quedan >= pocosLugares { return (miles(quedan) + " disponibles", false) }
        return (quedan == 1 ? "Queda 1" : "Quedan \(quedan)", true)
    }

    /// «17,599», con comas de miles en cualquier teléfono.
    static func miles(_ n: Int) -> String {
        let formato = NumberFormatter()
        formato.locale = Locale(identifier: "es_MX")
        formato.numberStyle = .decimal
        return formato.string(from: NSNumber(value: n)) ?? String(n)
    }

    /// Los niveles de la leyenda, del más caro al más barato. Los lugares libres salen de las ofertas; la capacidad, de los asientos
    /// del mapa. Sin mapa no hay barra: solo precio y cuántos quedan.
    /// Los niveles del evento, del más caro al más barato (el orden de la leyenda y de los chips del plano).
    static func nivelesOrdenados(_ ofertas: [Oferta]) -> [CompradorNivel] {
        CompradorLogica.agruparZonas(ofertas).sorted { (a: CompradorNivel, b: CompradorNivel) -> Bool in
            if a.desde != b.desde { return a.desde > b.desde }
            return a.nombre < b.nombre
        }
    }

    static func niveles(ofertas: [Oferta], zonas: MapaZonas?) -> [V4NivelLeyenda] {
        var capacidadPorOferta: [String: Int] = [:]
        if let zonas {
            for zona in zonas.zonas {
                guard let id = zona.ofertaId, let n = zona.seccion.asientos?.cantidad, n > 0 else { continue }
                capacidadPorOferta[id, default: 0] += n
            }
        }
        let ordenados: [CompradorNivel] = nivelesOrdenados(ofertas)
        return ordenados.enumerated().map { (item: (offset: Int, element: CompradorNivel)) -> V4NivelLeyenda in
            let nivel: CompradorNivel = item.element
            let ofertasDelNivel: [Oferta] = nivel.zonas.map { (z: CompradorZona) -> Oferta in z.oferta }
            let restantes: [Int?] = ofertasDelNivel.map { (o: Oferta) -> Int? in o.agotada ? 0 : o.remainingQuantity }
            let libres: Int? = restantes.contains(where: { (r: Int?) -> Bool in r == nil }) ? nil : restantes.compactMap { (r: Int?) -> Int? in r }.reduce(0, +)
            let capacidades: [Int?] = ofertasDelNivel.map { (o: Oferta) -> Int? in capacidadPorOferta[o.id] }
            let capacidad: Int? = capacidades.contains(where: { (c: Int?) -> Bool in c == nil }) ? nil : capacidades.compactMap { (c: Int?) -> Int? in c }.reduce(0, +)
            return V4NivelLeyenda(
                nombre: nivel.nombre, puesto: item.offset, desde: nivel.desde,
                libres: libres, capacidad: capacidad, agotado: nivel.agotado,
                color: ofertasDelNivel.filter { (o: Oferta) -> Bool in !o.agotada }
                    .min { (a: Oferta, b: Oferta) -> Bool in a.allInPrice < b.allInPrice }
                    .flatMap { (o: Oferta) -> UInt32? in zonas?.colorDeZona(ofertaId: o.id) })
        }
    }
}
