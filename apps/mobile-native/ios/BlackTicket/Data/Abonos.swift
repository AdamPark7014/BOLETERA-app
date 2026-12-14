import Foundation

// Abonos de temporada (comprador). Mismo contrato que la web (`/abonos`) y que Android (`data/Abonos.kt`, commit 9ef3aca):
//   GET  season/public/:orgSlug                    → abonos a la venta de la organización (sin sesión)
//   POST season/checkout                           → { seasonPassId, quantity 1–10, paymentMethod } (con sesión)
//   GET  season/checkout/:publicId                 → estado del pago (con sesión, solo el propio)
//   POST season/checkout/:publicId/demo-confirm    → solo en modo demo
//   GET  season/mine                               → «Mis abonos» (solo pagados)
//
// La regla de negocio (precio, existencias, ventana de pago) vive en el API. Aquí solo se traduce a modelos y se dicen en
// español claro los estados. Todo lo puro vive aquí para probarlo sin red (`AbonosTests`).

// MARK: Modelos

struct AbonoEvento: Equatable {
    let slug: String?
    let titulo: String
    let empieza: String?
    let imagen: String?
}

struct Abono: Equatable, Identifiable {
    let id: String
    let slug: String?
    let nombre: String
    let descripcion: String?
    /// «Temporada 2027».
    let temporada: String?
    let empieza: String?
    let termina: String?
    /// Precio de UN abono, tal como lo manda el API (texto decimal). Es lo único que la app muestra por sí misma.
    let precio: Double
    let moneda: String
    let beneficios: [String]
    let sede: String?
    let agotado: Bool
    let numEventos: Int
    let eventos: [AbonoEvento]

    init(
        id: String, slug: String? = nil, nombre: String = "Abono", descripcion: String? = nil, temporada: String? = nil,
        empieza: String? = nil, termina: String? = nil, precio: Double = 0, moneda: String = "MXN",
        beneficios: [String] = [], sede: String? = nil, agotado: Bool = false, numEventos: Int = 0,
        eventos: [AbonoEvento] = []
    ) {
        self.id = id
        self.slug = slug
        self.nombre = nombre
        self.descripcion = descripcion
        self.temporada = temporada
        self.empieza = empieza
        self.termina = termina
        self.precio = precio
        self.moneda = moneda
        self.beneficios = beneficios
        self.sede = sede
        self.agotado = agotado
        self.numEventos = numEventos
        self.eventos = eventos
    }
}

struct CatalogoAbonos: Equatable {
    let organizacion: String?
    let abonos: [Abono]
}

/// Lo que importa para la pantalla: qué decirle a la persona y si se sigue esperando al banco.
enum EstadoCompraAbono: Equatable {
    case pendiente, pagada, rechazada, enDevolucion, cerrada
}

/// Una compra de abonos en curso o terminada (`season/checkout`).
struct CompraAbono: Equatable {
    let publicId: String
    let estado: EstadoCompraAbono
    let nombre: String
    let cantidad: Int
    /// Importe EXACTO que cobra el API; es el que se enseña en la pantalla de pago.
    let monto: Double
    let moneda: String
    let metodo: String
    let venceEn: String?
    let completadaEn: String?
    /// Solo viene al crear la compra y solo con tarjeta real.
    let redirectUrl: String?
    let referencia: String?
    let clabe: String?
    let concepto: String?
    let demo: Bool

    init(
        publicId: String, estado: EstadoCompraAbono = .pendiente, nombre: String = "Abono", cantidad: Int = 1,
        monto: Double = 0, moneda: String = "MXN", metodo: String = "CARD", venceEn: String? = nil,
        completadaEn: String? = nil, redirectUrl: String? = nil, referencia: String? = nil, clabe: String? = nil,
        concepto: String? = nil, demo: Bool = false
    ) {
        self.publicId = publicId
        self.estado = estado
        self.nombre = nombre
        self.cantidad = cantidad
        self.monto = monto
        self.moneda = moneda
        self.metodo = metodo
        self.venceEn = venceEn
        self.completadaEn = completadaEn
        self.redirectUrl = redirectUrl
        self.referencia = referencia
        self.clabe = clabe
        self.concepto = concepto
        self.demo = demo
    }

