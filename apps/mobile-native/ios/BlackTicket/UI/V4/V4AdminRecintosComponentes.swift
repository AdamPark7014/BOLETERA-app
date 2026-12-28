import SwiftUI
import UIKit

// Administración v4 · Recintos y mapas: las piezas que comparten la lista, la ficha, el plano, el armado del mapa y el bloqueo de
// lugares. Solo es presentación: el modelo del editor, el servicio y las reglas siguen siendo `RecintoEditorModelo`,
// `RecintosServicio` y `MotorMapa`, las mismas de siempre (y las que usa Android).

// MARK: Lógica chica (pura)

struct V4RecPiso: Identifiable, Equatable {
    let id: String
    let nombre: String
    let lugares: Int
}

enum V4RecLogica {
    /// «Publicado · v3», «En revisión · v2», «Sin mapa».
    static func textoDeEstado(_ estado: EstadoMapaRecinto, version: Int) -> String {
        switch estado {
        case .sinMapa: return "Sin mapa"
        default: return "\(estado.titulo) · v\(max(version, 1))"
        }
    }

    static func tono(_ estado: EstadoMapaRecinto) -> V4TonoChip {
        switch estado {
        case .publicado: return .ok
        case .revision: return .aviso
        case .borrador: return .info
        case .archivo, .sinMapa: return .neutro
        }
    }

    /// «5,634 lugares» o «1 lugar».
    static func lugares(_ n: Int) -> String {
        n == 1 ? "1 lugar" : "\(MotorMapa.numero(n)) lugares"
    }

    /// Lo que dice una zona de su cupo, corto (chip y fila): «70» con butacas; «De pie · 40» de pie con aforo; «De pie» sin aforo. Una
    /// zona de pie que el servidor no trae con aforo NUNCA lleva un 0 inventado: se queda sin número.
    static func cupoCorto(_ z: SeccionDoc) -> String {
        if z.conButacas { return MotorMapa.numero(z.lugares) }
        if let c = z.capacidad, c > 0 { return "De pie · \(MotorMapa.numero(c))" }
        return "De pie"
    }

    /// El cupo de una zona dicho completo (voz y detalle): «70 lugares», «De pie · 40» o «De pie».
    static func cupoLargo(_ z: SeccionDoc) -> String {
        if z.conButacas { return lugares(z.lugares) }
        return cupoCorto(z)
    }

    /// Los lugares de las zonas de pie (las que no llevan butacas): su aforo.
    static func dePie(_ doc: MapaDoc) -> Int {
        doc.secciones.filter { (s: SeccionDoc) -> Bool in !s.conButacas }
            .reduce(0) { (acc: Int, s: SeccionDoc) -> Int in acc + s.lugares }
    }

    /// «178 lugares · 40 de pie»: butacas y zonas de pie juntas, el mismo total en la ficha, el plano y la propuesta. Sin zonas de
    /// pie, solo «138 lugares».
    static func totalTexto(_ doc: MapaDoc) -> String {
        let pie: Int = dePie(doc)
        return pie > 0 ? "\(lugares(doc.totalLugares)) · \(MotorMapa.numero(pie)) de pie" : lugares(doc.totalLugares)
    }

    /// «Puebla, Pue. · 5,634 lugares»; sin aforo y sin mapa, «Sin mapa todavía». Con el mapa ya abierto, su total manda sobre el aforo
    /// que guardó el servidor (así la lista y el plano dicen lo mismo).
    static func detalle(_ r: RecintoResumen, total: Int? = nil) -> String {
        var partes: [String] = []
        if !r.lugar.isEmpty { partes.append(r.lugar) }
        let cuantos: Int = (total ?? 0) > 0 ? (total ?? 0) : r.capacidad
        if cuantos > 0 {
            partes.append(lugares(cuantos))
        } else if !r.tieneMapa {
            partes.append("Sin mapa todavía")
        }
        return partes.joined(separator: " · ")
    }

    /// «4 recintos», «1 recinto».
    static func conteo(_ n: Int) -> String { n == 1 ? "1 recinto" : "\(n) recintos" }

