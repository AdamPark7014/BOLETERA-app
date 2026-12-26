import Foundation

// Lógica pura de Inicio v4 (sin pantalla): se prueba sin simulador. Las reglas de negocio siguen viniendo del API; aquí solo se
// decide qué se enseña y con qué texto.

/// «Tu próximo evento»: el evento más cercano del que la cuenta tiene boletos vigentes.
struct V4ProximoEvento: Equatable {
    let eventoId: String
    let titulo: String
    let inicio: String?
    let recinto: String?
    /// Boletos vigentes de ese evento.
    let boletos: Int
    /// «Platea baja · Fila F», «3 zonas», «Admisión general».
    let ubicacion: String
    /// Días de calendario de México hasta el evento (0 = hoy).
    let dias: Int?

    var esHoy: Bool { dias == 0 }
}

/// Una categoría de la rejilla: su clave del API (la del filtro) y su módulo de diseño.
struct V4CategoriaItem: Identifiable, Equatable {
    let clave: String
    let modulo: V4Modulo

    var id: String { clave }
}

/// Lo que va en la franja horizontal y en la lista de abajo.
struct V4SeccionesInicio: Equatable {
    /// «Esta semana» (eventos de los próximos 7 días) o «Próximos eventos» si esta semana no hay.
    let tituloFranja: String
    let franja: [EventoCatalogo]
    /// El resto, sin repetir los de la franja.
    let resto: [EventoCatalogo]
    /// La franja es «Esta semana»: «Ver todo» pone ese filtro.
    let esSemana: Bool
}

enum V4InicioLogica {
    /// Cuántos eventos caben en la franja horizontal.
    static let maximoFranja = 8

    /// «Mañana 20:00» se queda en «Mañana» (la hora ya va en el renglón de abajo); una venta que abre conserva la suya.
    static func urgenciaSinHora(_ texto: String) -> String {
        for dia in ["Hoy", "Mañana"] where texto.range(of: "^" + dia + " [0-9]{2}:[0-9]{2}$", options: .regularExpression) != nil {
            return dia
        }
        return texto
    }

    /// Orden de la rejilla de categorías: el de la maqueta; lo que no esté en la lista va después.
    static let ordenDeCategorias: [String] = [
        "MUSIC", "SPORTS", "THEATER", "COMEDY", "FESTIVAL", "FAMILY", "CONFERENCE", "ARTS",
    ]

    // MARK: Próximo evento

    static func proximoEvento(carteras: [Wallet], ahora: Date) -> V4ProximoEvento? {
        for grupo in CompradorLogica.agruparBoletos(carteras, ahora: ahora) where !grupo.pasado {
            let vigentes: [WalletTicket] = grupo.boletos
                .map { (b: CompradorBoletoDeEvento) -> WalletTicket in b.boleto }
                .filter { (t: WalletTicket) -> Bool in t.esUtilizable }
            if vigentes.isEmpty || grupo.evento.cancelado { continue }
            return V4ProximoEvento(
                eventoId: grupo.evento.id,
                titulo: grupo.evento.title,
                inicio: grupo.evento.startsAt,
                recinto: CompradorLogica.recintoCorto(grupo.evento.venue),
                boletos: vigentes.count,
                ubicacion: ubicacion(vigentes),
                dias: Formato.diasDeCalendarioHasta(grupo.evento.startsAt, ahora: ahora, zona: Formato.zonaDelEvento(grupo.evento.timezone)))
        }
        return nil
    }

    /// «Platea baja · Fila F»; con boletos de varias zonas, «3 zonas»; sin fila de verdad, «Admisión general».
    static func ubicacion(_ boletos: [WalletTicket]) -> String {
        guard let primero = boletos.first else { return "" }
        let secciones: Set<String> = Set(boletos.compactMap { (t: WalletTicket) -> String? in t.section })
        if secciones.count > 1 { return "\(secciones.count) zonas" }
        var partes: [String] = []
        if let zona = CompradorBoletosLogica.zonaConNombre(primero.section) { partes.append(zona) }
        if CompradorBoletosLogica.esFilaDeAdmisionGeneral(primero.row) {
            partes.append("Admisión general")
        } else {
            let filas: Set<String> = Set(boletos.compactMap { (t: WalletTicket) -> String? in t.row })
            if filas.count == 1, let fila = filas.first {
                partes.append("Fila " + fila)
            } else if filas.count > 1 {
                partes.append("Varias filas")
            }
        }
        return partes.isEmpty ? "Admisión general" : partes.joined(separator: " · ")
    }