    /// La misma compra con otra dirección de banco (la lectura de estado no la trae).
    func conRedirect(_ url: String?) -> CompraAbono {
        CompraAbono(
            publicId: publicId, estado: estado, nombre: nombre, cantidad: cantidad, monto: monto, moneda: moneda,
            metodo: metodo, venceEn: venceEn, completadaEn: completadaEn, redirectUrl: url, referencia: referencia,
            clabe: clabe, concepto: concepto, demo: demo
        )
    }
}

/// Un renglón de «Mis abonos» (`season/mine`): compras ya pagadas.
struct AbonoComprado: Equatable, Identifiable {
    let id: String
    let cantidad: Int
    let total: Double
    let comprado: String?
    let nombre: String
    let temporada: String?
    let empieza: String?
    let termina: String?
    let sede: String?

    init(
        id: String, cantidad: Int = 1, total: Double = 0, comprado: String? = nil, nombre: String = "Abono",
        temporada: String? = nil, empieza: String? = nil, termina: String? = nil, sede: String? = nil
    ) {
        self.id = id
        self.cantidad = cantidad
        self.total = total
        self.comprado = comprado
        self.nombre = nombre
        self.temporada = temporada
        self.empieza = empieza
        self.termina = termina
        self.sede = sede
    }
}

// MARK: Reglas puras

enum Abonos {

    /// Cuántos abonos se pueden comprar en un pago: el límite del API (`quantity` 1–10).
    static let cantidadMin = 1
    static let cantidadMax = 10

    /// Cada cuánto se vuelve a preguntar si el banco ya acreditó el pago (igual que la web y Android: 4 s).
    static let sondeoSegundos = 4

    /// Los métodos que el API de abonos acepta, en el orden de la web.
    static let metodosAceptados = ["CARD", "SPEI", "OXXO"]

    /// La cantidad siempre dentro de lo que el API acepta.
    static func acotarCantidad(_ n: Int) -> Int { min(cantidadMax, max(cantidadMin, n)) }

    /// Total que se enseña ANTES de pagar: precio de un abono × cantidad. El API cobra exactamente eso (sin cargos extra
    /// para abonos); el importe que vale es el que devuelve `season/checkout` y es el único que se enseña en el pago.
    static func total(precioUnitario: Double, cantidad: Int) -> Double {
        precioUnitario * Double(acotarCantidad(cantidad))
    }

    /// El abono que queda elegido al abrir: el primero que aún se puede comprar (como la web).
    static func abonoInicial(_ abonos: [Abono]) -> Abono? {
        abonos.first(where: { (a: Abono) -> Bool in !a.agotado })
    }

    /// Métodos que se ofrecen: los que el cobro tiene encendidos (`payments/config`), solo entre los que aceptan los
    /// abonos. Sin configuración legible se ofrecen los tres; si el filtro dejara cero, también los tres.
    static func metodos(configurados: [String]?) -> [String] {
        guard let configurados, !configurados.isEmpty else { return metodosAceptados }
        let permitidos: [String] = metodosAceptados.filter { (m: String) -> Bool in
            configurados.contains(where: { (c: String) -> Bool in c.caseInsensitiveCompare(m) == .orderedSame })
        }
        return permitidos.isEmpty ? metodosAceptados : permitidos
    }

    /// Mismas palabras que el pago de boletos.
    static func etiquetaMetodo(_ metodo: String) -> String {
        switch metodo.uppercased() {
        case "CARD": return "Tarjeta"
        case "SPEI": return "Transferencia SPEI"
        case "OXXO": return "Efectivo en OXXO"
        default: return metodo
        }
    }