    /// Los pisos del mapa (`venue.levels`) con los lugares de sus zonas. Vacío si el mapa no define al menos dos pisos con lugares.
    static func pisos(_ doc: MapaDoc) -> [V4RecPiso] {
        let venue: [String: Any] = (doc.raiz["venue"] as? [String: Any]) ?? [:]
        let niveles: [Any] = (venue["levels"] as? [Any]) ?? []
        var salida: [V4RecPiso] = []
        for n in niveles {
            guard let o = n as? [String: Any] else { continue }
            let id = MapaJSON.texto(o["id"])
            if MapaJSON.vacio(id) { continue }
            let nombre = MapaJSON.texto(o["name"])
            let suma = doc.secciones.filter { (s: SeccionDoc) -> Bool in s.nivelId == id }
                .reduce(0) { (acc: Int, s: SeccionDoc) -> Int in acc + s.lugares }
            if suma > 0 { salida.append(V4RecPiso(id: id, nombre: MapaJSON.vacio(nombre) ? "Piso" : nombre, lugares: suma)) }
        }
        return salida.count >= 2 ? salida : []
    }

    /// El mapa ya se vende o ya tiene boletos: lo que dice el chip «Ventas activas».
    static func ventasActivas(_ flujo: FlujoMapa?) -> Bool {
        guard let flujo else { return false }
        return flujo.boletosVendidos > 0 || flujo.ventasBloqueadas
    }

    /// «sáb 27 feb · 21:00» (hora de México).
    static func fechaCorta(_ iso: String) -> String {
        guard let d = Formato.fecha(iso) else { return "" }
        let f = DateFormatter()
        f.locale = Locale(identifier: "es_MX")
        f.timeZone = TimeZone(identifier: "America/Mexico_City") ?? .current
        f.dateFormat = "EEE d MMM · HH:mm"
        return f.string(from: d).replacingOccurrences(of: ".", with: "").lowercased()
    }

    /// El aforo de la hoja de plantillas, con coma de miles y sin letras («8000» → 8000, «8,000» → 8000, vacío → nil).
    static func entero(_ texto: String) -> Int? { Int(texto.filter { (c: Character) -> Bool in c.isNumber }) }

    /// Entre 20 y 120,000 lugares (`LimitesRecinto`); `nil` si está bien o vacío.
    static func errorDeAforo(_ texto: String) -> String? {
        guard !texto.isEmpty, let n = entero(texto) else { return nil }
        return LimitesRecinto.capacidadValida(n)
            ? nil : "Debe estar entre \(LimitesRecinto.minLugares) y \(MotorMapa.numero(LimitesRecinto.maxLugares))."
    }
}

// MARK: La lista, guardada para cuando no hay señal

/// La última lista de recintos que llegó, en el disco, para enseñarla cuando no hay señal. Va por persona (no se mezcla entre
/// cuentas) y solo guarda lo que ya se ve en la lista; los mapas y las miniaturas siguen su propio camino.
enum V4RecCache {
    private struct Fila: Codable {
        var id: String
        var nombre: String
        var ciudad: String
        var direccion: String
        var capacidad: Int
        var layoutId: String?
        var version: Int
        var estado: String
        var zonas: Int
        var eventos: Int
        var actualizado: String
    }

    private struct Archivo: Codable {
        var usuario: String
        var filas: [Fila]
    }

    private static var url: URL {
        let base = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first ?? FileManager.default.temporaryDirectory
        return base.appendingPathComponent("recintos-lista-v4.json")
    }

    static func guardar(_ lista: [RecintoResumen], usuario: String) {
        let filas: [Fila] = lista.map { (r: RecintoResumen) -> Fila in
            Fila(
                id: r.id, nombre: r.nombre, ciudad: r.ciudad, direccion: r.direccion, capacidad: r.capacidad, layoutId: r.layoutId,
                version: r.version, estado: r.estado.rawValue, zonas: r.zonas, eventos: r.eventos, actualizado: r.actualizado)
        }
        guard let datos = try? JSONEncoder().encode(Archivo(usuario: usuario, filas: filas)) else { return }
        try? datos.write(to: url, options: .atomic)
    }

    static func leer(usuario: String) -> [RecintoResumen]? {
        guard let datos = try? Data(contentsOf: url), let a = try? JSONDecoder().decode(Archivo.self, from: datos),
              a.usuario == usuario, !a.filas.isEmpty else { return nil }
        return a.filas.map { (f: Fila) -> RecintoResumen in
            RecintoResumen(
                id: f.id, nombre: f.nombre, ciudad: f.ciudad, direccion: f.direccion, capacidad: f.capacidad, layoutId: f.layoutId,
                version: f.version, estado: EstadoMapaRecinto(rawValue: f.estado) ?? .sinMapa, zonas: f.zonas, eventos: f.eventos,
                actualizado: f.actualizado)
        }
    }
}

// MARK: Piezas

/// «● Publicado · v3»: el estado del mapa con su punto, del color de lo que significa.
struct V4RecChipEstado: View {
    let estado: EstadoMapaRecinto
    let version: Int

