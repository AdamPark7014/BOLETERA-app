import SwiftUI

// Reglas puras del comprador, ronda 6 del capataz (revisión R5): colores de las etiquetas que se leen a 4.5:1, y el número
// de boleto que se le enseña a una persona. Son funciones sin pantalla para probarlas (`CompradorRonda7Tests`).

// MARK: Etiquetas legibles (COMP-R5-01)

/// Los colores de módulo en hexadecimal (los mismos de `ColorModulo`), para poder medir su contraste.
enum HexModulo {
    static let oro: UInt32 = 0xC4A882
    static let azul: UInt32 = 0x3B82F6
    static let verde: UInt32 = 0x22A06B
    static let ambar: UInt32 = 0xF59E0B
    static let coral: UInt32 = 0xEF5B5B
    static let morado: UInt32 = 0x8B5CF6
    static let turquesa: UInt32 = 0x14B8A6
}

/// Una etiqueta («Música», «Agotado», «Esta semana») es el color del tema a 16 % sobre la tarjeta y el texto en ese mismo
/// color. Medido, varios no llegaban a 4.5:1 ni siquiera con la tarjeta entera a opacidad plena (el azul daba 4.05). Aquí el
/// relleno es un color PLANO (la mezcla ya hecha) y el texto se aclara lo justo hasta 4.5:1 sobre ese relleno.
enum CarteleraChipLegible {
    /// Cuánto del color del tema se mezcla en el relleno.
    static let alfaRelleno: Double = 0.16
    /// Contraste mínimo del texto de una etiqueta contra su relleno (WCAG AA para texto normal).
    static let contrasteMinimo: Double = 4.5

    /// El color de cada categoría, igual que `CarteleraEstilo.color`.
    static func hexCategoria(_ categoria: String?) -> UInt32 {
        switch (categoria ?? "").uppercased() {
        case "MUSIC": return HexModulo.oro
        case "SPORTS": return HexModulo.azul
        case "THEATER": return HexModulo.coral
        case "COMEDY": return HexModulo.ambar
        case "FESTIVAL": return HexModulo.turquesa
        case "FAMILY": return HexModulo.verde
        case "CONFERENCE": return HexModulo.morado
        case "ARTS": return HexModulo.morado
        default: return HexModulo.oro
        }
    }

    /// `color` con `alfa` de opacidad puesto sobre `fondo`, ya mezclado (`0xRRGGBB`).
    static func mezcla(_ color: UInt32, sobre fondo: UInt32, alfa: Double) -> UInt32 {
        func canal(_ c: UInt32, _ f: UInt32) -> UInt32 {
            let valor: Double = Double(f) + (Double(c) - Double(f)) * alfa
            return UInt32(min(max(valor.rounded(), 0), 255))
        }
        let r: UInt32 = canal((color >> 16) & 0xFF, (fondo >> 16) & 0xFF)
        let g: UInt32 = canal((color >> 8) & 0xFF, (fondo >> 8) & 0xFF)
        let b: UInt32 = canal(color & 0xFF, fondo & 0xFF)
        return (r << 16) | (g << 8) | b
    }

    /// El relleno plano de la etiqueta: el color al 16 % sobre el fondo de la tarjeta.
    static func relleno(color: UInt32, sobre fondo: UInt32) -> UInt32 {
        mezcla(color, sobre: fondo, alfa: alfaRelleno)
    }

    /// El color del texto: el del tema, aclarado (u oscurecido en una piel clara) hasta llegar a 4.5:1 sobre el relleno.
    static func texto(color: UInt32, sobre fondo: UInt32) -> UInt32 {
        colorLegible(base: color, sobre: relleno(color: color, sobre: fondo), minimo: contrasteMinimo)
    }

    /// Contraste real de la etiqueta (texto contra relleno), para probarlo.
    static func contraste(color: UInt32, sobre fondo: UInt32) -> Double {
        contrasteWcag(texto(color: color, sobre: fondo), relleno(color: color, sobre: fondo))
    }
}