    /// Una línea debajo de cada método.
    static func detalleMetodo(_ metodo: String) -> String {
        switch metodo.uppercased() {
        case "CARD": return "Se abre el banco para pagar"
        case "SPEI": return "Transfieres desde tu banco"
        case "OXXO": return "Pagas en cualquier tienda"
        default: return ""
        }
    }

    static func estado(_ crudo: String?) -> EstadoCompraAbono {
        switch (crudo ?? "").trimmingCharacters(in: .whitespacesAndNewlines).uppercased() {
        case "PENDING": return .pendiente
        case "COMPLETED": return .pagada
        case "FAILED": return .rechazada
        case "PENDING_REFUND": return .enDevolucion
        default: return .cerrada
        }
    }

    /// Mientras esté pendiente se sigue preguntando al API; en cualquier otro estado ya no hay nada que esperar.
    static func seguirEsperandoPago(_ estado: EstadoCompraAbono) -> Bool { estado == .pendiente }

    /// Con tarjeta real el API manda la dirección del banco; en demo no hay banco al que ir.
    static func debeAbrirBanco(_ compra: CompraAbono) -> Bool {
        !compra.demo && !(compra.redirectUrl ?? "").trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    /// La dirección del banco ya validada (http o https, o una ruta de la web); `nil` si no hay o no es segura.
    /// Es la misma validación que el pago de boletos y la reventa.
    static func urlDelBanco(_ compra: CompraAbono) -> URL? {
        guard debeAbrirBanco(compra) else { return nil }
        return CompradorBoletosLogica.urlDePago(compra.redirectUrl)
    }

    /// Título corto del estado (insignia).
    static func tituloEstado(_ estado: EstadoCompraAbono) -> String {
        switch estado {
        case .pendiente: return "Esperando el pago"
        case .pagada: return "Pagado"
        case .rechazada: return "Pago rechazado"
        case .enDevolucion: return "Te devolvemos tu dinero"
        case .cerrada: return "Pago cerrado"
        }
    }

    /// La frase que explica qué sigue, según estado y método.
    static func mensajeEstado(_ compra: CompraAbono) -> String {
        switch compra.estado {
        case .pagada:
            return "Listo, tu abono quedó pagado. Lo ves en «Mis abonos»."
        case .rechazada:
            return "El banco rechazó el pago. No se hizo ningún cargo."
        case .enDevolucion:
            return "El cobro entró pero no pudimos activar el abono (se agotó mientras pagabas). "
                + "Te devolvemos el dinero; te escribimos por correo."
        case .cerrada:
            return "Este pago ya no está activo. Si todavía quieres el abono, compra de nuevo."
        case .pendiente:
            switch compra.metodo.uppercased() {
            case "SPEI":
                return "Transfiere el importe exacto desde la app de tu banco con esta CLABE y concepto. "
                    + "El abono se activa solo cuando el banco acredita el pago."
            case "OXXO":
                return "Paga el importe exacto en cualquier OXXO con esta referencia. "
                    + "El abono se activa solo cuando se acredita el pago."
            default:
                return "Esperando la confirmación del banco. No vuelvas a pagar: en cuanto llegue te avisamos aquí."
            }
        }
    }

    /// La lectura de estado (`GET season/checkout/:id`) no trae la dirección del banco; la de la compra recién creada sí.
    /// Se conserva para poder «Abrir el banco de nuevo» mientras el pago sigue pendiente.
    static func combinar(previa: CompraAbono?, nueva: CompraAbono) -> CompraAbono {
        if let previa, previa.publicId == nueva.publicId,
           (nueva.redirectUrl ?? "").trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            return nueva.conRedirect(previa.redirectUrl)
        }
        return nueva
    }

    /// «2 abonos», «1 abono».
    static func textoCantidad(_ n: Int) -> String { n == 1 ? "1 abono" : "\(n) abonos" }

