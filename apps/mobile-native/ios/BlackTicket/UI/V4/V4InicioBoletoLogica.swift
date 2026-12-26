import CoreGraphics
import Foundation
import UIKit

// Inicio con boleto (iPhone v4, pantalla 47). Lógica pura, sin pantalla: la cuenta regresiva, qué evento es el principal, qué accesos
// se ofrecen, cómo se compone la portada y cómo se ajusta el título. Las reglas de negocio (qué boleto sirve, si se puede transferir)
// siguen viniendo de la cartera y del API; aquí solo se decide qué se enseña. Reglas: `sistema-v4/SISTEMA.md` § Inicio con boleto.

// MARK: Cuenta regresiva

/// Lo que dice la cuenta de una función, calculada en el teléfono con la hora de inicio. Una celda por unidad que importa: tres
/// (días, horas, min) cuando falta un día o más, dos (horas, min) cuando falta menos de un día, una (min) cuando falta menos de una hora.
enum V4CuentaRegresiva: Equatable {
    case dias(dias: Int, horas: Int, minutos: Int)
    case horas(horas: Int, minutos: Int)
    /// 0 = falta menos de un minuto.
    case minutos(Int)
    /// Ya empezó y sigue (hasta las 6 horas que Boletos usa para pasarla a «Pasados»).
    case enCurso(haceMinutos: Int)
    /// Pasó: Inicio vuelve a la cartelera.
    case terminada

    static func calcular(inicio: Date, ahora: Date, duracion: TimeInterval = CompradorBoletosLogica.horasDeEvento) -> V4CuentaRegresiva {
        let falta: TimeInterval = inicio.timeIntervalSince(ahora)
        if falta <= 0 {
            let hace: TimeInterval = -falta
            return hace < duracion ? .enCurso(haceMinutos: Int(hace / 60)) : .terminada
        }
        let total: Int = Int(falta)
        if total >= 86_400 {
            return .dias(dias: total / 86_400, horas: (total % 86_400) / 3_600, minutos: (total % 3_600) / 60)
        }
        if total >= 3_600 {
            return .horas(horas: total / 3_600, minutos: (total % 3_600) / 60)
        }
        return .minutos(total / 60)
    }

    var yaEmpezo: Bool {
        switch self {
        case .enCurso, .terminada: return true
        default: return false
        }
    }

    /// Las celdas (valor y rótulo) que se dibujan; vacío si ya empezó.
    var celdas: [(valor: String, rotulo: String)] {
        switch self {
        case .dias(let d, let h, let m):
            return [
                (valor: String(d), rotulo: d == 1 ? "día" : "días"),
                (valor: String(h), rotulo: h == 1 ? "hora" : "horas"),
                (valor: String(m), rotulo: "min"),
            ]
        case .horas(let h, let m):
            return [(valor: String(h), rotulo: h == 1 ? "hora" : "horas"), (valor: String(m), rotulo: "min")]
        case .minutos(let m):
            return [(valor: m == 0 ? "<1" : String(m), rotulo: "min")]
        case .enCurso, .terminada:
            return []
        }
    }

    /// «Empezó hace 12 min», «Empezó hace 1 h 12 min», «Empezó hace 2 h».
    static func textoEnCurso(haceMinutos: Int) -> String {
        let m: Int = max(0, haceMinutos)
        if m < 60 { return "Empezó hace \(m) min" }
        let h: Int = m / 60
        let resto: Int = m % 60
        return resto == 0 ? "Empezó hace \(h) h" : "Empezó hace \(h) h \(resto) min"
    }

    /// Lo que lee VoiceOver: «Faltan 7 días, 11 horas y 19 minutos».
    var frase: String {
        switch self {
        case .dias(let d, let h, let m):
            return "Faltan \(d) \(d == 1 ? "día" : "días"), \(h) \(h == 1 ? "hora" : "horas") y \(m) \(m == 1 ? "minuto" : "minutos")"
        case .horas(let h, let m):
            return "Faltan \(h) \(h == 1 ? "hora" : "horas") y \(m) \(m == 1 ? "minuto" : "minutos")"
        case .minutos(let m):
            return m == 0 ? "Empieza en menos de un minuto" : "Faltan \(m) \(m == 1 ? "minuto" : "minutos")"
        case .enCurso(let hace):
            return Self.textoEnCurso(haceMinutos: hace)
        case .terminada:
            return "Ya terminó"
        }
    }
}

