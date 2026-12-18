import Foundation

// Lógica pura de las pantallas de búsqueda y de pago. Sin red ni SwiftUI para poder probarla sola.

// MARK: Búsqueda

enum BuscarLogica {

    /// Pausa tras la última tecla antes de preguntar al servidor.
    static let esperaMs: UInt64 = 400

    /// Categorías que se ofrecen como atajo cuando el buscador está vacío.
    static let categoriasSugeridas: [String] = [
        "MUSIC", "SPORTS", "THEATER", "COMEDY", "FESTIVAL", "FAMILY", "CONFERENCE", "ARTS",
    ]

    /// Búsquedas que se ofrecen cuando el buscador está vacío: palabras que de verdad aparecen en título, recinto,
    /// ciudad o género de los eventos.
    static let populares: [String] = ["Rock", "Pop", "Reggaetón", "Stand up", "Fútbol", "Teatro"]

    static func consultaLimpia(_ texto: String) -> String {
        texto.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    /// Hay algo que buscar: texto escrito o una categoría elegida.
    static func hayBusqueda(texto: String, categoria: String?) -> Bool {
        !consultaLimpia(texto).isEmpty || !(categoria ?? "").isEmpty
    }

    /// «1 resultado», «12 resultados».
    static func textoResultados(_ cantidad: Int) -> String {
        cantidad == 1 ? "1 resultado" : "\(cantidad) resultados"
    }

    /// Lo que se buscó, para el encabezado de los resultados.
    static func tituloResultados(texto: String, categoria: String?) -> String {
        let limpio = consultaLimpia(texto)
        if !limpio.isEmpty { return "«\(limpio)»" }
        if let categoria, !categoria.isEmpty { return CategoriaEvento.nombre(categoria) }
        return ""
    }

    /// Cuando no hay nada exacto pero sí parecidos: no se dice «No encontramos» y luego se enseña algo.
    static func mensajeSoloParecidos(texto: String) -> String {
        let limpio = consultaLimpia(texto)
        return limpio.isEmpty ? "Sin coincidencias exactas" : "Sin coincidencias exactas para «\(limpio)»"
    }

    static func mensajeSinResultados(texto: String, categoria: String?) -> String {
        let limpio = consultaLimpia(texto)
        if !limpio.isEmpty { return "No encontramos «\(limpio)»" }
        if let categoria, !categoria.isEmpty { return "Sin eventos de \(CategoriaEvento.nombre(categoria).lowercased())" }
        return "Sin resultados"
    }
}

// MARK: Pago

enum CheckoutLogica {

    /// Pausa antes de cotizar otra vez cuando cambia la elección de tipos.
    static let esperaCotizacionMs: UInt64 = 250
    /// Veces que se revisa el estado de la orden tras volver del banco.
    static let intentosVerificacion = 5
    /// Segundos entre una revisión y la siguiente.
    static let pausaVerificacionSegundos: UInt64 = 2

    /// «Tienes 2 boletos. Los que no marques son generales.»
    static func avisoCantidad(_ cantidad: Int) -> String {
        if cantidad == 1 { return "Tienes 1 boleto. Si no marcas descuento, es general." }
        return "Tienes \(cantidad) boletos. Los que no marques son generales."
    }

    /// «2 × Niño · $630 c/u».
    static func lineaPartida(_ partida: PartidaCotizacion) -> String {
        let tipo = partida.buyerTypeName ?? "Tipo"
        return "\(partida.quantity) × \(tipo) · \(Formato.precio(partida.unitTotal)) c/u"
    }

    /// Identifica una elección de tipos; si cambia, hay que cotizar de nuevo.
    static func claveSeleccion(_ seleccion: [String: Int]) -> String {
        var partes: [String] = []
        for llave in seleccion.keys.sorted() {
            let cantidad = seleccion[llave] ?? 0
            if cantidad > 0 { partes.append("\(llave):\(cantidad)") }
        }
        return partes.joined(separator: ",")
    }

    /// Por qué no se puede pagar todavía (en orden de importancia).
    enum Bloqueo: Equatable {
        case ninguno
        case vencido
        case sinTotal
        case tipos(String)
        case datos
        case procesando
    }

    static func bloqueo(
        vencido: Bool,
        hayTotal: Bool,
        avisoTipos: String?,
        datosCompletos: Bool,
        procesando: Bool
    ) -> Bloqueo {
        if vencido { return .vencido }
        if procesando { return .procesando }
        if let avisoTipos, !avisoTipos.isEmpty { return .tipos(avisoTipos) }
        if !datosCompletos { return .datos }
        if !hayTotal { return .sinTotal }
        return .ninguno
    }

    /// Texto bajo el botón de pagar cuando está apagado; `nil` si no hace falta explicar nada.
    static func textoBloqueo(_ bloqueo: Bloqueo) -> String? {
        switch bloqueo {
        case .ninguno, .procesando: return nil
        case .vencido: return "El apartado venció. Vuelve al evento para elegir otra vez."
        case .sinTotal: return "Calculando el total…"
        case .tipos(let aviso): return aviso
        case .datos: return "Escribe tu nombre y un correo válido para continuar."
        }
    }

    /// Texto del botón principal según lo que pasa.
    static func textoBoton(bloqueo: Bloqueo, metodo: String, total: Double?) -> String {
        switch bloqueo {
        case .procesando: return "Procesando…"
        case .vencido: return "El apartado venció"
        case .sinTotal: return "Calculando el total…"
        default: return CompraMetodos.textoBoton(metodo: metodo, total: total)
        }
    }

    /// «3 meses», «12 meses» o «De contado».
    static func textoPlan(_ meses: Int) -> String {
        meses <= 1 ? "De contado" : "\(meses) meses"
    }

    /// Reparte los textos de una referencia de pago para pintarlos cada uno con su «Copiar».
    static func camposReferencia(_ accion: AccionDePago?) -> [CampoReferencia] {
        guard let accion else { return [] }
        var campos: [CampoReferencia] = []
        if let referencia = accion.reference, !referencia.isEmpty {
            campos.append(CampoReferencia(titulo: "Referencia de pago", valor: referencia))
        }
        if let clabe = accion.clabe, !clabe.isEmpty {
            campos.append(CampoReferencia(titulo: "CLABE", valor: clabe))
        }
        if let concepto = accion.concept, !concepto.isEmpty {
            campos.append(CampoReferencia(titulo: "Concepto", valor: concepto))
        }
        return campos
    }
}

/// Un dato de la referencia de pago (referencia, CLABE o concepto) con su texto.
struct CampoReferencia: Identifiable, Hashable {
    let titulo: String
    let valor: String
    var id: String { titulo }
}
