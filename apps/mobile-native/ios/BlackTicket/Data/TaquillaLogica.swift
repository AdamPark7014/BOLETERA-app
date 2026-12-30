import Foundation

// Lógica pura de la taquilla: dinero, tipos de comprador, cuerpos que se envían, el intento de cobro
// y los avisos de error. Sin SwiftUI ni red, para poder probarla (`TaquillaTests.swift`).
// Importes en PESOS (el API de taquilla trabaja en pesos con 2 decimales, no en centavos).

// MARK: Dinero y efectivo

struct TaquillaCambio: Equatable {
    let total: Double
    let recibido: Double
    let cambio: Double
    let falta: Double

    var suficiente: Bool { return falta <= 0 }
}

enum TaquillaDinero {

    /// Redondeo a centavos, mitad hacia arriba, sobre la representación decimal («0.145» → 0.15):
    /// 0.1 + 0.2 no puede acabar en un faltante de caja.
    static func redondear2(_ n: Double) -> Double {
        guard n.isFinite else { return 0 }
        let decimal = NSDecimalNumber(string: String(n), locale: Locale(identifier: "en_US_POSIX"))
        if decimal.doubleValue.isNaN { return (n * 100).rounded() / 100 }
        let manejador = NSDecimalNumberHandler(
            roundingMode: .plain, scale: 2,
            raiseOnExactness: false, raiseOnOverflow: false,
            raiseOnUnderflow: false, raiseOnDivideByZero: false
        )
        return decimal.rounding(accordingToBehavior: manejador).doubleValue
    }

    /// «125.5» → 125.5; «7.» → 7; vacío o basura → nil.
    static func montoDeTexto(_ texto: String) -> Double? {
        var limpio = texto.trimmingCharacters(in: .whitespacesAndNewlines)
        if limpio.hasSuffix(".") { limpio.removeLast() }
        if limpio.isEmpty { return nil }
        guard let valor = Double(limpio), valor.isFinite, valor >= 0 else { return nil }
        return valor
    }

    /// Cambio del efectivo. Un campo vacío significa «importe exacto»: pedir que teclee el total otra vez
    /// cuesta segundos en cada venta.
    static func calcularCambio(total: Double, recibidoTexto: String) -> TaquillaCambio {
        let t = redondear2(total)
        let tecleado: Double? = montoDeTexto(recibidoTexto)
        let recibido: Double
        if let tecleado, !recibidoTexto.trimmingCharacters(in: .whitespaces).isEmpty {
            recibido = redondear2(tecleado)
        } else {
            recibido = t
        }
        return TaquillaCambio(
            total: t,
            recibido: recibido,
            cambio: redondear2(max(0, recibido - t)),
            falta: redondear2(max(0, t - recibido))
        )
    }

    /// Accesos rápidos: el importe exacto, el siguiente múltiplo de 50, 100, 500 y 1,000 y los billetes
    /// ($50 $100 $200 $500 $1,000) que alcanzan. De menor a mayor, sin repetir, máximo 6.
    static func opcionesEfectivoRapido(total: Double) -> [Double] {
        let monto = redondear2(total)
        guard monto > 0 else { return [] }
        var candidatos: [Double] = [monto]
        for paso in [50.0, 100.0, 500.0, 1000.0] {
            let siguiente = (monto / paso).rounded(.up) * paso
            if siguiente > monto { candidatos.append(siguiente) }
        }
        for denominacion in [50.0, 100.0, 200.0, 500.0, 1000.0] where denominacion >= monto {
            candidatos.append(denominacion)
        }
        var vistos = Set<Int>()
        var unicos: [Double] = []
        for valor in candidatos.sorted() {
            let centavos = Int((valor * 100).rounded())
            if vistos.insert(centavos).inserted { unicos.append(valor) }
        }
        return Array(unicos.prefix(6))
    }

    /// Teclado numérico grande: devuelve el texto nuevo al pulsar una tecla («0»–«9», «.», «⌫»).
    /// Máximo 2 decimales y 7 enteros; sin ceros a la izquierda.
    static func teclear(_ actual: String, _ tecla: String) -> String {
        if tecla == "⌫" { return String(actual.dropLast()) }
        if tecla == "." {
            if actual.contains(".") { return actual }
            return actual.isEmpty ? "0." : actual + "."
        }
        guard tecla.count == 1, let caracter = tecla.first, caracter.isASCII, caracter.isNumber else {
            return actual
        }
        if let punto = actual.firstIndex(of: ".") {
            let decimales = actual.distance(from: punto, to: actual.endIndex) - 1
            return decimales >= 2 ? actual : actual + tecla
        }
        if actual.count >= 7 { return actual }
        if actual == "0" { return tecla }
        return actual + tecla
    }

