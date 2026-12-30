import Foundation

// «Crear evento» en un recinto con plano: un precio por cada zona del plano, como en el panel web y en Android (`PreciosPorZona.kt`).
// Las zonas no se escriben, salen de `GET venues/:id/layout?view=summary`; lo que la persona pone es el precio, y ese es el que se
// vende al publicar.

/// Una sección del plano con sus lugares. `slug` vacío: un servidor anterior que todavía no lo manda (se empareja por nombre).
struct AdminEvSeccionDelPlano: Equatable {
    let slug: String
    let nombre: String
    let lugares: Int
}

struct AdminEvPlano: Equatable {
    let recintoId: String
    let secciones: [AdminEvSeccionDelPlano]

    static func desde(_ datos: Data, recintoId: String) -> AdminEvPlano {
        let o: [String: Any]? = AdminEvJSON.objeto(datos)
        let layout: [String: Any]? = AdminEvJSON.objeto(o, "layout") ?? o
        let lista: [[String: Any]] = AdminEvJSON.lista(AdminEvJSON.objeto(layout, "summary"), "sections")
        let secciones: [AdminEvSeccionDelPlano] = lista.compactMap { (s: [String: Any]) -> AdminEvSeccionDelPlano? in
            let nombre: String = AdminEvJSON.texto(s, "name")
            if nombre.isEmpty { return nil }
            return AdminEvSeccionDelPlano(
                slug: AdminEvJSON.texto(s, "slug"), nombre: nombre, lugares: AdminEvJSON.entero(s, "capacity") ?? 0)
        }
        return AdminEvPlano(recintoId: recintoId, secciones: secciones)
    }
}

/// Cómo va la lectura del plano del recinto elegido.
enum AdminEvLecturaDelPlano: Equatable {
    case sinPlano
    case leyendo
    case fallo(String)
    case listo
}

/// Un campo de precio: una zona, o varias secciones de la misma familia que se cobran igual. `indices` son sus lugares en `zonas`.
struct AdminEvGrupoDePrecio: Equatable, Identifiable {
    let etiqueta: String
    let indices: [Int]
    let lugares: Int
    let precio: Double

    var id: String { "\(indices.first ?? 0)-\(indices.count)" }
}

extension AdminEvBorrador {
    /// ¿Las zonas del borrador salieron del plano? Entonces solo se les pone precio.
    var preciosPorPlano: Bool {
        !zonas.isEmpty && zonas.allSatisfy { (z: AdminEvZonaBorrador) -> Bool in z.seccion != nil }
    }
}

enum AdminEvPreciosPorZona {
    private static func llano(_ texto: String) -> String {
        texto.folding(options: [.diacriticInsensitive, .caseInsensitive], locale: Locale(identifier: "es_MX"))
            .components(separatedBy: CharacterSet.alphanumerics.inverted)
            .filter { (p: String) -> Bool in !p.isEmpty }
            .joined(separator: " ")
    }

    /// «Gradería 1er nivel · 104» → «Gradería 1er nivel».
    private static func familia(_ nombre: String) -> String {
        nombre.components(separatedBy: " · ").first ?? nombre
    }

    /// Pone en el borrador las zonas del plano y conserva los precios que ya había: por sección, por nombre («VIP») o, si solo había un
    /// precio general, ese para todas. Un precio del cartel que no es de ninguna zona no se tira: queda escrito en la nota.
    /// Una gira que ya trae funciones en otros recintos se queda con sus zonas escritas: cada recinto tiene las suyas.
    static func conZonasDelPlano(_ b: AdminEvBorrador, _ plano: AdminEvPlano?) -> AdminEvBorrador {
        var secciones: [AdminEvSeccionDelPlano] = []
        if let plano, plano.recintoId == b.recintoId { secciones = plano.secciones }
        let lugares: Int = secciones.reduce(0) { (n: Int, s: AdminEvSeccionDelPlano) -> Int in n + s.lugares }
        let veniaDelPlano: Bool = b.preciosPorPlano
        var nuevo: AdminEvBorrador = b
        if lugares <= 0 {
            if !veniaDelPlano { return b }
            nuevo.zonas = [AdminEvZonaBorrador(nombre: "General", precio: 0, cupo: nil)]
            return nuevo
        }
        let otroRecinto: Bool = b.funciones.contains { (f: AdminEvFuncionBorrador) -> Bool in
            !f.recintoId.isEmpty && f.recintoId != b.recintoId
        }
        if !veniaDelPlano && otroRecinto { return b }

        let conPrecio: [AdminEvZonaBorrador] = b.zonas.filter { (z: AdminEvZonaBorrador) -> Bool in z.precio > 0 }
        var usadas: Set<UUID> = []
        var zonas: [AdminEvZonaBorrador] = secciones.map { (s: AdminEvSeccionDelPlano) -> AdminEvZonaBorrador in
            let nombre: String = llano(s.nombre)
            let deLaFamilia: String = llano(familia(s.nombre))
            let hallada: AdminEvZonaBorrador? = conPrecio.first(where: { (z: AdminEvZonaBorrador) -> Bool in
                !s.slug.isEmpty && z.seccion == s.slug
            }) ?? conPrecio.first(where: { (z: AdminEvZonaBorrador) -> Bool in
                llano(z.nombre) == nombre
            }) ?? conPrecio.first(where: { (z: AdminEvZonaBorrador) -> Bool in
                !veniaDelPlano && llano(z.nombre) == deLaFamilia
            })
            if let hallada { usadas.insert(hallada.id) }
            return AdminEvZonaBorrador(
                nombre: s.nombre, precio: hallada?.precio ?? 0, cupo: s.lugares > 0 ? s.lugares : nil, seccion: s.slug)
        }
        if !veniaDelPlano {
            let sueltas: [AdminEvZonaBorrador] = conPrecio.filter { (z: AdminEvZonaBorrador) -> Bool in !usadas.contains(z.id) }
            if usadas.isEmpty && sueltas.count == 1 {
                for i in zonas.indices { zonas[i].precio = sueltas[0].precio }
            } else if !sueltas.isEmpty {
                let nombres: [String] = sueltas.map { (z: AdminEvZonaBorrador) -> String in "\(z.nombre) \(Formato.pesos(z.precio))" }
                let leidas: String = "No son zonas de este recinto: " + nombres.joined(separator: ", ") + "."
                nuevo.notaDePrecios = b.notaDePrecios.isEmpty ? leidas : b.notaDePrecios + "\n" + leidas
            }
        }
        if zonas == b.zonas { return b }
        nuevo.zonas = zonas
        return nuevo
    }