    var body: some View {
        V4AdminChipConPunto(texto: V4RecLogica.textoDeEstado(estado, version: version), tono: V4RecLogica.tono(estado))
            .accessibilityElement(children: .ignore)
            .accessibilityLabel("Mapa: \(V4RecLogica.textoDeEstado(estado, version: version))")
    }
}

/// La silueta del mapa del recinto (la misma imagen que se guarda en el disco); sin mapa, el glifo de mapa sobre fondo hundido.
struct V4RecMiniatura: View {
    @Environment(\.piel) private var piel
    let recinto: RecintoResumen
    let servicio: RecintosServicio
    var ancho: CGFloat = 104
    var alto: CGFloat = 92
    @State private var imagen: UIImage?

    var body: some View {
        let c: V4Colores = piel.v4
        ZStack {
            RoundedRectangle(cornerRadius: V4Radio.md, style: .continuous).fill(imagen == nil ? V4Degradado.acento("recintos", oscuro: piel.oscura).opacity(0.14) : c.card2)
            if let imagen {
                Image(uiImage: imagen)
                    .resizable()
                    .scaledToFit()
                    .padding(V4Espacio.s2)
            } else {
                V4Glifo("map-trifold", .regular, tam: 34)
                    .foregroundStyle(V4Degradado.acento("recintos", oscuro: piel.oscura))
            }
        }
        .frame(width: ancho, height: alto)
        .overlay(RoundedRectangle(cornerRadius: V4Radio.md, style: .continuous).stroke(c.line, lineWidth: 1))
        .clipShape(RoundedRectangle(cornerRadius: V4Radio.md, style: .continuous))
        .accessibilityHidden(true)
        .task(id: MiniaturasMapa.clave(recinto) ?? "sin-mapa") {
            guard recinto.tieneMapa else { return }
            imagen = await MiniaturasMapa.compartida.imagen(para: recinto, servicio: servicio, estiloV4: true)
        }
    }
}

/// El fondo punteado del lienzo del plano.
struct V4RecFondoPuntos: View {
    @Environment(\.piel) private var piel

    var body: some View {
        let punto: Color = piel.v4.line2
        Canvas { (contexto: inout GraphicsContext, tam: CGSize) in
            let paso: CGFloat = 27
            var y: CGFloat = paso / 2
            while y < tam.height {
                var x: CGFloat = paso / 2
                while x < tam.width {
                    contexto.fill(Path(ellipseIn: CGRect(x: x - 1.2, y: y - 1.2, width: 2.4, height: 2.4)), with: .color(punto))
                    x += paso
                }
                y += paso
            }
        }
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }
}

/// Una tarjeta redondeada de 28 pt con el fondo punteado: donde se ve el mapa.
struct V4RecMarcoDeMapa<Contenido: View>: View {
    @Environment(\.piel) private var piel
    var radio: CGFloat = V4Radio.xl
    @ViewBuilder var contenido: () -> Contenido

    var body: some View {
        let c: V4Colores = piel.v4
        ZStack {
            V4RecFondoPuntos()
            contenido()
        }
        .background(c.card)
        .clipShape(RoundedRectangle(cornerRadius: radio, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: radio, style: .continuous).stroke(c.line, lineWidth: 1))
        .v4Sombra(1, radio: radio, c)
    }
}

/// Un botón sin caja para ir dentro de una píldora (cubo, deshacer, rehacer…).
struct V4RecBotonIcono: View {
    @Environment(\.piel) private var piel
    let glifo: String
    let etiqueta: String
    var activo = true
    var identificador: String? = nil
    let accion: () -> Void

    var body: some View {
        Button {
            Haptica.toque(.light)
            accion()
        } label: {
            V4Glifo(glifo, .regular, tam: 24)
                .foregroundStyle(activo ? piel.v4.tx : piel.v4.tx3.opacity(0.7))
                .frame(width: 48, height: 44)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(!activo)
        .accessibilityLabel(etiqueta)
        .modifier(V4RecIdentificador(valor: identificador))
    }
}

private struct V4RecIdentificador: ViewModifier {
    let valor: String?

    func body(content: Content) -> some View {
        if let valor {
            content.accessibilityIdentifier(valor)
        } else {
            content
        }
    }
}

/// La píldora blanca flotante que junta botones de ícono.
struct V4RecPildora<Contenido: View>: View {
    @Environment(\.piel) private var piel
    var vertical = false
    @ViewBuilder var contenido: () -> Contenido

