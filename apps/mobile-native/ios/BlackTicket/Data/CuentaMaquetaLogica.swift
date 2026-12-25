import Foundation

// Las decisiones de las pantallas de la cuenta del comprador (láminas 147–152), aparte de la pantalla para probarlas
// (`CuentaMaquetaLogicaTests`): qué etiqueta lleva un evento guardado, qué compras piden algo, cuáles van «En curso» y cómo se
// arma el recibo. Aquí no se decide ninguna regla de negocio: los importes, estados y fechas son los que manda el API.

/// El color de una insignia, sin SwiftUI.
enum TonoDeCuenta: Equatable {
    case info
    case oro
    case gris
    case ok
    case aviso
    case malo
}

/// Una etiqueta corta con su color.
struct InsigniaDeCuenta: Equatable {
    let texto: String
    let tono: TonoDeCuenta
}

// MARK: Guardados

/// Lo que se sabe de la venta de un evento guardado. Lo manda la lista (`GET me/favorites`: `salesStartAt`, `minPriceAllIn`,
/// `soldOut`); si el servidor aún no lo trae, sale de la ficha (`GET discovery/events/{slug}`).
struct VentaDeGuardado: Equatable {
    var abreVenta: String? = nil
    var desde: Double = 0
    var agotado: Bool = false
    var cancelado: Bool = false
}

extension VentaDeGuardado {
    init(evento: EventoCatalogo) {
        self.init(
            abreVenta: evento.salesStartAt,
            desde: evento.minPriceAllIn,
            agotado: CarteleraLogica.estaAgotado(evento),
            cancelado: evento.cancelado
        )
    }
}

// MARK: Compras

/// Un lugar de una compra (`orders/mine` → `items[].tickets[]`).
struct AsientoDeCompra: Equatable {
    var seccion: String? = nil
    var fila: String? = nil
    var numero: String? = nil
}

/// Lo que `orders/mine` manda y el modelo `Compra` no lee: la imagen del evento, el desglose del cobro y los lugares.
struct ExtraDeCompra: Equatable {
    var imagen: String? = nil
    var subtotal: Double? = nil
    var cargos: Double? = nil
    var impuestos: Double? = nil
    var descuento: Double? = nil
    var asientos: [AsientoDeCompra] = []
}

/// Un renglón del recibo.
struct LineaDeRecibo: Equatable, Identifiable {
    let titulo: String
    var detalle: String? = nil
    /// `nil` = solo la descripción: cuando el desglose no cuadra con lo cobrado no se inventa un importe.
    var monto: Double? = nil

    var id: String { titulo }
}

struct ReciboDeCompra: Equatable {
    let lineas: [LineaDeRecibo]
    let etiquetaDelTotal: String
    let total: Double
    var nota: String? = nil
}

/// Algo que una compra le pide a la persona: va arriba de «Mis compras».
struct PendienteDeCompra: Equatable, Identifiable {
    enum Accion: Equatable {
        case darCuenta(reembolsoId: String)
        case terminarPago
    }

    let folio: String
    let titulo: String
    let detalle: String
    let accion: Accion

    var id: String { accion == .terminarPago ? folio + "-pago" : folio + "-cuenta" }
}

enum CuentaMaqueta {

    // MARK: Guardados

    /// Cuántas fichas se piden como mucho por visita cuando la lista no trae la venta: la ficha lleva el mapa del recinto.
    static let topeDeFichas = 12

    /// `GET me/favorites` → la venta de cada guardado. Solo de los servidores que ya mandan `soldOut`.
    static func ventasDeLaLista(_ datos: Data) -> [String: VentaDeGuardado] {
        guard let raiz = (try? JSONSerialization.jsonObject(with: datos)) as? [String: Any],
              let items = raiz["items"] as? [[String: Any]] else { return [:] }
        var salida: [String: VentaDeGuardado] = [:]
        for item in items {
            guard let evento = item["event"] as? [String: Any],
                  let id = (item["eventId"] as? String) ?? (evento["id"] as? String),
                  let agotado = evento["soldOut"] as? Bool else { continue }
            salida[id] = VentaDeGuardado(
                abreVenta: evento["salesStartAt"] as? String,
                desde: (evento["minPriceAllIn"] as? NSNumber)?.doubleValue ?? 0,
                agotado: agotado,
                cancelado: (evento["status"] as? String)?.uppercased() == "CANCELLED"
            )
        }
        return salida
    }

