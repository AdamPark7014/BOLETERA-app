import PhotosUI
import SwiftUI
import UIKit

// Administración v4 · Crear evento: las piezas que comparten todas las pantallas del flujo (marco con botón de regreso y título
// grande, tarjeta, campos, chips de categoría, botón con glifo y avisos). Solo es presentación: las reglas, el borrador y el alta
// siguen siendo `AdminEvCrearModelo` / `AdminEvCrearReglas` / `AdminEventosCrear`, las mismas de Android.

// MARK: Lógica chica (pura)

enum V4AdminCrearLogica {
    /// De dónde salió un dato que leyó la IA (`cartel`, `texto`, `deducido`, `falta`); `nil` si el borrador no es de la IA o la
    /// IA no marcó ese dato. Se prueban varias llaves porque el servidor las llama distinto según el campo.
    static func origen(_ b: AdminEvBorrador, _ claves: [String]) -> String? {
        if b.origen != "ia" { return nil }
        for clave in claves {
            if let dato = b.evidencia[clave], !dato.etiqueta.isEmpty { return dato.origen }
        }
        return nil
    }

    /// Color de la zona en la lista (la misma serie de las láminas: dos tonos champaña y tres apagados).
    static func colorDeZona(_ indice: Int) -> Color {
        let serie: [Color] = [
            V4Oro.c200, V4Oro.c400, V4Modulos.coral.opacity(0.62), V4Modulos.esmeralda.opacity(0.55), V4Modulos.violeta.opacity(0.55),
        ]
        return serie[((indice % serie.count) + serie.count) % serie.count]
    }

    /// Lo que se dice cuando alguna zona no trae cupo, en lugar de un «0 lugares» que parece un dato.
    static let faltaElCupo = "Falta el cupo por zona"

    /// ¿Alguna zona no trae cupo (o trae cero)?
    static func hayZonaSinCupo(_ zonas: [AdminEvZonaBorrador]) -> Bool {
        zonas.contains(where: { (z: AdminEvZonaBorrador) -> Bool in (z.cupo ?? 0) <= 0 })
    }

    /// El cupo total de las zonas, o «Falta el cupo por zona» si alguna no lo trae (un total a medias engaña).
    static func cupoTotalTexto(_ zonas: [AdminEvZonaBorrador]) -> String {
        if hayZonaSinCupo(zonas) { return faltaElCupo }
        let total: Int = zonas.reduce(0) { (suma: Int, z: AdminEvZonaBorrador) -> Int in suma + (z.cupo ?? 0) }
        return Formato.entero(total)
    }

    /// La tarjeta de la revisión donde se arregla una falta: «datos», «fecha», «zonas» o «extras».
    static func anclaDeLaFalta(_ campo: AdminEvCampo) -> String {
        switch campo {
        case .titulo: return "datos"
        case .inicio, .fin, .puertas, .abreVenta, .recinto: return "fecha"
        case .zonas: return "zonas"
        case .funciones: return "extras"
        }
    }

    /// Las faltas para el aviso de arriba: un estadio sin precios trae decenas iguales, así que se dicen las primeras y cuántas más.
    static func lineasDeFaltas(_ faltas: [AdminEvFalta], maximo: Int = 6) -> [String] {
        let primeras: [String] = faltas.prefix(maximo).map { (f: AdminEvFalta) -> String in f.mensaje }
        return faltas.count > maximo ? primeras + ["Y \(faltas.count - maximo) más."] : primeras
    }

    /// «409 lugares», «1 lugar» o «Sin cupo todavía».
    static func textoDeLugares(_ cupo: Int?) -> String {
        guard let cupo, cupo > 0 else { return "Sin cupo todavía" }
        return cupo == 1 ? "1 lugar" : "\(Formato.entero(cupo)) lugares"
    }

    /// «Cupo de todas las zonas: **871** de **5,634** lugares del recinto.» (con negritas en markdown); `nil` sin cupo.
    static func cupoEnMarkdown(total: Int, aforo: Int) -> String? {
        if total <= 0 { return nil }
        if aforo > 0 {
            return "Cupo de todas las zonas: **\(Formato.entero(total))** de **\(Formato.entero(aforo))** lugares del recinto."
        }
        return "Cupo de todas las zonas: **\(Formato.entero(total))** lugares."
    }
}

// MARK: Botón con glifo

/// El botón de las pantallas de crear: el mismo estilo del sistema, pero con el peso del glifo a elegir (la lámina usa palomita
/// y plumón sin relleno).
struct V4AdminBotonConGlifo: View {
    let titulo: String
    var glifo: String? = nil
    var peso: V4Peso = .regular
    var estilo: V4EstiloBoton = .principal
    var alto: CGFloat = 56
    var cargando = false
    /// Lo que lee VoiceOver y buscan las pruebas, si no es el título.
    var etiqueta: String? = nil
    let accion: () -> Void

