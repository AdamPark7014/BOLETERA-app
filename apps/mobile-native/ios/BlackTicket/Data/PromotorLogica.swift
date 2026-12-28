import Foundation

// Lógica pura de la interfaz Promotor: porcentajes, textos, fechas, selección de evento, archivo temporal del CSV.
// Nada aquí toca la red ni la pantalla, para poder probarlo (`BlackTicketTests/PromotorTests.swift`).

// MARK: Ajustes

enum PromotorAjustes {
    /// Último evento elegido (preferencia, no secreta). UserDefaults, no el llavero.
    static let claveEvento = "promotor.eventoElegido"
    /// Cada cuánto se vuelve a pedir el resumen mientras la pestaña está a la vista.
    static let segundosRefresco = 30
    /// Un resumen más nuevo que esto no se vuelve a pedir al cambiar de pestaña.
    static let segundosFrescura: TimeInterval = 8
    /// Cada cuánto se vuelve a pedir la lista de eventos mientras la app está a la vista: así un evento que el
    /// equipo acaba de darte aparece solo, sin cerrar la app.
    static let segundosRefrescoEventos = 60
}

// MARK: Cálculos

enum PromotorCalculo {

    /// Porcentaje entero de `parte` sobre `total`, de 0 a 100. Sin total (0 o negativo) es 0: nunca divide entre cero.
    /// Delega en `Formato.pct`, la única función de porcentaje de la app (la misma que usa el admin).
    static func porcentaje(_ parte: Int, de total: Int) -> Int {
        Formato.pct(parte: parte, total: total)
    }

    /// Fracción de 0 a 1 para anillos y barras. Sin total es 0.
    static func fraccion(_ parte: Int, de total: Int) -> Double {
        guard total > 0, parte > 0 else { return 0 }
        return min(1, max(0, Double(parte) / Double(total)))
    }

    /// Vendidos que todavía no entran. Nunca negativo (si hubiera más escaneados que vendidos, es 0).
    static func porEntrar(vendidos: Int, adentro: Int) -> Int {
        max(0, vendidos - adentro)
    }
}

// MARK: Textos

enum PromotorEstados {
    /// Texto del estado del evento, en palabras de la operación (mismo criterio que Android).
    static func etiqueta(_ estado: String) -> String {
        switch estado.uppercased() {
        case "DRAFT": return "Borrador"
        case "SCHEDULED": return "En venta"
        case "LIVE": return "En vivo"
        case "COMPLETED": return "Terminado"
        case "CANCELLED": return "Cancelado"
        case "RESCHEDULED": return "Reprogramado"
        default: return "Sin estado"
        }
    }

    /// Ya pasó o se canceló: no cuenta como «próximo».
    static func esTerminado(_ estado: String) -> Bool {
        let e = estado.uppercased()
        return e == "COMPLETED" || e == "CANCELLED"
    }
}

enum PromotorTexto {
    /// «Auditorio Nacional · Puebla», sin partes vacías.
    static func lugar(sede: String?, ciudad: String?) -> String {
        [sede, ciudad]
            .compactMap { $0 }
            .filter { !$0.isEmpty }
            .joined(separator: " · ")
    }

    /// «1 boleto» o «3 boletos».
    static func boletos(_ n: Int) -> String {
        n == 1 ? "1 boleto" : "\(Formato.entero(n)) boletos"
    }

    /// «1 orden» o «3 órdenes».
    static func ordenes(_ n: Int) -> String {
        n == 1 ? "1 orden" : "\(Formato.entero(n)) órdenes"
    }
}

enum PromotorTiempo {
    /// «Actualizado hace 12 s». Sin datos todavía, «Sin actualizar».
    static func haceTexto(desde: Date?, ahora: Date) -> String {
        guard let desde else { return "Sin actualizar" }
        let segundos = max(0, Int(ahora.timeIntervalSince(desde)))
        if segundos < 5 { return "Actualizado justo ahora" }
        if segundos < 60 { return "Actualizado hace \(segundos) s" }
        let minutos = segundos / 60
        if minutos < 60 { return "Actualizado hace \(minutos) min" }
        return "Actualizado hace \(minutos / 60) h"
    }
}

// MARK: Fechas de la gráfica

enum PromotorFechas {

