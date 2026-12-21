import SwiftUI

// Promotor v4 · lógica pura. Todo lo que decide la pantalla (saludo, tema, curva de ventas, colores de zona, textos de los estados)
// vive aquí como funciones sin pantalla, para probarlo en `BlackTicketTests/V4PromotorTests.swift`. Solo presentación: nada de esto
// toca el API, el dinero ni los permisos.

// MARK: Tema

/// Con qué tema se ve la app del promotor. Marfil (claro) mientras nadie elija; después, lo que eligió en Perfil → Apariencia
/// (Automática sigue al teléfono). Antes el promotor se quedaba fijo en claro porque la raíz de la app le ponía una piel sin variantes.
enum V4PromotorTema {

    /// El modo que cuenta: el elegido, y Clara si nadie ha elegido.
    static func modo(eligio: Bool, elegido: ModoApariencia) -> ModoApariencia {
        eligio ? elegido : ModoApariencia.claro
    }

    /// ¿Se ve oscuro ahora? `sistemaOscuro` es el modo del teléfono, para Automática.
    static func oscuro(eligio: Bool, elegido: ModoApariencia, sistemaOscuro: Bool) -> Bool {
        modo(eligio: eligio, elegido: elegido).resolverOscuro(sistemaOscuro: sistemaOscuro)
    }

    /// Lo que dice la fila «Apariencia» del Perfil: «Clara», «Oscura» o «Automática».
    static func etiqueta(eligio: Bool, elegido: ModoApariencia) -> String {
        modo(eligio: eligio, elegido: elegido).etiqueta
    }

    /// Las tres opciones de la hoja, con la actual marcada.
    static func opciones(eligio: Bool, elegido: ModoApariencia) -> [OpcionHoja] {
        let actual: ModoApariencia = modo(eligio: eligio, elegido: elegido)
        return ModoApariencia.allCases.map { (m: ModoApariencia) -> OpcionHoja in
            OpcionHoja(clave: m.rawValue, titulo: m.etiqueta, detalle: m.detalle, elegida: m == actual)
        }
    }
}

// MARK: Textos

enum V4PromotorTexto {

