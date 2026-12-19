import Foundation
import CoreGraphics

// Reglas puras del MAPA de la ronda 7 del capataz (informe de la ronda 6, 19-12-2026): el encuadre de «Elegir asientos» con
// el ancho COMPLETO de la zona, los asientos que se dibujan por su tamaño en pantalla, las letras de fila en carriles propios
// (nunca encima de un asiento), el área de toque de cada asiento y el indicador fijo del escenario. Nada aquí toca la
// interfaz: se prueba sin pantalla (`MapaRonda8Tests`), con casos numéricos de iPhone y iPad, vertical y horizontal.

// MARK: MAPA-R6-03 · «Elegir asientos» encuadra el ancho completo de la zona

/// La cámara de «Elegir asientos» y si la zona cabe en ella.
struct EncuadreDeAsientos: Equatable {
    let camara: Camara
    /// Todos los asientos de la zona (con su aire) caben a lo ancho, entre los dos carriles de las letras de fila.
    let cabeAncho: Bool
    /// La zona entera (ancho y alto) está a la vista.
    let cabeTodo: Bool
}

enum EncuadreAsientos {
    /// Paso (pt) con el que un asiento ya se puede tocar: menos que esto no se acerca ni para que quepa el ancho.
    static let pasoMinimo: Double = ReglasCamara.asientoTocable
    /// Paso (pt) cómodo para el dedo.
    static let pasoComodo: Double = ReglasCamara.asientoComodo
    /// Una zona chica (un palco de dos asientos) no se acerca más que esto: más grande no ayuda a nadie.
    static let pasoMaximo: Double = 36
    /// Si con la zona ENTERA a la vista el paso sigue siendo de al menos esto, se enseña la zona entera; si no, se prefiere
    /// el ancho completo con un paso más grande y la zona se recorre hacia arriba o abajo.
    static let pasoDeZonaEntera: Double = 16
    /// Aire arriba y abajo del marco.
    static let aireVertical: Double = 12

    /// El rectángulo de los ASIENTOS (no del contorno de la zona, que se infla y a veces no abarca los asientos de las puntas):
    /// de la primera a la última posición, más media separación de aire por lado. `nil` si no hay asientos.
    static func limites(xs: [Double], ys: [Double], paso: Double) -> LimitesMapa? {
        guard !xs.isEmpty, xs.count == ys.count else { return nil }
        var minX: Double = xs[0]
        var maxX: Double = xs[0]
        var minY: Double = ys[0]
        var maxY: Double = ys[0]
        for k in 0..<xs.count {
            minX = min(minX, xs[k])
            maxX = max(maxX, xs[k])
            minY = min(minY, ys[k])
            maxY = max(maxY, ys[k])
        }
        let aire: Double = max(paso, 0) * 0.5
        return LimitesMapa(minX: minX - aire, minY: minY - aire, maxX: maxX + aire, maxY: maxY + aire)
    }

    /// La cámara que deja a la vista el ANCHO completo de los asientos entre los carriles (`carril` pt a cada lado, donde van
    /// las letras de fila), centrada en ellos. Con la zona entera cabiendo con un paso de 16 pt o más, se enseña entera; si no,
    /// el ancho completo con un paso de al menos 14 pt (tocable) y la zona se recorre en vertical.
    ///
    /// `margenSuperior`: lo que se come por arriba la franja de la píldora «ESCENARIO» (`FranjaDelEscenario`): los asientos se
    /// encuadran en lo que queda debajo de ella y la primera fila nunca cae bajo la franja. 0 sin franja.
    static func camara(
        asientos: LimitesMapa, pasoAsiento: Double, ancho: Double, alto: Double, carril: Double,
        escalaMin: Double, escalaMax: Double, margenSuperior: Double = 0
    ) -> EncuadreDeAsientos {
        let paso: Double = max(pasoAsiento, 0.0001)
        let arriba: Double = min(max(margenSuperior, 0), max(alto / 2, 0))
        let anchoUtil: Double = max(ancho - 2 * carril, 1)
        let altoUtil: Double = max(alto - arriba - 2 * aireVertical, 1)
        let w: Double = max(asientos.ancho, 1)
        let h: Double = max(asientos.alto, 1)
        let sAncho: Double = anchoUtil / w
        let sTodo: Double = min(sAncho, altoUtil / h)
        let sMinimo: Double = pasoMinimo / paso
        let sComodo: Double = pasoComodo / paso
        let sMaximo: Double = pasoMaximo / paso
        var s: Double
        if sTodo * paso >= pasoDeZonaEntera {
            s = min(sTodo, sMaximo)
        } else {
            s = max(min(sAncho, sComodo), sMinimo)
        }
        s = min(max(s, escalaMin), max(escalaMin, escalaMax))
        let cabeAncho: Bool = w * s <= anchoUtil + 0.5
        let cabeTodo: Bool = cabeAncho && h * s <= altoUtil + 0.5
        // El centro útil queda `arriba / 2` pt más abajo que el del marco: la cámara mira ese tanto más arriba (en unidades del mapa).
        let cy: Double = asientos.cy - (arriba / 2) / s
        return EncuadreDeAsientos(camara: Camara(escala: s, cx: asientos.cx, cy: cy), cabeAncho: cabeAncho, cabeTodo: cabeTodo)
    }

