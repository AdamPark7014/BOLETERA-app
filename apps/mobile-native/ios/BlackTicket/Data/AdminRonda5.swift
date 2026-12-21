import Foundation

// Ronda 5 (ronda 3 del capataz en iOS) para el Admin. Todo lo de este archivo es lógica pura, sin SwiftUI, para
// probarla sin pantalla (`AdminRonda5Tests`):
//  - datos separados por «·» sin dejar el punto colgado al final ni al inicio de un renglón (ADM-R3-03),
//  - una sola señal de estado por tarjeta (ADM-R3-05),
//  - pestañas reales del detalle del evento y qué pestaña va activa (ADM-R3-01 y ADM-R3-04),
//  - dinero por zona con lo que ya trae el modelo (ADM-R3-04),
//  - chip «Agotado» en la zona que llega al 100 % (ADM-R3-10),
//  - primer evento elegido solo cuando hay dos paneles (ADM-R3-11).

// MARK: Datos separados por «·» sin punto colgado

enum AdminLineaDeDatosLogica {

    /// El separador va con espacios que no se parten: dentro de un renglón nunca se separa de sus vecinos.
    static let separador = "\u{00A0}·\u{00A0}"

    /// Hasta cuántas piezas se prueban todas las formas de partirlas en renglones (con más, solo «todo junto» y «una
    /// por renglón»): 2^(n-1) formas crecen rápido y una línea de datos con más de cinco piezas no es una línea.
    static let maximoDePiezasConTodasLasPartes = 5

    /// Las piezas sin espacios de más y sin vacías.
    static func limpiar(_ piezas: [String]) -> [String] {
        var salida: [String] = []
        for pieza in piezas {
            let limpia = pieza.trimmingCharacters(in: .whitespacesAndNewlines)
            if !limpia.isEmpty { salida.append(limpia) }
        }
        return salida
    }

    /// Une las piezas de UN renglón con el separador.
    static func unir(_ piezas: [String]) -> String {
        piezas.joined(separator: separador)
    }

    /// Las formas de acomodar las piezas en renglones, de la que menos renglones usa a la que más. Cada forma es la
    /// lista de sus renglones, y un renglón solo lleva «·» ENTRE dos piezas: el separador de un corte de renglón
    /// desaparece (ni cuelga al final del renglón de arriba ni abre el de abajo). Con el mismo número de renglones
    /// gana la que deja las últimas piezas solas («en 3 días» baja entero antes que partir la fecha).
    static func opciones(_ piezas: [String]) -> [[String]] {
        let p: [String] = limpiar(piezas)
        if p.isEmpty { return [] }
        if p.count == 1 { return [[p[0]]] }
        if p.count > maximoDePiezasConTodasLasPartes {
            return [[unir(p)], p]
        }
        let cortes: Int = p.count - 1
        var mascaras: [Int] = Array(0..<(1 << cortes))
        mascaras.sort { (a: Int, b: Int) -> Bool in
            if a.nonzeroBitCount != b.nonzeroBitCount { return a.nonzeroBitCount < b.nonzeroBitCount }
            return a > b
        }
        var formas: [[String]] = []
        for mascara in mascaras {
            var renglones: [String] = []
            var actual: [String] = []
            for i in 0..<p.count {
                actual.append(p[i])
                let hayCorte: Bool = i < cortes && ((mascara >> i) & 1) == 1
                if hayCorte || i == p.count - 1 {
                    renglones.append(unir(actual))
                    actual = []
                }
            }
            formas.append(renglones)
        }
        return formas
    }

    /// Las formas que de verdad se dibujan: a lo más cuatro (las tres primeras y la última). La última es siempre «una
    /// pieza por renglón», la única que puede partir una pieza larga por sus espacios.
    static func candidatos(_ piezas: [String]) -> [[String]] {
        let todas: [[String]] = opciones(piezas)
        if todas.count <= 4 { return todas }
        var salida: [[String]] = []
        for i in 0..<3 { salida.append(todas[i]) }
        if let ultima = todas.last { salida.append(ultima) }
        return salida
    }

