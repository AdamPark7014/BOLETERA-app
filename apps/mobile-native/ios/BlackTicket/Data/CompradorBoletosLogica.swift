import Foundation

// Lógica pura del comprador para Boletos, transferencia y reventa: orden de la cartera, textos,
// validaciones y propiedad de los boletos. Sin red ni pantallas, para probarla con JSON y fechas fijas.

// MARK: Propiedad de los boletos

/// Qué boletos de la cuenta se compraron con ella y de qué orden salió cada uno.
///
/// `GET orders/mine/wallet` no trae el folio de la orden de cada boleto, y quien RECIBE un boleto por
/// transferencia no es dueño de la orden: el servidor le niega volver a transferirlo (y lo hace con un 401,
/// que cerraría la sesión de la app). Esta lista sale de `GET orders/mine` y sirve para mostrar el folio,
/// reenviar el PDF y no ofrecer «Transferir» donde el servidor lo rechazaría.
struct PropiedadBoletos: Equatable {
    /// Folio (BLT-XXXXXX) de la orden pagada de cada boleto.
    var folioPorBoleto: [String: String]
    /// Todos los boletos que están en alguna orden de la cuenta.
    var propios: Set<String>
    /// La lista de órdenes llegó completa (no se topó con el límite del servidor).
    var completa: Bool

    static let vacia = PropiedadBoletos(folioPorBoleto: [:], propios: [], completa: false)

    /// `true` si es de una orden de la cuenta, `false` si seguro llegó por transferencia, `nil` si no se sabe.
    func esPropio(_ idBoleto: String) -> Bool? {
        if propios.contains(idBoleto) { return true }
        return completa ? false : nil
    }
}

fileprivate struct IdBoletoMin: Decodable {
    let id: String?
    enum CodingKeys: String, CodingKey { case id }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = c.texto(.id)
    }
}

fileprivate struct ItemOrdenCuentaMin: Decodable {
    let boletos: [String]
    enum CodingKeys: String, CodingKey { case tickets }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        boletos = c.lista(.tickets, de: IdBoletoMin.self).compactMap { $0.id }
    }
}

fileprivate struct OrdenCuentaMin: Decodable {
    let publicId: String?
    let status: String?
    let boletos: [String]
    enum CodingKeys: String, CodingKey { case publicId, status, items }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        publicId = c.texto(.publicId)
        status = c.texto(.status)
        boletos = c.lista(.items, de: ItemOrdenCuentaMin.self).flatMap { $0.boletos }
    }
}

/// Lee `GET orders/mine` (`orders.controller.ts:66`, `orders.service.ts:1338`): arreglo de órdenes con
/// `items[].tickets[].id`. Solo importa de ahí el folio y qué boletos trae cada orden.
enum OrdenesCuentaParser {
    /// El servicio devuelve como máximo las últimas 50 órdenes (`take: 50`).
    static let topeDelServidor = 50

    /// Con estas el servidor deja reenviar y descargar el PDF (el PDF pide `COMPLETED`; el reenvío acepta las dos).
    private static let estadosConBoletosVivos: Set<String> = ["COMPLETED", "PARTIALLY_REFUNDED"]

    static func leer(_ datos: Data) -> PropiedadBoletos {
        guard let ordenes = try? ListaTolerante<OrdenCuentaMin>.leer(datos, llaves: ["items", "orders", "data"]) else {
            return .vacia
        }
        var folios: [String: String] = [:]
        var propios = Set<String>()
        for orden in ordenes {
            for id in orden.boletos {
                propios.insert(id)
                if let folio = orden.publicId, let estado = orden.status?.uppercased(),
                   estadosConBoletosVivos.contains(estado) {
                    folios[id] = folio
                }
            }
        }
        // Si hay órdenes pero no se leyó ningún boleto, la forma cambió: mejor no saber que decir «no es tuyo».
        let leyoBoletos = ordenes.isEmpty || !propios.isEmpty
        return PropiedadBoletos(
            folioPorBoleto: folios,
            propios: propios,
            completa: ordenes.count < topeDelServidor && leyoBoletos
        )
    }
}

