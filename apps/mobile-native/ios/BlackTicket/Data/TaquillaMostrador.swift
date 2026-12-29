import SwiftUI

// Reglas de la taquilla como MOSTRADOR (iPad) y letra de quiosco. Son funciones puras: se prueban sin dibujar nada
// (`TaquillaIPadRonda7Tests`). Un iPad no es el teléfono estirado (TQ3-12): desde cierto ancho, Éxito, Corte y Entregar
// pasan a dos paneles, los botones no pasan de 420 pt y la letra de lo que se lee de pie no baja de 16 pt (TQ5-11).

enum TaquillaMostrador {
    /// Ancho libre desde el que Éxito, Corte y Entregar van en dos paneles. Es el mismo corte del Perfil
    /// (`MedidasEquipo.perfilDosColumnasDesde`): las cuatro pestañas cambian de acomodo juntas.
    static let dosPanelesDesde: CGFloat = MedidasEquipo.perfilDosColumnasDesde

    /// Ancho máximo del contenido en dos paneles (el mismo del Perfil en dos columnas y de las pestañas del promotor).
    static let anchoMaximo: CGFloat = MedidasEquipo.perfilDosColumnasMax

    /// Los botones grandes («Entregar boletos», «Nueva venta», «Retirar efectivo», «Cerrar caja») no se estiran más que
    /// esto: en un iPad quedan cerca de la mano y no cruzan la pantalla de lado a lado.
    static let anchoBoton: CGFloat = 420

    /// Ancho del panel de búsqueda de Entregar con dos paneles: de 320 pt (el del teléfono acostado) a 380 pt.
    static let panelDeBusquedaMin: CGFloat = 320
    static let panelDeBusquedaMax: CGFloat = 380

    /// Ninguna letra de lo que se lee de pie baja de aquí.
    static let letraMinima: CGFloat = 16

    /// El aviso clave del éxito («Cobra en la terminal…», «Entrega el cambio…»): 20 pt, la escala más cercana a «18 o más».
    static let letraDeAviso: CGFloat = 20

    /// Separación mínima entre un botón de acción normal y uno que destruye o cierra algo (TQ5-05).
    static let separacionDeDestructivo: CGFloat = 32

    /// ¿Va en dos paneles? Con letra grande del sistema nunca (cada panel quedaría muy angosto): una columna.
    static func dosPaneles(ancho: CGFloat, letraGrande: Bool) -> Bool {
        return MedidasEquipo.perfilEnDosColumnas(ancho: ancho, letraGrande: letraGrande)
    }

    /// El Corte en dos paneles solo con el iPad acostado: de pie (más alto que ancho) va en UNA columna que ocupa todo el ancho libre,
    /// como en Android (21-12-2026). Con letra grande o en un teléfono, una columna como siempre.
    static func corteEnDosPaneles(ancho: CGFloat, alto: CGFloat, letraGrande: Bool) -> Bool {
        return dosPaneles(ancho: ancho, letraGrande: letraGrande) && ancho > alto
    }

    /// El ancho máximo de la columna de una pestaña: 640 en una columna, 1040 en dos paneles.
    static func anchoDeColumna(dosPaneles: Bool) -> CGFloat {
        return dosPaneles ? anchoMaximo : MedidasEquipo.perfilMax
    }

    /// El panel del buscador de Entregar: el 38 % del ancho libre, entre 320 y 380 pt. En un iPad de pie (724 pt libres)
    /// son 320 y la lista conserva 403 pt; acostado (1084 pt) son 380 y la lista queda con 703.
    static func anchoPanelDeBusqueda(ancho: CGFloat) -> CGFloat {
        return min(panelDeBusquedaMax, max(panelDeBusquedaMin, ancho * 0.38))
    }

    /// El ancho de un botón grande: lo que hay, sin pasar de `anchoBoton`.
    static func anchoDeBoton(disponible: CGFloat) -> CGFloat {
        return max(0, min(disponible, anchoBoton))
    }

    /// La hoja de confirmar la entrega va a pantalla casi completa (`.large`) con letra grande o en un iPad (clase de ancho
    /// regular): con media hoja la tarjeta del folio quedaba tapada por el botón (TQ4-10). En un teléfono con letra normal
    /// puede quedarse en media hoja.
    static func hojaDeEntregaGrande(letraGrande: Bool, anchoRegular: Bool) -> Bool {
        return letraGrande || anchoRegular
    }

    /// ¿La letra de este tamaño cumple la regla de quiosco? (la escala de la app solo tiene 12, 14, 16, 20, 24, 28, 48).
    static func cumpleLetraDeQuiosco(_ tamano: CGFloat) -> Bool {
        return TamanoTipo.masCercano(a: tamano).rawValue >= letraMinima
    }
}