    /// Texto que se pone en el campo al tocar una ficha de billete: «500», «1000», «123.45».
    static func textoDeMonto(_ n: Double) -> String {
        let r = redondear2(n)
        if r == r.rounded() { return String(Int(r)) }
        return String(r)
    }

    /// «$500», «$1,000», «$123.45».
    static func billete(_ n: Double) -> String {
        return Formato.moneda(redondear2(n), centavos: false)
    }

    /// Efectivo del pago mixto: lo tecleado, acotado entre 0 y el total. Vacío = 0.
    static func efectivoDeMixto(total: Double, tecleado: String) -> Double {
        let monto: Double = montoDeTexto(tecleado) ?? 0
        let tope: Double = max(0, total)
        return redondear2(min(max(monto, 0), tope))
    }

    /// El monto que se está tecleando, con comas de millar: «1234.5» → «$1,234.5». Vacío = «$0».
    static func montoTecleado(_ texto: String) -> String {
        if texto.isEmpty { return "$0" }
        let partes = texto.split(separator: ".", maxSplits: 1, omittingEmptySubsequences: false)
        let entero: String = partes.isEmpty ? "" : String(partes[0])
        var resto = ""
        if texto.contains(".") {
            resto = "." + (partes.count > 1 ? String(partes[1]) : "")
        }
        var invertido = ""
        var contador = 0
        for caracter in entero.reversed() {
            if contador > 0 && contador % 3 == 0 { invertido.append(",") }
            invertido.append(caracter)
            contador += 1
        }
        let conComas = String(invertido.reversed())
        return "$" + (conComas.isEmpty ? "0" : conComas) + resto
    }
}

// MARK: Tipos de comprador (descuentos)

enum TaquillaTipos {

    /// Cuántos boletos más puede llevar este tipo sin pasar lo apartado ni su máximo por compra.
    static func maximoParaTipo(cantidad: Int, tipo: TaquillaTipoComprador, seleccion: [String: Int]) -> Int {
        var enOtros = 0
        for (id, n) in seleccion where id != tipo.id { enOtros += n }
        let porApartado = max(0, cantidad - enOtros)
        if let tope = tipo.maximo { return min(porApartado, tope) }
        return porApartado
    }

    /// Mismas reglas que el servidor (`common/buyer-types.ts`), para avisar antes de enviar:
    /// total de tipos ≤ cantidad, máximo por compra y «necesita al menos un boleto general».
    /// Devuelve el aviso en español o `nil` si la elección vale. El servidor sigue mandando.
    static func validar(cantidad: Int, tipos: [TaquillaTipoComprador], seleccion: [String: Int]) -> String? {
        var elegidos: [String: Int] = [:]
        for (id, n) in seleccion where n > 0 { elegidos[id] = n }
        if elegidos.isEmpty { return nil }

        var porId: [String: TaquillaTipoComprador] = [:]
        for tipo in tipos { porId[tipo.id] = tipo }

        var total = 0
        for n in elegidos.values { total += n }
        if total > cantidad {
            return "Elegiste \(total) boletos con descuento pero apartaste \(cantidad)."
        }
        let ids: [String] = elegidos.keys.sorted()
        for id in ids {
            let cuantos = elegidos[id] ?? 0
            guard let tipo = porId[id] else {
                return "Ese tipo de boleto ya no está disponible. Actualiza las funciones."
            }
            if let tope = tipo.maximo, cuantos > tope {
                let palabra = tope == 1 ? "boleto" : "boletos"
                return "«\(tipo.nombre)»: máximo \(tope) \(palabra) por compra."
            }
        }
        let generales = cantidad - total
        if generales <= 0 {
            for id in ids {
                if let tipo = porId[id], tipo.requiereGeneral {
                    return "«\(tipo.nombre)» necesita al menos un boleto general en la misma compra."
                }
            }
        }
        return nil
    }

    /// Partidas de la elección (solo cantidades mayores que cero), en orden estable.
    static func partidas(_ seleccion: [String: Int]) -> [(id: String, cantidad: Int)] {
        var salida: [(id: String, cantidad: Int)] = []
        for id in seleccion.keys.sorted() {
            let n = seleccion[id] ?? 0
            if n > 0 { salida.append((id: id, cantidad: n)) }
        }
        return salida
    }
}

// MARK: Forma de pago y venta

