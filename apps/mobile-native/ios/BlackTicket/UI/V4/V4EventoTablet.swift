import SwiftUI

// MARK: Pantalla 91: la ficha del evento en tableta y con el teléfono acostado

/// Cómo se reparte la ficha del evento cuando no es el teléfono vertical (maquetas 91, `SISTEMA.md` «Tablet y teléfono acostado»).
/// Pura, para probarla sin pantalla.
///
/// - `tabletaHorizontal`: el recinto en una tarjeta grande a la izquierda; a la derecha, volver y botones, el título, cuándo y dónde, las
///   zonas y la barra de compra.
/// - `telefonoAcostado`: el cartel a la izquierda a todo el alto; a la derecha lo mismo, sin el recinto (se elige en «Elegir lugares»).
/// - `tabletaVertical`: una sola columna (banda con el cartel, título, cuándo y dónde, el recinto y la barra de compra).
enum V4EventoDisposicion: Equatable {
    case tabletaHorizontal
    case telefonoAcostado
    case tabletaVertical

    /// Alto por debajo del cual un teléfono acostado ya no cabe como tableta.
    static let altoDeTelefono: CGFloat = 600

    /// `nil`: es el teléfono vertical (la ficha con el cartel a sangre de siempre).
    static func para(ancho: CGFloat, alto: CGFloat) -> V4EventoDisposicion? {
        guard ancho > 0, alto > 0 else { return nil }
        if ancho > alto, ancho >= Adaptable.anchoMinDosPaneles {
            return alto < altoDeTelefono ? .telefonoAcostado : .tabletaHorizontal
        }
        if ancho >= Adaptable.corteMedia { return .tabletaVertical }
        return nil
    }

    /// Ancho de la columna de datos de la derecha (pt) en las disposiciones de dos paneles.
    static func anchoDeDatos(_ disposicion: V4EventoDisposicion, ancho: CGFloat) -> CGFloat {
        switch disposicion {
        case .tabletaHorizontal: return min(max(ancho * 0.38, 380), 480)
        // Lo que deja el cartel de la izquierda con sus márgenes y el aire entre los dos paneles.
        case .telefonoAcostado: return min(ancho - anchoDelCartel(ancho: ancho) - 2 * V4Espacio.margen - V4Espacio.s5, 560)
        case .tabletaVertical: return ancho
        }
    }

    /// Ancho del cartel de la izquierda con el teléfono acostado.
    static func anchoDelCartel(ancho: CGFloat) -> CGFloat {
        min(max(ancho * 0.30, 200), 300)
    }

    /// «Elegir lugares» (maqueta 92): ancho del panel de la derecha, con lo elegido, las zonas y la barra de compra; y su alto cuando en
    /// tableta vertical va debajo del plano.
    static func anchoDelPanelDeLugares(ancho: CGFloat) -> CGFloat {
        min(max(ancho * 0.36, 340), 460)
    }

    static func altoDelPanelDeLugares(alto: CGFloat) -> CGFloat {
        min(max(alto * 0.42, 340), 560)
    }

    /// Alto de la escena del recinto dentro de su tarjeta: lo que queda de la pantalla bajo el título de la sección, el selector Plano | 3D
    /// y la leyenda de zonas.
    static func altoDeLaEscena(alto: CGFloat, vertical: Bool) -> CGFloat {
        // Un recinto suele ser más alto que ancho: en tableta vertical la escena crece (42 % del alto, hasta 520 pt) y en horizontal ocupa
        // lo que deja el resto de la pantalla (antes quedaban ~95 pt vacíos debajo de la leyenda).
        if vertical { return min(max(alto * 0.42, 300), 520) }
        return min(max(alto - 250, 240), 680)
    }
}

/// El título de la ficha para tableta: la categoría y la edad en chips, el título grande y su subtítulo; con `miniatura`, el cartel
/// chico a la izquierda.
struct V4EventoTitular: View {
    @Environment(\.piel) private var piel
    @Environment(\.displayScale) private var escala
    let evento: EventoCatalogo
    /// Tamaño del cartel chico a la izquierda; `nil`: sin cartel (va aparte).
    var miniatura: CGSize? = nil
    var rol: V4Rol = V4Rol.titulo