    var body: some View {
        let c: V4Colores = piel.v4
        Group {
            if vertical {
                VStack(spacing: 0) { contenido() }
            } else {
                HStack(spacing: 0) { contenido() }
            }
        }
        .padding(vertical ? V4Espacio.s1 : V4Espacio.s1)
        .background {
            Capsule().fill(c.card).v4Sombra(1, radio: 22, c)
        }
        .overlay(Capsule().stroke(c.line, lineWidth: 1))
    }
}

/// Acercar, alejar y ver todo, sobre el mapa.
struct V4RecControlesZoom: View {
    @Environment(\.piel) private var piel
    let acercar: () -> Void
    let alejar: () -> Void
    let ajustar: () -> Void

    /// El ancho que los mapas le dejan a esta columna al encuadrarse (ella + su margen): ningún lugar ni el escenario queda debajo.
    static let reserva: CGFloat = 52 + V4Espacio.s3 + 6

    var body: some View {
        let c: V4Colores = piel.v4
        VStack(spacing: 0) {
            boton("plus", "Acercar", acercar)
            Rectangle().fill(c.line).frame(width: 30, height: 1)
            boton("minus", "Alejar", alejar)
            Rectangle().fill(c.line).frame(width: 30, height: 1)
            boton("corners-out", "Ver todo el mapa", ajustar)
        }
        .padding(.vertical, V4Espacio.s1)
        .background { RoundedRectangle(cornerRadius: V4Radio.lg, style: .continuous).fill(c.card.opacity(0.96)).v4Sombra(1, radio: V4Radio.lg, c) }
        .overlay(RoundedRectangle(cornerRadius: V4Radio.lg, style: .continuous).stroke(c.line, lineWidth: 1))
        .frame(width: 52)
    }

    private func boton(_ glifo: String, _ etiqueta: String, _ accion: @escaping () -> Void) -> some View {
        Button {
            Haptica.toque(.light)
            accion()
        } label: {
            V4Glifo(glifo, .regular, tam: 24)
                .foregroundStyle(piel.v4.tx)
                .frame(width: 52, height: 48)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(etiqueta)
    }
}

/// La hoja de abajo del plano: esquinas de 28 arriba, asa y sombra hacia arriba. No es una hoja del sistema: vive en la pantalla.
struct V4RecHojaDeAbajo<Contenido: View>: View {
    @Environment(\.piel) private var piel
    /// Si viene, el asa se toca para plegar o abrir la hoja.
    var alTocarAsa: (() -> Void)? = nil
    var etiquetaAsa = "Mostrar u ocultar el detalle"
    @ViewBuilder var contenido: () -> Contenido

    var body: some View {
        let c: V4Colores = piel.v4
        VStack(spacing: V4Espacio.s3) {
            asa(c)
            contenido()
        }
        .padding(.horizontal, V4Espacio.margen)
        .padding(.bottom, V4Espacio.s2)
        .frame(maxWidth: .infinity)
        .background {
            UnevenRoundedRectangle(topLeadingRadius: V4Radio.xl, topTrailingRadius: V4Radio.xl, style: .continuous)
                .fill(c.card)
                .shadow(color: c.tx.opacity(0.10), radius: 18, y: -6)
                .ignoresSafeArea(edges: .bottom)
        }
    }
}

extension V4RecHojaDeAbajo {
    @ViewBuilder fileprivate func asa(_ c: V4Colores) -> some View {
        if let alTocarAsa {
            Button {
                Haptica.toque(.light)
                alTocarAsa()
            } label: {
                Capsule().fill(c.line2).frame(width: 40, height: 5)
                    .frame(maxWidth: .infinity, minHeight: 28)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel(etiquetaAsa)
        } else {
            Capsule().fill(c.line2).frame(width: 40, height: 5).padding(.top, V4Espacio.s2).accessibilityHidden(true)
        }
    }
}

/// Un chip de zona del carrusel de abajo: punto del color de la zona, nombre y lugares.
struct V4RecChipZona: View {
    @Environment(\.piel) private var piel
    let zona: SeccionDoc
    let elegido: Bool
    let accion: () -> Void

