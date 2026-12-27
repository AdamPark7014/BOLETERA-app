import Foundation

// Lógica pura de la cartelera y la compra del comprador. Nada aquí toca la red ni la pantalla:
// se puede probar sin simulador. Los precios y las reglas de negocio siguen viniendo del API.
// Port de Android: `ui/comprador/Cartelera.kt`, `ui/CatalogScreens.kt`, `ui/CheckoutScreen.kt`.

// MARK: Textos

enum CompraTextos {

    /// «1 boleto», «3 boletos».
    static func boletos(_ cantidad: Int) -> String {
        cantidad == 1 ? "1 boleto" : "\(cantidad) boletos"
    }

    /// «sábado 12 de diciembre» → «Sábado 12 de diciembre».
    static func primeraMayuscula(_ texto: String) -> String {
        guard let primera = texto.first else { return texto }
        return String(primera).uppercased() + String(texto.dropFirst())
    }

    /// Texto de un error al apartar. Un 403 trae el motivo real en español (fila, venta cerrada) y
    /// `ApiError` lo esconde detrás del aviso genérico de permisos: aquí se rescata.
    static func errorAlApartar(_ error: Error) -> String {
        if let api = error as? ApiError, api.codigo == 403, let motivo = api.mensajeServidor, !motivo.isEmpty {
            return ApiError.traducir(motivo)
        }
        return ApiComprador.mensajeAlApartar(error)
    }

    /// Los lugares estaban en una compra en curso de esta misma persona y se sigue con ella.
    static let compraRetomada = "Retomamos tu compra en curso."

    /// Alguien se adelantó con uno de los asientos elegidos en el mapa (el servidor responde 409).
    static let asientoTomado = "Alguien más apartó uno de esos asientos. Mira el mapa y elige otros."

    /// Texto de un error al apartar. Con asientos elegidos, un 409 es «alguien se adelantó»: se dice en español y la
    /// pantalla vuelve a leer los estados del mapa.
    static func errorAlApartar(_ error: Error, conAsientos: Bool) -> String {
        if conAsientos, let api = error as? ApiError, api.codigo == 409 { return asientoTomado }
        return errorAlApartar(error)
    }

    /// El servidor dice que el apartado ya no existe (venció o se liberó).
    static func esApartadoVencido(_ error: Error) -> Bool {
        guard let api = error as? ApiError else { return false }
        let texto = ((api.mensajeServidor ?? "") + " " + api.mensaje).lowercased()
        return texto.contains("holds expired") || texto.contains("hold expired") || texto.contains("apartado venció")
    }

    /// Nombre del método de pago como lo ve la persona.
    static func etiquetaMetodo(_ metodo: String) -> String {
        switch metodo.uppercased() {
        case "CARD": return "Tarjeta · se abre el banco"
        case "SPEI": return "Transferencia SPEI"
        case "OXXO": return "Efectivo en OXXO"
        default: return metodo
        }
    }

    /// Ícono (SF Symbols) del método de pago.
    static func iconoMetodo(_ metodo: String) -> String {
        switch metodo.uppercased() {
        case "CARD": return "creditcard.fill"
        case "SPEI": return "building.columns.fill"
        case "OXXO": return "banknote.fill"
        default: return "creditcard.fill"
        }
    }
}

// MARK: Cartelera

/// Dos tonos de un cartel: debajo de la imagen siempre va su tinta, así la tarjeta nunca se ve vacía.
struct CarteleraTinta: Equatable {
    let claro: UInt32
    let oscuro: UInt32
}

enum CarteleraLogica {

    static let claveSinCategoria = "OTHER"

    /// Clave de categoría en mayúsculas; sin categoría cuenta como «OTHER» (Otros).
    static func claveCategoria(_ evento: EventoCatalogo) -> String {
        let limpia = (evento.category ?? "").trimmingCharacters(in: .whitespacesAndNewlines).uppercased()
        return limpia.isEmpty ? claveSinCategoria : limpia
    }

    /// Ninguna zona se puede comprar. La cartelera del API solo trae zonas disponibles, así que una
    /// lista vacía también es «agotado».
    static func estaAgotado(_ evento: EventoCatalogo) -> Bool {
        evento.offers.isEmpty || evento.offers.allSatisfy { (oferta: Oferta) -> Bool in oferta.agotada }
    }

    /// Lo que dice la barra de abajo mientras no hay zona elegida. Si la persona acaba de tocar una zona AGOTADA, la barra lo dice y
    /// ofrece otra: antes seguía con «Elegir boletos · desde $558» como si no hubiera pasado nada (y ese precio era de otra zona).
    static func tituloElegirBoletos(desde: String?, zonaAgotada: String?) -> String {
        if let zona = zonaAgotada?.trimmingCharacters(in: .whitespacesAndNewlines), !zona.isEmpty {
            return zona + " sin lugares · Elegir otra"
        }
        if let desde { return "Elegir boletos · " + desde }
        return "Elegir boletos"
    }

    /// «desde $650», o `nil` si está agotado o el API no mandó precio.
    static func desdeTexto(_ evento: EventoCatalogo) -> String? {
        guard !estaAgotado(evento), evento.minPriceAllIn > 0 else { return nil }
        return "desde " + Formato.precio(evento.minPriceAllIn)
    }

