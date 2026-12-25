import CoreGraphics
import Foundation

// Puerta v2 (20-12-2026): lógica pura de las piezas nuevas. Nada aquí toca la pantalla ni el reloj (todo recibe «ahora»), para
// poder probarlo sin simulador:
//  - las puertas de la función y «mi puerta» (P1, `GET access/events/:id/gates`),
//  - el lector externo / teclado (P2) y el código a mano (P3),
//  - deshacer una entrada (P4, `POST access/events/:id/undo-entry`),
//  - zoom y enfoque de la cámara (P5),
//  - cómo se ve cada veredicto a pantalla completa (palabra al 88 % del ancho, color por luminancia, cómo se cierra).

// MARK: Puertas de la función (P1)

/// Una puerta de la función. Su `id` es el `zoneId` que se manda al escanear (`AccessZone.id`).
struct PuertaDeAcceso: Identifiable, Equatable, Decodable {
    let id: String
    let nombre: String
    /// El rótulo largo que pone el API («Puerta Norte · VIP»); `nil` si no hay o es igual al nombre.
    let etiqueta: String?
    let capacidad: Int?

    enum CodingKeys: String, CodingKey { case id, name, label, capacity }

    init(id: String, nombre: String, etiqueta: String? = nil, capacidad: Int? = nil) {
        self.id = id
        self.nombre = nombre
        self.etiqueta = etiqueta
        self.capacidad = capacidad
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        guard let id = c.texto(.id), !id.isEmpty else {
            throw DecodingError.dataCorrupted(.init(codingPath: decoder.codingPath, debugDescription: "Puerta sin id"))
        }
        let nombre = c.texto(.name) ?? "Puerta"
        self.id = id
        self.nombre = nombre
        let rotulo = c.texto(.label)
        if let rotulo = rotulo, !rotulo.isEmpty, rotulo != nombre {
            self.etiqueta = rotulo
        } else {
            self.etiqueta = nil
        }
        self.capacidad = c.entero(.capacity)
    }
}

/// `GET access/events/:id/gates` → `{ eventId, gateRules, gates: [...] }`. Las puertas dañadas se saltan.
struct PuertasDeFuncion: Equatable, Decodable {
    /// La función tiene reglas por puerta: una puerta equivocada rebota. Sin reglas, las puertas solo cuentan.
    let reglas: Bool
    let puertas: [PuertaDeAcceso]

    enum CodingKeys: String, CodingKey { case gateRules, gates }

    init(reglas: Bool = false, puertas: [PuertaDeAcceso] = []) {
        self.reglas = reglas
        self.puertas = puertas
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.reglas = c.booleano(.gateRules) ?? false
        self.puertas = c.lista(.gates, de: PuertaDeAcceso.self)
    }

    /// Con una sola puerta (o ninguna) no hay nada que elegir.
    var hayQueElegir: Bool { puertas.count >= 2 }
}

enum ReglasPuertas {
    /// El nombre de una puerta por su id; `nil` si no se conoce.
    static func nombre(de id: String?, en puertas: [PuertaDeAcceso]) -> String? {
        guard let id = id, !id.isEmpty else { return nil }
        return puertas.first(where: { (p: PuertaDeAcceso) -> Bool in p.id == id })?.nombre
    }

    /// La puerta guardada solo vale si todavía existe en la lista que bajó (el evento pudo cambiar de puertas).
    static func vigente(_ guardada: String?, en puertas: [PuertaDeAcceso]) -> String? {
        guard let guardada = guardada, !guardada.isEmpty else { return nil }
        return puertas.contains(where: { (p: PuertaDeAcceso) -> Bool in p.id == guardada }) ? guardada : nil
    }

    /// Lo que dice el chip de «mi puerta» en Escanear. `nil` = no hay nada que elegir y no se dibuja.
    static func textoDelChip(puertas: [PuertaDeAcceso], elegida: String?, reglas: Bool) -> String? {
        guard puertas.count >= 2 else { return nil }
        if let nombre = nombre(de: elegida, en: puertas) { return nombre }
        return reglas ? "Elige tu puerta" : "Sin puerta"
    }

