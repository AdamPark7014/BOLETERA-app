import SwiftUI

// Ronda 8 · piezas comunes (UI/Comun). Lo que decide cada corrección vive aquí como función pura para probarlo sin
// pantalla (`ComunRonda8Tests`); las vistas de `UI/Comun` solo leen estos valores.
//
//  - TQ6-05 / PU6-05: el marcador de los campos llega a 7:1 en los quioscos (taquilla y puerta) y a 4.5:1 en el resto.
//  - TR6-01: el relleno rojo de «Cerrar sesión» da 7:1 con letra blanca en los quioscos.
//  - ADM-R6-07 / PR6-04: «¿Cerrar sesión?» con el teléfono acostado es un diálogo centrado, no una hoja a pantalla completa.
//  - COMP-R6-02 / ADM-R6-06: colores de módulo en Mi cuenta / Ayuda / Legal, un solo avatar del admin, sin la fila de
//    «Apariencia» donde no se puede cambiar.
//  - Quioscos: ninguna letra de menos de 16 pt en los componentes comunes (sin que Admin, Promotor ni Comprador cambien).

// MARK: Quioscos y contraste

extension PielContraste {
    /// Contraste mínimo del texto en los quioscos (taquilla y puerta se leen de pie, con sol y de lejos): WCAG AAA.
    static let minimoQuiosco: Double = 7.0

    /// El contraste que pide el texto de una piel: 7:1 en los quioscos y 4.5:1 en las demás.
    static func minimo(quiosco: Bool) -> Double {
        quiosco ? minimoQuiosco : minimo
    }
}

extension Piel {
    /// ¿Es una piel de quiosco (taquilla o puerta)? Ahí el texto va a 16 pt como mínimo y a 7:1 de contraste.
    var esQuiosco: Bool {
        self == Pieles.taquilla || self == Pieles.puerta
    }
}

/// El tamaño mínimo de letra de los quioscos y cómo se aplica.
enum TamanosQuiosco {
    /// Ninguna letra de un quiosco baja de 16 pt.
    static let minimo: CGFloat = 16

    /// `base` en las pieles normales; al menos `minimo` en los quioscos.
    static func tamano(_ base: CGFloat, quiosco: Bool) -> CGFloat {
        quiosco ? max(base, minimo) : base
    }
}

extension Piel {
    /// El texto secundario (14 pt en la app; 16 en los quioscos).
    var tipoSecundario: Font {
        esQuiosco ? Tipografia.texto(TamanosQuiosco.minimo) : Tipo.secundario
    }

    /// La etiqueta (12 pt en la app; 16 en los quioscos).
    var tipoEtiqueta: Font {
        esQuiosco ? Tipografia.texto(TamanosQuiosco.minimo, .medium) : Tipo.etiqueta
    }

    /// El texto secundario en negrita (títulos de grupo, acciones de la barra).
    var tipoSecundarioNegrita: Font {
        esQuiosco ? Tipografia.texto(TamanosQuiosco.minimo, .bold) : Tipo.secundarioNegrita
    }

    /// El texto secundario en seminegrita (títulos de campo).
    var tipoSecundarioSemi: Font {
        esQuiosco ? Tipografia.texto(TamanosQuiosco.minimo, .semibold) : Tipo.secundarioSemi
    }
}

// MARK: Marcador de los campos (TQ6-05, PU6-05)

/// El color del texto de ejemplo de un campo («Correo», «Código»). El marcador del sistema valía 2.45:1 sobre el campo de la
/// taquilla; aquí sale de `tintaSuave` de la piel, aclarado u oscurecido lo justo para llegar a 7:1 en los quioscos y a 4.5:1
/// en las demás pieles, medido contra el fondo real del campo (`superficie`).
enum MarcadorDeCampo {
    static func colorHex(_ piel: Piel) -> UInt32 {
        colorLegible(
            base: piel.hex.tintaSuave,
            sobre: piel.hex.superficie,
            minimo: PielContraste.minimo(quiosco: piel.esQuiosco)
        )
    }

    /// El contraste del marcador contra el fondo del campo.
    static func contraste(_ piel: Piel) -> Double {
        contrasteWcag(colorHex(piel), piel.hex.superficie)
    }
}

