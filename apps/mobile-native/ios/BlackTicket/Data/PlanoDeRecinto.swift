import Foundation

// El plano 2D de la página de un recinto: solo se mira. Los nombres de zona y los colores son los de la web
// (`lib/tienda/zonas-recinto.ts` y `PlanoRecinto.tsx`); si cambian allá, cambian aquí y en `PlanoDeRecinto.kt`.

/// Una zona de la leyenda; `tono` es su lugar en `BtMapa.zonas` (se repiten si hay más zonas que tonos).
struct ZonaDelPlano: Hashable {
    let nombre: String
    let tono: Int
}

struct PlanoDeRecinto {
    let mapa: MapaRecinto
    /// De la más cara a la más barata.
    let zonas: [ZonaDelPlano]
    /// El tono de cada sección, en el orden de `mapa.secciones`.
    let tonos: [Int]
    /// Lugar libre alrededor de una butaca: de ahí sale el tamaño de su cuadrito.
    let pasoDeButaca: Double

    /// `nil` si el mapa no trae nada que dibujar. Un recinto grande pesa varios MB: llamar fuera del hilo de la pantalla.
    static func leer(_ datos: Data) -> PlanoDeRecinto? {
        guard let raiz = (try? JSONSerialization.jsonObject(with: datos)) as? [String: Any] else { return nil }
        return armar(raiz)
    }

    static func armar(_ snapshot: [String: Any]) -> PlanoDeRecinto? {
        guard let mapa = parseMapaRecinto(snapshot, conPistas: true) else { return nil }
        let zonaDe: (String) -> String = zonasDeRecinto(mapa.secciones.map { (s: SeccionMapa) -> String in s.nombre })
        let rangos: [Int] = Set(mapa.secciones.compactMap { (s: SeccionMapa) -> Int? in s.rangoDePrecio }).sorted()
        // `sorted` no promete respetar el orden de llegada en los empates: el índice lo desempata.
        let orden: [Int] = mapa.secciones.indices.sorted { (a: Int, b: Int) -> Bool in
            let ra: Int = mapa.secciones[a].rangoDePrecio ?? Int.max
            let rb: Int = mapa.secciones[b].rangoDePrecio ?? Int.max
            return ra == rb ? a < b : ra < rb
        }
        var zonas: [ZonaDelPlano] = []
        var tonoDe: [String: Int] = [:]
        for i in orden {
            let s: SeccionMapa = mapa.secciones[i]
            let zona: String = zonaDe(s.nombre)
            if tonoDe[zona] != nil { continue }
            let tono: Int = s.rangoDePrecio.flatMap { (r: Int) -> Int? in rangos.firstIndex(of: r) } ?? zonas.count
            tonoDe[zona] = tono
            zonas.append(ZonaDelPlano(nombre: zona, tono: tono))
        }
        let tonos: [Int] = mapa.secciones.map { (s: SeccionMapa) -> Int in tonoDe[zonaDe(s.nombre)] ?? 0 }
        return PlanoDeRecinto(mapa: mapa, zonas: zonas, tonos: tonos, pasoDeButaca: pasoReal(mapa))
    }

    /// La distancia de una butaca a su vecina más cercana, sea de su fila, de la de atrás o de su mesa: el paso que declara el plano a
    /// veces es otro y los cuadritos salían como un manchón. Se mide en una muestra.
    private static func pasoReal(_ mapa: MapaRecinto) -> Double {
        let cada: Int = max(1, (mapa.totalAsientos + 399) / 400)
        var saltos: [Double] = []
        for s in mapa.secciones {
            guard let a = s.asientos else { continue }
            for i in stride(from: 0, to: a.cantidad, by: cada) {
                var cerca = Double.infinity
                for j in 0..<a.cantidad {
                    let d: Double = hypot(a.xs[i] - a.xs[j], a.ys[i] - a.ys[j])
                    if d > 0.5, d < cerca { cerca = d }
                }
                if cerca.isFinite { saltos.append(cerca) }
            }
        }
        saltos.sort()
        return saltos.isEmpty ? mapa.pasoAsiento : saltos[saltos.count / 4]
    }
}

private func quitar(_ patron: String, de texto: String) -> String {
    texto.replacingOccurrences(of: patron, with: "", options: [.regularExpression, .caseInsensitive])
}

/// «Nivel 300 · 301» y «Platea 103» son «Nivel 300» y «Platea».
private func sinSeccion(_ nombre: String) -> String {
    let partes: [String] = nombre.components(separatedBy: " · ")
    if partes.count > 1, let c = partes[1].first, c.isASCII, c.isNumber { return partes[0] }
    return quitar("\\s+[0-9]{2,4}$", de: partes[0])
}

/// De cada sección a su zona: «Luneta Derecha», «Luneta Izquierda» y «Luneta Central» son «Luneta»; un «Balcón Central» sin lados
/// con el mismo nombre se queda como está.
func zonasDeRecinto(_ nombres: [String]) -> (String) -> String {
    let lado = "\\s+(derech[oa]|izquierd[oa])$"
    var conLados: Set<String> = []
    for n in nombres {
        let zona: String = sinSeccion(n)
        let base: String = quitar(lado, de: zona)
        if base != zona { conLados.insert(base.lowercased()) }
    }
    return { (nombre: String) -> String in
        let zona: String = sinSeccion(nombre)
        let sinLado: String = quitar(lado, de: zona)
        if sinLado != zona { return sinLado }
        let base: String = quitar("\\s+central$", de: zona)
        return conLados.contains(base.lowercased()) ? base : zona
    }
}