    /// «sáb 14 dic · 20:00 · en 3 días» como tres piezas: el día, la hora y cuándo es.
    static func piezasDeFechaYCuando(_ iso: String?, ahora: Date = Date()) -> [String] {
        limpiar(AdminFormato.fechaYCuando(iso, ahora: ahora).components(separatedBy: " · "))
    }

    /// «dom 3 ene · 2:00 p. m.» como dos piezas (sin el «cuándo»).
    static func piezasDeFechaYHora(_ iso: String?) -> [String] {
        limpiar(Formato.fechaHora(iso).components(separatedBy: " · "))
    }

    /// Las mismas dos piezas en la hora del recinto del evento y, si no es de Ciudad de México, una tercera: «Hora de Cancún».
    static func piezasDeFechaYHora(_ iso: String?, zonaId: String) -> [String] {
        let piezas: [String] = AdminEvFecha.piezasDeFechaYHora(iso, zonaId: zonaId)
        return piezas.isEmpty ? limpiar(Formato.fechaHora(iso).components(separatedBy: " · ")) : limpiar(piezas)
    }

    /// ¿Algún renglón empieza o termina con el separador? Es lo que ninguna forma debe tener.
    static func tieneSeparadorColgado(_ renglon: String) -> Bool {
        let t: String = renglon.trimmingCharacters(in: .whitespacesAndNewlines)
        return t.hasPrefix("·") || t.hasSuffix("·")
    }
}

// MARK: Una sola señal de estado por tarjeta

enum AdminSenalUnica {

    /// La etiqueta del evento (chip) solo si la tarjeta no repite la misma palabra más abajo con su explicación:
    /// «Adelantado» salía tres veces (chip, ícono con palabra y frase). Con el mismo texto manda el estado del ritmo,
    /// que trae su frase; el chip se queda para lo que el ritmo no dice («Borrador», «Agotado», «Terminado»…).
    static func etiqueta(_ etiqueta: AdminEtiquetaEvento?, estadoDeRitmo: AdminEstadoRitmo?) -> AdminEtiquetaEvento? {
        guard let etiqueta else { return nil }
        guard let estado = estadoDeRitmo else { return etiqueta }
        let mismaPalabra: Bool = estado.texto.compare(
            etiqueta.texto, options: [.caseInsensitive, .diacriticInsensitive]) == .orderedSame
        return mismaPalabra ? nil : etiqueta
    }

    /// El aviso de que no hay con qué comparar sale UNA vez por pantalla: si algún indicador no tiene referencia,
    /// se dice debajo de la rejilla y no dentro de cada tarjeta (salía cinco veces con todo en cero).
    static func hayIndicadoresSinReferencia(_ tendencias: [AdminTendencia]) -> Bool {
        for tendencia in tendencias where tendencia == .sinReferencia { return true }
        return false
    }
}

// MARK: Pestañas del detalle del evento

enum AdminPestanasEvento {

    /// La pestaña que se dibuja: la elegida si todavía existe; si no (se quedó sin zonas, sin días…), la primera.
    static func activa(
        elegida: AdminSeccionEvento, visibles: [AdminSeccionEvento]
    ) -> AdminSeccionEvento {
        if visibles.contains(elegida) { return elegida }
        return visibles.first ?? .resumen
    }

    /// El lugar de la pestaña activa en la lista (para marcarla y para desplazar el selector hasta ella).
    static func indice(de activa: AdminSeccionEvento, en visibles: [AdminSeccionEvento]) -> Int {
        visibles.firstIndex(of: activa) ?? 0
    }
}

// MARK: Dinero por zona (lo que ya trae el modelo)

struct AdminFilaDineroZona: Equatable, Identifiable {
    let id: String
    let nombre: String
    let boletos: Int
    let ingreso: Double
    /// Qué parte (0 a 1) de lo que dejaron todas las zonas puso esta.
    let fraccion: Double
}

