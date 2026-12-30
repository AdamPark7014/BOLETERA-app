import SwiftUI

// Piezas del sistema v4: tarjeta, botón, chip, segmentado, botón redondo, título de sección y arte del evento. Todas leen la piel del
// comprador (`piel.v4`) y el tinte del evento (`\.v4Tinte`); ninguna trae un color propio.

// MARK: Fondo de pantalla

/// El fondo de la pantalla. Dentro de un módulo del administrador (`\.v4Modulo`) lleva arriba un baño de su color que se apaga hacia
/// abajo. El baño se mide desde la orilla de la ventana: el encabezado fijo y lo que corre debajo pintan lo mismo y no hay costura.
struct V4FondoLavado: View {
    @Environment(\.piel) private var piel
    @Environment(\.v4Modulo) private var modulo
    private static let alto: CGFloat = 340

    var body: some View {
        let c: V4Colores = piel.v4
        if let modulo {
            let tono: Color = V4Degradado.acento(modulo, oscuro: c.oscuro)
            let fuerza: Double = c.oscuro ? 0.26 : 0.20
            GeometryReader { (g: GeometryProxy) in
                ZStack(alignment: .top) {
                    c.bg
                    LinearGradient(colors: [tono.opacity(fuerza), tono.opacity(0)], startPoint: .top, endPoint: .bottom)
                        .frame(height: V4FondoLavado.alto)
                        .offset(y: -g.frame(in: .global).minY)
                }
                .frame(width: g.size.width, height: g.size.height, alignment: .top)
                .clipped()
            }
            .allowsHitTesting(false)
            .accessibilityHidden(true)
        } else {
            c.bg
        }
    }
}

private struct V4FondoModifier: ViewModifier {
    func body(content: Content) -> some View {
        content.background(V4FondoLavado().ignoresSafeArea())
    }
}

extension View {
    /// El fondo de pantalla del sistema v4 (llena también bajo las barras del sistema).
    func v4Fondo() -> some View {
        modifier(V4FondoModifier())
    }
}

// MARK: Tarjeta

/// Una tarjeta: una sola capa, esquinas de 22 y sombra 1. El contenido ya trae su relleno (16 por omisión).
struct V4Tarjeta<Contenido: View>: View {
    @Environment(\.piel) private var piel
    var relleno: CGFloat = V4Espacio.s4
    var radio: CGFloat = V4Radio.lg
    var nivel: Int = 1
    @ViewBuilder var contenido: () -> Contenido

    var body: some View {
        let c: V4Colores = piel.v4
        contenido()
            .padding(relleno)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background {
                let forma: RoundedRectangle = RoundedRectangle(cornerRadius: radio, style: .continuous)
                if let clave = piel.sobre {
                    forma
                        .fill(V4Degradado.de(clave))
                        .overlay {
                            forma.strokeBorder(
                                V4Degradado.esFirma(clave) ? V4Oro.c500.opacity(0.55) : Color.white.opacity(0.16), lineWidth: 1)
                        }
                        .shadow(color: V4Degradado.color(clave).opacity(0.28), radius: 14, x: 0, y: 8)
                } else {
                    forma.fill(c.card).v4Sombra(nivel, radio: radio, c)
                }
            }
    }
}

// MARK: Botón

enum V4EstiloBoton {
    /// Tinta (negro; champaña en Noche) con letra champaña: la acción de la pantalla. Una por pantalla.
    case principal
    /// Tarjeta con filo.
    case secundario
    /// Hueco (`bg2`): acciones de apoyo.
    case tonal
    /// Solo letra.
    case texto
    /// Rojo suave: cancelar, quitar.
    case peligro
}

private struct V4CuerpoDeBoton: View {
    @Environment(\.piel) private var piel
    @Environment(\.isEnabled) private var habilitado
    @Environment(\.dynamicTypeSize) private var tamanoDeLetra
    let configuracion: ButtonStyleConfiguration
    let estilo: V4EstiloBoton
    let alto: CGFloat
    let ancho: Bool

