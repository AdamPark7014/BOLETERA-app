import SwiftUI

// Black Ticket · sistema v4 (iPhone). Tokens a mano, en UN solo archivo, porque salen de `sistema-v4/tokens.css` de la maqueta
// aprobada el 21-12-2026 y NO de `bt-mobile.tokens.json`: así las pantallas en pausa (que siguen en el sistema v2) no se mueven.
// El candado `lint:movil` exime solo a este archivo (`ARCHIVOS_DE_TOKENS_V4`); una pantalla V4 con un color suelto falla.
//
// Marfil (claro, por omisión del diseño) y Noche (oscuro). Se eligen con `piel.v4` (la piel del comprador ya sabe si es oscura).
// Mismos nombres que Android (`ui/v4/V4Paleta.kt`).

/// Los colores de un tema v4. Mismas llaves que `tokens.css`.
struct V4Colores {
    let oscuro: Bool
    /// Fondo de pantalla.
    let bg: Color
    /// Segmentados, campos y huecos.
    let bg2: Color
    /// Tarjeta: una sola capa.
    let card: Color
    /// Fila hundida dentro de una tarjeta (solo si hace falta).
    let card2: Color
    let line: Color
    let line2: Color
    let scrim: Color
    /// Títulos y cifras.
    let tx: Color
    /// Cuerpo secundario.
    let tx2: Color
    /// Metadato.
    let tx3: Color
    let txInv: Color
    /// Botón principal, boleto, barra activa (negro en Marfil, champaña en Noche).
    let ink: Color
    let ink2: Color
    /// Letra sobre `ink`.
    let onInk: Color
    /// Texto champaña legible sobre este fondo.
    let goldText: Color
    let ok: Color
    let okBg: Color
    let warn: Color
    let warnBg: Color
    let bad: Color
    let badBg: Color
    let info: Color
    let infoBg: Color
    /// Asiento ocupado en el plano.
    let seatOff: Color
    let glass: Color
    let glassLine: Color
}

enum V4Paleta {
    static let marfil = V4Colores(
        oscuro: false,
        bg: Color(hex: 0xF3F3F5), bg2: Color(hex: 0xE9E9EE), card: Color(hex: 0xFFFFFF), card2: Color(hex: 0xF7F7F9),
        line: Color(hex: 0x0B0B0F, opacidad: 0.08), line2: Color(hex: 0x0B0B0F, opacidad: 0.14), scrim: Color(hex: 0x0B0B0F, opacidad: 0.42),
        tx: Color(hex: 0x0B0B0F), tx2: Color(hex: 0x464650), tx3: Color(hex: 0x686874), txInv: Color(hex: 0xFFFFFF),
        ink: Color(hex: 0x0B0B0D), ink2: Color(hex: 0x1B1B21), onInk: Color(hex: 0xE0CFB8), goldText: Color(hex: 0x6E563C),
        ok: Color(hex: 0x0E6B44), okBg: Color(hex: 0xE3F4EC), warn: Color(hex: 0x8A4B00), warnBg: Color(hex: 0xFBEEDA),
        bad: Color(hex: 0xC42B2B), badBg: Color(hex: 0xFBE6E4), info: Color(hex: 0x2457C5), infoBg: Color(hex: 0xE5EDFB),
        seatOff: Color(hex: 0xD8DAE2),
        glass: Color(hex: 0xFFFFFF, opacidad: 0.84), glassLine: Color(hex: 0xFFFFFF, opacidad: 0.70))