    /// «Incluye 1 evento», «Incluye 3 eventos».
    static func textoEventos(_ n: Int) -> String { n == 1 ? "Incluye 1 evento" : "Incluye \(n) eventos" }

    /// «y 1 evento más», «y 4 eventos más»; `nil` si no falta ninguno por enseñar.
    static func textoEventosFaltan(total: Int, mostrados: Int) -> String? {
        let faltan: Int = total - mostrados
        if faltan <= 0 { return nil }
        return faltan == 1 ? "y 1 evento más" : "y \(faltan) eventos más"
    }

    // MARK: Fechas

    private static let formatoFecha: DateFormatter = {
        let f = DateFormatter()
        f.locale = Locale(identifier: "es_MX")
        f.timeZone = TimeZone(identifier: "America/Mexico_City") ?? .current
        f.dateFormat = "d MMM yyyy"
        return f
    }()

    private static let cerrojoFecha = NSLock()

    private static func fechaConAnio(_ iso: String?) -> String? {
        guard let fecha = Formato.fecha(iso) else { return nil }
        cerrojoFecha.lock()
        defer { cerrojoFecha.unlock() }
        return formatoFecha.string(from: fecha).replacingOccurrences(of: ".", with: "")
    }

    /// «15 dic 2026 al 30 jun 2027»; `nil` si el API no trae las dos fechas.
    static func rangoDeTemporada(empieza: String?, termina: String?) -> String? {
        guard let a = fechaConAnio(empieza), let b = fechaConAnio(termina) else { return nil }
        return "\(a) al \(b)"
    }

    /// «15 dic 2026»: fecha de una compra.
    static func fechaDeCompra(_ iso: String?) -> String? { fechaConAnio(iso) }

    // MARK: Textos sueltos del API

    /// Un beneficio puede venir como texto o como `{ "name": … }`; los vacíos se quitan.
    static func etiquetasDeBeneficios(_ crudos: [String?]) -> [String] {
        crudos.compactMap { (crudo: String?) -> String? in
            let limpio: String = (crudo ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            return limpio.isEmpty ? nil : limpio
        }
    }

    /// «Arena Ciudad de México» ya dice la ciudad: no se repite.
    static func sede(nombre: String?, ciudad: String?) -> String? {
        var partes: [String] = []
        if let nombre { partes.append(nombre) }
        if let ciudad {
            let repetida: Bool = nombre.map { (n: String) -> Bool in
                n.range(of: ciudad, options: .caseInsensitive) != nil
            } ?? false
            if !repetida { partes.append(ciudad) }
        }
        return partes.isEmpty ? nil : partes.joined(separator: " · ")
    }

    // MARK: Organización

    /// La organización cuyos abonos se enseñan. La web la saca de `GET tenant/current` (la organización de ese dominio);
    /// la app llama al mismo API, así que usa esa misma respuesta. Si no responde, la organización de un evento del
    /// catálogo (`discovery/events` trae `organization.slug`).
    static func slugDeTenant(_ datos: Data?) -> String? {
        guard let datos,
              let objeto = (try? JSONSerialization.jsonObject(with: datos)) as? [String: Any],
              let slug = objeto["slug"] as? String else { return nil }
        let limpio = slug.trimmingCharacters(in: .whitespacesAndNewlines)
        return limpio.isEmpty ? nil : limpio
    }

    /// `discovery/events` es un arreglo (o un objeto con `items`, `events` o `data`, como lo lee la cartelera): sirve la
    /// organización del primer evento que la trae.
    static func slugDeEventos(_ datos: Data?) -> String? {
        guard let datos, let crudo = try? JSONSerialization.jsonObject(with: datos) else { return nil }
        var lista: [Any] = []
        if let arreglo = crudo as? [Any] {
            lista = arreglo
        } else if let objeto = crudo as? [String: Any] {
            for llave in ["items", "events", "data"] {
                if let dentro = objeto[llave] as? [Any] {
                    lista = dentro
                    break
                }
            }
        }
        for elemento in lista {
            guard let evento = elemento as? [String: Any],
                  let organizacion = evento["organization"] as? [String: Any],
                  let slug = organizacion["slug"] as? String else { continue }
            let limpio = slug.trimmingCharacters(in: .whitespacesAndNewlines)
            if !limpio.isEmpty { return limpio }
        }
        return nil
    }
}

// MARK: Lectura del API

/// Sede del abono: `{ name, city }`.
private struct AbonoSede: Decodable {
    let nombre: String?
    let ciudad: String?