    /// «2026-12-12» -> las 12 del día en el calendario dado. El servidor ya manda el día de México; aquí se arma
    /// con la hora de pared del teléfono para que ninguna zona horaria lo corra a otro día en la gráfica.
    static func fechaDelDia(_ texto: String?, calendario: Calendar = .current) -> Date? {
        guard let texto, texto.count >= 10 else { return nil }
        let partes = texto.prefix(10).split(separator: "-")
        guard partes.count == 3,
              let anio = Int(partes[0]), let mes = Int(partes[1]), let dia = Int(partes[2]),
              anio >= 1970, (1...12).contains(mes), (1...31).contains(dia) else { return nil }
        var componentes = DateComponents()
        componentes.year = anio
        componentes.month = mes
        componentes.day = dia
        componentes.hour = 12
        guard let fecha = calendario.date(from: componentes) else { return nil }
        // «2026-02-31» no existe: el calendario lo corre a marzo. Se rechaza.
        let leidos = calendario.dateComponents([.year, .month, .day], from: fecha)
        guard leidos.year == anio, leidos.month == mes, leidos.day == dia else { return nil }
        return fecha
    }

    /// «sáb 12 dic». Si el texto no es una fecha, lo devuelve tal cual.
    static func etiquetaDia(_ texto: String?, calendario: Calendar = .current) -> String {
        guard let fecha = fechaDelDia(texto, calendario: calendario) else { return texto ?? "" }
        let formateador = DateFormatter()
        formateador.locale = Formato.idioma
        formateador.timeZone = calendario.timeZone
        formateador.setLocalizedDateFormatFromTemplate("EEE d MMM")
        return Formato.corta(formateador.string(from: fecha))
    }
}

// MARK: Gráfica de ventas por día

/// Qué se grafica: boletos o ingreso.
enum PromotorMetrica: String, CaseIterable, Identifiable, Hashable {
    case boletos
    case ingreso

    var id: String { rawValue }

    var titulo: String {
        switch self {
        case .boletos: return "Boletos"
        case .ingreso: return "Ingreso"
        }
    }

    func valor(de dia: PromotorDia) -> Double {
        switch self {
        case .boletos: return Double(dia.boletos)
        case .ingreso: return dia.ingreso
        }
    }
}

struct PromotorPuntoDia: Identifiable, Equatable {
    let id: String
    let fecha: Date
    let valor: Double
}

enum PromotorGrafica {
    /// Los últimos `limite` días con fecha válida, de más viejo a más nuevo. Un día con fecha rota se salta.
    static func puntos(
        dias: [PromotorDia],
        metrica: PromotorMetrica,
        limite: Int = 30,
        calendario: Calendar = .current
    ) -> [PromotorPuntoDia] {
        var salida: [PromotorPuntoDia] = []
        for dia in dias {
            guard let fecha = PromotorFechas.fechaDelDia(dia.dia, calendario: calendario) else { continue }
            salida.append(PromotorPuntoDia(id: dia.dia, fecha: fecha, valor: metrica.valor(de: dia)))
        }
        salida.sort { (a: PromotorPuntoDia, b: PromotorPuntoDia) -> Bool in a.fecha < b.fecha }
        return Array(salida.suffix(max(0, limite)))
    }

    /// Los días de calendario seguidos, con cero donde no hubo venta: al menos siete y a lo más `limite`. Terminan hoy; si la última
    /// venta fue hace más de una semana (un evento pasado), terminan ese día. Sin ninguna venta, nada.
    static func calendarioSeguido(
        _ puntos: [PromotorPuntoDia],
        hoy: Date,
        limite: Int = 30,
        calendario: Calendar = .current
    ) -> [PromotorPuntoDia] {
        guard let primero = puntos.first, let ultimo = puntos.last,
              let hoyAlMediodia = calendario.date(bySettingHour: 12, minute: 0, second: 0, of: hoy) else { return puntos }
        let desdeLaUltima: Int = calendario.dateComponents([.day], from: ultimo.fecha, to: hoyAlMediodia).day ?? 0
        let fin: Date = (0...6).contains(desdeLaUltima) ? hoyAlMediodia : ultimo.fecha
        let cubiertos: Int = (calendario.dateComponents([.day], from: primero.fecha, to: fin).day ?? 0) + 1
        let cuantos: Int = min(max(7, cubiertos), max(7, limite))
        var porDia: [Date: PromotorPuntoDia] = [:]
        for punto in puntos { porDia[calendario.startOfDay(for: punto.fecha)] = punto }
        var salida: [PromotorPuntoDia] = []
        for atras in stride(from: cuantos - 1, through: 0, by: -1) {
            guard let dia = calendario.date(byAdding: .day, value: -atras, to: fin) else { continue }
            let inicio: Date = calendario.startOfDay(for: dia)
            salida.append(porDia[inicio] ?? PromotorPuntoDia(id: "vacio-\(Int(inicio.timeIntervalSince1970))", fecha: dia, valor: 0))
        }
        return salida
    }
}