    var body: some View {
        let c: V4Colores = piel.v4
        let fondo: Color = colorDeFondo(c)
        let letra: Color = colorDeLetra(c)
        let filo: Color = (estilo == .secundario && habilitado) ? c.line2 : Color.clear
        let maxAncho: CGFloat? = ancho ? CGFloat.infinity : nil
        configuracion.label
            .font(V4Rol.fuerte.font)
            .foregroundStyle(letra)
            // Con letra grande el texto puede pasar a dos renglones y el botón crece: nada se corta.
            .lineLimit(Adaptable.esLetraGrande(tamanoDeLetra) ? 3 : 1)
            .minimumScaleFactor(Adaptable.esLetraGrande(tamanoDeLetra) ? 1 : 0.8)
            .multilineTextAlignment(.center)
            .padding(.horizontal, V4Espacio.s6)
            .padding(.vertical, Adaptable.esLetraGrande(tamanoDeLetra) ? V4Espacio.s2 : 0)
            .frame(maxWidth: maxAncho, minHeight: alto)
            .background(Capsule(style: .continuous).fill(fondo))
            .overlay(Capsule(style: .continuous).strokeBorder(filo, lineWidth: 1))
            .scaleEffect(configuracion.isPressed ? 0.98 : 1)
            .brightness(configuracion.isPressed ? (c.oscuro ? 0.06 : -0.04) : 0)
            .animation(V4Mov.suave, value: configuracion.isPressed)
            .contentShape(Capsule(style: .continuous))
    }

    private func colorDeFondo(_ c: V4Colores) -> Color {
        if !habilitado && estilo != .texto { return c.bg2 }
        switch estilo {
        case .principal: return c.ink
        case .secundario: return c.card
        case .tonal: return c.bg2
        case .texto: return Color.clear
        case .peligro: return c.badBg
        }
    }

    private func colorDeLetra(_ c: V4Colores) -> Color {
        if !habilitado { return c.tx3 }
        switch estilo {
        case .principal: return c.onInk
        case .secundario, .tonal, .texto: return c.tx
        case .peligro: return c.bad
        }
    }
}

struct V4EstiloDeBoton: ButtonStyle {
    var estilo: V4EstiloBoton = .principal
    var alto: CGFloat = 56
    var ancho = true

    func makeBody(configuration: Configuration) -> some View {
        V4CuerpoDeBoton(configuracion: configuration, estilo: estilo, alto: alto, ancho: ancho)
    }
}

/// El botón del sistema v4: pastilla de 56 pt (48 mínimo), con glifo opcional a la izquierda. `cargando` lo deja sin respuesta y con
/// una ruedita en lugar del glifo.
struct V4Boton: View {
    let titulo: String
    var glifo: String? = nil
    var estilo: V4EstiloBoton = .principal
    var alto: CGFloat = 56
    var ancho = true
    var cargando = false
    let accion: () -> Void

    var body: some View {
        Button {
            Haptica.toque(.light)
            accion()
        } label: {
            HStack(spacing: V4Espacio.s2) {
                if cargando {
                    ProgressView()
                        .progressViewStyle(.circular)
                } else if let glifo {
                    V4Glifo(glifo, .relleno, tam: 20)
                }
                V4TextoConPunto(titulo)
            }
        }
        .buttonStyle(V4EstiloDeBoton(estilo: estilo, alto: alto, ancho: ancho))
        .allowsHitTesting(!cargando)
        .accessibilityLabel(titulo)
    }
}

// MARK: Chip

enum V4TonoChip {
    case neutro
    /// Del color del evento.
    case evento
    case ok
    case aviso
    case malo
    case info
    /// Champaña.
    case oro
}

/// Una etiqueta corta (categoría, edad, estado). Letra de 13 pt (12 como mínimo en apps), nunca se parte en dos renglones.
struct V4Chip: View {
    @Environment(\.piel) private var piel
    @Environment(\.v4Tinte) private var tinte
    let texto: String
    var glifo: String? = nil
    var tono: V4TonoChip = .neutro
    /// Con más de uno, un estado largo se parte en renglones en vez de empujar a los demás.
    var lineas = 1

