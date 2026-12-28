import SwiftUI

/// Colores de una piel en hexadecimal `0xRRGGBB`. Aparte de `Piel` para poder probarlos.
struct PielHex: Equatable {
    let fondo: UInt32
    let superficie: UInt32
    let borde: UInt32
    let tinta: UInt32
    let tintaSuave: UInt32
    let acento: UInt32
    let sobreAcento: UInt32
    let destacado: UInt32
    let sobreDestacado: UInt32
    let exito: UInt32
    let aviso: UInt32
    let peligro: UInt32
    let oscura: Bool
}

/// Cada perfil tiene su propia piel, para que nadie confunda la app del público con la del equipo:
/// comprador oscuro de cine, admin claro de datos, promotor verde, taquilla ámbar con letra grande
/// y puerta azul noche. Son los colores EXACTOS de Android (`ui/Temas.kt`).
struct Piel: Equatable {
    let hex: PielHex
    /// Sistema v2 (una sola marca: Noche y Marfil, oro como única acción). Hoy solo el comprador; las demás pieles
    /// siguen como estaban hasta sus fases (Puerta y Taquilla, Admin y Promotor).
    var v2: Bool = false
    /// La clave del módulo cuyo color pinta la tarjeta que envuelve a esta vista (`v4SobreColor`); nil = el tema normal.
    var sobre: String? = nil

    var fondo: Color { Color(hex: hex.fondo) }
    var superficie: Color { Color(hex: hex.superficie) }
    var borde: Color { Color(hex: hex.borde) }
    var tinta: Color { Color(hex: hex.tinta) }
    var tintaSuave: Color { Color(hex: hex.tintaSuave) }
    var acento: Color { Color(hex: hex.acento) }
    /// El dorado para TEXTO e íconos sueltos: en v2 es el acento del tema (champaña en Noche, tinta dorada en Marfil, que sí llega a
    /// contraste sobre blanco); en las demás pieles, el dorado suave de siempre.
    var doradoTexto: Color { v2 ? acento : Marca.doradoSuave }
    var sobreAcento: Color { Color(hex: hex.sobreAcento) }
    var destacado: Color { Color(hex: hex.destacado) }
    var sobreDestacado: Color { Color(hex: hex.sobreDestacado) }
    var exito: Color { Color(hex: hex.exito) }
    var aviso: Color { Color(hex: hex.aviso) }
    var peligro: Color { Color(hex: hex.peligro) }
    var oscura: Bool { hex.oscura }
    var esquema: ColorScheme { hex.oscura ? .dark : .light }
}

enum Pieles {
    /// Comprador en Noche (sistema v2, `BtTemas.noche`): canvas #050506, tarjetas #17171C, oro champaña #D6B27A como único
    /// color de acción (la letra sobre oro es #120E08). Una sola marca: ya no hay taupe cálido ni dorado apagado.
    static let comprador = Piel(hex: PielHex(
        fondo: BtHex.noche.canvas, superficie: BtHex.noche.surface2, borde: BtHex.noche.line,
        tinta: BtHex.noche.text1, tintaSuave: BtHex.noche.text2, acento: BtHex.noche.gold, sobreAcento: BtHex.noche.onGold,
        destacado: BtHex.noche.surface3, sobreDestacado: BtHex.noche.text1,
        exito: BtHex.noche.success, aviso: BtHex.noche.warn, peligro: BtHex.noche.danger, oscura: true), v2: true)

    /// Comprador en Marfil (`BtTemas.marfil`): el oro como texto es la tinta dorada #7D5F33; el botón principal es tinta.
    static let compradorMarfil = Piel(hex: PielHex(
        fondo: BtHex.marfil.canvas, superficie: BtHex.marfil.surface2, borde: BtHex.marfil.line,
        tinta: BtHex.marfil.text1, tintaSuave: BtHex.marfil.text2, acento: BtHex.marfil.goldText, sobreAcento: BtHex.marfil.surface2,
        destacado: BtHex.marfil.heroFillInicio, sobreDestacado: BtHex.noche.text1,
        exito: BtHex.marfil.success, aviso: BtHex.marfil.warn, peligro: BtHex.marfil.danger, oscura: false), v2: true)

    static let admin = Piel(hex: PielHex(
        fondo: 0xF6F3EE, superficie: 0xFFFFFF, borde: 0xE8E2D8,
        tinta: 0x141414, tintaSuave: 0x5E564C, acento: 0x141414, sobreAcento: 0xA68A6B,
        destacado: 0x000000, sobreDestacado: 0xF5F2EB,
        exito: 0x2F9E6B, aviso: 0xB86E0A, peligro: 0xC0392B, oscura: false))

    /// Admin de noche: fondo #121210 y tinta clara. El dorado pasa a ser el acento (en claro es negro con
    /// letra dorada) para que botones y enlaces sigan leyéndose; las tarjetas «destacadas» se levantan un
    /// poco sobre el fondo en vez de hundirse en negro puro. Igual a Android (`Pieles.AdminOscuro`).
    static let adminOscuro = Piel(hex: PielHex(
        fondo: 0x121210, superficie: 0x1C1B18, borde: 0x2E2C27,
        tinta: 0xF2EEE6, tintaSuave: 0xB3AB9D, acento: 0xC4A882, sobreAcento: 0x141414,
        destacado: 0x2A2721, sobreDestacado: 0xF5F2EB,
        exito: 0x5FD39B, aviso: 0xE6A94A, peligro: 0xF28B82, oscura: true))

