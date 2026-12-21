import Foundation

// Dónde va el nombre de cada zona sobre el plano del recinto (diseño v4). Es lógica pura, sin pantalla: recibe las cajas de las zonas ya
// en puntos de pantalla y dice dónde cae cada letrero. La regla:
//   - una zona de pie lleva su nombre DENTRO de su rectángulo (ahí no hay butacas que tapar);
//   - una zona con butacas lo lleva a la IZQUIERDA de su bloque, centrado en su altura;
//   - si a la izquierda no cabe (el mapa está pegado al borde, el espacio lo ocupa otra zona), el lado libre más cercano: la derecha,
//     el mismo lado corrido un cuarto hacia arriba o abajo, y por último debajo o arriba del bloque;
//   - NUNCA encima de butacas ni pegado a otra zona (ni al escenario, ni a los botones de zoom, ni a otro letrero); si no hay un lugar
//     así, el letrero se omite: el nombre sigue en la tira de zonas de abajo.

enum V4RecRotulos {

    enum Lado: Equatable {
        case dentro, izquierda, derecha, abajo, arriba
    }

    struct Entrada {
        let id: String
        /// La caja de la zona en pantalla.
        let caja: CGRect
        /// Sin butacas (pista, de pie): el nombre cabe dentro del rectángulo.
        let dePie: Bool
        /// El tamaño del letrero con el nombre completo, relleno incluido (el que va dentro de una zona de pie).
        let tamano: CGSize
        /// El tamaño del letrero con el nombre acortado a lo que cabe en el hueco de la izquierda (el que va fuera).
        let tamanoFuera: CGSize
        /// El contorno real de la zona en pantalla (para que una zona en L, en cuña o en anillo no estorbe con su caja entera). Vacío:
        /// se usa la caja.
        var contorno: [CGPoint] = []
    }

    struct Salida: Equatable {
        let id: String
        let caja: CGRect
        let lado: Lado
        /// ¿Se dibuja el nombre acortado (el de `tamanoFuera`)? Donde hay lugar de sobra va el completo.
        let usaNombreCorto: Bool
    }

    /// El aire entre el letrero y el borde de su zona.
    static let hueco: CGFloat = 6
    /// El aire que se pide entre un letrero y cualquier otra cosa.
    static let aire: CGFloat = 3
    /// El ancho que el encuadre le deja al mapa por la izquierda para los letreros, en un teléfono (letrero más hueco más margen).
    static let reservaIzquierda: CGFloat = 92
    /// El ancho máximo de un letrero que va fuera de su zona en un teléfono, relleno incluido.
    static let anchoMaximoFuera: CGFloat = reservaIzquierda - hueco - 8

    /// El ancho que se reserva por la izquierda según lo ancho de la vista: 92 pt en un teléfono y, en un iPad, un 16 % del ancho (hasta
    /// 150 pt) para que los nombres largos quepan más completos. Nunca más del 30 % de la vista.
    static func reserva(paraAncho ancho: CGFloat) -> CGFloat {
        min(max(ancho * 0.16, reservaIzquierda), 150, ancho * 0.3)
    }

    /// El ancho máximo de un letrero que va fuera de su zona, dada la reserva de la izquierda.
    static func anchoMaximoFuera(reserva: CGFloat) -> CGFloat { max(reserva - hueco - 8, 40) }
    /// Lo que mide, en promedio, un carácter del letrero (12 pt, seminegrita).
    static let anchoPorCaracter: CGFloat = 6.8

    /// El nombre acortado con «…» para que quepa en `ancho` puntos de texto (sin el relleno del letrero), con el ancho estimado por letra.
    static func nombreCorto(_ nombre: String, ancho: CGFloat) -> String {
        nombreCorto(nombre, ancho: ancho, medir: { (texto: String) -> CGFloat in CGFloat(texto.count) * anchoPorCaracter })
    }

