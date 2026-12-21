import Foundation

// Recordatorios de eventos: avisos locales del teléfono, sin servidor ni internet, uno un día antes y otro dos horas antes de cada
// evento del que la persona tiene boleto vigente. Esta parte es el plan y los textos (puro, con pruebas); el teléfono los programa
// en `UI/Comprador/RecordatoriosLocales.swift`. Gemelo de `data/Recordatorios.kt` de Android.

enum TipoDeRecordatorio: String, CaseIterable {
    case unDiaAntes = "1d"
    case dosHorasAntes = "2h"

    /// Cuánto antes del inicio avisa, en segundos.
    var anticipacion: TimeInterval {
        switch self {
        case .unDiaAntes: return 24 * 3600
        case .dosHorasAntes: return 2 * 3600
        }
    }
}

/// Un evento del que se recuerda algo: lo mínimo para programar y escribir el aviso. No guarda boletos ni claves.
struct EventoRecordable: Equatable {
    let id: String
    let titulo: String
    let inicio: Date
    /// La hora ya escrita («8:00 p. m.», hora de México): el formato es de la pantalla, no de este plan.
    let hora: String
    let recinto: String?
}

struct Recordatorio: Equatable {
    let evento: EventoRecordable
    let tipo: TipoDeRecordatorio
    let cuando: Date

    /// Estable por evento y tipo: reprogramar lo reemplaza en vez de duplicarlo.
    var identificador: String { "\(RecordatoriosLogica.prefijo)\(evento.id).\(tipo.rawValue)" }
}

/// Lo que se le pasa al calendario del teléfono para «Añadir al calendario».
struct EventoParaCalendario: Equatable, Identifiable {
    let id: String
    let titulo: String
    let inicio: Date
    let fin: Date
    let lugar: String?
    /// Segundos ANTES del inicio de cada alarma (positivos): un día y dos horas.
    let alarmas: [TimeInterval]
}

enum RecordatoriosLogica {
    /// Todos los avisos de esta función llevan este prefijo: así se borran sin tocar los de otra parte de la app.
    static let prefijo = "recordatorio."

    /// iOS guarda hasta 64 avisos locales pendientes; se dejan holgados 60 (los más cercanos).
    static let maximoProgramados = 60

    /// Un evento sin hora conocida dura esto en el calendario.
    static let duracionPorOmision: TimeInterval = 3 * 3600

    /// Los avisos que todavía están por venir, el más próximo primero. Un evento que ya empezó, o un aviso cuyo momento ya pasó, no se programa.
    static func plan(_ eventos: [EventoRecordable], ahora: Date) -> [Recordatorio] {
        var salida: [Recordatorio] = []
        for evento in eventos where evento.inicio > ahora {
            for tipo in TipoDeRecordatorio.allCases {
                let cuando: Date = evento.inicio.addingTimeInterval(-tipo.anticipacion)
                if cuando > ahora { salida.append(Recordatorio(evento: evento, tipo: tipo, cuando: cuando)) }
            }
        }
        return salida.sorted { (a: Recordatorio, b: Recordatorio) -> Bool in
            a.cuando == b.cuando ? a.identificador < b.identificador : a.cuando < b.cuando
        }
    }

    /// (título, texto) de la notificación.
    static func texto(_ r: Recordatorio) -> (titulo: String, cuerpo: String) {
        let lugar: String = r.evento.recinto.flatMap { (t: String) -> String? in
            let limpio: String = t.trimmingCharacters(in: .whitespacesAndNewlines)
            return limpio.isEmpty ? nil : " en " + limpio
        } ?? ""
        switch r.tipo {
        case .unDiaAntes:
            return (
                "Mañana: \(r.evento.titulo)",
                "Empieza a las \(r.evento.hora)\(lugar). Tu boleto ya está en la app y funciona sin señal."
            )
        case .dosHorasAntes:
            return (
                "En 2 horas: \(r.evento.titulo)",
                "Sal con tiempo\(lugar). Abre la app y ten tu boleto a la mano."
            )
        }
    }

    /// De la cartera a lo que se recuerda: solo eventos con al menos un boleto vigente, sin cancelar, que empiezan después de `ahora`.
    static func eventosRecordables(_ carteras: [Wallet], ahora: Date) -> [EventoRecordable] {
        var vistos = Set<String>()
        var salida: [EventoRecordable] = []
        for cartera in carteras {
            let evento: WalletEvent = cartera.event
            guard !evento.cancelado,
                  cartera.tickets.contains(where: { (b: WalletTicket) -> Bool in b.esUtilizable }),
                  let inicio = Formato.fecha(evento.startsAt), inicio > ahora,
                  vistos.insert(evento.id).inserted else { continue }
            // La hora del aviso es la del recinto («20:00 (hora de Cancún)» si no es de México), no la del teléfono.
            let zona: TimeZone = Formato.zonaDelEvento(evento.timezone)
            let nota: String = Formato.notaDeZona(zona, en: inicio).map { (n: String) -> String in " (" + n + ")" } ?? ""
            salida.append(EventoRecordable(
                id: evento.id, titulo: evento.title, inicio: inicio,
                hora: CompradorLogica.horaDe(evento.startsAt, zona: zona) + nota, recinto: evento.venue
            ))
        }
        return salida
    }

    /// El evento listo para el calendario; `nil` si no se conoce su fecha o ya se canceló.
    static func paraCalendario(_ evento: WalletEvent) -> EventoParaCalendario? {
        guard !evento.cancelado, let inicio = Formato.fecha(evento.startsAt) else { return nil }
        return EventoParaCalendario(
            id: evento.id,
            titulo: evento.title,
            inicio: inicio,
            fin: inicio.addingTimeInterval(duracionPorOmision),
            lugar: evento.venue,
            alarmas: TipoDeRecordatorio.allCases.map { (t: TipoDeRecordatorio) -> TimeInterval in t.anticipacion }
        )
    }
}