    /// Categorías que de verdad hay, de la que más eventos tiene a la que menos (empate: por clave).
    static func categoriasPresentes(_ eventos: [EventoCatalogo]) -> [String] {
        var cuentas: [String: Int] = [:]
        for evento in eventos {
            cuentas[claveCategoria(evento), default: 0] += 1
        }
        return cuentas.keys.sorted { (a: String, b: String) -> Bool in
            let ca = cuentas[a] ?? 0
            let cb = cuentas[b] ?? 0
            if ca != cb { return ca > cb }
            return a < b
        }
    }

    /// Eventos de una categoría; `nil` o vacía = todos.
    static func filtrar(_ eventos: [EventoCatalogo], categoria: String?) -> [EventoCatalogo] {
        guard let categoria, !categoria.isEmpty else { return eventos }
        let clave = categoria.uppercased()
        return eventos.filter { (evento: EventoCatalogo) -> Bool in claveCategoria(evento) == clave }
    }

    /// El que va grande arriba: el próximo con cartel y boletos; si no, el próximo con boletos; si no, el primero.
    static func destacado(_ eventos: [EventoCatalogo]) -> EventoCatalogo? {
        if let conCartel = eventos.first(where: { (e: EventoCatalogo) -> Bool in
            !estaAgotado(e) && Configuracion.urlImagen(e.image) != nil
        }) {
            return conCartel
        }
        if let conBoletos = eventos.first(where: { (e: EventoCatalogo) -> Bool in !estaAgotado(e) }) {
            return conBoletos
        }
        return eventos.first
    }

    /// La lista sin el evento que ya va en grande.
    static func sinDestacado(_ eventos: [EventoCatalogo], destacado: EventoCatalogo?) -> [EventoCatalogo] {
        guard let destacado else { return eventos }
        return eventos.filter { (e: EventoCatalogo) -> Bool in e.id != destacado.id }
    }

    /// «Recinto · Ciudad», saltando lo que falte.
    static func lugar(_ evento: EventoCatalogo) -> String {
        [evento.venueName, evento.city]
            .compactMap { (valor: String?) -> String? in
                let limpio = (valor ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
                return limpio.isEmpty ? nil : limpio
            }
            .joined(separator: " · ")
    }

    private static let paleta: [CarteleraTinta] = [
        CarteleraTinta(claro: 0xB8864E, oscuro: 0x140C05),
        CarteleraTinta(claro: 0x1F3A52, oscuro: 0x0B1622),
        CarteleraTinta(claro: 0x4A1F2B, oscuro: 0x160A0E),
        CarteleraTinta(claro: 0x2F5D50, oscuro: 0x0A1714),
        CarteleraTinta(claro: 0x4B3B73, oscuro: 0x120E1E),
        CarteleraTinta(claro: 0x8A5A1B, oscuro: 0x1A1006),
    ]

    /// Tinta del cartel por categoría; sin categoría conocida, una de la paleta según el id (siempre la misma).
    static func tinta(categoria: String?, id: String) -> CarteleraTinta {
        switch (categoria ?? "").uppercased() {
        case "MUSIC": return paleta[0]
        case "SPORTS": return paleta[1]
        case "THEATER": return paleta[2]
        case "FESTIVAL": return paleta[3]
        case "FAMILY", "CINEMA": return paleta[4]
        case "COMEDY", "STANDUP": return paleta[5]
        default:
            var hash: UInt32 = 5381
            for escalar in id.unicodeScalars {
                hash = (hash &* 33) &+ escalar.value
            }
            return paleta[Int(hash % UInt32(paleta.count))]
        }
    }
}

// MARK: Zonas y cantidad (ficha del evento)

enum CompraZonas {

    static let maximoPorCompra = 8

    /// Zona elegida al abrir la ficha: la sugerida si se puede comprar; si no, la primera disponible.
    static func porOmision(_ evento: EventoCatalogo, sugerida: String? = nil) -> Oferta? {
        if let sugerida,
           let oferta = evento.offers.first(where: { (o: Oferta) -> Bool in o.id == sugerida && !o.agotada }) {
            return oferta
        }
        return evento.offers.first(where: { (o: Oferta) -> Bool in !o.agotada })
    }

    /// Tope de boletos por compra: 8, lo que pida la zona (`maxPerOrder`) y los que queden, el menor.
    static func maximoCantidad(_ oferta: Oferta?) -> Int {
        guard let oferta else { return maximoPorCompra }
        var tope = maximoPorCompra
        if let quedan = oferta.remainingQuantity, quedan > 0 {
            tope = min(tope, quedan)
        }
        if let porOrden = oferta.maxPerOrder, porOrden > 0 {
            tope = min(tope, porOrden)
        }
        return max(1, tope)
    }

    /// Deja la cantidad entre 1 y el tope de la zona.
    static func ajustarCantidad(_ cantidad: Int, oferta: Oferta?) -> Int {
        min(max(1, cantidad), maximoCantidad(oferta))
    }

    /// «Mayores de 18 años» cuando la zona pide más edad que el evento.
    static func avisoEdad(oferta: Oferta, evento: EventoCatalogo) -> String? {
        guard let edad = oferta.minAge, edad > (evento.eventMinAge ?? 0) else { return nil }
        return "Mayores de \(edad) años"
    }

    /// Alguna zona a la venta anuncia precio con descuento por tipo de comprador.
    static func hayDescuentos(_ evento: EventoCatalogo) -> Bool {
        evento.offers.contains { (o: Oferta) -> Bool in !o.agotada && !o.buyerTypePrices.isEmpty }
    }