// MARK: Funciones con boleto

/// Un evento del que la cuenta tiene boletos vigentes, con lo que el Inicio necesita para enseñarlo.
struct V4FuncionConBoleto: Equatable, Identifiable {
    let eventoId: String
    let titulo: String
    let inicioISO: String?
    let inicio: Date?
    let recinto: String?
    /// Boletos vigentes (se pueden usar).
    let boletos: Int
    /// «Platea baja · Fila F», «3 zonas», «Admisión general».
    let ubicacion: String
    /// «11 y 12»; `nil` sin asientos numerados o con boletos de varias filas.
    let lugares: String?
    /// El primer boleto vigente: el que abre «Abrir QR».
    let boletoQrId: String?
    /// Posición en la cartera (desempata dos funciones a la misma hora: primero la compra más antigua).
    let posicion: Int

    var id: String { eventoId }

    /// «Platea baja · Fila F · 11 y 12».
    var detalleDelPie: String {
        [ubicacion, lugares].compactMap { (t: String?) -> String? in
            guard let t, !t.isEmpty else { return nil }
            return t
        }.joined(separator: " · ")
    }
}

/// El principal y las demás funciones del mismo día.
struct V4SeleccionDeInicio: Equatable {
    let principal: V4FuncionConBoleto
    /// Las otras funciones el MISMO día que el principal, la más cercana primero.
    let mismoDia: [V4FuncionConBoleto]
}

enum V4Acceso: Hashable {
    case misBoletos
    case comoLlegar
    case calendario
    case transferir
}

enum V4PortadaModo: Equatable {
    /// Retrato o foto vertical con punto focal: foto a la derecha y el título a la izquierda.
    case foto
    /// Solo hay un cartel (o la imagen de siempre): cartel de 92 × 123 a la izquierda y el título a su derecha.
    case cartel
    /// Solo hay foto horizontal: banda arriba a todo el ancho y el título debajo.
    case banda
    /// No hay imagen (o el arte es solo tipografía): el tile de la categoría y el título.
    case sinImagen
}

enum V4InicioBoletoLogica {

    /// Cuánto crece el cartel chico de la tarjeta del boleto: 1 en teléfono (la maqueta 47), hasta 1.8 en tableta, donde la tarjeta mide
    /// 440 a 474 pt y el cartel de 92 × 123 dejaba un hueco entre el título y la cuenta regresiva. Con `altoExtra` negativo o cero no crece.
    static func escalaDelCartel(altoExtra: CGFloat) -> CGFloat {
        guard altoExtra > 0 else { return 1 }
        return min(1.8, 1 + altoExtra / 60)
    }
    // MARK: Qué funciones se enseñan

    /// Las funciones con boleto vigente que no han pasado ni se cancelaron, la más cercana en hora primero (se mide hacia los dos lados:
    /// una que empezó hace una hora está más cerca que una que empieza en cinco).
    static func funciones(carteras: [Wallet], ahora: Date) -> [V4FuncionConBoleto] {
        var lista: [V4FuncionConBoleto] = []
        for (posicion, grupo) in CompradorLogica.agruparBoletos(carteras, ahora: ahora).enumerated() where !grupo.pasado {
            let vigentes: [WalletTicket] = grupo.boletos
                .map { (b: CompradorBoletoDeEvento) -> WalletTicket in b.boleto }
                .filter { (t: WalletTicket) -> Bool in t.esUtilizable }
            if vigentes.isEmpty || grupo.evento.cancelado { continue }
            lista.append(
                V4FuncionConBoleto(
                    eventoId: grupo.evento.id,
                    titulo: grupo.evento.title,
                    inicioISO: grupo.evento.startsAt,
                    inicio: Formato.fecha(grupo.evento.startsAt),
                    recinto: CompradorLogica.recintoCorto(grupo.evento.venue),
                    boletos: vigentes.count,
                    ubicacion: V4InicioLogica.ubicacion(vigentes),
                    lugares: lugares(vigentes),
                    boletoQrId: vigentes.first?.id,
                    posicion: posicion))
        }
        return lista.sorted { (a: V4FuncionConBoleto, b: V4FuncionConBoleto) -> Bool in
            let da: TimeInterval = distancia(a, ahora)
            let db: TimeInterval = distancia(b, ahora)
            return da != db ? da < db : a.posicion < b.posicion
        }
    }

