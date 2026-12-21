import Foundation

/// Inicio del comprador (maqueta 01): un evento principal y una lista plana, sin carruseles ni pósters recortados. Puro, sin pantalla.
enum InicioMaquetaLogica {

    /// El evento principal de la portada: el primer destacado (con cartel y con lugares). `nil` si no hay eventos.
    static func principal(_ eventos: [EventoCatalogo]) -> EventoCatalogo? {
        CompradorLogica.elegirDestacados(eventos).first
    }

    /// La lista de abajo: todo lo que llega, menos el evento principal (que ya salió arriba), con los agotados al final.
    static func lista(_ eventos: [EventoCatalogo], sin principal: EventoCatalogo?) -> [EventoCatalogo] {
        let resto: [EventoCatalogo] = eventos.filter { (e: EventoCatalogo) -> Bool in e.id != principal?.id }
        return CompradorLogica.agotadosAlFinal(resto)
    }

    /// «Vie 25 dic · Arena Monterrey»: el día (sin hora) y el recinto corto; con uno solo de los dos, ese; sin ninguno, vacío.
    static func subtitulo(dia: String, recinto: String?) -> String {
        let lugar: String = (CompradorLogica.recintoCorto(recinto) ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        let fecha: String = dia.trimmingCharacters(in: .whitespacesAndNewlines)
        return [fecha, lugar].filter { (t: String) -> Bool in !t.isEmpty }.joined(separator: " · ")
    }

    static func subtitulo(_ evento: EventoCatalogo) -> String {
        subtitulo(dia: CompradorLogica.diaLargo(evento.startsAt, zona: Formato.zonaDelEvento(evento.timezone)), recinto: evento.venueName)
    }

    /// El sobretítulo dorado de la tarjeta principal: «HOY · 20:00», «MAÑANA · 20:00» o «SÁB 20 DIC · 20:00». Si la venta
    /// todavía no abre, «VENTA ABRE HOY 11:00» (lo que de verdad importa para comprar).
    static func sobretitulo(_ evento: EventoCatalogo, ahora: Date) -> String {
        if let venta = CompradorLogica.etiquetaVenta(evento.salesStartAt, ahora: ahora, zona: Formato.zonaDelEvento(evento.timezone)) {
            return venta.uppercased()
        }
        if let urgencia = CompradorLogica.etiquetaUrgencia(evento, ahora: ahora) {
            // «Hoy 20:00» → «HOY · 20:00»: el punto medio separa el día de la hora, como en la fecha larga.
            for dia in ["Hoy ", "Mañana "] where urgencia.hasPrefix(dia) {
                let hora: String = String(urgencia.dropFirst(dia.count))
                return (dia.trimmingCharacters(in: .whitespaces) + " · " + hora).uppercased()
            }
        }
        return CompradorLogica.diaYHora(evento.startsAt, zona: Formato.zonaDelEvento(evento.timezone)).uppercased()
    }

    /// «Venta abre vie 19 · 11:00» para las filas de una preventa; `nil` si la venta ya abrió.
    static func avisoDeVenta(_ evento: EventoCatalogo, ahora: Date) -> String? {
        CompradorLogica.etiquetaVenta(evento.salesStartAt, ahora: ahora, zona: Formato.zonaDelEvento(evento.timezone))
    }
}