// MARK: Selección de evento

enum PromotorSeleccion {
    private static let seisHoras: TimeInterval = 6 * 3600

    /// Separa «próximos» (no terminados y que empezaron hace menos de 6 h o aún no empiezan) de «pasados».
    /// Sin fecha entendible cuenta como próximo para no esconderlo. Próximos del más cercano al más lejano;
    /// pasados del más reciente al más viejo.
    static func separar(
        _ lista: [PromotorEvento],
        ahora: Date
    ) -> (proximos: [PromotorEvento], pasados: [PromotorEvento]) {
        let limite = ahora.addingTimeInterval(-seisHoras)
        var proximos: [PromotorEvento] = []
        var pasados: [PromotorEvento] = []
        for evento in lista {
            let esProximo: Bool
            if evento.terminado {
                esProximo = false
            } else if let inicio = evento.inicio {
                esProximo = inicio >= limite
            } else {
                esProximo = true
            }
            if esProximo {
                proximos.append(evento)
            } else {
                pasados.append(evento)
            }
        }
        proximos.sort { (a: PromotorEvento, b: PromotorEvento) -> Bool in
            (a.inicio ?? Date.distantFuture) < (b.inicio ?? Date.distantFuture)
        }
        pasados.sort { (a: PromotorEvento, b: PromotorEvento) -> Bool in
            (a.inicio ?? Date.distantPast) > (b.inicio ?? Date.distantPast)
        }
        return (proximos, pasados)
    }

    /// El evento que se ve: el elegido si sigue en la lista, o el próximo más cercano, o el primero.
    /// Con un solo evento siempre es ese. Lista vacía: `nil`.
    static func eventoActual(lista: [PromotorEvento], elegido: String?, ahora: Date) -> PromotorEvento? {
        if let elegido, let encontrado = lista.first(where: { $0.id == elegido }) {
            return encontrado
        }
        if let proximo = separar(lista, ahora: ahora).proximos.first {
            return proximo
        }
        return lista.first
    }
}

// MARK: Rutas del API

enum PromotorRutas {
    static let eventos = "promoter/events"

    static func resumen(_ eventoId: String) -> String {
        "promoter/events/\(segmento(eventoId))/summary"
    }

    /// Ventas por tipo de comprador (adulto, niño, INAPAM…) y por zona.
    static func tiposDeComprador(_ eventoId: String) -> String {
        "promoter/events/\(segmento(eventoId))/buyer-types"
    }

    /// Cada zona por canal, tipo de comprador y día.
    static func cruce(_ eventoId: String) -> String {
        "promoter/events/\(segmento(eventoId))/sales-matrix"
    }

    static func ventasCsv(_ eventoId: String) -> String {
        "promoter/events/\(segmento(eventoId))/sales.csv"
    }

    /// El id va como un solo tramo de la ruta: se escapa todo lo que no sea letra, número o `-._~`.
    static func segmento(_ id: String) -> String {
        var permitidos = CharacterSet.alphanumerics
        permitidos.insert(charactersIn: "-._~")
        return id.addingPercentEncoding(withAllowedCharacters: permitidos) ?? id
    }
}

// MARK: Archivo temporal del CSV de ventas

enum PromotorArchivoError: Error, Equatable {
    case vacio
    case noSePudoGuardar

    var mensaje: String {
        switch self {
        case .vacio:
            return "El servidor mandó un archivo vacío. Inténtalo de nuevo."
        case .noSePudoGuardar:
            return "No se pudo preparar el archivo en este teléfono. Revisa que tengas espacio libre."
        }
    }
}