    var body: some View {
        let c: V4Colores = piel.v4
        let par: (fondo: Color, letra: Color) = colores(c)
        HStack(spacing: V4Espacio.s1) {
            if let glifo {
                V4Glifo(glifo, .relleno, tam: 14)
            }
            Text(texto)
                .font(V4Rol.etiqueta.font)
                .lineLimit(lineas)
                .multilineTextAlignment(.leading)
        }
        .foregroundStyle(par.letra)
        .padding(.horizontal, V4Espacio.s3)
        .padding(.vertical, lineas > 1 ? 4 : 0)
        .frame(minHeight: 28)
        .background(Capsule(style: .continuous).fill(par.fondo))
        .fixedSize(horizontal: lineas == 1, vertical: lineas > 1)
    }

    private func colores(_ c: V4Colores) -> (fondo: Color, letra: Color) {
        switch tono {
        case .neutro: return (c.bg2, c.tx2)
        case .evento: return (tinte.evSoft, tinte.evInk)
        case .ok: return (c.okBg, c.ok)
        case .aviso: return (c.warnBg, c.warn)
        case .malo: return (c.badBg, c.bad)
        case .info: return (c.infoBg, c.info)
        case .oro: return (c.oscuro ? V4Oro.c300.opacity(0.16) : V4Oro.c100, c.goldText)
        }
    }
}

// MARK: Letra grande

/// Una fila que, con letra de accesibilidad, pasa a columna: el ícono o el cartel arriba y el texto a todo el ancho.
struct V4FilaAdaptable<Contenido: View>: View {
    @Environment(\.dynamicTypeSize) private var tamanoDeLetra
    var alineacion: VerticalAlignment = .center
    var espacio: CGFloat = V4Espacio.s3
    @ViewBuilder var contenido: () -> Contenido

    var body: some View {
        let acomodo: AnyLayout = Adaptable.esLetraGrande(tamanoDeLetra)
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: V4Espacio.s3))
            : AnyLayout(HStackLayout(alignment: alineacion, spacing: espacio))
        acomodo { contenido() }
    }
}

/// «Entendido · siguiente»: con letra de accesibilidad, si no cabe en un renglón, el último dato baja al siguiente y el punto no queda
/// colgando al final. Con letra normal es el texto de siempre.
struct V4TextoConPunto: View {
    @Environment(\.dynamicTypeSize) private var tamanoDeLetra
    let texto: String

    init(_ texto: String) { self.texto = texto }

    var body: some View {
        if Adaptable.esLetraGrande(tamanoDeLetra), let punto = texto.range(of: " · ", options: .backwards) {
            ViewThatFits(in: .horizontal) {
                Text(texto).lineLimit(1)
                Text(texto.replacingCharacters(in: punto, with: "\n").sinPuntoAlInicio)
            }
            .accessibilityLabel(texto)
        } else {
            Text(texto.sinPuntoAlInicio)
        }
    }
}

/// Un texto que no parte ninguna palabra: con letra de accesibilidad, si la palabra más larga no cabe en el ancho, baja de tamaño lo
/// justo («identificaci / ón» pasa a leerse entero). Con letra normal es el texto tal cual.
struct V4TextoEntero<Contenido: View>: View {
    @Environment(\.dynamicTypeSize) private var tamanoDeLetra
    let texto: String
    let pintar: (Text) -> Contenido

    init(_ texto: String, @ViewBuilder pintar: @escaping (Text) -> Contenido) {
        self.texto = texto
        self.pintar = pintar
    }

    var body: some View {
        if Adaptable.esLetraGrande(tamanoDeLetra) {
            ViewThatFits(in: .horizontal) {
                candidato(.accessibility5)
                candidato(.accessibility1)
                candidato(.xLarge)
                candidato(.medium)
            }
        } else {
            pintar(Text(texto))
        }
    }