/// Formas de cobro que ofrece la app. `CHECK` NO se ofrece: el servicio lo cuenta como `CASH` (service
/// L240) y el corte esperaría ese dinero en el cajón.
///
/// - `mixto`: parte en efectivo y parte con tarjeta. El API lo recibe como `CASH` con `paymentParts`.
/// - `cortesia`: sin cobro, con el PIN de gerente (service `assertManagerPin`, L220). No se elige en el selector
///   del cobro: se autoriza aparte (botón «Cortesía») y entonces la venta sale como `COMP`.
enum TaquillaMetodoPago: String, CaseIterable, Identifiable {
    case efectivo = "CASH"
    case tarjeta = "CARD"
    case mixto = "MIXTO"
    case cortesia = "COMP"

    /// Lo que se ofrece en el selector de la barra de cobro.
    static let deCobro: [TaquillaMetodoPago] = [.efectivo, .tarjeta, .mixto]

    var id: String { return rawValue }
    /// Valor de `paymentMethod` en el API: el mixto viaja como efectivo con sus partes.
    var api: String { return self == .mixto ? "CASH" : rawValue }

    var etiqueta: String {
        switch self {
        case .efectivo: return "Efectivo"
        case .tarjeta: return "Tarjeta"
        case .mixto: return "Mixto"
        case .cortesia: return "Cortesía"
        }
    }

    var icono: String {
        switch self {
        case .efectivo: return "banknote.fill"
        case .tarjeta: return "creditcard.fill"
        case .mixto: return "square.split.2x1.fill"
        case .cortesia: return "gift.fill"
        }
    }
}

/// Qué se está vendiendo ahora. Dos ventas con la misma firma son la misma venta (mismo `clientSaleId`).
struct TaquillaVenta: Equatable {
    let eventId: String
    let offerId: String
    let cantidad: Int
    let metodo: TaquillaMetodoPago
    let tipos: [String: Int]
    /// Pago mixto: lo que se paga en efectivo (el resto va con tarjeta).
    var efectivoMixto: Double? = nil
    /// Código de descuento que el gerente ya autorizó y que el servidor comprobó.
    var codigoPromo: String = ""
    /// T7: los asientos exactos que se eligieron en el plano (ids de asiento). Vacío: se vende por zona y cantidad.
    var asientos: [String] = []

    /// Identifica la venta completa, con la forma de pago: de ella sale el `clientSaleId`. Otros asientos son otra venta.
    var firma: String {
        let mixto: String = efectivoMixto.map { TaquillaDinero.textoDeMonto($0) } ?? ""
        let lugares: String = asientos.sorted().joined(separator: ",")
        return "\(firmaCotizacion)|\(metodo.rawValue)|mx=\(mixto)|as=\(lugares)"
    }

    /// La forma de pago con la que se cotiza, tal como la recibe la orden (`TaquillaMetodoPago.api`): efectivo y mixto
    /// viajan como `CASH`, la tarjeta como `CARD`. Las reglas de cobro del servidor pueden depender de ella (TQ5-01):
    /// cotizar con otra forma de pago que la de la orden es cotizar otro total.
    var metodoDeCotizacion: String { return metodo.api }

    /// De qué forma es el total. El mixto no comparte el del efectivo: con precio por forma de pago cuesta distinto (el
    /// ensayo lo cotiza con tarjeta) y al cambiar de uno a otro hay que volver a pedirlo.
    var familiaDeCotizacion: String { return metodo == .mixto ? "MIXED" : metodo.api }

    /// Lo que cambia el total: función, zona, cantidad, tipos, código y la forma de pago (efectivo, mixto o tarjeta).
    var firmaCotizacion: String {
        var partes: [String] = []
        for par in TaquillaTipos.partidas(tipos) { partes.append("\(par.id)=\(par.cantidad)") }
        let tiposTexto = partes.joined(separator: ",")
        let codigo = codigoPromo.trimmingCharacters(in: .whitespacesAndNewlines).uppercased()
        return "\(eventId)|\(offerId)|\(cantidad)|\(tiposTexto)|p=\(codigo)|m=\(familiaDeCotizacion)"
    }
}

/// Datos opcionales del comprador (hoja «Datos del comprador»).
struct TaquillaComprador: Equatable {
    var nombre = ""
    var correo = ""
    var celular = ""