    /// ¿El chip pide la atención de quien está en la puerta? Sí cuando hay reglas y todavía no eligió.
    static func pideElegir(puertas: [PuertaDeAcceso], elegida: String?, reglas: Bool) -> Bool {
        puertas.count >= 2 && reglas && nombre(de: elegida, en: puertas) == nil
    }
}

// MARK: Lector externo y código a mano (P2, P3)

/// Junta las teclas de un lector externo (pistola Bluetooth o USB en modo teclado). Cada lectura llega como una ráfaga de
/// caracteres y termina con Enter; si pasa una pausa larga entre dos teclas, lo anterior se descarta (una persona que
/// teclea no es un lector).
struct BufferLectorExterno: Equatable {
    /// Pausa máxima entre dos teclas de la misma lectura.
    static let pausaMaximaMs: Int64 = 400
    /// Lo más largo que se junta (un QR firmado mide unos cientos de caracteres).
    static let largoMaximo = 2048

    private(set) var texto = ""
    private var ultimoMs: Int64 = 0

    init() {}

    /// Teclas nuevas. Devuelve la lectura completa cuando llega Enter o Tab; `nil` mientras sigue juntando.
    mutating func agregar(_ caracteres: String, ahoraMs: Int64) -> String? {
        if !texto.isEmpty && ahoraMs - ultimoMs > BufferLectorExterno.pausaMaximaMs { texto = "" }
        ultimoMs = ahoraMs
        for c in caracteres {
            if c == "\r" || c == "\n" || c == "\t" {
                let listo = texto.trimmingCharacters(in: .whitespacesAndNewlines)
                texto = ""
                return listo.isEmpty ? nil : listo
            }
            if texto.count < BufferLectorExterno.largoMaximo { texto.append(c) }
        }
        return nil
    }

    mutating func vaciar() {
        texto = ""
    }
}

enum CodigoManual {
    static let largoMinimo = 4
    static let largoMaximo = 64

    /// «bt-7k2m9 » → «BT-7K2M9». Un QR pegado (empieza con `{`) se deja tal cual.
    static func normalizar(_ crudo: String) -> String {
        let limpio = crudo.trimmingCharacters(in: .whitespacesAndNewlines)
        if limpio.hasPrefix("{") { return limpio }
        let sinEspacios = limpio.filter { (c: Character) -> Bool in !c.isWhitespace }
        return sinEspacios.uppercased()
    }

    /// Un código de boleto: letras, números y guiones, de 4 a 64 caracteres.
    static func esValido(_ codigo: String) -> Bool {
        let n = codigo.count
        guard n >= largoMinimo, n <= largoMaximo else { return false }
        return codigo.allSatisfy { (c: Character) -> Bool in
            (c.isASCII && (c.isLetter || c.isNumber)) || c == "-" || c == "_"
        }
    }

    /// Por qué no se puede mandar; `nil` si sí se puede.
    static func problema(_ codigo: String) -> String? {
        if codigo.isEmpty { return nil }
        if codigo.count < largoMinimo { return "Escribe el código completo del boleto." }
        if !esValido(codigo) { return "El código solo lleva letras, números y guiones." }
        return nil
    }

    /// ¿La cámara leyó el QR de un boleto en PDF o impreso? Trae solo el código, sin firma: viaja como `ticketCode`.
    static func esCodigoImpreso(_ texto: String) -> Bool {
        !esQr(texto) && esValido(normalizar(texto))
    }

    /// ¿La lectura de un lector externo es el texto de un QR (JSON firmado) o un código corto?
    static func esQr(_ texto: String) -> Bool {
        texto.trimmingCharacters(in: .whitespacesAndNewlines).hasPrefix("{")
    }
}

// MARK: Deshacer una entrada (P4)

/// `POST access/events/:id/undo-entry` → `{ ok, ticketId, ticketCode, status, undone }`.
struct RespuestaDeshacerPuerta: Equatable, Decodable {
    let ok: Bool
    let boletoId: String?
    let codigo: String?
    /// «ENTRY» o «REENTRY»: lo que se deshizo.
    let deshecho: String?

    enum CodingKeys: String, CodingKey { case ok, ticketId, ticketCode, undone }

    init(ok: Bool = true, boletoId: String? = nil, codigo: String? = nil, deshecho: String? = nil) {
        self.ok = ok
        self.boletoId = boletoId
        self.codigo = codigo
        self.deshecho = deshecho
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.ok = c.booleano(.ok) ?? true
        self.boletoId = c.texto(.ticketId)
        self.codigo = c.texto(.ticketCode)
        self.deshecho = c.texto(.undone)
    }
}

