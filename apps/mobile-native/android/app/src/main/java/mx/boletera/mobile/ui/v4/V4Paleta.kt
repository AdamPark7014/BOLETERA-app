// =============================================================================
//  GENERADO · NO EDITAR A MANO
//  Fuente    : apps/mobile-native/android/scripts/tokens-v4.json (v4.1.0)
//  Generador : apps/mobile-native/android/scripts/gen-tokens-v4.mjs
//  Cambiar   : edita la fuente y corre `node apps/mobile-native/android/scripts/gen-tokens-v4.mjs`.
// =============================================================================
package mx.boletera.mobile.ui.v4

import androidx.compose.ui.graphics.Color

/** Versión de la fuente de la que salió este archivo. */
const val V4_TOKENS_VERSION = "4.1.0"

/** Marfil (claro, por omisión) y Noche (oscuro), con las mismas llaves. Black Ticket · sistema v4 (21-12-2026): sistema-v4/tokens.css de la maqueta. Marfil (claro, por omisión) y Noche (oscuro). */
object V4Paleta {
    val Marfil = V4Colores(
        oscuro = false,
        bg = Color(0xFFF3F3F5),
        bg2 = Color(0xFFE9E9EE),
        card = Color(0xFFFFFFFF),
        card2 = Color(0xFFF7F7F9),
        line = Color(0x140B0B0F),
        line2 = Color(0x240B0B0F),
        scrim = Color(0x6B0B0B0F),
        tx = Color(0xFF0B0B0F),
        tx2 = Color(0xFF464650),
        tx3 = Color(0xFF686874),
        txInv = Color(0xFFFFFFFF),
        ink = Color(0xFF0B0B0D),
        ink2 = Color(0xFF1B1B21),
        onInk = Color(0xFFE0CFB8),
        goldText = Color(0xFF6E563C),
        ok = Color(0xFF0E6B44),
        okBg = Color(0xFFE3F4EC),
        warn = Color(0xFF8A4B00),
        warnBg = Color(0xFFFBEEDA),
        bad = Color(0xFFC42B2B),
        badBg = Color(0xFFFBE6E4),
        info = Color(0xFF2457C5),
        infoBg = Color(0xFFE5EDFB),
        seatOff = Color(0xFFD8DAE2),
        glass = Color(0xD6FFFFFF),
        glassLine = Color(0xB3FFFFFF),
    )

    val Noche = V4Colores(
        oscuro = true,
        bg = Color(0xFF08080A),
        bg2 = Color(0xFF1C1C22),
        card = Color(0xFF131317),
        card2 = Color(0xFF1A1A20),
        line = Color(0x14FFFFFF),
        line2 = Color(0x26FFFFFF),
        scrim = Color(0x99000000),
        tx = Color(0xFFF5F5F7),
        tx2 = Color(0xFFB6B6C0),
        tx3 = Color(0xFF8E8E9A),
        txInv = Color(0xFF0B0B0F),
        ink = Color(0xFFD8C3A3),
        ink2 = Color(0xFFC9B28F),
        onInk = Color(0xFF0B0B0D),
        goldText = Color(0xFFD0B896),
        ok = Color(0xFF4CC38A),
        okBg = Color(0x244CC38A),
        warn = Color(0xFFF5A524),
        warnBg = Color(0x24F5A524),
        bad = Color(0xFFFF6B70),
        badBg = Color(0x24FF6B70),
        info = Color(0xFF7FA9F0),
        infoBg = Color(0x247FA9F0),
        seatOff = Color(0xFF2A2B35),
        glass = Color(0xB81A1A20),
        glassLine = Color(0x1AFFFFFF),
    )
}

/** Champaña: la firma junto con el negro. 300 = letra sobre negro; 700 = texto sobre claro; 500 solo filos, anillos y glifos grandes. */
object V4Oro {
    val C50 = Color(0xFFF6F0E8)
    val C100 = Color(0xFFEDE2D3)
    val C200 = Color(0xFFE0CFB8)
    val C300 = Color(0xFFD0B896)
    val C400 = Color(0xFFBCA17F)
    val C500 = Color(0xFFA68A6B)
    val C600 = Color(0xFF8A6F52)
    val C700 = Color(0xFF6E563C)
}

/** Negro de marca (botón principal, boleto, barra activa). */
val V4Negro = Color(0xFF0B0B0D)

/** Un color por módulo, solo en su tile (nunca decoración). `Firma` es negro cálido con glifo champaña. */
object V4Modulos {
    val Coral = Color(0xFFF0503C)
    val Ambar = Color(0xFFEE8F00)
    val Lima = Color(0xFF5FA31B)
    val Esmeralda = Color(0xFF12A06A)
    val Turquesa = Color(0xFF0EA2B2)
    val Azul = Color(0xFF2F6BFF)
    val Violeta = Color(0xFF7547F5)
    val Orquidea = Color(0xFFB23FC4)
    val Magenta = Color(0xFFDB3A80)
    val Pizarra = Color(0xFF5B687A)
    val Firma = Color(0xFF17140F)
}

/** El color grande de cada módulo (los dos extremos de su degradado): los mismos valores que el panel web y el iPhone. */
internal val V4_DEGRADADOS: Map<String, Pair<Color, Color>> = mapOf(
    "hoy" to (Color(0xFF2A2118) to Color(0xFF0E0C09)),
    "eventos" to (Color(0xFF6D3FE0) to Color(0xFF4A1FC4)),
    "ordenes" to (Color(0xFF2563EB) to Color(0xFF1539A8)),
    "compradores" to (Color(0xFFC8286B) to Color(0xFF8F1751)),
    "calendario" to (Color(0xFFC93A26) to Color(0xFF9C2413)),
    "recintos" to (Color(0xFF0F766E) to Color(0xFF075563)),
    "reportes" to (Color(0xFF1F7A35) to Color(0xFF0F5423)),
    "liquidaciones" to (Color(0xFF13694C) to Color(0xFF0B4733)),
    "transferencias" to (Color(0xFF0B6E99) to Color(0xFF084C6B)),
    "reembolsos" to (Color(0xFFB4500F) to Color(0xFF8A3A05)),
    "equipo" to (Color(0xFF475569) to Color(0xFF2F3A4A)),
    "abonos" to (Color(0xFF3F7A1C) to Color(0xFF2B5710)),
    "cupones" to (Color(0xFF477F12) to Color(0xFF2F5A08)),
    "arte" to (Color(0xFFA336B6) to Color(0xFF701C82)),
)

/** Lo que más brilla sobre una tarjeta de color: la barra de hoy. */
internal val V4Brillo = Color(0xFFFFC94D)