    var estaVacio: Bool {
        return nombre.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            && correo.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            && celular.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    var errorCorreo: String? {
        let t = correo.trimmingCharacters(in: .whitespacesAndNewlines)
        if t.isEmpty || TaquillaComprador.correoValido(t) { return nil }
        return "Revisa el correo: falta la @ o el dominio."
    }

    var errorCelular: String? {
        let t = celular.trimmingCharacters(in: .whitespacesAndNewlines)
        if t.isEmpty { return nil }
        let digitos = TaquillaComprador.soloDigitos(t)
        if digitos.count >= 10 && digitos.count <= 13 { return nil }
        return "El celular lleva 10 dígitos."
    }

    var valido: Bool { return errorCorreo == nil && errorCelular == nil }

    /// Resumen de una línea para el renglón de la venta: «Ana Pérez», o «Sin datos».
    var resumen: String {
        let n = nombre.trimmingCharacters(in: .whitespacesAndNewlines)
        if !n.isEmpty { return n }
        let c = correo.trimmingCharacters(in: .whitespacesAndNewlines)
        if !c.isEmpty { return c }
        let t = celular.trimmingCharacters(in: .whitespacesAndNewlines)
        if !t.isEmpty { return t }
        return "Sin datos"
    }

    static func correoValido(_ texto: String) -> Bool {
        if texto.contains(" ") { return false }
        let partes = texto.split(separator: "@", omittingEmptySubsequences: false)
        guard partes.count == 2, !partes[0].isEmpty else { return false }
        let dominio = String(partes[1])
        return dominio.contains(".") && !dominio.hasPrefix(".") && !dominio.hasSuffix(".")
    }

    static func soloDigitos(_ texto: String) -> String {
        return String(texto.filter { $0.isASCII && $0.isNumber })
    }
}

// MARK: Intento de cobro (clientSaleId)

/// El `clientSaleId` de la venta en curso. Es el MISMO mientras la venta no cambie, así un doble toque
/// o un reintento por mala señal devuelve la misma orden y el servidor no cobra dos veces
/// (`orders.service` L177–L196 reconoce la repetición por `clientSaleId`).
///
/// - `terminar()`: la venta se cobró; el siguiente intento es de otra venta.
/// - `cancelar()`: la persona canceló. Si el último envío quedó incierto (sin señal, 5xx) el id se
///   conserva: puede que el cobro sí llegara y reutilizarlo evita cobrar doble.
struct TaquillaIntento: Codable, Equatable {
    private(set) var firma: String?
    private(set) var clientSaleId: String?
    private(set) var incierto: Bool
    /// Claves de cobros anteriores sin respuesta. Opcionales: lo guardado por una versión anterior no las trae.
    private var sinRespuesta: [String]?
    /// De esas, las que ya se le dijeron al cajero: se olvidan al cerrar ese cobro, no antes.
    private var dichas: [String]?

    init(firma: String? = nil, clientSaleId: String? = nil, incierto: Bool = false) {
        self.firma = firma
        self.clientSaleId = clientSaleId
        self.incierto = incierto
    }

    /// El id de esta venta; se crea una sola vez por firma.
    mutating func id(para firma: String, nuevo: () -> String = { UUID().uuidString }) -> String {
        if let actual = clientSaleId, self.firma == firma { return actual }
        let creado = nuevo()
        if incierto, let vieja = clientSaleId { sinRespuesta = Array(((sinRespuesta ?? []) + [vieja]).suffix(10)) }
        self.firma = firma
        self.clientSaleId = creado
        self.incierto = false
        return creado
    }

    /// La venta cambió de forma sin ser otra venta (el total subió y el cajero lo confirmó): el `clientSaleId` es el mismo y
    /// solo se le cambia la firma. Un reintento con el mismo id nunca cobra doble.
    mutating func conservarId(para firma: String) {
        if clientSaleId != nil { self.firma = firma }
    }

    /// El servidor contestó de forma definitiva sin crear la orden (409 «el total cambió»): ya no hay nada sin confirmar.
    mutating func resolverIncierto() {
        incierto = false
    }

    /// No se sabe si el servidor llegó a cobrar (sin señal, 5xx, respuesta rara).
    mutating func marcarIncierto() {
        if clientSaleId != nil { incierto = true }
    }

    mutating func terminar() {
        firma = nil
        clientSaleId = nil
        incierto = false
    }

    mutating func cancelar() {
        if !incierto { terminar() }
    }

    /// Los cobros que nadie contestó, para que el servidor los aclare antes de cobrar la venta de `firma`.
    func anteriores(para firma: String) -> [String] {
        var claves: [String] = sinRespuesta ?? []
        if incierto, self.firma != firma, let actual = clientSaleId { claves.append(actual) }
        return claves
    }

    /// El servidor ya dijo en qué quedaron: dejan de preguntarse. Si el intento era una de esas, se suelta.
    mutating func aclarar(_ claves: [String]) {
        let quedan: [String] = (sinRespuesta ?? []).filter { !claves.contains($0) }
        sinRespuesta = quedan.isEmpty ? nil : quedan
        if let actual = clientSaleId, claves.contains(actual) { terminar() }
    }

    mutating func decir(_ clave: String) {
        dichas = (dichas ?? []) + [clave]
    }