/// La última entrada de este teléfono que todavía se puede deshacer.
struct EntradaDeshacible: Identifiable, Equatable {
    /// El id del veredicto con que se marcó.
    let id: Int
    /// El código del boleto tal como lo dijo el servidor (para buscarlo si no se conoce su id).
    let codigo: String
    /// El id del boleto: sale del QR (`t`). `nil` si se escribió el código a mano.
    let boletoId: String?
    let nombre: String?
    let accion: AccionPuerta
    /// Cuándo se marcó (ms desde 1970).
    let ms: Int64
    /// Una entrada de demostración (solo en la versión de pruebas) nunca llega al servidor.
    var esDemo = false
}

enum ReglasDeshacer {
    /// El servidor solo deja deshacer en los primeros 10 minutos (`UNDO_ENTRY_WINDOW_MS`).
    static let ventanaMs: Int64 = 10 * 60 * 1000
    /// Cuánto se queda a la vista el aviso «Entrada marcada · Deshacer».
    static let segundosDelAviso: Double = 10

    /// ¿Esta acción se puede deshacer? Solo una entrada o un reingreso; una salida no.
    static func esDeshacible(_ accion: AccionPuerta) -> Bool {
        accion != .salida
    }

    /// ¿Todavía está dentro de la ventana de 10 minutos?
    static func dentroDeLaVentana(marcadaMs: Int64, ahoraMs: Int64) -> Bool {
        let paso = max(0, ahoraMs - marcadaMs)
        return paso <= ventanaMs
    }

    static func puede(accion: AccionPuerta, marcadaMs: Int64, ahoraMs: Int64) -> Bool {
        esDeshacible(accion) && dentroDeLaVentana(marcadaMs: marcadaMs, ahoraMs: ahoraMs)
    }

    /// Minutos que quedan para deshacerla (al menos 1 mientras se pueda).
    static func minutosRestantes(marcadaMs: Int64, ahoraMs: Int64) -> Int {
        let resta = ventanaMs - max(0, ahoraMs - marcadaMs)
        if resta <= 0 { return 0 }
        return Int((resta + 59_999) / 60_000)
    }

    /// El texto de un fallo del servidor al deshacer, en palabras de la puerta. El API ya contesta en español.
    static func textoDeFallo(codigo: Int, mensaje: String) -> String {
        switch codigo {
        case 0: return "Sin señal: no se pudo deshacer. Inténtalo de nuevo con señal."
        case 401: return "Tu sesión venció. Vuelve a entrar."
        case 403: return mensaje.isEmpty ? "Solo quien marcó la entrada o un administrador la deshace." : mensaje
        case 404: return "No se encontró el boleto en esta función."
        case 409: return mensaje.isEmpty ? "Esta entrada ya no se puede deshacer." : mensaje
        default: return mensaje.isEmpty ? "No se pudo deshacer. Inténtalo de nuevo." : mensaje
        }
    }

    /// El id del boleto dentro del texto de un QR (`{"v":1,"t":"<id>","e":…,"s":"<firma>"}`); `nil` si no es un QR de boleto.
    static func idDeQr(_ texto: String) -> String? {
        let limpio = texto.trimmingCharacters(in: .whitespacesAndNewlines)
        guard limpio.hasPrefix("{"), let datos = limpio.data(using: .utf8),
              let objeto = (try? JSONSerialization.jsonObject(with: datos)) as? [String: Any],
              let t = objeto["t"] as? String, !t.isEmpty, t.count <= 64 else { return nil }
        return t
    }
}

// MARK: Zoom y enfoque (P5)

/// Cómo está el teléfono respecto a la cámara: decide de qué lado cae un toque sobre la imagen.
enum OrientacionDeVisor: Equatable {
    case vertical
    case horizontalDerecha
    case horizontalIzquierda
    case invertida
}

enum ReglasCamaraPuerta {
    /// El zoom más grande que se ofrece: más allá el QR se desenfoca y tiembla.
    static let zoomMaximoOfrecido: CGFloat = 6
    /// Los saltos del botón de zoom.
    static let pasosDeZoom: [CGFloat] = [1, 2, 3]

