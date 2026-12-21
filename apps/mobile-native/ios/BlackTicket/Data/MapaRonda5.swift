import Foundation
import CoreGraphics

// Lógica pura del mapa y de la ficha con mapa de la ronda 4 del capataz (iOS, 14-12). Gemela de lo que Android hizo en el
// commit 042b995 (mapa a la vista, sin zona de antemano, hoja opaca, rótulos que caben dentro de su zona). Todo son
// funciones puras: se prueban sin pantalla (`MapaRonda5Tests`).

// MARK: Sin zona de antemano

extension EsperaComprador {

    /// Lo que viene elegido al abrir la ficha: NINGUNA zona (capataz r3, MAPA-R3-03 y B-02). Antes arrancaba en la primera
    /// disponible y «Comprar» ya estaba activo: se podía pagar sin haber visto dónde sentarse. Solo la lista de espera
    /// llega con zona (y sus boletos) si todavía se puede comprar; si no, sin zona y con 1 boleto.
    static func seleccionAlEntrar(
        evento: EventoCatalogo, ofertaSugerida: String?, cantidadSugerida: Int?
    ) -> (oferta: Oferta?, cantidad: Int) {
        guard let ofrecida = oferta(evento.offers, id: ofertaSugerida) else { return (nil, 1) }
        let pedida: Int = cantidad(cantidadSugerida)
        return (ofrecida, CompraZonas.ajustarCantidad(pedida, oferta: ofrecida))
    }
}

// MARK: Medidas de la ficha con mapa

extension CompradorMedidas {

    /// Alto del mapa en la ficha de una columna: el 55 % del alto de la pantalla, entre 300 y 520 pt. Con el cartel
    /// compacto y una línea de datos encima, el recinto ocupa más de 45 % de la primera pantalla (MAPA-R3-03).
    static func altoMapaEnFicha(alto: CGFloat) -> CGFloat {
        min(max(alto * 0.55, 300), 520)
    }

    /// Alto mínimo del cartel compacto (con el mapa a la vista): 120 pt; el título lo agranda si lo necesita.
    static let altoCartelCompacto: CGFloat = 120

    /// Alto reservado para la hoja de la zona cuando el mapa llena el panel (dos paneles): así el lienzo no cambia de
    /// tamaño al tocar una zona y la cámara no se vuelve a medir.
    static let altoHojaReservada: CGFloat = 184
}

// MARK: Una línea de cuándo y dónde

extension CompradorLogica {

    /// «Sáb 20 dic · 20:30 · Foro Central»: lo que dice la ficha en UNA línea bajo el cartel compacto. Las piezas vacías
    /// no dejan un «·» colgado. Sin fecha ni recinto devuelve `nil`.
    static func lineaCuandoYDonde(inicio: String?, recinto: String?, ciudad: String? = nil, zonaId: String? = nil) -> String? {
        var piezas: [String] = []
        let cuando: String = diaYHora(inicio, zona: Formato.zonaDelEvento(zonaId)).trimmingCharacters(in: .whitespacesAndNewlines)
        if !cuando.isEmpty { piezas.append(cuando) }
        let lugar: String = (recintoCorto(recinto) ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        if !lugar.isEmpty {
            piezas.append(lugar)
        } else {
            let c: String = (ciudad ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            if !c.isEmpty { piezas.append(c) }
        }
        return piezas.isEmpty ? nil : piezas.joined(separator: " · ")
    }
}

// MARK: Nombre de negocio de una zona

extension ZonasMapa {

    /// El nombre que lee una persona: «Nivel 300 · Sección 301», «Pista General». Nunca la clave interna ni
    /// «Visibilidad limitada» pegado al nombre (ese aviso tiene su propia línea).
    static func nombreDeNegocio(_ z: ZonaMapa) -> String {
        guard let oferta = z.oferta else { return z.nombre }
        let v: CompradorZona = CompradorLogica.interpretarZona(oferta)
        return v.detalle.isEmpty ? v.nivel : v.nivel + " · " + v.rotulo
    }

    /// «96 disponibles» / «1 disponible» / «1,200 disponibles»; `nil` si el API no manda cuántos quedan o ya no hay.
    static func disponiblesDeOferta(_ oferta: Oferta) -> String? {
        if oferta.agotada { return nil }
        guard let resta = oferta.remainingQuantity else { return nil }
        return textoDisponibles(resta)
    }
}

// MARK: Un rótulo solo se pone si cabe entero en su zona

/// ¿El rectángulo centrado en (cx, cy) cabe entero dentro de la figura? Se prueban las cuatro esquinas y los cuatro
/// puntos medios de los lados más el centro: un rótulo que cruza la frontera de su zona no se pone (MAPA-R3-04).
func rectanguloDentro(
    cx: Double, cy: Double, ancho: Double, alto: Double, dentro: (Double, Double) -> Bool
) -> Bool {
    let mx: Double = ancho / 2
    let my: Double = alto / 2
    let xs: [Double] = [cx - mx, cx, cx + mx]
    let ys: [Double] = [cy - my, cy, cy + my]
    for x in xs {
        for y in ys where !dentro(x, y) { return false }
    }
    return true
}

// MARK: Cuándo se ven los letreros de zona

enum LetrerosMapa {
    /// ¿Se ve el letrero de una zona? Sin asientos, siempre. Con asientos, solo mientras NO se dibujan los asientos: con el
    /// recinto completo y al acercar poco las zonas son bloques con su letrero adentro; al acercar más el letrero se
    /// desvanece y entonces aparecen los asientos (capataz r5, MAPA-R4-03: los letreros tapaban de 3 a 19 asientos por
    /// zona). La regla vive en `VistaAsientos` (`MapaRonda7.swift`); antes los letreros se quedaban hasta 1.6 veces el
    /// encuadre, encima de los puntos.
    static func visibles(conAsientos: Bool, pasoPx: Double, escala: Double, escalaEncuadre: Double) -> Bool {
        if !conAsientos { return true }
        return visiblesConAvance(pasoPx: pasoPx, escala: escala, escalaEncuadre: escalaEncuadre)
    }
}