    mutating func olvidarDichas() {
        aclarar(dichas ?? [])
        dichas = nil
    }
}

/// El 409 que dice en qué quedó un cobro anterior sin respuesta: el nuevo no se hizo.
struct TaquillaVentaAnterior: Equatable {
    static let cierraEsteCobro = "Si es otra venta, cierra este cobro y vuelve a abrirlo."

    let aviso: String
    /// La que ya tiene respuesta; `nil` = sigue en proceso.
    let clave: String?

    static func desde(_ error: Error) -> TaquillaVentaAnterior? {
        guard let api = error as? ApiError, api.codigo == 409, let crudo = api.cuerpo,
              let datos = (try? JSONSerialization.jsonObject(with: crudo)) as? [String: Any],
              let codigo = datos["code"] as? String else { return nil }
        let dice: String = (datos["message"] as? String) ?? api.mensaje
        switch codigo {
        case "VENTA_ANTERIOR_EN_PROCESO":
            return TaquillaVentaAnterior(aviso: dice, clave: nil)
        case "VENTA_ANTERIOR_REGISTRADA", "VENTA_ANTERIOR_POR_DEVOLVER":
            return TaquillaVentaAnterior(aviso: dice + " " + cierraEsteCobro, clave: datos["clientSaleId"] as? String)
        default:
            return nil
        }
    }
}

// MARK: Cuerpos que se envían

enum TaquillaCuerpos {
    /// El `checkoutData` que se guarda sin señal: el del cobro normal, con su `holdIds`. Son los apartados de ESTA venta
    /// (o ninguno): al enviarla el servidor suelta esos y no lo apartado para la venta que la caja tenga después.
    static func datosParaLaCola(_ cuerpo: [String: Any]) -> String? {
        guard let datos: [String: Any] = cuerpo["checkoutData"] as? [String: Any],
              JSONSerialization.isValidJSONObject(datos),
              let crudo: Data = try? JSONSerialization.data(withJSONObject: datos)
        else { return nil }
        return String(data: crudo, encoding: .utf8)
    }


    static func tiposDeCobro(_ seleccion: [String: Int]) -> [[String: Any]] {
        var salida: [[String: Any]] = []
        for par in TaquillaTipos.partidas(seleccion) {
            salida.append(["buyerTypeId": par.id, "quantity": par.cantidad])
        }
        return salida
    }

    /// `POST pricing/calculate-cart`: en la cotización la zona viaja dentro de cada tipo.
    /// Con `codigoPromo` (ya autorizado por el gerente) el servidor devuelve el descuento del código.
    /// `channel: "TAQUILLA"` y `paymentMethod` (TQ4-01, TQ5-01): la venta se cobra como TAQUILLA con la forma de pago que
    /// eligió el cajero, y la cotización pide el mismo canal y la misma forma de pago para que el total que ve el cajero
    /// sea EL de la orden. Desde 54399dc `calculate-cart` los lee (un valor desconocido cotiza como la web). Efectivo y
    /// mixto mandan `CASH` (la orden mixta se crea como `CASH` con sus partes); la tarjeta manda `CARD`.
    static func cotizacion(
        eventId: String,
        offerId: String,
        cantidad: Int,
        tipos: [String: Int],
        codigoPromo: String = "",
        metodo: TaquillaMetodoPago = .efectivo
    ) -> [String: Any] {
        var cuerpo: [String: Any] = [
            "eventId": eventId,
            "items": [["offerId": offerId, "quantity": cantidad]],
            "channel": "TAQUILLA",
            "paymentMethod": metodo.api,
        ]
        var lineas: [[String: Any]] = []
        for par in TaquillaTipos.partidas(tipos) {
            lineas.append(["buyerTypeId": par.id, "offerId": offerId, "quantity": par.cantidad])
        }
        if !lineas.isEmpty { cuerpo["buyerTypes"] = lineas }
        let codigo = codigoPromo.trimmingCharacters(in: .whitespacesAndNewlines)
        if !codigo.isEmpty { cuerpo["promotionCode"] = codigo }
        return cuerpo
    }

    /// `POST taquilla/terminal/init-org`. Devuelve la terminal READY de la organización y ubicación, o la crea.
    static func iniciarTerminal(organizacionId: String) -> [String: Any] {
        return [
            "organizationId": organizacionId,
            "locationName": "Mostrador principal",
            "terminalName": "Caja 1",
        ]
    }

    /// `POST taquilla/session/start`. El turno es del cajero del token (el controlador ignora `cashierId`).
    static func abrirTurno(terminalId: String, fondo: Double) -> [String: Any] {
        return ["terminalId": terminalId, "openingCash": TaquillaDinero.redondear2(fondo)]
    }

