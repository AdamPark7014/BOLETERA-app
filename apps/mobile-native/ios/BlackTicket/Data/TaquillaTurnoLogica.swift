import Foundation

// Lógica pura de la ronda 2 de la taquilla: el turno retomado, el momento de cada función, qué entregar
// primero, el desglose del total y el conteo del corte por billetes. Misma regla que Android
// (`TaquillaApi.kt`). Todas las horas son de México aunque el teléfono tenga otra zona.

// MARK: Turno

enum TaquillaTurno {

    /// Un turno con más de 12 h abierto casi seguro se quedó de otro día: se pinta en ámbar.
    static let horasTurnoLargo = 12

    /// ¿La fecha ISO cae en el mismo día de México que `ahora`? Sin fecha legible, sí (no se alarma por nada).
    static func esDeHoy(_ iso: String?, ahora: Date = Date()) -> Bool {
        guard let fecha = Formato.fecha(iso) else { return true }
        return Formato.diaDelCalendarioMx(fecha) == Formato.diaDelCalendarioMx(ahora)
    }

    /// «6:42 p. m.» en hora de México; vacío si no hay fecha. TQ6-08: la misma hora de 12 horas que el Corte, el Perfil y
    /// las ventas recientes (`Formato.hora`); antes el aviso de Vender la escribía en 24 horas.
    static func hora(_ iso: String?) -> String {
        guard Formato.fecha(iso) != nil else { return "" }
        return Formato.hora(iso: iso)
    }

    /// «vie 11 dic 11:22 a. m.»: el día completo, para turnos que no son de hoy.
    static func fechaHora(_ iso: String?) -> String {
        guard Formato.fecha(iso) != nil else { return "" }
        return Formato.fechaHora(iso).replacingOccurrences(of: " · ", with: " ")
    }

    /// «Turno desde las 11:22» si es de hoy; «Turno desde vie 11 dic 11:22» si no; «Turno abierto» sin fecha.
    static func etiqueta(_ iso: String?, ahora: Date = Date()) -> String {
        guard Formato.fecha(iso) != nil else { return "Turno abierto" }
        if esDeHoy(iso, ahora: ahora) { return "Turno desde las \(hora(iso))" }
        return "Turno desde \(fechaHora(iso))"
    }

    /// Más de 12 horas abierto.
    static func demasiadoLargo(_ iso: String?, ahora: Date = Date()) -> Bool {
        guard let fecha = Formato.fecha(iso) else { return false }
        return ahora.timeIntervalSince(fecha) > Double(horasTurnoLargo) * 3600
    }

    /// Aviso de la pantalla Vender cuando el turno no es de hoy o lleva más de 12 h abierto; `nil` si todo normal.
    static func avisoDeTurnoLargo(_ iso: String?, ahora: Date = Date()) -> String? {
        guard Formato.fecha(iso) != nil else { return nil }
        let largo = demasiadoLargo(iso, ahora: ahora)
        if esDeHoy(iso, ahora: ahora) && !largo { return nil }
        // La hora de 12 horas ya termina en punto («11:55 p. m.»): no se pone otro.
        var texto = etiqueta(iso, ahora: ahora)
        if !texto.hasSuffix(".") { texto += "." }
        if largo { texto += " Lleva más de \(horasTurnoLargo) h abierto: ciérralo en Corte." }
        return texto
    }
}

/// Lo que se le dice a la persona cuando el servidor le devolvió un turno que ya estaba abierto.
struct TaquillaRetomado: Equatable, Identifiable {
    let inicio: String?
    let fondo: Double

    var id: String { return "\(inicio ?? "")|\(fondo)" }

    /// «Retomaste el turno de las 11:22» (de hoy) o «Retomaste el turno de vie 11 dic 11:22».
    func titulo(ahora: Date = Date()) -> String {
        guard Formato.fecha(inicio) != nil else { return "Retomaste un turno abierto" }
        let cuando: String
        if TaquillaTurno.esDeHoy(inicio, ahora: ahora) {
            cuando = "las " + TaquillaTurno.hora(inicio)
        } else {
            cuando = TaquillaTurno.fechaHora(inicio)
        }
        return "Retomaste el turno de \(cuando)"
    }

    func demasiadoLargo(ahora: Date = Date()) -> Bool {
        return TaquillaTurno.demasiadoLargo(inicio, ahora: ahora)
    }
}