    /// Lo que se mide es la palabra más larga; lo que se ve es el texto completo, en los renglones que haga falta.
    private func candidato(_ tope: DynamicTypeSize) -> some View {
        ZStack {
            pintar(Text(texto.palabraMasLarga))
                .lineLimit(1)
                .fixedSize()
                .hidden()
                .accessibilityHidden(true)
            pintar(Text(texto))
                .fixedSize(horizontal: false, vertical: true)
                .frame(idealWidth: 0)
        }
        .dynamicTypeSize(min(tamanoDeLetra, tope))
    }
}

private struct V4Lineas: ViewModifier {
    @Environment(\.dynamicTypeSize) private var tamanoDeLetra
    let maximo: Int

    func body(content: Content) -> some View {
        content.lineLimit(Adaptable.esLetraGrande(tamanoDeLetra) ? nil : maximo)
    }
}

extension View {
    /// `lineLimit` con letra normal; con letra de accesibilidad el texto va completo.
    func v4Lineas(_ maximo: Int) -> some View { modifier(V4Lineas(maximo: maximo)) }
}

extension String {
    /// La palabra con más letras: la que decide si un texto cabe sin partirse. Cuenta como corte cualquier espacio normal o salto.
    var palabraMasLarga: String {
        let palabras: [Substring] = split(whereSeparator: { (l: Character) -> Bool in l == " " || l == "\n" })
        return palabras.max(by: { (a: Substring, b: Substring) -> Bool in a.count < b.count }).map(String.init) ?? self
    }

    /// Al partirse en renglones, ninguno empieza con el punto medio («Comprar · 1 boleto»).
    var sinPuntoAlInicio: String { replacingOccurrences(of: " · ", with: "\u{00A0}· ") }

    /// En una frase de varios renglones, la última palabra nunca queda sola: baja acompañada de la anterior («abra la / venta.»).
    /// Si las dos juntas son largas («toca «Transferir».») no se pegan: dejaban un hueco en el renglón de arriba.
    /// Las frases cortas y los finales largos se quedan como están. Quien lo pinte deja el texto original en VoiceOver.
    var sinPalabraSola: String {
        let palabras: [Substring] = split(separator: " ")
        guard palabras.count >= 5, let ultimo = lastIndex(of: " ") else { return self }
        let cola: Int = palabras[palabras.count - 1].count + palabras[palabras.count - 2].count
        guard cola <= 14 else { return self }
        return String(self[..<ultimo]) + "\u{00A0}" + String(self[index(after: ultimo)...])
    }
}

/// Datos cortos separados por «·»: en un renglón si caben; si no, uno debajo del otro, sin dejar el punto colgando.
struct V4Renglones: View {
    let partes: [String]
    let centrado: Bool

    init(_ partes: [String], centrado: Bool = false) {
        self.partes = partes
        self.centrado = centrado
    }

    /// Un renglón ya armado («Mar 29 dic · 05:24 · Arena Ciudad»): si no cabe, la hora baja con su día y el recinto va aparte.
    init(linea: String, centrado: Bool = false) {
        self.init(V4Renglones.grupos(linea), centrado: centrado)
    }