    private enum CodingKeys: String, CodingKey { case name, city }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        nombre = c.texto(.name)
        ciudad = c.texto(.city)
    }

    var texto: String? { Abonos.sede(nombre: nombre, ciudad: ciudad) }
}

/// Un beneficio llega como texto o como objeto con `name`; cualquier otra cosa se ignora.
private struct BeneficioSuelto: Decodable {
    let texto: String?

    init(from decoder: Decoder) throws {
        let un = try decoder.singleValueContainer()
        if let texto = try? un.decode(String.self) {
            self.texto = texto
        } else if let objeto = try? decoder.contenedorDinamico() {
            self.texto = objeto.texto("name")
        } else {
            throw DecodingError.dataCorrupted(
                DecodingError.Context(codingPath: decoder.codingPath, debugDescription: "Beneficio ilegible")
            )
        }
    }
}

extension AbonoEvento: Decodable {
    private enum CodingKeys: String, CodingKey { case slug, title, startsAt, image }

    /// Un evento sin título no se enseña: lanza para que la lista lo salte.
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        guard let titulo = c.texto(.title) else {
            throw DecodingError.dataCorrupted(
                DecodingError.Context(codingPath: decoder.codingPath, debugDescription: "Evento sin título")
            )
        }
        self.init(slug: c.texto(.slug), titulo: titulo, empieza: c.texto(.startsAt), imagen: c.texto(.image))
    }
}

extension Abono: Decodable {
    private enum CodingKeys: String, CodingKey {
        case id, slug, name, description, seasonLabel, startsAt, endsAt, price, currency, benefits
        case venue, soldOut, eventCount, events
    }

    /// Un abono sin `id` no se puede comprar: lanza para que la lista lo salte.
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        guard let id = c.texto(.id) else {
            throw DecodingError.dataCorrupted(
                DecodingError.Context(codingPath: decoder.codingPath, debugDescription: "Abono sin id")
            )
        }
        let eventos: [AbonoEvento] = c.lista(.events, de: AbonoEvento.self)
        let beneficios: [String] = Abonos.etiquetasDeBeneficios(
            c.lista(.benefits, de: BeneficioSuelto.self).map { (b: BeneficioSuelto) -> String? in b.texto }
        )
        self.init(
            id: id,
            slug: c.texto(.slug),
            nombre: c.texto(.name) ?? "Abono",
            descripcion: c.texto(.description),
            temporada: c.texto(.seasonLabel),
            empieza: c.texto(.startsAt),
            termina: c.texto(.endsAt),
            precio: c.numero(.price) ?? 0,
            moneda: c.texto(.currency) ?? "MXN",
            beneficios: beneficios,
            sede: c.objeto(.venue, de: AbonoSede.self)?.texto,
            agotado: c.booleano(.soldOut) ?? false,
            numEventos: c.entero(.eventCount) ?? eventos.count,
            eventos: eventos
        )
    }
}

/// `GET season/public/:orgSlug`.
extension CatalogoAbonos: Decodable {
    private enum CodingKeys: String, CodingKey { case organization, passes }

