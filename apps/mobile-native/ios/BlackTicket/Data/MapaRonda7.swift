import Foundation
import CoreGraphics

// Reglas puras del MAPA de la ronda 6 del capataz (18-12-2026): un solo formato de precio, cuándo se ven los asientos y
// los letreros, cómo se distingue cada estado de asiento sin depender del color, letras de fila fijas al margen y el
// texto de una línea de la barra de compra. Nada aquí toca la interfaz: se prueba sin pantalla (`MapaRonda7Tests`).

// MARK: MAPA-R4-03 · un solo formato de precio

/// El precio que se enseña en TODO el mapa y la ficha del evento (letrero, leyenda, tarjeta de zona, lista y barra):
/// siempre con centavos, «$558.00» y «$1,227.60». Antes un precio redondo salía «$558» junto a «$1,227.60» (capataz r5).
/// El número es el de la oferta con cargos e impuestos (`allInPrice`); aquí solo se escribe, no se calcula nada.
enum PrecioFicha {

    /// «$558», «$1,227.60», «$2,455»: la misma regla que el resto de la compra.
    static func texto(_ valor: Double) -> String {
        Formato.precio(valor)
    }

    /// «$725.40 – $1,227.60»; si los dos son iguales, uno solo.
    static func rango(desde: Double, hasta: Double) -> String {
        abs(hasta - desde) < 0.005 ? texto(desde) : texto(desde) + " – " + texto(hasta)
    }

    /// «20 secciones · desde $982.80», «1 sección · $982.80» o «Agotado»: el resumen de un nivel cerrado de la lista.
    static func resumenNivel(_ nivel: CompradorNivel) -> String {
        if nivel.agotado { return "Agotado" }
        let cuantas: Int = nivel.disponibles
        if cuantas == 1 { return "1 sección · " + texto(nivel.desde) }
        return "\(cuantas) secciones · desde " + texto(nivel.desde)
    }
}

// MARK: MAPA-R4-03 · cuándo se ven los asientos y cuándo los letreros

/// Con el recinto completo el mapa es un conjunto de BLOQUES por zona, cada uno con su letrero (nombre y precio) adentro.
/// Los asientos solo se dibujan cuando se acercó el mapa; en ese momento los letreros de las zonas con asientos se
/// quitan, porque los dice la tarjeta de la zona. Así un letrero nunca queda encima de un asiento dibujado.
///
/// Todo sale de un solo número, el avance `p` de 0 a 1, que crece parejo con el zoom y con el paso de asiento en pantalla:
///  - de 0 a 0.35 el letrero de una zona con asientos se desvanece;
///  - de 0.35 a 0.55 no hay ni letrero ni asientos: se ve el bloque solo (banda muerta);
///  - de 0.55 a 1 los asientos van apareciendo.
/// La función es continua y monótona: un pellizco lento no parpadea y nunca se ven letrero y asientos a la vez.
enum VistaAsientos {
    /// Zoom (respecto al recinto completo) con el que `p` llega a 1, sumado a 1: de 1.0× a 1.6×.
    static let zoomRecorrido: Double = 0.6
    /// Paso de asiento en pantalla (pt) donde `p` deja de ser 0 y donde llega a 1.
    static let pasoInicio: Double = 5
    static let pasoPleno: Double = 16
    /// Fin del desvanecido del letrero y comienzo de los asientos.
    static let letreroFin: Double = 0.35
    static let asientosInicio: Double = 0.55
    /// Desde aquí un toque elige un asiento (además de `ReglasCamara.asientoTocable`).
    static let toqueDesde: Double = 0.75

    static func suavizar(_ t: Double) -> Double {
        let x: Double = min(max(t, 0), 1)
        return x * x * (3 - 2 * x)
    }

    /// Cuánto se acercó el mapa respecto al recinto completo (1 = completo).
    static func zoomRelativo(escala: Double, escalaEncuadre: Double) -> Double {
        escalaEncuadre > 0 ? escala / escalaEncuadre : 1
    }

    /// El avance de 0 a 1: el menor entre cuánto se acercó y qué tan grande ya se ve el paso de asiento.
    static func avance(pasoPx: Double, zoomRelativo: Double) -> Double {
        let porZoom: Double = min(max((zoomRelativo - 1) / zoomRecorrido, 0), 1)
        let porPaso: Double = min(max((pasoPx - pasoInicio) / (pasoPleno - pasoInicio), 0), 1)
        return min(porZoom, porPaso)
    }