// MARK: Perfil

enum TaquillaPerfilLogica {

    /// Las cifras del turno para el encabezado del perfil (hasta tres). Sin turno abierto no hay cifras;
    /// con turno y sin corte cargado, solo desde qué hora va.
    static func cifras(resumen: TaquillaResumen?, inicio: String?, hayTurno: Bool) -> [CifraPerfil] {
        if !hayTurno { return [] }
        guard let r = resumen else {
            let hora = TaquillaTurno.hora(inicio)
            if hora.isEmpty { return [] }
            return [CifraPerfil(valor: hora, etiqueta: "Turno desde")]
        }
        return [
            CifraPerfil(valor: Formato.entero(r.transacciones), etiqueta: "Ventas"),
            CifraPerfil(valor: Formato.pesos(r.ventaTotal), etiqueta: "Vendido"),
            CifraPerfil(valor: Formato.pesos(r.efectivoEsperado), etiqueta: "En caja"),
        ]
    }
}

// MARK: Funciones

/// Cuándo es una función respecto a ahora.
enum TaquillaMomento: Equatable {
    case enCurso
    case hoy
    case proxima
    case pasada

    /// «En curso» u «Hoy»; las demás no llevan etiqueta.
    var etiqueta: String? {
        switch self {
        case .enCurso: return "En curso"
        case .hoy: return "Hoy"
        case .proxima, .pasada: return nil
        }
    }

    fileprivate var rango: Int {
        switch self {
        case .enCurso: return 0
        case .hoy: return 1
        case .proxima: return 2
        case .pasada: return 3
        }
    }
}

enum TaquillaFunciones {

    /// Cuánto dura «en curso» una función después de su hora de inicio (un concierto o un partido típico).
    static let horasEnCurso = 6

    /// «En curso» si ya empezó hace menos de 6 h; «Hoy» si es del día de hoy en México; si no, próxima o pasada.
    static func momento(_ inicio: String?, ahora: Date = Date()) -> TaquillaMomento {
        guard let fecha = Formato.fecha(inicio) else { return .proxima }
        let desde = ahora.timeIntervalSince(fecha)
        if desde >= 0 && desde <= Double(horasEnCurso) * 3600 { return .enCurso }
        if TaquillaTurno.esDeHoy(inicio, ahora: ahora) { return .hoy }
        if fecha > ahora { return .proxima }
        return .pasada
    }

    /// En curso primero, luego hoy, luego las próximas por fecha y al final las pasadas.
    static func ordenarParaElegir(_ funciones: [TaquillaFuncion], ahora: Date = Date()) -> [TaquillaFuncion] {
        var indexadas: [(posicion: Int, rango: Int, inicio: Double, funcion: TaquillaFuncion)] = []
        for (posicion, funcion) in funciones.enumerated() {
            let inicio: Double = Formato.fecha(funcion.inicio)?.timeIntervalSince1970 ?? Double.greatestFiniteMagnitude
            let rango: Int = momento(funcion.inicio, ahora: ahora).rango
            indexadas.append((posicion: posicion, rango: rango, inicio: inicio, funcion: funcion))
        }
        indexadas.sort { (a, b) -> Bool in
            if a.rango != b.rango { return a.rango < b.rango }
            if a.inicio != b.inicio { return a.inicio < b.inicio }
            return a.posicion < b.posicion
        }
        return indexadas.map { $0.funcion }
    }

    /// Primero lo que se vende hoy: una función de dentro de tres meses no debe quedar arriba de la de esta noche.
    /// Se descartan las que empezaron hace más de 12 h, salvo que no quede ninguna (misma regla que la taquilla web).
    static func paraHoy(_ todas: [TaquillaFuncion], ahora: Date = Date()) -> [TaquillaFuncion] {
        let limite = ahora.addingTimeInterval(-12 * 3600)
        var vigentes: [TaquillaFuncion] = []
        for funcion in todas {
            let inicio: Date = Formato.fecha(funcion.inicio) ?? Date.distantFuture
            if inicio >= limite { vigentes.append(funcion) }
        }
        return vigentes.isEmpty ? todas : vigentes
    }
}

// MARK: Entregar

enum TaquillaEntregas {