    /// La venta todavía no abre (la ficha trae `salesStartAt`).
    static func ventaAunNoAbre(_ evento: EventoCatalogo, ahora: Date = Date()) -> Bool {
        guard let abre = Formato.fecha(evento.salesStartAt) else { return false }
        return abre > ahora
    }
}

// MARK: Apartado y cuenta atrás

enum CompraReloj {

    /// Menos de 2 minutos: la cuenta atrás se pone roja.
    static let umbralPorVencer = 120

    /// Segundos que le quedan al apartado; `nil` si el servidor no mandó vencimiento.
    static func segundosRestantes(expiraEn iso: String?, ahora: Date = Date()) -> Int? {
        guard let fin = Formato.fecha(iso) else { return nil }
        let resto = fin.timeIntervalSince(ahora)
        return max(0, Int(resto.rounded(.up)))
    }

    static func estaPorVencer(_ segundos: Int) -> Bool { segundos < umbralPorVencer }

    static func haVencido(_ segundos: Int?) -> Bool {
        guard let segundos else { return false }
        return segundos <= 0
    }

    /// El vencimiento según el servidor (`GET inventory/holds/status`), en el reloj de este teléfono. Solo «vencido» si el
    /// servidor lo dice; con un API anterior (404) o sin señal se deja el que había.
    static func vencimientoDelServidor(
        actual: String?, ahora: () -> Date = { Date() }, segundos: () async throws -> Int
    ) async -> String? {
        do {
            let quedan: Int = try await segundos()
            return Formato.iso(ahora().addingTimeInterval(Double(max(0, quedan))))
        } catch {
            if (error as? ApiError)?.codigoError == "HOLD_EXPIRED" { return Formato.iso(ahora()) }
            return actual
        }
    }

    /// «mm:ss» de la cuenta atrás.
    static func texto(_ segundos: Int) -> String { Formato.minutosSegundos(segundos) }
}

/// Se renueva solo si la persona sigue activa en el pago: un toque, una tecla o un campo cambiado en los últimos minutos.
enum ActividadEnElPago {
    static let reciente: TimeInterval = 3 * 60

    static func sigue(_ ultima: Date?, ahora: Date = Date()) -> Bool {
        guard let ultima else { return false }
        return ahora.timeIntervalSince(ultima) <= reciente
    }
}

/// Lo que dio pedir renovar (`POST inventory/holds/renew`).
enum Renovacion: Equatable {
    case renovado(segundos: Int)
    case vencido
    /// Tope, API anterior (404) o ya no es renovable: no se insiste.
    case noMas
    case sinRespuesta

    private static let yaNoSeRenueva: Set<String> = ["HOLD_RENEW_LIMIT", "SEAT_PAYING", "HOLD_NOT_YOURS", "HOLD_CONVERTED"]

    static func pedir(_ segundos: () async throws -> Int) async -> Renovacion {
        do {
            return .renovado(segundos: try await segundos())
        } catch {
            guard let api = error as? ApiError else { return .sinRespuesta }
            if api.codigoError == "HOLD_EXPIRED" { return .vencido }
            if api.codigo == 404 || yaNoSeRenueva.contains(api.codigoError ?? "") { return .noMas }
            return .sinRespuesta
        }
    }
}

/// Con la pantalla de pago abierta y sin uso no se renueva: el reloj corre y los lugares vuelven a la venta. Se pregunta cada
/// segundo con `tocaPedir`; el servidor pone además un tope total.
struct VigiaDeRenovacion {
    /// Con este tiempo o menos en el reloj se pide renovar.
    static let renovarFaltando: TimeInterval = 2 * 60
    static let reintento: TimeInterval = 15

    private var actividad: Date?
    private var proximo: Date = .distantPast
    private var parado: [String] = []

    mutating func huboActividad(_ ahora: Date = Date()) {
        actividad = ahora
    }

    mutating func tocaPedir(_ holdIds: [String], vence: Date, ahora: Date = Date()) -> Bool {
        let faltan: TimeInterval = vence.timeIntervalSince(ahora)
        if holdIds == parado || ahora < proximo || faltan <= 0 || faltan > Self.renovarFaltando { return false }
        if !ActividadEnElPago.sigue(actividad, ahora: ahora) { return false }
        proximo = ahora.addingTimeInterval(Self.reintento)
        return true
    }

    mutating func anotar(_ holdIds: [String], _ resultado: Renovacion) {
        if resultado == .noMas || resultado == .vencido { parado = holdIds }
    }
}

/// Lo que se apartó, para pasarlo de la ficha al pago.
struct CompraApartado: Identifiable, Hashable {
    let evento: EventoCatalogo
    let oferta: Oferta
    let cantidad: Int
    let holdIds: [String]
    let expiresAt: String?
    let etiquetasLugares: [String]
    let config: ConfigPago
    /// La sesión de invitado con la que se apartó: la misma al soltar los lugares y al pagar.
    var sesionInvitado: String? = nil

    var id: String { holdIds.joined(separator: ",") }

    /// «2 boletos · Platea».
    var resumen: String {
        CompraTextos.boletos(cantidad) + " · " + oferta.name
    }

