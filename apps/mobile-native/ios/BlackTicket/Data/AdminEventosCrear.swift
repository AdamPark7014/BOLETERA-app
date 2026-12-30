import Foundation
import UIKit

// M-EVENTOS (iOS) · crear eventos desde la app, a mano o con IA. Es la misma lógica que Android (`AdminEventos.kt`):
//  - GET  admin/venues              los recintos de la organización (aforo, zona horaria y si ya tienen mapa)
//  - POST events/ai/draft           {text?, image?{data, mediaType}} → el borrador del evento (no guarda nada)
//  - POST events/ai/create          el borrador revisado → el evento en BORRADOR con todas sus zonas (nunca a la venta)
//  - POST events/ai/:id/poster      {poster?, photo?} → arma el arte (3:4 y portada) del evento
// Las fechas del borrador son locales de ESE recinto, sin zona («2027-03-14T20:00»): el servidor las convierte con la zona del
// recinto. Todo lo que es una regla, una cuenta o un cuerpo de petición sale de funciones puras de este archivo, con sus pruebas;
// las pantallas solo dibujan.

// MARK: Lectores pequeños de JSON

/// Lee las respuestas del API con la misma tolerancia que Android: un dato que falta o llega nulo es «vacío», nunca un error.
enum AdminEvJSON {
    static func objeto(_ datos: Data) -> [String: Any]? {
        (try? JSONSerialization.jsonObject(with: datos)) as? [String: Any]
    }

    /// Un cuerpo puede venir como arreglo o envuelto en `{data: [...]}` o `{items: [...]}`.
    static func arreglo(_ datos: Data) -> [[String: Any]] {
        guard let crudo = try? JSONSerialization.jsonObject(with: datos) else { return [] }
        if let lista = crudo as? [Any] { return lista.compactMap { (e: Any) -> [String: Any]? in e as? [String: Any] } }
        if let o = crudo as? [String: Any] {
            if let lista = o["data"] as? [Any] { return lista.compactMap { (e: Any) -> [String: Any]? in e as? [String: Any] } }
            if let lista = o["items"] as? [Any] { return lista.compactMap { (e: Any) -> [String: Any]? in e as? [String: Any] } }
        }
        return []
    }

    static func texto(_ o: [String: Any]?, _ llave: String) -> String {
        guard let v = o?[llave], !(v is NSNull) else { return "" }
        if let s = v as? String { return s.trimmingCharacters(in: .whitespacesAndNewlines) }
        if let n = v as? NSNumber { return n.stringValue }
        return ""
    }

    static func numero(_ o: [String: Any]?, _ llave: String) -> Double? {
        guard let v = o?[llave], !(v is NSNull) else { return nil }
        if let n = v as? NSNumber {
            let d: Double = n.doubleValue
            return d.isFinite ? d : nil
        }
        if let s = v as? String, let d = Double(s.trimmingCharacters(in: .whitespacesAndNewlines)), d.isFinite { return d }
        return nil
    }

    static func entero(_ o: [String: Any]?, _ llave: String) -> Int? {
        guard let d = numero(o, llave), abs(d) < 1_000_000_000_000 else { return nil }
        return Int(d)
    }

    static func booleano(_ o: [String: Any]?, _ llave: String, siFalta: Bool) -> Bool {
        guard let v = o?[llave], !(v is NSNull) else { return siFalta }
        if let n = v as? NSNumber { return n.boolValue }
        if let s = v as? String { return s.lowercased() == "true" }
        return siFalta
    }

    static func objeto(_ o: [String: Any]?, _ llave: String) -> [String: Any]? {
        o?[llave] as? [String: Any]
    }

    static func lista(_ o: [String: Any]?, _ llave: String) -> [[String: Any]] {
        guard let crudo = o?[llave] as? [Any] else { return [] }
        return crudo.compactMap { (e: Any) -> [String: Any]? in e as? [String: Any] }
    }

    static func textos(_ o: [String: Any]?, _ llave: String) -> [String] {
        guard let crudo = o?[llave] as? [Any] else { return [] }
        var salida: [String] = []
        for e in crudo {
            var t: String = ""
            if let s = e as? String { t = s.trimmingCharacters(in: .whitespacesAndNewlines) }
            else if let n = e as? NSNumber { t = n.stringValue }
            if !t.isEmpty { salida.append(t) }
        }
        return salida
    }

    /// El dinero del API puede llegar como texto («720.00») o como número.
    static func dinero(_ o: [String: Any]?, _ llave: String) -> Double {
        numero(o, llave) ?? 0
    }

    /// El valor si lo hay y `null` de JSON si no.
    static func valor(_ texto: String?) -> Any {
        if let texto { return texto }
        return NSNull()
    }

    static func valor(_ numero: Int?) -> Any {
        if let numero { return numero }
        return NSNull()
    }

    /// Un valor opcional de JSON: el texto si lo hay y `null` si no (así el servidor borra el dato).
    static func valorONulo(_ texto: String?) -> Any {
        let limpio: String = (texto ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        if limpio.isEmpty { return NSNull() }
        return limpio
    }
}

// MARK: Fechas locales («2027-03-14T20:00»)

/// Un día y una hora sin zona, como los espera el API de eventos con IA.
struct AdminEvMomento: Equatable {
    let anio: Int
    let mes: Int
    let dia: Int
    let hora: Int
    let minuto: Int

    var texto: String {
        String(format: "%04d-%02d-%02dT%02d:%02d", anio, mes, dia, hora, minuto)
    }
}

/// Las fechas de un evento se piensan en la hora DEL RECINTO (Tijuana o Cancún no son Ciudad de México): aquí se escriben y se
/// leen sin zona, y solo al hablar con las rutas que piden un instante se convierten con la zona del recinto.
enum AdminEvFecha {
    static let zonaPorOmision = "America/Mexico_City"
    private static let dias: [String] = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"]
    private static let meses: [String] = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"]

