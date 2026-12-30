// =============================================================================
//  GENERADO · NO EDITAR A MANO
//  Fuente    : packages/ui/src/tokens/bt-mobile.tokens.json (v1.0.0, sha256 35ba196fa93b)
//  Generador : scripts/tokens/gen-mobile-tokens.mjs
//  Cambiar   : edita la fuente y corre `pnpm tokens:movil`.
//  Candado   : `pnpm tokens:movil:check` falla si este archivo no coincide con la fuente.
//  Usa `Color(hex:opacidad:)` de Temas.swift.
// =============================================================================
import SwiftUI

/// Versión de la fuente de tokens de la que salió este archivo.
let btTokensVersion = "1.0.0"

/// Dos temas, mismas llaves. Noche (oscuro) es el de omisión; Marfil (claro). Una sola marca: ya no hay
/// pieles por perfil.
struct BtColores {
    let oscuro: Bool
    let canvas: Color
    let surface1: Color
    let surface2: Color
    let surface3: Color
    let surface4: Color
    let line: Color
    let hairline: Color
    let controlLine: Color
    let text1: Color
    let text2: Color
    let text3: Color
    let textOff: Color
    let gold: Color
    let goldSoft: Color
    let goldDeep: Color
    let goldText: Color
    let goldWash: Color
    let goldFill: LinearGradient
    let onGold: Color
    let primaryFill: LinearGradient
    let onPrimary: Color
    let success: Color
    let warn: Color
    let danger: Color
    let info: Color
    let successWash: Color
    let warnWash: Color
    let dangerWash: Color
    let infoWash: Color
    let scrim: Color
    let glass: Color
    let heroFill: LinearGradient
    let heroEdge: Color
}

enum BtTemas {
    static let noche: BtColores = BtColores(
        oscuro: true,
        canvas: Color(hex: 0x050506),
        surface1: Color(hex: 0x0E0E11),
        surface2: Color(hex: 0x17171C),
        surface3: Color(hex: 0x212128),
        surface4: Color(hex: 0x2D2D36),
        line: Color(hex: 0x2A2A32),
        hairline: Color(hex: 0xFFFFFF, opacidad: 0.08),
        controlLine: Color(hex: 0x6C6C74),
        text1: Color(hex: 0xF5F5F7),
        text2: Color(hex: 0xA1A1A8),
        text3: Color(hex: 0x94949C),
        textOff: Color(hex: 0x5A5A60),
        gold: Color(hex: 0xD6B27A),
        goldSoft: Color(hex: 0xE7C993),
        goldDeep: Color(hex: 0xB08A52),
        goldText: Color(hex: 0xE7C993),
        goldWash: Color(hex: 0xD6B27A, opacidad: 0.14),
        goldFill: LinearGradient(stops: [Gradient.Stop(color: Color(hex: 0xECD09C), location: 0), Gradient.Stop(color: Color(hex: 0xD2AB6F), location: 0.55), Gradient.Stop(color: Color(hex: 0xC09757), location: 1)], startPoint: .top, endPoint: .bottom),
        onGold: Color(hex: 0x120E08),
        primaryFill: LinearGradient(stops: [Gradient.Stop(color: Color(hex: 0xECD09C), location: 0), Gradient.Stop(color: Color(hex: 0xD2AB6F), location: 0.55), Gradient.Stop(color: Color(hex: 0xC09757), location: 1)], startPoint: .top, endPoint: .bottom),
        onPrimary: Color(hex: 0x120E08),
        success: Color(hex: 0x4CC38A),
        warn: Color(hex: 0xF5A524),
        danger: Color(hex: 0xFF6B70),
        info: Color(hex: 0x6FA8DC),
        successWash: Color(hex: 0x4CC38A, opacidad: 0.14),
        warnWash: Color(hex: 0xF5A524, opacidad: 0.14),
        dangerWash: Color(hex: 0xFF6B70, opacidad: 0.14),
        infoWash: Color(hex: 0x6FA8DC, opacidad: 0.14),
        scrim: Color(hex: 0x000000, opacidad: 0.56),
        glass: Color(hex: 0x0E0E11, opacidad: 0.76),
        heroFill: LinearGradient(stops: [Gradient.Stop(color: Color(hex: 0x1E1E25), location: 0), Gradient.Stop(color: Color(hex: 0x14141A), location: 1)], startPoint: .top, endPoint: .bottom),
        heroEdge: Color(hex: 0xD6B27A, opacidad: 0.32)
    )