    /// `POST taquilla/checkout`. Efectivo recibido y cambio solo viajan en cobros con efectivo (efectivo y mixto);
    /// la cortesía lleva el PIN de gerente y su motivo («house» si no se escribió). `cashierId` va siempre: el
    /// corte cuenta las ventas por cajero.
    ///
    /// - Mixto: `paymentMethod` CASH y `paymentParts` con lo de efectivo y lo de tarjeta (suman `total`).
    ///   Sin `total` no se arman las partes: el servidor lo cobraría todo en efectivo.
    /// - Código de descuento: `discountCode`, solo en ventas que no son cortesía.
    /// - `totalEsperado`: el total que el cajero tenía en pantalla al tocar Cobrar (`checkoutData.expectedTotal`; en el mixto,
    ///   el total completo). Si el real es MAYOR el servidor no cobra y contesta 409 `ORDER_TOTAL_CHANGED`. La cortesía no lo
    ///   manda: no cobra nada.
    /// - `totalEnsayado`: el total del ensayo (con los lugares apartados); la orden tiene que dar ESE, ni más ni menos.
    static func cobro(
        terminalId: String,
        sessionId: String,
        cajeroId: String?,
        venta: TaquillaVenta,
        clientSaleId: String,
        recibido: Double?,
        cambio: Double?,
        comprador: TaquillaComprador,
        pin: String?,
        motivo: String?,
        total: Double? = nil,
        holdIds: [String]? = nil,
        totalEsperado: Double? = nil,
        totalEnsayado: Double? = nil,
        ventasSinRespuesta: [String] = []
    ) -> [String: Any] {
        var datos: [String: Any] = [
            "eventId": venta.eventId,
            "offerId": venta.offerId,
            "quantity": venta.cantidad,
            "paymentMethod": venta.metodo.api,
            "clientSaleId": clientSaleId,
        ]
        if let cajeroId, !cajeroId.isEmpty { datos["cashierId"] = cajeroId }
        if venta.metodo == .cortesia {
            datos["isComp"] = true
            let razon = (motivo ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            datos["compReason"] = razon.isEmpty ? "house" : razon
            if let pin, !pin.isEmpty { datos["managerPin"] = pin }
        } else {
            let usaEfectivo: Bool = venta.metodo == .efectivo || venta.metodo == .mixto
            if usaEfectivo, let recibido {
                datos["cashReceived"] = TaquillaDinero.redondear2(recibido)
                datos["changeGiven"] = TaquillaDinero.redondear2(cambio ?? 0)
            }
            if venta.metodo == .mixto, let total {
                let efectivo: Double = TaquillaDinero.redondear2(min(max(venta.efectivoMixto ?? 0, 0), max(0, total)))
                let tarjeta: Double = TaquillaDinero.redondear2(total - efectivo)
                // Una parte en $0 ya no es mixto: va solo la que lleva dinero y la venta se cobra con esa forma.
                let conDinero: [(String, Double)] = [("CASH", efectivo), ("CARD", tarjeta)].filter { $0.1 > 0.004 }
                if conDinero.count == 1 {
                    datos["paymentMethod"] = conDinero[0].0
                    if conDinero[0].0 == "CARD" {
                        datos.removeValue(forKey: "cashReceived")
                        datos.removeValue(forKey: "changeGiven")
                    }
                }
                if !conDinero.isEmpty {
                    let partes: [[String: Any]] = conDinero.map { par -> [String: Any] in
                        return ["method": par.0, "amount": par.1]
                    }
                    datos["paymentParts"] = partes
                }
                // La misma marca que lleva el ensayo, solo cuando de verdad son dos formas.
                if conDinero.count == 2 { datos["mixed"] = true }
            }
            let codigo = venta.codigoPromo.trimmingCharacters(in: .whitespacesAndNewlines)
            if !codigo.isEmpty { datos["discountCode"] = codigo }
            if let totalEsperado, totalEsperado.isFinite, totalEsperado >= 0 {
                datos["expectedTotal"] = TaquillaDinero.redondear2(totalEsperado)
            }
            if let totalEnsayado, totalEnsayado.isFinite, totalEnsayado >= 0 {
                datos["totalEnsayado"] = TaquillaDinero.redondear2(totalEnsayado)
            }
        }
        // Cobros anteriores sin respuesta: el servidor los aclara antes de cobrar este.
        if !ventasSinRespuesta.isEmpty { datos["ventasSinRespuesta"] = ventasSinRespuesta }
        let tipos = tiposDeCobro(venta.tipos)
        if !tipos.isEmpty { datos["buyerTypes"] = tipos }
        // TQ6-02: los asientos que se apartaron al abrir el cobro; la orden los consume en vez de apartar otros.
        // Va SIEMPRE, también vacía: sin la lista, al subir una venta guardada el servidor suelta apartados de la caja que pueden ser de otra venta.
        datos["holdIds"] = holdIds ?? [String]()
        // Esta caja registra sus devoluciones con `devolver`/`registrar`: lo cobrado sin boletos entra al esperado del corte.
        datos["registraDevoluciones"] = true
        // T7: los asientos exactos; el servidor los aparta si los `holdIds` ya no valen.
        if !venta.asientos.isEmpty { datos["seatIds"] = venta.asientos }

        let nombre = comprador.nombre.trimmingCharacters(in: .whitespacesAndNewlines)
        let correo = comprador.correo.trimmingCharacters(in: .whitespacesAndNewlines)
        let celular = comprador.celular.trimmingCharacters(in: .whitespacesAndNewlines)
        if !nombre.isEmpty { datos["buyerName"] = nombre }
        if !correo.isEmpty { datos["buyerEmail"] = correo }
        if !celular.isEmpty { datos["buyerPhone"] = celular }

        return [
            "terminalId": terminalId,
            "sessionId": sessionId,
            "checkoutData": datos,
        ]
    }

    /// `POST taquilla/session/cash-drop`: retiro de efectivo a media jornada. Siempre con el PIN de gerente,
    /// que viaja en la petición y nunca se guarda.
    static func retiro(sessionId: String, cajeroId: String?, monto: Double, nota: String, pin: String) -> [String: Any] {
        var cuerpo: [String: Any] = [
            "sessionId": sessionId,
            "amount": TaquillaDinero.redondear2(monto),
            "managerPin": pin,
        ]
        if let cajeroId, !cajeroId.isEmpty { cuerpo["cashierId"] = cajeroId }
        let texto = nota.trimmingCharacters(in: .whitespacesAndNewlines)
        if !texto.isEmpty { cuerpo["note"] = texto }
        return cuerpo
    }

    /// `POST taquilla/manager-pin/verify`: ¿el PIN es del gerente de la organización? Para cortesías y códigos.
    static func verificarPin(organizacionId: String, pin: String) -> [String: Any] {
        return ["organizationId": organizacionId, "pin": pin]
    }

    /// `POST taquilla/session/end`. El PIN de gerente solo viaja si se pidió; nunca se guarda.
    static func cerrarTurno(
        sessionId: String, contado: Double, pin: String?, pendientes: [[String: Any]] = [], motivo: String? = nil,
        sinLeer: Bool = false
    ) -> [String: Any] {
        var cuerpo: [String: Any] = [
            "sessionId": sessionId,
            "closingCashCounted": TaquillaDinero.redondear2(contado),
        ]
        if let pin, !pin.isEmpty { cuerpo["managerPin"] = pin }
        // Cobros de terminal sin registrar: quedan anotados en el corte (exige PIN y motivo).
        if !pendientes.isEmpty {
            cuerpo["pendientes"] = pendientes
            cuerpo["motivo"] = motivo ?? CobroConTerminal.motivoDelCierre
        }
        // No se pudieron leer las ventas del turno: se cierra con PIN y motivo.
        if sinLeer {
            cuerpo["sinLeer"] = true
            if cuerpo["motivo"] == nil { cuerpo["motivo"] = CobroConTerminal.motivoSinLeer }
        }
        return cuerpo
    }

    /// `POST taquilla/willcall/lookup`. La organización sale del token, no del cuerpo.
    static func buscar(_ q: String) -> [String: Any] {
        return ["q": q.trimmingCharacters(in: .whitespacesAndNewlines)]
    }

    /// `POST taquilla/willcall/fulfill`. `cashierId` es obligatorio en el DTO.
    static func entregar(orderId: String, cajeroId: String, terminalId: String?) -> [String: Any] {
        var cuerpo: [String: Any] = ["orderId": orderId, "cashierId": cajeroId]
        if let terminalId, !terminalId.isEmpty { cuerpo["terminalId"] = terminalId }
        return cuerpo
    }
}

// MARK: Corte

enum TaquillaCorteLogica {

