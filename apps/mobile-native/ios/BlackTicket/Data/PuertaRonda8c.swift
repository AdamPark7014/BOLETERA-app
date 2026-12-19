import SwiftUI

// Ronda 8c de la PUERTA (tanda 7b del capataz R7, 20-12-2026): reglas puras de lo que el capataz tachó en las capturas con letra
// grande, letra máxima y el teléfono acostado. Todo se prueba sin pantalla (`PuertaRonda8cTests`). Nada aquí lee el reloj.
//
//   PU7-01  La caja del veredicto («Pasa según la lista…», «Sin señal: se revisó…») quedaba cortada a media línea o plana por
//           abajo: la hoja se desplazaba pero la captura (y el que no desliza) veía el corte. Ahora primero se APRIETA (medidas
//           y letra más chicas, dos niveles) y solo si ni así cabe se desplaza, con aire abajo y un desvanecido.
//   PU7-02/03/09  La hoja de «Dejar pasar» apretaba el pie fijo («Vi su identi…», «Dejar pasar» saliéndose del relleno) y con
//           letra máxima la razón roja de «Ya entró» quedaba bajo el degradado: el pie pasa ANTES que el cuerpo y la hoja
//           acota la letra al mismo tope de las barras.
//   PU7-06  El estado vacío de Buscar quedaba pegado al borde (teléfono acostado) o bajo la barra (letra máxima).
//   PU7-07  «33 %» pisaba el trazo del anillo de En vivo con letra máxima.
//   PU7-10  La tarjeta «No se pudo abrir la cámara» enseñaba 2 renglones antes del degradado con letra máxima.

// MARK: PU7-01 · el veredicto se aprieta antes de desplazarse

enum VeredictoApretado {
    /// Cuántos intentos de apretar hay antes de dejar la hoja desplazable (nivel 0 = medidas de siempre).
    static let niveles: Int = 2

    /// Pisos: nada baja de aquí (el quiosco no lee nada de menos de 16 pt: el detalle se usa hasta a 0.9×).
    static let pisoDePalabra: CGFloat = 40
    static let pisoDeTitular: CGFloat = 24
    static let pisoDeDetalle: CGFloat = 19

    /// Aire bajo lo último cuando la hoja SÍ se desplaza, y alto del desvanecido que avisa que hay más abajo.
    static let aireAbajoConScroll: CGFloat = 28
    static let altoDelDesvanecido: CGFloat = 28

    /// Cuánto de las medidas queda en cada nivel.
    static func factor(nivel: Int) -> CGFloat {
        switch nivel {
        case 1: return 0.85
        case 2: return 0.7
        default: return 1
        }
    }

    /// `min(base, …)`: si la medida de partida ya está por debajo del piso, no se agranda.
    private static func reducida(_ base: CGFloat, _ factor: CGFloat, piso: CGFloat) -> CGFloat {
        min(base, max(base * factor, piso))
    }

    /// Las medidas del nivel. El nivel 0 devuelve las mismas. De ahí en adelante la palabra, el titular, el detalle y la
    /// instrucción bajan sin pasar de su piso, el ancho del texto no cambia y la hoja pasa a modo compacto (menos aire).
    static func medidas(_ base: MedidasVeredicto, nivel: Int) -> MedidasVeredicto {
        if nivel <= 0 { return base }
        let f: CGFloat = factor(nivel: nivel)
        return MedidasVeredicto(
            palabra: reducida(base.palabra, f, piso: pisoDePalabra),
            titular: reducida(base.titular, f, piso: pisoDeTitular),
            detalle: reducida(base.detalle, f, piso: pisoDeDetalle),
            instruccion: reducida(base.instruccion, f, piso: pisoDeDetalle),
            anchoTexto: base.anchoTexto,
            compacta: true
        )
    }

    /// Hasta qué tamaño de letra del sistema llega el texto en cada nivel. El nivel 2 baja a `xLarge` (1.12×: el texto fijo de
    /// 16 pt no baja de 16); los demás conservan el tope de la hoja (el de las barras, `xxxLarge`).
    static func topeDeLetra(nivel: Int) -> DynamicTypeSize {
        nivel >= 2 ? DynamicTypeSize.xLarge : MedidasEquipo.letraTopeDinamica
    }
}

// MARK: PU7-02 / PU7-03 / PU7-09 · la hoja de «Dejar pasar»

enum HojaAdmisionR9 {
    /// El pie (identificación, estado, «Dejar pasar», «Cancelar») se acomoda ANTES que el cuerpo desplazable: con letra grande
    /// el reparto proporcional lo apretaba y salían «Vi su identi…» y el botón con el texto fuera del relleno.
    static let prioridadDelPie: Double = 1
    static let prioridadDelCuerpo: Double = 0

