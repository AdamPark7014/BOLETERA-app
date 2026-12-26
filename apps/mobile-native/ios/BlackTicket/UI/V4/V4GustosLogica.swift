import Foundation

// «Mis gustos» y «Para ti», la parte pura (se prueba sin pantalla). Misma que `V4GustosLogica.kt` de Android.
//
// Todo se calcula en el teléfono con lo que la app ya tiene (cartelera, guardados, boletos, a quién sigues y lo que abriste): no se manda
// a nadie qué le gusta a la persona. Cada recomendación dice por qué sale; sin un motivo real no se enseña.

/// De dónde salen las recomendaciones; cada una se apaga por su cuenta.
enum V4FuenteDeGusto: String, Codable, CaseIterable {
    case compras, guardados, siguiendo, vistos
}

/// Una ficha que la persona abrió: de qué era y cuándo.
struct V4Visto: Codable, Equatable {
    let eventoId: String
    let gusto: String
    let cuando: Date
}

/// Lo que la persona eligió. `mas` y `menos` guardan el nombre como se lee («Jazz»).
struct V4Gustos: Codable, Equatable {
    var encendidas = true
    var apagadas: Set<V4FuenteDeGusto> = []
    var mas: [String] = []
    var menos: [String] = []
    var vistos: [V4Visto] = []
    /// Ya se le preguntó «¿Qué te gusta ver?» (contestó o dijo «Ahora no»).
    var preguntado = false

    func usa(_ f: V4FuenteDeGusto) -> Bool { encendidas && !apagadas.contains(f) }
}

/// Un evento que la persona guardó o compró: de él salen «Guardaste…» y «Compraste…».
struct V4Antecedente: Equatable {
    let eventoId: String
    let titulo: String
    let gusto: String?
}

/// Lo que la app ya sabe, listo para calcular.
struct V4SenalesDeGusto {
    var compras: [V4Antecedente] = []
    var guardados: [V4Antecedente] = []
    /// Evento → «Sigues a …».
    var deSeguidos: [String: String] = [:]
}

/// Un motivo real por el que sale un evento, con la clave de su ícono de módulo.
struct V4Razon: Equatable, Identifiable {
    let modulo: String
    let texto: String

    var id: String { modulo + texto }
}

struct V4ParaTi: Identifiable {
    let evento: EventoCatalogo
    let gusto: String
    let razones: [V4Razon]

    var id: String { evento.id }
    /// El motivo que más pesa: va en la tarjeta.
    var porque: String { razones.first?.texto ?? "" }
}

/// Un gusto que hay en la cartelera y el evento que le presta su foto.
struct V4GustoConFoto: Identifiable {
    let nombre: String
    let evento: EventoCatalogo

    var id: String { nombre }
}

enum V4GustosLogica {
    static let maximo = 8
    /// Con menos de dos no hay sección: una sola tarjeta suelta no recomienda nada.
    static let minimo = 2
    /// Del mismo gusto, para que la fila no salga toda igual.
    static let topePorGusto = 3
    private static let topeDeVistos = 60
    private static let noventaDias: TimeInterval = 90 * 24 * 60 * 60

