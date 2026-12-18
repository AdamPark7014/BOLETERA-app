import Foundation

// Letreros del mapa (capataz §2o: «legibles a cualquier zoom, sin encimarse, nombres de zona completos»).
// Port de Android: `ui/mapa/Letreros.kt`.
//
// Cada zona ofrece varias formas de su letrero, de la más completa a la más corta («Platea 103 · $2,457»,
// «Platea 103», «103 · $2,457», «103»). Se colocan por prioridad: primero la elegida, luego las que se venden y las
// más grandes. Un letrero entra solo si cabe dentro de su zona, dentro del marco y sin tocar a otro ya puesto; si
// ninguna forma cabe, la zona se queda sin letrero (VoiceOver y la pastilla siguen diciendo todo). El tamaño de la
// letra no cambia con el zoom: nunca baja de 11 pt. Funciones puras.

/// Una forma del letrero, ya medida en puntos.
struct VarianteLetrero {
    let lineas: [String]
    let ancho: Double
    let alto: Double
}

struct CandidatoLetrero {
    let clave: String
    /// Centro donde se quiere el letrero, en puntos del marco.
    let x: Double
    let y: Double
    let prioridad: Double
    /// Lo que mide la zona en pantalla (la parte visible), para que el letrero quepa dentro.
    let cajaAncho: Double
    let cajaAlto: Double
    let variantes: [VarianteLetrero]
    /// ¿El rótulo centrado en (x, y) con ese ancho y alto cabe entero dentro de la figura de la zona? Si falta, solo se
    /// compara con la caja de la zona. Con él, un letrero que cruza la frontera de su zona no se pone (MAPA-R3-04).
    var cabe: ((Double, Double, Double, Double) -> Bool)? = nil
}

struct LetreroColocado {
    let clave: String
    let variante: Int
    let x: Double
    let y: Double
    let ancho: Double
    let alto: Double
}

/// Un rectángulo ocupado por algo que no se debe tapar (por ejemplo el letrero del escenario).
struct ReservaLetrero {
    let x: Double
    let y: Double
    let ancho: Double
    let alto: Double
}

func colocarLetreros(
    _ candidatos: [CandidatoLetrero],
    marcoAncho: Double,
    marcoAlto: Double,
    reservas: [ReservaLetrero] = [],
    separacion: Double = 4,
    margenMarco: Double = 4,
    tolerancia: Double = 1.1
) -> [LetreroColocado] {
    var puestos: [LetreroColocado] = []
    var colocadas = Set<String>()
    var ocupados: [ReservaLetrero] = reservas
    // `sorted` de Swift no es estable: se desempata por posición original para que el resultado no cambie entre cuadros.
    let ordenados: [CandidatoLetrero] = candidatos.enumerated()
        .sorted { (a: (offset: Int, element: CandidatoLetrero), b: (offset: Int, element: CandidatoLetrero)) -> Bool in
            if a.element.prioridad != b.element.prioridad { return a.element.prioridad > b.element.prioridad }
            return a.offset < b.offset
        }
        .map { (par: (offset: Int, element: CandidatoLetrero)) -> CandidatoLetrero in par.element }
    for c in ordenados {
        for (i, v) in c.variantes.enumerated() {
            if colocadas.contains(c.clave) { break }
            if v.ancho > c.cajaAncho * tolerancia || v.alto > c.cajaAlto * tolerancia { continue }
            if let cabe = c.cabe, !cabe(c.x, c.y, v.ancho, v.alto) { continue }
            let izq = c.x - v.ancho / 2
            let der = c.x + v.ancho / 2
            let arr = c.y - v.alto / 2
            let aba = c.y + v.alto / 2
            if izq < margenMarco || der > marcoAncho - margenMarco || arr < margenMarco || aba > marcoAlto - margenMarco { continue }
            let choca = ocupados.contains { (o: ReservaLetrero) -> Bool in
                abs(c.x - o.x) < (v.ancho + o.ancho) / 2 + separacion && abs(c.y - o.y) < (v.alto + o.alto) / 2 + separacion
            }
            if choca { continue }
            puestos.append(LetreroColocado(clave: c.clave, variante: i, x: c.x, y: c.y, ancho: v.ancho, alto: v.alto))
            ocupados.append(ReservaLetrero(x: c.x, y: c.y, ancho: v.ancho, alto: v.alto))
            colocadas.insert(c.clave)
        }
    }
    return puestos
}