    static let marfil: BtColores = BtColores(
        oscuro: false,
        canvas: Color(hex: 0xF3F3F5),
        surface1: Color(hex: 0xFFFFFF, opacidad: 0.92),
        surface2: Color(hex: 0xFFFFFF),
        surface3: Color(hex: 0xE9E9EE),
        surface4: Color(hex: 0xDEDEE5),
        line: Color(hex: 0xE0E0E3),
        hairline: Color(hex: 0x0A0A0C, opacidad: 0.08),
        controlLine: Color(hex: 0x8A8A92),
        text1: Color(hex: 0x0A0A0C),
        text2: Color(hex: 0x4A4A52),
        text3: Color(hex: 0x6B6B73),
        textOff: Color(hex: 0xA9A9AF),
        gold: Color(hex: 0xD6B27A),
        goldSoft: Color(hex: 0xE7C993),
        goldDeep: Color(hex: 0xB08A52),
        goldText: Color(hex: 0x7D5F33),
        goldWash: Color(hex: 0xD6B27A, opacidad: 0.14),
        goldFill: LinearGradient(stops: [Gradient.Stop(color: Color(hex: 0xECD09C), location: 0), Gradient.Stop(color: Color(hex: 0xD2AB6F), location: 0.55), Gradient.Stop(color: Color(hex: 0xC09757), location: 1)], startPoint: .top, endPoint: .bottom),
        onGold: Color(hex: 0x120E08),
        primaryFill: LinearGradient(stops: [Gradient.Stop(color: Color(hex: 0x0A0A0C), location: 0), Gradient.Stop(color: Color(hex: 0x0A0A0C), location: 1)], startPoint: .top, endPoint: .bottom),
        onPrimary: Color(hex: 0xE7C993),
        success: Color(hex: 0x17724A),
        warn: Color(hex: 0x8F5200),
        danger: Color(hex: 0xC42B31),
        info: Color(hex: 0x2B62A8),
        successWash: Color(hex: 0x17724A, opacidad: 0.1),
        warnWash: Color(hex: 0x8F5200, opacidad: 0.1),
        dangerWash: Color(hex: 0xC42B31, opacidad: 0.09),
        infoWash: Color(hex: 0x2B62A8, opacidad: 0.1),
        scrim: Color(hex: 0x000000, opacidad: 0.56),
        glass: Color(hex: 0xFFFFFF, opacidad: 0.84),
        heroFill: LinearGradient(stops: [Gradient.Stop(color: Color(hex: 0x16161C), location: 0), Gradient.Stop(color: Color(hex: 0x0A0A0C), location: 1)], startPoint: .top, endPoint: .bottom),
        heroEdge: Color(hex: 0xD6B27A, opacidad: 0.32)
    )

    /// El tema según el modo oscuro del sistema o la preferencia del usuario (Noche es el de omisión).
    static func de(oscuro: Bool) -> BtColores { oscuro ? noche : marfil }
}

/// Los colores opacos de los dos temas como `0xRRGGBB` (sin transparencia), para lo que trabaja con números y no con
/// `Color`: las pieles (`PielHex`) y la rampa del mapa. De un degradado entran su primera (`…Inicio`) y última (`…Fin`) parada.
struct BtHexTema {
    let canvas: UInt32
    let surface2: UInt32
    let surface3: UInt32
    let surface4: UInt32
    let line: UInt32
    let controlLine: UInt32
    let text1: UInt32
    let text2: UInt32
    let text3: UInt32
    let textOff: UInt32
    let gold: UInt32
    let goldSoft: UInt32
    let goldDeep: UInt32
    let goldText: UInt32
    let goldFillInicio: UInt32
    let goldFillFin: UInt32
    let onGold: UInt32
    let primaryFillInicio: UInt32
    let primaryFillFin: UInt32
    let onPrimary: UInt32
    let success: UInt32
    let warn: UInt32
    let danger: UInt32
    let info: UInt32
    let heroFillInicio: UInt32
    let heroFillFin: UInt32
}