    private static func distancia(_ f: V4FuncionConBoleto, _ ahora: Date) -> TimeInterval {
        guard let inicio = f.inicio else { return .greatestFiniteMagnitude }
        return abs(inicio.timeIntervalSince(ahora))
    }

    /// «11», «11 y 12», «11, 12 y 13»; `nil` si algún boleto no tiene asiento de verdad o hay varias filas.
    static func lugares(_ boletos: [WalletTicket]) -> String? {
        guard !boletos.isEmpty else { return nil }
        if boletos.contains(where: { (t: WalletTicket) -> Bool in CompradorBoletosLogica.esFilaDeAdmisionGeneral(t.row) }) { return nil }
        let filas: Set<String> = Set(boletos.compactMap { (t: WalletTicket) -> String? in t.row })
        guard filas.count == 1 else { return nil }
        let numeros: [String] = boletos.compactMap { (t: WalletTicket) -> String? in
            let n: String = (t.seatNumber ?? "").trimmingCharacters(in: .whitespaces)
            return n.isEmpty ? nil : n
        }
        guard numeros.count == boletos.count else { return nil }
        let todosNumericos: Bool = numeros.allSatisfy { (n: String) -> Bool in Int(n) != nil }
        let ordenados: [String] = todosNumericos
            ? numeros.sorted { (a: String, b: String) -> Bool in (Int(a) ?? 0) < (Int(b) ?? 0) }
            : numeros.sorted()
        return listaConY(ordenados)
    }

    static func listaConY(_ elementos: [String]) -> String {
        switch elementos.count {
        case 0: return ""
        case 1: return elementos[0]
        case 2: return elementos[0] + " y " + elementos[1]
        default: return elementos.dropLast().joined(separator: ", ") + " y " + (elementos.last ?? "")
        }
    }

    /// Día de calendario en la zona del recinto (no en la del teléfono): 0 = hoy, 1 = mañana, −1 = ayer.
    static func dias(inicio: Date, ahora: Date, zona: TimeZone) -> Int {
        var calendario: Calendar = Calendar(identifier: .gregorian)
        calendario.timeZone = zona
        let a: Date = calendario.startOfDay(for: ahora)
        let b: Date = calendario.startOfDay(for: inicio)
        return calendario.dateComponents([.day], from: a, to: b).day ?? 0
    }

    /// El principal y las otras del mismo día. `intercambiado`: una de las otras que la persona tocó para pasarla al frente.
    static func seleccionar(
        _ funciones: [V4FuncionConBoleto], intercambiado: String?, zona: TimeZone = Formato.calendarioMx.timeZone
    ) -> V4SeleccionDeInicio? {
        guard let primera = funciones.first else { return nil }
        let delMismoDia: [V4FuncionConBoleto] = funciones.dropFirst().filter { (f: V4FuncionConBoleto) -> Bool in
            guard let a = primera.inicio, let b = f.inicio else { return false }
            return dias(inicio: b, ahora: a, zona: zona) == 0
        }
        if let intercambiado, let elegida = delMismoDia.first(where: { (f: V4FuncionConBoleto) -> Bool in f.id == intercambiado }) {
            let otras: [V4FuncionConBoleto] = ([primera] + delMismoDia).filter { (f: V4FuncionConBoleto) -> Bool in f.id != elegida.id }
            return V4SeleccionDeInicio(principal: elegida, mismoDia: otras)
        }
        return V4SeleccionDeInicio(principal: primera, mismoDia: delMismoDia)
    }

    /// «Más tarde hoy», «También hoy», «Más tarde ese día» o «Ese mismo día».
    static func rotuloDelOtroEvento(principal: V4FuncionConBoleto, otro: V4FuncionConBoleto, esHoy: Bool) -> String {
        let masTarde: Bool = (otro.inicio ?? .distantFuture) > (principal.inicio ?? .distantPast)
        switch (esHoy, masTarde) {
        case (true, true): return "Más tarde hoy"
        case (true, false): return "También hoy"
        case (false, true): return "Más tarde ese día"
        case (false, false): return "Ese mismo día"
        }
    }

    // MARK: Textos