    /// Opacidad con la que se dibujan los asientos (0 con el recinto completo).
    static func alfaAsientos(avance p: Double) -> Double {
        suavizar((p - asientosInicio) / (1 - asientosInicio))
    }

    /// Opacidad del letrero de una zona CON asientos (1 con el recinto completo, 0 en cuanto se acerca).
    static func alfaLetreroConAsientos(avance p: Double) -> Double {
        1 - suavizar(p / letreroFin)
    }

    /// ¿Se pueden tocar asientos sueltos? Solo si ya se ven y el paso permite acertar con el dedo.
    static func asientosTocables(pasoPx: Double, zoomRelativo: Double) -> Bool {
        avance(pasoPx: pasoPx, zoomRelativo: zoomRelativo) >= toqueDesde && pasoPx >= ReglasCamara.asientoTocable
    }
}

extension LetrerosMapa {
    /// Compatibilidad: ¿el letrero de una zona con asientos todavía se ve? Es la misma regla de `VistaAsientos`.
    static func visiblesConAvance(pasoPx: Double, escala: Double, escalaEncuadre: Double) -> Bool {
        let p: Double = VistaAsientos.avance(
            pasoPx: pasoPx, zoomRelativo: VistaAsientos.zoomRelativo(escala: escala, escalaEncuadre: escalaEncuadre)
        )
        return VistaAsientos.alfaLetreroConAsientos(avance: p) > 0
    }
}

// MARK: MAPA-R5-01 · estados del asiento sin depender del color

/// Los cuatro estados que ve quien compra.
enum EstadoVisualAsiento: CaseIterable {
    case libre
    case ocupado
    case apartado
    case elegido
}

/// La marca que lleva el asiento además de su color.
enum MarcaAsiento: Equatable {
    case ninguna
    /// Una raya en diagonal (ocupado).
    case tacha
    /// Dos manecillas (apartado por otra persona, de forma temporal).
    case reloj
    /// Anillo dorado grueso (lo que elegiste).
    case aro
}

/// La forma de un asiento: lo que lo distingue SIN mirar el color.
struct FormaAsiento: Equatable {
    /// Disco lleno (libre, elegido) o solo contorno (ocupado, apartado).
    let relleno: Bool
    /// Contorno de rayitas (apartado) o continuo.
    let discontinuo: Bool
    let marca: MarcaAsiento
}

enum EstiloAsiento {
    /// Contorno de un asiento ocupado: gris claro. Contra el bloque más claro de la paleta con asientos a la vista pasa
    /// de 4:1 y contra el fondo de 7:1 (prueba `MapaR7EstiloAsientoTests`).
    static let ocupado: UInt32 = 0xA9A9A9
    /// Contorno de un asiento apartado por otra persona: ámbar claro.
    static let apartado: UInt32 = 0xE6C07B
    /// Desde este diámetro (pt) el asiento lleva su marca (raya o reloj); más chico, solo el contorno.
    static let diametroDeMarca: Double = 12
    /// Lo más claro del fondo radial del mapa: contra él se mide el contraste de lo que va sobre el vacío.
    static let fondoClaro: UInt32 = 0x151413
    /// Cuánto del color de la zona queda con los asientos a la vista (peor caso: la zona elegida, 0.28).
    static let rellenoConAsientos: Double = 0.28

    static func forma(_ estado: EstadoVisualAsiento, diametro: Double) -> FormaAsiento {
        let conMarca: Bool = diametro >= diametroDeMarca
        switch estado {
        case .libre:
            return FormaAsiento(relleno: true, discontinuo: false, marca: .ninguna)
        case .ocupado:
            return FormaAsiento(relleno: false, discontinuo: false, marca: conMarca ? .tacha : .ninguna)
        case .apartado:
            return FormaAsiento(relleno: false, discontinuo: true, marca: conMarca ? .reloj : .ninguna)
        case .elegido:
            return FormaAsiento(relleno: true, discontinuo: false, marca: .aro)
        }
    }

    /// El color real del bloque de una zona cuando se ven los asientos: su relleno apenas visible sobre el fondo.
    static func bloqueConAsientos(relleno: UInt32) -> UInt32 {
        ZonasMapa.mezclar(relleno, fraccion: rellenoConAsientos, fondo: fondoClaro)
    }

    /// Diámetro de un asiento en pantalla para un paso dado (el mismo que dibuja el mapa).
    static func diametro(pasoPx: Double) -> Double {
        max(pasoPx * 0.74, 2.4)
    }