    /// Parte por «·» y deja la hora pegada a lo que lleva antes.
    static func grupos(_ linea: String) -> [String] {
        var salida: [String] = []
        for pieza: String in linea.components(separatedBy: " · ") where !pieza.isEmpty {
            let esHora: Bool = pieza.range(of: #"^\d{1,2}:\d{2}( h)?$"#, options: .regularExpression) != nil
            if esHora, let anterior: String = salida.last {
                salida[salida.count - 1] = anterior + " · " + pieza
            } else {
                salida.append(pieza)
            }
        }
        return salida
    }

    var body: some View {
        let junto: String = partes.joined(separator: " · ")
        ViewThatFits(in: .horizontal) {
            Text(junto).lineLimit(1)
            VStack(alignment: centrado ? .center : .leading, spacing: 0) {
                ForEach(Array(partes.enumerated()), id: \.offset) { (_: Int, parte: String) in
                    renglon(parte)
                }
            }
        }
        .multilineTextAlignment(centrado ? .center : .leading)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(junto)
    }

    /// Un dato en su renglón. Si trae la hora y ni así cabe, la hora baja sola pero sin dejar el «·» colgando arriba.
    @ViewBuilder
    private func renglon(_ parte: String) -> some View {
        let piezas: [String] = parte.components(separatedBy: " · ")
        if piezas.count > 1 {
            ViewThatFits(in: .horizontal) {
                Text(parte).lineLimit(1)
                VStack(alignment: centrado ? .center : .leading, spacing: 0) {
                    ForEach(Array(piezas.enumerated()), id: \.offset) { (_: Int, pieza: String) in
                        Text(pieza).fixedSize(horizontal: false, vertical: true)
                    }
                }
            }
        } else {
            Text(parte).fixedSize(horizontal: false, vertical: true)
        }
    }
}

/// Una fila que se desliza de lado: la orilla derecha se desvanece y avisa que hay más. La fila deja `V4FilaDeLado.aire` al final.
enum V4FilaDeLado {
    static let aire: CGFloat = 24
}

extension View {
    func v4SigueDeLado() -> some View {
        mask {
            HStack(spacing: 0) {
                Rectangle().fill(Color.black)
                LinearGradient(colors: [Color.black, Color.black.opacity(0)], startPoint: .leading, endPoint: .trailing)
                    .frame(width: V4FilaDeLado.aire)
            }
        }
    }
}

// MARK: Segmentado

/// Segmentado de dos a cuatro opciones (Plano | 3D, Hoy | 7 días | 30 días, Precio | Ocupación): pista `bg2` y pastilla de tarjeta
/// que se desliza. Cada opción es un objetivo táctil de 44 pt de alto.
struct V4Segmentado: View {
    @Environment(\.piel) private var piel
    @Environment(\.v4Modulo) private var modulo
    @Environment(\.dynamicTypeSize) private var tamanoDeLetra
    @Namespace private var espacio
    let opciones: [String]
    @Binding var seleccion: Int
    var alto: CGFloat = 44
    /// Sobre un arte o una escena: la pista es de vidrio (como la barra) en lugar del hueco liso.
    var sobreArte = false

    var body: some View {
        let c: V4Colores = piel.v4
        let pintada: String? = sobreArte ? nil : modulo.flatMap { (m: String) -> String? in V4Degradado.esFirma(m) ? nil : m }
        HStack(spacing: 0) {
            ForEach(Array(opciones.enumerated()), id: \.offset) { (item: (offset: Int, element: String)) in
                let i: Int = item.offset
                let texto: String = item.element
                let activa: Bool = i == seleccion
                Button {
                    guard !activa else { return }
                    Haptica.toque(.light)
                    withAnimation(V4Mov.suave) { seleccion = i }
                } label: {
                    Text(texto)
                        .font(activa ? .custom(V4Fuente.semibold, size: 14, relativeTo: .subheadline) : V4Rol.etiqueta.font)
                        .foregroundStyle(activa ? (pintada == nil ? c.tx : Color.white) : c.tx2)
                        .lineLimit(1)
                        .minimumScaleFactor(Adaptable.esLetraGrande(tamanoDeLetra) ? 0.6 : 0.8)
                        .frame(maxWidth: .infinity, minHeight: alto - 6)
                        .background {
                            if activa {
                                Capsule(style: .continuous)
                                    // De noche la pastilla se aclara: con el tono de tarjeta quedaba igual que la pista y no se veía cuál va.
                                    .fill(pintada.map { (m: String) -> AnyShapeStyle in AnyShapeStyle(V4Degradado.de(m)) }
                                        ?? AnyShapeStyle(c.oscuro ? c.tx.opacity(0.18) : c.card))
                                    .v4Sombra(1, radio: (alto - 6) / 2, c)
                                    .matchedGeometryEffect(id: "pastilla", in: espacio)
                            }
                        }
                        .contentShape(Capsule(style: .continuous))
                }
                .buttonStyle(.plain)
                .accessibilityLabel(texto)
                .accessibilityAddTraits(activa ? AccessibilityTraits([.isButton, .isSelected]) : AccessibilityTraits.isButton)
            }
        }
        // Hasta aquí crece: más allá, una opción larga se encogía sola y quedaba más chica que sus vecinas.
        .dynamicTypeSize(...DynamicTypeSize.xxLarge)
        .padding(3)
        .background {
            if sobreArte {
                Capsule(style: .continuous).fill(.ultraThinMaterial)
                    .overlay(Capsule(style: .continuous).fill(c.glass))
                    .overlay(Capsule(style: .continuous).strokeBorder(c.glassLine, lineWidth: 1))
            } else {
                Capsule(style: .continuous).fill(c.bg2)
            }
        }
    }
}

// MARK: Botón redondo

/// Círculo de 44 pt con un glifo: sobre arte va de vidrio (blanco 84 % en Marfil, #1A1A20 72 % en Noche con desenfoque); sobre la
/// pantalla va de tarjeta con sombra 1.
struct V4BotonRedondo: View {
    @Environment(\.piel) private var piel
    let glifo: String
    let etiqueta: String
    var peso: V4Peso = .regular
    var lado: CGFloat = 44
    var sobreArte = false
    /// Resalta el glifo con el acento del tema (corazón guardado, filtro activo).
    var activo = false
    let accion: () -> Void