    /// Los lugares concretos, si el API los dijo.
    var detalleLugares: String? {
        etiquetasLugares.isEmpty ? nil : etiquetasLugares.joined(separator: ", ")
    }
}

// MARK: «Mejor lugar» sin lugares juntos

/// «Mejor lugar» con varios boletos: el servidor responde `together: false` cuando no encontró lugares juntos y dio los más cercanos.
/// Eso se avisa ANTES de pagar (paridad con `lib/tienda/juntos.ts` de la web y `LugaresJuntos.kt` de Android).
enum CompraJuntos {
    static let aviso = "No hay lugares juntos. Estos son los más cercanos."

    /// Solo aplica al «mejor lugar»: con asientos elegidos a mano la persona escogió cada uno, y con un solo boleto «juntos» no
    /// significa nada. Si el servidor no dice nada (`nil`), no se inventa el aviso.
    static func pedirAviso(together: Bool?, cantidad: Int, mejorLugar: Bool) -> Bool {
        mejorLugar && together == false && cantidad > 1
    }

    /// Los lugares apartados en renglones legibles, uno por zona y fila: «Platea 103 · Fila C · Asientos 7, 8». Las etiquetas del API
    /// vienen como «Zona · Fila C · Asiento 7»; lo que no se pueda separar queda tal cual.
    static func lineasDeLugares(_ etiquetas: [String]) -> [String] {
        var orden: [String] = []
        var numeros: [String: [String]] = [:]
        for etiqueta in etiquetas {
            let partes: [String] = etiqueta.components(separatedBy: " · ")
            var base: [String] = []
            var asiento: String?
            for parte in partes {
                if parte.hasPrefix("Asiento ") {
                    asiento = String(parte.dropFirst("Asiento ".count))
                } else {
                    base.append(parte)
                }
            }
            let clave: String = base.isEmpty ? etiqueta : base.joined(separator: " · ")
            if numeros[clave] == nil {
                orden.append(clave)
                numeros[clave] = []
            }
            if let asiento { numeros[clave]?.append(asiento) }
        }
        return orden.map { (clave: String) -> String in
            // En orden de lugar («3, 5»), no en el que los apartó el servidor.
            let lista: [String] = (numeros[clave] ?? []).sorted { (a: String, b: String) -> Bool in
                a.compare(b, options: .numeric) == .orderedAscending
            }
            if lista.isEmpty { return clave }
            return clave + " · " + (lista.count == 1 ? "Asiento " : "Asientos ") + lista.joined(separator: ", ")
        }
    }
}

/// Lo que se eligió en el aviso de lugares no juntos.
enum DecisionSinJuntos: Equatable {
    case pagar
    case otraZona
}

/// Un apartado hecho con «Mejor lugar» que todavía no se manda a pagar: la persona decide si le sirven los lugares más cercanos o busca
/// otra zona. Los lugares siguen apartados (con su cuenta atrás) mientras decide.
struct SinJuntos: Identifiable, Equatable {
    let apartado: CompraApartado
    /// Zona, fila y números, ya agrupados (`CompraJuntos.lineasDeLugares`).
    let lineas: [String]

    var id: String { apartado.id }
}

// MARK: Llave del apartado

/// La llave de idempotencia del apartado (`POST inventory/holds…`): una por intento. Si la respuesta se pierde (sin señal, tiempo
/// agotado, error del servidor) y la persona vuelve a tocar «Comprar» con lo mismo, va la MISMA llave y el servidor no aparta dos
/// veces. Cuando el apartado salió bien o el servidor lo rechazó (4xx), el intento terminó: el siguiente lleva llave nueva, para que
/// una compra idéntica después (otros lugares, otro apartado) no repita el apartado anterior.
struct LlaveDeApartado {
    private(set) var llave: String?
    private(set) var huella: String?

    mutating func llavePara(huella nueva: String, generar: () -> String = { "hold-" + UUID().uuidString }) -> String {
        if let llave, huella == nueva { return llave }
        let creada = generar()
        llave = creada
        huella = nueva
        return creada
    }

    /// El intento terminó (salió bien o el servidor lo rechazó): el siguiente es otro.
    mutating func terminar() {
        llave = nil
        huella = nil
    }

    /// ¿La respuesta del servidor cierra el intento? Un 4xx sí (no se apartó nada); sin respuesta (0) o 5xx no se sabe: pudo haberse
    /// apartado, así que el reintento lleva la misma llave.
    static func cierraElIntento(codigoHttp: Int) -> Bool { codigoHttp >= 400 && codigoHttp < 500 }

    /// Lo que se aparta: evento, zona, cuántos, forma de buscar, asientos y código.
    static func calcularHuella(
        eventId: String, offerId: String, cantidad: Int, mejorLugar: Bool, asientos: [String], codigo: String?
    ) -> String {
        [
            eventId,
            offerId,
            String(cantidad),
            mejorLugar ? "mejor" : "general",
            asientos.sorted().joined(separator: ","),
            (codigo ?? "").trimmingCharacters(in: .whitespacesAndNewlines).uppercased(),
        ].joined(separator: "|")
    }
}

// MARK: Fila virtual

enum CompraFila {

    /// Ya puede apartar: el servidor lo admitió o mandó el pase.
    static func puedeApartar(_ estado: EstadoFila) -> Bool {
        if estado.admitted { return true }
        if let pase = estado.pass, !pase.isEmpty { return true }
        return false
    }

    /// Minutos de espera redondeados hacia arriba; `nil` si no hay estimado.
    static func esperaMinutos(_ segundos: Int) -> Int? {
        segundos > 0 ? (segundos + 59) / 60 : nil
    }