    static let noche = V4Colores(
        oscuro: true,
        bg: Color(hex: 0x08080A), bg2: Color(hex: 0x1C1C22), card: Color(hex: 0x131317), card2: Color(hex: 0x1A1A20),
        line: Color(hex: 0xFFFFFF, opacidad: 0.08), line2: Color(hex: 0xFFFFFF, opacidad: 0.15), scrim: Color(hex: 0x000000, opacidad: 0.60),
        tx: Color(hex: 0xF5F5F7), tx2: Color(hex: 0xB6B6C0), tx3: Color(hex: 0x8E8E9A), txInv: Color(hex: 0x0B0B0F),
        ink: Color(hex: 0xD8C3A3), ink2: Color(hex: 0xC9B28F), onInk: Color(hex: 0x0B0B0D), goldText: Color(hex: 0xD0B896),
        ok: Color(hex: 0x4CC38A), okBg: Color(hex: 0x4CC38A, opacidad: 0.14), warn: Color(hex: 0xF5A524), warnBg: Color(hex: 0xF5A524, opacidad: 0.14),
        bad: Color(hex: 0xFF6B70), badBg: Color(hex: 0xFF6B70, opacidad: 0.14), info: Color(hex: 0x7FA9F0), infoBg: Color(hex: 0x7FA9F0, opacidad: 0.14),
        seatOff: Color(hex: 0x2A2B35),
        glass: Color(hex: 0x1A1A20, opacidad: 0.72), glassLine: Color(hex: 0xFFFFFF, opacidad: 0.10))

    /// Los colores sobre una tarjeta pintada con el degradado de un módulo (`v4SobreColor`): todo en blanco y los huecos en negro
    /// translúcido, para que el texto chico siga leyéndose.
    static let sobreColor = V4Colores(
        oscuro: true,
        bg: Color(hex: 0x08080A), bg2: Color(hex: 0x000000, opacidad: 0.26), card: Color(hex: 0x000000, opacidad: 0.18),
        card2: Color(hex: 0x000000, opacidad: 0.18),
        line: Color(hex: 0xFFFFFF, opacidad: 0.22), line2: Color(hex: 0xFFFFFF, opacidad: 0.30), scrim: Color(hex: 0x000000, opacidad: 0.60),
        tx: Color(hex: 0xFFFFFF), tx2: Color(hex: 0xFFFFFF, opacidad: 0.94), tx3: Color(hex: 0xFFFFFF, opacidad: 0.92), txInv: Color(hex: 0x0B0B0F),
        ink: Color(hex: 0xFFFFFF), ink2: Color(hex: 0xFFFFFF, opacidad: 0.86), onInk: Color(hex: 0x0B0B0D), goldText: Color(hex: 0xFFFFFF),
        ok: Color(hex: 0xFFFFFF), okBg: Color(hex: 0x000000, opacidad: 0.26), warn: Color(hex: 0xFFFFFF), warnBg: Color(hex: 0x000000, opacidad: 0.26),
        bad: Color(hex: 0xFFFFFF), badBg: Color(hex: 0x000000, opacidad: 0.26), info: Color(hex: 0xFFFFFF), infoBg: Color(hex: 0x000000, opacidad: 0.26),
        seatOff: Color(hex: 0x2A2B35),
        glass: Color(hex: 0x1A1A20, opacidad: 0.72), glassLine: Color(hex: 0xFFFFFF, opacidad: 0.10))

    static func de(oscuro: Bool) -> V4Colores { oscuro ? noche : marfil }
}

extension Piel {
    /// Los colores v4 del tema de esta piel (Noche si es oscura, Marfil si es clara).
    /// Dentro de una tarjeta de color, los que se leen sobre ella.
    var v4: V4Colores {
        guard let clave = sobre else { return V4Paleta.de(oscuro: oscura) }
        return V4Degradado.esFirma(clave) ? V4Paleta.noche : V4Paleta.sobreColor
    }
}

/// Champaña: la firma junto con el negro. 300 = letra sobre negro; 700 = texto sobre claro; 500 solo filos, anillos y glifos grandes.
enum V4Oro {
    static let c50 = Color(hex: 0xF6F0E8)
    static let c100 = Color(hex: 0xEDE2D3)
    static let c200 = Color(hex: 0xE0CFB8)
    static let c300 = Color(hex: 0xD0B896)
    static let c400 = Color(hex: 0xBCA17F)
    static let c500 = Color(hex: 0xA68A6B)
    static let c600 = Color(hex: 0x8A6F52)
    static let c700 = Color(hex: 0x6E563C)
}

