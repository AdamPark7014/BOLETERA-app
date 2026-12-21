import Foundation

// Lógica pura de la ronda 5 de la taquilla (capataz de diseño, 14-12-2026): el acomodo de las hojas de dinero con su
// teclado completo (TQ3-02), la base única del cierre de caja (TQ3-03), el siguiente paso tras el cobro (TQ3-05), el
// «Cambio» y los textos sin separadores colgados (TQ3-10, TQ3-11). Sin SwiftUI ni red: se prueba sin pantalla
// (`TaquillaRonda5Tests.swift`).

// MARK: Acomodo de las hojas de dinero (TQ3-02)

/// Cómo se reparte una hoja de dinero (Otro monto, Cobro mixto, Retirar efectivo, Cerrar caja): arriba lo que se
/// escribe, en medio el teclado COMPLETO y, si lo hay, debajo los campos (PIN, nota). El botón de abajo es un inset real
/// de la hoja: la altura que se reparte aquí ya NO lo incluye.
///
/// Tres acomodos:
/// - `columna`: de pie. El teclado se estira de 56 a 96 pt con el alto que sobra; no hace falta desplazar.
/// - `dosPaneles`: acostado o ventana ancha. A la izquierda lo que se escribe y los campos; a la derecha el teclado.
/// - `desplazable`: no caben ni las 4 filas mínimas. La hoja se desplaza (con la barra de desplazamiento a la vista), el
///   teclado va justo debajo del importe y los campos quedan debajo; la barra de abajo nunca los tapa.
enum TaquillaMedidaHoja {

    /// Margen de la hoja y separación entre bloques: los mismos que usa «Abrir caja».
    static let margen: Double = 16
    static let separacion: Double = 10
    /// Con menos alto que este (sin la barra de abajo) el encabezado se escribe en su versión compacta.
    static let altoCompacto: Double = 700

    enum Acomodo: Equatable {
        case columna(tecla: Double)
        case dosPaneles(tecla: Double)
        case desplazable

        /// ¿Se ve el teclado completo sin desplazar?
        var tecladoCompleto: Bool {
            switch self {
            case .columna, .dosPaneles: return true
            case .desplazable: return false
            }
        }

        /// Alto de cada tecla: el calculado, o el mínimo cuando la hoja se desplaza.
        var tecla: Double {
            switch self {
            case .columna(let alto): return alto
            case .dosPaneles(let alto): return alto
            case .desplazable: return Double(ReglasTeclado.teclaMin)
            }
        }

        /// ¿Va el encabezado a la izquierda y el teclado a la derecha?
        var enPaneles: Bool {
            switch self {
            case .dosPaneles: return true
            case .columna, .desplazable: return false
            }
        }
    }

    /// Teléfono acostado (poca altura) o cuerpo bajo: el encabezado se compacta.
    static func encabezadoCompacto(alto: Double, apaisado: Bool) -> Bool {
        return apaisado || alto < altoCompacto
    }

    /// Alto que queda para el teclado en una columna: lo que hay menos márgenes, lo que mide el encabezado, lo que miden
    /// los campos y los huecos entre bloques.
    static func altoLibreParaTeclado(alto: Double, altoEncabezado: Double, altoCampos: Double) -> Double {
        let huecos: Double = altoCampos > 0.5 ? 2 : 1
        return alto - 2 * margen - altoEncabezado - altoCampos - huecos * separacion
    }

    /// El acomodo para el cuerpo de la hoja (el espacio que deja la barra de abajo).
    /// - `altoEncabezado` y `altoCampos`: lo medido; con 0 todavía no se midió y no se adivina (teclas mínimas).
    /// - `tecladoVisible`: `false` cuando en lugar del teclado va otra cosa (el conteo por billetes): siempre se desplaza.
    static func acomodo(
        ancho: Double,
        alto: Double,
        altoEncabezado: Double,
        altoCampos: Double,
        tecladoVisible: Bool = true
    ) -> Acomodo {
        if Adaptable.dosPaneles(ancho: CGFloat(ancho), alto: CGFloat(alto)) {
            let libre: Double = alto - 2 * margen
            if ReglasTeclado.cabe(alto: CGFloat(libre)) {
                return .dosPaneles(tecla: Double(ReglasTeclado.alturaDeTecla(alto: CGFloat(libre))))
            }
            return .desplazable
        }
        if !tecladoVisible { return .desplazable }
        if altoEncabezado <= 0.5 { return .columna(tecla: Double(ReglasTeclado.teclaMin)) }
        let libre: Double = altoLibreParaTeclado(alto: alto, altoEncabezado: altoEncabezado, altoCampos: altoCampos)
        if ReglasTeclado.cabe(alto: CGFloat(libre)) {
            return .columna(tecla: Double(ReglasTeclado.alturaDeTecla(alto: CGFloat(libre))))
        }
        return .desplazable
    }
}

// MARK: Cierre de caja: una sola fuente para «Debe haber» (TQ3-03)

/// Lo que la hoja de «Cerrar caja» necesita saber del servidor: cuánto efectivo debe haber y desde qué diferencia se pide
/// el PIN del gerente. Sale del MISMO resumen que dibuja Corte («Efectivo que debe haber en caja») y viaja con la hoja
/// (`sheet(item:)`): la hoja no lee un valor aparte que pueda estar sin cargar («Debe haber $0.00» en iPad).
struct TaquillaBaseCierre: Equatable, Identifiable {
    let esperado: Double
    let umbral: Double