    /// Un solo campo por familia («Gradería · 104», «Gradería · 105»…), salvo que se pidan separadas o ya lleven precios distintos.
    static func grupos(_ zonas: [AdminEvZonaBorrador], separadas: Bool) -> [AdminEvGrupoDePrecio] {
        var orden: [String] = []
        var porFamilia: [String: [Int]] = [:]
        for (i, z) in zonas.enumerated() {
            let clave: String = familia(z.nombre)
            if porFamilia[clave] == nil { orden.append(clave) }
            porFamilia[clave, default: []].append(i)
        }
        let familias: [[Int]] = orden.compactMap { (clave: String) -> [Int]? in porFamilia[clave] }
        let conDistintos: Bool = familias.contains { (g: [Int]) -> Bool in
            Set(g.map { (i: Int) -> Double in zonas[i].precio }).count > 1
        }
        let partes: [[Int]] = separadas || conDistintos ? zonas.indices.map { (i: Int) -> [Int] in [i] } : familias
        return partes.map { (g: [Int]) -> AdminEvGrupoDePrecio in
            let primera: AdminEvZonaBorrador = zonas[g[0]]
            return AdminEvGrupoDePrecio(
                etiqueta: g.count == 1 ? primera.nombre : "\(familia(primera.nombre)) (\(g.count) secciones)",
                indices: g,
                lugares: g.reduce(0) { (n: Int, i: Int) -> Int in n + (zonas[i].cupo ?? 0) },
                precio: primera.precio)
        }
    }

    static func sePuedenSeparar(_ zonas: [AdminEvZonaBorrador], separadas: Bool) -> Bool {
        grupos(zonas, separadas: separadas).count < zonas.count
    }

    static func poner(_ precio: Double, en indices: [Int], de b: AdminEvBorrador) -> AdminEvBorrador {
        var nuevo: AdminEvBorrador = b
        for i in indices where nuevo.zonas.indices.contains(i) { nuevo.zonas[i].precio = precio }
        return nuevo
    }

    /// El precio que se ofrece copiar a las zonas que faltan: el primero ya escrito, si hay más de dos campos y todavía falta alguno.
    static func precioParaLasDemas(_ grupos: [AdminEvGrupoDePrecio]) -> Double? {
        let falta: Bool = grupos.contains { (g: AdminEvGrupoDePrecio) -> Bool in g.precio <= 0 }
        if grupos.count <= 2 || !falta { return nil }
        return grupos.first(where: { (g: AdminEvGrupoDePrecio) -> Bool in g.precio > 0 })?.precio
    }

    static func ponerEnLasQueFaltan(_ precio: Double, de b: AdminEvBorrador) -> AdminEvBorrador {
        poner(precio, en: b.zonas.indices.filter { (i: Int) -> Bool in b.zonas[i].precio <= 0 }, de: b)
    }

    /// Lo que falta en los precios de un recinto con plano: una falta por campo, en el lugar de su primera sección.
    static func faltas(_ b: AdminEvBorrador) -> [AdminEvFalta] {
        grupos(b.zonas, separadas: false)
            .filter { (g: AdminEvGrupoDePrecio) -> Bool in g.precio <= 0 }
            .map { (g: AdminEvGrupoDePrecio) -> AdminEvFalta in
                AdminEvFalta(campo: .zonas, mensaje: "Falta el precio de «\(g.etiqueta)».", indice: g.indices.first)
            }
    }
}