/// Negro de marca (botón principal, boleto, barra activa en Marfil).
enum V4Negro {
    static let marca = Color(hex: 0x0B0B0D)
    static let boleto = Color(hex: 0x0E0C09)
}

/// Un color por módulo, solo en su tile (nunca decoración). `firma` es negro cálido con glifo champaña.
enum V4Modulos {
    static let coral = Color(hex: 0xF0503C)
    static let ambar = Color(hex: 0xEE8F00)
    static let lima = Color(hex: 0x5FA31B)
    static let esmeralda = Color(hex: 0x12A06A)
    static let turquesa = Color(hex: 0x0EA2B2)
    static let azul = Color(hex: 0x2F6BFF)
    static let violeta = Color(hex: 0x7547F5)
    static let orquidea = Color(hex: 0xB23FC4)
    static let magenta = Color(hex: 0xDB3A80)
    static let pizarra = Color(hex: 0x5B687A)
    static let firma = Color(hex: 0x17140F)
}

/// El color grande de cada módulo: pestaña activa, tarjetas de «Más», cabeceras y tarjetas de cifras. Son los mismos valores que el
/// panel web. Con texto blanco todos pasan de 4.8 a 1 en sus dos extremos.
enum V4Degradado {
    private static let pares: [String: (UInt32, UInt32)] = [
        "hoy": (0x2A2118, 0x0E0C09), "inicio": (0x2A2118, 0x0E0C09), "boletos": (0x2A2118, 0x0E0C09), "vender": (0x2A2118, 0x0E0C09),
        "eventos": (0x6D3FE0, 0x4A1FC4), "musica": (0x6D3FE0, 0x4A1FC4),
        "ordenes": (0x2563EB, 0x1539A8), "puerta": (0x2563EB, 0x1539A8), "soporte": (0x2563EB, 0x1539A8),
        "compradores": (0xC8286B, 0x8F1751),
        "calendario": (0xC93A26, 0x9C2413), "taquilla": (0xC93A26, 0x9C2413),
        "recintos": (0x0F766E, 0x075563),
        "reportes": (0x1F7A35, 0x0F5423),
        "liquidaciones": (0x13694C, 0x0B4733),
        "transferencias": (0x0B6E99, 0x084C6B),
        "reembolsos": (0xB4500F, 0x8A3A05),
        "equipo": (0x475569, 0x2F3A4A), "mas": (0x475569, 0x2F3A4A),
        "abonos": (0x3F7A1C, 0x2B5710), "cupones": (0x477F12, 0x2F5A08),
        "promotor": (0xA336B6, 0x701C82), "arte": (0xA336B6, 0x701C82),
    ]

    private static func par(_ clave: String) -> (UInt32, UInt32) { pares[clave] ?? (0x475569, 0x2F3A4A) }

    /// Negro cálido con dorado: la marca (Hoy, boletos). Lleva los colores de Noche, no los de una tarjeta de color.
    static func esFirma(_ clave: String) -> Bool { par(clave).0 == 0x2A2118 }

    static func color(_ clave: String) -> Color { Color(hex: par(clave).0) }

    static func de(_ clave: String) -> LinearGradient {
        let p: (UInt32, UInt32) = par(clave)
        return LinearGradient(colors: [Color(hex: p.0), Color(hex: p.1)], startPoint: .topLeading, endPoint: .bottomTrailing)
    }

