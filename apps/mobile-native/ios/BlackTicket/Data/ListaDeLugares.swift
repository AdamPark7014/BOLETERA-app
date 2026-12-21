import Foundation

// «Elegir por lista» y «Necesito un lugar accesible» (paridad con la web 401d84d8: el botón abre la lista con el filtro de accesibles
// puesto). Solo lógica: arma, con los estados que ya trajo el API, los asientos LIBRES de cada zona (los accesibles, o todos) para
// escogerlos sin tocar el plano. Nada se inventa: un asiento es accesible solo si el servidor lo marcó `accessible`.

/// Un asiento libre de la lista.
struct LugarDeLista: Identifiable, Equatable {
    let asiento: AsientoElegido
    let accesible: Bool

    var id: String { asiento.id }
}

/// Los asientos libres de una zona.
struct GrupoDeLista: Identifiable, Equatable {
    let ofertaId: String
    let zona: String
    let lugares: [LugarDeLista]
    /// Cuántos más hay que no se enseñan (la lista tiene tope por zona).
    let sinMostrar: Int

    var id: String { ofertaId }
}

enum ListaDeLugares {
    /// Tope de asientos que se enseñan por zona: un recinto grande tiene miles y una lista no es para recorrerlos todos.
    static let topePorZona = 120

    /// Los asientos libres de las zonas con lugares. Con `ofertaId`, solo los de esa zona; con `soloAccesibles`, solo los que el
    /// servidor marca accesibles. El orden es el del plano (fila por fila).
    static func grupos(
        zonas: MapaZonas,
        estados: EstadosAsientos,
        soloAccesibles: Bool,
        ofertaId: String?,
        tope: Int = ListaDeLugares.topePorZona
    ) -> [GrupoDeLista] {
        var grupos: [GrupoDeLista] = []
        for (indice, zona) in zonas.zonas.enumerated() {
            guard zona.elegible, let oferta = zona.oferta, let a = zona.seccion.asientos else { continue }
            if let ofertaId, oferta.id != ofertaId { continue }
            var lugares: [LugarDeLista] = []
            var total = 0
            for i in 0..<a.cantidad {
                guard estados.estado(seccion: indice, indice: i) == .disponible else { continue }
                let accesible: Bool = estados.accesibles.contains(a.ids[i])
                if soloAccesibles && !accesible { continue }
                total += 1
                if lugares.count < tope {
                    let asiento = AsientoElegido(
                        id: a.ids[i], ofertaId: oferta.id, zona: zona.nombre, fila: a.filas[i], numero: a.numeros[i],
                        palco: a.palcos[i], x: a.xs[i], y: a.ys[i]
                    )
                    lugares.append(LugarDeLista(asiento: asiento, accesible: accesible))
                }
            }
            if total > 0 {
                grupos.append(GrupoDeLista(ofertaId: oferta.id, zona: zona.nombre, lugares: lugares, sinMostrar: total - lugares.count))
            }
        }
        return grupos
    }

    /// El texto vacío: con el filtro de accesibles puesto, qué se le dice a la persona.
    static func textoSinLugares(soloAccesibles: Bool, hayAccesiblesMarcados: Bool) -> String {
        if !soloAccesibles { return "No hay lugares libres en esta zona." }
        if hayAccesiblesMarcados { return "Por ahora no hay lugares accesibles libres." }
        return "Este evento no tiene lugares accesibles marcados en el plano."
    }

    /// «3 de 10»: cuántos asientos se llevan y cuántos caben.
    static func resumenDeSeleccion(elegidos: Int, maximo: Int) -> String {
        elegidos == 0 ? "Toca los asientos que quieras" : "\(elegidos) de \(maximo)"
    }
}