    var body: some View {
        let c: V4Colores = piel.v4
        Button {
            Haptica.toque(.light)
            accion()
        } label: {
            V4Glifo(glifo, peso, tam: lado * 0.46)
                .foregroundStyle(activo ? V4Modulos.coral : c.tx)
                .frame(width: lado, height: lado)
                .background {
                    if sobreArte {
                        Circle().fill(.ultraThinMaterial)
                            .overlay(Circle().fill(c.glass))
                            .overlay(Circle().strokeBorder(c.glassLine, lineWidth: 1))
                    } else {
                        Circle().fill(c.card).v4Sombra(1, radio: lado / 2, c)
                    }
                }
                .contentShape(Circle())
        }
        .buttonStyle(V4EstiloPulsado())
        .frame(minWidth: V4Espacio.toqueMinimo, minHeight: V4Espacio.toqueMinimo)
        .accessibilityLabel(etiqueta)
    }
}

/// Estilo sin decoración que solo hace «hundirse» al tocar (120 ms).
struct V4EstiloPulsado: ButtonStyle {
    var hundimiento: CGFloat = 0.94

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .scaleEffect(configuration.isPressed ? hundimiento : 1)
            .animation(V4Mov.suave, value: configuration.isPressed)
    }
}

// MARK: Título de sección

/// Título de sección (20 pt, ancho 108) con un enlace opcional a la derecha («Ver todo»).
struct V4TituloSeccion: View {
    @Environment(\.piel) private var piel
    let titulo: String
    var accionTitulo: String? = nil
    var accion: (() -> Void)? = nil

    var body: some View {
        let c: V4Colores = piel.v4
        V4FilaAdaptable(alineacion: .firstTextBaseline, espacio: 0) {
            V4TextoEntero(titulo) { (t: Text) in
                t.v4(.seccion)
                    .foregroundStyle(c.tx)
                    .accessibilityAddTraits(.isHeader)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.trailing, accion == nil ? 0 : V4Espacio.s3)
            if let accionTitulo, let accion {
                Button {
                    accion()
                } label: {
                    Text(accionTitulo)
                        .font(V4Rol.etiqueta.font)
                        .foregroundStyle(c.goldText)
                        .frame(minHeight: V4Espacio.toqueMinimo)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
            }
        }
    }
}

// MARK: Arte del evento

/// De dónde sale la imagen de un evento y cómo se ancla: la URL de la variante que toca a la pantalla, la proporción del archivo y el punto
/// focal de ESA imagen. Sin `artwork` (evento viejo o API sin desplegar) es la imagen de siempre, centrada.
struct V4ArteFuente: Equatable {
    var url: URL?
    /// Ancho / alto del archivo; `nil` si no se sabe (imagen de siempre): se centra.
    var aspecto: Double? = nil
    /// Punto del archivo que nunca se corta (0 a 1).
    var enfoque: (x: Double, y: Double) = (0.5, 0.5)