    /// La escala con que de verdad se dibuja la hoja: nunca pasa del tope de las barras (`xxxLarge`, 1.35×). Con letra máxima
    /// (3.12×) la razón roja de «Ya entró» quedaba bajo el degradado y el nombre ocupaba media pantalla. Los reacomodos por
    /// letra grande (ícono arriba del texto, chip en su fila) arrancan en 1.3×, así que el tope no los apaga.
    static func escalaEfectiva(_ escalaDeLetra: CGFloat) -> CGFloat {
        min(escalaDeLetra, Adaptable.escalaDeLetra(MedidasEquipo.letraTopeDinamica))
    }
}

// MARK: PU7-06 · el estado vacío con la pantalla baja

enum EstadoVacioPuertaR9 {
    /// ¿Ícono y título en la misma fila? Solo con la pantalla baja (teléfono acostado) y letra que no es grande: ahí el hueco
    /// bajo el campo de búsqueda mide ~140 pt y ícono + título + frase en columna no caben.
    static func enFila(alturaBaja: Bool, escalaDeLetra: CGFloat) -> Bool {
        alturaBaja && escalaDeLetra < Adaptable.letraGrande
    }

    /// Aire arriba y abajo del estado vacío.
    static func relleno(alturaBaja: Bool) -> CGFloat {
        alturaBaja ? Esp.s + Esp.mini : Esp.l
    }

    /// Aire bajo lo último de un desplazamiento único (Buscar con letra grande o acostado): lo último no queda pegado al borde.
    static let aireAbajoDelDesplazamiento: CGFloat = 32
}

// MARK: PU7-07 · el anillo de En vivo crece con la letra

enum AnilloEnVivoR9 {
    static let diametroBase: CGFloat = 124
    static let grosor: CGFloat = 16

    /// Con letra grande el anillo crece con ella (hasta el tope de las barras) para que «33 %» quepa dentro.
    static func diametro(escalaDeLetra: CGFloat) -> CGFloat {
        let tope: CGFloat = Adaptable.escalaDeLetra(MedidasEquipo.letraTopeDinamica)
        return diametroBase * min(max(escalaDeLetra, 1), tope)
    }

    /// El ancho que queda dentro del trazo (con un respiro de 4 pt a cada lado): el porcentaje se encoge hasta caber aquí.
    static func anchoInterior(diametro: CGFloat) -> CGFloat {
        max(diametro - 2 * grosor - 8, 40)
    }
}

// MARK: PU7-10 · Escanear sin cámara

enum EscanerSinCamaraR9 {
    /// Sin cámara la cabecera (función, «dentro», modo) acota su letra al tope de las barras: con letra máxima se comía la mitad
    /// de la pantalla y la tarjeta mostraba dos renglones. Con cámara no cambia nada (el tope es el mayor tamaño del sistema).
    static func topeDeLetraDeLaCabecera(sinCamara: Bool) -> DynamicTypeSize {
        sinCamara ? MedidasEquipo.letraTopeDinamica : DynamicTypeSize.accessibility5
    }

    /// El relleno de la tarjeta: con letra grande, 16 pt en vez de 24 (cada renglón de texto cuenta).
    static func relleno(escalaDeLetra: CGFloat) -> CGFloat {
        escalaDeLetra >= Adaptable.letraGrande ? Esp.m : Esp.l
    }
}

// MARK: PU7-01 (7c) · ningún texto del veredicto termina en «…» con letra grande

enum TextosDelVeredictoR9 {
    /// Renglones que puede ocupar un texto del veredicto que antes llevaba un tope fijo (el nombre del titular, el tipo de boleto,
    /// la función). Con letra normal queda el tope de siempre (`conLetraNormal`); desde la letra grande (1.3×, que incluye todos
    /// los tamaños de accesibilidad) NO hay tope (`nil`): el texto baja de renglón y la hoja se aprieta o se desplaza
    /// (`VeredictoApretado`), pero lo que lee la puerta no se corta con «…».
    static func renglones(conLetraNormal normal: Int, escalaDeLetra: CGFloat) -> Int? {
        escalaDeLetra >= Adaptable.letraGrande ? nil : normal
    }
}

// MARK: PU8-01 · el código del boleto crece con la letra

enum CodigoDeBoletoPuerta {
    /// Tamaño del código (monoespaciado) con letra normal: el mínimo del quiosco.
    static let puntosBase: CGFloat = 16

    /// El código crece con la letra del sistema, igual que el texto que tiene al lado (antes se quedaba en 16 pt fijos junto a
    /// un nombre de 40 pt o más), pero sin pasar del tope de las barras (`xxxLarge`, 1.35× = 21.6 pt): un código de 23 caracteres
    /// («CI-FUNCIONDEHOY-VIP-003») sigue cabiendo en un renglón del teléfono; uno más largo baja de renglón en vez de salirse.
    /// Con letra chica no se encoge: 16 pt es el piso.
    static func puntos(escalaDeLetra: CGFloat) -> CGFloat {
        let tope: CGFloat = Adaptable.escalaDeLetra(MedidasEquipo.letraTopeDinamica)
        return puntosBase * min(max(escalaDeLetra, 1), tope)
    }
}