    static func textoPosicion(_ estado: EstadoFila) -> String {
        if let posicion = estado.position {
            return "Lugar \(Formato.entero(posicion)) de \(Formato.entero(max(estado.total, posicion)))"
        }
        if estado.total <= 0 { return "Entrando a la fila…" }
        return estado.total == 1 ? "1 persona en fila" : "\(Formato.entero(estado.total)) personas en fila"
    }

    static func textoEspera(_ estado: EstadoFila) -> String? {
        guard let minutos = esperaMinutos(estado.estimatedWaitSeconds) else { return nil }
        return "Espera estimada: ~\(minutos) min"
    }

    /// «La fila abre el sáb 12 dic · 9:00 p. m.»; `nil` si ya abrió o no hay fecha.
    static func textoApertura(_ opensAt: String?, ahora: Date = Date(), zonaId: String? = nil) -> String? {
        guard let abre = Formato.fecha(opensAt), abre > ahora else { return nil }
        return "La fila abre el " + Formato.fechaHoraDelEvento(opensAt, zonaId: zonaId)
    }
}

// MARK: Enlaces (Maps, WhatsApp, compartir)

enum CompraEnlaces {

    /// Solo caracteres «sin reservar»: todo lo demás (comas, acentos, «&», «+») se codifica.
    private static let permitidos = CharacterSet(
        charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~"
    )

    static func codificar(_ texto: String) -> String {
        texto.addingPercentEncoding(withAllowedCharacters: permitidos) ?? ""
    }

    static func soloDigitos(_ texto: String?) -> String {
        (texto ?? "").filter { (c: Character) -> Bool in c.isASCII && c.isNumber }
    }

    /// `https://www.google.com/maps/search/?api=1&query=<recinto, ciudad>`. Con coordenadas del recinto
    /// (`latitud` y `longitud`), el mapa se abre en el punto exacto.
    static func urlMaps(recinto: String?, ciudad: String?, latitud: Double? = nil, longitud: Double? = nil) -> URL? {
        if let latitud, let longitud, abs(latitud) <= 90, abs(longitud) <= 180, !(latitud == 0 && longitud == 0) {
            let punto: String = String(format: "%.6f,%.6f", locale: Locale(identifier: "en_US_POSIX"), latitud, longitud)
            return URL(string: "https://www.google.com/maps/search/?api=1&query=" + codificar(punto))
        }
        let partes: [String] = [recinto, ciudad].compactMap { (valor: String?) -> String? in
            let limpio = (valor ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            return limpio.isEmpty ? nil : limpio
        }
        guard !partes.isEmpty else { return nil }
        return URL(string: "https://www.google.com/maps/search/?api=1&query=" + codificar(partes.joined(separator: ", ")))
    }

    /// Mensaje de partida de WhatsApp: «Hola, tengo una duda sobre «Título» (sáb 12 dic · 9:00 p. m.).»
    static func textoWhatsapp(titulo: String, inicio: String?, zonaId: String? = nil) -> String {
        var texto = "Hola, tengo una duda sobre «\(titulo)»"
        if Formato.fecha(inicio) != nil {
            texto += " (\(Formato.fechaHoraDelEvento(inicio, zonaId: zonaId)))"
        }
        return texto + "."
    }

    /// `https://wa.me/<dígitos>?text=…`; `nil` si no hay número.
    static func urlWhatsapp(numero: String?, titulo: String, inicio: String?, zonaId: String? = nil) -> URL? {
        let digitos = soloDigitos(numero)
        guard !digitos.isEmpty else { return nil }
        return URL(string: "https://wa.me/\(digitos)?text=" + codificar(textoWhatsapp(titulo: titulo, inicio: inicio, zonaId: zonaId)))
    }

    /// Texto que acompaña a la liga al compartir: «Título · sáb 12 dic · 9:00 p. m. · Recinto».
    static func textoCompartir(_ evento: EventoCatalogo) -> String {
        var partes: [String] = [evento.title]
        if Formato.fecha(evento.startsAt) != nil {
            partes.append(Formato.fechaHoraDelEvento(evento.startsAt, zonaId: evento.timezone))
        }
        if let recinto = evento.venueName, !recinto.isEmpty { partes.append(recinto) }
        return partes.joined(separator: " · ")
    }
}

// MARK: Formulario de pago

enum CompraFormulario {

    struct Errores: Equatable {
        var nombre: String?
        var correo: String?
        var celular: String?

        var esValido: Bool { nombre == nil && correo == nil && celular == nil }
    }

    static func nombreValido(_ nombre: String) -> Bool {
        let limpio = nombre.trimmingCharacters(in: .whitespacesAndNewlines)
        return limpio.count >= 2 && limpio.count <= 120
    }

    /// Forma básica de correo (el servidor valida de verdad): algo@dominio.ext, sin espacios.
    static func correoValido(_ correo: String) -> Bool {
        let limpio = correo.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !limpio.isEmpty, limpio.count <= 255, !limpio.contains(" ") else { return false }
        let partes = limpio.split(separator: "@", omittingEmptySubsequences: false)
        guard partes.count == 2, !partes[0].isEmpty else { return false }
        let dominio = partes[1]
        guard let punto = dominio.lastIndex(of: ".") else { return false }
        if punto == dominio.startIndex { return false }
        return dominio.index(after: punto) != dominio.endIndex
    }