    /// El toque (en puntos del visor) convertido al punto de interés de la cámara (0…1, con el sensor girado).
    static func puntoDeEnfoque(
        x: CGFloat, y: CGFloat, ancho: CGFloat, alto: CGFloat, orientacion: OrientacionDeVisor
    ) -> CGPoint {
        let w = max(ancho, 1)
        let h = max(alto, 1)
        let nx = min(max(x / w, 0), 1)
        let ny = min(max(y / h, 0), 1)
        switch orientacion {
        case .vertical: return CGPoint(x: ny, y: 1 - nx)
        case .horizontalDerecha: return CGPoint(x: nx, y: ny)
        case .horizontalIzquierda: return CGPoint(x: 1 - nx, y: 1 - ny)
        case .invertida: return CGPoint(x: 1 - ny, y: nx)
        }
    }

    /// El zoom pedido, dentro de lo que la cámara admite y de lo que se ofrece.
    static func limitarZoom(_ pedido: CGFloat, minimo: CGFloat, maximo: CGFloat) -> CGFloat {
        let piso = max(minimo, 1)
        let techo = max(min(maximo, zoomMaximoOfrecido), piso)
        return min(max(pedido, piso), techo)
    }

    /// El siguiente salto del botón de zoom (1× → 2× → 3× → 1×), sin pasar de lo que la cámara admite.
    static func siguienteZoom(actual: CGFloat, maximo: CGFloat) -> CGFloat {
        for paso in pasosDeZoom where paso > actual + 0.05 && paso <= maximo + 0.01 {
            return paso
        }
        return 1
    }

    /// El zoom tras un pellizco: la escala del gesto aplicada al zoom con el que empezó.
    static func zoomPorPellizco(base: CGFloat, escala: CGFloat, minimo: CGFloat, maximo: CGFloat) -> CGFloat {
        limitarZoom(base * max(escala, 0.1), minimo: minimo, maximo: maximo)
    }

    /// «1×», «2×», «2.5×».
    static func etiquetaDeZoom(_ zoom: CGFloat) -> String {
        let redondo = (zoom * 10).rounded() / 10
        if abs(redondo - redondo.rounded()) < 0.05 { return "\(Int(redondo.rounded()))×" }
        return String(format: "%.1f×", Double(redondo))
    }
}

// MARK: La palabra grande

enum ReglasPalabra {
    /// La palabra ocupa esta parte del ancho (entre el 85 % y el 90 % que pide el diseño).
    static let fraccionDelAncho: CGFloat = 0.88
    static let puntosMinimos: CGFloat = 44
    static let puntosMaximos: CGFloat = 240
    /// Hasta este largo la palabra va en un renglón.
    static let largoDeUnRenglon = 9

    /// Parte un titular largo en dos renglones (el reparto más parejo) para que las letras salgan más grandes:
    /// «BOLETO NO VÁLIDO» → «BOLETO NO» / «VÁLIDO». Una palabra sola o un titular corto va en un renglón.
    static func lineas(_ texto: String) -> [String] {
        let limpio = texto.trimmingCharacters(in: .whitespacesAndNewlines)
        let palabras = limpio.split(separator: " ").map { (p: Substring) -> String in String(p) }
        if palabras.count <= 1 || limpio.count <= largoDeUnRenglon { return [limpio] }
        var mejor: [String] = [limpio]
        var mejorMaximo = Int.max
        for corte in 1..<palabras.count {
            let primera = palabras[0..<corte].joined(separator: " ")
            let segunda = palabras[corte..<palabras.count].joined(separator: " ")
            let mayor = max(primera.count, segunda.count)
            if mayor < mejorMaximo {
                mejorMaximo = mayor
                mejor = [primera, segunda]
            }
        }
        return mejor
    }

    /// El renglón más ancho (por número de letras): el que manda el tamaño cuando no se mide.
    static func masLarga(_ lineas: [String]) -> String {
        lineas.max(by: { (a: String, b: String) -> Bool in a.count < b.count }) ?? ""
    }