extension Piel {
    /// El color del marcador de los campos de esta piel.
    var marcadorCampo: Color {
        Color(hex: MarcadorDeCampo.colorHex(self))
    }
}

// MARK: «Cerrar sesión» (TR6-01)

extension ControlesComunes {
    /// El texto blanco sobre el relleno rojo de los quioscos llega a 7:1 (con `rojoCierre` solo daba 4.98:1).
    static var rellenoCierreQuiosco: UInt32 {
        colorLegible(base: rojoCierre, sobre: 0xFFFFFF, minimo: PielContraste.minimoQuiosco)
    }

    /// El relleno del botón rojo de la hoja: `rojoCierre` en las pieles normales y el rojo oscurecido en los quioscos
    /// (que además llevan el contorno de `rojoCierre`, para que la forma del botón siga viéndose contra el fondo oscuro).
    static func rellenoCierre(quiosco: Bool) -> UInt32 {
        quiosco ? rellenoCierreQuiosco : rojoCierre
    }
}

extension Piel {
    /// El relleno del botón rojo «Cerrar sesión» de la hoja.
    var rellenoCierre: Color {
        Color(hex: ControlesComunes.rellenoCierre(quiosco: esQuiosco))
    }
}

// MARK: Diálogo de «¿Cerrar sesión?» con el teléfono acostado (ADM-R6-07, PR6-04)

enum DialogoCierre {
    /// Ancho máximo del diálogo centrado.
    static let anchoMaximo: CGFloat = 520

    /// Parte del alto disponible que puede ocupar; el resto es aire y el fondo oscurecido.
    static let fraccionDeAlto: CGFloat = 0.9

    /// Con el teléfono acostado (altura compacta) la hoja inferior ocupaba toda la pantalla casi vacía: ahí el aviso va en un
    /// diálogo centrado. En vertical y en iPad sigue siendo la hoja.
    static func usaDialogo(alturaCompacta: Bool) -> Bool {
        alturaCompacta
    }

    /// El alto máximo del diálogo: lo que cabe sin tocar los bordes. Si el texto no cabe (letra enorme) el contenido se
    /// desplaza dentro del diálogo, nunca se corta.
    static func altoMaximo(disponible: CGFloat) -> CGFloat {
        max(160, disponible * fraccionDeAlto)
    }

    /// Los botones van lado a lado cuando hay ancho de sobra y la letra no es grande.
    static func botonesEnFila(ancho: CGFloat, letraGrande: Bool) -> Bool {
        !letraGrande && ancho >= 420
    }
}

// MARK: Perfil (COMP-R6-02, ADM-R6-06)

/// Los grupos del perfil y el color de módulo de su ícono, para que Mi cuenta, Ayuda y Legal no sean tres bloques grises.
/// Los tres colores dan 3:1 o más con el glifo blanco (azul 3.68, verde 3.33, morado 4.2).
enum ColoresDelPerfil {
    static let miCuenta: Color = ColorModulo.azul
    static let ayuda: Color = ColorModulo.verde
    static let legal: Color = ColorModulo.morado
    static let baja: Color = ColorModulo.coral
}

enum PerfilFilasR8 {
    /// «Apariencia» solo aparece donde se puede cambiar (el admin, con piel clara y oscura). En las pieles de una sola
    /// variante la fila decía «Siempre oscura» sin flecha y sin hacer nada: una fila que parece botón y no lo es.
    static func muestraApariencia(perfil: Perfil) -> Bool {
        Pieles.tieneVariantes(perfil)
    }

    /// ¿Hay algo en «Mi cuenta»? Sin celular y sin Apariencia el grupo no se dibuja (un título sin filas).
    static func hayMiCuenta(perfil: Perfil, tieneCelular: Bool) -> Bool {
        tieneCelular || muestraApariencia(perfil: perfil)
    }
}

extension Perfil {
    /// El color del avatar. El admin usa SIEMPRE el cobre, también con la piel clara: antes era negro con las iniciales
    /// claras en claro y cobre en oscuro, dos avatares distintos para la misma persona. La letra blanca sobre el cobre
    /// llega a 3.25:1 (texto grande y en negrita: AA).
    var colorAvatar: Color {
        color(oscuro: true)
    }

