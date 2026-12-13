import SwiftUI

/// Diseño que se adapta al ANCHO real de la pantalla y no a la orientación (gemela de `ui/comprador/Adaptable.kt` de
/// Android, ronda 3 del capataz). Un iPhone vertical (menos de 600 pt) lleva una columna y barra abajo; un iPad, o un
/// iPhone acostado, que pasa de 600 pt lleva riel a la izquierda, rejilla de 2 o 3 columnas y el contenido centrado con
/// tope. Los cortes son los de Material (Compacta menos de 600, Media de 600 a 839, Expandida de 840 en adelante).
///
/// Todo lo que decide está en funciones puras de `Adaptable` para probarlo sin pantalla (`AdaptableTests`). El ancho se
/// mide con un `GeometryReader` y `MedidasBT`; `horizontalSizeClass` solo desempata: una ventana angosta de iPad
/// (Slide Over, un tercio de pantalla) llega con clase compacta y se comporta como teléfono aunque el aparato sea iPad.

/// Las tres clases de ancho.
enum ClaseAnchoBT: Equatable {
    case compacta
    case media
    case expandida
}

enum Adaptable {

    // MARK: Cortes y topes (en puntos)

    /// Desde aquí hay riel y rejilla.
    static let corteMedia: CGFloat = 600
    /// Desde aquí es «Expandida».
    static let corteExpandida: CGFloat = 840
    /// El teléfono acostado más chico que todavía se reparte en dos paneles.
    static let anchoMinDosPaneles: CGFloat = 560
    /// Tope del contenido de pantallas con listas del comprador: con más ancho se centra y los lados quedan vacíos.
    static let anchoContenido: CGFloat = 1040
    /// Tope de las pantallas del admin y de la taquilla (un renglón de 1,000 pt no se lee).
    static let anchoPanel: CGFloat = 720
    /// Tope de los formularios (Entrar, Crear cuenta, pago).
    static let anchoForma: CGFloat = 640
    /// Tope de la columna de un formulario cuando va al lado de la marca (dos paneles).
    static let anchoFormaPanel: CGFloat = 480
    /// Un solo margen lateral para todas las pantallas.
    static let margen: CGFloat = Esp.margen

    // MARK: Clases de ancho

    static func claseAncho(_ ancho: CGFloat) -> ClaseAnchoBT {
        if ancho >= corteExpandida { return .expandida }
        if ancho >= corteMedia { return .media }
        return .compacta
    }

    /// Columnas de una lista o rejilla según el ancho que tiene el panel donde va: 1, 2 o 3.
    static func columnasLista(_ ancho: CGFloat) -> Int {
        if ancho >= 900 { return 3 }
        if ancho >= corteMedia { return 2 }
        return 1
    }

    /// Dos paneles (héroe a un lado, listas al otro): solo apaisado y con ancho de sobra.
    static func dosPaneles(ancho: CGFloat, alto: CGFloat) -> Bool {
        ancho > alto && ancho >= anchoMinDosPaneles
    }

    /// Navegación en riel (a la izquierda) o barra (abajo). Riel desde 600 pt de ancho en cualquier orientación; con
    /// clase de ancho compacta y menos de 600 pt (iPhone vertical, ventana angosta de iPad) siempre barra. Un iPhone
    /// acostado ya pasa de 600 pt y también lleva riel.
    static func usaRiel(ancho: CGFloat) -> Bool {
        ancho >= corteMedia
    }

    /// ¿La ventana es angosta aunque el aparato sea un iPad? (clase compacta): se comporta como teléfono.
    static func esVentanaAngosta(ancho: CGFloat, claseRegular: Bool) -> Bool {
        !claseRegular && ancho < corteMedia
    }

    /// Ancho que se le da al contenido: el que hay, con el tope que se pida.
    static func anchoUtil(_ ancho: CGFloat, maximo: CGFloat) -> CGFloat {
        max(0, min(ancho, maximo))
    }

    // MARK: Letra grande (Dynamic Type)

    /// Cuánto crece la letra respecto al tamaño normal (`large` = 1.0). Equivale al `fontScale` de Android.
    static func escalaDeLetra(_ tamano: DynamicTypeSize) -> CGFloat {
        switch tamano {
        case .xSmall: return 0.82
        case .small: return 0.88
        case .medium: return 0.94
        case .large: return 1.0
        case .xLarge: return 1.12
        case .xxLarge: return 1.24
        case .xxxLarge: return 1.35
        case .accessibility1: return 1.65
        case .accessibility2: return 1.94
        case .accessibility3: return 2.35
        case .accessibility4: return 2.76
        case .accessibility5: return 3.12
        @unknown default: return 1.0
        }
    }