    /// La ficha solo hace falta si el evento sigue vivo (no cancelado ni pasado).
    static func necesitaVenta(_ g: Guardado, ahora: Date) -> Bool {
        ReglasDeGuardados.etiquetaDeEstado(g, ahora: ahora) == nil
    }

    /// Cancelado o ya pasado: la tarjeta se apaga.
    static func seApaga(_ g: Guardado, venta: VentaDeGuardado?, ahora: Date) -> Bool {
        venta?.cancelado == true || !necesitaVenta(g, ahora: ahora)
    }

    /// La etiqueta que sirve para decidir, una sola: «Cancelado», «Ya pasó», «Abre lun 22 feb · 10:00», «Agotado» o
    /// «Desde $812.00». `nil` mientras no se sepa nada de la venta.
    static func insigniaDeGuardado(_ g: Guardado, venta: VentaDeGuardado?, ahora: Date) -> InsigniaDeCuenta? {
        if g.cancelado || venta?.cancelado == true { return InsigniaDeCuenta(texto: "Cancelado", tono: .malo) }
        if let estado = ReglasDeGuardados.etiquetaDeEstado(g, ahora: ahora) {
            return InsigniaDeCuenta(texto: estado, tono: .gris)
        }
        guard let venta else { return nil }
        let zona: TimeZone = Formato.zonaDelEvento(g.zonaHorariaId)
        if let abre = textoDeApertura(venta.abreVenta, ahora: ahora, zona: zona) {
            let nota: String? = Formato.notaDeZona(id: g.zonaHorariaId, en: Formato.fecha(venta.abreVenta))
            return InsigniaDeCuenta(texto: nota.map { (n: String) -> String in abre + " · " + n } ?? abre, tono: .oro)
        }
        if venta.agotado { return InsigniaDeCuenta(texto: "Agotado", tono: .gris) }
        if venta.desde > 0 { return InsigniaDeCuenta(texto: "Desde " + Formato.precio(venta.desde), tono: .info) }
        return nil
    }

    /// «Abre hoy 10:00», «Abre mañana 10:00» o «Abre lun 22 feb · 10:00», en la hora del recinto. `nil` si la venta ya abrió.
    static func textoDeApertura(_ iso: String?, ahora: Date, zona: TimeZone) -> String? {
        guard let abre = Formato.fecha(iso), abre > ahora else { return nil }
        let dias: Int = Formato.diaDelCalendarioMx(abre, zona: zona) - Formato.diaDelCalendarioMx(ahora, zona: zona)
        let hora: String = CompradorLogica.horaDe(iso, zona: zona)
        switch dias {
        case 0: return "Abre hoy " + hora
        case 1: return "Abre mañana " + hora
        default: return "Abre " + CompradorLogica.diaLargo(iso, zona: zona).lowercased() + " · " + hora
        }
    }

    // MARK: Mis compras

    static func titulo(_ c: Compra) -> String {
        let t: String = c.evento?.titulo ?? ""
        return t.isEmpty ? "Compra \(c.folio)" : t
    }

    /// Lo que pide algo, en el mismo orden que Android: primero las cuentas para reembolso y luego los pagos por terminar. La lista
    /// llega de la más nueva a la más vieja: un pago a medias no se ofrece si ya hay una pagada más nueva del mismo evento, ni dos veces.
    static func pendientes(_ compras: [Compra], ahora: Date) -> [PendienteDeCompra] {
        var pagos: [PendienteDeCompra] = []
        var cuentas: [PendienteDeCompra] = []
        var eventosResueltos = Set<String>()
        for c in compras {
            let idDelEvento: String = c.evento?.id ?? ""
            let llave: String = idDelEvento.isEmpty ? c.folio : idDelEvento
            if let r = c.reembolsoQuePideCuenta {
                let monto: String = Formato.precio(r.monto)
                let detalle: String = c.evento?.cancelado == true
                    ? "«\(titulo(c))» se canceló. Danos una CLABE a tu nombre y te devolvemos \(monto)."
                    : "«\(titulo(c))»: danos una CLABE a tu nombre y te devolvemos \(monto)."
                cuentas.append(PendienteDeCompra(
                    folio: c.folio, titulo: "Falta tu cuenta para devolverte el dinero", detalle: detalle,
                    accion: .darCuenta(reembolsoId: r.id)
                ))
            }
            if c.estado == .pagada {
                eventosResueltos.insert(llave)
            } else if c.puedeReintentarElPago(ahora: ahora) && c.evento?.cancelado != true && !eventosResueltos.contains(llave) {
                eventosResueltos.insert(llave)
                pagos.append(PendienteDeCompra(
                    folio: c.folio,
                    titulo: c.estado == .fallida ? "El banco rechazó el pago" : "Termina tu pago",
                    detalle: "«\(titulo(c))»: tus lugares siguen apartados. Si pasa el tiempo, tendrás que elegirlos de nuevo.",
                    accion: .terminarPago
                ))
            }
        }
        return cuentas + pagos
    }