    /// El celular es opcional; si se escribe, de 10 a 15 dígitos (se aceptan +, espacios y guiones).
    static func celularValido(_ celular: String) -> Bool {
        let limpio = celular.trimmingCharacters(in: .whitespacesAndNewlines)
        if limpio.isEmpty { return true }
        guard limpio.count <= 32 else { return false }
        let digitos = CompraEnlaces.soloDigitos(limpio).count
        return digitos >= 10 && digitos <= 15
    }

    /// Avisos para mostrar bajo cada campo: solo si ya escribió algo y no sirve.
    static func validar(nombre: String, correo: String, celular: String) -> Errores {
        var errores = Errores()
        let n = nombre.trimmingCharacters(in: .whitespacesAndNewlines)
        let c = correo.trimmingCharacters(in: .whitespacesAndNewlines)
        if !n.isEmpty && !nombreValido(n) { errores.nombre = "Escribe tu nombre completo." }
        if !c.isEmpty && !correoValido(c) { errores.correo = "Revisa tu correo: debe verse como nombre@correo.com." }
        if !celularValido(celular) { errores.celular = "El celular debe tener 10 dígitos." }
        return errores
    }

    /// Hay nombre y correo buenos y el celular, si se escribió, también.
    static func completo(nombre: String, correo: String, celular: String) -> Bool {
        nombreValido(nombre) && correoValido(correo) && celularValido(celular)
    }
}

// MARK: Métodos de pago y meses sin intereses

enum CompraMetodos {

    static let conocidos: [String] = ["CARD", "SPEI", "OXXO"]

    /// Métodos que la app sabe pedir, sin repetir y en el orden del servidor; sin ninguno, los tres de siempre.
    static func disponibles(_ metodos: [String]) -> [String] {
        var vistos = Set<String>()
        var salida: [String] = []
        for crudo in metodos {
            let metodo = crudo.uppercased()
            if conocidos.contains(metodo) && vistos.insert(metodo).inserted {
                salida.append(metodo)
            }
        }
        return salida.isEmpty ? conocidos : salida
    }

    /// Método marcado al abrir el pago: tarjeta si se puede.
    static func inicial(_ metodos: [String]) -> String {
        let lista = disponibles(metodos)
        return lista.contains("CARD") ? "CARD" : (lista.first ?? "CARD")
    }

    /// Los meses sin intereses solo van con tarjeta y un total que llegue al mínimo del banco.
    static func muestraMsi(metodo: String, total: Double?, minimo: Double) -> Bool {
        guard metodo.uppercased() == "CARD", let total else { return false }
        return total >= minimo
    }

    /// Mensualidades a mandar al API: solo con tarjeta y más de 1.
    static func mensualidadesAEnviar(metodo: String, elegidas: Int, total: Double?, minimo: Double) -> Int? {
        guard muestraMsi(metodo: metodo, total: total, minimo: minimo), elegidas > 1 else { return nil }
        return elegidas
    }

    /// «Pagar $1,250» o «Generar referencia» (precio con el formateador único: sin centavos si son .00).
    static func textoBoton(metodo: String, total: Double?) -> String {
        if metodo.uppercased() == "CARD" {
            if let total { return "Pagar " + Formato.precio(total) }
            return "Pagar"
        }
        return "Generar referencia"
    }
}

// MARK: Llave de idempotencia

/// La llave de la orden se crea UNA vez por intento y se reutiliza al reintentar el mismo cobro, así un
/// doble toque o un reintento sin señal nunca cobra dos veces. Si cambia algo de lo que se paga (método,
/// meses, cupón, tipos, datos), es otro intento y lleva llave nueva.
///
/// La llave NO se borra mientras la pantalla de pago siga abierta: si la persona cambia de método y vuelve al
/// primero, el primer cobro (que pudo haber llegado al servidor aunque la respuesta se perdió) sigue siendo el
/// mismo y lleva la misma llave. Solo se suelta la de una orden que el banco dio por fallida, porque ese mismo
/// cobro ya no se puede repetir. Al salir de la pantalla de pago el modelo se descarta y con él las llaves.
struct CompraLlaveIntento {
    /// La llave del último intento (la que se acaba de usar).
    private(set) var llave: String?
    private(set) var huella: String?
    /// Todas las llaves de esta pantalla de pago, por intento (huella).
    private var recordadas: [String: String] = [:]

    mutating func llavePara(huella nueva: String, generar: () -> String = { ApiComprador.nuevaLlaveDeOrden() }) -> String {
        if let existente = recordadas[nueva] {
            llave = existente
            huella = nueva
            return existente
        }
        let creada = generar()
        recordadas[nueva] = creada
        self.llave = creada
        self.huella = nueva
        return creada
    }

    /// Cuántos intentos distintos se han hecho en esta pantalla (para las pruebas).
    var intentos: Int { recordadas.count }

    /// Suelta todas las llaves (salir de la pantalla de pago).
    mutating func olvidar() {
        llave = nil
        huella = nil
        recordadas.removeAll()
    }

    /// Suelta solo la llave de un intento: el banco dio esa orden por fallida y el mismo cobro ya no se repite.
    mutating func olvidar(huella perdida: String?) {
        guard let perdida else { return }
        recordadas[perdida] = nil
        if huella == perdida {
            llave = nil
            huella = nil
        }
    }