enum BtHex {
    static let noche = BtHexTema(
        canvas: 0x050506,
        surface2: 0x17171C,
        surface3: 0x212128,
        surface4: 0x2D2D36,
        line: 0x2A2A32,
        controlLine: 0x6C6C74,
        text1: 0xF5F5F7,
        text2: 0xA1A1A8,
        text3: 0x94949C,
        textOff: 0x5A5A60,
        gold: 0xD6B27A,
        goldSoft: 0xE7C993,
        goldDeep: 0xB08A52,
        goldText: 0xE7C993,
        goldFillInicio: 0xECD09C,
        goldFillFin: 0xC09757,
        onGold: 0x120E08,
        primaryFillInicio: 0xECD09C,
        primaryFillFin: 0xC09757,
        onPrimary: 0x120E08,
        success: 0x4CC38A,
        warn: 0xF5A524,
        danger: 0xFF6B70,
        info: 0x6FA8DC,
        heroFillInicio: 0x1E1E25,
        heroFillFin: 0x14141A
    )

    static let marfil = BtHexTema(
        canvas: 0xF3F3F5,
        surface2: 0xFFFFFF,
        surface3: 0xE9E9EE,
        surface4: 0xDEDEE5,
        line: 0xE0E0E3,
        controlLine: 0x8A8A92,
        text1: 0x0A0A0C,
        text2: 0x4A4A52,
        text3: 0x6B6B73,
        textOff: 0xA9A9AF,
        gold: 0xD6B27A,
        goldSoft: 0xE7C993,
        goldDeep: 0xB08A52,
        goldText: 0x7D5F33,
        goldFillInicio: 0xECD09C,
        goldFillFin: 0xC09757,
        onGold: 0x120E08,
        primaryFillInicio: 0x0A0A0C,
        primaryFillFin: 0x0A0A0C,
        onPrimary: 0xE7C993,
        success: 0x17724A,
        warn: 0x8F5200,
        danger: 0xC42B31,
        info: 0x2B62A8,
        heroFillInicio: 0x16161C,
        heroFillFin: 0x0A0A0C
    )

    /// La rampa dorada del mapa (de la zona más barata a la más cara) como números: la misma de `BtMapa.rampa`.
    static let mapaRampa: [UInt32] = [0x3A3326, 0x5C4D31, 0x8E7344, 0xC6A56D, 0xE9D3A3]
}

/// Puerta: la LUMINANCIA manda, no solo el matiz. Claro = deja pasar (pase, pideId); oscuro = no pases
/// (rechazo, repite). El generador comprueba claros >= 0.30 y oscuros <= 0.15, y letra/fondo >= 4.5:1.
struct BtVeredictoColor {
    let fondo: Color
    let letra: Color
}

enum BtVeredicto {
    /// Luminancia 0.41 · letra 9.22:1.
    static let pase = BtVeredictoColor(fondo: Color(hex: 0x22C55E), letra: Color(hex: 0x000000))
    /// Luminancia 0.58 · letra 12.58:1.
    static let pideId = BtVeredictoColor(fondo: Color(hex: 0xFBBF24), letra: Color(hex: 0x000000))
    /// Luminancia 0.08 · letra 8.31:1.
    static let rechazo = BtVeredictoColor(fondo: Color(hex: 0x991B1B), letra: Color(hex: 0xFFFFFF))
    /// Luminancia 0.05 · letra 10.35:1.
    static let repite = BtVeredictoColor(fondo: Color(hex: 0x334155), letra: Color(hex: 0xFFFFFF))
    /// Luminancia 0.00 · letra 12.58:1.
    static let franja = BtVeredictoColor(fondo: Color(hex: 0x000000), letra: Color(hex: 0xFBBF24))
}