    private struct Organizacion: Decodable {
        let nombre: String?
        private enum CodingKeys: String, CodingKey { case name }
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            nombre = c.texto(.name)
        }
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.init(
            organizacion: c.objeto(.organization, de: Organizacion.self)?.nombre,
            abonos: c.lista(.passes, de: Abono.self)
        )
    }
}

/// `POST season/checkout` y `GET season/checkout/:publicId` comparten forma (el segundo no trae `redirectUrl`).
extension CompraAbono: Decodable {
    private enum CodingKeys: String, CodingKey {
        case publicId, status, passName, quantity, amount, currency, paymentMethod, expiresAt, completedAt, payment
    }

    private struct Pago: Decodable {
        let redirectUrl: String?
        let referencia: String?
        let clabe: String?
        let concepto: String?
        let demo: Bool

        private enum CodingKeys: String, CodingKey { case redirectUrl, reference, clabe, concept, demo }

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            redirectUrl = c.texto(.redirectUrl)
            referencia = c.texto(.reference)
            clabe = c.texto(.clabe)
            concepto = c.texto(.concept)
            demo = c.booleano(.demo) ?? false
        }
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        guard let publicId = c.texto(.publicId) else {
            throw DecodingError.dataCorrupted(
                DecodingError.Context(codingPath: decoder.codingPath, debugDescription: "Compra de abono sin publicId")
            )
        }
        let pago: Pago? = c.objeto(.payment, de: Pago.self)
        self.init(
            publicId: publicId,
            estado: Abonos.estado(c.texto(.status)),
            nombre: c.texto(.passName) ?? "Abono",
            cantidad: c.entero(.quantity) ?? 1,
            monto: c.numero(.amount) ?? 0,
            moneda: c.texto(.currency) ?? "MXN",
            metodo: c.texto(.paymentMethod) ?? "CARD",
            venceEn: c.texto(.expiresAt),
            completadaEn: c.texto(.completedAt),
            redirectUrl: pago?.redirectUrl,
            referencia: pago?.referencia,
            clabe: pago?.clabe,
            concepto: pago?.concepto,
            demo: pago?.demo ?? false
        )
    }
}

extension AbonoComprado: Decodable {
    private enum CodingKeys: String, CodingKey { case id, quantity, totalAmount, createdAt, pass }

    private struct Pase: Decodable {
        let nombre: String?
        let temporada: String?
        let empieza: String?
        let termina: String?
        let sede: String?

        private enum CodingKeys: String, CodingKey { case name, seasonLabel, startsAt, endsAt, venue }

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            nombre = c.texto(.name)
            temporada = c.texto(.seasonLabel)
            empieza = c.texto(.startsAt)
            termina = c.texto(.endsAt)
            sede = c.objeto(.venue, de: AbonoSede.self)?.texto
        }
    }

    /// Un renglón sin `id` no se enseña: lanza para que la lista lo salte.
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        guard let id = c.texto(.id) else {
            throw DecodingError.dataCorrupted(
                DecodingError.Context(codingPath: decoder.codingPath, debugDescription: "Abono comprado sin id")
            )
        }
        let pase: Pase? = c.objeto(.pass, de: Pase.self)
        self.init(
            id: id,
            cantidad: c.entero(.quantity) ?? 1,
            total: c.numero(.totalAmount) ?? 0,
            comprado: c.texto(.createdAt),
            nombre: pase?.nombre ?? "Abono",
            temporada: pase?.temporada,
            empieza: pase?.empieza,
            termina: pase?.termina,
            sede: pase?.sede
        )
    }
}

/// `GET season/mine`.
struct RespuestaMisAbonos: Decodable {
    let compras: [AbonoComprado]

    private enum CodingKeys: String, CodingKey { case purchases }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        compras = c.lista(.purchases, de: AbonoComprado.self)
    }
}

// MARK: Fallos

/// Cómo se le dice a la persona que algo falló en los abonos: sin señal, sin sesión, sin permiso u otro.
struct FalloAbonos: Equatable {
    enum Tipo: Equatable { case sinSenal, sinSesion, sinPermiso, otro }