    /// Puntos de la letra para que el renglón más ancho ocupe `fraccionDelAncho` del ancho disponible.
    /// - `anchoA100`: lo que mide el renglón más ancho con la letra a 100 pt.
    /// - `altoDisponible`: sirve de techo para que la palabra no se coma la pantalla en horizontal.
    static func puntos(
        anchoA100: CGFloat, anchoDisponible: CGFloat, altoDisponible: CGFloat, renglones: Int
    ) -> CGFloat {
        let porAncho = 100 * anchoDisponible * fraccionDelAncho / max(anchoA100, 1)
        let porAlto = altoDisponible * 0.36 / CGFloat(max(renglones, 1))
        return min(max(min(porAncho, porAlto), puntosMinimos), puntosMaximos)
    }
}

// MARK: Cómo se ve un veredicto (v2)

/// Las cuatro familias de color del veredicto. Se distinguen por LUMINANCIA (también en blanco y negro): rechazo oscuro,
/// pase medio, «pide ID» claro y «repite» el más oscuro; además cada una lleva palabra e ícono propios.
enum FamiliaVeredicto: Equatable {
    case pase
    case pideId
    case rechazo
    case repite
}

/// La vibración de cada veredicto: pase, aviso y rechazo se sienten distinto.
enum HapticoVeredicto: Equatable {
    case pase
    case aviso
    case rechazo
}

/// Todo lo que el veredicto a pantalla completa necesita saber, ya resuelto. La pantalla solo lo dibuja.
struct AspectoVeredicto: Equatable {
    let familia: FamiliaVeredicto
    /// La palabra grande («PASE», «PIDE ID», «YA ENTRÓ», «REPITE»).
    let palabra: String
    /// Un dato corto debajo de la palabra («SIN SEÑAL», «SIN SEÑAL · SIN COMPROBAR»).
    let chip: String?
    let icono: String
    let nombre: String?
    /// «Sección Cielo 301».
    let seccion: String?
    /// «Fila C · Asiento 14».
    let filaYAsiento: String?
    let tipoDeBoleto: String?
    /// La nota para la puerta, en una línea: «REVISA: Credencial INAPAM vigente». Un pase con franja no se cierra solo.
    let franja: String?
    /// El motivo (rechazo) o lo que pasó (aviso, sin señal).
    let detalle: String?
    let consejo: String?
    /// «Boleto BT-7K2M9».
    let codigo: String?
    /// Solo «YA ENTRÓ»: «5:15 p. m. · hace 4 min».
    let cuando: String?
    /// Solo «YA ENTRÓ»: «Puerta Norte».
    let puertaDeLaPrimera: String?
    /// Segundos para cerrarse solo; `nil` = espera el toque.
    let segundosParaCerrar: Double?
    /// El texto del botón grande de abajo; `nil` = sin botón (se cierra solo o con un toque).
    let boton: String?
    /// El borde de rayas del pase que no se pudo comprobar.
    let bordeRayado: Bool
    let haptico: HapticoVeredicto
    /// El sonido: «aviso» también para un pase sin comprobar.
    let sonido: HapticoVeredicto
    /// «Dejar pasar a mano»: la puerta no decide sola.
    var puedeDejarPasar = false

    var cierraSolo: Bool { segundosParaCerrar != nil }
}

enum ConstructorDeAspecto {
    /// Un pase limpio se cierra solo a los 1.5 s; lo demás espera a quien está en la puerta.
    static let segundosPaseLimpio: Double = 1.5
    static let textoYaRevise = "Ya revisé · siguiente"
    static let textoEntendido = "Entendido · siguiente"
    static let textoEscanearDeNuevo = "Escanear de nuevo"
    static let textoNoPasa = "No pasa · siguiente"

    static func de(_ veredicto: VeredictoPuerta, puertas: [PuertaDeAcceso] = [], ahoraMs: Int64 = 0) -> AspectoVeredicto {
        switch veredicto.resultado {
        case .pase(let accion, let boleto):
            return aspectoDePase(veredicto, accion: accion, boleto: boleto)
        case .rechazo(let rechazo):
            return aspectoDeRechazo(rechazo, puertas: puertas, ahoraMs: ahoraMs)
        case .aviso(let aviso):
            return aspectoDeAviso(aviso)
        }
    }

    private static func vacio(_ texto: String?) -> String? {
        guard let texto = texto else { return nil }
        let limpio = texto.trimmingCharacters(in: .whitespacesAndNewlines)
        return limpio.isEmpty ? nil : limpio
    }

