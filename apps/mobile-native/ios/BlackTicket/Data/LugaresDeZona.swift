import Foundation

// Un cuadrito por lugar en las zonas sin butaca numerada: el plano trae el contorno y el cupo, y aquí se acomodan en filas tantos
// lugares como dice el cupo. Es dibujo: no tienen número ni se eligen uno por uno. Las cuentas son las de la web y el 3D
// (`packages/venue-engine/src/geometry/lugares-zona.ts`); si cambian allá, cambian aquí y en `LugaresDeZona.kt`.

/// Una zona sin butacas: `poligono` es x0, y0, x1, y1…; `grada` = está sobre el piso y lleva pasillos.
struct ZonaConCupo {
    let poligono: [Double]
    let cupo: Int
    let grada: Bool
}

/// El escenario o la pista hacia donde miran los lugares. `giro` en grados.
struct FocoDeLugares {
    let x: Double
    let y: Double
    let ancho: Double
    let fondo: Double
    var giro: Double = 0
}

struct LugarDibujado {
    let x: Double
    let y: Double
    /// Hacia dónde mira (vector unitario).
    let fx: Double
    let fy: Double
}

/// Lugares seguidos de una fila, de pasillo a pasillo. Los límites sirven para no pintar lo que no se ve.
struct TramoDeLugares {
    let lugares: [LugarDibujado]
    let limites: LimitesMapa
}

struct LugaresDeZona {
    /// Lado del cuadrito, en proporción al paso.
    static let proporcion: Double = 0.68
    /// Desde este paso en pantalla (pt) se distinguen los cuadritos; antes se vería una mancha.
    static let pasoVisible: Double = 1.7

    let tramos: [TramoDeLugares]
    /// Distancia entre dos lugares de una fila, en unidades del plano.
    let paso: Double
    /// Dónde va el nombre de una zona que rodea al escenario: su centro cae en el escenario y no en ella.
    let rotulo: (x: Double, y: Double)?

    var total: Int { tramos.reduce(0) { (n: Int, t: TramoDeLugares) -> Int in n + t.lugares.count } }
    var lado: Double { paso * LugaresDeZona.proporcion }
}

private struct Punto {
    let x: Double
    let y: Double
}

private struct Tramo {
    let a: Double
    let b: Double
}

private struct TramoConCupo {
    let a: Double
    let b: Double
    var n: Int
}

private struct Fila {
    let a: Double
    let b: Double
    var tramos: [TramoConCupo]
    let piso: [Tramo]
}

/// Coordenadas de fila: `s` a lo ancho (o ángulo) y `d` alejándose del escenario (o radio).
private struct Marco {
    let anillo: Bool
    let d0: Double
    let d1: Double
    let s0: Double
    let s1: Double
    let tramos: (Double, Double) -> [Tramo]
    let punto: (Double, Double) -> Punto
    let frente: (Double) -> Punto
}

private func areaDe(_ p: [Punto]) -> Double {
    var a: Double = 0
    var j: Int = p.count - 1
    for i in 0..<p.count {
        a += p[j].x * p[i].y - p[i].x * p[j].y
        j = i
    }
    return abs(a / 2)
}

/// Dónde corta la recta `y = k` al lado que va de `p` a `q`.
private func corte(_ p: Punto, _ q: Punto, _ k: Double) -> Double {
    p.x + (q.x - p.x) * (k - p.y) / (q.y - p.y)
}

private func dentro(_ x: Double, _ y: Double, _ p: [Punto]) -> Bool {
    var si = false
    var j: Int = p.count - 1
    for i in 0..<p.count {
        if (p[i].y > y) != (p[j].y > y), x < corte(p[i], p[j], y) { si.toggle() }
        j = i
    }
    return si
}