    /// Dónde cae en pantalla el eje x de un asiento con una cámara dada.
    static func pantallaX(_ camara: Camara, x: Double, ancho: Double) -> Double {
        CamaraMapa.mundoAPantallaX(camara, x, ancho: ancho)
    }
}

// MARK: MAPA-R6-03 · los asientos se dibujan por su tamaño en pantalla cuando se pidió «Elegir asientos»

/// Con el recinto completo ya a un tamaño grande (iPad), «Elegir asientos» deja la cámara casi donde estaba y la regla de
/// `VistaAsientos` (que exige haberse acercado 1.6× al recinto) no dibujaba los asientos. Con el modo puesto, los asientos se
/// ven y se tocan solo por su paso en pantalla.
enum ModoDeAsientos {
    /// Cuánto se puede alejar la cámara respecto a la que se pidió antes de salir del modo (85 %).
    static let tolerancia: Double = 0.85

    /// ¿El modo sigue vigente con esta escala? `escalaDeEntrada` es la de la cámara de «Elegir asientos» (nil: sin modo).
    static func vigente(escala: Double, escalaDeEntrada: Double?) -> Bool {
        guard let entrada = escalaDeEntrada else { return false }
        return escala >= entrada * tolerancia
    }

    /// El avance de 0 a 1 que usa el dibujo. Con el modo puesto solo cuenta el paso: 0 a 5 pt, 1 desde 14 pt.
    static func avance(pasoPx: Double, zoomRelativo: Double, modo: Bool) -> Double {
        if !modo { return VistaAsientos.avance(pasoPx: pasoPx, zoomRelativo: zoomRelativo) }
        let porPaso: Double = (pasoPx - VistaAsientos.pasoInicio) / (ReglasCamara.asientoTocable - VistaAsientos.pasoInicio)
        return min(max(porPaso, 0), 1)
    }

    /// ¿Se pueden tocar asientos sueltos?
    static func asientosTocables(pasoPx: Double, zoomRelativo: Double, modo: Bool) -> Bool {
        let p: Double = avance(pasoPx: pasoPx, zoomRelativo: zoomRelativo, modo: modo)
        return p >= VistaAsientos.toqueDesde && pasoPx >= ReglasCamara.asientoTocable
    }
}

// MARK: MAPA-R6-03 · letras de fila en un carril propio

/// Las letras de fila viven en dos carriles, uno a cada lado del plano, FUERA del área de asientos: los asientos se recortan
/// al interior y la letra (con su placa) se centra en el carril. La placa nunca queda encima de un asiento, aunque se recorra
/// la zona (antes la placa fija tapaba el primer asiento, capataz r6).
enum CarrilesDeFila {
    /// Ancho de cada carril (pt): la placa mide 20 y deja 4 pt de aire por lado.
    static let ancho: Double = 28

    /// El carril de este cuadro: solo cuando se dibujan filas (paso tocable) y se ven asientos, y el marco da lugar.
    static func carril(pasoPx: Double, marcoAncho: Double, hayAsientos: Bool) -> Double {
        guard hayAsientos, pasoPx >= ReglasCamara.asientoTocable, marcoAncho >= 4 * ancho else { return 0 }
        return ancho
    }

    /// ¿Un asiento en `x` se ve dentro del interior (entre carriles)?
    static func dentroDelInterior(x: Double, marcoAncho: Double, carril: Double) -> Bool {
        x >= carril && x <= marcoAncho - carril
    }

    /// Dónde va la letra de una fila. Con el primer asiento lejos del borde, junto a él (su lugar natural, como siempre); si ese
    /// lugar cae en un carril o afuera, en el carril del lado hacia el que mira la fila. Si la fila ya no tiene ningún asiento
    /// entre los carriles, sin letra. Con `carril` 0 es la regla de siempre (`LetrasFila.puesto`).
    static func puesto(
        asientoX: Double, asientoY: Double, ux: Double, uy: Double, finX: Double?,
        pasoPx: Double, marcoAncho: Double, marcoAlto: Double, carril: Double
    ) -> PuestoLetraFila? {
        if carril <= 0 {
            return LetrasFila.puesto(
                asientoX: asientoX, asientoY: asientoY, ux: ux, uy: uy, finX: finX,
                pasoPx: pasoPx, marcoAncho: marcoAncho, marcoAlto: marcoAlto
            )
        }
        let d: Double = LetrasFila.distanciaPx(pasoPx: pasoPx)
        let nx: Double = asientoX + ux * d
        let ny: Double = asientoY + uy * d
        if ny < 0 || ny > marcoAlto { return nil }
        if dentroDelInterior(x: nx, marcoAncho: marcoAncho, carril: carril) {
            return PuestoLetraFila(x: nx, y: ny, fija: false)
        }
        let otro: Double = finX ?? asientoX
        let izquierda: Double = min(asientoX, otro)
        let derecha: Double = max(asientoX, otro)
        // La fila sigue a la vista si alguno de sus asientos queda entre los carriles.
        if derecha < carril || izquierda > marcoAncho - carril { return nil }
        let aLaIzquierda: Bool = ux < 0 || (ux == 0 && nx < marcoAncho / 2)
        let x: Double = aLaIzquierda ? carril / 2 : marcoAncho - carril / 2
        return PuestoLetraFila(x: x, y: ny, fija: true)
    }
}