    var body: some View {
        let c: V4Colores = piel.v4
        let tinte: V4Tinte = V4Tinte(evento: evento, oscuro: c.oscuro)
        let partes: (principal: String, secundario: String?) = V4EventoLogica.partirTitulo(evento.title)
        HStack(alignment: .top, spacing: V4Espacio.s4) {
            if let m = miniatura {
                V4Arte(V4Imagen.fuente(evento, variante: "poster", ancho: m.width, escala: escala), glifo: V4Imagen.glifo(evento))
                    .environment(\.v4Tinte, tinte)
                    .frame(width: m.width, height: m.height)
                    .clipShape(RoundedRectangle(cornerRadius: V4Radio.lg, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: V4Radio.lg, style: .continuous).strokeBorder(c.glassLine, lineWidth: 1))
                    .v4Sombra(1, radio: V4Radio.lg, c)
                    .accessibilityHidden(true)
            }
            VStack(alignment: .leading, spacing: V4Espacio.s2) {
                V4EventoChips(evento: evento, tinte: tinte)
                Text(partes.principal)
                    .v4(rol)
                    .foregroundStyle(c.tx)
                    .lineLimit(3)
                    .minimumScaleFactor(0.7)
                    .multilineTextAlignment(.leading)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityLabel(evento.title)
                    .accessibilityAddTraits(.isHeader)
                if let secundario = partes.secundario {
                    Text(secundario)
                        .font(Font.custom(V4Fuente.medium, size: 17, relativeTo: .body))
                        .foregroundStyle(c.tx2)
                        .lineLimit(2)
                        .accessibilityHidden(true)
                }
                V4EventoCredito(evento: evento)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .environment(\.v4Tinte, tinte)
    }
}

/// El cartel a todo el alto de la izquierda con el teléfono acostado: esquinas grandes y una línea fina de vidrio.
struct V4EventoCartelLateral: View {
    @Environment(\.piel) private var piel
    @Environment(\.displayScale) private var escala
    let evento: EventoCatalogo
    /// Ancho del panel (pt), para pedir la imagen al tamaño justo.
    let ancho: CGFloat

    var body: some View {
        let c: V4Colores = piel.v4
        let forma: RoundedRectangle = RoundedRectangle(cornerRadius: V4Radio.xxl, style: .continuous)
        V4Arte(V4Imagen.fuente(evento, variante: "poster", ancho: ancho, escala: escala), glifo: V4Imagen.glifo(evento))
            .environment(\.v4Tinte, V4Tinte(evento: evento, oscuro: c.oscuro))
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .clipShape(forma)
            .overlay(forma.strokeBorder(c.glassLine, lineWidth: 1))
            .v4Sombra(2, radio: V4Radio.xxl, c)
            .accessibilityHidden(true)
    }
}

/// La banda ancha de arriba de la tableta vertical: el arte `banner` (12:5) con esquinas grandes.
struct V4EventoBanda: View {
    @Environment(\.piel) private var piel
    @Environment(\.displayScale) private var escala
    let evento: EventoCatalogo
    let ancho: CGFloat
    var alto: CGFloat = 240

    var body: some View {
        let c: V4Colores = piel.v4
        let forma: RoundedRectangle = RoundedRectangle(cornerRadius: V4Radio.xxl, style: .continuous)
        ZStack {
            V4Arte(V4Imagen.fuente(evento, variante: "banner", ancho: ancho, escala: escala), glifo: V4Imagen.glifo(evento))
                .environment(\.v4Tinte, V4Tinte(evento: evento, oscuro: c.oscuro))
            // El botón de volver (vidrio) se lee sobre cualquier arte.
            LinearGradient(colors: [Color.black.opacity(0.34), Color.black.opacity(0)], startPoint: .top, endPoint: UnitPoint(x: 0.5, y: 0.5))
        }
        .frame(maxWidth: .infinity)
        .frame(height: alto)
        .clipShape(forma)
        .overlay(forma.strokeBorder(c.glassLine, lineWidth: 1))
        .v4Sombra(2, radio: V4Radio.xxl, c)
        .accessibilityHidden(true)
    }
}