// MARK: El boleto, en palabras de persona (COMP-R3-02)

/// Lo que se enseña de un boleto sin mostrar su código técnico («CI-CONCIERTODEP-GENERAL-001», «#CONCIERTODEP»). El código
/// completo queda para copiarlo (soporte, la puerta); a la vista va el lugar (zona, fila, asiento), el evento y la fecha.
enum BoletoLegible {

    /// Lo que se lee bajo los puntos del carrusel de boletos: dónde va la persona y que se desliza («1 de 3 · desliza»). Con un solo
    /// boleto no hay nada que deslizar y es la cadena vacía.
    static func pistaDeDeslizar(actual: Int, total: Int) -> String {
        guard total > 1 else { return "" }
        let n: Int = min(max(actual, 0), total - 1) + 1
        return "\(n) de \(total) · desliza para ver los demás"
    }

    /// «Boleto 2 de 3» o «Tu boleto». Nunca lleva un fragmento del código.
    static func titulo(numero: Int, de total: Int) -> String {
        CompradorLogica.etiquetaBoleto(numero, de: total)
    }

    /// Un número corto y legible para el renglón «Número de boleto»:
    /// - «CI-CONCIERTODEP-GENERAL-001» (varios tramos y el último es un consecutivo) → «N.º 001»;
    /// - «BLT-D899F81A…» (prefijo y una clave) → «#D899»;
    /// - sin guiones, los últimos cuatro caracteres → «#F81A»;
    /// - sin nada que mostrar → `nil`.
    static func numero(codigo: String) -> String? {
        let limpio: String = codigo.trimmingCharacters(in: .whitespacesAndNewlines)
        if limpio.isEmpty { return nil }
        let tramos: [String] = limpio.split(separator: "-").map { (t: Substring) -> String in String(t) }
        if tramos.count >= 3, let ultimo = tramos.last, esConsecutivo(ultimo) {
            return "N.º " + ultimo
        }
        if tramos.count >= 2 {
            let clave: String = tramos[1]
            return "#" + String(clave.prefix(4)).uppercased()
        }
        return "#" + String(limpio.suffix(4)).uppercased()
    }

    /// Un consecutivo: solo dígitos y corto («001», «12»).
    private static func esConsecutivo(_ texto: String) -> Bool {
        !texto.isEmpty && texto.count <= 6 && texto.allSatisfy { (c: Character) -> Bool in c.isASCII && c.isNumber }
    }

    /// El texto de un renglón es seguro de enseñar: no contiene el código técnico completo ni sus tramos largos
    /// (de 6 o más caracteres, como «CONCIERTODEP»).
    static func ocultaElCodigo(_ texto: String, codigo: String) -> Bool {
        let t: String = texto.uppercased()
        let c: String = codigo.trimmingCharacters(in: .whitespacesAndNewlines).uppercased()
        if c.isEmpty { return true }
        if t.contains(c) { return false }
        for tramo in c.split(separator: "-") where tramo.count >= 6 {
            if t.contains(String(tramo)) { return false }
        }
        return true
    }
}

// MARK: iPad: letra de lectura de 13 pt o más (COMP-R5-03, COMP-R3-04)

/// En un iPad el comprador se dibujaba con la letra de un iPhone (etiquetas de 12 pt y menos) sobre una pantalla de 11
/// pulgadas. En iPad se sube UN paso el tamaño de letra del sistema (la etiqueta de 12 pt pasa a 13 pt): se respeta lo que
/// la persona eligió (nunca se baja, nunca se toca la letra de accesibilidad) y no se llega al corte de «letra grande»
/// (escala 1.3), que reacomoda las pantallas.
enum CompradorLetraTableta {

    /// El tamaño con el que se dibuja el comprador.
    static func tamano(_ usuario: DynamicTypeSize, esTableta: Bool) -> DynamicTypeSize {
        guard esTableta else { return usuario }
        switch usuario {
        case .xSmall: return .small
        case .small: return .medium
        case .medium: return .large
        case .large: return .xLarge
        case .xLarge: return .xxLarge
        default: return usuario
        }
    }
}