    /// El día del evento ya quedó atrás (en la zona del recinto). El mismo día sigue siendo «En curso».
    static func eventoPasado(_ c: Compra, ahora: Date) -> Bool {
        guard let inicio = Formato.fecha(c.evento?.inicio) else { return false }
        let zona: TimeZone = Formato.zonaDelEvento(c.evento?.zonaHorariaId)
        return Formato.diaDelCalendarioMx(inicio, zona: zona) < Formato.diaDelCalendarioMx(ahora, zona: zona)
    }

    /// «En curso»: lo pagado de un evento que viene, un pago a tiempo o un reembolso en camino. Lo cancelado, lo pasado y lo que
    /// ya se destaca arriba por falta de cuenta baja al «Historial».
    static func enCurso(_ c: Compra, ahora: Date) -> Bool {
        if c.reembolsoQuePideCuenta != nil { return false }
        let abierto: Bool = c.reembolsos.contains { (r: ReembolsoDeCompra) -> Bool in
            ["PENDING", "FAILED", "DISPUTED"].contains(r.estado.uppercased())
        }
        if abierto || c.estado == .reembolsoEnCurso { return true }
        if c.evento?.cancelado == true { return false }
        switch c.estadoEn(ahora: ahora) {
        case .porPagar: return true
        case .fallida: return c.sigueApartada(ahora: ahora)
        case .pagada: return !eventoPasado(c, ahora: ahora)
        case .vencida, .cancelada, .reembolsoEnCurso, .reembolsada: return false
        }
    }

    /// La insignia de la fila. «No te cobramos» solo con el pago rechazado por el servidor y el apartado vencido.
    static func insignia(_ c: Compra, ahora: Date) -> InsigniaDeCuenta {
        if c.devolucion != nil { return InsigniaDeCuenta(texto: Devolucion.etiqueta, tono: .gris) }
        if c.reembolsoQuePideCuenta != nil { return InsigniaDeCuenta(texto: "Falta tu cuenta", tono: .aviso) }
        switch c.estadoEn(ahora: ahora) {
        case .pagada: return InsigniaDeCuenta(texto: "Pagada", tono: .ok)
        case .porPagar: return InsigniaDeCuenta(texto: "Por pagar", tono: .aviso)
        case .vencida: return InsigniaDeCuenta(texto: "Venció", tono: .gris)
        case .fallida:
            return c.sigueApartada(ahora: ahora)
                ? InsigniaDeCuenta(texto: "Pago rechazado", tono: .malo)
                : InsigniaDeCuenta(texto: "No te cobramos", tono: .gris)
        case .cancelada: return InsigniaDeCuenta(texto: "Cancelada", tono: .gris)
        case .reembolsoEnCurso: return InsigniaDeCuenta(texto: "En reembolso", tono: .info)
        case .reembolsada: return InsigniaDeCuenta(texto: "Reembolsada", tono: .ok)
        }
    }

    /// El importe de la fila: cero cuando el pago se rechazó y ya no hay nada apartado.
    static func montoDeFila(_ c: Compra, ahora: Date) -> Double {
        c.estadoEn(ahora: ahora) == .fallida && !c.sigueApartada(ahora: ahora) ? 0 : c.total
    }

    /// «2 boletos · sáb 27 feb», «2 boletos · El evento se canceló», «1 boleto · El banco rechazó el pago»,
    /// «2 boletos · Reembolso de $500.00 en camino».
    static func subtituloDeFila(_ c: Compra, ahora: Date) -> String {
        var partes: [String] = []
        if c.boletos > 0 { partes.append(Formato.boletos(c.boletos)) }
        let estado: EstadoDeCompra = c.estadoEn(ahora: ahora)
        if let devuelta = fraseDeDevolucion(c, ahora: ahora) {
            partes.append(devuelta)
        } else if c.evento?.cancelado == true {
            partes.append("El evento se canceló")
        } else if estado == .fallida {
            partes.append("El banco rechazó el pago")
        } else if estado == .vencida {
            partes.append("Se liberaron tus lugares")
        } else if estado == .porPagar {
            partes.append("Esperando tu pago")
        } else if let r = c.reembolsos.first(where: { $0.estado.uppercased() == "PENDING" }) {
            partes.append("Reembolso de \(Formato.precio(r.monto)) en camino")
        } else {
            let zona: TimeZone = Formato.zonaDelEvento(c.evento?.zonaHorariaId)
            let dia: String = fechaCorta(c.evento?.inicio, zona: zona, ahora: ahora)
            if !dia.isEmpty { partes.append(dia) }
        }
        return partes.joined(separator: " · ")
    }