enum AdminDineroPorZona {

    /// Lo que dejó cada zona, de mayor a menor. Las zonas en cero no dicen nada y se callan; dos zonas con el mismo
    /// importe quedan por nombre para que el orden no cambie entre lecturas.
    static func filas(_ zonas: [PromotorZona]) -> [AdminFilaDineroZona] {
        var total: Double = 0
        for zona in zonas where zona.ingreso > 0.004 { total += zona.ingreso }
        var filas: [AdminFilaDineroZona] = []
        for zona in zonas where zona.ingreso > 0.004 {
            filas.append(AdminFilaDineroZona(
                id: zona.id, nombre: zona.nombre, boletos: zona.vendidos, ingreso: zona.ingreso,
                fraccion: total > 0 ? min(1, max(0, zona.ingreso / total)) : 0))
        }
        filas.sort { (a: AdminFilaDineroZona, b: AdminFilaDineroZona) -> Bool in
            if abs(a.ingreso - b.ingreso) >= 0.005 { return a.ingreso > b.ingreso }
            return a.nombre < b.nombre
        }
        return filas
    }
}

// MARK: Ventas por día en una gráfica

enum AdminVentasPorDia {

    /// Desde cuántos días con venta vale la pena dibujar la gráfica: con uno solo no hay línea que ver.
    static let minimoParaGrafica = 2

    /// Los puntos de la gráfica: lo que dejó cada día, del más viejo al más nuevo, con a lo más `maximo` días (los más
    /// recientes). Un día sin venta no entra: ya se calla en la lista.
    static func puntos(_ dias: [PromotorDia], maximo: Int = 14) -> [AdminPuntoGrafica] {
        var conVenta: [PromotorDia] = []
        for dia in dias where dia.boletos > 0 || dia.ingreso > 0 { conVenta.append(dia) }
        let recientes: [PromotorDia] = Array(conVenta.suffix(max(1, maximo)))
        var puntos: [AdminPuntoGrafica] = []
        for (indice, dia) in recientes.enumerated() {
            puntos.append(AdminPuntoGrafica(
                id: indice,
                etiqueta: PromotorFechas.etiquetaDia(dia.dia),
                valor: dia.ingreso,
                esUltimo: indice == recientes.count - 1))
        }
        return puntos
    }

    static func hayGrafica(_ puntos: [AdminPuntoGrafica]) -> Bool {
        puntos.count >= minimoParaGrafica
    }

    /// ADM-R4-03: la gráfica del detalle del evento se rotula (fecha bajo cada barra y valor encima), así que lleva a lo más
    /// los últimos 7 días con venta: con más, las fechas se pisarían. El resto está en la lista de abajo.
    static let maximoRotulado = 7

    /// El valor encima de la barra, en pocas letras: «$4,000» y, desde 100 mil, «$250 mil».
    static func valorCorto(_ valor: Double) -> String {
        if valor >= 100_000 { return "$" + Formato.entero(Int((valor / 1000).rounded())) + " mil" }
        return Formato.pesos(valor)
    }
}

// MARK: Zona agotada

enum AdminZonaAgotada {

    /// La zona vendió todo lo que tenía a la venta: el chip «Agotado» que el evento ya tiene en Hoy.
    static func esAgotada(_ zona: PromotorZona) -> Bool {
        zona.capacidad > 0 && zona.vendidos >= zona.capacidad
    }

    static let etiqueta = "Agotado"
}

// MARK: Primer evento elegido

enum AdminSeleccionInicial {

    /// Con dos paneles (iPad) el de la derecha no se queda en «Elige un evento»: se elige el primero de la lista. Si ya
    /// hay uno elegido y sigue en la lista, no se toca. `nil` = no hay nada que cambiar.
    static func idPorElegir(elegido: String?, visibles: [String], dosPaneles: Bool) -> String? {
        guard dosPaneles, let primero = visibles.first else { return nil }
        if let elegido, visibles.contains(elegido) { return nil }
        return primero
    }
}