    /// «Rodrigo Andrés Pérez» → «Rodrigo». Sin nombre, `nil`.
    static func primerNombre(_ nombre: String?) -> String? {
        let limpio: String = (nombre ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        let palabras: [Substring] = limpio.split(whereSeparator: { (c: Character) -> Bool in c.isWhitespace })
        guard let primera = palabras.first else { return nil }
        return String(primera)
    }

    /// «Hola, Rodrigo»; sin nombre, «Hola».
    static func saludo(nombre: String?) -> String {
        guard let primero = primerNombre(nombre) else { return "Hola" }
        return "Hola, \(primero)"
    }

    /// «Promotor · Escenario Puebla»; sin organización, solo el rol.
    static func subtitulo(rol: String?, organizacion: String?) -> String {
        let cargo: String = nombreDeRol(rol)
        let org: String = (organizacion ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        if org.isEmpty { return cargo }
        if cargo.isEmpty { return org }
        return "\(cargo) · \(org)"
    }

    /// La fecha del selector: «sáb 27 feb, 9:00 p. m. · mañana» y, si el evento ya no está en venta normal, su estado al final.
    static func cuandoDelEvento(_ evento: PromotorEvento, ahora: Date) -> String {
        var texto: String = PromotorSelectorTexto.cuando(evento, ahora: ahora)
        switch evento.estado.uppercased() {
        case "CANCELLED", "RESCHEDULED", "COMPLETED", "DRAFT":
            texto += " · \(evento.etiquetaEstado)"
        default:
            break
        }
        return PromotorTextoLinea.pegarSeparadores(V4Hora.a24(texto))
    }

    /// El botón del archivo de ventas: «Ventas en CSV» y, con el archivo ya preparado, «Descargar de nuevo».
    static func botonCsv(hayArchivo: Bool) -> String {
        hayArchivo ? "Descargar de nuevo" : "Ventas en CSV"
    }

    /// «Ventas de Gala: 535 de 738 boletos vendidos (72 %).» para el mensaje de compartir.
    static func resumenParaCompartir(titulo: String, totales: PromotorTotales) -> String {
        let vendidos: String = "\(Formato.entero(totales.vendidos)) de \(Formato.entero(totales.capacidad)) boletos vendidos"
        return "Ventas de \(titulo): \(vendidos) (\(Formato.pctTexto(totales.porcentajeVendido)))."
    }

    /// Lo que lee VoiceOver de la tarjeta de avance.
    static func descripcionDelAvance(_ totales: PromotorTotales) -> String {
        "Boletos vendidos: \(Formato.entero(totales.vendidos)) de \(Formato.entero(totales.capacidad)), "
            + "\(totales.porcentajeVendido) por ciento. Disponibles: \(Formato.entero(totales.disponibles))."
    }

    /// La explicación honesta de la curva: es lo vendido por día con fecha, acumulado.
    static func leyendaDeLaCurva(dias: Int) -> String {
        dias == 1 ? "1 día con ventas" : "\(Formato.entero(dias)) días con ventas"
    }
}

// MARK: Curva de ventas

/// Un punto de la curva «Ritmo de venta»: lo vendido hasta ese día.
struct V4PromotorPunto: Identifiable, Equatable {
    let id: String
    let fecha: Date
    let acumulado: Double
}

enum V4PromotorCurva {

    /// Los boletos por día (con fecha válida, del más viejo al más nuevo, hasta 60 días) sumados día tras día. Con un solo día se agrega
    /// un cero el día anterior para que haya una línea que subir. Sin días, vacío.
    static func acumulado(dias: [PromotorDia], calendario: Calendar = .current) -> [V4PromotorPunto] {
        let diarios: [PromotorPuntoDia] = PromotorGrafica.puntos(dias: dias, metrica: .boletos, limite: 60, calendario: calendario)
        var suma: Double = 0
        var salida: [V4PromotorPunto] = []
        for punto in diarios {
            suma += punto.valor
            salida.append(V4PromotorPunto(id: punto.id, fecha: punto.fecha, acumulado: suma))
        }
        if salida.count == 1, let unico = salida.first,
           let antes = calendario.date(byAdding: .day, value: -1, to: unico.fecha) {
            salida.insert(V4PromotorPunto(id: "inicio", fecha: antes, acumulado: 0), at: 0)
        }
        return salida
    }

    /// Cuántos días con ventas respaldan la curva (sin contar el cero que se agrega).
    static func diasConVentas(_ puntos: [V4PromotorPunto]) -> Int {
        puntos.filter { (p: V4PromotorPunto) -> Bool in p.id != "inicio" }.count
    }

    /// La curva solo se dibuja con dos puntos o más.
    static func sePuedeDibujar(_ puntos: [V4PromotorPunto]) -> Bool {
        puntos.count >= 2
    }
}

// MARK: Zonas

enum V4PromotorZonas {

    /// El nombre más largo que cabe en la columna del nombre (a 14 pt, ~96 pt). Con uno más largo todas las filas pasan a dos renglones.
    static let maximoNombreEnFila = 12

    /// 0 = la zona más cara; empates por nombre para que el orden no baile entre una carga y otra.
    static func rangos(_ zonas: [PromotorZona]) -> [String: Int] {
        let ordenadas: [PromotorZona] = zonas.sorted { (a: PromotorZona, b: PromotorZona) -> Bool in
            if a.precio != b.precio { return a.precio > b.precio }
            return a.nombre < b.nombre
        }
        var salida: [String: Int] = [:]
        for (lugar, zona) in ordenadas.enumerated() {
            salida[zona.id] = lugar
        }
        return salida
    }

    /// ¿Todos los nombres caben en la fila de un renglón?
    static func nombresCaben(_ zonas: [PromotorZona]) -> Bool {
        zonas.allSatisfy { (z: PromotorZona) -> Bool in z.nombre.count <= maximoNombreEnFila }
    }

    /// Saturación y luminosidad de la zona `rango` entre `total`: de la rampa de `luneta` (la más cara) a `balcón` (la más barata) del tinte
    /// del evento, repartida pareja. Con una sola zona, la de luneta.
    static func tonoDeZona(rango: Int, total: Int, oscuro: Bool) -> (saturacion: Double, luminosidad: Double) {
        let t: Double = total <= 1 ? 0 : Double(min(max(rango, 0), total - 1)) / Double(total - 1)
        func mezcla(_ a: Double, _ b: Double) -> Double { a + (b - a) * t }
        if oscuro {
            return (mezcla(0.86, 0.40), mezcla(0.74, 0.28))
        }
        return (mezcla(0.64, 0.46), mezcla(0.22, 0.80))
    }

    /// Lo que lee VoiceOver de una fila.
    static func descripcion(_ zona: PromotorZona) -> String {
        "\(zona.nombre). \(Formato.entero(zona.vendidos)) de \(Formato.entero(zona.capacidad)) boletos vendidos, "
            + "\(zona.porcentajeVendido) por ciento. Precio \(Formato.pesos(zona.precio)). Ingreso \(Formato.pesos(zona.ingreso))."
    }
}

// MARK: Estados

enum V4PromotorEstadoVista {

    /// El glifo de cada estado de la lista de eventos (todos existen en `IconosV4`).
    static func glifo(_ estado: PromotorEstadoLista) -> String {
        switch estado {
        case .sinSenal: return "wifi-slash"
        case .errorServidor: return "warning"
        case .sinPermiso: return "shield-check"
        case .sinEventos, .cargando, .unEvento, .variosEventos: return "calendar-star"
        }
    }

    /// Los glifos de estado se piden en relleno cuando existe y en regular cuando no.
    static func pesoDelGlifo(_ estado: PromotorEstadoLista) -> V4Peso {
        switch estado {
        case .errorServidor, .sinPermiso: return .relleno
        case .sinSenal: return .regular
        case .sinEventos, .cargando, .unEvento, .variosEventos: return .regular
        }
    }
}

// MARK: Ritmo por hora (real contra esperado)

/// Cómo va hoy contra lo normal de los días anteriores.
enum V4PromotorRitmoEstado: Equatable {
    case adelantado
    case enRitmo
    case atrasado

    var etiqueta: String {
        switch self {
        case .adelantado: return "Adelantado"
        case .enRitmo: return "En ritmo"
        case .atrasado: return "Atrasado"
        }
    }
}

/// Un punto de la curva por hora (`id` = la hora, de 0 a 23).
struct V4PromotorPuntoHora: Identifiable, Equatable {
    let id: Int
    let valor: Double
}

/// La curva «Real» (boletos de hoy, acumulados hora a hora hasta la hora de ahora) contra la «Esperada» (el promedio, hora a hora, de los
/// días anteriores que sí vendieron). Sale de `hourly` del API; sin días anteriores con venta no hay con qué comparar y no se dibuja.
struct V4PromotorRitmoHora: Equatable {
    /// Acumulado de hoy por hora, de la hora 0 a la hora de ahora (`real.count == hora + 1`).
    let real: [Double]
    /// Promedio acumulado por hora de los días anteriores con venta, de la hora 0 a la hora de ahora.
    let esperado: [Double]
    /// Cuántos días anteriores con venta respaldan lo esperado.
    let diasPrevios: Int

    var hora: Int { real.count - 1 }
    var puntosReal: [V4PromotorPuntoHora] { Self.puntos(real) }
    var puntosEsperado: [V4PromotorPuntoHora] { Self.puntos(esperado) }

    private static func puntos(_ valores: [Double]) -> [V4PromotorPuntoHora] {
        valores.enumerated().map { (par: (offset: Int, element: Double)) -> V4PromotorPuntoHora in
            V4PromotorPuntoHora(id: par.offset, valor: par.element)
        }
    }

    /// Lo que lee VoiceOver de la curva.
    var descripcion: String {
        var texto: String = "Boletos de hoy hasta las \(String(format: "%02d", hora)):00: \(Formato.entero(Int(realAhora.rounded()))). "
            + "Esperado a esta hora: \(Formato.entero(Int(esperadoAhora.rounded())))."
        if let estado { texto += " " + estado.etiqueta + "." }
        return texto
    }
    var realAhora: Double { real.last ?? 0 }
    var esperadoAhora: Double { esperado.last ?? 0 }

    /// Arma la comparación. `nil` si no hay `hourly`, si la hora de ahora es la 0 (no alcanza para una línea) o si ningún día anterior vendió.
    static func de(_ porHora: PromotorVentasPorHora?) -> V4PromotorRitmoHora? {
        guard let porHora, porHora.hora >= 1 else { return nil }
        let corte: Int = porHora.hora
        func acumulado(_ filas: [PromotorVentaHora]) -> [Double] {
            var porHoraDelDia: [Double] = Array(repeating: 0, count: corte + 1)
            for fila in filas where fila.hora <= corte {
                porHoraDelDia[fila.hora] += Double(max(0, fila.boletos))
            }
            var suma: Double = 0
            return porHoraDelDia.map { (v: Double) -> Double in
                suma += v
                return suma
            }
        }
        let deHoy: [PromotorVentaHora] = porHora.filas.filter { (f: PromotorVentaHora) -> Bool in f.dia == porHora.hoy }
        var diasAnteriores: [String: [PromotorVentaHora]] = [:]
        for fila in porHora.filas where fila.dia < porHora.hoy {
            diasAnteriores[fila.dia, default: []].append(fila)
        }
        // Un día anterior cuenta si vendió algo (los días sin venta no existen en `rows`, y uno con boletos en cero tampoco cuenta).
        let curvas: [[Double]] = diasAnteriores.values
            .filter { (filas: [PromotorVentaHora]) -> Bool in filas.contains { (f: PromotorVentaHora) -> Bool in f.boletos > 0 } }
            .map { (filas: [PromotorVentaHora]) -> [Double] in acumulado(filas) }
        guard !curvas.isEmpty else { return nil }
        let n: Double = Double(curvas.count)
        let promedio: [Double] = (0...corte).map { (h: Int) -> Double in
            curvas.reduce(0) { (suma: Double, c: [Double]) -> Double in suma + c[h] } / n
        }
        return V4PromotorRitmoHora(real: acumulado(deHoy), esperado: promedio, diasPrevios: curvas.count)
    }

    /// Adelantado con 5 % o más por encima de lo esperado (y al menos un boleto de diferencia), atrasado con 5 % o más por debajo, y en ritmo
    /// entre medio. Sin nada esperado todavía a esta hora no hay veredicto.
    var estado: V4PromotorRitmoEstado? {
        guard esperadoAhora > 0 else { return nil }
        let diferencia: Double = realAhora - esperadoAhora
        if abs(diferencia) < 1 { return .enRitmo }
        let razon: Double = realAhora / esperadoAhora
        if razon >= 1.05 { return .adelantado }
        if razon <= 0.95 { return .atrasado }
        return .enRitmo
    }

    /// «Hasta las 14:00 · promedio de 5 días».
    var leyenda: String {
        let dias: String = diasPrevios == 1 ? "1 día" : "\(diasPrevios) días"
        return "Hasta las \(String(format: "%02d", hora)):00 · promedio de \(dias)"
    }
}
