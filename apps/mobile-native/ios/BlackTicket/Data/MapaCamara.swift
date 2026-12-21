import Foundation

// Cámara del mapa del recinto (capataz §2o: encuadre 70 a 90 %, límites, zoom). Port de Android: `ui/mapa/Camara.kt`.
//
// Funciones puras, sin SwiftUI, para probarlas sin pantalla. La cámara se guarda como (escala, cx, cy): `escala`
// son puntos por unidad del mapa y (cx, cy) es el punto del mapa que cae en el centro del marco. Así un acercamiento
// «vuela» sin torcerse (se interpola el centro y la escala, y la traslación sale sola).
// En iOS un punto ya es independiente de la densidad, así que `densidad` vale 1 en la app; se conserva el parámetro
// para que las pruebas sean las mismas que las de Android.

struct Camara: Equatable {
    var escala: Double
    var cx: Double
    var cy: Double
}

enum ReglasCamara {
    /// El recinto ocupa 86 % del marco (la regla pide entre 70 y 90 %).
    static let ocupacion: Double = 0.86
    static let ocupacionMin: Double = 0.70
    static let ocupacionMax: Double = 0.90

    /// Margen (pt) que el borde del recinto puede entrar al marco al arrastrar: el mapa nunca se pierde.
    static let margen: Double = 28

    /// Un marco cuyo lado menor llega a esto (pt) es de tableta: ahí el recinto se encuadra con `margenDeEncuadre` y no con 86 %.
    static let marcoDeTableta: Double = 420

    /// El aire (pt) que el recinto deja a cada lado del marco en una tableta: 24.
    static let margenDeEncuadre: Double = 24

    /// Un asiento se dibuja desde esta separación en pantalla (pt).
    static let asientoVisible: Double = 5

    /// Un asiento se puede elegir con el dedo desde esta separación (pt): menos que esto se confunden con el vecino.
    static let asientoTocable: Double = 14

    /// Separación (pt) a la que «Elegir asientos» deja el mapa: cómoda para el dedo.
    static let asientoComodo: Double = 22

    /// Separación máxima de asientos (pt) que permite el pellizco: pasar de aquí no ayuda a nadie.
    static let asientoTope: Double = 48

    /// Objetivo táctil mínimo (pt): la zona más chica responde dentro de un círculo de este diámetro.
    static let toqueMin: Double = 48

    /// Cuánto más que el encuadre se puede acercar un mapa solo de zonas.
    static let acercamientoZonas: Double = 8

    /// Cuántas veces el encuadre se puede acercar como mínimo aunque no haya asientos.
    static let acercamientoMin: Double = 4
}

enum CamaraMapa {

    /// Cámara que deja todo el recinto centrado y ocupando `fraccion` del marco (por el lado que más ocupa).
    static func encuadre(_ limites: LimitesMapa, ancho: Double, alto: Double, fraccion: Double = ReglasCamara.ocupacion) -> Camara {
        let w = max(limites.ancho, 1)
        let h = max(limites.alto, 1)
        let escala = min(ancho * fraccion / w, alto * fraccion / h)
        return Camara(escala: escala, cx: limites.cx, cy: limites.cy)
    }

    /// El encuadre que usa la pantalla: en un marco de tableta (lado menor de 420 pt o más) el recinto deja 24 pt de aire por el lado que más
    /// ocupa, sin pasar de 90 % (la regla del capataz) ni bajar de 86 %; en el teléfono es el `encuadre` de siempre. Sin este ajuste un
    /// recinto alto en un marco ancho se dibujaba chico, con 14 % de negro por todos lados.
    static func encuadreDelMarco(_ limites: LimitesMapa, ancho: Double, alto: Double) -> Camara {
        let base: Camara = encuadre(limites, ancho: ancho, alto: alto)
        guard min(ancho, alto) >= ReglasCamara.marcoDeTableta else { return base }
        let w: Double = max(limites.ancho, 1)
        let h: Double = max(limites.alto, 1)
        let aire: Double = 2 * ReglasCamara.margenDeEncuadre
        let conMargen: Double = min((ancho - aire) / w, (alto - aire) / h)
        let tope: Double = min(ancho * ReglasCamara.ocupacionMax / w, alto * ReglasCamara.ocupacionMax / h)
        return Camara(escala: max(base.escala, min(conMargen, tope)), cx: limites.cx, cy: limites.cy)
    }