    var body: some View {
        Button {
            Haptica.toque(.light)
            accion()
        } label: {
            HStack(spacing: V4Espacio.s2) {
                if cargando {
                    ProgressView().progressViewStyle(.circular)
                } else if let glifo {
                    V4Glifo(glifo, peso, tam: 20)
                }
                Text(titulo)
            }
        }
        .buttonStyle(V4EstiloDeBoton(estilo: estilo, alto: alto, ancho: true))
        .allowsHitTesting(!cargando)
        .accessibilityLabel(etiqueta ?? titulo)
    }
}

// MARK: Marco de cada pantalla

/// Lo que comparten todas las pantallas de crear: botón redondo de regreso, título grande con su renglón de apoyo, el contenido que
/// se desplaza y, abajo, el pie fijo con el botón (el contenido pasa por debajo, fundido). Con 700 pt de ancho o más (iPad, teléfono
/// acostado) el título se pone junto al botón y `contenido(true)` arma dos columnas.
struct V4AdminCrearMarco<Contenido: View, Pie: View>: View {
    @Environment(\.piel) private var piel
    @Environment(\.accessibilityReduceMotion) private var reducirMovimiento
    @Environment(\.v4Modulo) private var modulo
    @Environment(\.dynamicTypeSize) private var tamanoDeLetra
    let titulo: String
    var subtitulo: String? = nil
    var glifoAtras: String = "caret-left"
    var etiquetaAtras: String = "Atrás"
    var senalDeSubir: Int = 0
    /// Una tarjeta a la que ir (su `id`) cuando `senalDeDestino` sube: «Crear evento» lleva a lo que falta.
    var destino: String? = nil
    var senalDeDestino: Int = 0
    var bloqueado: Bool = false
    var hayPie: Bool = true
    /// El renglón de arriba del botón («Se crea como borrador…»).
    var nota: String? = nil
    /// Algo a la derecha del botón de regreso (el «recargar» de una lista, por ejemplo).
    var accesorio: AnyView? = nil
    let alAtras: () -> Void
    @ViewBuilder let contenido: (_ ancho: Bool) -> Contenido
    @ViewBuilder let pie: () -> Pie

    var body: some View {
        GeometryReader { (geo: GeometryProxy) in
            let ancho: Bool = geo.size.width >= 700
            VStack(spacing: 0) {
                cabecera(ancho: ancho).v4CabeceraFundida()
                ScrollViewReader { (proxy: ScrollViewProxy) in
                    ScrollView {
                        VStack(alignment: .leading, spacing: V4Espacio.s4) {
                            contenido(ancho)
                        }
                        .disabled(bloqueado)
                        .padding(.horizontal, V4Espacio.margen)
                        .padding(.top, V4Espacio.s4)
                        .padding(.bottom, V4Espacio.s8)
                        .frame(maxWidth: ancho ? 1180 : Adaptable.anchoPanel, alignment: .leading)
                        .frame(maxWidth: .infinity)
                        .id("arriba")
                    }
                    .scrollBounceBehavior(.basedOnSize)
                    .scrollDismissesKeyboard(.interactively)
                    .onChange(of: senalDeSubir) { (_: Int, _: Int) in
                        if reducirMovimiento {
                            proxy.scrollTo("arriba", anchor: .top)
                        } else {
                            withAnimation(.easeOut(duration: 0.25)) { proxy.scrollTo("arriba", anchor: .top) }
                        }
                    }
                    .onChange(of: senalDeDestino) { (_: Int, _: Int) in
                        let ancla: String = destino ?? "arriba"
                        if reducirMovimiento {
                            proxy.scrollTo(ancla, anchor: .top)
                        } else {
                            withAnimation(.easeOut(duration: 0.25)) { proxy.scrollTo(ancla, anchor: .top) }
                        }
                    }
                }
                .safeAreaInset(edge: .bottom, spacing: 0) {
                    if hayPie {
                        pieFijo(ancho: ancho)
                    }
                }
            }
            .frame(width: geo.size.width, height: geo.size.height)
        }
        .v4Fondo()
    }