    /// Primero las órdenes sin entregar; entre iguales, el orden que dio el servidor (las más nuevas arriba).
    static func sinEntregarPrimero(_ ordenes: [TaquillaOrden]) -> [TaquillaOrden] {
        var pendientes: [TaquillaOrden] = []
        var entregadas: [TaquillaOrden] = []
        for orden in ordenes {
            if orden.entregada { entregadas.append(orden) } else { pendientes.append(orden) }
        }
        return pendientes + entregadas
    }

    /// Solo las del evento indicado (por título: el API no manda el id del evento en la búsqueda de entregas).
    static func deLaFuncion(_ ordenes: [TaquillaOrden], titulo: String?) -> [TaquillaOrden] {
        guard let titulo, !titulo.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return ordenes }
        let buscado = TaquillaZonas.sinAcentos(titulo)
        var salida: [TaquillaOrden] = []
        for orden in ordenes where TaquillaZonas.sinAcentos(orden.funcion) == buscado {
            salida.append(orden)
        }
        return salida
    }

    /// «2 × Admisión general, Platea 104-C-3»: los iguales juntos.
    static func resumenDeBoletos(_ boletos: [TaquillaBoleto]) -> String {
        if boletos.isEmpty { return "Sin boletos" }
        var orden: [String] = []
        var conteo: [String: Int] = [:]
        for boleto in boletos {
            let lugar: String = boleto.esGeneral ? "Admisión general" : boleto.lugar
            if conteo[lugar] == nil { orden.append(lugar) }
            conteo[lugar, default: 0] += 1
        }
        var partes: [String] = []
        for lugar in orden {
            let n: Int = conteo[lugar] ?? 0
            partes.append(n > 1 ? "\(n) × \(lugar)" : lugar)
        }
        return partes.joined(separator: ", ")
    }
}

// MARK: Desglose del total

enum TaquillaDesglose {

    /// «$780.00 + cargo $120.00 + IVA $82.80». Las partes en cero no se nombran.
    static func texto(subtotal: Double, cargos: Double, impuestos: Double, descuento: Double = 0) -> String {
        var partes: [String] = [Formato.moneda(subtotal)]
        if cargos > 0.004 { partes.append("cargo " + Formato.moneda(cargos)) }
        if impuestos > 0.004 { partes.append("IVA " + Formato.moneda(impuestos)) }
        let base = partes.joined(separator: " + ")
        if descuento > 0.004 { return base + " − descuento " + Formato.moneda(descuento) }
        return base
    }
}

extension TaquillaCotizacion {
    /// De dónde sale el total: «$780.00 + cargo $120.00 + IVA $82.80».
    var desglose: String {
        return TaquillaDesglose.texto(subtotal: subtotal, cargos: cargos, impuestos: impuestos, descuento: descuento)
    }
}

// MARK: Corte por billetes y monedas

enum TaquillaDenominaciones {

    /// Billetes y monedas que se cuentan al cerrar, del más grande al más chico.
    static let todas: [Int] = [1000, 500, 200, 100, 50, 20, 10, 5, 2, 1]

    /// Lo que suman las piezas contadas: `[500: 2, 20: 3]` → 1,060. Las cantidades negativas cuentan cero.
    static func total(_ conteo: [Int: Int]) -> Double {
        var suma = 0
        for (valor, piezas) in conteo { suma += valor * max(0, piezas) }
        return TaquillaDinero.redondear2(Double(suma))
    }

    /// ¿Se contó al menos una pieza?
    static func hayConteo(_ conteo: [Int: Int]) -> Bool {
        for (_, piezas) in conteo where piezas > 0 { return true }
        return false
    }
}

// MARK: Autorizaciones con PIN de gerente

/// Reglas de las hojas que piden el PIN del gerente: cortesía, código de descuento y retiro de efectivo.
/// El PIN solo vive en la memoria de la hoja o de la venta: nunca se guarda en el teléfono.
enum TaquillaAutorizar {

    static let sinPin = "Escribe el PIN del gerente."
    static let sinCodigo = "Escribe el código de descuento."
    static let pinIncorrecto = "PIN de gerente incorrecto."
    static let codigoSinDescuento = "Ese código no da descuento en esta venta."
    static let sinMontoDeRetiro = "Escribe cuánto vas a retirar."

