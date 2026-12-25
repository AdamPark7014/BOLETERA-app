import Foundation

// El reparto del admin en iPad con el diseño v4 (láminas 139 a 146): riel flotante a la izquierda, y por pestaña una columna
// (teléfono), «vertical» (iPad de pie: columna ancha con bloques de dos en dos y el detalle en pantalla completa) u «horizontal»
// (iPad acostado: lista y detalle lado a lado, y Hoy en dos columnas). Solo cuentas: sin SwiftUI, para poder probarlas sin Mac.

enum AdminTabletaV4 {

    /// Encendido con el sí de Adam (25-12-2026, «Sí, progámalas todas»). Con `false` vuelven el riel y las pestañas de antes.
    static let activo: Bool = true

    /// Cómo se acomoda una pestaña.
    enum Modo: Equatable {
        /// Una columna: teléfono, teléfono acostado y ventanas angostas.
        case telefono
        /// iPad de pie: una columna ancha; los bloques van de dos en dos y el detalle abre aparte, con su botón de regreso.
        case vertical
        /// iPad acostado: lista y detalle lado a lado; Hoy en dos columnas.
        case horizontal
    }

    /// Desde este ancho de ventana hay riel (el mismo corte de siempre, `Adaptable.corteMedia`).
    static let anchoMinConRiel: CGFloat = 600
    /// Con menos alto que este, el riel es el angosto de teléfono acostado.
    static let altoMinTableta: CGFloat = 600
    /// Ancho útil mínimo (ventana menos riel) para repartir en dos columnas o en dos paneles.
    static let anchoMinHorizontal: CGFloat = 880
    /// Ancho útil mínimo para el reparto «vertical»: una columna ancha con bloques de dos en dos.
    static let anchoMinVertical: CGFloat = 600
    /// Ancho de la lista cuando hay dos paneles: lo máximo y lo mínimo que se le deja.
    static let anchoListaMaximo: CGFloat = 400
    static let anchoListaMinimo: CGFloat = 340
    /// Lo mínimo que se le deja al detalle al lado de la lista.
    static let anchoDetalleMinimo: CGFloat = 480

    /// Lo que el riel v4 le quita a la ventana: el aire de la izquierda, la tarjeta (88 en tableta, 72 en teléfono acostado) y el
    /// aire de su derecha. Mismas medidas que `V4RielMedidas.ocupado`.
    static func ocupadoPorElRiel(alto: CGFloat) -> CGFloat {
        let acostado: Bool = alto < altoMinTableta
        return 16 + (acostado ? 72 : 88) + 16
    }

    /// El ancho que le queda al contenido: el de la ventana, menos el riel cuando lo hay.
    static func anchoUtil(ventana: CGFloat, alto: CGFloat) -> CGFloat {
        if ventana < anchoMinConRiel { return ventana }
        return max(0, ventana - ocupadoPorElRiel(alto: alto))
    }

    static func modo(anchoUtil: CGFloat, alto: CGFloat) -> Modo {
        if alto < altoMinTableta { return .telefono }
        if anchoUtil >= anchoMinHorizontal { return .horizontal }
        if anchoUtil >= anchoMinVertical { return .vertical }
        return .telefono
    }

    /// Lista de un lado, detalle del otro: solo con el iPad acostado.
    static func usaDosPaneles(anchoUtil: CGFloat, alto: CGFloat) -> Bool {
        modo(anchoUtil: anchoUtil, alto: alto) == .horizontal
    }

    /// El ancho de la lista cuando hay dos paneles: hasta 400, y cede para que el detalle conserve su mínimo.
    static func anchoLista(anchoUtil: CGFloat) -> CGFloat {
        let sobra: CGFloat = anchoUtil - anchoDetalleMinimo - 1
        return min(anchoListaMaximo, max(anchoListaMinimo, sobra))
    }

    /// Tope del ancho de una columna: en el iPad de pie ocupa todo el ancho útil; en el teléfono, el tope de siempre (720).
    static func anchoDeColumna(modo: Modo) -> CGFloat {
        switch modo {
        case .telefono: return 720
        case .vertical: return 760
        case .horizontal: return 1280
        }
    }

    /// Las tarjetas de «Hoy» que van de dos en dos (Por atender con Por canal, y los eventos en riesgo): en cualquier iPad.
    static func bloquesEnDos(_ modo: Modo) -> Bool {
        modo != .telefono
    }

    /// El ancho de la columna de la derecha de «Hoy» con el iPad acostado: lo de la lámina (372) sin pasar de un tercio.
    static func anchoColumnaDerechaHoy(anchoUtil: CGFloat) -> CGFloat {
        min(372, max(320, anchoUtil / 3))
    }
}