private func cortes(_ p: [Punto], _ k: Double) -> [Tramo] {
    var xs: [Double] = []
    var j: Int = p.count - 1
    for i in 0..<p.count {
        if (p[i].y > k) != (p[j].y > k) { xs.append(corte(p[i], p[j], k)) }
        j = i
    }
    xs.sort()
    var salida: [Tramo] = []
    var i = 0
    while i + 1 < xs.count {
        salida.append(Tramo(a: xs[i], b: xs[i + 1]))
        i += 2
    }
    return salida
}

private func cruce(_ a: [Tramo], _ b: [Tramo]) -> [Tramo] {
    var salida: [Tramo] = []
    for p in a {
        for q in b {
            let desde: Double = max(p.a, q.a)
            let hasta: Double = min(p.b, q.b)
            if hasta > desde { salida.append(Tramo(a: desde, b: hasta)) }
        }
    }
    return salida
}

/// Los arcos del anillo que sí tienen contorno (una vuelta completa si no hay huecos).
private func arcosDe(_ p: [Punto], radio: Double, punto: (Double, Double) -> Punto) -> [Tramo] {
    let n = 720
    let vuelta: Double = 2 * Double.pi
    let lleno: [Bool] = (0..<n).map { (i: Int) -> Bool in
        let q: Punto = punto(Double(i) / Double(n) * vuelta, radio)
        return dentro(q.x, q.y, p)
    }
    guard let inicio = (0..<n).first(where: { (i: Int) -> Bool in lleno[i] && !lleno[(i + n - 1) % n] }) else {
        return [Tramo(a: 0, b: vuelta)]
    }
    var arcos: [Tramo] = []
    var desde: Int = -1
    for k in 0...n {
        let v: Bool = k < n && lleno[(inicio + k) % n]
        if v && desde < 0 { desde = k }
        if !v && desde >= 0 {
            let a: Double = Double(inicio + desde) / Double(n) * vuelta
            let b: Double = Double(inicio + k - 1) / Double(n) * vuelta
            arcos.append(Tramo(a: a, b: b))
            desde = -1
        }
    }
    return arcos
}

private func marcoDe(_ p: [Punto], _ foco: FocoDeLugares) -> Marco {
    let cx: Double = foco.x + foco.ancho / 2
    let cy: Double = foco.y + foco.fondo / 2
    // La zona rodea al escenario si por los cuatro lados hay contorno y el centro queda fuera de ella.
    let lados: Set<Int> = Set(p.map { (q: Punto) -> Int in (q.x >= cx ? 1 : 0) + (q.y >= cy ? 2 : 0) })
    if p.count >= 24, lados.count == 4, !dentro(cx, cy, p) {
        let radios: [Double] = p.map { (q: Punto) -> Double in hypot(q.x - cx, q.y - cy) }
        let d0: Double = radios.min() ?? 0
        let d1: Double = radios.max() ?? 0
        let punto: (Double, Double) -> Punto = { (a: Double, r: Double) -> Punto in Punto(x: cx + cos(a) * r, y: cy + sin(a) * r) }
        let arcos: [Tramo] = arcosDe(p, radio: (d0 + d1) / 2, punto: punto)
        return Marco(
            anillo: true, d0: d0, d1: d1, s0: 0, s1: 2 * Double.pi,
            tramos: { (_: Double, _: Double) -> [Tramo] in arcos },
            punto: punto,
            frente: { (a: Double) -> Punto in Punto(x: -cos(a), y: -sin(a)) }
        )
    }
    // Filas rectas, paralelas al lado del escenario que le queda a la zona.
    let giro: Double = foco.giro * Double.pi / 180
    let ux: Double = cos(giro)
    let uy: Double = sin(giro)
    let local: [Punto] = p.map { (q: Punto) -> Punto in
        let dx: Double = q.x - cx
        let dy: Double = q.y - cy
        return Punto(x: dx * ux + dy * uy, y: dy * ux - dx * uy)
    }
    let xs: [Double] = local.map { (q: Punto) -> Double in q.x }
    let ys: [Double] = local.map { (q: Punto) -> Double in q.y }
    let mx: Double = ((xs.min() ?? 0) + (xs.max() ?? 0)) / 2
    let my: Double = ((ys.min() ?? 0) + (ys.max() ?? 0)) / 2
    let fueraX: Double = max(0, abs(mx) - foco.ancho / 2)
    let fueraY: Double = max(0, abs(my) - foco.fondo / 2)
    let aLosLados: Bool = fueraX > fueraY
    let sentido: Double = (aLosLados ? mx : my) < 0 ? -1 : 1
    let enMarco: [Punto] = local.map { (q: Punto) -> Punto in
        aLosLados ? Punto(x: q.y, y: q.x * sentido) : Punto(x: q.x, y: q.y * sentido)
    }
    let ss: [Double] = enMarco.map { (q: Punto) -> Double in q.x }
    let ds: [Double] = enMarco.map { (q: Punto) -> Double in q.y }
    let alPlano: (Double, Double) -> Punto = { (a: Double, b: Double) -> Punto in Punto(x: a * ux - b * uy, y: a * uy + b * ux) }
    let frente: Punto = aLosLados ? alPlano(-sentido, 0) : alPlano(0, -sentido)
    return Marco(
        anillo: false, d0: ds.min() ?? 0, d1: ds.max() ?? 0, s0: ss.min() ?? 0, s1: ss.max() ?? 0,
        tramos: { (a: Double, b: Double) -> [Tramo] in
            let e: Double = (b - a) * 0.02
            return cruce(cortes(enMarco, a + e), cortes(enMarco, b - e))
        },
        punto: { (s: Double, d: Double) -> Punto in
            let q: Punto = aLosLados ? alPlano(d * sentido, s) : alPlano(s, d * sentido)
            return Punto(x: cx + q.x, y: cy + q.y)
        },
        frente: { (_: Double) -> Punto in frente }
    )
}