    /// Resumen de lo que se va a cobrar; igual huella = mismo intento.
    static func calcularHuella(
        holdIds: [String],
        metodo: String,
        mensualidades: Int?,
        tipos: [LineaTipoComprador],
        nombre: String,
        correo: String,
        celular: String,
        /// El cupón es parte de lo que se compra: con otro cupón es otro intento (otro total), no la misma orden.
        promocion: String? = nil
    ) -> String {
        let lugares = holdIds.sorted().joined(separator: ",")
        let tiposTexto = tipos
            .map { (t: LineaTipoComprador) -> String in "\(t.buyerTypeId):\(t.offerId):\(t.quantity)" }
            .joined(separator: ",")
        var partes: [String] = [
            lugares,
            metodo.uppercased(),
            String(mensualidades ?? 1),
            tiposTexto,
            nombre.trimmingCharacters(in: .whitespacesAndNewlines),
            correo.trimmingCharacters(in: .whitespacesAndNewlines).lowercased(),
            celular.trimmingCharacters(in: .whitespacesAndNewlines),
        ]
        if let codigo = CuponLogica.limpio(promocion) { partes.append(codigo.uppercased()) }
        return partes.joined(separator: "|")
    }
}

// MARK: Candado de un cobro a la vez

/// El candado de un cobro a la vez (paridad con `lib/tienda/candado.ts` de la web y `CandadoDePago` de Android). Es de la pantalla de
/// pago, no del botón: «Pagar», volver a tocarlo tras un fallo, un toque doble y una app que vuelve de segundo plano pasan por el mismo.
/// `tomar()` gana una sola vez: de varios toques a la vez pasa uno. Se suelta si el cobro falló o se canceló; con la orden creada se
/// queda puesto (la pantalla pasó al banco, a la referencia o a la confirmación) hasta que el banco da el pago por fallido o se sale.
struct CandadoDePago: Equatable {
    private(set) var puesto = false

    /// `true` si lo tomó quien llama; `false` si ya estaba puesto.
    mutating func tomar() -> Bool {
        if puesto { return false }
        puesto = true
        return true
    }

    mutating func soltar() { puesto = false }
}

// MARK: Lo que se cotiza

/// Forma de pago y meses con los que se cotizó. Una regla de cobro puede cambiar el total según la forma de pago, así que el total que
/// se ve es el de lo que se va a cobrar; si cambia el método o los meses se pregunta de nuevo (la web hace lo mismo desde 4b78ad57).
enum CompraCotizacionCobro {
    static func sufijo(metodo: String, mensualidades: Int?) -> String {
        "\(metodo.uppercased())|msi\(max(1, mensualidades ?? 1))"
    }
}

// MARK: Apartado que no es de quien compra

/// 409 `HOLD_NOT_YOURS`: `POST orders` solo cobra lo que apartó quien compra (su sesión o su cuenta). No se creó ni se cobró nada.
/// La primera vez se ofrece elegir otra vez; si se repite en el mismo evento los lugares se sueltan y se vuelve al evento.
struct ApartadoNoValido: Equatable {
    let repetido: Bool

    var mensaje: String {
        repetido
            ? "Sigue sin poder cobrarse. Soltamos los lugares apartados y no se hizo ningún cargo. Vuelve al evento e inténtalo en unos minutos."
            : "Ese apartado no vale para esta compra. No se hizo ningún cargo. Elige tus lugares otra vez."
    }

    var boton: String { repetido ? "Volver al evento" : "Elegir otra vez" }
}

/// Cuántas veces el servidor dijo «no es tuyo» en la compra de una ficha (cada ficha tiene el suyo). Una orden creada lo borra.
final class RechazosDeApartado {
    private(set) var veces = 0

    /// Anota uno y dice si ya es repetido (segundo o más).
    func anotar() -> Bool {
        veces += 1
        return veces >= 2
    }

    func olvidar() { veces = 0 }
}

// MARK: Los 409 de crear la orden

/// «Tu compra anterior sigue en proceso»: lo que se enseña cuando `ORDER_ACCESS_BUSY` no cede tras los reintentos. Texto y botones fijos,
/// iguales a la web (`lib/tienda/conflicto-orden.ts`). Nunca lleva a la pantalla de pago (ahí es donde se vuelve a cobrar) y no suelta los
/// lugares ni marca el apartado como vencido.
struct CompraEnProceso: Equatable {
    static let mensaje = "Tu compra anterior sigue en proceso. Revisa Mis boletos antes de volver a pagar."
    static let irAMisBoletos = "Ir a Mis boletos"
    static let verMiCompra = "Ver mi compra"
    /// Repite el pago con la MISMA llave: si el intento anterior ya cobró, el servidor devuelve esa orden en vez de crear otra.
    static let revisarOtraVez = "Revisar otra vez"

    enum Destino: Equatable {
        case misBoletos
        case compra(String)
    }

    /// Folio de la orden en curso, si el API la nombró (`resume.publicId`).
    let publicId: String?

    var destino: Destino {
        if let publicId { return .compra(publicId) }
        return .misBoletos
    }