    /// Contado − esperado, a centavos. Positivo = sobra; negativo = falta.
    static func diferencia(contado: Double, esperado: Double) -> Double {
        return TaquillaDinero.redondear2(contado - esperado)
    }

    /// ¿Este descuadre pide el PIN de gerente? Lo decide el umbral que manda el servidor
    /// (service L894: `|variance| > threshold`).
    static func necesitaPin(contado: Double, esperado: Double, umbral: Double) -> Bool {
        return abs(diferencia(contado: contado, esperado: esperado)) > umbral
    }

    /// «Cuadra», «Sobran» o «Faltan».
    static func etiqueta(_ diferencia: Double) -> String {
        if abs(diferencia) < 0.005 { return "Cuadra" }
        return diferencia > 0 ? "Sobran" : "Faltan"
    }
}

// MARK: Avisos de error en palabras de la operación

enum TaquillaFalloPin: Equatable {
    case ninguno
    /// El PIN no coincide («PIN de gerente inválido», 403).
    case invalido
    /// La organización no tiene PIN configurado («Configura el PIN de gerente…», 403 en producción).
    case noConfigurado
}

enum TaquillaErrores {

    /// Mensajes 403 del servidor que ya vienen en español y se pueden enseñar tal cual
    /// (service L177, L179, L765, L1243, L1249; controlador L49, L79).
    private static let mensajes403Seguros: [String] = [
        "PIN de gerente",
        "Configura el PIN",
        "La terminal es de otra",
        "Esta función no se vende",
        "El turno es de otra",
        "Usuario sin organización",
        "Sin organización válida",
    ]