    // MARK: Detalle

    /// «Devueltos $X el jue 18 feb por el organizador.»; `nil` si la compra no es una cancelada ya devuelta.
    static func fraseDeDevolucion(_ c: Compra, ahora: Date) -> String? {
        guard let d = c.devolucion else { return nil }
        return Devolucion.fraseDelComprador(
            monto: Formato.precio(d.monto), fecha: fechaCorta(d.fecha, zona: Formato.zona, ahora: ahora))
    }

    /// «jue 18 feb», con el año si es de un año anterior o falta casi un año. Vacío si no hay fecha.
    static func fechaCorta(_ iso: String?, zona: TimeZone, ahora: Date) -> String {
        guard let d = Formato.fecha(iso) else { return "" }
        let texto: String = CompradorLogica.diaLargo(iso, zona: zona).lowercased()
        let calendario: Calendar = Formato.calendario(zona)
        let anio: Int = calendario.component(.year, from: d)
        let casiUnAnio: TimeInterval = 330 * 86_400
        let conAnio: Bool = anio < calendario.component(.year, from: ahora) || d.timeIntervalSince(ahora) > casiUnAnio
        return conAnio ? texto + " \(anio)" : texto
    }

    /// «Comprada el jue 18 feb · Tarjeta»; sin pagar es un «Intento del…», no una compra.
    static func subtituloDeDetalle(_ c: Compra, ahora: Date) -> String {
        var partes: [String] = []
        let dia: String = fechaCorta(c.creadaEn, zona: Formato.zona, ahora: ahora)
        if !dia.isEmpty {
            let sinPagar: Bool = c.estado == .porPagar || c.estado == .fallida
            partes.append((sinPagar ? "Intento del " : "Comprada el ") + dia)
        }
        if let metodo = ReglasDeCompra.nombreDelMetodo(c.metodo) { partes.append(metodo) }
        return partes.joined(separator: " · ")
    }

    /// «11», «11 y 12», «3, 4 y 5».
    static func enLista(_ partes: [String]) -> String {
        guard partes.count > 1, let ultima = partes.last else { return partes.first ?? "" }
        return partes.dropLast().joined(separator: ", ") + " y " + ultima
    }

    /// Los lugares juntos por sección y fila: «Platea baja · Fila F · 11 y 12».
    static func lugares(_ asientos: [AsientoDeCompra]) -> [String] {
        var orden: [String] = []
        var primero: [String: AsientoDeCompra] = [:]
        var numeros: [String: [String]] = [:]
        for a in asientos {
            let llave: String = (a.seccion ?? "") + "|" + (a.fila ?? "")
            if primero[llave] == nil {
                orden.append(llave)
                primero[llave] = a
            }
            if let n = a.numero { numeros[llave, default: []].append(n) }
        }
        return orden.compactMap { (llave: String) -> String? in
            var partes: [String] = []
            if let seccion = primero[llave]?.seccion { partes.append(seccion) }
            // Admisión general (fila «GENERAL» y número corrido): no hay fila ni asiento que enseñar.
            if !CompradorBoletosLogica.esFilaDeAdmisionGeneral(primero[llave]?.fila) {
                if let fila = primero[llave]?.fila {
                    partes.append(fila.lowercased().hasPrefix("fila") ? fila : "Fila " + fila)
                }
                let ordenados: [String] = (numeros[llave] ?? []).sorted { (a: String, b: String) -> Bool in
                    a.localizedStandardCompare(b) == .orderedAscending
                }
                if !ordenados.isEmpty { partes.append(enLista(ordenados)) }
            }
            return partes.isEmpty ? nil : partes.joined(separator: " · ")
        }
    }