    /// El color de un módulo sobre el fondo de la pantalla (el lavado de arriba, el subrayado): la marca va en champaña y de noche
    /// los oscuros se aclaran para que se lean sobre negro.
    static func acento(_ clave: String, oscuro: Bool) -> Color {
        if esFirma(clave) { return oscuro ? V4Oro.c400 : V4Oro.c500 }
        let hex: UInt32 = par(clave).0
        guard oscuro else { return Color(hex: hex) }
        func aclara(_ canal: UInt32) -> UInt32 { canal + UInt32(Double(255 - canal) * 0.42) }
        return Color(hex: (aclara((hex >> 16) & 0xFF) << 16) | (aclara((hex >> 8) & 0xFF) << 8) | aclara(hex & 0xFF))
    }

    /// Lo que más brilla sobre una tarjeta de color: la barra de hoy.
    static let brillo = Color(hex: 0xFFC94D)
}

/// Pone lo de adentro sobre el color de un módulo: las `V4Tarjeta` se pintan con su degradado y los textos pasan a blanco.
private struct V4SobreColor: ViewModifier {
    @Environment(\.piel) private var piel
    let clave: String

    func body(content: Content) -> some View {
        var nueva: Piel = piel
        nueva.sobre = clave
        return content.environment(\.piel, nueva)
    }
}

private struct V4ModuloClave: EnvironmentKey {
    static let defaultValue: String? = nil
}

extension EnvironmentValues {
    /// El módulo del administrador en el que se está: su color baña el fondo de arriba y pinta lo elegido (filtros, selector, subrayado).
    var v4Modulo: String? {
        get { self[V4ModuloClave.self] }
        set { self[V4ModuloClave.self] = newValue }
    }
}

extension View {
    func v4Modulo(_ clave: String?) -> some View { environment(\.v4Modulo, clave) }
    func v4SobreColor(_ clave: String) -> some View { modifier(V4SobreColor(clave: clave)) }
}

// MARK: Medidas

/// Radios del sistema v4. El tile de ícono usa el 24 % de su lado (`V4Radio.tile`).
enum V4Radio {
    static let xs: CGFloat = 8
    static let sm: CGFloat = 12
    static let md: CGFloat = 16
    static let lg: CGFloat = 22
    static let xl: CGFloat = 28
    static let xxl: CGFloat = 36
    static let tile: CGFloat = 0.24
}

/// Espacio en rejilla de 4 pt.
enum V4Espacio {
    static let s1: CGFloat = 4
    static let s2: CGFloat = 8
    static let s3: CGFloat = 12
    static let s4: CGFloat = 16
    static let s5: CGFloat = 20
    static let s6: CGFloat = 24
    static let s7: CGFloat = 28
    static let s8: CGFloat = 32
    static let s10: CGFloat = 40
    /// Margen lateral de pantalla.
    static let margen: CGFloat = 20
    /// Entre secciones.
    static let seccion: CGFloat = 28
    /// Del título de una sección a su contenido.
    static let tituloContenido: CGFloat = 12
    /// Objetivo táctil (mínimo 44).
    static let toque: CGFloat = 48
    static let toqueMinimo: CGFloat = 44
}

/// Tiempos y curvas del sistema v4 (`--ease`, `--t-1/2/3`). El resorte solo para elegir un asiento y cambiar de pestaña.
enum V4Mov {
    static let t1: Double = 0.12
    static let t2: Double = 0.22
    static let t3: Double = 0.36
    static var suave: Animation { .timingCurve(0.2, 0.8, 0.2, 1, duration: t2) }
    static var resorte: Animation { .spring(response: 0.34, dampingFraction: 0.62) }
}

// MARK: Tinte del evento

extension Color {
    /// Color por matiz, saturación y luz (HSL). `h` en grados; `s` y `l` de 0 a 1.
    init(matiz h: Double, _ s: Double, _ l: Double, opacidad: Double = 1) {
        let hh: Double = ((h.truncatingRemainder(dividingBy: 360)) + 360).truncatingRemainder(dividingBy: 360) / 60
        let c: Double = (1 - abs(2 * l - 1)) * s
        let x: Double = c * (1 - abs(hh.truncatingRemainder(dividingBy: 2) - 1))
        var r: Double = 0
        var g: Double = 0
        var b: Double = 0
        switch hh {
        case 0..<1: r = c; g = x
        case 1..<2: r = x; g = c
        case 2..<3: g = c; b = x
        case 3..<4: g = x; b = c
        case 4..<5: r = x; b = c
        default: r = c; b = x
        }
        let m: Double = l - c / 2
        self.init(.sRGB, red: r + m, green: g + m, blue: b + m, opacity: opacidad)
    }
}