    /// Desde esta escala los botones y filas se reacomodan en vez de cortar el texto (Android: 1.3).
    static let letraGrande: CGFloat = 1.3

    static func esLetraGrande(_ tamano: DynamicTypeSize) -> Bool {
        escalaDeLetra(tamano) >= letraGrande
    }

    /// Desde esta escala las acciones de Mi boleto ya no caben en un renglón y pasan a la página (no fijas abajo).
    static let letraAccionesEnPagina: CGFloat = 1.15

    static func accionesEnPagina(_ tamano: DynamicTypeSize) -> Bool {
        escalaDeLetra(tamano) >= letraAccionesEnPagina
    }

    /// En cuántos renglones se acomodan Transferir, Vender y PDF: 1 con letra normal; 2 con letra ampliada (dos arriba
    /// y PDF a lo ancho); 3 con letra muy grande (uno por renglón). Así «Transferir» nunca se parte.
    static func renglonesDeAcciones(_ tamano: DynamicTypeSize) -> Int {
        let escala = escalaDeLetra(tamano)
        if escala >= 1.6 { return 3 }
        if escala >= letraAccionesEnPagina { return 2 }
        return 1
    }

    /// Ancho de una tarjeta de carril: 160 pt en teléfono y 200 pt desde 600 pt de ancho, y crece con la letra para que
    /// «desde $982.80» quepa entero.
    static func anchoTarjeta(_ tamano: DynamicTypeSize, anchoPantalla: CGFloat = 0) -> CGFloat {
        let base: CGFloat = anchoPantalla >= corteMedia ? 200 : 160
        return base * min(max(escalaDeLetra(tamano), 1), 1.6)
    }

    /// Alto del héroe de Inicio: crece con la letra porque el título, la fecha y el precio también.
    static func altoHeroe(_ tamano: DynamicTypeSize) -> CGFloat {
        330 + 220 * (min(max(escalaDeLetra(tamano), 1), 2) - 1)
    }

    /// Ancho de cada página del héroe: toda la fila en teléfono; desde 600 pt, páginas de ~560 pt con la siguiente asomada.
    static func anchoPaginaHeroe(anchoPanel: CGFloat) -> CGFloat {
        if anchoPanel >= corteMedia { return min(560, anchoPanel - 2 * margen - 48) }
        return anchoPanel - 2 * margen
    }

    // MARK: Filas en columnas

    /// Parte una lista en filas de `columnas` celdas iguales. Con una columna cada fila trae un solo elemento.
    static func partirEnFilas<T>(_ elementos: [T], columnas: Int) -> [[T]] {
        let n = max(1, columnas)
        var filas: [[T]] = []
        var i = 0
        while i < elementos.count {
            filas.append(Array(elementos[i..<min(i + n, elementos.count)]))
            i += n
        }
        return filas
    }
}

/// Lo que una pantalla sabe de su espacio. Se arma con el `GeometryProxy` de la pantalla (no con `UIScreen`: en un iPad
/// con ventana dividida el ancho de la pantalla miente) y con el `horizontalSizeClass` del entorno.
struct MedidasBT: Equatable {
    var ancho: CGFloat
    var alto: CGFloat
    var claseRegular: Bool = false

    init(ancho: CGFloat, alto: CGFloat, claseRegular: Bool = false) {
        self.ancho = ancho
        self.alto = alto
        self.claseRegular = claseRegular
    }

    init(_ geo: GeometryProxy, claseRegular: Bool = false) {
        self.init(ancho: geo.size.width, alto: geo.size.height, claseRegular: claseRegular)
    }

    var clase: ClaseAnchoBT { Adaptable.claseAncho(ancho) }
    var columnas: Int { Adaptable.columnasLista(ancho) }
    var usaRiel: Bool { Adaptable.usaRiel(ancho: ancho) }
    var dosPaneles: Bool { Adaptable.dosPaneles(ancho: ancho, alto: alto) }
    var esVentanaAngosta: Bool { Adaptable.esVentanaAngosta(ancho: ancho, claseRegular: claseRegular) }
}

extension View {
    /// Centra el contenido y le pone tope de ancho. Con menos ancho que el tope no cambia nada; con más (iPad, iPhone
    /// acostado) los lados quedan libres y todas las pantallas comparten el mismo margen.
    func contenidoCentrado(maximo: CGFloat = Adaptable.anchoContenido, alineacion: Alignment = .top) -> some View {
        self
            .frame(maxWidth: maximo)
            .frame(maxWidth: .infinity, alignment: alineacion)
    }
}
