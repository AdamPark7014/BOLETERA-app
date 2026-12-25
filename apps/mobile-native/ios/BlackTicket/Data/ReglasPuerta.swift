import Foundation

// Reglas de la puerta que no tocan la pantalla: qué color y qué palabras lleva cada veredicto, cómo se escribe la hora y
// el código del boleto, qué dice el chip de la señal, qué recuerda la puerta y cuánto mide cada cosa según el tamaño de la
// pantalla. Es la gemela de `data/ReglasPuerta.kt` de Android (commit 307a157): mismas reglas y mismos textos, para
// probarlas sin pantalla (`ReglasPuertaTests`). Nada aquí lee el reloj: todo recibe «ahora» y la zona horaria.

// MARK: Veredicto

/// Los tres tonos del veredicto. Verde solo cuando de verdad pasa y se pudo comprobar.
enum TonoVeredicto: Equatable {
    case verde
    case ambar
    case rojo
}

/// Cómo se enseña un PASE: palabra grande, palabra chica debajo (sin señal), tono y una explicación sin jerga.
struct PresentacionPase: Equatable {
    /// La palabra grande: «PASE», «SALIDA», «REINGRESO».
    let palabra: String
    /// «SIN SEÑAL» cuando se validó en el teléfono; `nil` con señal.
    let subpalabra: String?
    /// Todo junto, para el historial y para lectores de pantalla: «PASE · SIN SEÑAL».
    let completa: String
    let tono: TonoVeredicto
    /// Una o dos frases claras para quien está en la puerta; `nil` con señal.
    let explicacion: String?
}

/// Lo que dice una fila del historial: nombre o lugar arriba, código y señal abajo.
struct RenglonHistorial: Equatable {
    let titulo: String
    /// Nombre del titular; sin él, su lugar («Sección A · Fila 3») o «Entrada general».
    let principal: String
    /// «BT-K2P7Q · Sin señal» u otro dato de apoyo.
    let apoyo: String?
    let tono: TonoVeredicto
}

/// Qué dice el chip de señal de la puerta.
struct ChipSenal: Equatable {
    let texto: String
    let tono: TonoVeredicto
}

enum ReglasPuerta {

    // MARK: Pase

    /// Un PASE con señal es verde. Sin señal se validó con la lista del teléfono: si el QR se pudo comprobar con la clave
    /// del boleto (solo el día del evento) lo dice; si no, NUNCA es verde completo: sale ámbar «PASE · SIN SEÑAL» con la
    /// hora de la lista y la pista de revisar la identificación.
    static func presentacionDePase(
        accion: AccionPuerta,
        sinRed: Bool,
        firmaVerificada: Bool,
        listaMs: Int64? = nil,
        zona: TimeZone = .current,
        aMano: Bool = false
    ) -> PresentacionPase {
        let titulo = accion.titulo
        if !sinRed {
            return PresentacionPase(palabra: titulo, subpalabra: nil, completa: titulo, tono: .verde, explicacion: nil)
        }
        if aMano {
            return PresentacionPase(
                palabra: titulo, subpalabra: "A MANO", completa: "\(titulo) · A MANO", tono: .verde,
                explicacion: "Dejado pasar a mano: queda registrado a tu nombre."
            )
        }
        let lista: String
        if let ms = listaMs {
            lista = "la lista del teléfono de las \(horaDelDia(ms, zona: zona))"
        } else {
            lista = "la lista del teléfono"
        }
        // «…de las 9:18 p. m.» ya termina en punto (el de la abreviatura): no se le pone otro («p. m..»).
        let punto = lista.hasSuffix(".") ? "" : "."
        if firmaVerificada {
            return PresentacionPase(
                palabra: titulo, subpalabra: "SIN SEÑAL", completa: "\(titulo) · SIN SEÑAL", tono: .verde,
                explicacion: "El código se comprobó y el boleto está en \(lista)\(punto)"
            )
        }
        return PresentacionPase(
            palabra: titulo, subpalabra: "SIN SEÑAL", completa: "\(titulo) · SIN SEÑAL", tono: .ambar,
            explicacion: "Pasa según \(lista)\(punto) No se pudo comprobar el código: si dudas, pide su identificación."
        )
    }

    /// Lo que hay que hacer tras un aviso (la falla no es del boleto): una orden corta y clara, en mayúsculas.
    static func accionDeAviso(_ tipo: TipoAvisoPuerta) -> String {
        switch tipo {
        case .sesionVencida: return "ENTRA DE NUEVO"
        case .sinPermiso: return "AVISA A SUPERVISIÓN"
        case .sinSenal, .otro: return "REPITE EL ESCANEO"
        }
    }

