import SwiftUI

// Íconos del sistema v4. Glifos: Phosphor 2.1.1 (MIT) como vectores de plantilla en `Assets.xcassets/IconosV4` (lo escribe
// `ios/scripts/gen-iconos-v4.py`; el catálogo v2 `Phosphor` no se toca). Íconos de módulo: imágenes a color con transparencia
// (`v4_mod_<clave>`), que llegan con el set nuevo; ver `V4IconoModulo`.

enum V4Peso {
    case regular
    case relleno
    case negrita

    var sufijo: String {
        switch self {
        case .regular: return ""
        case .relleno: return "_fill"
        case .negrita: return "_bold"
        }
    }
}

/// Un glifo Phosphor: `V4Glifo("music-notes", .relleno, tam: 24)`. Se tiñe con `foregroundStyle`.
struct V4Glifo: View {
    let nombre: String
    var peso: V4Peso = .regular
    var tam: CGFloat = 24

    init(_ nombre: String, _ peso: V4Peso = .regular, tam: CGFloat = 24) {
        self.nombre = nombre
        self.peso = peso
        self.tam = tam
    }

    /// El nombre del recurso en el catálogo: `music-notes` + relleno → `v4_music_notes_fill`.
    static func recurso(_ nombre: String, _ peso: V4Peso) -> String {
        "v4_" + nombre.replacingOccurrences(of: "-", with: "_") + peso.sufijo
    }

    var body: some View {
        Image(V4Glifo.recurso(nombre, peso))
            .renderingMode(.template)
            .resizable()
            .scaledToFit()
            .frame(width: tam, height: tam)
            .accessibilityHidden(true)
    }
}

/// Un módulo del diseño: id, nombre, grupo, glifo Phosphor y color de su tile. El catálogo sale de la maqueta (`V4Catalogo`).
struct V4Modulo: Identifiable, Equatable {
    let id: String
    let nombre: String
    let grupo: String
    let glifo: String
    let color: Color
    /// Negro con glifo champaña (Boletos, Vender, Crear evento).
    let firma: Bool
}

enum V4Catalogos {
    /// El módulo de un id (`"musica"`); `nil` si no existe.
    static func modulo(_ id: String) -> V4Modulo? {
        V4Catalogo.first { (m: V4Modulo) -> Bool in m.id == id }
    }

    /// Los módulos de un grupo, en el orden del diseño.
    static func grupo(_ grupo: String) -> [V4Modulo] {
        V4Catalogo.filter { (m: V4Modulo) -> Bool in m.grupo == grupo }
    }

    /// El módulo de una categoría del API (`MUSIC`, `SPORTS`…); `Otros` si no se conoce.
    static func categoria(_ clave: String?) -> V4Modulo {
        let id: String
        switch (clave ?? "").uppercased() {
        case "MUSIC": id = "musica"
        case "SPORTS": id = "deportes"
        case "THEATER": id = "teatro"
        case "COMEDY": id = "comedia"
        case "FESTIVAL": id = "festivales"
        case "FAMILY": id = "familiar"
        case "CONFERENCE": id = "conferencias"
        case "ARTS": id = "arte"
        default: id = "otros"
        }
        return modulo(id) ?? V4Modulo(id: "otros", nombre: "Otros", grupo: "categorias", glifo: "sparkle", color: V4Modulos.pizarra, firma: false)
    }
}

/// El ícono de un módulo, por su clave (`"musica"`, `"boletos"`…). Lee la IMAGEN con transparencia `v4_mod_<clave>` del catálogo
/// (`Assets.xcassets/IconosV4Modulos`, a color, sin teñir): el set de íconos nuevo (carpeta `iconos-v5`) se integra ahí cuando Adam lo
/// apruebe, sin tocar ninguna pantalla. Mientras una clave no tenga imagen, se dibuja un tile NEUTRO (hueco de la piel con el glifo en
/// tinta suave) para que la pantalla no quede con un hueco; nunca los íconos de módulo del primer borrador.
struct V4IconoModulo: View {
    @Environment(\.piel) private var piel
    let clave: String
    /// Lado en pt (56 en la rejilla de categorías, 40 en filas).
    var lado: CGFloat = 56

    init(_ clave: String, lado: CGFloat = 56) {
        self.clave = clave
        self.lado = lado
    }

    /// El nombre del recurso de una clave.
    static func recurso(_ clave: String) -> String { "v4_mod_" + clave }

    /// ¿El catálogo ya trae la imagen de esta clave?
    static func tieneImagen(_ clave: String) -> Bool { UIImage(named: recurso(clave)) != nil }

    var body: some View {
        let c: V4Colores = piel.v4
        Group {
            if V4IconoModulo.tieneImagen(clave) {
                Image(V4IconoModulo.recurso(clave))
                    .renderingMode(.original)
                    .resizable()
                    .scaledToFit()
            } else {
                let forma: RoundedRectangle = RoundedRectangle(cornerRadius: lado * V4Radio.tile, style: .continuous)
                ZStack {
                    forma.fill(c.bg2)
                    forma.strokeBorder(c.line, lineWidth: 1)
                    V4Glifo(V4Catalogos.modulo(clave)?.glifo ?? "sparkle", .relleno, tam: lado * 0.52)
                        .foregroundStyle(c.tx2)
                }
            }
        }
        .frame(width: lado, height: lado)
        .accessibilityHidden(true)
    }
}