    /// Cuánto del anillo se llena: de vacío a lleno en la última de 30 días; hoy, completo.
    static func progresoDelAnillo(dias: Int?) -> Double {
        guard let dias else { return 0 }
        let ventana: Double = 30
        return min(1, max(0.06, 1 - Double(max(0, dias)) / ventana))
    }

    /// El número grande y su rótulo: «7 · días», «1 · día», «Hoy · 21:00».
    static func textoDelAnillo(dias: Int?, hora: String) -> (grande: String, chico: String) {
        guard let dias else { return ("", "") }
        if dias <= 0 { return ("Hoy", hora) }
        return (String(dias), dias == 1 ? "día" : "días")
    }

    // MARK: Fechas

    private static let cerrojo = NSLock()
    private static var formateadores: [String: DateFormatter] = [:]

    /// Da formato a una fecha en la zona de la Ciudad de México o, si se pide, en la del recinto.
    static func formatear(_ patron: String, _ fecha: Date, zona: TimeZone = Formato.calendarioMx.timeZone) -> String {
        cerrojo.lock()
        defer { cerrojo.unlock() }
        let clave: String = patron + "|" + zona.identifier
        let f: DateFormatter
        if let guardado = formateadores[clave] {
            f = guardado
        } else {
            f = DateFormatter()
            f.locale = Formato.idioma
            f.timeZone = zona
            f.dateFormat = patron
            formateadores[clave] = f
        }
        return f.string(from: fecha)
    }

    /// «sábado 20 de febrero» (día de la Ciudad de México).
    static func fechaDeHoy(_ ahora: Date) -> String {
        formatear("EEEE d 'de' MMMM", ahora)
    }

    /// «sáb 27 feb · 21:00», en minúsculas como en el diseño.
    static func fechaDelEvento(_ inicio: String?, zonaId: String? = nil) -> String {
        let texto: String = CompradorLogica.diaYHora(inicio, zona: Formato.zonaDelEvento(zonaId))
        return texto.lowercased()
    }

    // MARK: Categorías

    /// Las categorías que de verdad tiene la cartelera, en el orden del diseño.
    static func categorias(_ eventos: [EventoCatalogo]) -> [V4CategoriaItem] {
        let presentes: [String] = CarteleraLogica.categoriasPresentes(eventos)
        let conocidas: [String] = ordenDeCategorias.filter { (clave: String) -> Bool in presentes.contains(clave) }
        let otras: [String] = presentes.filter { (clave: String) -> Bool in !ordenDeCategorias.contains(clave) }
        return (conocidas + otras).map { (clave: String) -> V4CategoriaItem in
            V4CategoriaItem(clave: clave, modulo: V4Catalogos.categoria(clave))
        }
    }

    // MARK: Franja y lista

    static func secciones(_ base: [EventoCatalogo], ahora: Date) -> V4SeccionesInicio {
        let semana: [EventoCatalogo] = base.filter { (e: EventoCatalogo) -> Bool in
            CompradorLogica.esDeEstaSemana(e.startsAt, ahora: ahora)
        }
        let franja: [EventoCatalogo] = semana.isEmpty ? Array(base.prefix(maximoFranja)) : Array(semana.prefix(maximoFranja))
        let ids: Set<String> = Set(franja.map { (e: EventoCatalogo) -> String in e.id })
        let resto: [EventoCatalogo] = base.filter { (e: EventoCatalogo) -> Bool in !ids.contains(e.id) }
        return V4SeccionesInicio(
            tituloFranja: semana.isEmpty ? "Próximos eventos" : "Esta semana",
            franja: franja, resto: resto, esSemana: !semana.isEmpty)
    }

    /// El evento (de la lista del API) que corresponde a un evento de la cartera, si está.
    static func evento(id: String, en eventos: [EventoCatalogo]) -> EventoCatalogo? {
        eventos.first { (e: EventoCatalogo) -> Bool in e.id == id }
    }
}