/// Las filas que caben con ese paso. En las gradas deja pasillos alineados hacia el escenario, como en un recinto.
private func filasCon(_ m: Marco, paso: Double, grada: Bool) -> [Fila] {
    let hondo: Double = m.d1 - m.d0
    let n: Int = max(1, Int((hondo / (paso * 1.5)).rounded(.down)))
    let fondo: Double = hondo / Double(n)
    let pasillo: Double = grada ? paso * 2.2 : (m.anillo ? paso * 2 : 0)
    let gajos: Int
    if m.anillo {
        gajos = grada ? 16 : 4
    } else if grada {
        // 26 lugares seguidos entre dos pasillos.
        gajos = max(1, Int(((m.s1 - m.s0) / (paso * 26)).rounded()))
    } else {
        gajos = 1
    }
    let w: Double = (m.s1 - m.s0) / Double(gajos)
    var filas: [Fila] = []
    filas.reserveCapacity(n)
    for i in 0..<n {
        let a: Double = m.d0 + Double(i) * fondo
        let b: Double = a + fondo
        let escala: Double = m.anillo ? (a + b) / 2 : 1
        let media: Double = pasillo / 2 / escala
        let piso: [Tramo] = m.tramos(a, b)
        var tramos: [TramoConCupo] = []
        for t in piso {
            let base: Double = m.anillo ? (t.a / w).rounded(.down) * w : m.s0
            for g in 0..<(gajos + (m.anillo ? 1 : 0)) {
                let antes: Double = (g > 0 || m.anillo) ? media : 0
                let despues: Double = (g < gajos - 1 || m.anillo) ? media : 0
                let s0: Double = max(t.a, base + Double(g) * w + antes)
                let s1: Double = min(t.b, base + Double(g + 1) * w - despues)
                let caben: Int = Int(((s1 - s0) * escala / paso + 1e-6).rounded(.down))
                if caben > 0 { tramos.append(TramoConCupo(a: s0, b: s1, n: caben)) }
            }
        }
        filas.append(Fila(a: a, b: b, tramos: tramos, piso: piso))
    }
    return filas
}

private func cuenta(_ filas: [Fila]) -> Int {
    var n = 0
    for f in filas { for t in f.tramos { n += t.n } }
    return n
}