    /// El tono con el que se ve un veredicto completo: un PASE sin poder comprobar el código NUNCA se ve verde completo;
    /// un rechazo es rojo y un aviso, ámbar.
    static func tono(
        de resultado: ResultadoPuerta, sinRed: Bool, firmaVerificada: Bool, listaMs: Int64? = nil, zona: TimeZone = .current
    ) -> TonoVeredicto {
        switch resultado {
        case .pase(let accion, _):
            return presentacionDePase(accion: accion, sinRed: sinRed, firmaVerificada: firmaVerificada, listaMs: listaMs, zona: zona).tono
        case .rechazo:
            return .rojo
        case .aviso:
            return .ambar
        }
    }

    /// Lo que tarda en cerrarse solo un PASE limpio (con señal o con el código comprobado, sin nada que revisar): el
    /// siguiente de la fila pasa sin un toque de más (capataz R2, PU-16).
    static let segundosPaseLimpio: Double = 1.5
    /// Un PASE que trae algo que revisar (nota para la puerta) o que no se pudo comprobar sin señal se queda más tiempo.
    static let segundosPaseConAviso: Double = 4

    /// Cuánto se queda el veredicto si nadie lo toca: un PASE limpio 1.5 s (4 s si trae algo que revisar o se validó sin
    /// poder comprobar el código). Un RECHAZO y un AVISO no se cierran solos (`nil`): se quedan hasta el toque, para que
    /// nunca se pasen de largo (PU-16).
    static func segundosVisible(de resultado: ResultadoPuerta, sinRed: Bool, firmaVerificada: Bool) -> Double? {
        switch resultado {
        case .pase(_, let boleto):
            let hayNota = !(boleto.nota ?? "").isEmpty
            return (hayNota || (sinRed && !firmaVerificada)) ? segundosPaseConAviso : segundosPaseLimpio
        case .aviso:
            return nil
        case .rechazo:
            return nil
        }
    }

    // MARK: Código y hora