    var id: String { return "cierre-de-caja" }

    init(esperado: Double, umbral: Double) {
        self.esperado = esperado
        self.umbral = umbral
    }

    init(resumen: TaquillaResumen) {
        self.esperado = resumen.efectivoEsperado
        self.umbral = resumen.umbralPin
    }
}

// MARK: Después del cobro: entregar los boletos (TQ3-05)

extension TaquillaEntregas {

    /// La orden recién cobrada, lista para confirmar su entrega sin ir a buscarla. El cobro solo devuelve el folio y la
    /// cantidad: los lugares no vienen, así que se usan boletos «de relleno» (la confirmación solo cuenta cuántos son).
    /// `nil` si el servidor no devolvió el id de la orden (sin él no hay a quién entregar).
    static func ordenDeCobro(cobro: TaquillaCobro, funcion: String, comprador: String, cantidad: Int) -> TaquillaOrden? {
        if cobro.orderId.isEmpty { return nil }
        let nombre: String = comprador.trimmingCharacters(in: .whitespacesAndNewlines)
        let cuantos: Int = cobro.boletos > 0 ? cobro.boletos : max(cantidad, 0)
        var boletos: [TaquillaBoleto] = []
        var i = 0
        while i < cuantos {
            boletos.append(TaquillaBoleto(codigo: "", estado: "ACTIVE", lugar: "GA"))
            i += 1
        }
        return TaquillaOrden(
            id: cobro.orderId,
            folio: cobro.folio,
            comprador: nombre.isEmpty ? "Venta de taquilla" : nombre,
            correo: nil,
            total: cobro.total,
            funcion: funcion,
            inicioFuncion: nil,
            canal: "TAQUILLA",
            entregadaEn: nil,
            entregadaPor: nil,
            boletos: boletos
        )
    }

    /// El lugar de un boleto como se lee en voz alta: «Platea-A-1» → «Platea · fila A · asiento 1»; «GA» → «Admisión
    /// general». Sin el código interno del boleto (TQ3-08). Si el texto no trae las tres partes, se deja tal cual.
    /// La fila «GENERAL» («General-GENERAL-6») no es una fila de verdad: también es admisión general.
    static func lugarLegible(_ lugar: String) -> String {
        let limpio: String = lugar.trimmingCharacters(in: .whitespacesAndNewlines)
        if limpio.isEmpty || limpio.uppercased() == "GA" { return "Admisión general" }
        let partes: [String] = limpio.split(separator: "-", omittingEmptySubsequences: true).map { (s: Substring) -> String in
            return String(s)
        }
        guard partes.count == 3 else { return limpio }
        let seccion: String = partes[0]
        let fila: String = partes[1]
        let asiento: String = partes[2]
        if CompradorBoletosLogica.esFilaDeAdmisionGeneral(fila) {
            if let zona = CompradorBoletosLogica.zonaConNombre(seccion) { return zona + " · Admisión general" }
            return "Admisión general"
        }
        if fila.lowercased() == seccion.lowercased() {
            return seccion + " · lugar " + asiento
        }
        return seccion + " · fila " + fila + " · asiento " + asiento
    }
}

// MARK: Textos

extension TaquillaTextos {

    /// Une las partes con « · » sin dejar el separador al principio ni al final: las partes vacías no cuentan.
    static func unir(_ partes: [String]) -> String {
        var limpias: [String] = []
        for parte in partes {
            let t: String = parte.trimmingCharacters(in: .whitespacesAndNewlines)
            if !t.isEmpty { limpias.append(t) }
        }
        return limpias.joined(separator: " · ")
    }

    /// Las partes de un texto unido con « · » (lo contrario de `unir`), sin vacías.
    static func partes(de texto: String) -> [String] {
        var salida: [String] = []
        for pedazo in texto.components(separatedBy: "·") {
            let t: String = pedazo.trimmingCharacters(in: .whitespacesAndNewlines)
            if !t.isEmpty { salida.append(t) }
        }
        return salida
    }

    /// «Cambio: $20.00» cuando el pago fue en efectivo (también «Cambio: $0.00»: así se sabe que no hay nada que devolver);
    /// `nil` con tarjeta, mixto o cortesía.
    static func lineaDeCambio(metodo: TaquillaMetodoPago, cambio: Double?) -> String? {
        guard metodo == .efectivo, let cambio else { return nil }
        return "Cambio: " + Formato.moneda(TaquillaDinero.redondear2(max(0, cambio)))
    }

    /// Lo que dice la hoja de un turno retomado sobre su caja: con el resumen ya cargado, cuánto efectivo debe haber (no el
    /// fondo, que suele ser $0.00 y no dice nada); sin él, el fondo con el que empezó.
    static func cajaRetomada(fondo: Double, efectivoEsperado: Double?) -> String {
        if let esperado = efectivoEsperado {
            return "Ya tenías una caja abierta: debe haber " + Formato.moneda(esperado)
                + " en efectivo (fondo " + Formato.moneda(fondo) + "). Lo que vendas se suma a ese corte."
        }
        return "Ya tenías una caja abierta con " + Formato.moneda(fondo) + " de fondo. Lo que vendas se suma a ese corte."
    }

    // MARK: Entregar tras el cobro

    static let entregarBoletos = "Entregar boletos"
    static let nuevaVenta = "Nueva venta"
    static let boletosEntregados = "Boletos entregados"
}