/// Rampa dorada: más claro = más caro (nivel1 Galería … nivel5 Platino). La zona elegida se levanta y
/// lleva aro crema; el resto se atenúa.
enum BtMapa {
    static let nivel1 = Color(hex: 0x3A3326)
    static let nivel2 = Color(hex: 0x5C4D31)
    static let nivel3 = Color(hex: 0x8E7344)
    static let nivel4 = Color(hex: 0xC6A56D)
    static let nivel5 = Color(hex: 0xE9D3A3)
    static let rampa: [Color] = [nivel1, nivel2, nivel3, nivel4, nivel5]
    /// Un tono por zona, de la más cara a la más barata: el plano del recinto (`SOBRIOS` de la web).
    static let zonas: [Color] = [
        Color(hex: 0xA8DCCB),
        Color(hex: 0xB79CC9),
        Color(hex: 0x8FA9D6),
        Color(hex: 0xC68C94),
        Color(hex: 0x9DAA7C),
        Color(hex: 0x8A86BF),
        Color(hex: 0xA98F86),
        Color(hex: 0x6FAFC4),
    ]
    static let precioSobreOscuro = Color(hex: 0xF5F5F7)
    static let precioSobreClaro = Color(hex: 0x0B0B0C)
    static let zonaElegida = Color(hex: 0xD9B97E)
    static let aroElegida = Color(hex: 0xF5F2EB)
    static let aroAncho: CGFloat = 2.5
    static let elegidaEscala: CGFloat = 1.09
    static let zonaReposoAlfa: Double = 0.42
    static let escenario: LinearGradient = LinearGradient(stops: [Gradient.Stop(color: Color(hex: 0xF0DDB0), location: 0), Gradient.Stop(color: Color(hex: 0x9A7B49), location: 1)], startPoint: .top, endPoint: .bottom)
    static let escenarioTexto = Color(hex: 0x1A1205)
    static let pistaArriba = Color(hex: 0x7A5536)
    static let pistaAbajo = Color(hex: 0x4A3220)
}

/// El color vive SOLO en los mosaicos de módulo (fondo = matiz al 'lavado', glifo = matiz al 100 %).
/// Nunca en la barra de pestañas ni en el comprador. Cada matiz: [noche, marfil].
struct BtMatiz {
    let noche: Color
    let marfil: Color
    func de(oscuro: Bool) -> Color { oscuro ? noche : marfil }
}

enum BtModulos {
    /// Opacidad del fondo del mosaico.
    static let lavado: Double = 0.14
    static let oro = BtMatiz(noche: Color(hex: 0xD6B27A), marfil: Color(hex: 0x8A6A3A))
    static let azul = BtMatiz(noche: Color(hex: 0x7AA7FF), marfil: Color(hex: 0x2B62A8))
    static let verde = BtMatiz(noche: Color(hex: 0x4CC38A), marfil: Color(hex: 0x17724A))
    static let violeta = BtMatiz(noche: Color(hex: 0xA78BFA), marfil: Color(hex: 0x6D4FD1))
    static let coral = BtMatiz(noche: Color(hex: 0xFF7A70), marfil: Color(hex: 0xC2402F))
    static let turquesa = BtMatiz(noche: Color(hex: 0x3FC8B4), marfil: Color(hex: 0x0E7C6F))
}

/// Matiz de cada perfil: SOLO el anillo del avatar, el mosaico del cambiador y la serie 1 de las
/// gráficas. Es una llave de 'modulos'.
enum BtPerfiles {
    static let comprador: BtMatiz = BtModulos.oro
    static let admin: BtMatiz = BtModulos.azul
    static let promotor: BtMatiz = BtModulos.turquesa
    static let taquilla: BtMatiz = BtModulos.coral
    static let puerta: BtMatiz = BtModulos.violeta
}

/// Boleto: Noche con talón gold-fill; el QR siempre sobre placa blanca.
enum BtPase {
    static let fondo = Color(hex: 0x14141A)
    static let placaQr = Color(hex: 0xFFFFFF)
    static let renovacionPista = Color(hex: 0xE8E3DA)
    static let renovacionBarra = Color(hex: 0xB08A52)
    static let enVivo = Color(hex: 0x3DDC84)
}

/// Roles de letra (sp en Android = pt en iOS = px en web). familia: 'condensada' = Archivo Condensed
/// (títulos), 'texto' = Archivo (texto y cifras). peso: 400 Regular, 500 Medium, 600 SemiBold, 700
/// Bold, 800 ExtraBold. interlinea en puntos (o interlineaRazon para el veredicto). tracking en em.
/// Mayúsculas solo en veredicto, display, hero y overline; el código las aplica con uppercase(), no se
/// escriben así. Cifras tabulares siempre. Archivos de fuente: Android res/font, iOS Resources/Fonts
/// (ver licencias/).
struct BtRolLetra {
    let nombre: String
    /// Nombre PostScript de la fuente (ver `UIAppFonts` en Info.plist).
    let fuente: String
    let tamano: CGFloat
    /// Solo el veredicto: la letra crece de `tamano` a este tamaño según el ancho disponible.
    let tamanoMax: CGFloat?
    let interlinea: CGFloat
    /// Espaciado entre letras en puntos (la fuente lo da en em).
    let tracking: CGFloat
    let mayusculas: Bool
    let tabular: Bool
    /// Estilo de Dynamic Type con el que crece; `nil` = tamaño fijo (el veredicto de Puerta).
    let estiloDinamico: Font.TextStyle?

