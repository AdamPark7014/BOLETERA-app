import Foundation
import SwiftUI

// Ronda 8c · taquilla (tanda 7b, 20-12-2026). Cada regla vive aquí como función pura para probarla sin dibujar nada
// (`TaquillaRonda8cTests`); las vistas de `UI/Taquilla` solo leen estos valores.
//
//  - TQ7-01: con la letra de accesibilidad (AX1…AX5) las fichas de monto («Exacto», «$1,000», «Otro monto») y los atajos del
//    fondo de caja ($0 / $500 / $1,000) van de una en una, a todo el ancho: ninguna cifra se parte a media cifra.
//  - TQ3-06: «Otro monto» cabe en una línea cuando la letra crece (la columna mínima de la rejilla crece con ella).
//  - TQ8-01 (tanda 7c): dentro de las hojas de dinero la rejilla se reparte con la escala ACOTADA (1.35), que es la que ven las
//    fichas; con AX2 vuelve a 3 columnas (teléfono bajo) o 2 (alto) y el teclado de «Otro monto» no baja de la barra.
//  - TQ5-11 / TQ7-06: el subtítulo de la cabecera («Caja 1 · Turno de …») no se corta: en versión corta (primer nombre) y a
//    dos renglones con el teléfono acostado; entero y la señal en su propio renglón con letra de accesibilidad.
//  - TQ7-05: «Quedan 36» nunca se parte en dos renglones (espacio sin salto).

// MARK: Fichas de monto (TQ7-01, TQ3-06)

enum TaquillaFichas {
    /// Desde esta escala de letra (AX1 = 1.65; xxxLarge = 1.35 todavía no) cada ficha ocupa un renglón completo.
    static let escalaUnaColumna: CGFloat = 1.5

    /// Hasta esta escala la rejilla de fichas conserva su ancho mínimo de siempre.
    static let escalaSinCrecer: CGFloat = 1.1

    /// ¿Las fichas van una por renglón? Con letra de accesibilidad, sí.
    static func unaColumna(escala: CGFloat) -> Bool {
        return escala >= escalaUnaColumna
    }

    /// ¿Los atajos del fondo de caja ($0, $500, $1,000) van uno bajo otro? Desde la letra grande (1.3) tres fichas en una fila
    /// ya no dejan sitio para «$1,000» sin partirlo.
    static func atajosEnColumna(escala: CGFloat) -> Bool {
        return escala >= Adaptable.letraGrande
    }

    /// La escala con la que se reparte la rejilla de fichas (TQ8-01). Dentro de las hojas de dinero (`TaquillaHojaDinero`,
    /// `acotada`) el texto de las fichas NO pasa de `tope` (`letraAcotada`: xxxLarge = 1.35) aunque el sistema vaya a AX2 o AX5:
    /// repartir con la escala del sistema las ponía en una sola columna (3 × 96 pt) y empujaba el teclado bajo la barra. Fuera de
    /// esas hojas (tarjeta del cobro, abrir caja) el texto sí crece con el sistema y la rejilla usa la escala completa.
    static func escalaDeReparto(escala: CGFloat, acotada: Bool, tope: CGFloat) -> CGFloat {
        return acotada ? min(escala, tope) : escala
    }

    /// Con pocas fichas en la rejilla compacta («Exacto · $1,000 · Otro monto» con «Otro monto» y el teclado completo), una rejilla
    /// adaptable de 70 pt cabe en 4 columnas y deja la cuarta vacía: las fichas quedaban en tres cuartos del ancho y «Otro monto»
    /// se partía en dos renglones. Con letra normal y hasta tres fichas se reparten en tantas columnas fijas como fichas haya
    /// (≥ 100 pt cada una en un teléfono de 320 pt). `nil` = rejilla adaptable de siempre.
    static func columnasFijas(cantidad: Int, compactas: Bool, escala: CGFloat) -> Int? {
        guard compactas, cantidad >= 2, cantidad <= 3, escala <= escalaSinCrecer else { return nil }
        return cantidad
    }

    /// Ancho mínimo de cada columna de la rejilla de fichas del cobro: 96 pt (70 con el teléfono acostado) con la letra
    /// normal; con la letra más grande crece con ella (×1.2 de aire) hasta la escala de accesibilidad, para que «Otro monto» y
    /// «$1,000» quepan en una línea. Con letra de accesibilidad la rejilla es de una sola columna (`unaColumna`).
    static func anchoMinimoDeColumna(compactas: Bool, escala: CGFloat) -> CGFloat {
        let base: CGFloat = compactas ? 70 : 96
        if escala <= escalaSinCrecer { return base }
        let tope: CGFloat = min(escala, escalaUnaColumna)
        return (base * tope * 1.2).rounded()
    }
}