/// El tinte de un evento: un solo número (el matiz del arte, 0 a 360) retiñe acento, lavado, fondo de boleto y la rampa de zonas del
/// plano (`--ev-*` y `--z-*` de `tokens.css`). Sin matiz del evento: 38, el champaña de la marca.
struct V4Tinte: Equatable {
    /// El matiz de la marca, para un evento sin arte o sin matiz calculado.
    static let matizDeMarca: Double = 38

    let matiz: Double
    let oscuro: Bool

    init(matiz: Double? = nil, oscuro: Bool) {
        let crudo: Double = matiz ?? V4Tinte.matizDeMarca
        self.matiz = crudo.isFinite ? crudo : V4Tinte.matizDeMarca
        self.oscuro = oscuro
    }

    /// Sin color del evento manda la marca: el champaña es un tono apagado. Con la saturación de un arte salía un dorado mostaza que no
    /// está en la paleta.
    private var tono: Double { V4Tinte.tono(matiz) }
    private var k: Double { V4Tinte.saturacion(matiz) }
    static func tono(_ matiz: Double) -> Double { matiz == matizDeMarca ? 34 : matiz }
    static func saturacion(_ matiz: Double) -> Double { matiz == matizDeMarca ? 0.45 : 1 }

    /// Acento: anillos, enlaces, chips activos.
    var ev: Color { oscuro ? Color(matiz: tono, 0.78 * k, 0.66) : Color(matiz: tono, 0.56 * k, 0.44) }
    /// Texto sobre lavado.
    var evInk: Color { oscuro ? Color(matiz: tono, 0.80 * k, 0.84) : Color(matiz: tono, 0.58 * k, 0.24) }
    /// Fondo de pantalla del evento.
    var evWash: Color { oscuro ? Color(matiz: tono, 0.42 * k, 0.075) : Color(matiz: tono, 0.38 * k, 0.945) }
    /// Chips y rellenos suaves.
    var evSoft: Color { oscuro ? Color(matiz: tono, 0.38 * k, 0.15) : Color(matiz: tono, 0.42 * k, 0.89) }
    /// Franja de arte y boleto.
    var evDeep: Color { oscuro ? Color(matiz: tono, 0.55 * k, 0.11) : Color(matiz: tono, 0.52 * k, 0.14) }
    /// La parte alta del degradado de una tarjeta de arte (un paso más clara que `evDeep`).
    var evDeepAlto: Color { oscuro ? Color(matiz: tono, 0.55 * k, 0.19) : Color(matiz: tono, 0.52 * k, 0.25) }
    /// Sombra teñida de la tarjeta de arte.
    var evGlow: Color { oscuro ? Color(matiz: tono, 0.80 * k, 0.50, opacidad: 0.30) : Color(matiz: tono, 0.70 * k, 0.46, opacidad: 0.38) }

    /// Los ocho pasos (saturación y luz) de `--z-0` a `--z-7` de `packages/ui/src/sistema/sistema.scss`: de la zona más cara a la más barata.
    static let pasosClaros: [(s: Double, l: Double)] = [
        (0.64, 0.22), (0.62, 0.30), (0.61, 0.38), (0.59, 0.46), (0.55, 0.58), (0.53, 0.64), (0.49, 0.72), (0.46, 0.80),
    ]
    static let pasosOscuros: [(s: Double, l: Double)] = [
        (0.86, 0.74), (0.80, 0.68), (0.72, 0.60), (0.66, 0.54), (0.58, 0.44), (0.52, 0.39), (0.46, 0.33), (0.40, 0.28),
    ]