    let tipo: Tipo
    let mensaje: String

    var esSinSenal: Bool { tipo == .sinSenal }
    var esSinSesion: Bool { tipo == .sinSesion }

    static func de(_ error: Error) -> FalloAbonos {
        guard let api = error as? ApiError else {
            return FalloAbonos(tipo: .otro, mensaje: mensajeDe(error))
        }
        switch api.codigo {
        case 0: return FalloAbonos(tipo: .sinSenal, mensaje: api.mensaje)
        case 401: return FalloAbonos(tipo: .sinSesion, mensaje: api.mensaje)
        case 403: return FalloAbonos(tipo: .sinPermiso, mensaje: api.mensaje)
        default: return FalloAbonos(tipo: .otro, mensaje: api.mensaje)
        }
    }

    /// Lo que se dice al fallar «Comprar»: un 409 («Ya no quedan abonos suficientes») o un 400 llegan con el texto del API,
    /// que ya está en español; lo demás, el mensaje de siempre.
    static func mensajeDeCompra(_ error: Error) -> String {
        if let api = error as? ApiError, api.codigo == 409 || api.codigo == 400,
           let servidor = api.mensajeServidor, !servidor.isEmpty {
            return ApiError.traducir(servidor)
        }
        return de(error).mensaje
    }

    /// Lo que se dice al fallar «Simular pago»: un 404 es que no hay modo demo.
    static func mensajeDeSimulacion(_ error: Error) -> String {
        if let api = error as? ApiError, api.codigo == 404 { return "El pago de prueba no está disponible." }
        return de(error).mensaje
    }
}

/// El pago de una compra de abonos: lo último que dijo el API y qué falta por hacer.
struct PagoAbono: Equatable {
    var publicId: String?
    var compra: CompraAbono?
    /// Aún no llega la primera lectura.
    var cargando = false
    /// Falló la lectura: sin compra a la vista es una pantalla de error; con compra, un aviso de «sin señal».
    var error: FalloAbonos?
    /// La pantalla del banco ya se abrió una vez para esta compra (no se reabre sola al volver a la pantalla).
    var bancoAbierto = false
    var simulando = false
    var errorSimular: String?

    /// ¿Hay que volver a preguntar? Sí mientras el pago esté pendiente o todavía no haya llegado ni una lectura.
    var sigueEsperando: Bool {
        if let compra { return Abonos.seguirEsperandoPago(compra.estado) }
        // Sin compra y con un error que reintentar no arregla (no existe, sin sesión): se deja de insistir.
        if let error { return error.esSinSenal }
        return true
    }
}

// MARK: Disposición de la pantalla

/// Cómo se acomoda «Abonos de temporada» según el espacio que tiene el contenido (sin el riel).
enum DisposicionAbonos: Equatable {
    /// iPad y teléfono acostado ancho: la lista a un lado y el detalle, las opciones y el pago al otro.
    case dosPaneles
    /// Teléfono de pie: el total y «Pagar» quedan fijos abajo, sin la barra de pestañas.
    case barraFija
    /// Teléfono acostado y angosto: poca altura; el total y «Pagar» van al final de lo que se desplaza.
    case barraEnLinea
}

extension Abonos {
    /// Desde este ancho (el mismo de Android, 720) la lista y el detalle van lado a lado.
    static let anchoDosPaneles: CGFloat = 720
    /// Con menos alto que esto una barra fija se come la pantalla: se pone al final del contenido.
    static let altoMinimoBarraFija: CGFloat = 480

    static func disposicion(ancho: CGFloat, alto: CGFloat) -> DisposicionAbonos {
        if ancho >= anchoDosPaneles { return .dosPaneles }
        return alto >= altoMinimoBarraFija ? .barraFija : .barraEnLinea
    }
}