    /// Qué parte del marco ocupa el recinto por su lado mayor (0 a 1).
    static func ocupacion(_ c: Camara, limites: LimitesMapa, ancho: Double, alto: Double) -> Double {
        max(limites.ancho * c.escala / ancho, limites.alto * c.escala / alto)
    }

    /// La escala más lejos que deja ver el recinto: la del encuadre. Nadie lo aleja más y lo pierde.
    static func escalaMinima(_ enc: Camara) -> Double { enc.escala }

    /// La escala más cerca: con asientos, la que deja `asientoTope` entre asientos; sin asientos, ocho veces el
    /// encuadre. Nunca menos de cuatro veces el encuadre.
    static func escalaMaxima(_ enc: Camara, pasoAsiento: Double, densidad: Double, conAsientos: Bool) -> Double {
        let base = enc.escala * ReglasCamara.acercamientoMin
        let tope: Double
        if conAsientos && pasoAsiento > 0 {
            tope = ReglasCamara.asientoTope * densidad / pasoAsiento
        } else {
            tope = enc.escala * ReglasCamara.acercamientoZonas
        }
        return max(base, tope)
    }

    /// Escala a la que los asientos quedan a `pt` de separación.
    static func escalaParaAsientos(_ pt: Double, pasoAsiento: Double, densidad: Double) -> Double {
        pasoAsiento > 0 ? pt * densidad / pasoAsiento : 0
    }

    /// Escala a la que «Elegir asientos» deja el mapa: la que da el paso cómodo para el dedo, pero NUNCA menos que el
    /// acercamiento con el que los asientos terminan de dibujarse (`VistaAsientos.zoomRecorrido`, 1.6× el recinto completo).
    /// Solo con el paso, en un mapa grande (iPad vertical) el recinto completo ya trae asientos a 22 pt o más: el destino
    /// salía igual a la cámara de «Ver todo», el mapa no se movía y los asientos no se dibujaban (MAPA-R5-02, visto en r6).
    static func escalaParaElegirAsientos(pasoAsiento: Double, densidad: Double, escalaEncuadre: Double) -> Double {
        let porPaso: Double = escalaParaAsientos(ReglasCamara.asientoComodo, pasoAsiento: pasoAsiento, densidad: densidad)
        let porZoom: Double = escalaEncuadre * (1 + VistaAsientos.zoomRecorrido)
        return max(porPaso, porZoom)
    }

    static func mundoAPantallaX(_ c: Camara, _ x: Double, ancho: Double) -> Double { ancho / 2 + (x - c.cx) * c.escala }
    static func mundoAPantallaY(_ c: Camara, _ y: Double, alto: Double) -> Double { alto / 2 + (y - c.cy) * c.escala }
    static func pantallaAMundoX(_ c: Camara, _ px: Double, ancho: Double) -> Double { c.cx + (px - ancho / 2) / c.escala }
    static func pantallaAMundoY(_ c: Camara, _ py: Double, alto: Double) -> Double { c.cy + (py - alto / 2) / c.escala }

    private static func acotar(_ v: Double, _ minimo: Double, _ maximo: Double) -> Double {
        min(max(v, minimo), maximo)
    }

    /// Deja la cámara dentro de lo permitido: escala entre mínima y máxima y el recinto siempre a la vista.
    /// Si el recinto cabe en el marco se centra; si no, su borde no puede entrar al marco más de `margen`.
    /// Así no hay forma de dejar el mapa «perdido en blanco».
    static func limitar(
        _ c: Camara,
        limites: LimitesMapa,
        ancho: Double,
        alto: Double,
        escalaMin: Double,
        escalaMax: Double,
        margen: Double
    ) -> Camara {
        let s = acotar(c.escala, escalaMin, max(escalaMin, escalaMax))
        return Camara(
            escala: s,
            cx: limitarEje(c.cx, minimo: limites.minX, maximo: limites.maxX, marco: ancho, escala: s, margen: margen),
            cy: limitarEje(c.cy, minimo: limites.minY, maximo: limites.maxY, marco: alto, escala: s, margen: margen)
        )
    }