    static let promotor = Piel(hex: PielHex(
        fondo: 0xF3F6F2, superficie: 0xFFFFFF, borde: 0xDDE6DF,
        tinta: 0x14201A, tintaSuave: 0x4F5D55, acento: 0x1E7A55, sobreAcento: 0xFFFFFF,
        destacado: 0x0F3D2B, sobreDestacado: 0xEAF5EE,
        exito: 0x1E7A55, aviso: 0xB4791A, peligro: 0xC0392B, oscura: false))

    static let taquilla = Piel(hex: PielHex(
        fondo: 0x16130F, superficie: 0x221D16, borde: 0x3A3226,
        tinta: 0xFBF6EE, tintaSuave: 0xD9CDBB, acento: 0xF2B54A, sobreAcento: 0x1A1205,
        destacado: 0x3A2C14, sobreDestacado: 0xFBF6EE,
        exito: 0x8EE3B5, aviso: 0xFFD58A, peligro: 0xFF8A80, oscura: true))

    static let puerta = Piel(hex: PielHex(
        fondo: 0x0B0F14, superficie: 0x151C24, borde: 0x1C242E,
        tinta: 0xFFFFFF, tintaSuave: 0xC8D2DE, acento: 0x4ADE80, sobreAcento: 0x0B0F14,
        destacado: 0x15803D, sobreDestacado: 0xFFFFFF,
        exito: 0x15803D, aviso: 0xB45309, peligro: 0xB91C1C, oscura: true))

    /// Piel de reposo del perfil: la clara para el admin y Noche para el comprador (su tema por omisión).
    static func de(_ perfil: Perfil) -> Piel { de(perfil, oscuro: perfil == .comprador) }

    /// Piel del perfil con la variante pedida; los perfiles de una sola piel ignoran `oscuro`.
    static func de(_ perfil: Perfil, oscuro: Bool) -> Piel {
        switch perfil {
        case .comprador: return oscuro ? comprador : compradorMarfil
        case .admin: return oscuro ? adminOscuro : admin
        case .promotor: return promotor
        case .taquilla: return taquilla
        case .puerta: return puerta
        }
    }

    /// ¿Este perfil tiene piel clara y oscura? Solo entonces el selector de Apariencia cambia algo (el admin y el comprador).
    static func tieneVariantes(_ perfil: Perfil) -> Bool { perfil == .admin || perfil == .comprador }
}

extension Color {
    /// `Color(hex: 0xA68A6B)`.
    init(hex: UInt32, opacidad: Double = 1) {
        self.init(
            .sRGB,
            red: Double((hex >> 16) & 0xFF) / 255,
            green: Double((hex >> 8) & 0xFF) / 255,
            blue: Double(hex & 0xFF) / 255,
            opacity: opacidad
        )
    }
}

/// Colores de la marca, para pantallas que no dependen de la piel (acceso, comprador).
enum Marca {
    static let dorado = Color(hex: 0xA68A6B)
    static let doradoSuave = Color(hex: 0xC4A882)
    static let negro = Color(hex: 0x000000)
    /// El oro champaña del sistema v2 (`BtTemas.noche.gold`), para lo que no lee la piel.
    static let oro = BtTemas.noche.gold
}

/// Un color propio por módulo: los íconos de pestaña nunca van en gris.
enum ColorModulo {
    static let oro = Color(hex: 0xC4A882)
    static let azul = Color(hex: 0x3B82F6)
    static let verde = Color(hex: 0x22A06B)
    static let ambar = Color(hex: 0xF59E0B)
    static let coral = Color(hex: 0xEF5B5B)
    static let morado = Color(hex: 0x8B5CF6)
    static let turquesa = Color(hex: 0x14B8A6)
}

// MARK: Entorno

private struct PielKey: EnvironmentKey {
    static let defaultValue: Piel = Pieles.comprador
}

private struct ApiKey: EnvironmentKey {
    static let defaultValue: ApiClient = ApiClient()
}

extension EnvironmentValues {
    /// La piel del perfil abierto. Todas las pantallas la leen de aquí.
    var piel: Piel {
        get { self[PielKey.self] }
        set { self[PielKey.self] = newValue }
    }

    /// El cliente del API de la sesión abierta.
    var api: ApiClient {
        get { self[ApiKey.self] }
        set { self[ApiKey.self] = newValue }
    }
}

extension Perfil {
    /// Ícono (SF Symbols) y color propios de cada interfaz: el mismo en el menú, el perfil y el cambio de interfaz.
    var icono: String {
        switch self {
        case .comprador: return "ticket.fill"
        case .admin: return "chart.bar.xaxis"
        case .promotor: return "chart.line.uptrend.xyaxis"
        case .taquilla: return "creditcard.fill"
        case .puerta: return "qrcode.viewfinder"
        }
    }

    /// Mismos colores que Android (`colorDePerfil`).
    var color: Color { color(oscuro: false) }

    /// `oscuro = true` pide el tono para fondo oscuro: el admin pasa de tinta negra a dorado.
    func color(oscuro: Bool) -> Color {
        switch self {
        case .comprador: return Color(hex: 0xA68A6B)
        case .admin: return oscuro ? Color(hex: 0xA68A6B) : Color(hex: 0x141414)
        case .promotor: return Color(hex: 0x1E7A55)
        case .taquilla: return Color(hex: 0xD9901F)
        case .puerta: return Color(hex: 0x15803D)
        }
    }
}