    /// El mismo color en hexadecimal (para medir el contraste en las pruebas).
    var colorAvatarHex: UInt32 {
        switch self {
        case .admin, .comprador: return 0xA68A6B
        case .promotor: return 0x1E7A55
        case .taquilla: return 0xD9901F
        case .puerta: return 0x15803D
        }
    }
}

// MARK: Hojas con letra de accesibilidad (ADM-R7-07)

/// Con letra de accesibilidad el texto de «¿Cerrar sesión?» llenaba la hoja de 640 pt y los botones quedaban abajo, fuera de
/// la vista (comprador, puerta y taquilla; con avisos más largos que los del admin). Ahí la hoja ocupa todo el alto y los
/// botones van FIJOS debajo del texto, que es lo único que se desplaza: «Cerrar sesión» y «Cancelar» siempre se ven.
enum DetentesHojaR8 {

    /// ¿La hoja va solo a pantalla alta? Con letra de accesibilidad (cualquiera de las cinco escalas AX), sí.
    static func soloGrande(letraAccesibilidad: Bool) -> Bool {
        letraAccesibilidad
    }

    /// ¿Los botones de la hoja de cierre van fijos debajo del texto desplazable? Misma condición.
    static func botonesFijos(letraAccesibilidad: Bool) -> Bool {
        soloGrande(letraAccesibilidad: letraAccesibilidad)
    }

    /// El alto de la hoja ajustada al contenido (sin letra de accesibilidad): lo que mide, entre 200 y 640 pt.
    static func altoDeAjuste(contenido: CGFloat) -> CGFloat {
        min(max(contenido, 200), 640)
    }

    /// La letra más grande que alcanza el aviso de «¿Cerrar sesión?» (título y mensaje) en la hoja con pie fijo (ADM-R8-01).
    /// A la escala AX5 el aviso no cabe en el alto del teléfono ni achicando la hoja: el texto salía cortado a media frase
    /// sobre los botones. Hasta AX2 sigue creciendo con el sistema; más allá se queda en AX2 (los botones no se acotan).
    static let topeLetraDelAviso: DynamicTypeSize = .accessibility2

    /// Alto del desvanecido que avisa que hay más texto debajo, justo sobre el pie fijo (ADM-R8-01).
    static let altoDelDesvanecido: CGFloat = 24

    /// ¿Queda texto por ver debajo de lo que se muestra? Con el contenido completo a la vista (o ya desplazado hasta el
    /// final) NO: el desvanecido no debe tapar el último renglón. Un punto de margen absorbe redondeos de la medida.
    static func hayMasAbajo(altoContenido: CGFloat, altoVisible: CGFloat, desplazamiento: CGFloat) -> Bool {
        guard altoContenido > 0, altoVisible > 0 else { return false }
        return altoContenido - altoVisible - max(desplazamiento, 0) > 1
    }
}

// MARK: Correo del perfil con letra grande (PU7-08, TQ7-04, COMP-R7-03)

/// El correo de la cuenta en el encabezado del Perfil. Con letra grande salía «scanner@ci.exa…»: ahora puede ocupar dos
/// renglones y el corte cae en la arroba (con un espacio de ancho cero, que no se ve ni cambia lo que lee VoiceOver).
enum CorreoPerfilR8 {

    /// El espacio de ancho cero que deja cortar el renglón después de la arroba.
    static let cortePosible: String = "\u{200B}"

    /// El correo tal como se dibuja: puede cortarse después de la arroba y antes de cada punto del dominio, nunca a media palabra.
    static func paraMostrar(_ correo: String) -> String {
        guard let arroba = correo.firstIndex(of: "@") else { return correo }
        let despues: String.Index = correo.index(after: arroba)
        return String(correo[..<despues]) + cortePosible
            + String(correo[despues...]).replacingOccurrences(of: ".", with: cortePosible + ".")
    }

    /// Renglones del correo: uno con letra normal, hasta cuatro con letra grande.
    static func renglones(letraGrande: Bool) -> Int {
        letraGrande ? 4 : 1
    }
}