// MARK: Folio legible

/// El folio de una orden para leerlo en voz alta y compararlo con el boleto (TQ5-08): en mayúsculas, sin guion bajo y en
/// bloques de 4 caracteres separados por un espacio fino. Los prefijos cortos de solo letras del principio («ORD», «CI»)
/// quedan aparte y el resto se reparte en bloques de 4.
///
/// «ORD-MPOWORW_YJDE» → «ORD MPOW ORWY JDE»; «CI-ORD-0023» → «CI ORD 0023». Solo cambia lo que se ve: lo que se busca
/// y se manda al servidor sigue siendo el folio original.
enum TaquillaFolio {
    /// U+2009, el espacio fino: separa los bloques sin abrir un hueco como el de un espacio normal.
    static let espacioFino: String = "\u{2009}"

    /// El tamaño de cada bloque.
    static let tamanoDeBloque = 4

    private static func soloLetras(_ trozo: String) -> Bool {
        return !trozo.isEmpty && trozo.allSatisfy { (c: Character) -> Bool in c.isLetter }
    }

    static func legible(_ folio: String) -> String {
        let limpio: String = folio.trimmingCharacters(in: .whitespacesAndNewlines).uppercased()
        if limpio.isEmpty { return "" }
        var trozos: [String] = limpio
            .components(separatedBy: CharacterSet(charactersIn: "-_ "))
            .filter { (t: String) -> Bool in !t.isEmpty }
        if trozos.isEmpty { return limpio }

        // Prefijos: trozos cortos de solo letras al principio, siempre que quede algo detrás.
        var prefijos: [String] = []
        while trozos.count > 1 && trozos[0].count <= tamanoDeBloque && soloLetras(trozos[0]) {
            prefijos.append(trozos[0])
            trozos.removeFirst()
        }

        let cuerpo: String = trozos.joined()
        var bloques: [String] = []
        var actual: String = ""
        for letra in cuerpo {
            actual.append(letra)
            if actual.count == tamanoDeBloque {
                bloques.append(actual)
                actual = ""
            }
        }
        if !actual.isEmpty { bloques.append(actual) }

        return (prefijos + bloques).joined(separator: espacioFino)
    }

    /// Con letra grande: los bloques de dos en dos, unidos para que el renglón solo se parta entre parejas («ORD WTD2 / XE3Y FCH8»).
    static func enPares(_ folio: String) -> String {
        let bloques: [String] = legible(folio).components(separatedBy: espacioFino)
        let pares: [String] = stride(from: 0, to: bloques.count, by: 2).map { (i: Int) -> String in
            bloques[i..<min(i + 2, bloques.count)].joined(separator: "\u{00A0}")
        }
        return pares.joined(separator: " ")
    }

    /// Lo que lee VoiceOver: bloque por bloque, con una pausa entre ellos.
    static func paraVoz(_ folio: String) -> String {
        return legible(folio).replacingOccurrences(of: espacioFino, with: ", ")
    }
}

// MARK: Textos del mostrador

extension TaquillaTextos {
    /// Filtro de Entregar (TQ5-07): dice cuál está activo. Con el filtro puesto: «Mostrando solo: Función de hoy».
    static func estadoDelFiltro(soloFuncion: Bool, titulo: String) -> String {
        if soloFuncion { return "Mostrando solo: " + titulo }
        return "Mostrando todas las funciones"
    }

    /// El botón del filtro: lo que pasa al tocarlo. No cambia nunca de nombre (el capturador y VoiceOver lo buscan así).
    static func accionDelFiltro(soloFuncion: Bool) -> String {
        return soloFuncion ? "Ver todas" : "Solo esta"
    }

    /// Turno retomado (TQ5-05): la tarjeta que dice cuánto efectivo hay en la caja y desde cuándo. `nil` si todavía no
    /// llega el resumen del servidor (no se inventa una cifra).
    static let etiquetaEnCaja = "Efectivo que debe haber en la caja"
    static let etiquetaFondo = "Fondo con el que empezó"

    /// «Desde las 5:04 p. m.» / «Desde vie 11 dic 5:04 p. m.» (la misma frase del Corte).
    static func desdeDelTurnoRetomado(inicio: String?, ahora: Date = Date()) -> String {
        return desdeCuando(inicio: inicio, ahora: ahora)
    }

    /// Retomar turno: el aviso de la zona de peligro, encima de «Cerrar ese turno…».
    static let zonaDePeligroRetomado = "Si ese turno ya no es tuyo, ciérralo: vas a contar el efectivo y después abres uno nuevo."

    /// Retomar turno: lo que pasa si se sigue con él (las cifras van en la tarjeta de arriba, no en este renglón).
    static let ventasSeSuman = "Lo que vendas se suma a ese corte."
}