// MARK: iPad: los carriles de Inicio llenan el ancho (COMP-R3-03)

/// Un carril de pósters con pocos eventos (la fila «Música» con 2) dejaba más de la mitad del panel vacío en un iPad. Si el
/// carril cabe de lado a lado SIN deslizar, se arma con la misma lista en columnas que «Más para ti» y llena el ancho; si
/// no cabe, sigue siendo el carril que se desliza (que ya llena el panel).
enum CompradorCarrilTableta {

    /// ¿El carril entero cabe en el ancho útil del panel y el panel es ancho (desde 600 pt)?
    static func enRejilla(
        cantidad: Int, anchoPanel: CGFloat, anchoTarjeta: CGFloat, separacion: CGFloat = Esp.m
    ) -> Bool {
        guard cantidad > 0, anchoPanel >= Adaptable.corteMedia else { return false }
        let util: CGFloat = max(
            0, Adaptable.anchoUtil(anchoPanel, maximo: Adaptable.anchoContenido) - 2 * Adaptable.margen
        )
        let ocupa: CGFloat = CGFloat(cantidad) * anchoTarjeta + CGFloat(cantidad - 1) * separacion
        return ocupa <= util
    }

    /// Columnas del carril en rejilla: las del panel, pero no más que eventos (2 eventos llenan 2 columnas, no 3).
    static func columnas(delPanel columnas: Int, cantidad: Int) -> Int {
        max(1, min(columnas, cantidad))
    }
}

// MARK: Boletos: el cartel del evento (COMP-R3-04)

/// La cartera del API no trae la imagen del evento: se toma de la cartelera (la misma que ve Inicio), por id y, si el id no
/// coincide, por título. Sin imagen, la tarjeta sigue llevando su cartel de tinta con la fecha.
enum BoletosCartelLogica {

    /// La clave por título: sin mayúsculas ni espacios de más.
    static func clave(titulo: String) -> String {
        "t:" + titulo.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
    }

    /// De cada evento con imagen, su ruta por id y por título (el primero con ese título gana).
    static func mapa(de eventos: [(id: String, titulo: String, imagen: String?)]) -> [String: String] {
        var resultado: [String: String] = [:]
        for evento in eventos {
            guard let imagen = evento.imagen, !imagen.isEmpty else { continue }
            resultado[evento.id] = imagen
            let porTitulo: String = clave(titulo: evento.titulo)
            if resultado[porTitulo] == nil { resultado[porTitulo] = imagen }
        }
        return resultado
    }

    /// La imagen del evento de una cartera; `nil` si la cartelera no la trae.
    static func imagen(id: String, titulo: String, en carteles: [String: String]) -> String? {
        if let porId = carteles[id] { return porId }
        return carteles[clave(titulo: titulo)]
    }

    /// Lo que decide el color del cartel de tinta: el título, así el mismo evento tiene el mismo color en cualquier aparato
    /// (el id cambia entre ambientes de prueba y el color «cambiaba según el aparato»). Sin título, el id.
    static func claveDeTinta(titulo: String, id: String) -> String {
        let limpio: String = titulo.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        return limpio.isEmpty ? id : limpio
    }

    /// Alto y ancho del cartel de la tarjeta: más grande en un panel ancho (iPad), donde la tarjeta es más ancha.
    static func medidasCartel(anchoPanel: CGFloat) -> (ancho: CGFloat, alto: CGFloat) {
        anchoPanel >= Adaptable.corteMedia ? (ancho: 92, alto: 124) : (ancho: 72, alto: 96)
    }
}

// MARK: Abonos: sin «Incluye 0 eventos» (COMP-R4-06)

extension Abonos {
    /// «Incluye 3 eventos»; `nil` si el API no dice cuántos son (cero o menos): no se enseña un dato que no es.
    static func textoEventosSiHay(_ n: Int) -> String? {
        n > 0 ? textoEventos(n) : nil
    }
}