    /// Rampa de zonas del plano: de lo más caro a lo más barato.
    var rampa: [Color] {
        (oscuro ? V4Tinte.pasosOscuros : V4Tinte.pasosClaros).map { (p: (s: Double, l: Double)) -> Color in Color(matiz: tono, p.s * k, p.l) }
    }

    /// El paso de la rampa que toca al `puesto` (0 = la más cara) entre `total` precios: del primero al último, repartidos parejo, igual
    /// que los pinta el plano. Un puesto fuera de rango cae en el extremo.
    static func paso(puesto: Int, de total: Int) -> Int {
        let ultimo: Int = pasosClaros.count - 1
        guard total > 1 else { return ultimo - 3 }
        let p: Int = min(max(puesto, 0), total - 1)
        return ultimo - Int((Double((total - 1 - p) * ultimo) / Double(total - 1)).rounded())
    }

    /// El color de una zona sabiendo cuántos precios distintos hay.
    func zona(_ puesto: Int, de total: Int) -> Color { rampa[V4Tinte.paso(puesto: puesto, de: total)] }

    /// El color de una zona sin saber cuántas hay: cinco pasos bien separados. Más zonas que colores repiten el último.
    func zona(_ puesto: Int) -> Color {
        let pasos: [Int] = [0, 2, 3, 5, 7]
        return rampa[pasos[min(max(puesto, 0), pasos.count - 1)]]
    }
}

extension V4Tinte {
    /// La rampa del plano de «Elegir lugares», de la zona más barata a la más cara, en colores `0xRRGGBB` (el plano se dibuja con
    /// enteros). El lienzo del plano es siempre oscuro, así que usa la fórmula de Noche aunque la pantalla sea clara. Sin matiz, el de la marca.
    static func rampaDelPlano(matiz: Double?) -> [UInt32] {
        let t: V4Tinte = V4Tinte(matiz: matiz, oscuro: true)
        return pasosOscuros.reversed().map { (p: (s: Double, l: Double)) -> UInt32 in hex(matiz: tono(t.matiz), p.s * saturacion(t.matiz), p.l) }
    }

    /// HSL → `0xRRGGBB` (mismas cuentas que `Color(matiz:_:_:)`).
    static func hex(matiz h: Double, _ s: Double, _ l: Double) -> UInt32 {
        let hh: Double = ((h.truncatingRemainder(dividingBy: 360)) + 360).truncatingRemainder(dividingBy: 360) / 60
        let c: Double = (1 - abs(2 * l - 1)) * s
        let x: Double = c * (1 - abs(hh.truncatingRemainder(dividingBy: 2) - 1))
        var r: Double = 0
        var g: Double = 0
        var b: Double = 0
        switch hh {
        case 0..<1: r = c; g = x
        case 1..<2: r = x; g = c
        case 2..<3: g = c; b = x
        case 3..<4: g = x; b = c
        case 4..<5: r = x; b = c
        default: r = c; b = x
        }
        let m: Double = l - c / 2
        func byte(_ v: Double) -> UInt32 { UInt32(min(255, max(0, ((v + m) * 255).rounded()))) }
        return (byte(r) << 16) | (byte(g) << 8) | byte(b)
    }
}

/// El color de una zona del plano (el plano las guarda como enteros `0xRRGGBB`): los chips de zona pintan lo mismo que el plano.
enum V4Plano {
    static func color(_ hex: UInt32) -> Color { Color(hex: hex) }
}

/// La capa «Ocupación» del 3D: de verde (casi vacía) a rojo (casi llena), las mismas paradas que pinta el visor.
enum V4Ocupacion {
    static let paradas: [Color] = [Color(hex: 0x2F855A), Color(hex: 0xA3A32C), Color(hex: 0xC2410C), Color(hex: 0xBE123C)]
}