    /// Lo mismo con el ancho real del texto (`medir`): le quita letras hasta que cabe, pero nunca lo deja en menos de 3 y los puntos.
    static func nombreCorto(_ nombre: String, ancho: CGFloat, medir: (String) -> CGFloat) -> String {
        let limpio: String = nombre.trimmingCharacters(in: .whitespacesAndNewlines)
        if medir(limpio) <= ancho { return limpio }
        var letras: Int = max(limpio.count - 1, 3)
        while letras > 3 {
            let corte: String = String(limpio.prefix(letras)).trimmingCharacters(in: .whitespacesAndNewlines) + "…"
            if medir(corte) <= ancho { return corte }
            letras -= 1
        }
        return String(limpio.prefix(3)).trimmingCharacters(in: .whitespacesAndNewlines) + "…"
    }

    /// Dónde cae el letrero de cada zona, en el orden en que llegan (la elegida y las más grandes primero). Una zona sin lugar libre no
    /// sale en el resultado.
    /// - area: lo que se puede usar en pantalla (sin la columna de los botones de zoom ni el riel de filas).
    /// - obstaculos: lo que no se puede tapar y no es una de estas zonas (el escenario, zonas demasiado chicas para llevar letrero).
    static func colocar(_ zonas: [Entrada], area: CGRect, obstaculos: [CGRect]) -> [Salida] {
        var puestos: [Salida] = []
        for (i, z) in zonas.enumerated() {
            let vecinas: [Entrada] = zonas.enumerated().filter { (par: (offset: Int, element: Entrada)) -> Bool in par.offset != i }
                .map { (par: (offset: Int, element: Entrada)) -> Entrada in par.element }
            if let dentro = lugarDentro(z, area: area, puestos: puestos) {
                puestos.append(dentro)
                continue
            }
            for (caja, lado, corto) in candidatos(z)
            where cabe(caja, de: z, area: area, obstaculos: obstaculos, vecinas: vecinas, puestos: puestos) {
                puestos.append(Salida(id: z.id, caja: caja, lado: lado, usaNombreCorto: corto))
                break
            }
        }
        return puestos
    }

    // MARK: Piezas

    /// Dentro del rectángulo de una zona de pie, centrado en la parte que se ve.
    private static func lugarDentro(_ z: Entrada, area: CGRect, puestos: [Salida]) -> Salida? {
        guard z.dePie else { return nil }
        let visible: CGRect = z.caja.intersection(area)
        if visible.isNull || visible.width < z.tamano.width + 8 || visible.height < z.tamano.height + 4 { return nil }
        let caja = CGRect(
            x: visible.midX - z.tamano.width / 2, y: visible.midY - z.tamano.height / 2, width: z.tamano.width, height: z.tamano.height)
        if puestos.contains(where: { (p: Salida) -> Bool in p.caja.insetBy(dx: -aire, dy: -aire).intersects(caja) }) { return nil }
        return Salida(id: z.id, caja: caja, lado: .dentro, usaNombreCorto: false)
    }

    /// Los lugares que se prueban fuera de la zona, del preferido al último: izquierda centrada, derecha centrada, esos mismos lados
    /// corridos un cuarto, y debajo y arriba. En cada uno se prueba primero el nombre completo y, si no cabe, el acortado.
    private static func candidatos(_ z: Entrada) -> [(CGRect, Lado, Bool)] {
        let c: CGRect = z.caja
        let medidas: [(tam: CGSize, corto: Bool)] = z.tamano.width > z.tamanoFuera.width + 0.5
            ? [(z.tamano, false), (z.tamanoFuera, true)]
            : [(z.tamanoFuera, true)]
        func lateral(_ lado: Lado, _ fraccion: CGFloat) -> [(CGRect, Lado, Bool)] {
            medidas.map { (m: (tam: CGSize, corto: Bool)) -> (CGRect, Lado, Bool) in
                let y: CGFloat = c.minY + c.height * fraccion - m.tam.height / 2
                let x: CGFloat = lado == .izquierda ? c.minX - hueco - m.tam.width : c.maxX + hueco
                return (CGRect(x: x, y: y, width: m.tam.width, height: m.tam.height), lado, m.corto)
            }
        }
        func vertical(_ lado: Lado) -> [(CGRect, Lado, Bool)] {
            medidas.map { (m: (tam: CGSize, corto: Bool)) -> (CGRect, Lado, Bool) in
                let y: CGFloat = lado == .abajo ? c.maxY + hueco : c.minY - hueco - m.tam.height
                return (CGRect(x: c.midX - m.tam.width / 2, y: y, width: m.tam.width, height: m.tam.height), lado, m.corto)
            }
        }
        return lateral(.izquierda, 0.5) + lateral(.derecha, 0.5)
            + lateral(.izquierda, 0.25) + lateral(.izquierda, 0.75) + lateral(.derecha, 0.25) + lateral(.derecha, 0.75)
            + vertical(.abajo) + vertical(.arriba)
    }