// MARK: Transferir

/// Qué puede hacer la persona con «Transferir» en un boleto.
enum PermisoTransferir: Equatable {
    case permitida
    /// Ya lo ofreció a alguien y esa oferta sigue viva: el servidor no deja ofrecerlo a otra persona.
    case ofrecida(correo: String, id: String)
    /// Le llegó por transferencia: no es dueño de la orden, el servidor no lo deja transferir otra vez.
    case recibida
}

/// Una celda grande del boleto («Zona», «Fila», «Asiento»).
struct CeldaBoleto: Equatable {
    let etiqueta: String
    let valor: String
}

/// Cómo se explica un boleto que ya no abre la puerta.
struct EstadoBoletoInactivo: Equatable {
    let icono: String
    let titulo: String
    let detalle: String
}

/// El servidor cobra distinto según se resuelva el pago de una compra de reventa.
enum ResultadoPagoReventa: Equatable {
    case pagada
    case fallida
    case devolucion
    case pendiente
}

enum CompradorBoletosLogica {

    // MARK: Orden de la cartera

    /// Un evento cuenta como pasado 6 horas después de empezar (igual que Android: `eventoYaPaso`).
    static let horasDeEvento: TimeInterval = 6 * 3600

    static func eventoYaPaso(_ inicio: String?, ahora: Date = Date()) -> Bool {
        guard let fecha = Formato.fecha(inicio) else { return false }
        return fecha.addingTimeInterval(horasDeEvento) < ahora
    }

    /// Próximos (el más cercano primero; sin fecha, al final) y anteriores (el más reciente primero).
    static func separar(_ carteras: [Wallet], ahora: Date = Date()) -> (proximos: [Wallet], anteriores: [Wallet]) {
        var proximos: [(Int, Wallet)] = []
        var anteriores: [(Int, Wallet)] = []
        for (indice, cartera) in carteras.enumerated() {
            if eventoYaPaso(cartera.event.startsAt, ahora: ahora) {
                anteriores.append((indice, cartera))
            } else {
                proximos.append((indice, cartera))
            }
        }
        proximos.sort { (a: (Int, Wallet), b: (Int, Wallet)) -> Bool in
            let fechaA = Formato.fecha(a.1.event.startsAt)
            let fechaB = Formato.fecha(b.1.event.startsAt)
            switch (fechaA, fechaB) {
            case (let x?, let y?):
                return x != y ? x < y : a.0 < b.0
            case (nil, nil):
                return a.0 < b.0
            case (nil, _):
                return false
            case (_, nil):
                return true
            }
        }
        anteriores.sort { (a: (Int, Wallet), b: (Int, Wallet)) -> Bool in
            let fechaA = Formato.fecha(a.1.event.startsAt) ?? Date.distantPast
            let fechaB = Formato.fecha(b.1.event.startsAt) ?? Date.distantPast
            return fechaA != fechaB ? fechaA > fechaB : a.0 < b.0
        }
        return (proximos.map { $0.1 }, anteriores.map { $0.1 })
    }

    /// «PRÓXIMOS · 2», «PASADOS · 1»: el título de cada sección de la lista de boletos con cuántos eventos trae.
    static func encabezadoDeSeccion(_ titulo: String, cantidad: Int) -> String {
        cantidad > 0 ? "\(titulo) · \(cantidad)" : titulo
    }

    /// Próximos primero y después los anteriores.
    static func ordenar(_ carteras: [Wallet], ahora: Date = Date()) -> [Wallet] {
        let partes = separar(carteras, ahora: ahora)
        return partes.proximos + partes.anteriores
    }