    /// Botón principal: «Ver mi compra» si hay orden que mostrar, «Ir a Mis boletos» si no.
    var tituloPrincipal: String {
        switch destino {
        case .misBoletos: return CompraEnProceso.irAMisBoletos
        case .compra: return CompraEnProceso.verMiCompra
        }
    }
}

/// Los dos 409 nuevos de `POST orders` (contrato de la API, commits e64bbe78…a44df9fb). Se decide por `code`, no por el texto:
///  - `HOLDS_IN_ANOTHER_ORDER`: esos lugares ya están en otra compra en curso. Con `resume` es SU orden (la API comprobó que es el
///    dueño): se sigue con ella como si se acabara de crear. Sin `resume`: hay que elegir otros lugares.
///  - `ORDER_TOTAL_CHANGED`: el total real es MAYOR que el `expectedTotal` que se mandó; no se apartó ni cobró nada. Para confirmar
///    se vuelve a mandar con `expectedTotal` igual al `total` nuevo.
enum CompraOrden409 {
    static let codigoLugaresEnOtraOrden = "HOLDS_IN_ANOTHER_ORDER"
    static let codigoTotalCambio = "ORDER_TOTAL_CHANGED"
    static let codigoApartadoNoValido = "HOLD_NOT_YOURS"
    /// El API no pudo renovar la credencial de la orden justo ahora (otra petición la estaba cambiando): no se perdió nada, se pide
    /// de nuevo con la MISMA llave de idempotencia (así devuelve la orden que ya existe y no crea otra).
    static let codigoAccesoOcupado = "ORDER_ACCESS_BUSY"
    /// Cuántas veces se repite la petición ante `ORDER_ACCESS_BUSY` y cuánto se espera entre una y otra (el API pide ~1 s).
    static let reintentosAccesoOcupado = 2
    static let esperaAccesoOcupadoNs: UInt64 = 1_000_000_000

    /// Lo que dice el 409 de total cambiado.
    struct TotalCambiado: Equatable {
        /// Lo que se había mandado como esperado (`expectedTotal`), si vino.
        let esperado: Double?
        /// El total real.
        let nuevo: Double
    }

    static func esLugaresEnOtraOrden(_ error: Error) -> Bool {
        guard let api = error as? ApiError else { return false }
        return api.codigo == 409 && api.codigoError == codigoLugaresEnOtraOrden
    }

    /// La orden en curso de quien pide (`resume`), lista para seguir con su pago. `nil` si el 409 no la trae.
    static func ordenEnCurso(_ error: Error) -> OrdenCreada? {
        guard esLugaresEnOtraOrden(error), let api = error as? ApiError,
              let resume = objeto(api)?["resume"] as? [String: Any],
              JSONSerialization.isValidJSONObject(resume),
              let datos = try? JSONSerialization.data(withJSONObject: resume) else { return nil }
        return try? JSONDecoder().decode(OrdenCreada.self, from: datos)
    }

    static func esApartadoNoValido(_ error: Error) -> Bool {
        guard let api = error as? ApiError else { return false }
        return api.codigo == 409 && api.codigoError == codigoApartadoNoValido
    }

    static func esAccesoOcupado(_ error: Error) -> Bool {
        guard let api = error as? ApiError else { return false }
        return api.codigo == 409 && api.codigoError == codigoAccesoOcupado
    }

    /// El aviso de «compra anterior en proceso» cuando `ORDER_ACCESS_BUSY` sigue después de los reintentos. Con ese 409 hay un intento
    /// anterior EN CURSO que pudo haber cobrado: nunca se dice «no se cobró», se manda a revisar. Si el 409 nombra la orden (`resume`),
    /// el botón lleva a ella; si no, a Mis boletos. `nil` si el error no es ese 409.
    static func compraEnProceso(_ error: Error) -> CompraEnProceso? {
        guard esAccesoOcupado(error), let api = error as? ApiError else { return nil }
        var folio: String?
        if let resume = objeto(api)?["resume"] as? [String: Any],
           let texto = (resume["publicId"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines), !texto.isEmpty {
            folio = texto
        }
        return CompraEnProceso(publicId: folio)
    }

    /// Hace la petición y, si el API contesta `ORDER_ACCESS_BUSY`, la repite tras ~1 s hasta `reintentos` veces; cualquier otro
    /// error (o el mismo después del último intento) sale tal cual para que lo trate quien llama. La llave no cambia: la repetición
    /// es la misma compra, no otra.
    static func conReintentoSiOcupado<T>(
        esperaNs: UInt64 = esperaAccesoOcupadoNs,
        reintentos: Int = reintentosAccesoOcupado,
        _ operacion: () async throws -> T
    ) async throws -> T {
        var restantes = reintentos
        while true {
            do {
                return try await operacion()
            } catch {
                guard restantes > 0, esAccesoOcupado(error) else { throw error }
                restantes -= 1
                try await Task.sleep(nanoseconds: esperaNs)
            }
        }
    }

    static func totalCambiado(_ error: Error) -> TotalCambiado? {
        guard let api = error as? ApiError, api.codigo == 409, api.codigoError == codigoTotalCambio,
              let cuerpo = objeto(api), let nuevo = numero(cuerpo["total"]), nuevo >= 0 else { return nil }
        return TotalCambiado(esperado: numero(cuerpo["expectedTotal"]), nuevo: nuevo)
    }

    private static func objeto(_ error: ApiError) -> [String: Any]? {
        guard let cuerpo = error.cuerpo, !cuerpo.isEmpty else { return nil }
        return (try? JSONSerialization.jsonObject(with: cuerpo)) as? [String: Any]
    }

    /// Un número que el servidor manda como número o como texto numérico («540.00»).
    private static func numero(_ valor: Any?) -> Double? {
        if let n = valor as? NSNumber, CFGetTypeID(n) != CFBooleanGetTypeID() { return n.doubleValue }
        if let s = valor as? String { return Double(s.trimmingCharacters(in: .whitespaces)) }
        return nil
    }
}