    var body: some View {
        let c: V4Colores = piel.v4
        Button {
            Haptica.toque(.light)
            accion()
        } label: {
            HStack(spacing: V4Espacio.s2) {
                Circle().fill(ColorZona.de(zona.color)).frame(width: 20, height: 20).overlay(Circle().stroke(c.line2, lineWidth: 1))
                Text(zona.nombre).font(V4Rol.fuerte.font).foregroundStyle(c.tx).lineLimit(1)
                Text(V4RecLogica.cupoCorto(zona)).font(V4Rol.fuerte.font).foregroundStyle(c.tx2).lineLimit(1)
            }
            .padding(.horizontal, V4Espacio.s4)
            .frame(minHeight: 56)
            .background(Capsule().fill(elegido ? (c.oscuro ? V4Oro.c300.opacity(0.16) : V4Oro.c50) : c.bg2))
            .overlay(Capsule().stroke(elegido ? V4Oro.c500 : Color.clear, lineWidth: 2))
            .contentShape(Capsule())
        }
        .buttonStyle(.plain)
        .accessibilityLabel("\(zona.nombre), \(V4RecLogica.cupoLargo(zona))")
        .accessibilityAddTraits(elegido ? .isSelected : [])
    }
}

/// Una acción de tres en la ficha de la zona (Cambiar nombre, Color, Nivel y protección).
struct V4RecAccionDeZona: View {
    @Environment(\.piel) private var piel
    let glifo: String
    let titulo: String
    let accion: () -> Void

    var body: some View {
        let c: V4Colores = piel.v4
        Button {
            Haptica.toque(.light)
            accion()
        } label: {
            VStack(spacing: V4Espacio.s2) {
                V4Glifo(glifo, .regular, tam: 26).foregroundStyle(c.goldText)
                Text(titulo)
                    .font(V4Rol.etiqueta.font)
                    .foregroundStyle(c.tx)
                    .lineLimit(2)
                    .minimumScaleFactor(0.85)
                    .multilineTextAlignment(.center)
            }
            .frame(maxWidth: .infinity, minHeight: 78)
            .padding(.horizontal, V4Espacio.s2)
            .background(RoundedRectangle(cornerRadius: V4Radio.md, style: .continuous).fill(c.bg2))
            .contentShape(RoundedRectangle(cornerRadius: V4Radio.md, style: .continuous))
        }
        .buttonStyle(V4EstiloPulsado())
        .accessibilityLabel(titulo)
    }
}

// MARK: Íconos en tile y avisos de trabajo

/// Un tile de ícono con volumen sutil: degradado del color del módulo, brillo arriba y el glifo relleno en blanco.
struct V4RecTile: View {
    let glifo: String
    let color: Color
    var lado: CGFloat = 52

    var body: some View {
        let radio: CGFloat = lado * V4Radio.tile
        ZStack {
            RoundedRectangle(cornerRadius: radio, style: .continuous)
                .fill(LinearGradient(colors: [color.opacity(0.82), color], startPoint: .top, endPoint: .bottom))
            RoundedRectangle(cornerRadius: radio, style: .continuous)
                .strokeBorder(LinearGradient(colors: [Color.white.opacity(0.45), Color.white.opacity(0)], startPoint: .top, endPoint: .center), lineWidth: 1.2)
            V4Glifo(glifo, .relleno, tam: lado * 0.5).foregroundStyle(Color.white)
        }
        .frame(width: lado, height: lado)
        .shadow(color: color.opacity(0.30), radius: 6, y: 3)
        .accessibilityHidden(true)
    }
}

/// «Armando el mapa…» sobre el plano mientras corre un trabajo largo del editor (la IA, una plantilla).
struct V4RecTrabajoTarjeta: View {
    @Environment(\.piel) private var piel
    let trabajo: TrabajoMapa
    let cancelar: () -> Void

    var body: some View {
        let c: V4Colores = piel.v4
        ZStack {
            c.scrim.ignoresSafeArea()
            VStack(spacing: V4Espacio.s3) {
                ProgressView().controlSize(.large).tint(V4Oro.c600)
                Text(trabajo.titulo).font(V4Rol.fuerte.font).foregroundStyle(c.tx).multilineTextAlignment(.center)
                Text(trabajo.detalle).font(V4Rol.cuerpo.font).foregroundStyle(c.tx2).multilineTextAlignment(.center)
                TimelineView(.periodic(from: trabajo.inicio, by: 1)) { contexto in
                    Text("\(max(0, Int(contexto.date.timeIntervalSince(trabajo.inicio)))) s")
                        .font(V4Rol.etiqueta.font).monospacedDigit().foregroundStyle(c.tx3)
                }
                if trabajo.cancelable {
                    V4AdminBotonTexto(titulo: "Cancelar", accion: cancelar)
                }
            }
            .padding(V4Espacio.s6)
            .frame(maxWidth: 360)
            .background(RoundedRectangle(cornerRadius: V4Radio.xl, style: .continuous).fill(c.card))
            .padding(V4Espacio.margen)
        }
        .accessibilityElement(children: .contain)
        .accessibilityLabel(trabajo.titulo)
    }
}