    /// Fuente lista para usar. Las cifras salen con dígitos del mismo ancho.
    var font: Font {
        let base: Font
        if let estilo = estiloDinamico {
            base = Font.custom(fuente, size: tamano, relativeTo: estilo)
        } else {
            base = Font.custom(fuente, fixedSize: tamano)
        }
        return tabular ? base.monospacedDigit() : base
    }
}

enum BtLetra {
    static let veredicto = BtRolLetra(
        nombre: "veredicto",
        fuente: "ArchivoCondensed-ExtraBold",
        tamano: 88,
        tamanoMax: 160,
        interlinea: 77.44,
        tracking: -0.44,
        mayusculas: true,
        tabular: false,
        estiloDinamico: nil
    )

    static let moneyXL = BtRolLetra(
        nombre: "moneyXL",
        fuente: "Archivo-Bold",
        tamano: 56,
        tamanoMax: nil,
        interlinea: 60,
        tracking: -0.84,
        mayusculas: false,
        tabular: true,
        estiloDinamico: .largeTitle
    )

    static let display = BtRolLetra(
        nombre: "display",
        fuente: "ArchivoCondensed-ExtraBold",
        tamano: 48,
        tamanoMax: nil,
        interlinea: 48,
        tracking: -0.48,
        mayusculas: true,
        tabular: false,
        estiloDinamico: .largeTitle
    )

    static let hero = BtRolLetra(
        nombre: "hero",
        fuente: "ArchivoCondensed-ExtraBold",
        tamano: 40,
        tamanoMax: nil,
        interlinea: 42,
        tracking: 0,
        mayusculas: true,
        tabular: false,
        estiloDinamico: .largeTitle
    )

    static let money = BtRolLetra(
        nombre: "money",
        fuente: "Archivo-Bold",
        tamano: 40,
        tamanoMax: nil,
        interlinea: 44,
        tracking: -0.4,
        mayusculas: false,
        tabular: true,
        estiloDinamico: .largeTitle
    )

    static let title = BtRolLetra(
        nombre: "title",
        fuente: "ArchivoCondensed-ExtraBold",
        tamano: 32,
        tamanoMax: nil,
        interlinea: 36,
        tracking: 0,
        mayusculas: false,
        tabular: false,
        estiloDinamico: .title
    )

    static let figure = BtRolLetra(
        nombre: "figure",
        fuente: "Archivo-Bold",
        tamano: 28,
        tamanoMax: nil,
        interlinea: 32,
        tracking: 0,
        mayusculas: false,
        tabular: true,
        estiloDinamico: .title
    )

    static let headline = BtRolLetra(
        nombre: "headline",
        fuente: "ArchivoCondensed-Bold",
        tamano: 22,
        tamanoMax: nil,
        interlinea: 28,
        tracking: 0,
        mayusculas: false,
        tabular: false,
        estiloDinamico: .title2
    )

    static let subhead = BtRolLetra(
        nombre: "subhead",
        fuente: "Archivo-SemiBold",
        tamano: 20,
        tamanoMax: nil,
        interlinea: 24,
        tracking: 0,
        mayusculas: false,
        tabular: false,
        estiloDinamico: .title3
    )

    static let body = BtRolLetra(
        nombre: "body",
        fuente: "Archivo-Regular",
        tamano: 16,
        tamanoMax: nil,
        interlinea: 24,
        tracking: 0,
        mayusculas: false,
        tabular: false,
        estiloDinamico: .body
    )

    static let bodyStrong = BtRolLetra(
        nombre: "bodyStrong",
        fuente: "Archivo-SemiBold",
        tamano: 16,
        tamanoMax: nil,
        interlinea: 22,
        tracking: 0,
        mayusculas: false,
        tabular: false,
        estiloDinamico: .body
    )

    static let callout = BtRolLetra(
        nombre: "callout",
        fuente: "Archivo-Regular",
        tamano: 14,
        tamanoMax: nil,
        interlinea: 20,
        tracking: 0,
        mayusculas: false,
        tabular: false,
        estiloDinamico: .subheadline
    )

    static let caption = BtRolLetra(
        nombre: "caption",
        fuente: "Archivo-Medium",
        tamano: 12,
        tamanoMax: nil,
        interlinea: 16,
        tracking: 0.24,
        mayusculas: false,
        tabular: false,
        estiloDinamico: .caption
    )