    static func == (a: V4ArteFuente, b: V4ArteFuente) -> Bool {
        a.url == b.url && a.aspecto == b.aspecto && a.enfoque.x == b.enfoque.x && a.enfoque.y == b.enfoque.y
    }

    static let ninguna = V4ArteFuente(url: nil)
}

/// El arte de un evento: la imagen llena el marco (nunca se estira ni se corta la cara: se ancla por el punto focal) y, mientras carga
/// o si no hay, un fondo del tinte del evento con el ícono de su categoría. Aparece con un fundido de 220 ms.
struct V4Arte: View {
    @Environment(\.v4Tinte) private var tinte
    let fuente: V4ArteFuente
    /// Glifo Phosphor del respaldo (el del ícono del arte o el de la categoría).
    var glifo: String = "ticket"
    init(url: URL?, glifo: String = "ticket") {
        self.fuente = V4ArteFuente(url: url)
        self.glifo = glifo
    }

    init(_ fuente: V4ArteFuente, glifo: String = "ticket") {
        self.fuente = fuente
        self.glifo = glifo
    }

    var body: some View {
        GeometryReader { (geo: GeometryProxy) in
            ZStack(alignment: .topLeading) {
                if let url = fuente.url {
                    V4Foto(url: url, marco: geo.size) { (imagen: Image) in
                        anclada(imagen, en: geo.size)
                    } respaldo: { (fallo: Bool) in
                        respaldo(geo.size, conIcono: fallo)
                    }
                } else {
                    respaldo(geo.size, conIcono: true)
                }
            }
            .frame(width: geo.size.width, height: geo.size.height, alignment: .topLeading)
            .clipped()
        }
        .accessibilityHidden(true)
    }

    /// `object-fit: cover; object-position: focal`: la imagen cubre el marco y el exceso se recorta del lado contrario al punto focal.
    @ViewBuilder
    private func anclada(_ imagen: Image, en marco: CGSize) -> some View {
        if let aspecto = fuente.aspecto, aspecto > 0, marco.width > 0, marco.height > 0 {
            let cubre: CGSize = V4ArteGeometria.tamanoQueCubre(marco: marco, aspecto: aspecto)
            let desde: CGPoint = V4ArteGeometria.desplazamiento(marco: marco, imagen: cubre, enfoque: fuente.enfoque)
            imagen
                .resizable()
                .frame(width: cubre.width, height: cubre.height)
                .offset(x: desde.x, y: desde.y)
        } else {
            imagen
                .resizable()
                .scaledToFill()
                .frame(width: marco.width, height: marco.height)
                .clipped()
        }
    }

    /// Sin foto, un cartel chico enseña el ícono 3D de su categoría, a color; en una portada grande queda el glifo tenue, porque encima van
    /// las letras. Mientras la foto baja no se pinta ícono: aparecía y se iba.
    private func respaldo(_ tam: CGSize, conIcono: Bool) -> some View {
        let menor: CGFloat = min(tam.width, tam.height)
        return ZStack {
            LinearGradient(colors: [tinte.evDeep, tinte.ev.opacity(0.85)], startPoint: .topLeading, endPoint: .bottomTrailing)
            if conIcono {
                if menor <= V4Modulo.ladoDeCartel, let clave = V4Modulo.iconoDelGlifo(glifo) {
                    V4IconoModulo(clave, lado: max(20, menor * 0.56))
                } else {
                    V4Glifo(glifo, .relleno, tam: max(24, menor * 0.34))
                        .foregroundStyle(Color.white.opacity(0.32))
                }
            }
        }
        .frame(width: tam.width, height: tam.height)
    }
}

/// La cuenta del anclaje por punto focal, aparte para probarla.
enum V4ArteGeometria {
    /// El tamaño mínimo con la proporción de la imagen que cubre todo el marco.
    static func tamanoQueCubre(marco: CGSize, aspecto: Double) -> CGSize {
        let a: CGFloat = CGFloat(aspecto)
        var ancho: CGFloat = marco.width
        var alto: CGFloat = marco.width / a
        if alto < marco.height {
            alto = marco.height
            ancho = marco.height * a
        }
        return CGSize(width: ancho, height: alto)
    }