    /// El gusto de un evento: su género si el organizador lo puso; si no, su categoría. «Otros» no es un gusto.
    static func gustoDe(_ e: EventoCatalogo) -> String? {
        let genero: String = (e.genre ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        if let primera = genero.first { return String(primera).uppercased(with: Formato.idioma) + String(genero.dropFirst()) }
        let categoria: String = CategoriaEvento.nombre(e.category)
        return categoria == "Otros" ? nil : categoria
    }

    /// Para comparar sin mayúsculas ni acentos.
    static func clave(_ gusto: String) -> String {
        gusto.trimmingCharacters(in: .whitespacesAndNewlines)
            .folding(options: [.caseInsensitive, .diacriticInsensitive], locale: Formato.idioma)
    }

    /// Los gustos que de verdad hay en la cartelera, del que más eventos tiene al que menos, cada uno con una foto distinta si la hay.
    static func gustosDeLaCartelera(_ eventos: [EventoCatalogo]) -> [V4GustoConFoto] {
        var orden: [String] = []
        var grupos: [String: [EventoCatalogo]] = [:]
        for e in eventos {
            guard let g = gustoDe(e) else { continue }
            let k: String = clave(g)
            if grupos[k] == nil { orden.append(k) }
            grupos[k, default: []].append(e)
        }
        // `sorted` no promete conservar el orden de los empates: se desempata con el orden de la cartelera.
        let claves: [String] = orden.enumerated().sorted { (a, b) -> Bool in
            let na: Int = grupos[a.element]?.count ?? 0
            let nb: Int = grupos[b.element]?.count ?? 0
            return na == nb ? a.offset < b.offset : na > nb
        }.map { $0.element }
        var usadas: Set<String> = []
        var salida: [V4GustoConFoto] = []
        for k in claves {
            let lista: [EventoCatalogo] = grupos[k] ?? []
            let conFoto: [EventoCatalogo] = lista.filter { (e: EventoCatalogo) -> Bool in tieneFoto(e) }
            let nueva: EventoCatalogo? = conFoto.first(where: { (e: EventoCatalogo) -> Bool in !usadas.contains(e.image ?? e.id) })
            guard let foto = nueva ?? conFoto.first, let nombre = lista.first.flatMap({ (e: EventoCatalogo) -> String? in gustoDe(e) }) else { continue }
            usadas.insert(foto.image ?? foto.id)
            salida.append(V4GustoConFoto(nombre: nombre, evento: foto))
        }
        return salida
    }

    private static func tieneFoto(_ e: EventoCatalogo) -> Bool {
        e.artwork != nil || !(e.image ?? "").isEmpty
    }

    /// Pone un gusto en «Más de esto» y lo saca de «Menos de esto».
    static func conMas(_ g: V4Gustos, _ gusto: String) -> V4Gustos {
        var r: V4Gustos = sin(g, gusto)
        r.mas.append(gusto)
        return r
    }

    static func conMenos(_ g: V4Gustos, _ gusto: String) -> V4Gustos {
        var r: V4Gustos = sin(g, gusto)
        r.menos.append(gusto)
        return r
    }

    static func sin(_ g: V4Gustos, _ gusto: String) -> V4Gustos {
        let k: String = clave(gusto)
        var r: V4Gustos = g
        r.mas.removeAll { (x: String) -> Bool in clave(x) == k }
        r.menos.removeAll { (x: String) -> Bool in clave(x) == k }
        return r
    }

    /// Lo elegido en «¿Qué te gusta ver?»: reemplaza a los que estaban en esa pantalla y respeta los demás.
    static func conElegidos(_ g: V4Gustos, ofrecidos: [String], elegidos: Set<String>) -> V4Gustos {
        var r: V4Gustos = g
        r.preguntado = true
        let claves: Set<String> = Set(elegidos.map { (x: String) -> String in clave(x) })
        for o in ofrecidos {
            let elegido: Bool = claves.contains(clave(o))
            let estaba: Bool = r.mas.contains { (x: String) -> Bool in clave(x) == clave(o) }
            if elegido && !estaba { r = conMas(r, o) } else if !elegido && estaba { r = sin(r, o) }
        }
        return r
    }

    /// Anota la ficha que se abrió (una vez por evento). Con la fuente apagada no se anota nada.
    static func conVisto(_ g: V4Gustos, _ e: EventoCatalogo, ahora: Date) -> V4Gustos {
        guard let gusto = gustoDe(e), g.usa(.vistos) else { return g }
        var r: V4Gustos = g
        let otros: [V4Visto] = vigentes(g, ahora: ahora).filter { (v: V4Visto) -> Bool in v.eventoId != e.id }
        r.vistos = Array(([V4Visto(eventoId: e.id, gusto: gusto, cuando: ahora)] + otros).prefix(topeDeVistos))
        return r
    }

    static func vigentes(_ g: V4Gustos, ahora: Date) -> [V4Visto] {
        g.vistos.filter { (v: V4Visto) -> Bool in (0...noventaDias).contains(ahora.timeIntervalSince(v.cuando)) }
    }

    /// Lo que se recomienda, con su motivo. Pesa más lo que la persona dijo (a quién sigue, «Más de esto») que lo que hizo (boletos,
    /// guardados, fichas abiertas). «Menos de esto» manda sobre todo lo demás. No salen los agotados, los que ya pasaron, los que ya
    /// guardó ni los que ya compró.
    static func paraTi(_ eventos: [EventoCatalogo], gustos g: V4Gustos, senales s: V4SenalesDeGusto, ahora: Date) -> [V4ParaTi] {
        guard g.encendidas else { return [] }
        let compras: [V4Antecedente] = g.usa(.compras) ? s.compras : []
        let guardados: [V4Antecedente] = g.usa(.guardados) ? s.guardados : []
        let seguidos: [String: String] = g.usa(.siguiendo) ? s.deSeguidos : [:]
        var vistos: [String: Int] = [:]
        if g.usa(.vistos) {
            for v in vigentes(g, ahora: ahora) { vistos[clave(v.gusto), default: 0] += 1 }
        }
        let mas: Set<String> = Set(g.mas.map { (x: String) -> String in clave(x) })
        let menos: Set<String> = Set(g.menos.map { (x: String) -> String in clave(x) })
        let yaSuyos: Set<String> = Set((s.compras + s.guardados).map { (a: V4Antecedente) -> String in a.eventoId })

        struct Candidato {
            let item: V4ParaTi
            let puntos: Int
            let inicio: Date
            let lugar: Int
        }
        var candidatos: [Candidato] = []
        for (lugar, e) in eventos.enumerated() {
            guard let gusto = gustoDe(e) else { continue }
            let k: String = clave(gusto)
            let inicio: Date = Formato.fecha(e.startsAt) ?? Date.distantFuture
            if menos.contains(k) || yaSuyos.contains(e.id) || inicio < ahora || CarteleraLogica.estaAgotado(e) { continue }
            var puntos = 0
            var razones: [V4Razon] = []
            if let sigue = seguidos[e.id] {
                puntos += 8
                razones.append(V4Razon(modulo: "siguiendo", texto: sigue))
            }
            if mas.contains(k) {
                puntos += 6
                razones.append(V4Razon(modulo: V4Catalogos.categoria(e.category).id, texto: "Te gusta: \(gusto)"))
            }
            if let compra = delGusto(compras, k) {
                puntos += 4
                razones.append(V4Razon(modulo: "compras", texto: "Compraste \(compra.titulo)"))
            }
            if let guardado = delGusto(guardados, k) {
                puntos += 3
                razones.append(V4Razon(modulo: "guardados", texto: "Guardaste \(guardado.titulo)"))
            }
            // Abrir una sola ficha puede ser curiosidad: cuenta desde la segunda.
            let veces: Int = vistos[k] ?? 0
            if veces >= 2 {
                puntos += min(veces, 4) - 1
                razones.append(V4Razon(modulo: "buscar", texto: "Has visto varios: \(gusto)"))
            }
            if razones.isEmpty { continue }
            candidatos.append(Candidato(item: V4ParaTi(evento: e, gusto: gusto, razones: razones), puntos: puntos, inicio: inicio, lugar: lugar))
        }
        candidatos.sort { (a: Candidato, b: Candidato) -> Bool in
            if a.puntos != b.puntos { return a.puntos > b.puntos }
            if a.inicio != b.inicio { return a.inicio < b.inicio }
            return a.lugar < b.lugar
        }
        var cuantos: [String: Int] = [:]
        var elegidos: [V4ParaTi] = []
        for c in candidatos where elegidos.count < maximo {
            let k: String = clave(c.item.gusto)
            let n: Int = cuantos[k] ?? 0
            if n >= topePorGusto { continue }
            cuantos[k] = n + 1
            elegidos.append(c.item)
        }
        return elegidos.count < minimo ? [] : elegidos
    }

    private static func delGusto(_ lista: [V4Antecedente], _ k: String) -> V4Antecedente? {
        lista.first { (a: V4Antecedente) -> Bool in a.gusto.map { (g: String) -> String in clave(g) } == k }
    }

    /// El gusto de cada compra y de cada guardado. La cartera y los guardados no dicen de qué es el evento: se cruza con la cartelera y,
    /// si ya no está ahí, con las fichas que se abrieron.
    static func antecedentes(_ propios: [(id: String, titulo: String)], cartelera: [EventoCatalogo], gustos g: V4Gustos) -> [V4Antecedente] {
        var gustoPorEvento: [String: String] = [:]
        for v in g.vistos { gustoPorEvento[v.eventoId] = v.gusto }
        for e in cartelera { if let gusto = gustoDe(e) { gustoPorEvento[e.id] = gusto } }
        var puestos: Set<String> = []
        var salida: [V4Antecedente] = []
        for p in propios where puestos.insert(p.id).inserted {
            salida.append(V4Antecedente(eventoId: p.id, titulo: p.titulo, gusto: gustoPorEvento[p.id]))
        }
        return salida
    }

    /// ¿Toca preguntar «¿Qué te gusta ver?»? Una sola vez, y solo si hay de dónde elegir.
    static func tocaPreguntar(_ g: V4Gustos, _ eventos: [EventoCatalogo]) -> Bool {
        !g.preguntado && g.mas.isEmpty && gustosDeLaCartelera(eventos).count >= 3
    }

    // MARK: Guardar en el teléfono

    static func aDatos(_ g: V4Gustos) -> Data? { try? JSONEncoder().encode(g) }

    /// Unos datos rotos no tiran la pantalla: queda como recién instalada.
    static func deDatos(_ datos: Data?) -> V4Gustos {
        guard let datos, let g = try? JSONDecoder().decode(V4Gustos.self, from: datos) else { return V4Gustos() }
        return g
    }
}