    /// Mezcla la cartera de una orden con la de la cuenta: si el evento ya está, se suman sus boletos
    /// (sin repetir ninguno y sin perder el folio); si no, la orden entra como un evento más.
    static func fusionar(_ base: [Wallet], con orden: Wallet?) -> [Wallet] {
        guard let orden else { return base }
        var salida = base
        guard let i = salida.firstIndex(where: { $0.event.id == orden.event.id }) else {
            salida.append(orden)
            return salida
        }
        let actual = salida[i]
        var boletos = actual.tickets
        for nuevo in orden.tickets {
            if let j = boletos.firstIndex(where: { $0.id == nuevo.id }) {
                if boletos[j].orderPublicId == nil { boletos[j].orderPublicId = nuevo.orderPublicId }
            } else {
                boletos.append(nuevo)
            }
        }
        salida[i] = Wallet(
            publicId: actual.publicId, event: actual.event,
            rotationSeconds: actual.rotationSeconds, tickets: boletos
        )
        return salida
    }

    /// Pone el folio de la orden a los boletos que no lo traen (los de `orders/mine/wallet`).
    static func conFolios(_ carteras: [Wallet], folios: [String: String]) -> [Wallet] {
        if folios.isEmpty { return carteras }
        return carteras.map { (cartera: Wallet) -> Wallet in
            var boletos = cartera.tickets
            for i in boletos.indices where boletos[i].orderPublicId == nil {
                if let folio = folios[boletos[i].id] { boletos[i].orderPublicId = folio }
            }
            return Wallet(
                publicId: cartera.publicId, event: cartera.event,
                rotationSeconds: cartera.rotationSeconds, tickets: boletos
            )
        }
    }

    /// Los boletos que sirven primero y, entre ellos, el orden que mandó el servidor.
    static func boletosOrdenados(_ cartera: Wallet) -> [WalletTicket] {
        let vivos = cartera.tickets.filter { $0.esUtilizable }
        let otros = cartera.tickets.filter { !$0.esUtilizable }
        return vivos + otros
    }

    /// Boletos a la venta: vigentes y de un evento que no ha pasado.
    static func vendibles(_ carteras: [Wallet], ahora: Date = Date()) -> [(evento: WalletEvent, boleto: WalletTicket)] {
        var salida: [(evento: WalletEvent, boleto: WalletTicket)] = []
        var vistos = Set<String>()
        for cartera in ordenar(carteras, ahora: ahora) {
            if eventoYaPaso(cartera.event.startsAt, ahora: ahora) { continue }
            for boleto in cartera.tickets where boleto.esUtilizable {
                if vistos.insert(boleto.id).inserted {
                    salida.append((evento: cartera.event, boleto: boleto))
                }
            }
        }
        return salida
    }

    // MARK: Textos

    /// «1 boleto» / «3 boletos».
    static func textoBoletos(_ cantidad: Int) -> String {
        cantidad == 1 ? "1 boleto" : "\(cantidad) boletos"
    }

    static func vigentes(_ cartera: Wallet) -> Int {
        cartera.tickets.filter { $0.esUtilizable }.count
    }

    /// Lo que dice la tarjeta de un evento: «3 boletos», o «3 boletos · 1 vigente» si alguno ya no sirve.
    static func resumenCantidad(_ cartera: Wallet) -> String {
        let total = cartera.tickets.count
        let vivos = vigentes(cartera)
        if total == 0 { return "Sin boletos" }
        if vivos == total { return textoBoletos(total) }
        if vivos == 0 { return total == 1 ? "1 boleto · ya no sirve" : "\(total) boletos · ya no sirven" }
        return textoBoletos(total) + " · " + (vivos == 1 ? "1 vigente" : "\(vivos) vigentes")
    }

    /// Día y mes para el cartel de la tarjeta: «12» y «DIC». `nil` si el evento no trae fecha.
    static func diaYMes(_ iso: String?, zonaId: String? = nil) -> (dia: String, mes: String)? {
        let partes = Formato.diaMes(iso, zona: Formato.zonaDelEvento(zonaId)).split(separator: " ")
        guard partes.count >= 2 else { return nil }
        return (String(partes[0]), String(partes[1]).uppercased())
    }

    /// «sáb 12 dic · 9:00 p. m. · Foro Sol», saltando lo que falte.
    static func lineaFechaYRecinto(_ evento: WalletEvent) -> String {
        var partes: [String] = []
        if Formato.fecha(evento.startsAt) != nil {
            partes.append(Formato.fechaHoraDelEvento(evento.startsAt, zonaId: evento.timezone))
        }
        if let recinto = evento.venue, !recinto.isEmpty { partes.append(recinto) }
        return partes.joined(separator: " · ")
    }