    /// «Tu boleto de hoy», «Tu próximo evento» o «En curso».
    static func sobretitulo(cuenta: V4CuentaRegresiva?, dias: Int?) -> String {
        if case .enCurso = cuenta { return "En curso" }
        if let dias, dias <= 0 { return "Tu boleto de hoy" }
        return "Tu próximo evento"
    }

    /// «sáb 27 feb · 21:00» en la zona del recinto, en minúsculas como en el diseño. Si el recinto no es de la Ciudad de México, detrás
    /// va «· hora de Cancún».
    static func fechaYHora(_ inicio: Date?, zona: TimeZone) -> String {
        guard let inicio else { return "" }
        let base: String = V4InicioLogica.formatear("EEE d MMM", inicio, zona: zona).lowercased()
            + " · " + V4InicioLogica.formatear("HH:mm", inicio, zona: zona)
        guard let nota = Formato.notaDeZona(zona, en: inicio) else { return base }
        return base + " · " + nota
    }

    /// El renglón dorado del boleto en Inicio: «Hoy · 20:00», «Mañana · 20:00», «Lun 28 dic · 20:00» o «En curso».
    static func renglonDeCuando(_ inicio: Date?, ahora: Date, zona: TimeZone) -> String {
        guard let inicio else { return "" }
        if inicio <= ahora { return "En curso" }
        let completo: String = fechaYHora(inicio, zona: zona)
        let dia: String
        switch dias(inicio: inicio, ahora: ahora, zona: zona) {
        case 0: dia = "Hoy"
        case 1: dia = "Mañana"
        default: return completo.prefix(1).uppercased() + String(completo.dropFirst())
        }
        guard let corte = completo.range(of: " · ") else { return dia }
        return dia + " · " + String(completo[corte.upperBound...])
    }

    /// Un recinto de la zona horaria que el API dice; sin ella (o con una que no existe), la de la Ciudad de México.
    static func zona(_ id: String?) -> TimeZone {
        Formato.zonaDelEvento(id)
    }

    // MARK: Accesos

    /// Los accesos en su orden. Hoy: Cómo llegar primero. En curso: solo Mis boletos y Cómo llegar. Transferir solo si ese boleto se
    /// puede transferir; Cómo llegar solo si hay a dónde llevar.
    static func accesos(
        cuenta: V4CuentaRegresiva?, esHoy: Bool, puedeTransferir: Bool, hayLugar: Bool, hayCalendario: Bool = true
    ) -> [V4Acceso] {
        var lista: [V4Acceso]
        if case .enCurso = cuenta {
            lista = [.misBoletos, .comoLlegar]
        } else if esHoy {
            lista = [.comoLlegar, .misBoletos, .calendario, .transferir]
        } else {
            lista = [.misBoletos, .comoLlegar, .calendario, .transferir]
        }
        if !puedeTransferir { lista.removeAll { (a: V4Acceso) -> Bool in a == .transferir } }
        if !hayLugar { lista.removeAll { (a: V4Acceso) -> Bool in a == .comoLlegar } }
        if !hayCalendario { lista.removeAll { (a: V4Acceso) -> Bool in a == .calendario } }
        return lista
    }

    /// El boleto se puede transferir desde el Inicio: está vigente, la función no ha empezado y no le llegó por transferencia (con
    /// `propiedad` vacía, que es «no se sabe», se da por propio). Lo de «ya lo ofreció» lo decide la pantalla del boleto, con su mensaje.
    static func puedeTransferir(boleto: WalletTicket?, cuenta: V4CuentaRegresiva?, propiedad: PropiedadBoletos = .vacia) -> Bool {
        guard let boleto, boleto.esUtilizable else { return false }
        if let cuenta, cuenta.yaEmpezo { return false }
        return CompradorBoletosLogica.permisoTransferir(idBoleto: boleto.id, propiedad: propiedad, pendientes: []) == .permitida
    }

    // MARK: Portada