    private static let patronEspanol =
        "[áéíóúñ¿¡]|\\b(el|la|los|las|del|sin|que|para|ya|una|turno|boleto|boletos|orden|caja|función|encontrada|encontrado)\\b"

    /// Los mensajes del API a veces vienen en inglés («Session not found»): esos no se enseñan.
    static func parecenEspanol(_ texto: String?) -> Bool {
        guard let texto, !texto.isEmpty else { return false }
        return texto.range(of: patronEspanol, options: [.regularExpression, .caseInsensitive]) != nil
    }

    /// Texto para la persona. 401 = sesión vencida, 403 = sin permiso (salvo mensajes seguros),
    /// sin conexión = sin señal; un mensaje del servidor solo si ya está en español.
    static func aviso(_ error: Error, porOmision: String) -> String {
        guard let api = error as? ApiError else { return porOmision }
        switch api.codigo {
        case 0:
            return "Sin señal. Revisa tu conexión e inténtalo de nuevo."
        case 401:
            return "Tu sesión venció. Vuelve a entrar."
        case 403:
            if let servidor = api.mensajeServidor {
                for prefijo in mensajes403Seguros where servidor.hasPrefix(prefijo) { return servidor }
            }
            return "Tu cuenta no tiene permiso para esto."
        case 429:
            return "Demasiados intentos. Espera un momento."
        case 500...599:
            return "El servidor no responde. Inténtalo en un momento."
        default:
            if parecenEspanol(api.mensaje) && !api.mensaje.hasPrefix("HTTP") { return api.mensaje }
            return porOmision
        }
    }

    /// ¿No se sabe si el servidor llegó a procesar la petición? Sin señal (el cliente junta ahí todo
    /// fallo de red, también un corte a media respuesta), 5xx o respuesta ilegible. Solo en esos
    /// casos el cobro queda «sin confirmar».
    static func esIncierto(_ error: Error) -> Bool {
        guard let api = error as? ApiError else { return true }
        return api.codigo == 0 || api.codigo >= 500
    }

    static func esSinSenal(_ error: Error) -> Bool {
        return (error as? ApiError)?.esSinSenal ?? false
    }

    static func falloDePin(_ error: Error) -> TaquillaFalloPin {
        guard let api = error as? ApiError, api.codigo == 403, let servidor = api.mensajeServidor else { return .ninguno }
        if servidor.range(of: "Configura el PIN", options: .caseInsensitive) != nil { return .noConfigurado }
        if servidor.range(of: "PIN", options: .caseInsensitive) != nil { return .invalido }
        return .ninguno
    }

    /// El servidor ya no conoce el turno («Session not found», 400).
    static func turnoNoExiste(_ error: Error) -> Bool {
        guard let api = error as? ApiError, api.codigo == 400 else { return false }
        return (api.mensajeServidor ?? "").range(of: "Session not found", options: .caseInsensitive) != nil
    }

    /// El turno ya estaba cerrado: se perdió la respuesta del cierre o lo cerró alguien más.
    static func turnoYaCerrado(_ error: Error) -> Bool {
        guard let api = error as? ApiError, api.codigo == 400 else { return false }
        return (api.mensajeServidor ?? "").range(of: "ya está cerrado", options: .caseInsensitive) != nil
    }

    /// El servidor ya no conoce la terminal guardada («Terminal no encontrada», 400 o 404, o su código).
    static func terminalNoExiste(_ error: Error) -> Bool {
        guard let api = error as? ApiError, api.codigo == 400 || api.codigo == 404 else { return false }
        if CobroConTerminal.codigoDe(api) == "TERMINAL_NOT_FOUND" { return true }
        let texto = api.mensajeServidor ?? ""
        return texto.range(of: "Terminal not found", options: .caseInsensitive) != nil
            || texto.range(of: "Terminal no encontrada", options: .caseInsensitive) != nil
    }
}