    /// Un solo formato para el código de un boleto: `BT-` y las últimas 6 letras o números, en mayúsculas. «BT-7K2M9» se
    /// queda igual; un id largo del servidor («cm4x9k2p7q») pasa a «BT-9K2P7Q». Antes se mezclaban los dos formatos y no
    /// se podían comparar.
    static func codigoLegible(_ codigo: String?) -> String {
        let limpio = (codigo ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        if limpio.isEmpty { return "" }
        if limpio.uppercased().hasPrefix("BT-") { return limpio.uppercased() }
        // Un folio de orden («ORD-7KQ2-MX9P-4TRB») ya viene legible: se queda entero, no se recorta a «BT-…».
        if esFolioDeOrden(limpio) { return limpio.uppercased() }
        let alfanumericos = limpio.filter { (c: Character) -> Bool in c.isLetter || c.isNumber }
        if alfanumericos.isEmpty { return "" }
        return "BT-" + String(alfanumericos.suffix(6)).uppercased()
    }

    /// `ORD-XXXX-XXXX-XXXX`: tres grupos de 4 letras o números (el folio legible de una orden, 19-12-2026).
    static func esFolioDeOrden(_ texto: String) -> Bool {
        let partes: [String] = texto.uppercased().components(separatedBy: "-")
        guard partes.count == 4, partes[0] == "ORD" else { return false }
        return partes.dropFirst().allSatisfy { (grupo: String) -> Bool in
            grupo.count == 4 && grupo.allSatisfy { (c: Character) -> Bool in
                c.isASCII && (c.isLetter || c.isNumber)
            }
        }
    }

    private static let meses = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"]

    private static func calendario(_ zona: TimeZone) -> Calendar {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = zona
        return c
    }

    /// «6:42 p. m.» en la hora del dispositivo (no en UTC ni en otra zona). Va en 12 horas como el resto de la app
    /// (PU-17/18/22) y con espacios que no se parten: «9:41 / p. m.» jamás queda en dos renglones.
    static func horaDelDia(_ ms: Int64, zona: TimeZone = .current) -> String {
        let fecha = Date(timeIntervalSince1970: Double(ms) / 1000)
        let partes = calendario(zona).dateComponents([.hour, .minute], from: fecha)
        return hora12(hora: partes.hour ?? 0, minuto: partes.minute ?? 0)
    }

    /// Espacio que no deja partir el renglón.
    static let espacioFijo = "\u{00A0}"

    /// Cambia los espacios por espacios fijos: «9:41 p. m.» o «Fila C» no se parten en dos renglones (PU-18).
    static func sinPartir(_ texto: String) -> String {
        texto.replacingOccurrences(of: " ", with: espacioFijo)
    }

    /// Pega el último dato al anterior con un espacio fijo: «Fila C» o «Asiento 14» nunca dejan la «C» ni el «14» solos
    /// al final de un renglón (PU-18).
    static func sinHuerfanas(_ texto: String) -> String {
        guard let rango = texto.range(of: " ", options: .backwards) else { return texto }
        return texto.replacingCharacters(in: rango, with: espacioFijo)
    }

    /// «Sección Cielo 301 · Fila C · Asiento 14» → [«Sección Cielo 301», «Fila C», «Asiento 14»], cada uno sin huérfanas.
    static func partesDeLugar(_ lugar: String) -> [String] {
        let partes = lugar
            .components(separatedBy: "·")
            .map { (p: String) -> String in p.trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { (p: String) -> Bool in !p.isEmpty }
            .map { (p: String) -> String in sinHuerfanas(p) }
        return partes.isEmpty ? [lugar] : partes
    }

    /// La hora en 12 h con «a. m.» / «p. m.» unidos por espacios fijos. 0:05 → «12:05 a. m.»; 12:00 → «12:00 p. m.».
    static func hora12(hora: Int, minuto: Int) -> String {
        let h = ((hora % 24) + 24) % 24
        let h12 = h % 12 == 0 ? 12 : h % 12
        let sufijo = h < 12 ? "a.\u{00A0}m." : "p.\u{00A0}m."
        return String(format: "%d:%02d", h12, max(0, min(59, minuto))) + espacioFijo + sufijo
    }

    /// Hora del historial: «6:42 p. m.» si fue hoy; «12 dic · 6:42 p. m.» si fue otro día (a medianoche el supervisor no
    /// se confunde). Siempre en la hora del dispositivo.
    static func horaDeHistorial(_ ms: Int64, ahoraMs: Int64, zona: TimeZone = .current) -> String {
        let cal = calendario(zona)
        let fecha = Date(timeIntervalSince1970: Double(ms) / 1000)
        let ahora = Date(timeIntervalSince1970: Double(ahoraMs) / 1000)
        let hora = horaDelDia(ms, zona: zona)
        if cal.isDate(fecha, inSameDayAs: ahora) { return hora }
        let partes = cal.dateComponents([.day, .month], from: fecha)
        let mes = meses[max(0, min(11, (partes.month ?? 1) - 1))]
        return "\(partes.day ?? 1) \(mes) · \(hora)"
    }

    // MARK: Historial

    /// Quita el «(hace 4 min)» de un texto: en el veredicto dice cuánto pasó desde el primer escaneo, pero en el historial
    /// se quedaría congelado y mentiría una hora después (PU-22).
    static func sinHaceCuanto(_ texto: String) -> String {
        let sin = texto.replacingOccurrences(of: " \\(hace [^)]*\\)", with: "", options: .regularExpression)
        // «a las 9:41 p. m. (hace 2 h).» quedaba en «p. m..»: el punto de la abreviatura y el del final de la frase.
        return sin.replacingOccurrences(of: "(?<!\\.)\\.\\.$", with: ".", options: .regularExpression)
    }

    /// Lo que enseña un renglón del historial de escaneos: nombre o lugar, código con un solo formato y la señal.
    static func renglonDeHistorial(
        _ resultado: ResultadoPuerta, sinRed: Bool, firmaVerificada: Bool, listaMs: Int64? = nil, zona: TimeZone = .current
    ) -> RenglonHistorial {
        switch resultado {
        case .pase(let accion, let boleto):
            let p = presentacionDePase(accion: accion, sinRed: sinRed, firmaVerificada: firmaVerificada, listaMs: listaMs, zona: zona)
            let titular = (boleto.titular ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            let tieneTitular = !titular.isEmpty
            let codigo = codigoLegible(boleto.codigo)
            let principal: String
            if tieneTitular {
                principal = titular
            } else if sinRed {
                principal = codigo.isEmpty ? "Boleto" : "Boleto \(codigo)"
            } else {
                principal = boleto.lugar
            }
            var apoyo: [String] = []
            if tieneTitular, !codigo.isEmpty { apoyo.append(codigo) }
            if tieneTitular, !sinRed { apoyo.append(boleto.lugar) }
            return RenglonHistorial(
                titulo: p.completa, principal: principal,
                apoyo: apoyo.isEmpty ? nil : apoyo.joined(separator: " · "), tono: p.tono
            )
        case .rechazo(let r):
            var apoyo: [String] = []
            let codigo = codigoLegible(r.codigoBoleto)
            if !codigo.isEmpty { apoyo.append(codigo) }
            if r.sinRed { apoyo.append("Sin señal") }
            return RenglonHistorial(
                titulo: r.titulo, principal: sinHaceCuanto(r.detalle),
                apoyo: apoyo.isEmpty ? nil : apoyo.joined(separator: " · "), tono: .rojo
            )
        case .aviso(let a):
            return RenglonHistorial(titulo: a.titulo, principal: a.detalle, apoyo: nil, tono: .ambar)
        }
    }

    // MARK: Señal y cola

    /// «Sin señal · 3 por enviar» (ámbar) sin señal; «Sincronizando 3…» con señal mientras sube; «3 por enviar» con señal
    /// si falta. `nil` = no hay nada que decir (con señal y sin nada por enviar). Un solo origen para el encabezado,
    /// En vivo y Perfil.
    static func chipDeSenal(hayRed: Bool, pendientes: Int, sincronizando: Bool, hayLista: Bool) -> ChipSenal? {
        if !hayRed && pendientes > 0 {
            return ChipSenal(texto: "Sin señal · \(miles(pendientes)) por enviar", tono: .ambar)
        }
        if !hayRed && hayLista {
            return ChipSenal(texto: "Sin señal · validando en el teléfono", tono: .ambar)
        }
        if !hayRed {
            return ChipSenal(texto: "Sin señal · sin lista descargada", tono: .rojo)
        }
        if sincronizando {
            return ChipSenal(texto: "Sincronizando \(miles(pendientes))…", tono: .ambar)
        }
        if pendientes > 0 {
            return ChipSenal(texto: "\(miles(pendientes)) por enviar", tono: .ambar)
        }
        return nil
    }

    /// La línea de estado de la sincronización para Perfil y En vivo: «Todo enviado» o lo que falta.
    static func estadoDeSincronizacion(hayRed: Bool, pendientes: Int, sincronizando: Bool) -> String {
        if sincronizando { return "Enviando \(miles(pendientes)) escaneos…" }
        if pendientes > 0 && !hayRed { return "\(miles(pendientes)) por enviar cuando vuelva la señal" }
        if pendientes > 0 { return "\(miles(pendientes)) por enviar" }
        if !hayRed { return "Sin señal · nada pendiente" }
        return "Todo enviado"
    }

    /// Aforo «dentro» que se enseña: lo último que dijo el servidor más lo que se ha movido en este teléfono desde
    /// entonces. Sin dato del servidor: lo que se recuerda; sin nada, `nil` (se enseña «—»).
    static func aforoDentro(servidor: Int?, recordado: Int?, ajusteLocal: Int) -> Int? {
        guard let base = servidor ?? recordado else { return nil }
        return max(0, base + ajusteLocal)
    }

    /// Lo que se agrega a «¿Cerrar sesión?» en la puerta: los escaneos hechos sin señal que aún no subieron y la lista
    /// de boletos del aparato, que se borra al salir (PU-20). `nil` si no hay nada que avisar.
    static func avisoDeCierre(pendientes: Int, hayLista: Bool, aparato: String) -> String? {
        var partes: [String] = []
        if pendientes == 1 {
            partes.append("Tienes 1 escaneo sin enviar: conéctate antes de salir o se perderá.")
        } else if pendientes > 1 {
            partes.append("Tienes \(miles(pendientes)) escaneos sin enviar: conéctate antes de salir o se perderán.")
        }
        if hayLista {
            partes.append("La lista de boletos sin señal de este \(aparato) se borra al salir.")
        }
        return partes.isEmpty ? nil : partes.joined(separator: " ")
    }

    /// «Adentro ahora» = entradas − salidas, una sola fuente para En vivo, la cabecera del escáner y el Perfil (PU-07).
    /// Nunca baja de 0. Es el conteo de TODO el evento (todas las puertas); lo de «Esta sesión» es solo de este teléfono.
    static func dentroCoherente(entraron: Int, salieron: Int) -> Int {
        max(0, entraron - salieron)
    }

    /// Cómo se escribe una cifra de aforo: el número, o «—» cuando todavía no hay dato (nunca un «0» inventado).
    static func textoDeCifra(_ valor: Int?) -> String {
        guard let valor = valor else { return "—" }
        return Formato.entero(valor)
    }

    private static func miles(_ n: Int) -> String { Formato.entero(n) }
}

// MARK: Modo de la puerta, en grande

extension ModoPuerta {
    /// La palabra grande de la cabecera del visor y del veredicto.
    var palabraGrande: String {
        switch self {
        case .entrada: return "ENTRADA"
        case .salida: return "SALIDA"
        }
    }

    /// Ícono del modo (segundo canal además del color).
    var iconoDeModo: String {
        switch self {
        case .entrada: return "arrow.down.circle.fill"
        case .salida: return "arrow.up.circle.fill"
        }
    }

    /// Tono del modo: verde para entrada, ámbar para salida.
    var tonoDeModo: TonoVeredicto {
        switch self {
        case .entrada: return .verde
        case .salida: return .ambar
        }
    }
}

extension PuertaEnVivo {
    /// «Adentro ahora» coherente con las cifras de la misma pantalla: entraron − salieron.
    var dentroCoherente: Int {
        ReglasPuerta.dentroCoherente(entraron: entraron, salieron: salieron)
    }
}

// MARK: Lo que la puerta recuerda

/// La función elegida, con lo que hace falta para nombrarla aunque no haya señal para volver a pedirla.
struct FuncionRecordada: Equatable {
    let id: String
    let titulo: String
    let inicio: String?
    let recinto: String?

    private static let separador = "\u{1F}"

    func enLinea() -> String {
        [id, titulo, inicio ?? "", recinto ?? ""].joined(separator: Self.separador)
    }

    static func deLinea(_ linea: String?) -> FuncionRecordada? {
        guard let linea = linea else { return nil }
        let p = linea.components(separatedBy: separador)
        if p.count < 2 || p[0].trimmingCharacters(in: .whitespaces).isEmpty || p[1].trimmingCharacters(in: .whitespaces).isEmpty {
            return nil
        }
        func opcional(_ i: Int) -> String? {
            guard i < p.count else { return nil }
            return p[i].trimmingCharacters(in: .whitespaces).isEmpty ? nil : p[i]
        }
        return FuncionRecordada(id: p[0], titulo: p[1], inicio: opcional(2), recinto: opcional(3))
    }

    /// La función como la usa la pantalla (sin ofertas ni tipos de comprador, que la puerta no necesita).
    var comoFuncion: PuertaFuncion {
        PuertaFuncion(id: id, titulo: titulo, inicio: inicio, recinto: recinto)
    }

    init(id: String, titulo: String, inicio: String?, recinto: String?) {
        self.id = id
        self.titulo = titulo
        self.inicio = inicio
        self.recinto = recinto
    }

    init(_ f: PuertaFuncion) {
        self.init(id: f.id, titulo: f.titulo, inicio: f.inicio, recinto: f.recinto)
    }
}

/// Las cifras de la sesión de la puerta: sobreviven a girar el teléfono, cambiar de perfil o cerrar la app.
struct ContadoresPuerta: Equatable {
    var escaneos: Int
    var entradas: Int
    var salidas: Int
    var rechazos: Int
    var dentro: Int?

    static let cero = ContadoresPuerta(escaneos: 0, entradas: 0, salidas: 0, rechazos: 0, dentro: nil)

    func enLinea() -> String {
        "\(escaneos)|\(entradas)|\(salidas)|\(rechazos)|\(dentro.map { String($0) } ?? "")"
    }

    static func deLinea(_ linea: String?) -> ContadoresPuerta {
        guard let linea = linea else { return cero }
        let p = linea.components(separatedBy: "|")
        if p.count < 4 { return cero }
        var n: [Int] = []
        for texto in p.prefix(4) {
            guard let valor = Int(texto) else { return cero }
            n.append(valor)
        }
        let dentro: Int? = p.count > 4 ? Int(p[4]) : nil
        return ContadoresPuerta(escaneos: n[0], entradas: n[1], salidas: n[2], rechazos: n[3], dentro: dentro)
    }
}

// MARK: Medidas según la pantalla

/// Tamaños del veredicto según el tamaño de la pantalla (G9, G10): la palabra crece con el ancho útil y con el alto, pero
/// nunca pasa de lo que cabe en una línea; con letra muy grande la hoja se acota y se desplaza.
struct MedidasVeredicto: Equatable {
    /// Tamaño de la palabra («PASE») en puntos: es fijo, no cambia con la letra del teléfono.
    let palabra: CGFloat
    let titular: CGFloat
    let detalle: CGFloat
    let instruccion: CGFloat
    /// Ancho máximo del texto: en tableta no se estira a 1,400 pt.
    let anchoTexto: CGFloat
    /// Hoja baja (teléfono acostado): palabra y letra más chicas y menos aire para que quepa TODO, hasta «Toca para cerrar».
    var compacta = false
}

enum ReglasVeredicto {
    /// La hoja del veredicto nunca escala la letra por encima de esto (el veredicto debe caber sin perder la instrucción).
    static let letraTope: CGFloat = 1.3
    static let anchoTextoMax: CGFloat = 720

    /// Ancho de una letra mayúscula de la fuente de palabras, en múltiplos de su tamaño (con margen).
    private static let anchoPorLetra: CGFloat = 0.68

    /// Debajo de este alto de hoja el veredicto va compacto (un iPhone acostado: 0.92 de 402 pt = 370 pt).
    static let compactaDebajoDe: CGFloat = 400

    /// `ancho` y `alto` son los de la hoja del veredicto, en puntos.
    static func medidas(ancho: CGFloat, alto: CGFloat, palabra: String) -> MedidasVeredicto {
        let margen: CGFloat = 24
        let anchoTexto = min(max(ancho - 2 * margen, 160), anchoTextoMax)
        let letras = CGFloat(max(palabra.count, 4))
        let porAncho = anchoTexto / (letras * anchoPorLetra)
        // Hoja baja (teléfono acostado, ~370 pt): con una palabra de 92 pt y la letra mínima el pase con aviso medía ~400 pt
        // y «Final Regional» y «Toca para cerrar» quedaban fuera de la pantalla.
        let compacta = alto < compactaDebajoDe
        // Al menos el 25 % del alto en tabletas (se lee a un metro), sin pasar de lo que cabe a lo ancho.
        let techoPorAlto = compacta ? max(alto * 0.17, 56) : max(alto * 0.25, 88)
        let palabraPt = min(max(min(porAncho, techoPorAlto), 40), 280)
        let factor = min(max(min(ancho, alto * 0.62) / 360, compacta ? 0.85 : 1), 2.2)
        return MedidasVeredicto(
            palabra: palabraPt,
            titular: 30 * factor,
            detalle: 22 * factor,
            instruccion: 22 * factor,
            anchoTexto: anchoTexto,
            compacta: compacta
        )
    }

    /// Una tableta: su lado corto mide al menos 600 pt.
    static func esTableta(ancho: CGFloat, alto: CGFloat) -> Bool {
        min(ancho, alto) >= 600
    }

    /// Qué parte del alto cubre la hoja: más con letra grande o en horizontal, para que la instrucción no se corte. En
    /// una tableta la hoja es más baja (sobra pantalla y no debe tapar los contadores, PU-15), salvo con letra grande.
    /// `conAviso`: el veredicto trae una caja de texto más (lo que hay que revisar, la explicación sin señal): de pie en un
    /// teléfono la hoja de 0.66 quedaba corta y «Toca para cerrar» salía cortado, así que se le da más alto (0.76).
    static func fraccionDeAlto(apaisado: Bool, escalaDeLetra: CGFloat, tableta: Bool = false, conAviso: Bool = false) -> CGFloat {
        if tableta {
            if escalaDeLetra >= 1.3 { return 0.86 }
            return apaisado ? 0.66 : 0.5
        }
        if apaisado { return 0.92 }
        if escalaDeLetra >= 1.3 { return 0.86 }
        return conAviso ? 0.76 : 0.66
    }

    /// Ancho de la hoja con el teléfono acostado: cubre el visor y deja libre la columna de controles (PU-05); nunca
    /// menos de 360 pt para que la palabra se lea.
    static func anchoHojaApaisada(total: CGFloat, columnaLateral: CGFloat) -> CGFloat {
        min(total, max(total - columnaLateral, 360))
    }
}

/// Pestañas y píldora de función con letra grande (G15): a partir de 1.3 el nombre de la función va en dos líneas y se
/// quitan la fecha y la sede, que mandan el nombre fuera de la pantalla.
enum ReglasFuncion {
    static func lineasDeNombre(escalaDeLetra: CGFloat) -> Int { escalaDeLetra >= 1.3 ? 2 : 1 }
    static func conDetalle(escalaDeLetra: CGFloat) -> Bool { escalaDeLetra < 1.3 }
}