// MARK: Cabecera de cada pestaña (TQ5-11, TQ7-06)

enum TaquillaCabeceraReglas {
    /// ¿Letra de accesibilidad (AX1…AX5)?
    static func letraDeAccesibilidad(escala: CGFloat) -> Bool {
        return escala >= TaquillaFichas.escalaUnaColumna
    }

    /// ¿La pastilla «En línea» baja a su propio renglón, bajo el título y el subtítulo? Siempre con letra de accesibilidad
    /// (compacta o no: a 68 pt «En línea» se partía en dos renglones junto al título); con letra grande solo si la cabecera
    /// no es compacta.
    static func senalApilada(escala: CGFloat, compacta: Bool) -> Bool {
        if letraDeAccesibilidad(escala: escala) { return true }
        return escala >= Adaptable.letraGrande && !compacta
    }

    /// ¿El subtítulo va en su versión corta («Caja 1 · Turno de Cajero»)? Con la cabecera compacta (teléfono acostado o letra
    /// grande) sí; con letra de accesibilidad la cabecera se apila y el subtítulo se lee entero, sin límite de renglones.
    static func subtituloCorto(escala: CGFloat, compacta: Bool) -> Bool {
        return compacta && !letraDeAccesibilidad(escala: escala)
    }

    /// Renglones del subtítulo: 2 como máximo en la versión corta (antes 1 con letra al 80 %: salía a 11-12 pt y cortado);
    /// sin límite en las demás.
    static func renglonesDelSubtitulo(escala: CGFloat, compacta: Bool) -> Int? {
        return subtituloCorto(escala: escala, compacta: compacta) ? 2 : nil
    }

    /// Renglones del título y del detalle de la tarjeta del evento en Vender (TQ8-02): 2 con la tarjeta compacta (teléfono
    /// acostado o letra grande), como siempre; sin límite con letra de accesibilidad y fuera del modo compacto, para que
    /// «sáb 19 de dic · 3:40 p. m. · Arena Ciudad» no pierda la sede detrás de «A…».
    static func renglonesDeLaTarjetaDelEvento(escala: CGFloat, compacta: Bool) -> Int? {
        if letraDeAccesibilidad(escala: escala) { return nil }
        return compacta ? 2 : nil
    }
}

// MARK: Subtítulo de la caja (TQ7-06)

enum TaquillaSubtituloCaja {
    /// El primer nombre de quien abre el turno: «Cajero de Pruebas» → «Cajero». Si el nombre es un correo, lo de antes de la
    /// arroba. Nunca queda vacío si había algo.
    static func primerNombre(_ nombre: String) -> String {
        let limpio: String = nombre.trimmingCharacters(in: .whitespacesAndNewlines)
        if limpio.isEmpty { return "" }
        if let arroba = limpio.firstIndex(of: "@") {
            let local: String = String(limpio[limpio.startIndex..<arroba])
            return local.isEmpty ? limpio : local
        }
        let palabras: [String] = limpio.components(separatedBy: CharacterSet.whitespaces)
        let primera: String = palabras.first ?? limpio
        return primera.isEmpty ? limpio : primera
    }

    /// «Caja 1 · Turno de Ana», «Caja 1 · turno abierto» (sin nombre) o «Caja 1 · cerrada». `corto`: solo el primer nombre.
    static func texto(nombreCaja: String, turnoAbierto: Bool, cajero: String, corto: Bool) -> String {
        if !turnoAbierto { return nombreCaja + " · cerrada" }
        if cajero.isEmpty { return nombreCaja + " · turno abierto" }
        let mostrado: String = corto ? primerNombre(cajero) : cajero
        if mostrado.isEmpty { return nombreCaja + " · turno abierto" }
        return nombreCaja + " · Turno de " + mostrado
    }
}

// MARK: «Quedan 36» (TQ7-05)

extension TaquillaTextos {
    /// U+00A0: el espacio que no deja partir el renglón.
    static let espacioSinSalto: String = "\u{00A0}"

    /// «Quedan 36» con espacio sin salto: «Quedan» y la cifra van siempre juntos en el mismo renglón.
    static func quedan(_ libres: Int) -> String {
        return "Quedan" + espacioSinSalto + Formato.entero(libres)
    }
}
