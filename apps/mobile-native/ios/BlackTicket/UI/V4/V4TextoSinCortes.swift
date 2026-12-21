import SwiftUI
import UIKit

// Texto que nunca parte una palabra a la mitad («Transfer / ir», «Conci / erto»). SwiftUI, con `lineLimit(2)`, prefiere partir una palabra
// larga en dos renglones antes que achicar la letra: aquí se mide la palabra más larga contra el ancho real y, si no cabe, baja el tamaño
// hasta que quepa (con un piso, para que siga legible). Después de eso manda el tope de renglones y la «…» queda solo al final del último.

enum V4AjusteDeTexto {

    /// Las palabras de un texto: se separan por espacios y saltos de línea (un guion no es separador: se mide la palabra completa, que es la
    /// postura más prudente).
    static func palabras(_ texto: String) -> [String] {
        texto.split(whereSeparator: { (c: Character) -> Bool in c.isWhitespace }).map { (s: Substring) -> String in String(s) }
    }

    /// El factor de tamaño (de `minimo` a 1) con el que la palabra más larga cabe en `ancho`. 1 si ya cabe o si todavía no se sabe el ancho.
    /// `medir` da lo que mide una palabra al tamaño de diseño.
    static func factor(texto: String, ancho: CGFloat, minimo: CGFloat = 0.55, medir: (String) -> CGFloat) -> CGFloat {
        guard ancho > 1 else { return 1 }
        let mayor: CGFloat = palabras(texto).map(medir).max() ?? 0
        guard mayor > ancho else { return 1 }
        return max(minimo, ancho / mayor * 0.97)
    }

    /// Lo que mide una palabra con una fuente del sistema v4 a un tamaño.
    static func ancho(_ palabra: String, fuente: String, tam: CGFloat) -> CGFloat {
        let letra: UIFont = UIFont(name: fuente, size: tam) ?? UIFont.systemFont(ofSize: tam)
        return ((palabra as NSString).size(withAttributes: [NSAttributedString.Key.font: letra]).width).rounded(.up)
    }
}

private struct V4AnchoDeTextoClave: PreferenceKey {
    static let defaultValue: CGFloat = 0
    static func reduce(value: inout CGFloat, nextValue: () -> CGFloat) {
        let siguiente: CGFloat = nextValue()
        if siguiente > 0 { value = siguiente }
    }
}

/// Un texto del sistema v4 que baja de tamaño antes de partir una palabra. `maxLineas` es el tope de renglones; si aun así sobra, la «…» va al
/// final. Ocupa todo el ancho que le den (lo mide), igual que un `Text` con `frame(maxWidth: .infinity)`.
struct V4TextoSinCortes: View {
    @ScaledMetric private var tamano: CGFloat
    @State private var anchoDisponible: CGFloat = 0
    let texto: String
    let rol: V4Rol
    var maxLineas: Int = 2
    var alineacion: TextAlignment = .leading
    var minimo: CGFloat = 0.55

    init(_ texto: String, rol: V4Rol, maxLineas: Int = 2, alineacion: TextAlignment = .leading, minimo: CGFloat = 0.55) {
        self.texto = texto
        self.rol = rol
        self.maxLineas = maxLineas
        self.alineacion = alineacion
        self.minimo = minimo
        _tamano = ScaledMetric(wrappedValue: rol.tam, relativeTo: rol.estilo)
    }

    var body: some View {
        let factor: CGFloat = V4AjusteDeTexto.factor(texto: texto, ancho: anchoDisponible, minimo: minimo) { (palabra: String) -> CGFloat in
            V4AjusteDeTexto.ancho(palabra, fuente: rol.fuente, tam: tamano)
        }
        let tam: CGFloat = tamano * factor
        let marco: Alignment = alineacion == .center ? .center : (alineacion == .trailing ? .trailing : .leading)
        Text(texto)
            .font(Font.custom(rol.fuente, fixedSize: tam))
            .tracking(rol.rastro * tam)
            .lineSpacing(rol.interlinea)
            .lineLimit(maxLineas)
            .multilineTextAlignment(alineacion)
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity, alignment: marco)
            .background(
                GeometryReader { (geo: GeometryProxy) in
                    Color.clear.preference(key: V4AnchoDeTextoClave.self, value: geo.size.width)
                }
            )
            .onPreferenceChange(V4AnchoDeTextoClave.self) { (ancho: CGFloat) in
                if abs(ancho - anchoDisponible) > 0.5 { anchoDisponible = ancho }
            }
    }
}