    /// Lo que falta para dar una cortesía; `nil` si ya se puede mandar a verificar.
    static func faltaParaCortesia(pin: String) -> String? {
        if pin.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { return sinPin }
        return nil
    }

    /// Lo que falta para aplicar un código; el código se pide antes que el PIN.
    static func faltaParaCodigo(codigo: String, pin: String) -> String? {
        if codigo.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { return sinCodigo }
        if pin.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { return sinPin }
        return nil
    }

    /// Lo que falta para registrar un retiro: un monto mayor a cero y el PIN (siempre).
    static func faltaParaRetiro(monto: Double?, pin: String) -> String? {
        guard let monto, monto > 0.004 else { return sinMontoDeRetiro }
        if pin.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { return sinPin }
        return nil
    }

    /// El código de un descuento de verdad: si el servidor no descontó nada, el código no vale para esta venta.
    static func codigoDaDescuento(_ cotizacion: TaquillaCotizacion) -> Bool {
        return TaquillaDinero.redondear2(cotizacion.descuento) > 0.004
    }

    /// Mensaje para el cajero según el fallo de PIN del servidor; `nil` si el error no es de PIN.
    static func mensajeDeFallo(_ fallo: TaquillaFalloPin) -> String? {
        switch fallo {
        case .ninguno: return nil
        case .invalido: return pinIncorrecto
        case .noConfigurado: return "La organización no tiene PIN de gerente configurado."
        }
    }

    /// Motivo de una cortesía tal como viaja al servidor: sin espacios sobrantes y «house» si no se escribió.
    static func motivoDeCortesia(_ texto: String) -> String {
        let limpio = texto.trimmingCharacters(in: .whitespacesAndNewlines)
        return limpio.isEmpty ? "house" : limpio
    }
}

// MARK: Cobro mixto

enum TaquillaMixto {

    static let sinEfectivo = "Escribe cuánto paga en efectivo."
    static let todoEfectivo = "Si todo es efectivo, elige Efectivo."

    /// Lo que falta para cobrar una venta mixta; `nil` si el reparto vale (algo en efectivo y algo con tarjeta).
    static func falta(total: Double, efectivoTexto: String) -> String? {
        let efectivo = TaquillaDinero.efectivoDeMixto(total: total, tecleado: efectivoTexto)
        if efectivo <= 0.004 { return sinEfectivo }
        if efectivo >= total - 0.004 { return todoEfectivo }
        return nil
    }

    /// Lo que se paga con tarjeta: el resto.
    static func tarjeta(total: Double, efectivoTexto: String) -> Double {
        let efectivo = TaquillaDinero.efectivoDeMixto(total: total, tecleado: efectivoTexto)
        return TaquillaDinero.redondear2(max(0, total - efectivo))
    }
}

// MARK: Disposición de la pantalla Vender

/// Cuándo la pantalla Vender usa dos paneles (zonas a la izquierda, venta a la derecha) en lugar de una columna.
enum TaquillaDisposicion {

    /// Un teléfono apaisado mide menos de 480 pt de alto.
    static let altoDeTelefonoApaisado: Double = 480

    /// iPad (vertical u horizontal) y teléfono apaisado: dos paneles. Teléfono vertical: una columna con la barra
    /// de cobro anclada abajo.
    static func dosPaneles(ancho: Double, alto: Double) -> Bool {
        if ancho >= 700 { return true }
        return alto < altoDeTelefonoApaisado && ancho >= 560
    }

    /// Ancho del panel de la venta: entre 320 y 400 pt, cerca de un tercio de la pantalla.
    static func anchoDelPanelDeVenta(ancho: Double) -> Double {
        return min(400, max(320, ancho * 0.38))
    }
}

// MARK: Cantidad de boletos

enum TaquillaCantidad {

    /// Tope de boletos por venta.
    static let tope = 99

    /// Cuántos boletos se pueden vender en esta compra: lo que quede libre, hasta 99. Cero si la zona está agotada.
    static func maximo(libres: Int?, agotada: Bool) -> Int {
        if agotada { return 0 }
        if let libres { return max(0, min(libres, tope)) }
        return tope
    }

    /// Lo pedido, entre 1 y el máximo (siempre al menos 1 mientras hay una zona elegida).
    static func acotar(_ pedida: Int, maximo: Int) -> Int {
        return max(1, min(pedida, max(1, maximo)))
    }
}