    /// Cuánto se corre la imagen (negativo o cero) para que el punto focal quede en la misma fracción del marco que en la imagen.
    static func desplazamiento(marco: CGSize, imagen: CGSize, enfoque: (x: Double, y: Double)) -> CGPoint {
        let x: CGFloat = (marco.width - imagen.width) * CGFloat(min(max(enfoque.x, 0), 1))
        let y: CGFloat = (marco.height - imagen.height) * CGFloat(min(max(enfoque.y, 0), 1))
        return CGPoint(x: min(x, 0), y: min(y, 0))
    }
}

extension V4Modulo {
    /// El glifo Phosphor del módulo de una categoría del API, para el respaldo del arte.
    static func glifoDeCategoria(_ clave: String?) -> String {
        V4Catalogos.categoria(clave).glifo
    }

    /// Hasta este lado un arte es un cartel de lista; más grande, una portada con letras encima.
    static let ladoDeCartel: CGFloat = 160

    /// El ícono 3D que toca a cada glifo de respaldo; `nil` = no tiene y se queda el glifo.
    static func iconoDelGlifo(_ glifo: String) -> String? {
        switch glifo {
        case "microphone-stage", "music-notes": return "musica"
        case "mask-happy": return "teatro"
        case "smiley": return "comedia"
        case "soccer-ball", "basketball": return "deportes"
        case "star", "tent": return "festivales"
        case "users-three": return "familiar"
        case "presentation-chart": return "conferencias"
        case "paint-brush-broad": return "arte"
        case "ticket", "sparkle": return "eventos"
        case "map-pin": return "recintos"
        default: return nil
        }
    }

    /// El glifo del respaldo de un evento: el ícono que el API eligió para su arte (`mic`, `ball`, `theater`…) y, sin él, el de su categoría.
    static func glifoDelEvento(icono: String?, categoria: String?) -> String {
        switch (icono ?? "").lowercased() {
        case "mic": return "microphone-stage"
        case "music", "guitar": return "music-notes"
        case "theater": return "mask-happy"
        case "laugh": return "smiley"
        case "ball": return "soccer-ball"
        case "trophy", "star": return "star"
        case "family": return "users-three"
        case "talk": return "presentation-chart"
        case "ticket": return "ticket"
        default: return glifoDeCategoria(categoria)
        }
    }
}

// MARK: Velo bajo la barra de estado

private struct V4ScrimBarraEstado: ViewModifier {
    @Environment(\.piel) private var piel
    let activo: Bool

    func body(content: Content) -> some View {
        content.overlay(alignment: .top) {
            let arriba: CGFloat = MainActor.assumeIsolated { AreaSegura.arriba }
            if activo && arriba > 0 {
                V4FondoLavado()
                    .frame(height: arriba + 12)
                    .mask {
                        VStack(spacing: 0) {
                            Rectangle().frame(height: arriba)
                            LinearGradient(colors: [.black, .clear], startPoint: .top, endPoint: .bottom).frame(height: 12)
                        }
                    }
                .allowsHitTesting(false)
                .accessibilityHidden(true)
                .ignoresSafeArea(edges: .top)
            }
        }
    }
}

extension View {
    /// El fondo v4 bajo la barra de estado: lo que se desplaza no choca con el reloj. `activo: false` no pone nada.
    func v4ScrimBarraEstado(activo: Bool = true) -> some View {
        modifier(V4ScrimBarraEstado(activo: activo))
    }
}