    /// Grosor del contorno de los asientos huecos.
    static func grosorDeContorno(diametro: Double) -> Double {
        max(1.4, diametro * 0.11)
    }
}

// MARK: MAPA-R5-01 · contorno de zona con contraste

enum ContornoMapa {
    /// Mínimo de contraste de la forma de un control (WCAG 1.4.11).
    static let minimo: Double = 3

    /// El contorno de una zona: su color de siempre (más claro) y, si no llega a 3:1 contra su propio bloque, cada vez más
    /// claro hasta que llegue; si ni así, la tinta oscura o la clara. Así la forma de la zona se lee aunque el color del
    /// tramo y el del bloque sean parecidos (Pista general en azul grisáceo daba 2.9:1).
    static func contorno(borde: UInt32, relleno: UInt32) -> UInt32 {
        if ZonasMapa.contraste(borde, relleno) >= minimo { return borde }
        let pasos: [Double] = [0.4, 0.55, 0.7, 0.82, 0.92]
        for f in pasos {
            let c: UInt32 = ZonasMapa.aclarar(borde, fraccion: f)
            if ZonasMapa.contraste(c, relleno) >= minimo { return c }
        }
        if ZonasMapa.contraste(PaletaMapa.tintaOscura, relleno) >= minimo { return PaletaMapa.tintaOscura }
        return PaletaMapa.tintaClara
    }
}

// MARK: MAPA-R4-05 · letra de fila fija al margen

/// Dónde va la letra de una fila. Con el mapa lejos va junto al primer asiento; al acercar, si ese lugar se sale del marco,
/// la letra se queda fija en el margen mientras la fila siga a la vista (nunca se pierde ni toca el primer asiento).
struct PuestoLetraFila: Equatable {
    let x: Double
    let y: Double
    /// `true`: está pegada al margen (se dibuja sobre una placa oscura para leerse encima de los asientos).
    let fija: Bool
}

enum LetrasFila {
    /// Distancia del centro de la letra al borde del marco cuando está fija.
    static let margen: Double = 12
    /// Media anchura de la placa oscura de la letra fija (la placa mide 20 × 20).
    static let mediaPlaca: Double = 10

    /// ¿La placa de una letra fija, centrada en `placaX`, taparía al asiento que está en `asientoX`? El asiento mide
    /// aproximadamente 0.8 de paso. Un asiento que ya salió del marco no cuenta: sobre los que pasan por debajo la placa
    /// va a propósito.
    static func placaTapaAlAsiento(placaX: Double, asientoX: Double, pasoPx: Double) -> Bool {
        let radio: Double = pasoPx * 0.4
        return asientoX - radio < placaX + mediaPlaca + 1 && asientoX + radio > placaX - mediaPlaca - 1
    }

    /// Distancia en pantalla del centro del primer asiento al centro de la letra: más que el anillo de selección.
    static func distanciaPx(pasoPx: Double) -> Double {
        max(pasoPx * 1.05, pasoPx * 0.46 + 16)
    }

    /// - Parameters:
    ///   - asientoX, asientoY: el primer asiento de la fila, en pantalla.
    ///   - ux, uy: dirección hacia afuera de la fila (vector unitario).
    ///   - finX: el último asiento de la fila (en pantalla), si se conoce.
    static func puesto(
        asientoX: Double, asientoY: Double, ux: Double, uy: Double, finX: Double?,
        pasoPx: Double, marcoAncho: Double, marcoAlto: Double
    ) -> PuestoLetraFila? {
        let d: Double = distanciaPx(pasoPx: pasoPx)
        let nx: Double = asientoX + ux * d
        let ny: Double = asientoY + uy * d
        if ny < 0 || ny > marcoAlto { return nil }
        if nx >= margen && nx <= marcoAncho - margen {
            return PuestoLetraFila(x: nx, y: ny, fija: false)
        }
        guard let fin = finX else { return nil }
        if nx < margen {
            // La fila sigue a la vista si alguno de sus extremos queda a la derecha del margen.
            if max(asientoX, fin) < margen + 6 { return nil }
            // MAPA-R6: con el primer asiento a la vista, pegado al borde, la placa lo tapaba (en el Balcón «A» cubría el
            // asiento 1): sin lugar junto a él ese renglón no lleva letra a este zoom (el asiento dice su fila al tocarlo).
            if placaTapaAlAsiento(placaX: margen, asientoX: asientoX, pasoPx: pasoPx) { return nil }
            return PuestoLetraFila(x: margen, y: ny, fija: true)
        }
        if min(asientoX, fin) > marcoAncho - margen - 6 { return nil }
        if placaTapaAlAsiento(placaX: marcoAncho - margen, asientoX: asientoX, pasoPx: pasoPx) { return nil }
        return PuestoLetraFila(x: marcoAncho - margen, y: ny, fija: true)
    }
}