private struct V4TinteClave: EnvironmentKey {
    static let defaultValue: V4Tinte = V4Tinte(oscuro: false)
}

extension EnvironmentValues {
    /// El tinte del evento que se está viendo (matiz de la marca si no hay uno).
    var v4Tinte: V4Tinte {
        get { self[V4TinteClave.self] }
        set { self[V4TinteClave.self] = newValue }
    }
}

// MARK: Sombras

enum V4Sombra {
    /// La tinta de las sombras claras (`#0B0B0F`) con una opacidad.
    static func tinta(_ opacidad: Double) -> Color { Color(hex: 0x0B0B0F, opacidad: opacidad) }
}

/// Sombras `sh-1/2/3` del sistema. En Noche no hay sombra clara: un filo de 1 pt y una sombra honda.
private struct V4SombraModifier: ViewModifier {
    let nivel: Int
    let radio: CGFloat
    let colores: V4Colores

    func body(content: Content) -> some View {
        if colores.oscuro {
            let opacidad: Double = nivel <= 1 ? 0 : (nivel == 2 ? 0.55 : 0.7)
            let desenfoque: CGFloat = nivel <= 1 ? 0 : (nivel == 2 ? 14 : 22)
            let desplazo: CGFloat = nivel <= 1 ? 0 : (nivel == 2 ? 10 : 18)
            let filo: Color = nivel >= 3 ? colores.line2 : colores.line
            content
                .overlay(
                    RoundedRectangle(cornerRadius: radio, style: .continuous)
                        .stroke(filo, lineWidth: 1)
                )
                .shadow(color: Color.black.opacity(opacidad), radius: desenfoque, x: 0, y: desplazo)
        } else {
            switch nivel {
            case 1:
                content
                    .shadow(color: Color(hex: 0x0B0B0F, opacidad: 0.04), radius: 0.5, x: 0, y: 1)
                    .shadow(color: Color(hex: 0x0B0B0F, opacidad: 0.04), radius: 4, x: 0, y: 2)
            case 2:
                content
                    .shadow(color: Color(hex: 0x0B0B0F, opacidad: 0.05), radius: 1, x: 0, y: 1)
                    .shadow(color: Color(hex: 0x0B0B0F, opacidad: 0.10), radius: 14, x: 0, y: 10)
            default:
                content
                    .shadow(color: Color(hex: 0x0B0B0F, opacidad: 0.06), radius: 2, x: 0, y: 2)
                    .shadow(color: Color(hex: 0x0B0B0F, opacidad: 0.20), radius: 22, x: 0, y: 18)
            }
        }
    }
}

extension View {
    /// Sombra del sistema v4 (nivel 1, 2 o 3) para una forma de esquinas `radio`.
    func v4Sombra(_ nivel: Int, radio: CGFloat = V4Radio.lg, _ colores: V4Colores) -> some View {
        modifier(V4SombraModifier(nivel: nivel, radio: radio, colores: colores))
    }
}

/// El color que elige cada organización para su tienda («#RRGGBB»), solo para su vista previa y sus muestras.
enum V4ColorDeTienda {
    private static func numero(_ hex: String) -> UInt32 { UInt32(hex.replacingOccurrences(of: "#", with: ""), radix: 16) ?? 0x171717 }

    static func color(_ hex: String) -> Color { Color(hex: numero(hex)) }

    /// Negro o blanco: el que más contraste dé encima.
    static func letra(sobre hex: String) -> Color {
        let n: UInt32 = numero(hex)
        func lineal(_ canal: UInt32) -> Double {
            let v: Double = Double(canal & 0xFF) / 255
            return v <= 0.03928 ? v / 12.92 : pow((v + 0.055) / 1.055, 2.4)
        }
        let luz: Double = 0.2126 * lineal(n >> 16) + 0.7152 * lineal(n >> 8) + 0.0722 * lineal(n)
        return 1.05 / (luz + 0.05) >= (luz + 0.05) / 0.05 ? .white : .black
    }
}