/// Datos personales: el CSV del servidor trae solo `Orden` (folio público), fecha, zona, boletos e importe
/// (`salesCsv`, promoter-portal.service.ts L254-298); nunca nombre, correo ni teléfono del comprador. El nombre del
/// archivo lleva solo el slug público del evento y el día. Vive en la carpeta temporal de la app, no en una permanente.
enum PromotorArchivos {

    /// Solo `a-z`, `0-9` y guiones, sin acentos, sin guiones al inicio, al final ni repetidos, máximo 48. Sin nada: «evento».
    static func limpiarSlug(_ texto: String?) -> String {
        let base = (texto ?? "")
            .folding(options: [.diacriticInsensitive, .caseInsensitive], locale: Locale(identifier: "en_US_POSIX"))
            .lowercased()
        var salida = ""
        var ultimoFueGuion = true
        for escalar in base.unicodeScalars {
            let v = escalar.value
            let esLetraONumero = (v >= 97 && v <= 122) || (v >= 48 && v <= 57)
            if esLetraONumero {
                salida.unicodeScalars.append(escalar)
                ultimoFueGuion = false
            } else if !ultimoFueGuion {
                salida.append("-")
                ultimoFueGuion = true
            }
        }
        var corto = String(salida.prefix(48))
        while corto.hasSuffix("-") { corto.removeLast() }
        return corto.isEmpty ? "evento" : corto
    }

    /// Día de México «yyyy-MM-dd» (a las 7 p. m. allá ya es «mañana» en UTC).
    static func diaMexico(_ fecha: Date) -> String {
        let formateador = DateFormatter()
        formateador.locale = Locale(identifier: "en_US_POSIX")
        formateador.calendar = Calendar(identifier: .gregorian)
        formateador.timeZone = Formato.zona
        formateador.dateFormat = "yyyy-MM-dd"
        return formateador.string(from: fecha)
    }

    /// «ventas-<slug>-<yyyy-MM-dd>.csv». Usa el slug del evento; si no hay, el título.
    static func nombreVentas(slug: String?, titulo: String?, ahora: Date = Date()) -> String {
        let origen: String? = (slug ?? "").isEmpty ? titulo : slug
        return "ventas-\(limpiarSlug(origen))-\(diaMexico(ahora)).csv"
    }

    /// Escribe los bytes tal cual (con el BOM del servidor, para que Excel lea bien los acentos) en la carpeta
    /// temporal. Solo se usa el último tramo del nombre, así que `../` no saca el archivo de la carpeta.
    static func escribirTemporal(
        _ datos: Data,
        nombre: String,
        en carpeta: URL = FileManager.default.temporaryDirectory
    ) throws -> URL {
        guard !datos.isEmpty else { throw PromotorArchivoError.vacio }
        let limpio = NSString(string: nombre).lastPathComponent
        guard !limpio.isEmpty, limpio != ".", limpio != ".." else { throw PromotorArchivoError.noSePudoGuardar }
        let destino = carpeta.appendingPathComponent(limpio, isDirectory: false)
        do {
            if FileManager.default.fileExists(atPath: destino.path) {
                try FileManager.default.removeItem(at: destino)
            }
            try datos.write(to: destino, options: [.atomic])
        } catch {
            throw PromotorArchivoError.noSePudoGuardar
        }
        return destino
    }

    /// Borra el archivo ya. Un archivo que no existe no es error.
    static func borrar(_ url: URL) {
        try? FileManager.default.removeItem(at: url)
    }

    /// Borra el archivo un poco después de cerrar la hoja de compartir: AirDrop o Mail todavía pueden estar
    /// leyéndolo en ese momento.
    static func borrarDespues(_ url: URL, segundos: Int = 120) {
        Task.detached(priority: .utility) {
            try? await Task.sleep(nanoseconds: UInt64(max(1, segundos)) * 1_000_000_000)
            try? FileManager.default.removeItem(at: url)
        }
    }
}

/// Baja el CSV de ventas del servidor y lo deja listo en un archivo temporal.
enum PromotorExportador {
    static func prepararVentas(
        api: ApiClient,
        eventoId: String,
        slug: String?,
        titulo: String?,
        ahora: Date = Date()
    ) async throws -> URL {
        let datos = try await api.get(PromotorRutas.ventasCsv(eventoId))
        let nombre = PromotorArchivos.nombreVentas(slug: slug, titulo: titulo, ahora: ahora)
        return try PromotorArchivos.escribirTemporal(datos, nombre: nombre)
    }
}