    /// La cuenta de días y semanas se hace en UTC: un texto sin zona no tiene horario de verano que lo mueva.
    private static var calendarioUTC: Calendar {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = TimeZone(secondsFromGMT: 0) ?? TimeZone.current
        return c
    }

    private static func numero(_ c: [Character], _ desde: Int, _ hasta: Int) -> Int? {
        let trozo: [Character] = Array(c[desde..<hasta])
        for letra in trozo where !(letra >= "0" && letra <= "9") { return nil }
        return Int(String(trozo))
    }

    static func diasDelMes(anio: Int, mes: Int) -> Int {
        var partes = DateComponents()
        partes.year = anio
        partes.month = min(max(mes, 1), 12)
        partes.day = 1
        guard let primero = calendarioUTC.date(from: partes), let rango = calendarioUTC.range(of: .day, in: .month, for: primero) else {
            return 31
        }
        return rango.count
    }

    /// El momento de un texto «AAAA-MM-DDTHH:mm»; `nil` si no es una fecha y hora que existan.
    static func partes(_ texto: String?) -> AdminEvMomento? {
        let limpio: String = (texto ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        let c: [Character] = Array(limpio)
        guard c.count == 16, c[4] == "-", c[7] == "-", c[10] == "T", c[13] == ":" else { return nil }
        guard let anio = numero(c, 0, 4), let mes = numero(c, 5, 7), let dia = numero(c, 8, 10),
              let hora = numero(c, 11, 13), let minuto = numero(c, 14, 16) else { return nil }
        if mes < 1 || mes > 12 || hora < 0 || hora > 23 || minuto < 0 || minuto > 59 { return nil }
        if dia < 1 || dia > diasDelMes(anio: anio, mes: mes) { return nil }
        return AdminEvMomento(anio: anio, mes: mes, dia: dia, hora: hora, minuto: minuto)
    }

    static func esValida(_ texto: String?) -> Bool { partes(texto) != nil }

    private static func fecha(_ m: AdminEvMomento) -> Date? {
        var p = DateComponents()
        p.year = m.anio
        p.month = m.mes
        p.day = m.dia
        p.hour = m.hora
        p.minute = m.minuto
        return calendarioUTC.date(from: p)
    }

    /// 0 = domingo … 6 = sábado.
    static func diaDeLaSemana(_ m: AdminEvMomento) -> Int {
        guard let f = fecha(m) else { return 0 }
        return calendarioUTC.component(.weekday, from: f) - 1
    }

    /// «20:00».
    static func hora24(hora: Int, minuto: Int) -> String {
        String(format: "%02d:%02d", hora, minuto)
    }

    /// «sáb 14 mar 2027 · 20:00»; vacío si el texto no es una fecha.
    static func etiqueta(_ texto: String?) -> String {
        guard let m = partes(texto) else { return "" }
        return "\(dias[diaDeLaSemana(m)]) \(m.dia) \(meses[m.mes - 1]) \(m.anio) · \(hora24(hora: m.hora, minuto: m.minuto))"
    }

    /// «sáb 14 mar»: el día sin año ni hora.
    static func etiquetaDelDia(_ texto: String?) -> String {
        guard let m = partes(texto) else { return "" }
        return "\(dias[diaDeLaSemana(m)]) \(m.dia) \(meses[m.mes - 1])"
    }

    /// «20:00».
    static func etiquetaDeLaHora(_ texto: String?) -> String {
        guard let m = partes(texto) else { return "" }
        return hora24(hora: m.hora, minuto: m.minuto)
    }

    /// Mueve el momento `minutos` (negativos hacia atrás); `nil` si el texto no es una fecha.
    static func sumarMinutos(_ texto: String?, _ minutos: Int) -> String? {
        guard let m = partes(texto), let f = fecha(m) else { return nil }
        let nueva: Date = f.addingTimeInterval(TimeInterval(minutos) * 60)
        let c: DateComponents = calendarioUTC.dateComponents([.year, .month, .day, .hour, .minute], from: nueva)
        return AdminEvMomento(
            anio: c.year ?? m.anio, mes: c.month ?? m.mes, dia: c.day ?? m.dia, hora: c.hour ?? m.hora, minuto: c.minute ?? m.minuto
        ).texto
    }

    static func sumarDias(_ texto: String?, _ dias: Int) -> String? { sumarMinutos(texto, dias * 24 * 60) }

    /// La zona pedida si existe; si no, la de Ciudad de México (nunca GMT por un nombre mal escrito).
    static func zona(_ id: String?) -> TimeZone {
        let limpio: String = (id ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        if !limpio.isEmpty, let z = TimeZone(identifier: limpio) { return z }
        return TimeZone(identifier: zonaPorOmision) ?? TimeZone.current
    }

    /// Qué hora local es `instante` en esa zona.
    static func ahoraEn(_ instante: Date, zonaId: String?) -> String {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = zona(zonaId)
        let p: DateComponents = c.dateComponents([.year, .month, .day, .hour, .minute], from: instante)
        return AdminEvMomento(
            anio: p.year ?? 1970, mes: p.month ?? 1, dia: p.day ?? 1, hora: p.hour ?? 0, minuto: p.minute ?? 0
        ).texto
    }

    // MARK: Instantes ISO

    private static let lectorConFraccion: ISO8601DateFormatter = {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return f
    }()

    private static let lectorSinFraccion: ISO8601DateFormatter = {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime]
        return f
    }()

    /// El instante de un texto ISO («2027-03-15T02:00:00.000Z»); `nil` si no se entiende.
    static func instante(_ iso: String?) -> Date? {
        let limpio: String = (iso ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        if limpio.isEmpty { return nil }
        return lectorConFraccion.date(from: limpio) ?? lectorSinFraccion.date(from: limpio)
    }

    static func isoUtc(_ instante: Date) -> String { lectorConFraccion.string(from: instante) }

    /// El instante ISO pasado a la hora local del recinto.
    static func deIsoUtc(_ iso: String?, zonaId: String?) -> String? {
        guard let i = instante(iso) else { return nil }
        return ahoraEn(i, zonaId: zonaId)
    }

    /// La hora local del recinto pasada a instante ISO en UTC, como lo piden las rutas de edición.
    static func aIsoUtc(_ texto: String?, zonaId: String?) -> String? {
        guard let m = partes(texto) else { return nil }
        var c = Calendar(identifier: .gregorian)
        c.timeZone = zona(zonaId)
        var p = DateComponents()
        p.year = m.anio
        p.month = m.mes
        p.day = m.dia
        p.hour = m.hora
        p.minute = m.minuto
        p.second = 0
        guard let f = c.date(from: p) else { return nil }
        return isoUtc(f)
    }

    /// Para un evento nuevo: dentro de 30 días a las 8:00 p. m., hora del recinto.
    static func sugerida(ahora: Date, zonaId: String?) -> String {
        guard let hoy = partes(ahoraEn(ahora, zonaId: zonaId)) else { return "" }
        return sumarDias(AdminEvMomento(anio: hoy.anio, mes: hoy.mes, dia: hoy.dia, hora: 20, minuto: 0).texto, 30) ?? ""
    }

    /// La fecha de un campo de fecha de iOS (`DatePicker`) escrita como texto local, y al revés. El `DatePicker` trabaja en la zona
    /// del recinto, así que se arma con su calendario.
    static func aFecha(_ texto: String?, zonaId: String?) -> Date? {
        guard let m = partes(texto) else { return nil }
        var c = Calendar(identifier: .gregorian)
        c.timeZone = zona(zonaId)
        var p = DateComponents()
        p.year = m.anio
        p.month = m.mes
        p.day = m.dia
        p.hour = m.hora
        p.minute = m.minuto
        return c.date(from: p)
    }

    static func deFecha(_ fecha: Date, zonaId: String?) -> String { ahoraEn(fecha, zonaId: zonaId) }
}

// MARK: Categorías

struct AdminEvCategoria: Equatable, Identifiable {
    let clave: String
    let etiqueta: String
    var id: String { clave }
}

enum AdminEvCategorias {
    /// Las mismas once que el panel web.
    static let todas: [AdminEvCategoria] = [
        AdminEvCategoria(clave: "MUSIC", etiqueta: "Música"),
        AdminEvCategoria(clave: "SPORTS", etiqueta: "Deportes"),
        AdminEvCategoria(clave: "THEATER", etiqueta: "Teatro"),
        AdminEvCategoria(clave: "COMEDY", etiqueta: "Comedia"),
        AdminEvCategoria(clave: "CONFERENCE", etiqueta: "Conferencia"),
        AdminEvCategoria(clave: "WORKSHOP", etiqueta: "Taller"),
        AdminEvCategoria(clave: "FESTIVAL", etiqueta: "Festival"),
        AdminEvCategoria(clave: "FAMILY", etiqueta: "Familiar"),
        AdminEvCategoria(clave: "STANDUP", etiqueta: "Stand-up"),
        AdminEvCategoria(clave: "CINEMA", etiqueta: "Cine"),
        AdminEvCategoria(clave: "OTHER", etiqueta: "Otro"),
    ]

    static func etiqueta(_ clave: String?) -> String {
        let buscada: String = (clave ?? "").uppercased()
        if let c = todas.first(where: { (c: AdminEvCategoria) -> Bool in c.clave == buscada }) { return c.etiqueta }
        let limpia: String = (clave ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        return limpia.isEmpty ? "Otro" : limpia
    }
}

// MARK: Recintos para elegir

/// Un recinto de la organización, con lo que hace falta para elegirlo: aforo (tope del cupo), zona horaria y si ya tiene mapa.
struct AdminEvRecinto: Equatable, Identifiable {
    let id: String
    let nombre: String
    let ciudad: String
    let aforo: Int
    let zonaHoraria: String
    /// Secciones del mapa de butacas; 0 = el recinto no tiene mapa.
    let secciones: Int
    /// DRAFT, REVIEW, PUBLISHED… del primer mapa; `nil` si no hay.
    let estadoDelMapa: String?

    var tieneMapa: Bool { secciones > 0 }

    /// «Monterrey · 8,000 lugares».
    var subtitulo: String {
        var partes: [String] = []
        if !ciudad.isEmpty { partes.append(ciudad) }
        if aforo > 0 { partes.append("\(Formato.entero(aforo)) lugares") }
        return partes.joined(separator: " · ")
    }

    /// Lo que se dice del mapa: «Mapa de 12 secciones» o «Sin mapa».
    var textoDelMapa: String {
        if !tieneMapa { return "Sin mapa" }
        return secciones == 1 ? "Mapa de 1 sección" : "Mapa de \(secciones) secciones"
    }

    static func lista(_ datos: Data) -> [AdminEvRecinto] {
        AdminEvJSON.arreglo(datos).compactMap { (o: [String: Any]) -> AdminEvRecinto? in
            let id: String = AdminEvJSON.texto(o, "id")
            if id.isEmpty { return nil }
            let capas: [[String: Any]] = AdminEvJSON.lista(o, "layouts")
            var secciones: Int = 0
            for capa in capas {
                let n: Int = AdminEvJSON.entero(AdminEvJSON.objeto(capa, "_count"), "sections") ?? 0
                if n > secciones { secciones = n }
            }
            let nombre: String = AdminEvJSON.texto(o, "name")
            let zona: String = AdminEvJSON.texto(o, "timezone")
            let estado: String = AdminEvJSON.texto(capas.first, "publishStatus")
            return AdminEvRecinto(
                id: id,
                nombre: nombre.isEmpty ? "Recinto" : nombre,
                ciudad: AdminEvJSON.texto(o, "city"),
                aforo: AdminEvJSON.entero(o, "totalCapacity") ?? 0,
                zonaHoraria: zona.isEmpty ? AdminEvFecha.zonaPorOmision : zona,
                secciones: secciones,
                estadoDelMapa: estado.isEmpty ? nil : estado)
        }
    }
}

// MARK: El borrador del evento

struct AdminEvZonaBorrador: Equatable, Identifiable {
    var id: UUID = UUID()
    var nombre: String
    var precio: Double
    var cupo: Int?
    /// La sección del plano (su slug) si la zona salió del plano del recinto; `nil` si se escribió a mano o la leyó la IA.
    var seccion: String? = nil

    static func == (a: AdminEvZonaBorrador, b: AdminEvZonaBorrador) -> Bool {
        a.nombre == b.nombre && a.precio == b.precio && a.cupo == b.cupo && a.seccion == b.seccion
    }
}

/// Otra función del mismo evento (gira o doble función): se crea como evento hermano.
struct AdminEvFuncionBorrador: Equatable, Identifiable {
    var id: UUID = UUID()
    var inicio: String
    var puertas: String
    var recintoTexto: String
    var ciudad: String
    var recintoId: String

    static func == (a: AdminEvFuncionBorrador, b: AdminEvFuncionBorrador) -> Bool {
        a.inicio == b.inicio && a.puertas == b.puertas && a.recintoTexto == b.recintoTexto && a.ciudad == b.ciudad
            && a.recintoId == b.recintoId
    }
}

/// Una fase de venta leída del cartel («Preventa Banamex 10 y 11 de febrero»).
struct AdminEvFaseBorrador: Equatable, Identifiable {
    var id: UUID = UUID()
    var nombre: String
    var tipo: String
    var abre: String
    var cierra: String
    var nota: String

    static func == (a: AdminEvFaseBorrador, b: AdminEvFaseBorrador) -> Bool {
        a.nombre == b.nombre && a.tipo == b.tipo && a.abre == b.abre && a.cierra == b.cierra && a.nota == b.nota
    }
}

/// De dónde salió un dato: `cartel`, `texto`, `deducido` o `falta`, con la cita que lo respalda.
struct AdminEvDatoConOrigen: Equatable {
    let origen: String
    let cita: String

    /// «Del cartel», «De lo que escribiste»…: lo que se le dice a la persona.
    var etiqueta: String {
        switch origen {
        case "cartel": return "Del cartel"
        case "texto": return "De lo que escribiste"
        case "deducido": return "Deducido"
        case "falta": return "No se encontró"
        default: return ""
        }
    }
}

struct AdminEvBorrador: Equatable {
    var titulo: String = ""
    var descripcion: String = ""
    var resumen: String = ""
    var metaDescripcion: String = ""
    var categoria: String = "MUSIC"
    var genero: String = ""
    var etiquetas: [String] = []
    var artistas: [String] = []
    var inicio: String = ""
    var fin: String = ""
    var puertas: String = ""
    var abreVenta: String = ""
    var recintoTexto: String = ""
    var ciudad: String = ""
    var recintoId: String = ""
    var zonas: [AdminEvZonaBorrador] = []
    var edadMinima: Int? = nil
    var duracionMin: Int? = nil
    var color: String = ""
    var funciones: [AdminEvFuncionBorrador] = []
    var fases: [AdminEvFaseBorrador] = []
    var notaDePrecios: String = ""
    var evidencia: [String: AdminEvDatoConOrigen] = [:]
    var avisos: [String] = []
    /// `ia` si la leyó Claude, `reglas` si el intérprete sencillo o la persona a mano.
    var origen: String = "reglas"

    /// Cupo total de las zonas que ya traen cupo.
    var cupoTotal: Int {
        zonas.reduce(0) { (suma: Int, z: AdminEvZonaBorrador) -> Int in suma + (z.cupo ?? 0) }
    }

    /// Precio más bajo de las zonas con precio; `nil` si ninguna.
    var precioDesde: Double? {
        zonas.map { (z: AdminEvZonaBorrador) -> Double in z.precio }.filter { (p: Double) -> Bool in p > 0 }.min()
    }

    /// Un borrador en blanco para la ruta a mano: fecha sugerida y una zona «General» lista para llenar.
    static func enBlanco(ahora: Date, zonaId: String? = nil) -> AdminEvBorrador {
        var b = AdminEvBorrador()
        b.inicio = AdminEvFecha.sugerida(ahora: ahora, zonaId: zonaId)
        b.zonas = [AdminEvZonaBorrador(nombre: "General", precio: 0, cupo: nil)]
        return b
    }

    static func desde(_ datos: Data) -> AdminEvBorrador? {
        guard let o = AdminEvJSON.objeto(datos) else { return nil }
        var b = AdminEvBorrador()
        b.titulo = AdminEvJSON.texto(o, "title")
        if let d = o["description"] as? String { b.descripcion = d.trimmingCharacters(in: .whitespacesAndNewlines) }
        b.resumen = AdminEvJSON.texto(o, "summary")
        b.metaDescripcion = AdminEvJSON.texto(o, "metaDescription")
        let categoria: String = AdminEvJSON.texto(o, "category")
        b.categoria = categoria.isEmpty ? "MUSIC" : categoria
        b.genero = AdminEvJSON.texto(o, "genre")
        b.etiquetas = AdminEvJSON.textos(o, "tags")
        b.artistas = AdminEvJSON.textos(o, "artists")
        b.inicio = AdminEvJSON.texto(o, "startDate")
        b.fin = AdminEvJSON.texto(o, "endDate")
        b.puertas = AdminEvJSON.texto(o, "doorsAt")
        b.abreVenta = AdminEvJSON.texto(o, "salesStartAt")
        b.recintoTexto = AdminEvJSON.texto(o, "venueText")
        b.ciudad = AdminEvJSON.texto(o, "city")
        b.recintoId = AdminEvJSON.texto(o, "venueId")
        b.zonas = AdminEvJSON.lista(o, "zones").map { (z: [String: Any]) -> AdminEvZonaBorrador in
            let cupo: Int? = AdminEvJSON.entero(z, "capacity").flatMap { (n: Int) -> Int? in n > 0 ? n : nil }
            return AdminEvZonaBorrador(nombre: AdminEvJSON.texto(z, "name"), precio: AdminEvJSON.numero(z, "price") ?? 0, cupo: cupo)
        }
        b.edadMinima = AdminEvJSON.entero(o, "minAge").flatMap { (n: Int) -> Int? in (1...99).contains(n) ? n : nil }
        b.duracionMin = AdminEvJSON.entero(o, "durationMinutes").flatMap { (n: Int) -> Int? in n > 0 ? n : nil }
        b.color = AdminEvJSON.texto(o, "color")
        b.funciones = AdminEvJSON.lista(o, "extraDates").map { (f: [String: Any]) -> AdminEvFuncionBorrador in
            AdminEvFuncionBorrador(
                inicio: AdminEvJSON.texto(f, "startDate"), puertas: AdminEvJSON.texto(f, "doorsAt"),
                recintoTexto: AdminEvJSON.texto(f, "venueText"), ciudad: AdminEvJSON.texto(f, "city"),
                recintoId: AdminEvJSON.texto(f, "venueId"))
        }
        b.fases = AdminEvJSON.lista(o, "salesPhases").map { (f: [String: Any]) -> AdminEvFaseBorrador in
            let tipo: String = AdminEvJSON.texto(f, "kind")
            return AdminEvFaseBorrador(
                nombre: AdminEvJSON.texto(f, "name"), tipo: tipo.isEmpty ? "PRESALE" : tipo,
                abre: AdminEvJSON.texto(f, "startsAt"), cierra: AdminEvJSON.texto(f, "endsAt"), nota: AdminEvJSON.texto(f, "note"))
        }
        b.notaDePrecios = AdminEvJSON.texto(o, "priceNote")
        if let e = AdminEvJSON.objeto(o, "evidence") {
            for (llave, valor) in e {
                if let d = valor as? [String: Any] {
                    b.evidencia[llave] = AdminEvDatoConOrigen(origen: AdminEvJSON.texto(d, "from"), cita: AdminEvJSON.texto(d, "quote"))
                }
            }
        }
        b.avisos = AdminEvJSON.textos(o, "warnings")
        b.origen = AdminEvJSON.texto(o, "source") == "ia" ? "ia" : "reglas"
        return b
    }
}

// MARK: La imagen que se manda

/// El cartel (o la foto) que se manda a la IA o al póster: JPG ya reducido y en base64.
struct AdminEvImagen: Equatable {
    let datos: String
    let tipo: String

    var json: [String: Any] { ["data": datos, "mediaType": tipo] }
}

/// El servidor recibe cuerpos de 1 MB: el cartel se reduce a esta cantidad de bytes (antes de pasarlo a base64).
enum AdminEvImagenLogica {
    static let pesoMaximo: Int = 600_000
    static let ladoMaximo: CGFloat = 1600

    /// De qué tamaño sale una foto de `ancho` × `alto` al reducirla al lado máximo, sin agrandar nunca.
    static func tamanoReducido(ancho: Int, alto: Int, ladoMaximo: Int = 1600) -> (ancho: Int, alto: Int) {
        if ancho <= 0 || alto <= 0 { return (0, 0) }
        let mayor: Int = max(ancho, alto)
        if mayor <= ladoMaximo { return (ancho, alto) }
        let factor: Double = Double(ladoMaximo) / Double(mayor)
        return (max(1, Int(Double(ancho) * factor)), max(1, Int(Double(alto) * factor)))
    }

    /// La calidad JPEG con la que probar: de 88 bajando de 8 en 8 hasta 40; `nil` cuando ya no se puede bajar más.
    static func calidadSiguiente(_ actual: Int?) -> Int? {
        guard let actual else { return 88 }
        if actual - 8 >= 40 { return actual - 8 }
        return nil
    }

    private static func conFondoLibre(_ imagen: UIImage) -> AdminEvImagen? {
        guard let alfa = imagen.cgImage?.alphaInfo, ![.none, .noneSkipFirst, .noneSkipLast].contains(alfa) else { return nil }
        let destino = tamanoReducido(
            ancho: Int(imagen.size.width * imagen.scale), alto: Int(imagen.size.height * imagen.scale), ladoMaximo: 1024)
        if destino.ancho <= 0 { return nil }
        let formato = UIGraphicsImageRendererFormat.default()
        formato.scale = 1
        formato.opaque = false
        let tam = CGSize(width: destino.ancho, height: destino.alto)
        let datos: Data = UIGraphicsImageRenderer(size: tam, format: formato).pngData { (_: UIGraphicsImageRendererContext) in
            imagen.draw(in: CGRect(origin: .zero, size: tam))
        }
        return datos.count <= pesoMaximo ? AdminEvImagen(datos: datos.base64EncodedString(), tipo: "image/png") : nil
    }

    /// Reduce una foto hasta que cabe en el peso máximo; `nil` si ni a la calidad más baja cabe.
    /// Con `conTransparencia` (un logo) se queda en PNG de hasta 1,024 px si cabe.
    static func preparar(_ imagen: UIImage, conTransparencia: Bool = false) -> AdminEvImagen? {
        if conTransparencia, let png = conFondoLibre(imagen) { return png }
        let pxAncho: Int = Int(imagen.size.width * imagen.scale)
        let pxAlto: Int = Int(imagen.size.height * imagen.scale)
        let destino = tamanoReducido(ancho: pxAncho, alto: pxAlto)
        if destino.ancho <= 0 { return nil }
        let formato = UIGraphicsImageRendererFormat.default()
        formato.scale = 1
        formato.opaque = true
        let tam = CGSize(width: destino.ancho, height: destino.alto)
        let reducida: UIImage = UIGraphicsImageRenderer(size: tam, format: formato).image { (contexto: UIGraphicsImageRendererContext) in
            UIColor.white.setFill()
            contexto.fill(CGRect(origin: .zero, size: tam))
            imagen.draw(in: CGRect(origin: .zero, size: tam))
        }
        var calidad: Int? = calidadSiguiente(nil)
        while let q = calidad {
            if let datos = reducida.jpegData(compressionQuality: CGFloat(q) / 100), datos.count <= pesoMaximo {
                return AdminEvImagen(datos: datos.base64EncodedString(), tipo: "image/jpeg")
            }
            calidad = calidadSiguiente(q)
        }
        return nil
    }
}

// MARK: Cuerpos de las peticiones

enum AdminEvCuerpos {
    /// `events/ai/draft`: el texto de la persona y, si lo hay, el cartel.
    static func borradorIA(texto: String, cartel: AdminEvImagen?) -> [String: Any] {
        var o: [String: Any] = [:]
        let limpio: String = texto.trimmingCharacters(in: .whitespacesAndNewlines)
        if !limpio.isEmpty { o["text"] = String(limpio.prefix(6000)) }
        if let cartel { o["image"] = cartel.json }
        return o
    }

    /// ¿Hay con qué pedirle el borrador a la IA? Texto o cartel; con menos el servidor contesta 400.
    static func sePuedePedirBorrador(texto: String, hayCartel: Bool) -> Bool {
        !texto.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || hayCartel
    }

    /// El cuerpo de `events/ai/create`: el mismo borrador, ya revisado, con las llaves del servidor.
    static func crear(_ b: AdminEvBorrador, cartel: AdminEvImagen? = nil) -> [String: Any] {
        let zonas: [[String: Any]] = b.zonas.map { (z: AdminEvZonaBorrador) -> [String: Any] in
            var zona: [String: Any] = [
                "name": z.nombre.trimmingCharacters(in: .whitespacesAndNewlines),
                "price": z.precio,
                "capacity": AdminEvJSON.valor(z.cupo),
            ]
            if let seccion = z.seccion, !seccion.isEmpty { zona["zone"] = seccion }
            return zona
        }
        let funciones: [[String: Any]] = b.funciones.map { (f: AdminEvFuncionBorrador) -> [String: Any] in
            [
                "startDate": f.inicio, "doorsAt": f.puertas, "venueText": f.recintoTexto, "city": f.ciudad,
                "venueId": f.recintoId,
            ]
        }
        let fases: [[String: Any]] = b.fases.map { (f: AdminEvFaseBorrador) -> [String: Any] in
            ["name": f.nombre, "kind": f.tipo, "startsAt": f.abre, "endsAt": f.cierra, "note": f.nota]
        }
        var o: [String: Any] = [
            "title": b.titulo.trimmingCharacters(in: .whitespacesAndNewlines),
            "description": b.descripcion.trimmingCharacters(in: .whitespacesAndNewlines),
            "summary": b.resumen.trimmingCharacters(in: .whitespacesAndNewlines),
            "metaDescription": b.metaDescripcion.trimmingCharacters(in: .whitespacesAndNewlines),
            "category": b.categoria,
            "genre": b.genero.trimmingCharacters(in: .whitespacesAndNewlines),
            "tags": b.etiquetas,
            "artists": b.artistas
                .map { (a: String) -> String in a.trimmingCharacters(in: .whitespacesAndNewlines) }
                .filter { (a: String) -> Bool in !a.isEmpty },
            "startDate": b.inicio,
            "endDate": b.fin,
            "doorsAt": b.puertas,
            "salesStartAt": b.abreVenta,
            "venueText": b.recintoTexto,
            "city": b.ciudad,
            "venueId": b.recintoId,
            "zones": zonas,
            "color": b.color,
            "extraDates": funciones,
            "salesPhases": fases,
            "priceNote": b.notaDePrecios,
            "source": b.origen == "ia" ? "ia" : "reglas",
        ]
        o["minAge"] = AdminEvJSON.valor(b.edadMinima)
        o["durationMinutes"] = AdminEvJSON.valor(b.duracionMin)
        if let cartel { o["poster"] = cartel.json }
        return o
    }

    /// `events/ai/:id/poster`: con `cartel` el arte lleva ese cartel; con `foto` se arma sobre esa foto; sin nada, con la tipografía de la marca.
    static func poster(cartel: AdminEvImagen? = nil, foto: AdminEvImagen? = nil) -> [String: Any] {
        var o: [String: Any] = [:]
        if let cartel { o["poster"] = cartel.json }
        if let foto { o["photo"] = foto.json }
        return o
    }
}

// MARK: Revisar el borrador antes de crear

enum AdminEvCampo: Equatable {
    case titulo, inicio, fin, puertas, abreVenta, recinto, zonas, funciones
}

/// Algo que falta o está mal. `indice` dice cuál zona o cuál función (desde 0) cuando son varias.
struct AdminEvFalta: Equatable {
    let campo: AdminEvCampo
    let mensaje: String
    var indice: Int? = nil
}

enum AdminEvRevision {
    static let maximoDeZonas = 20
    static let maximoDeFunciones = 30

    /// Las mismas reglas que aplica el servidor al crear (así la falta se dice antes de mandar, junto al campo):
    /// título de 3 letras, fecha que no haya pasado, fin después del inicio, puertas antes del inicio, venta que abre antes del
    /// evento, recinto de la organización, cada zona con nombre, precio y cupo, sin repetir, y el cupo de todas sin pasar el aforo
    /// del recinto. `ahoraLocal` es la hora de AHORA en el recinto (ver `AdminEvFecha.ahoraEn`).
    static func revisar(
        _ b: AdminEvBorrador, recintos: [AdminEvRecinto], ahoraLocal: String, plano: AdminEvLecturaDelPlano = .sinPlano
    ) -> [AdminEvFalta] {
        var faltas: [AdminEvFalta] = []
        if b.titulo.trimmingCharacters(in: .whitespacesAndNewlines).count < 3 {
            faltas.append(AdminEvFalta(campo: .titulo, mensaje: "El título necesita al menos 3 letras."))
        }

        if !AdminEvFecha.esValida(b.inicio) {
            faltas.append(AdminEvFalta(campo: .inicio, mensaje: "Indica el día y la hora de inicio."))
        } else {
            if b.inicio < ahoraLocal {
                faltas.append(AdminEvFalta(campo: .inicio, mensaje: "El inicio ya pasó. Elige una fecha que no haya pasado."))
            }
            if !b.fin.isEmpty {
                if !AdminEvFecha.esValida(b.fin) {
                    faltas.append(AdminEvFalta(campo: .fin, mensaje: "El fin no es una fecha válida."))
                } else if b.fin <= b.inicio {
                    faltas.append(AdminEvFalta(campo: .fin, mensaje: "El fin tiene que ser después del inicio."))
                }
            }
            if !b.puertas.isEmpty {
                if !AdminEvFecha.esValida(b.puertas) {
                    faltas.append(AdminEvFalta(campo: .puertas, mensaje: "La hora de puertas no es válida."))
                } else if b.puertas > b.inicio {
                    faltas.append(AdminEvFalta(campo: .puertas, mensaje: "Las puertas abren antes de que empiece, no después."))
                }
            }
            if !b.abreVenta.isEmpty {
                if !AdminEvFecha.esValida(b.abreVenta) {
                    faltas.append(AdminEvFalta(campo: .abreVenta, mensaje: "La apertura de la venta no es válida."))
                } else if b.abreVenta >= b.inicio {
                    faltas.append(AdminEvFalta(campo: .abreVenta, mensaje: "La venta tiene que abrir antes de que empiece el evento."))
                }
            }
        }

        let recinto: AdminEvRecinto? = recintos.first(where: { (r: AdminEvRecinto) -> Bool in r.id == b.recintoId })
        if recinto == nil { faltas.append(AdminEvFalta(campo: .recinto, mensaje: "Elige uno de tus recintos.")) }

        if plano == .leyendo {
            faltas.append(AdminEvFalta(campo: .zonas, mensaje: "Espera a que termine de leerse el plano del recinto."))
        } else if case .fallo = plano {
            faltas.append(AdminEvFalta(campo: .zonas, mensaje: "No se pudo leer el plano del recinto. Toca «Reintentar»."))
        } else if b.preciosPorPlano {
            faltas.append(contentsOf: AdminEvPreciosPorZona.faltas(b))
        } else if b.zonas.isEmpty {
            faltas.append(AdminEvFalta(campo: .zonas, mensaje: "Agrega al menos una zona con precio y cupo."))
        } else {
            var vistos: Set<String> = []
            for (i, z) in b.zonas.enumerated() {
                let nombre: String = z.nombre.trimmingCharacters(in: .whitespacesAndNewlines)
                if nombre.isEmpty {
                    faltas.append(AdminEvFalta(campo: .zonas, mensaje: "Ponle nombre a la zona \(i + 1).", indice: i))
                } else if z.precio <= 0 {
                    faltas.append(AdminEvFalta(campo: .zonas, mensaje: "La zona «\(nombre)» no tiene precio.", indice: i))
                } else if (z.cupo ?? 0) <= 0 {
                    faltas.append(AdminEvFalta(campo: .zonas, mensaje: "La zona «\(nombre)» no tiene cupo.", indice: i))
                } else if !vistos.insert(nombre.lowercased()).inserted {
                    faltas.append(AdminEvFalta(campo: .zonas, mensaje: "La zona «\(nombre)» está repetida.", indice: i))
                }
            }
            if let recinto, recinto.aforo > 0, b.cupoTotal > recinto.aforo {
                faltas.append(AdminEvFalta(
                    campo: .zonas,
                    mensaje: "El cupo de las zonas (\(Formato.entero(b.cupoTotal))) supera el aforo de \(recinto.nombre) (\(Formato.entero(recinto.aforo)))."))
            }
        }

        for (i, f) in b.funciones.enumerated() {
            let n: Int = i + 2
            let dueno: AdminEvRecinto? = recintos.first(where: { (r: AdminEvRecinto) -> Bool in r.id == f.recintoId })
            if !AdminEvFecha.esValida(f.inicio) {
                faltas.append(AdminEvFalta(campo: .funciones, mensaje: "La función \(n) no tiene día y hora.", indice: i))
            } else if f.inicio < ahoraLocal {
                faltas.append(AdminEvFalta(campo: .funciones, mensaje: "La función \(n) ya pasó.", indice: i))
            } else if !f.puertas.isEmpty && (!AdminEvFecha.esValida(f.puertas) || f.puertas > f.inicio) {
                faltas.append(AdminEvFalta(
                    campo: .funciones, mensaje: "Las puertas de la función \(n) abren antes de que empiece.", indice: i))
            } else if dueno == nil {
                faltas.append(AdminEvFalta(campo: .funciones, mensaje: "Elige el recinto de la función \(n).", indice: i))
            } else if b.preciosPorPlano && f.recintoId != b.recintoId {
                faltas.append(AdminEvFalta(
                    campo: .funciones,
                    mensaje: "La función \(n) es en otro recinto, con otras zonas. Créala como un evento aparte.", indice: i))
            }
        }
        return faltas
    }

    /// Reparte el aforo del recinto entre las zonas que no traen cupo, a partes iguales (la última se lleva el resto). La IA casi
    /// nunca sabe el cupo de cada zona; así la persona parte de una cifra que cabe y la ajusta. No toca las zonas que ya tienen
    /// cupo y no reparte nada si no sobra al menos un lugar por zona.
    static func repartirAforo(_ zonas: [AdminEvZonaBorrador], aforo: Int) -> [AdminEvZonaBorrador] {
        let sinCupo: Int = zonas.filter { (z: AdminEvZonaBorrador) -> Bool in (z.cupo ?? 0) <= 0 }.count
        if sinCupo == 0 || aforo <= 0 { return zonas }
        let ocupado: Int = zonas.reduce(0) { (suma: Int, z: AdminEvZonaBorrador) -> Int in
            suma + ((z.cupo ?? 0) > 0 ? (z.cupo ?? 0) : 0)
        }
        let libre: Int = aforo - ocupado
        if libre < sinCupo { return zonas }
        let base: Int = libre / sinCupo
        let resto: Int = libre % sinCupo
        var vistas: Int = 0
        return zonas.map { (z: AdminEvZonaBorrador) -> AdminEvZonaBorrador in
            if (z.cupo ?? 0) > 0 { return z }
            vistas += 1
            var nueva: AdminEvZonaBorrador = z
            nueva.cupo = base + (vistas == sinCupo ? resto : 0)
            return nueva
        }
    }

    /// En qué paso del flujo a mano se arregla cada falta (0 datos · 1 fecha y recinto · 2 zonas y precios).
    static func pasoDeLaFalta(_ campo: AdminEvCampo) -> Int {
        switch campo {
        case .titulo: return 0
        case .inicio, .fin, .puertas, .abreVenta, .recinto, .funciones: return 1
        case .zonas: return 2
        }
    }
}

// MARK: Quién puede

enum AdminEvPermisos {
    /// Quién ve «Crear» y las acciones de editar, publicar, duplicar y cancelar eventos: lo mismo que autoriza el API
    /// (`events/ai`, `events/manage`). Finanzas, mercadotecnia, soporte y auditoría entran al Admin pero no ven estos botones.
    static func puedeAdministrarEventos(rol: String?) -> Bool {
        let r: String = (rol ?? "").uppercased()
        return r == "ADMIN" || r == "SUPER_ADMIN"
    }

    /// Quién ve la fila «Recintos y mapas» del Perfil: quien administra y el gerente de recinto. El promotor no: usa solo las rutas
    /// de promotor (`promoter/*`).
    static func puedeVerRecintos(rol: String?) -> Bool {
        modulosDe(rol).contains("admin.recintos")
    }
}

// MARK: Lo que contesta la creación

struct AdminEvCreado: Equatable {
    let id: String
    let titulo: String
    /// Todos los eventos creados: el primero y las demás funciones.
    let ids: [String]
    let serieId: String?
    /// Lo que el servidor avisa sin tumbar el alta («No se pudo generar el arte…»).
    let avisos: [String]

    var funciones: Int { max(ids.count, 1) }

    static func desde(_ datos: Data) -> AdminEvCreado {
        let o: [String: Any]? = AdminEvJSON.objeto(datos)
        let id: String = AdminEvJSON.texto(o, "id")
        var ids: [String] = AdminEvJSON.textos(o, "ids")
        if ids.isEmpty && !id.isEmpty { ids = [id] }
        let serie: String = AdminEvJSON.texto(o, "seriesId")
        return AdminEvCreado(
            id: id.isEmpty ? (ids.first ?? "") : id, titulo: AdminEvJSON.texto(o, "title"), ids: ids,
            serieId: serie.isEmpty ? nil : serie, avisos: AdminEvJSON.textos(o, "notes"))
    }
}

/// El resultado de armar el arte: `bien` es que no hubo nada que avisar.
struct AdminEvResultadoPoster: Equatable {
    let bien: Bool
    let avisos: [String]

    static func desde(_ datos: Data) -> AdminEvResultadoPoster {
        let o: [String: Any]? = AdminEvJSON.objeto(datos)
        return AdminEvResultadoPoster(bien: AdminEvJSON.booleano(o, "ok", siFalta: false), avisos: AdminEvJSON.textos(o, "notes"))
    }
}