    /// ¿Cabe `caja` en el área sin tocar otra zona, un obstáculo, ni la zona propia ni otro letrero?
    private static func cabe(
        _ caja: CGRect, de z: Entrada, area: CGRect, obstaculos: [CGRect], vecinas: [Entrada], puestos: [Salida]
    ) -> Bool {
        if !area.contains(caja) { return false }
        let holgada: CGRect = caja.insetBy(dx: -aire, dy: -aire)
        if caja.intersects(z.caja) { return false }
        if obstaculos.contains(where: { (o: CGRect) -> Bool in holgada.intersects(o) }) { return false }
        if vecinas.contains(where: { (v: Entrada) -> Bool in toca(holgada, v) }) { return false }
        if puestos.contains(where: { (p: Salida) -> Bool in holgada.intersects(p.caja) }) { return false }
        return true
    }

    /// ¿La caja toca la zona? Con el contorno real si lo hay (3 puntos o más) y, si no, con la caja de la zona.
    static func toca(_ caja: CGRect, _ z: Entrada) -> Bool {
        if z.contorno.count < 3 { return caja.intersects(z.caja) }
        if !caja.intersects(z.caja) { return false }
        let esquinas: [CGPoint] = [
            CGPoint(x: caja.minX, y: caja.minY), CGPoint(x: caja.maxX, y: caja.minY),
            CGPoint(x: caja.maxX, y: caja.maxY), CGPoint(x: caja.minX, y: caja.maxY),
        ]
        // Una punta del contorno dentro de la caja, o una esquina de la caja dentro del contorno.
        if z.contorno.contains(where: { (p: CGPoint) -> Bool in caja.contains(p) }) { return true }
        if esquinas.contains(where: { (p: CGPoint) -> Bool in dentro(p, de: z.contorno) }) { return true }
        // Un lado del contorno que cruza un lado de la caja.
        for i in 0..<z.contorno.count {
            let a: CGPoint = z.contorno[i]
            let b: CGPoint = z.contorno[(i + 1) % z.contorno.count]
            for j in 0..<4 where cruzan(a, b, esquinas[j], esquinas[(j + 1) % 4]) { return true }
        }
        return false
    }

    private static func dentro(_ p: CGPoint, de poligono: [CGPoint]) -> Bool {
        var adentro = false
        var j: Int = poligono.count - 1
        for i in 0..<poligono.count {
            let a: CGPoint = poligono[i]
            let b: CGPoint = poligono[j]
            if (a.y > p.y) != (b.y > p.y), p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x { adentro.toggle() }
            j = i
        }
        return adentro
    }

    private static func giro(_ a: CGPoint, _ b: CGPoint, _ c: CGPoint) -> CGFloat {
        (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)
    }

    private static func cruzan(_ a: CGPoint, _ b: CGPoint, _ c: CGPoint, _ d: CGPoint) -> Bool {
        let d1: CGFloat = giro(c, d, a)
        let d2: CGFloat = giro(c, d, b)
        let d3: CGFloat = giro(a, b, c)
        let d4: CGFloat = giro(a, b, d)
        return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))
    }
}