    private static func aspectoDePase(_ veredicto: VeredictoPuerta, accion: AccionPuerta, boleto: PuertaBoleto) -> AspectoVeredicto {
        let presentacion = veredicto.presentacionDePase
        let sinComprobar = presentacion?.tono == .ambar
        let nota = vacio(boleto.nota)
        let partes = ReglasPuerta.partesDeLugar(boleto.lugar)
        let sinSenal = veredicto.sinRed
        var nombre = vacio(boleto.titular)
        if nombre == nil { nombre = sinSenal ? "Sin datos del titular" : "Sin nombre en el boleto" }
        let codigoLegible = ReglasPuerta.codigoLegible(boleto.codigo)
        let hayLugar = !sinSenal && !partes.isEmpty
        let chip: String?
        if sinComprobar {
            chip = "SIN SEÑAL · SIN COMPROBAR"
        } else {
            chip = presentacion?.subpalabra
        }
        let franja = nota.map { (n: String) -> String in "REVISA: " + n }
        let seCierraSolo = !sinComprobar && franja == nil
        let boton: String? = seCierraSolo ? nil : textoYaRevise
        return AspectoVeredicto(
            familia: sinComprobar ? .pideId : .pase,
            palabra: sinComprobar ? "PIDE ID" : accion.titulo,
            chip: chip,
            icono: sinComprobar ? "person.text.rectangle.fill" : "checkmark.circle.fill",
            nombre: nombre,
            seccion: hayLugar ? partes.first : nil,
            filaYAsiento: hayLugar && partes.count > 1 ? partes.dropFirst().joined(separator: " · ") : nil,
            tipoDeBoleto: sinSenal ? nil : vacio(boleto.tipo),
            franja: franja,
            // PIDE ID: la orden va CORTA y grande («Pide su identificación», legible a un metro) y lo que pasó, debajo y más chico.
            // Antes era un párrafo de 4 renglones a 20 pt (capturas iPhone, ronda 1). La explicación completa sigue en `PresentacionPase`.
            detalle: sinComprobar ? textoPideIdentificacion : presentacion?.explicacion,
            consejo: sinComprobar ? porQueSePideIdentificacion(presentacion?.explicacion) : nil,
            codigo: sinSenal && !codigoLegible.isEmpty ? "Boleto " + codigoLegible : nil,
            cuando: nil,
            puertaDeLaPrimera: nil,
            segundosParaCerrar: seCierraSolo ? segundosPaseLimpio : nil,
            boton: boton,
            bordeRayado: sinComprobar,
            haptico: sinComprobar ? .aviso : .pase,
            sonido: sinComprobar ? .aviso : .pase
        )
    }

    static let textoPideIdentificacion = "Pide su identificación"

    /// «Pasa según la lista del teléfono de las 8:08 p. m. No se pudo comprobar el código: si dudas, pide su identificación.» →
    /// «Pasa según la lista del teléfono de las 8:08 p. m. No se pudo comprobar el código.» (la orden ya va en grande arriba).
    static func porQueSePideIdentificacion(_ explicacion: String?) -> String? {
        guard let explicacion = vacio(explicacion) else { return nil }
        let cola = ": si dudas, pide su identificación."
        if explicacion.hasSuffix(cola) { return String(explicacion.dropLast(cola.count)) + "." }
        return explicacion
    }