// MARK: MAPA-R4-06 · barra de compra de una línea

enum TextoBarraMapa {

    /// «C7, D7», «C7–9, D7»: los asientos elegidos en el menor espacio, siempre completos. Con palco, «P3 C7».
    static func asientosCompactos(_ asientos: [AsientoElegido]) -> String {
        if asientos.isEmpty { return "" }
        var claves: [String] = []
        var grupos: [String: (palco: Int, fila: String, numeros: [String])] = [:]
        for a in asientos {
            let clave: String = "\(a.palco)|\(a.fila)"
            if grupos[clave] == nil {
                claves.append(clave)
                grupos[clave] = (a.palco, a.fila, [])
            }
            grupos[clave]?.numeros.append(a.numero)
        }
        var piezas: [String] = []
        for clave in claves {
            guard let g = grupos[clave] else { continue }
            let tramos: [String] = SeleccionAsientos.compactarNumeros(g.numeros).components(separatedBy: ", ")
            let fila: String = g.fila.trimmingCharacters(in: .whitespacesAndNewlines)
            for (k, tramo) in tramos.enumerated() {
                var pieza: String = fila + tramo
                if k == 0 && g.palco > 0 { pieza = "P\(g.palco) " + pieza }
                piezas.append(pieza)
            }
        }
        return piezas.joined(separator: ", ")
    }

    /// «2 boletos · Platea · C7, D7»: UNA línea, sin «·» colgado ni piezas vacías.
    static func linea(cantidad: Int, zona: String, asientos: [AsientoElegido]) -> String {
        var partes: [String] = [Formato.boletos(cantidad)]
        let nombre: String = zona.trimmingCharacters(in: .whitespacesAndNewlines)
        if !nombre.isEmpty { partes.append(nombre) }
        let lugares: String = asientosCompactos(asientos)
        if !lugares.isEmpty { partes.append(lugares) }
        return partes.joined(separator: " · ")
    }
}

// MARK: MAPA-R5-04 · «Elige una zona» apagado pero legible

/// El botón de la barra de compra cuando todavía no hay zona: relleno gris liso, no un contorno casi invisible. La forma
/// llega a 3:1 contra la barra y la letra a 4.5:1 contra el relleno (prueba `MapaR7BotonApagadoTests`).
enum BotonApagado {
    static let relleno: UInt32 = 0x6A6A6A
    static let tinta: UInt32 = PaletaMapa.tintaClara
}

// MARK: MAPA-R5-03 · el héroe del evento nunca queda cortado a la mitad

/// A dónde se lleva la página cuando se toca una zona o un asiento del mapa.
enum AnclaDeLaHoja: Equatable {
    /// Lo de arriba del mapa sale entero de la pantalla: el mapa queda pegado arriba, con su tarjeta debajo.
    case mapaArriba
    /// Mapa y tarjeta no caben juntos: se lleva el fondo de la tarjeta al fondo de la pantalla (la tarjeta lleva la acción).
    case hojaAbajo
}

enum FichaConMapa {
    /// Lo que mide la leyenda debajo de los controles (una o dos líneas), a ojo.
    static let altoLeyenda: Double = 64
    /// Lo que se come la barra de compra y el borde inferior.
    static let altoBarra: Double = 110

    /// Si el mapa con su leyenda y su tarjeta caben en lo que se ve, se pega el mapa arriba: el cartel de la ficha sale ENTERO
    /// de la pantalla en vez de quedar como una franja cortada (capataz r5, MAPA-R5-03). Si no caben, se lleva el fondo de la
    /// tarjeta al fondo de la pantalla; entonces el desplazamiento supera el alto del cartel y tampoco queda ninguna franja.
    static func ancla(altoMapa: Double, altoVisible: Double) -> AnclaDeLaHoja {
        let bloque: Double = altoMapa + altoLeyenda + Double(CompradorMedidas.altoHojaReservada)
        return bloque <= altoVisible - altoBarra ? .mapaArriba : .hojaAbajo
    }
}