    /// Cómo se compone la tarjeta según la imagen que haya (orden de `SISTEMA.md`): retrato con foco → foto; solo cartel → cartel; solo foto
    /// horizontal → banda; nada → tile. Sin arte del API se usa la imagen de siempre como cartel.
    static func modoDePortada(artwork: EventoArte?, imagen: String?) -> V4PortadaModo {
        let hayRespaldo: Bool = !(imagen ?? "").trimmingCharacters(in: .whitespaces).isEmpty
        guard let arte = artwork else { return hayRespaldo ? .cartel : .sinImagen }
        if arte.esTipografia { return .sinImagen }
        let hayImagen: Bool = hayRespaldo || varianteDeCartel(arte) != nil
        if let variante = varianteDeFoto(arte) {
            let aspecto: Double = arte.aspecto(variante) ?? 0.75
            if aspecto < 1 { return .foto }
        }
        if ["web", "banner", "tablet"].contains(where: { (v: String) -> Bool in arte.archivo(v) != nil }) { return .banda }
        return hayImagen ? .cartel : .sinImagen
    }

    /// La variante que sirve de cartel pequeño: `poster` (3:4), `card` (4:5) o `icon` (1:1).
    static func varianteDeCartel(_ arte: EventoArte) -> String? {
        ["poster", "card", "icon"].first(where: { (v: String) -> Bool in arte.archivo(v) != nil })
    }

    /// Entre las funciones con boleto no puede ir el «Destacado»: el primer destacado de la cartelera que no sea una de ellas.
    static func destacadoSinBoleto(_ eventos: [EventoCatalogo], funciones: [V4FuncionConBoleto]) -> EventoCatalogo? {
        let conBoleto: Set<String> = Set(funciones.map { (f: V4FuncionConBoleto) -> String in f.eventoId })
        return CompradorLogica.elegirDestacados(eventos).first(where: { (e: EventoCatalogo) -> Bool in !conBoleto.contains(e.id) })
    }

    /// La variante vertical del arte para la foto: `poster` (3:4), `phone` o `card`.
    static func varianteDeFoto(_ arte: EventoArte) -> String? {
        ["poster", "phone", "card"].first(where: { (v: String) -> Bool in arte.archivo(v) != nil })
    }

    // MARK: Título

    private static func fuenteDelTitulo(_ tam: CGFloat) -> UIFont {
        UIFont(name: V4Fuente.anchoBold, size: tam) ?? UIFont.systemFont(ofSize: tam, weight: .bold)
    }

    private static func ancho(_ texto: String, _ fuente: UIFont) -> CGFloat {
        (texto as NSString).size(withAttributes: [.font: fuente]).width
    }

    /// 27 pt; si la palabra más larga no cabe en la columna, baja de uno en uno hasta 24 (de ahí no baja: pasa a más renglones).
    static func tamanoDelTitulo(_ titulo: String, columna: CGFloat) -> CGFloat {
        let palabras: [String] = titulo.split(separator: " ").map { (s: Substring) -> String in String(s) }
        var tam: CGFloat = 27
        while tam > 24 {
            let masLarga: CGFloat = palabras.map { (p: String) -> CGFloat in ancho(p, fuenteDelTitulo(tam)) }.max() ?? 0
            if masLarga <= columna { break }
            tam -= 1
        }
        return tam
    }

    /// Cuántos renglones ocupa el título en la columna (corte por palabras); una palabra más ancha que la columna ocupa uno.
    static func renglones(_ titulo: String, tam: CGFloat, columna: CGFloat) -> Int {
        let fuente: UIFont = fuenteDelTitulo(tam)
        let palabras: [String] = titulo.split(separator: " ").map { (s: Substring) -> String in String(s) }
        guard !palabras.isEmpty else { return 0 }
        var lineas: Int = 1
        var actual: String = ""
        for palabra in palabras {
            let prueba: String = actual.isEmpty ? palabra : actual + " " + palabra
            if actual.isEmpty || ancho(prueba, fuente) <= columna {
                actual = prueba
            } else {
                lineas += 1
                actual = palabra
            }
        }
        return lineas
    }

    /// Con tres renglones se oculta el subtítulo si el bloque de texto pasa de 224 pt; fecha y recinto nunca se pierden.
    static func ocultarSubtitulo(renglonesDelTitulo: Int, renglonesDelRecinto: Int) -> Bool {
        guard renglonesDelTitulo >= 3 else { return false }
        // sobretítulo 18 + 6, título a 30 por renglón, subtítulo 8 + 22, fecha 12 + 22, recinto a 22 por renglón.
        let bloque: Int = 18 + 6 + renglonesDelTitulo * 30 + 8 + 22 + 12 + 22 + renglonesDelRecinto * 22
        return bloque > 224
    }
}