    private static func aspectoDeRechazo(_ rechazo: RechazoPuerta, puertas: [PuertaDeAcceso], ahoraMs: Int64) -> AspectoVeredicto {
        var cuando: String?
        var puerta: String?
        if rechazo.yaEntro, let primera = rechazo.primeraMs {
            cuando = cuandoEntro(primeraMs: primera, ahoraMs: ahoraMs)
            puerta = ReglasPuertas.nombre(de: rechazo.primeraPuertaId, en: puertas)
        }
        let codigoLegible = ReglasPuerta.codigoLegible(rechazo.codigoBoleto)
        // De quién es y dónde se sienta, solo si el servidor lo mandó (el rechazo trae `ticket` en 409 y WRONG_GATE).
        var titular: String?
        var seccion: String?
        var filaYAsiento: String?
        var tipo: String?
        if let datos = rechazo.boleto {
            titular = vacio(datos.titular)
            tipo = vacio(datos.tipo)
            let conLugar: Bool = vacio(datos.seccion) != nil || vacio(datos.fila) != nil || vacio(datos.asiento) != nil
            if conLugar {
                let partes = ReglasPuerta.partesDeLugar(datos.lugar)
                seccion = partes.first
                filaYAsiento = partes.count > 1 ? partes.dropFirst().joined(separator: " · ") : nil
            }
        }
        // Con la hora y la puerta a la vista, el texto largo («ya se escaneó a las…») sobra: se queda el consejo.
        let detalle: String? = cuando != nil ? nil : vacio(PuertaFormatos.unificarHoras(rechazo.detalle))
        let consejo: String? = vacio(rechazo.consejo).map { (c: String) -> String in PuertaFormatos.unificarHoras(c) }
        return AspectoVeredicto(
            familia: .rechazo,
            palabra: rechazo.titulo,
            chip: rechazo.sinRed ? "SIN SEÑAL" : nil,
            icono: iconoDeRechazo(titulo: rechazo.titulo, yaEntro: rechazo.yaEntro),
            nombre: titular,
            seccion: seccion,
            filaYAsiento: filaYAsiento,
            tipoDeBoleto: tipo,
            franja: nil,
            detalle: detalle,
            consejo: consejo,
            codigo: codigoLegible.isEmpty ? nil : "Boleto " + codigoLegible,
            cuando: cuando,
            puertaDeLaPrimera: puerta,
            segundosParaCerrar: nil,
            boton: rechazo.decidir != nil ? textoNoPasa : textoEntendido,
            bordeRayado: false,
            haptico: .rechazo,
            sonido: .rechazo,
            puedeDejarPasar: rechazo.decidir != nil
        )
    }

    /// Cada rechazo con su ícono: un boleto de OTRA PUERTA o de OTRA FUNCIÓN no es un boleto falso, y la persona en la puerta tiene
    /// que verlo de lejos (antes los tres eran el mismo octágono con una X). Los demás siguen con el octágono.
    static func iconoDeRechazo(titulo: String, yaEntro: Bool) -> String {
        if yaEntro { return "person.fill.xmark" }
        switch titulo {
        case "PUERTA INCORRECTA": return "arrow.triangle.turn.up.right.diamond.fill"
        case "OTRA FUNCIÓN": return "calendar.badge.exclamationmark"
        default: return "xmark.octagon.fill"
        }
    }

    private static func aspectoDeAviso(_ aviso: AvisoPuerta) -> AspectoVeredicto {
        let sinSenal = aviso.tipo == .sinSenal
        return AspectoVeredicto(
            familia: .repite,
            palabra: sinSenal ? "REPITE" : aviso.titulo,
            chip: sinSenal ? "SIN SEÑAL" : nil,
            icono: sinSenal ? "wifi.slash" : "exclamationmark.triangle.fill",
            nombre: nil,
            seccion: nil,
            filaYAsiento: nil,
            tipoDeBoleto: nil,
            franja: nil,
            detalle: sinSenal ? "No se marcó nada. Vuelve a escanear." : vacio(PuertaFormatos.unificarHoras(aviso.detalle)),
            consejo: sinSenal ? nil : vacio(ReglasPuerta.accionDeAviso(aviso.tipo)),
            codigo: nil,
            cuando: nil,
            puertaDeLaPrimera: nil,
            segundosParaCerrar: nil,
            boton: sinSenal ? textoEscanearDeNuevo : textoEntendido,
            bordeRayado: false,
            haptico: .aviso,
            sonido: .aviso
        )
    }

    /// «5:15 p. m. · hace 4 min»: la hora exacta de la primera lectura (hora de México) y cuánto pasó.
    static func cuandoEntro(primeraMs: Int64, ahoraMs: Int64) -> String {
        let primera = Date(timeIntervalSince1970: Double(primeraMs) / 1000)
        let hora = ReglasPuerta.sinPartir(Formato.hora(primera))
        if ahoraMs <= 0 { return hora }
        let ahora = Date(timeIntervalSince1970: Double(ahoraMs) / 1000)
        return hora + " · " + InterpretePuerta.haceCuanto(desde: primera, hasta: ahora)
    }
}