    /// El recibo con los importes del servidor. El desglose solo se enseña si suma lo cobrado; si no, quedan los lugares y el total.
    static func recibo(_ c: Compra, extra: ExtraDeCompra?, ahora: Date) -> ReciboDeCompra {
        let estado: EstadoDeCompra = c.estadoEn(ahora: ahora)
        let porPagar: Bool = (estado == .porPagar || estado == .fallida) && c.sigueApartada(ahora: ahora)
        let etiqueta: String = estado == .pagada ? "Total pagado" : (porPagar ? "Total a pagar" : "Total")

        let grupos: [String] = lugares(extra?.asientos ?? [])
        let nombre: String
        var detalle: String? = nil
        if grupos.count == 1, c.boletos > 0, let unico = grupos.first {
            nombre = "\(c.boletos) × \(unico)"
        } else {
            nombre = c.boletos > 0 ? Formato.boletos(c.boletos) : "Boletos"
            if !grupos.isEmpty { detalle = grupos.joined(separator: "\n") }
        }

        let cargos: Double = extra?.cargos ?? 0
        let iva: Double = extra?.impuestos ?? 0
        let descuento: Double = extra?.descuento ?? 0
        func cuadra(_ suma: Double) -> Bool { abs(suma - c.total) < 0.02 }

        var lineas: [LineaDeRecibo] = []
        var nota: String? = nil
        let renglonDeCargos: [LineaDeRecibo] = cargos > 0.004 ? [LineaDeRecibo(titulo: "Cargo por servicio", monto: cargos)] : []
        let renglonDeIva: [LineaDeRecibo] = iva > 0.004 ? [LineaDeRecibo(titulo: "IVA", monto: iva)] : []

        if let subtotal = extra?.subtotal, cuadra(subtotal + cargos + iva) {
            lineas = [LineaDeRecibo(titulo: nombre, detalle: detalle, monto: subtotal)] + renglonDeCargos + renglonDeIva
            if descuento > 0.004 { nota = "Ya incluye tu descuento de \(Formato.precio(descuento))." }
        } else if let subtotal = extra?.subtotal, descuento > 0.004, cuadra(subtotal - descuento + cargos + iva) {
            lineas = [
                LineaDeRecibo(titulo: nombre, detalle: detalle, monto: subtotal),
                LineaDeRecibo(titulo: "Descuento", monto: -descuento),
            ] + renglonDeCargos + renglonDeIva
        } else if let subtotal = extra?.subtotal, iva > 0.004, cuadra(subtotal + cargos) {
            lineas = [LineaDeRecibo(titulo: nombre, detalle: detalle, monto: subtotal)] + renglonDeCargos
            nota = "Incluye \(Formato.precio(iva)) de IVA."
        } else {
            lineas = [LineaDeRecibo(titulo: nombre, detalle: detalle)]
        }
        return ReciboDeCompra(lineas: lineas, etiquetaDelTotal: etiqueta, total: c.total, nota: nota)
    }
}

// MARK: Lectura de lo que falta de `GET orders/mine`

enum ExtraDeCompraParser {

    static func extras(_ datos: Data) -> [String: ExtraDeCompra] {
        guard let lista = (try? JSONSerialization.jsonObject(with: datos)) as? [[String: Any]] else { return [:] }
        var salida: [String: ExtraDeCompra] = [:]
        for o in lista {
            guard let folio = texto(o["publicId"]) else { continue }
            salida[folio] = extra(o)
        }
        return salida
    }

    private static func extra(_ o: [String: Any]) -> ExtraDeCompra {
        let evento: [String: Any]? = o["event"] as? [String: Any]
        let partidas: [[String: Any]] = (o["items"] as? [[String: Any]]) ?? []
        var asientos: [AsientoDeCompra] = []
        for partida in partidas {
            let boletos: [[String: Any]] = (partida["tickets"] as? [[String: Any]]) ?? []
            for b in boletos {
                let asiento = AsientoDeCompra(
                    seccion: texto(b["section"]), fila: texto(b["row"]), numero: texto(b["seatNumber"])
                )
                if asiento.seccion != nil || asiento.fila != nil || asiento.numero != nil { asientos.append(asiento) }
            }
        }
        return ExtraDeCompra(
            imagen: texto(evento?["image"]),
            subtotal: numero(o["subtotal"]),
            cargos: numero(o["fees"]),
            impuestos: numero(o["taxAmount"]),
            descuento: numero(o["discountAmount"]),
            asientos: asientos
        )
    }

    private static func texto(_ valor: Any?) -> String? {
        if let s = valor as? String {
            let t: String = s.trimmingCharacters(in: .whitespacesAndNewlines)
            return t.isEmpty ? nil : t
        }
        if let n = valor as? NSNumber { return n.stringValue }
        return nil
    }

    /// Los importes llegan como texto decimal («1250.00») o como número.
    private static func numero(_ valor: Any?) -> Double? {
        if let n = valor as? NSNumber { return n.doubleValue }
        if let s = valor as? String { return Double(s.trimmingCharacters(in: .whitespaces)) }
        return nil
    }
}