/// Acomoda el cupo de una zona; `nil` si no hay cupo o el contorno no encierra nada.
func lugaresDeZona(_ z: ZonaConCupo, foco: FocoDeLugares) -> LugaresDeZona? {
    let p: [Punto] = (0..<(z.poligono.count / 2)).map { (i: Int) -> Punto in Punto(x: z.poligono[i * 2], y: z.poligono[i * 2 + 1]) }
    if z.cupo <= 0 || p.count < 3 { return nil }
    if p.contains(where: { (q: Punto) -> Bool in !q.x.isFinite || !q.y.isFinite }) { return nil }
    let area: Double = areaDe(p)
    if area <= 0 { return nil }
    let m: Marco = marcoDe(p, foco)
    // El paso más amplio con el que cabe el cupo completo.
    let porPersona: Double = (area / Double(z.cupo)).squareRoot()
    var paso: Double = porPersona * 0.2
    var alto: Double = porPersona * 1.2
    for _ in 0..<26 {
        let medio: Double = (paso + alto) / 2
        if cuenta(filasCon(m, paso: medio, grada: z.grada)) >= z.cupo { paso = medio } else { alto = medio }
    }
    var filas: [Fila] = filasCon(m, paso: paso, grada: z.grada)
    // Lo que sobra se quita parejo, para no dejar una fila a medias.
    var sobra: Int = cuenta(filas) - z.cupo
    var vuelta = 0
    while sobra > 0 && vuelta < 400 {
        for i in filas.indices.reversed() where sobra > 0 && !filas[i].tramos.isEmpty {
            let k: Int = vuelta % filas[i].tramos.count
            if filas[i].tramos[k].n > 1 {
                filas[i].tramos[k].n -= 1
                sobra -= 1
            }
        }
        vuelta += 1
    }

    var tramos: [TramoDeLugares] = []
    for f in filas {
        let medio: Double = (f.a + f.b) / 2
        let escala: Double = m.anillo ? medio : 1
        for t in f.tramos {
            var lugares: [LugarDibujado] = []
            lugares.reserveCapacity(t.n)
            var minX = Double.infinity
            var minY = Double.infinity
            var maxX = -Double.infinity
            var maxY = -Double.infinity
            for i in 0..<t.n {
                let corrido: Double = (Double(i) - Double(t.n - 1) / 2) * paso / escala
                let s: Double = (t.a + t.b) / 2 + corrido
                let q: Punto = m.punto(s, medio)
                let v: Punto = m.frente(s)
                lugares.append(LugarDibujado(x: q.x, y: q.y, fx: v.x, fy: v.y))
                minX = min(minX, q.x); maxX = max(maxX, q.x)
                minY = min(minY, q.y); maxY = max(maxY, q.y)
            }
            let limites = LimitesMapa(minX: minX - paso, minY: minY - paso, maxX: maxX + paso, maxY: maxY + paso)
            tramos.append(TramoDeLugares(lugares: lugares, limites: limites))
        }
    }
    return LugaresDeZona(tramos: tramos, paso: paso, rotulo: m.anillo ? rotuloDeAnillo(m, filas) : nil)
}

/// Arriba del anillo, a media zona.
private func rotuloDeAnillo(_ m: Marco, _ filas: [Fila]) -> (x: Double, y: Double)? {
    let f: Fila = filas[(filas.count - 1) / 2]
    guard let arco = f.piso.first else { return nil }
    let n: Int = max(1, Int(((arco.b - arco.a) / 0.065).rounded(.up)))
    var mejor: Double = arco.a
    var masArriba = Double.infinity
    for k in 0...n {
        let angulo: Double = arco.a + (arco.b - arco.a) * Double(k) / Double(n)
        let y: Double = m.punto(angulo, f.a).y
        if y < masArriba {
            masArriba = y
            mejor = angulo
        }
    }
    let q: Punto = m.punto(mejor, filas.count % 2 == 1 ? (f.a + f.b) / 2 : f.b)
    return (x: q.x, y: q.y)
}