#if DEBUG
/// Solo en la versión de pruebas: tres puertas de demostración para las capturas (`-BT_DEMO_PUERTAS 1`) y para «YA ENTRÓ».
enum PuertasDeDemostracion {
    static let norte = PuertaDeAcceso(id: "demo-norte", nombre: "Puerta Norte", etiqueta: nil, capacidad: 1200)
    static let sur = PuertaDeAcceso(id: "demo-sur", nombre: "Puerta Sur", etiqueta: nil, capacidad: 800)
    static let vip = PuertaDeAcceso(id: "demo-vip", nombre: "Puerta VIP", etiqueta: "Solo palcos", capacidad: 150)
    static let lista: [PuertaDeAcceso] = [norte, sur, vip]
}
#endif

// MARK: Textos nuevos

enum PuertaTextosV2 {
    /// «3 rebotes por puerta equivocada».
    static func rebotes(_ cantidad: Int) -> String {
        cantidad == 1 ? "1 rebote por puerta equivocada" : "\(Formato.entero(cantidad)) rebotes por puerta equivocada"
    }

    /// Una línea que explica para qué sirve elegir la puerta.
    static func explicacionDePuertas(reglas: Bool) -> String {
        reglas
            ? "Cada boleto pasa solo por su puerta. Si escaneas en otra, la app te avisa «puerta equivocada» y no lo marca."
            : "Sirve para contar cuánta gente pasa por cada puerta."
    }
}

// MARK: Rediseño 12 (20-12-2026): el lugar en columnas y el contexto de arriba

/// Una columna de «Sección · Fila · Asiento»: la etiqueta chica arriba y el valor grande abajo. Sin etiqueta, solo el valor.
struct ColumnaDeLugar: Equatable, Identifiable {
    let etiqueta: String?
    let valor: String

    var id: String { (etiqueta ?? "") + "|" + valor }
}

extension ConstructorDeAspecto {

    /// «Sección Cielo 301» y «Fila C · Asiento 14» → [Sección / Cielo 301], [Fila / C], [Asiento / 14]. Lo que el servidor no dijo no
    /// se inventa: sin lugar, no hay columnas.
    static func columnasDeLugar(seccion: String?, filaYAsiento: String?) -> [ColumnaDeLugar] {
        var partes: [String] = []
        if let seccion, !seccion.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { partes.append(seccion) }
        if let filaYAsiento, !filaYAsiento.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            partes.append(contentsOf: ReglasPuerta.partesDeLugar(filaYAsiento))
        }
        return partes.map { (parte: String) -> ColumnaDeLugar in columnaDeLugar(parte) }
    }

    private static func columnaDeLugar(_ parte: String) -> ColumnaDeLugar {
        let limpio: String = parte.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let corte = limpio.firstIndex(where: { (c: Character) -> Bool in c.isWhitespace }) else {
            return ColumnaDeLugar(etiqueta: nil, valor: limpio)
        }
        // Solo «Sección», «Fila» y «Asiento» son etiquetas; «Admisión general» o «Cielo 301» son el valor entero.
        let primera: String = String(limpio[..<corte])
        guard ["Sección", "Fila", "Asiento"].contains(primera) else {
            return ColumnaDeLugar(etiqueta: nil, valor: limpio)
        }
        let etiqueta: String = primera
        let valor: String = String(limpio[limpio.index(after: corte)...]).trimmingCharacters(in: .whitespacesAndNewlines)
        return valor.isEmpty ? ColumnaDeLugar(etiqueta: nil, valor: etiqueta) : ColumnaDeLugar(etiqueta: etiqueta, valor: valor)
    }
}

/// Lo que va arriba a la izquierda del veredicto a pantalla completa, debajo del nombre del evento.
enum ContextoDeVeredicto {

    /// «Entrada · Puerta Norte», con lo que se sabe: sin puerta elegida solo «Entrada»; sin nada, `nil`.
    static func linea(modo: ModoPuerta?, puerta: String?) -> String? {
        var partes: [String] = []
        if let modo { partes.append(modo.etiqueta) }
        if let puerta {
            let limpia: String = puerta.trimmingCharacters(in: .whitespacesAndNewlines)
            if !limpia.isEmpty { partes.append(limpia) }
        }
        return partes.isEmpty ? nil : partes.joined(separator: " · ")
    }
}