    static let overline = BtRolLetra(
        nombre: "overline",
        fuente: "Archivo-SemiBold",
        tamano: 12,
        tamanoMax: nil,
        interlinea: 16,
        tracking: 0.96,
        mayusculas: true,
        tabular: false,
        estiloDinamico: .caption
    )

    /// Taquilla y Puerta: +2 a estos roles y nada menor de 14. La excepción única de cifra: el cambio de la
    /// pantalla de éxito va a 72.
    static let quioscoDelta: CGFloat = 2
    static let quioscoMinimo: CGFloat = 14
    static let quioscoCambioExito: CGFloat = 72
    static let quioscoRoles: Set<String> = ["body", "bodyStrong", "callout", "caption"]

    /// Las pantallas se prueban a estas escalas del tamaño de letra del sistema (hasta 200 %).
    static let escalasDeSistema: [Double] = [1, 1.3, 2]
}

/// Rejilla de 4. Ritmo vertical: sección 32 > grupo 24 > elemento 12 > en línea 8. Margen lateral 16
/// (formularios 24).
enum BtEspacio {
    static let s0: CGFloat = 0
    static let s1: CGFloat = 4
    static let s2: CGFloat = 8
    static let s3: CGFloat = 12
    static let s4: CGFloat = 16
    static let s5: CGFloat = 20
    static let s6: CGFloat = 24
    static let s7: CGFloat = 32
    static let s8: CGFloat = 40
    static let s9: CGFloat = 48
    static let s10: CGFloat = 64
    static let margen: CGFloat = 16
    static let margenForma: CGFloat = 24
    static let seccion: CGFloat = 32
    static let grupo: CGFloat = 24
    static let elemento: CGFloat = 12
    static let enLinea: CGFloat = 8
}

/// 8 insignia · 12 miniatura y campo · 16 tarjeta y cartel · 24 héroe y KPI · 28 hoja inferior y pase
/// del boleto · pill (999) botones, chips, buscador. Los cinco primeros son los acordados; xl = 28 sale
/// de SISTEMA-V2 §3.3.
enum BtRadio {
    static let xs: CGFloat = 8
    static let sm: CGFloat = 12
    static let md: CGFloat = 16
    static let lg: CGFloat = 24
    static let xl: CGFloat = 28
    static let pill: CGFloat = 999
}

/// Alturas y zonas táctiles. Nada tocable de menos de 48. Quiosco = Taquilla y Puerta.
enum BtTamano {
    static let tactilMinimo: CGFloat = 48
    static let boton: CGFloat = 52
    static let botonQuiosco: CGFloat = 64
    static let chip: CGFloat = 40
    static let campo: CGFloat = 56
    static let fila: CGFloat = 56
    static let buscador: CGFloat = 48
    static let barraPestanas: CGFloat = 56
    static let pildoraPestanaAncho: CGFloat = 56
    static let pildoraPestanaAlto: CGFloat = 32
    static let asaHojaAncho: CGFloat = 36
    static let asaHojaAlto: CGFloat = 4
    static let iconoMeta: CGFloat = 16
    static let iconoFila: CGFloat = 20
    static let iconoAccion: CGFloat = 24
    static let iconoVacio: CGFloat = 48
}

/// Duraciones en ms; curvas cúbicas [x1, y1, x2, y2]; resorte para hojas y pulgares. Presionar = escala
/// 0.97. 'Reducir movimiento' lo vuelve un fundido de 100 ms.
enum BtMov {
    /// Duraciones en SEGUNDOS (la fuente las da en milisegundos).
    static let press: Double = 0.08
    static let fast: Double = 0.15
    static let base: Double = 0.24
    static let slow: Double = 0.36
    static let reducido: Double = 0.1

    static func standard(_ duracion: Double) -> Animation {
        .timingCurve(0.2, 0, 0, 1, duration: duracion)
    }
    static func enter(_ duracion: Double) -> Animation {
        .timingCurve(0, 0, 0, 1, duration: duracion)
    }
    static func exit(_ duracion: Double) -> Animation {
        .timingCurve(0.3, 0, 1, 1, duration: duracion)
    }

    static let presionEscala: CGFloat = 0.97
    /// El resorte de hojas, pulgares de segmentado y selección.
    static let resorte: Animation = .spring(response: 0.38, dampingFraction: 0.82)
}