// MARK: MAPA-R6-07 · cada asiento responde en un círculo de 44 pt

enum ToqueDeAsiento {
    /// Objetivo táctil mínimo (HIG): diámetro del círculo de toque de un asiento.
    static let diametroMinimo: Double = 44

    /// Radio de toque: el asiento MÁS CERCANO al dedo dentro de este radio es el que se elige. 22 pt (44 de diámetro) con
    /// asientos juntos; con asientos muy separados crece hasta 30 pt. Antes era el 60 % del paso (13 pt con paso de 22) y un
    /// dedo a 14 pt del centro no elegía nada (capataz r6: asientos de 15 a 20 pt).
    static func radio(pasoPx: Double) -> Double {
        max(diametroMinimo / 2, min(pasoPx * 0.6, 30))
    }
}

// MARK: MAPA-R6-09 · «Escenario» como indicador fijo en el borde del mapa

struct PuestoIndicadorEscenario: Equatable {
    /// Centro de la píldora en pantalla.
    let x: Double
    let y: Double
    /// Grados que se gira una flecha que apunta hacia arriba para que apunte al escenario (0 arriba, 90 derecha, 180 abajo).
    let giro: Double
    /// El escenario está fuera del marco: la flecha apunta hacia donde quedó.
    let senala: Bool
}

enum IndicadorDeEscenario {
    /// Aire entre la píldora y el borde del marco.
    static let margen: Double = 6

    /// Dónde va el indicador: sobre el escenario si se ve; si no cabe o se salió, pegado al borde más cercano a él.
    static func puesto(
        cx: Double, cy: Double, marcoAncho w: Double, marcoAlto h: Double, ancho: Double, alto: Double
    ) -> PuestoIndicadorEscenario {
        let minX: Double = margen + ancho / 2
        let maxX: Double = max(minX, w - margen - ancho / 2)
        let minY: Double = margen + alto / 2
        let maxY: Double = max(minY, h - margen - alto / 2)
        let x: Double = min(max(cx, minX), maxX)
        let y: Double = min(max(cy, minY), maxY)
        let fuera: Bool = cx < 0 || cx > w || cy < 0 || cy > h
        let dx: Double = cx - w / 2
        let dy: Double = cy - h / 2
        let giro: Double = atan2(dx, -dy) * 180 / Double.pi
        return PuestoIndicadorEscenario(x: x, y: y, giro: giro, senala: fuera)
    }
}

// MARK: MAPA-R6-12 · la zona agotada que se tocó se resalta en el mapa

enum ResaltoDeZona {
    /// Una zona agotada no se elige (la ficha suelta la zona elegida), pero la que se tocó queda marcada con el mismo contorno
    /// dorado: la tarjeta que se lee habla de ella y el mapa tiene que decir cuál es.
    static func agotadaTocada(indice: Int, zonaPastilla: Int, zonaElegida: Int, agotada: Bool) -> Bool {
        agotada && indice == zonaPastilla && indice != zonaElegida
    }
}

// MARK: MAPA-R6-01 · la zona que se elige siempre se ve

enum VisibilidadDeZona {
    /// ¿La zona cabe entera en el marco, con `margen` pt de aire por lado? Con el mapa acercado, una zona a medio ver que se
    /// toca se centra: la zona de la tarjeta no se queda cortada en el borde.
    static func cabeEnMarco(_ l: LimitesMapa, camara: Camara, ancho: Double, alto: Double, margen: Double) -> Bool {
        let x0: Double = CamaraMapa.mundoAPantallaX(camara, l.minX, ancho: ancho)
        let x1: Double = CamaraMapa.mundoAPantallaX(camara, l.maxX, ancho: ancho)
        let y0: Double = CamaraMapa.mundoAPantallaY(camara, l.minY, alto: alto)
        let y1: Double = CamaraMapa.mundoAPantallaY(camara, l.maxY, alto: alto)
        return x0 >= margen && x1 <= ancho - margen && y0 >= margen && y1 <= alto - margen
    }
}