    static func limpio(_ texto: String?) -> String? {
        let t = (texto ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        return t.isEmpty ? nil : t
    }

    /// Hasta tres celdas grandes: la zona siempre («General» si no hay), y fila y asiento solo si existen. Con admisión
    /// general (el API manda la fila «GENERAL» y un número de asiento corrido) no hay fila ni asiento que enseñar y la
    /// línea de debajo del QR ya dice «Admisión general»: no hay celdas (se acabaron las tres repeticiones, COMP-08).
    static func celdas(zona: String?, fila: String?, asiento: String?) -> [CeldaBoleto] {
        if esFilaDeAdmisionGeneral(fila) { return [] }
        var lista = [CeldaBoleto(etiqueta: "Zona", valor: limpio(zona) ?? "General")]
        if let f = limpio(fila) { lista.append(CeldaBoleto(etiqueta: "Fila", valor: f)) }
        if let a = limpio(asiento) { lista.append(CeldaBoleto(etiqueta: "Asiento", valor: a)) }
        return lista
    }

    static func celdas(de boleto: WalletTicket) -> [CeldaBoleto] {
        celdas(zona: boleto.section, fila: boleto.row, asiento: boleto.seatNumber)
    }

    /// Titular del boleto: el del servidor o, si no lo manda, la persona de la sesión.
    static func titular(_ boleto: WalletTicket, respaldo: String?) -> String? {
        limpio(boleto.holderName) ?? limpio(respaldo)
    }

    /// Por qué un boleto no abre la puerta (todo lo que no sea `SOLD`).
    static func estadoInactivo(_ boleto: WalletTicket) -> EstadoBoletoInactivo {
        switch boleto.status.uppercased() {
        case "USED":
            return EstadoBoletoInactivo(
                icono: "checkmark.seal.fill", titulo: "Ya se usó", detalle: "Este boleto se escaneó en la puerta.")
        case "REFUNDED":
            return EstadoBoletoInactivo(
                icono: "arrow.uturn.backward.circle.fill", titulo: "Reembolsado",
                detalle: "Se devolvió el importe; ya no da acceso.")
        case "CANCELLED":
            return EstadoBoletoInactivo(
                icono: "xmark.circle.fill", titulo: "Cancelado", detalle: "Este boleto quedó cancelado.")
        case "TRANSFERRED":
            return EstadoBoletoInactivo(
                icono: "paperplane.fill", titulo: "Transferido", detalle: "El código lo tiene ahora otra cuenta.")
        default:
            return EstadoBoletoInactivo(
                icono: "exclamationmark.circle.fill", titulo: "No disponible",
                detalle: "Este boleto no está activo (\(boleto.etiquetaEstado)).")
        }
    }

    /// Decide qué se ofrece en «Transferir» para un boleto.
    static func permisoTransferir(
        idBoleto: String,
        propiedad: PropiedadBoletos,
        pendientes: [TransferenciaPendiente]
    ) -> PermisoTransferir {
        if let viva = pendientes.first(where: { $0.ticketId == idBoleto }) {
            return .ofrecida(correo: viva.correoDestino, id: viva.id)
        }
        if propiedad.esPropio(idBoleto) == false { return .recibida }
        return .permitida
    }

    // MARK: Validaciones

    /// Correo con forma razonable: una sola arroba, algo antes, y un dominio con punto. El servidor decide el resto.
    static func correoValido(_ texto: String) -> Bool {
        let t = texto.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !t.isEmpty, t.count <= 254, t.rangeOfCharacter(from: .whitespacesAndNewlines) == nil else { return false }
        let arroba: Character = "@"
        let punto: Character = "."
        let partes = t.split(separator: arroba, omittingEmptySubsequences: false)
        guard partes.count == 2 else { return false }
        let local = partes[0]
        let dominio = partes[1]
        guard !local.isEmpty, local.count <= 64 else { return false }
        let etiquetas = dominio.split(separator: punto, omittingEmptySubsequences: false)
        guard etiquetas.count >= 2 else { return false }
        for etiqueta in etiquetas where etiqueta.isEmpty { return false }
        guard let ultima = etiquetas.last, ultima.count >= 2 else { return false }
        return true
    }

    /// Texto de ayuda bajo el campo de correo. `nil` si está vacío (aún no escribe) o ya es válido.
    static func mensajeCorreo(_ texto: String) -> String? {
        let t = texto.trimmingCharacters(in: .whitespacesAndNewlines)
        if t.isEmpty || correoValido(t) { return nil }
        return "Escribe un correo completo, por ejemplo nombre@correo.com."
    }

    /// Solo los dígitos de lo que se escribió o pegó (la gente pega la CLABE con espacios o guiones).
    static func clabeLimpia(_ texto: String) -> String {
        String(texto.filter { $0.isASCII && $0.isNumber })
    }

    /// Dígito de control de la CLABE (Banxico): pesos 3, 7, 1 sobre los 17 primeros dígitos.
    /// Es el mismo cálculo de `orders/clabe.ts`; el servidor es quien manda.
    static func digitoControlClabe(_ primeros17: String) -> Int? {
        guard primeros17.count == 17 else { return nil }
        let digitos = primeros17.compactMap { $0.wholeNumberValue }
        guard digitos.count == 17 else { return nil }
        let pesos = [3, 7, 1]
        var suma = 0
        for (i, d) in digitos.enumerated() {
            suma += (d * pesos[i % 3]) % 10
        }
        return (10 - (suma % 10)) % 10
    }

    /// 18 dígitos con dígito verificador correcto.
    static func clabeValida(_ texto: String) -> Bool {
        let limpia = clabeLimpia(texto)
        guard limpia.count == 18 else { return false }
        guard let control = digitoControlClabe(String(limpia.prefix(17))),
              let ultimo = limpia.last?.wholeNumberValue else { return false }
        return control == ultimo
    }

    /// Aviso bajo el campo de la CLABE. `nil` si está vacío o es válida.
    static func mensajeClabe(_ texto: String) -> String? {
        let limpia = clabeLimpia(texto)
        if limpia.isEmpty || clabeValida(limpia) { return nil }
        if limpia.count != 18 { return "La CLABE tiene 18 dígitos (llevas \(limpia.count))." }
        return "Esa CLABE no es válida: el dígito verificador no coincide. Revísala en tu app bancaria."
    }

    /// Las comas de «1,200» son de miles y se quitan; «850,50» (una o dos cifras tras la única coma y sin punto)
    /// es una coma decimal de un teclado de otra región y se vuelve punto. Así no se pide 100 veces el precio.
    static func normalizarSeparadores(_ texto: String) -> String {
        let coma: Character = ","
        let punto: Character = "."
        guard !texto.contains(punto), let ultimaComa = texto.lastIndex(of: coma) else {
            return texto.replacingOccurrences(of: ",", with: "")
        }
        let despues = texto[texto.index(after: ultimaComa)...]
        let soloCifras = despues.allSatisfy { $0.isASCII && $0.isNumber }
        if soloCifras && despues.count >= 1 && despues.count <= 2 {
            var entero = String(texto[..<ultimaComa]).replacingOccurrences(of: ",", with: "")
            entero += "."
            entero += String(despues)
            return entero
        }
        return texto.replacingOccurrences(of: ",", with: "")
    }

    /// Lo que se deja en el campo de precio: dígitos y un punto decimal, hasta 2 decimales.
    static func precioLimpio(_ texto: String) -> String {
        var salida = ""
        var hayPunto = false
        var decimales = 0
        for c in normalizarSeparadores(texto) {
            if c.isASCII, c.wholeNumberValue != nil {
                if hayPunto {
                    if decimales >= 2 { continue }
                    decimales += 1
                } else if salida.count >= 7 {
                    continue
                }
                salida.append(c)
            } else if c == "." && !hayPunto {
                hayPunto = true
                if salida.isEmpty { salida = "0" }
                salida.append(".")
            }
        }
        return salida
    }

    /// Precio pedido: positivo, o `nil`. Los topes los valida el servidor (y su mensaje se muestra tal cual).
    static func precio(_ texto: String) -> Double? {
        guard let valor = Double(precioLimpio(texto)), valor > 0 else { return nil }
        return valor
    }

    // MARK: Reventa

    /// Estado del anuncio propio.
    static func etiquetaEstadoVenta(_ status: String?) -> String {
        switch (status ?? "").uppercased() {
        case "ACTIVE": return "En venta"
        case "SOLD": return "Vendido"
        case "CANCELLED": return "Quitado de la venta"
        case "DELISTED": return "Retirado"
        case "EXPIRED": return "Venció"
        case "": return "Sin estado"
        default: return capital(status ?? "")
        }
    }

    /// Estado del depósito al vendedor: `PAID` → «Depositado», `PENDING` → «Depósito en proceso».
    static func etiquetaDeposito(_ status: String?) -> String? {
        switch (status ?? "").uppercased() {
        case "PAID": return "Depositado"
        case "PENDING": return "Depósito en proceso"
        case "": return nil
        default: return capital(status ?? "")
        }
    }

    private static func capital(_ texto: String) -> String {
        guard let primera = texto.first else { return texto }
        return primera.uppercased() + texto.dropFirst().lowercased()
    }

    /// Qué significa el estado que devuelve `GET resale/checkouts/:publicId` (estados de la orden).
    static func resultadoPago(_ status: String) -> ResultadoPagoReventa {
        switch status.uppercased() {
        case "COMPLETED": return .pagada
        case "FAILED", "CANCELLED", "EXPIRED": return .fallida
        case "PENDING_REFUND", "REFUNDED": return .devolucion
        default: return .pendiente
        }
    }

    /// Lo que se dice cuando el pago de la reventa no se completó. «No se cobró nada» solo si el SERVIDOR lo confirma: la orden quedó
    /// FAILED o CANCELLED. Con EXPIRED (se acabó el tiempo) o cualquier otro cierre no se promete nada del cobro y se manda a revisar
    /// Mis boletos antes de pagar de nuevo (regla de la coordinación, igual que la web).
    static func mensajePagoFallido(estadoDelServidor: String) -> String {
        switch estadoDelServidor.uppercased() {
        case "FAILED", "CANCELLED":
            return "El pago no se completó. No se cobró nada. Puedes intentarlo de nuevo."
        default:
            return "El pago no se completó. Revisa Mis boletos antes de volver a pagar."
        }
    }

    /// Cada cuántos segundos se pregunta si ya se pagó, y cuánto se espera antes de pedirle a la persona que revise.
    static let segundosEntreRevisiones = 3
    static let esperaMaximaPago: TimeInterval = 120

    /// Quien ya vendió y aún no recibe su depósito necesita tener guardada su CLABE.
    static func requiereClabe(ventas: [ReventaMiVenta], clabeGuardada: Bool) -> Bool {
        if clabeGuardada { return false }
        return ventas.contains { venta in
            venta.estado.uppercased() == "SOLD" && (venta.estadoDeposito ?? "PENDING").uppercased() != "PAID"
        }
    }

    /// Nombre del archivo temporal del PDF: «boletos-BLT-ABC123.pdf», sin caracteres raros.
    static func nombrePdf(folio: String) -> String {
        let permitido = folio.filter { $0.isASCII && ($0.isLetter || $0.isNumber || $0 == "-" || $0 == "_") }
        return "boletos-\(permitido.isEmpty ? "orden" : permitido).pdf"
    }

    /// Dirección para abrir el pago. Acepta una dirección completa o una ruta de la web («/pagar/…»).
    static func urlDePago(_ texto: String?) -> URL? {
        if let absoluta = enlaceSeguro(texto) { return absoluta }
        let limpio = (texto ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        guard limpio.hasPrefix("/"), !limpio.hasPrefix("//") else { return nil }
        return URL(string: Configuracion.webBase.absoluteString.trimmingSlash() + limpio)
    }
}
