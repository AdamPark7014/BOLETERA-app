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
        // La lupa rellena tiene el cristal sólido y parece un ojo: activa o no, va en trazo.
        let sufijo: String = nombre == "magnifying-glass" ? "" : peso.sufijo
        return "v4_" + nombre.replacingOccurrences(of: "-", with: "_") + sufijo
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

// MARK: Tinte de un evento sin arte

extension V4Tinte {
    /// El matiz de cada categoría, en el mismo orden de color que sus íconos de módulo (música violeta, deportes verde, teatro rosa…):
    /// un evento sin arte del API no se tiñe todo del mismo café de la marca, se tiñe de su categoría.
    static func matizDeCategoria(_ categoria: String?) -> Double? {
        switch (categoria ?? "").uppercased() {
        case "MUSIC": return 262
        case "SPORTS": return 128
        case "THEATER": return 330
        case "COMEDY": return 34
        case "FESTIVAL": return 10
        case "FAMILY": return 188
        case "CONFERENCE": return 214
        case "ARTS": return 292
        default: return nil
        }
    }

    /// El tinte de un evento: el matiz de su arte; sin él, el de su categoría; y sin categoría, el de la marca.
    init(evento: EventoCatalogo?, oscuro: Bool) {
        self.init(matiz: evento?.artwork?.matiz ?? V4Tinte.matizDeCategoria(evento?.category), oscuro: oscuro)
    }
}

/// El ícono de un módulo, por su clave (`"musica"`, `"boletos"`…). Lee la IMAGEN con transparencia `v4_mod_<clave>` del catálogo
/// (`Assets.xcassets/IconosV4Modulos`, a color, sin teñir): el set de íconos nuevo (carpeta `iconos-v5`) se integra ahí cuando Adam lo
/// apruebe, sin tocar ninguna pantalla. Mientras una clave no tenga imagen, se dibuja un tile del COLOR del módulo con su glifo en
/// blanco (Adam, 21-12: los grises no van); nunca los íconos de módulo del primer borrador.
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

    /// Lo que ocupa el cuadro dentro del lienzo de la imagen (el resto es el margen de su sombra): ~83 %.
    static let proporcionDelCuadro: CGFloat = 0.83

    /// ¿El catálogo ya trae la imagen de esta clave?
    static func tieneImagen(_ clave: String) -> Bool { UIImage(named: recurso(clave)) != nil }

    var body: some View {
        let c: V4Colores = piel.v4
        Group {
            if V4IconoModulo.tieneImagen(clave) {
                // El lienzo trae margen de sombra: se pinta más grande para que el CUADRO mida `lado` y el margen sobresalga sin
                // empujar nada (el marco sigue siendo de `lado`). Nunca va dentro de otro tile.
                Image(V4IconoModulo.recurso(clave))
                    .renderingMode(.original)
                    .resizable()
                    .scaledToFit()
                    .frame(width: lado / V4IconoModulo.proporcionDelCuadro, height: lado / V4IconoModulo.proporcionDelCuadro)
            } else {
                // Sin imagen del set nuevo, el tile lleva el COLOR del módulo (nunca gris): degradado suave y el glifo en blanco.
                let forma: RoundedRectangle = RoundedRectangle(cornerRadius: lado * V4Radio.tile, style: .continuous)
                let modulo: V4Modulo? = V4Catalogos.modulo(clave)
                let color: Color = modulo?.color ?? V4Modulos.pizarra
                ZStack {
                    forma.fill(LinearGradient(colors: [color.opacity(0.82), color], startPoint: .top, endPoint: .bottom))
                    forma.strokeBorder(Color.white.opacity(c.oscuro ? 0.14 : 0.22), lineWidth: 1)
                    V4Glifo(modulo?.glifo ?? "sparkle", .relleno, tam: lado * 0.52)
                        .foregroundStyle(Color.white)
                }
                .shadow(color: color.opacity(c.oscuro ? 0.28 : 0.32), radius: lado * 0.12, x: 0, y: lado * 0.07)
            }
        }
        .frame(width: lado, height: lado)
        .accessibilityHidden(true)
    }
}