    @ViewBuilder private func cabecera(ancho: Bool) -> some View {
        let c: V4Colores = piel.v4
        let textos: some View = HStack(alignment: .center, spacing: V4Espacio.s3) {
            if let modulo, modulo != "hoy", !Adaptable.esLetraGrande(tamanoDeLetra) {
                V4IconoModulo(modulo, lado: 48).accessibilityHidden(true)
            }
            VStack(alignment: .leading, spacing: V4Espacio.s1) {
                Text(titulo)
                    .v4(.titulo)
                    .foregroundStyle(c.tx)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityAddTraits(.isHeader)
                if let subtitulo, !subtitulo.isEmpty {
                    Text(subtitulo)
                        .font(V4Rol.cuerpo.font)
                        .foregroundStyle(c.tx2)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
        }
        let boton: some View = V4BotonRedondo(glifo: glifoAtras, etiqueta: etiquetaAtras, peso: .negrita, lado: 44, accion: alAtras)
        Group {
            if ancho {
                HStack(alignment: .center, spacing: V4Espacio.s4) {
                    boton
                    textos.frame(maxWidth: .infinity, alignment: .leading)
                    if let accesorio { accesorio }
                }
            } else {
                VStack(alignment: .leading, spacing: V4Espacio.s3) {
                    HStack(spacing: V4Espacio.s3) {
                        boton
                        Spacer(minLength: 0)
                        if let accesorio { accesorio }
                    }
                    textos
                }
            }
        }
        .padding(.horizontal, V4Espacio.margen)
        .padding(.top, V4Espacio.s2)
        .frame(maxWidth: ancho ? 1180 : Adaptable.anchoPanel, alignment: .leading)
        .frame(maxWidth: .infinity)
    }

    @ViewBuilder private func pieFijo(ancho: Bool) -> some View {
        let c: V4Colores = piel.v4
        Group {
            if ancho {
                HStack(alignment: .bottom, spacing: V4Espacio.s6) {
                    if let nota {
                        Text(nota)
                            .font(V4Rol.cuerpo.font)
                            .foregroundStyle(c.tx2)
                            .frame(maxWidth: .infinity, alignment: .leading)
                    } else {
                        Spacer(minLength: 0)
                    }
                    VStack(spacing: V4Espacio.s2) {
                        pie()
                    }
                    .frame(width: 380)
                }
                // El mismo ancho útil que el contenido: el botón termina donde terminan las tarjetas.
                .frame(maxWidth: 1180 - 2 * V4Espacio.margen)
            } else {
                VStack(spacing: V4Espacio.s2) {
                    if let nota {
                        Text(nota)
                            .font(V4Rol.meta.font)
                            .foregroundStyle(c.tx2)
                            .multilineTextAlignment(.center)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    pie()
                }
                .frame(maxWidth: Adaptable.anchoPanel - 2 * V4Espacio.margen)
            }
        }
        .padding(.horizontal, V4Espacio.margen)
        .padding(.top, V4Espacio.s5)
        .padding(.bottom, V4Espacio.s2)
        .frame(maxWidth: .infinity)
        // Sólido: los campos que pasan por detrás no se leen a través del aviso ni del botón. El desvanecido va por encima del pie.
        .background { c.bg.ignoresSafeArea(edges: .bottom) }
        .overlay(alignment: .top) {
            LinearGradient(colors: [c.bg.opacity(0), c.bg], startPoint: .top, endPoint: .bottom)
                .frame(height: V4Espacio.s5)
                .offset(y: -V4Espacio.s5)
                .allowsHitTesting(false)
                .accessibilityHidden(true)
        }
    }
}

extension V4AdminCrearMarco where Pie == EmptyView {
    /// Sin pie fijo: la pantalla no tiene botón de abajo.
    init(
        titulo: String, subtitulo: String? = nil, glifoAtras: String = "caret-left", etiquetaAtras: String = "Atrás",
        senalDeSubir: Int = 0, bloqueado: Bool = false, hayPie: Bool = false, nota: String? = nil, accesorio: AnyView? = nil,
        alAtras: @escaping () -> Void, @ViewBuilder contenido: @escaping (_ ancho: Bool) -> Contenido
    ) {
        self.titulo = titulo
        self.subtitulo = subtitulo
        self.glifoAtras = glifoAtras
        self.etiquetaAtras = etiquetaAtras
        self.senalDeSubir = senalDeSubir
        self.bloqueado = bloqueado
        self.hayPie = hayPie
        self.nota = nota
        self.accesorio = accesorio
        self.alAtras = alAtras
        self.contenido = contenido
        self.pie = { EmptyView() }
    }
}

// MARK: Tarjeta

/// Una tarjeta de formulario: título de sección, renglón de apoyo y los campos separados por 16 pt.
struct V4AdminCrearTarjeta<Contenido: View>: View {
    @Environment(\.piel) private var piel
    var titulo: String? = nil
    var subtitulo: String? = nil
    @ViewBuilder var contenido: () -> Contenido

    var body: some View {
        let c: V4Colores = piel.v4
        V4Tarjeta(relleno: V4Espacio.s5) {
            VStack(alignment: .leading, spacing: V4Espacio.s4) {
                if let titulo {
                    VStack(alignment: .leading, spacing: V4Espacio.s1) {
                        Text(titulo)
                            .v4(.seccion)
                            .foregroundStyle(c.tx)
                            .fixedSize(horizontal: false, vertical: true)
                            .accessibilityAddTraits(.isHeader)
                        if let subtitulo, !subtitulo.isEmpty {
                            Text(subtitulo)
                                .font(V4Rol.cuerpo.font)
                                .foregroundStyle(c.tx2)
                                .fixedSize(horizontal: false, vertical: true)
                        }
                    }
                }
                contenido()
            }
        }
    }
}

// MARK: Avisos

enum V4AdminTonoAviso {
    case aviso
    case malo
    case info
    case ok
}

/// Una franja con glifo y una o varias líneas: lo que avisó la IA, lo que falta, un error.
struct V4AdminAvisoCaja: View {
    @Environment(\.piel) private var piel
    let lineas: [String]
    var tono: V4AdminTonoAviso = .aviso
    var titulo: String? = nil

    var body: some View {
        let c: V4Colores = piel.v4
        let par: (fondo: Color, letra: Color, glifo: String) = estilo(c)
        HStack(alignment: .top, spacing: V4Espacio.s3) {
            V4Glifo(par.glifo, .relleno, tam: 22)
                .foregroundStyle(par.letra)
                .padding(.top, 1)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: V4Espacio.s1) {
                if let titulo {
                    Text(titulo)
                        .font(V4Rol.fuerte.font)
                        .foregroundStyle(par.letra)
                        .fixedSize(horizontal: false, vertical: true)
                }
                ForEach(AdminEvBorradorLineas.de(lineas)) { (l: AdminEvBorradorLinea) in
                    Text(l.texto)
                        .font(V4Rol.cuerpo.font)
                        .foregroundStyle(par.letra)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .padding(V4Espacio.s4)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(par.fondo, in: RoundedRectangle(cornerRadius: V4Radio.lg, style: .continuous))
        .accessibilityElement(children: .combine)
    }

    private func estilo(_ c: V4Colores) -> (fondo: Color, letra: Color, glifo: String) {
        switch tono {
        case .aviso: return (c.warnBg, c.warn, "warning")
        case .malo: return (c.badBg, c.bad, "warning")
        case .info: return (c.infoBg, c.info, "info")
        case .ok: return (c.okBg, c.ok, "check-circle")
        }
    }
}

// MARK: De dónde salió un dato

/// «deducido, revísalo», «del cartel»…: la marca chica que va a la derecha del nombre de un campo que leyó la IA.
struct V4AdminOrigenChip: View {
    @Environment(\.piel) private var piel
    let origen: String

    var body: some View {
        let c: V4Colores = piel.v4
        let par: (fondo: Color, letra: Color, texto: String, glifo: String?) = estilo(c)
        HStack(spacing: V4Espacio.s1) {
            if let g = par.glifo {
                V4Glifo(g, .relleno, tam: 13)
            }
            Text(par.texto)
                .font(V4Rol.meta.font)
                .lineLimit(1)
        }
        .foregroundStyle(par.letra)
        .padding(.horizontal, V4Espacio.s3)
        .frame(minHeight: 28)
        .background(Capsule(style: .continuous).fill(par.fondo))
        .fixedSize(horizontal: true, vertical: false)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(par.texto)
    }

    private func estilo(_ c: V4Colores) -> (fondo: Color, letra: Color, texto: String, glifo: String?) {
        switch origen {
        case "cartel": return (c.oscuro ? V4Oro.c300.opacity(0.16) : V4Oro.c100, c.goldText, "del cartel", nil)
        case "texto": return (c.infoBg, c.info, "de lo escrito", nil)
        case "deducido": return (c.warnBg, c.warn, "deducido, revísalo", "sparkle")
        default: return (c.badBg, c.bad, "no venía", nil)
        }
    }
}

// MARK: Campos

/// El marco de un campo: relleno de hueco, borde fino y, con foco, borde champaña con halo; en rojo si trae error.
struct V4AdminMarcoDeCampo: ViewModifier {
    @Environment(\.piel) private var piel
    let enfocado: Bool
    let conError: Bool
    var alto: CGFloat = 56
    /// El campo va dentro de un hueco (`bg`): entonces se rellena de tarjeta para que se distinga.
    var sobreHueco = false

    func body(content: Content) -> some View {
        let c: V4Colores = piel.v4
        let borde: Color = conError ? c.bad : (enfocado ? V4Oro.c500 : c.line2)
        let forma: RoundedRectangle = RoundedRectangle(cornerRadius: V4Radio.md, style: .continuous)
        content
            .padding(.horizontal, V4Espacio.s4)
            .frame(minHeight: alto, alignment: .leading)
            .background(sobreHueco ? c.card : c.bg, in: forma)
            .background {
                if enfocado {
                    RoundedRectangle(cornerRadius: V4Radio.md + 4, style: .continuous)
                        .fill(V4Oro.c300.opacity(0.28))
                        .padding(-4)
                }
            }
            .overlay(forma.strokeBorder(borde, lineWidth: (enfocado || conError) ? 2 : 1))
    }
}

/// El renglón de arriba de un campo: su nombre y, a la derecha, de dónde lo sacó la IA.
struct V4AdminEtiquetaDeCampo: View {
    @Environment(\.piel) private var piel
    let titulo: String
    var origen: String? = nil
    var conError = false

    var body: some View {
        if let origen {
            // Si el título y la pastilla no caben juntos, la pastilla baja: al lado partía el título letra por letra.
            ViewThatFits(in: .horizontal) {
                HStack(alignment: .center, spacing: V4Espacio.s2) {
                    rotulo.fixedSize()
                    Spacer(minLength: 0)
                    V4AdminOrigenChip(origen: origen)
                }
                VStack(alignment: .leading, spacing: V4Espacio.s1) {
                    rotulo.fixedSize(horizontal: false, vertical: true)
                    V4AdminOrigenChip(origen: origen)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        } else {
            rotulo
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    private var rotulo: some View {
        Text(titulo)
            .font(V4Rol.etiqueta.font)
            .foregroundStyle(conError ? piel.v4.bad : piel.v4.tx2)
    }
}

/// El renglón de abajo de un campo: el error (rojo) o la ayuda (gris).
struct V4AdminPieDeCampo: View {
    @Environment(\.piel) private var piel
    var error: String? = nil
    var ayuda: String? = nil

    var body: some View {
        if let error, !error.isEmpty {
            Text(error)
                .font(V4Rol.meta.font)
                .foregroundStyle(piel.v4.bad)
                .fixedSize(horizontal: false, vertical: true)
        } else if let ayuda, !ayuda.isEmpty {
            Text(ayuda)
                .font(V4Rol.meta.font)
                .foregroundStyle(piel.v4.tx3)
                .fixedSize(horizontal: false, vertical: true)
        }
    }
}

/// Un campo de una línea: nombre arriba, caja de 56 pt, error o ayuda debajo.
struct V4AdminCampoTexto: View {
    @Environment(\.piel) private var piel
    let titulo: String
    @Binding var texto: String
    var marcador: String = ""
    var error: String? = nil
    var ayuda: String? = nil
    var origen: String? = nil
    var teclado: UIKeyboardType = .default
    var mayusculas: TextInputAutocapitalization = .sentences
    var sobreHueco = false
    var alAceptar: (() -> Void)? = nil
    @FocusState private var enfocado: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: V4Espacio.s2) {
            V4AdminEtiquetaDeCampo(titulo: titulo, origen: origen, conError: error != nil)
            TextField(marcador, text: $texto)
                .font(V4Rol.cuerpo.font)
                .foregroundStyle(piel.v4.tx)
                .tint(V4Oro.c600)
                .keyboardType(teclado)
                .textInputAutocapitalization(mayusculas)
                .focused($enfocado)
                .submitLabel(.done)
                .onSubmit { alAceptar?() }
                .accessibilityLabel(titulo)
                .modifier(V4AdminMarcoDeCampo(enfocado: enfocado, conError: error != nil, sobreHueco: sobreHueco))
            V4AdminPieDeCampo(error: error, ayuda: ayuda)
        }
    }
}

/// «Listo» a la derecha del nombre de un campo de varias líneas mientras se escribe: ahí «intro» baja de renglón y el teclado se
/// quedaba tapando lo de abajo sin un botón para cerrarlo.
private struct V4ListoAlEscribir: ViewModifier {
    @Environment(\.piel) private var piel
    let visible: Bool
    let accion: () -> Void

    func body(content: Content) -> some View {
        content
            .frame(maxWidth: .infinity, alignment: .leading)
            .overlay(alignment: .trailing) {
                if visible {
                    Button(action: accion) {
                        Text("Listo")
                            .font(V4Rol.fuerte.font)
                            .foregroundStyle(piel.v4.goldText)
                            .padding(.horizontal, V4Espacio.s2)
                            .frame(minWidth: 44, minHeight: 44)
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityHint("Cierra el teclado")
                }
            }
    }
}

extension View {
    func v4ListoAlEscribir(_ visible: Bool, accion: @escaping () -> Void) -> some View {
        modifier(V4ListoAlEscribir(visible: visible, accion: accion))
    }
}

/// Un campo de varias líneas (la descripción): crece hasta `lineasMaximas`.
struct V4AdminCampoLargo: View {
    @Environment(\.piel) private var piel
    let titulo: String
    @Binding var texto: String
    var marcador: String = ""
    var error: String? = nil
    var ayuda: String? = nil
    var lineasMinimas = 3
    var lineasMaximas = 8
    var maximoDeLetras: Int? = nil
    @FocusState private var enfocado: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: V4Espacio.s2) {
            V4AdminEtiquetaDeCampo(titulo: titulo, conError: error != nil)
                .v4ListoAlEscribir(enfocado) { enfocado = false }
            TextField(marcador, text: $texto, axis: .vertical)
                .lineLimit(lineasMinimas...max(lineasMinimas, lineasMaximas))
                .font(V4Rol.cuerpo.font)
                .foregroundStyle(piel.v4.tx)
                .tint(V4Oro.c600)
                .focused($enfocado)
                .padding(.vertical, V4Espacio.s4)
                .accessibilityLabel(titulo)
                .modifier(V4AdminMarcoDeCampo(enfocado: enfocado, conError: error != nil, alto: 112))
                .onChange(of: texto) { (_: String, nuevo: String) in
                    if let tope = maximoDeLetras, nuevo.count > tope { texto = String(nuevo.prefix(tope)) }
                }
            V4AdminPieDeCampo(error: error, ayuda: ayuda)
        }
    }
}

/// La caja de un campo que abre una hoja (fecha, recinto): nombre arriba, valor adentro, error o ayuda debajo.
struct V4AdminCajaDeSeleccion<Contenido: View>: View {
    @Environment(\.piel) private var piel
    let titulo: String
    var error: String? = nil
    var ayuda: String? = nil
    var origen: String? = nil
    var conFlecha = false
    var alto: CGFloat = 56
    var sobreHueco = false
    let accion: () -> Void
    @ViewBuilder var contenido: () -> Contenido

    var body: some View {
        let c: V4Colores = piel.v4
        VStack(alignment: .leading, spacing: V4Espacio.s2) {
            V4AdminEtiquetaDeCampo(titulo: titulo, origen: origen, conError: error != nil)
            Button {
                Haptica.toque(.light)
                accion()
            } label: {
                HStack(spacing: V4Espacio.s3) {
                    contenido()
                        .frame(maxWidth: .infinity, alignment: .leading)
                    if conFlecha {
                        V4Glifo("caret-down", .regular, tam: 18)
                            .foregroundStyle(c.tx2)
                    }
                }
                .padding(.vertical, V4Espacio.s2)
                .modifier(V4AdminMarcoDeCampo(enfocado: false, conError: error != nil, alto: alto, sobreHueco: sobreHueco))
                .contentShape(RoundedRectangle(cornerRadius: V4Radio.md, style: .continuous))
            }
            .buttonStyle(V4EstiloPulsado(hundimiento: 0.985))
            .accessibilityElement(children: .combine)
            .accessibilityLabel(titulo)
            V4AdminPieDeCampo(error: error, ayuda: ayuda)
        }
    }
}

// MARK: Fecha y hora

/// Día y hora en la zona del recinto: caja con el valor y, al tocar, el calendario del teléfono en una hoja.
struct V4AdminCampoFecha: View {
    @Environment(\.piel) private var piel
    let titulo: String
    @Binding var texto: String
    var zonaId: String? = nil
    var opcional = false
    var error: String? = nil
    var ayuda: String? = nil
    var origen: String? = nil
    var marcador = "Elegir día y hora"
    var sobreHueco = false
    @State private var abierto = false

    /// La pista del campo y, si el recinto no es de Ciudad de México, «Hora de Cancún» (como la web).
    private var ayudaConZona: String? {
        let cuando: Date? = AdminEvFecha.esValida(texto) ? AdminEvFecha.instante(AdminEvFecha.aIsoUtc(texto, zonaId: zonaId ?? AdminEvFecha.zonaPorOmision)) : nil
        let partes: [String] = [ayuda, AdminEvFecha.notaDeZona(zonaId, en: cuando)].compactMap { (s: String?) -> String? in
            guard let s, !s.isEmpty else { return nil }
            return s
        }
        return partes.isEmpty ? nil : partes.joined(separator: " · ")
    }

    var body: some View {
        let c: V4Colores = piel.v4
        V4AdminCajaDeSeleccion(
            titulo: titulo, error: error, ayuda: ayudaConZona, origen: origen, sobreHueco: sobreHueco, accion: { abierto = true }
        ) {
            if AdminEvFecha.esValida(texto) {
                Text(AdminEvFecha.etiqueta(texto))
                    .font(V4Rol.cuerpo.font)
                    .foregroundStyle(c.tx)
            } else {
                Text(marcador)
                    .font(V4Rol.cuerpo.font)
                    .foregroundStyle(c.tx3)
            }
        }
        .sheet(isPresented: $abierto) {
            V4AdminSelectorDeFecha(titulo: titulo, texto: $texto, zonaId: zonaId, opcional: opcional)
        }
    }
}

/// La hoja con el calendario y la hora. «Listo» guarda; cerrar con la X no cambia nada.
struct V4AdminSelectorDeFecha: View {
    @Environment(\.dismiss) private var cerrar
    let titulo: String
    @Binding var texto: String
    var zonaId: String? = nil
    var opcional = false
    @State private var fecha: Date = Date()

    private var zona: TimeZone { AdminEvFecha.zona(zonaId) }

    private var calendario: Calendar {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = zona
        c.locale = Locale(identifier: "es_MX")
        return c
    }

    /// «Hora de Cancún», «Hora de Ciudad de México»: la ciudad del recinto, igual que la web y Android.
    private var nombreDeLaZona: String { AdminEvFecha.ciudadDeLaZona(zonaId) }

    var body: some View {
        V4AdminHoja(titulo: titulo, subtitulo: "Hora de \(nombreDeLaZona)") {
            DatePicker("", selection: $fecha, displayedComponents: [.date, .hourAndMinute])
                .datePickerStyle(.graphical)
                .labelsHidden()
                .tint(V4Oro.c600)
                .environment(\.calendar, calendario)
                .environment(\.timeZone, zona)
                .environment(\.locale, Locale(identifier: "es_MX"))
            V4AdminBotonConGlifo(titulo: "Listo", glifo: "check", peso: .negrita) {
                texto = AdminEvFecha.deFecha(fecha, zonaId: zonaId)
                cerrar()
            }
            if opcional && !texto.isEmpty {
                V4AdminBotonConGlifo(titulo: "Quitar la fecha", estilo: .texto) {
                    texto = ""
                    cerrar()
                }
            }
        }
        .onAppear {
            if let existente = AdminEvFecha.aFecha(texto, zonaId: zonaId) {
                fecha = existente
            }
        }
    }
}

// MARK: Recinto

/// El cuadrito del recinto en la caja y en la lista: un plano esquemático sobre fondo claro.
struct V4AdminMiniaturaDeRecinto: View {
    @Environment(\.piel) private var piel
    var lado: CGFloat = 56

    var body: some View {
        let c: V4Colores = piel.v4
        V4Glifo("map-trifold", .relleno, tam: lado * 0.46)
            .foregroundStyle(c.goldText)
            .frame(width: lado, height: lado)
            .background(
                RoundedRectangle(cornerRadius: lado * 0.26, style: .continuous)
                    .fill(c.oscuro ? V4Oro.c300.opacity(0.16) : V4Oro.c100))
            .accessibilityHidden(true)
    }
}

/// El recinto del evento, elegido de la lista de la organización.
struct V4AdminCampoRecinto: View {
    @Environment(\.piel) private var piel
    let titulo: String
    let recintos: [AdminEvRecinto]
    @Binding var seleccion: String
    var error: String? = nil
    var ayuda: String? = nil
    var origen: String? = nil
    var sobreHueco = false
    var alVerRecintos: (() -> Void)? = nil
    @State private var abierto = false

    private var elegido: AdminEvRecinto? {
        recintos.first(where: { (r: AdminEvRecinto) -> Bool in r.id == seleccion })
    }

    var body: some View {
        let c: V4Colores = piel.v4
        V4AdminCajaDeSeleccion(
            titulo: titulo, error: error, ayuda: ayuda, origen: origen, conFlecha: true,
            alto: elegido == nil ? 56 : 80, sobreHueco: sobreHueco, accion: { abierto = true }
        ) {
            if let r = elegido {
                HStack(spacing: V4Espacio.s3) {
                    V4AdminMiniaturaDeRecinto(lado: 52)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(r.nombre)
                            .font(V4Rol.fuerte.font)
                            .foregroundStyle(c.tx)
                            .fixedSize(horizontal: false, vertical: true)
                        let detalle: String = r.subtitulo
                        if !detalle.isEmpty {
                            Text(detalle)
                                .font(V4Rol.meta.font)
                                .foregroundStyle(c.tx2)
                        }
                    }
                }
            } else {
                Text(recintos.isEmpty ? "No hay recintos todavía" : "Elegir recinto")
                    .font(V4Rol.cuerpo.font)
                    .foregroundStyle(c.tx3)
            }
        }
        .sheet(isPresented: $abierto) {
            V4AdminListaDeRecintos(recintos: recintos, seleccion: $seleccion, alVerRecintos: alVerRecintos)
        }
    }
}

struct V4AdminListaDeRecintos: View {
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar
    let recintos: [AdminEvRecinto]
    @Binding var seleccion: String
    var alVerRecintos: (() -> Void)? = nil

    var body: some View {
        let c: V4Colores = piel.v4
        V4AdminHoja(titulo: "Elige el recinto", subtitulo: "Solo los de tu organización") {
            if recintos.isEmpty {
                V4AdminAvisoCaja(
                    lineas: ["Todavía no hay recintos. Crea uno en «Recintos y mapas» y vuelve aquí."], tono: .info)
            } else {
                V4Tarjeta(relleno: V4Espacio.s2) {
                    VStack(spacing: 0) {
                        ForEach(recintos) { (r: AdminEvRecinto) in
                            fila(r, c)
                            if r.id != recintos.last?.id {
                                Rectangle().fill(c.line).frame(height: 1).padding(.leading, 72)
                            }
                        }
                    }
                }
            }
            if let alVerRecintos {
                V4AdminBotonConGlifo(titulo: "Recintos y mapas", glifo: "map-trifold", peso: .relleno, estilo: .secundario) {
                    cerrar()
                    alVerRecintos()
                }
            }
        }
    }

    private func fila(_ r: AdminEvRecinto, _ c: V4Colores) -> some View {
        let marcado: Bool = seleccion == r.id
        let detalle: String = [r.subtitulo, r.textoDelMapa].filter { (t: String) -> Bool in !t.isEmpty }.joined(separator: " · ")
        return Button {
            Haptica.toque(.light)
            seleccion = r.id
            cerrar()
        } label: {
            HStack(spacing: V4Espacio.s3) {
                V4AdminMiniaturaDeRecinto(lado: 52)
                VStack(alignment: .leading, spacing: 2) {
                    Text(r.nombre)
                        .font(V4Rol.fuerte.font)
                        .foregroundStyle(c.tx)
                        .fixedSize(horizontal: false, vertical: true)
                    if !detalle.isEmpty {
                        V4Renglones(linea: detalle)
                            .font(V4Rol.meta.font)
                            .foregroundStyle(c.tx2)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                if marcado {
                    V4Glifo("check-circle", .relleno, tam: 24)
                        .foregroundStyle(c.ok)
                }
            }
            .padding(V4Espacio.s3)
            .frame(minHeight: V4Espacio.toque)
            .contentShape(Rectangle())
        }
        .buttonStyle(V4EstiloPulsado(hundimiento: 0.985))
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(marcado ? .isSelected : [])
    }
}

// MARK: Categoría

/// Las once categorías como chips que se acomodan en renglones. La elegida va en tinta (negro con letra champaña).
struct V4AdminChipsCategoria: View {
    @Environment(\.piel) private var piel
    @Environment(\.v4Modulo) private var modulo
    let elegida: String
    var origen: String? = nil
    var alElegir: (String) -> Void

    var body: some View {
        let c: V4Colores = piel.v4
        let lleno: LinearGradient = V4Degradado.de(modulo ?? "eventos")
        VStack(alignment: .leading, spacing: V4Espacio.s3) {
            V4AdminEtiquetaDeCampo(titulo: "Categoría", origen: origen)
            AdminFlujoChips(espacio: V4Espacio.s2) {
                ForEach(AdminEvCategorias.todas) { (cat: AdminEvCategoria) in
                    let activa: Bool = cat.clave == elegida.uppercased()
                    Button {
                        Haptica.toque(.light)
                        alElegir(cat.clave)
                    } label: {
                        Text(cat.etiqueta)
                            .font(V4Rol.fuerte.font)
                            .foregroundStyle(activa ? Color.white : c.tx)
                            .lineLimit(1)
                            .padding(.horizontal, V4Espacio.s4)
                            .frame(minHeight: V4Espacio.toqueMinimo)
                            .background(Capsule(style: .continuous).fill(activa ? AnyShapeStyle(lleno) : AnyShapeStyle(c.bg)))
                            .overlay(Capsule(style: .continuous).strokeBorder(activa ? Color.clear : c.line2, lineWidth: 1))
                            .contentShape(Capsule(style: .continuous))
                    }
                    .buttonStyle(V4EstiloPulsado())
                    .accessibilityLabel(cat.etiqueta)
                    .accessibilityAddTraits(activa ? .isSelected : [])
                }
            }
        }
    }
}

/// Un chip con X (artistas): quitarlo es tocarlo.
struct V4AdminChipQuitable: View {
    @Environment(\.piel) private var piel
    let texto: String
    let alQuitar: () -> Void

    var body: some View {
        let c: V4Colores = piel.v4
        Button {
            Haptica.toque(.light)
            alQuitar()
        } label: {
            HStack(spacing: V4Espacio.s2) {
                Text(texto)
                    .font(V4Rol.fuerte.font)
                    .foregroundStyle(c.tx)
                    .lineLimit(1)
                V4Glifo("x", .regular, tam: 16)
                    .foregroundStyle(c.tx2)
            }
            .padding(.horizontal, V4Espacio.s4)
            .frame(minHeight: V4Espacio.toqueMinimo)
            .background(Capsule(style: .continuous).fill(c.bg))
            .overlay(Capsule(style: .continuous).strokeBorder(c.line2, lineWidth: 1))
            .contentShape(Capsule(style: .continuous))
        }
        .buttonStyle(V4EstiloPulsado())
        .accessibilityLabel("Quitar a \(texto)")
    }
}

// MARK: Pasos

/// Las cuatro rayas del paso a paso: en el color del módulo las que ya van, hueco las que faltan.
struct V4AdminRayasDePasos: View {
    @Environment(\.piel) private var piel
    @Environment(\.v4Modulo) private var modulo
    let actual: Int
    let total: Int

    var body: some View {
        let c: V4Colores = piel.v4
        HStack(spacing: V4Espacio.s2) {
            ForEach(0..<total, id: \.self) { (i: Int) in
                Capsule(style: .continuous)
                    .fill(i <= actual ? V4Degradado.acento(modulo ?? "eventos", oscuro: c.oscuro) : c.line2)
                    .frame(height: 4)
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Paso \(actual + 1) de \(total)")
    }
}