    private static func limitarEje(_ centro: Double, minimo: Double, maximo: Double, marco: Double, escala: Double, margen: Double) -> Double {
        // Si el recinto cabe entero en el marco no hay nada que arrastrar: se queda centrado.
        if (maximo - minimo) * escala <= marco { return (minimo + maximo) / 2 }
        let mitad = (marco / 2 - margen) / escala
        let inferior = minimo + mitad
        let superior = maximo - mitad
        return inferior > superior ? (minimo + maximo) / 2 : acotar(centro, inferior, superior)
    }

    /// Acerca o aleja manteniendo fijo el punto del mapa que está bajo el dedo (`fx`, `fy`).
    static func zoomAlrededor(
        _ c: Camara,
        factor: Double,
        fx: Double,
        fy: Double,
        ancho: Double,
        alto: Double,
        escalaMin: Double,
        escalaMax: Double
    ) -> Camara {
        let nueva = acotar(c.escala * factor, escalaMin, max(escalaMin, escalaMax))
        if nueva == c.escala { return c }
        let wx = pantallaAMundoX(c, fx, ancho: ancho)
        let wy = pantallaAMundoY(c, fy, alto: alto)
        return Camara(escala: nueva, cx: wx - (fx - ancho / 2) / nueva, cy: wy - (fy - alto / 2) / nueva)
    }

    /// Arrastra el mapa `dx`, `dy` puntos: el contenido sigue al dedo.
    static func moverPantalla(_ c: Camara, dx: Double, dy: Double) -> Camara {
        Camara(escala: c.escala, cx: c.cx - dx / c.escala, cy: c.cy - dy / c.escala)
    }

    /// Cámara intermedia: escala geométrica (el zoom se siente parejo) y centro lineal. `t` puede pasarse de 0...1 (resorte).
    static func interpolar(_ a: Camara, _ b: Camara, _ t: Double) -> Camara {
        let razon = b.escala / a.escala
        return Camara(
            escala: a.escala * pow(razon, t),
            cx: a.cx + (b.cx - a.cx) * t,
            cy: a.cy + (b.cy - a.cy) * t
        )
    }

    /// Cámara que encuadra un rectángulo del mapa ocupando `fraccion` del marco (para «centrar la zona»).
    static func camaraParaRect(
        _ r: LimitesMapa,
        ancho: Double,
        alto: Double,
        fraccion: Double,
        escalaMin: Double,
        escalaMax: Double
    ) -> Camara {
        let w = max(r.ancho, 1)
        let h = max(r.alto, 1)
        let escala = acotar(min(ancho * fraccion / w, alto * fraccion / h), escalaMin, max(escalaMin, escalaMax))
        return Camara(escala: escala, cx: r.cx, cy: r.cy)
    }

    /// ¿Está la cámara en el encuadre completo («Ver todo»)? Con un margen de 2 % por redondeos.
    static func estaEnEncuadre(_ c: Camara, _ enc: Camara) -> Bool { c.escala <= enc.escala * 1.02 }

    /// Rectángulo del mapa visible en el marco.
    static func rectVisible(_ c: Camara, ancho: Double, alto: Double) -> LimitesMapa {
        LimitesMapa(
            minX: pantallaAMundoX(c, 0, ancho: ancho), minY: pantallaAMundoY(c, 0, alto: alto),
            maxX: pantallaAMundoX(c, ancho, ancho: ancho), maxY: pantallaAMundoY(c, alto, alto: alto)
        )
    }

    /// Dos rectángulos del mapa se tocan.
    static func seCruzan(_ a: LimitesMapa, _ b: LimitesMapa) -> Bool {
        a.minX <= b.maxX && a.maxX >= b.minX && a.minY <= b.maxY && a.maxY >= b.minY
    }
}
