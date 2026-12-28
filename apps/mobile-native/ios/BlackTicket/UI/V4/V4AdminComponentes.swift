import SwiftUI

// Piezas del sistema v4 que solo usa el admin (Hoy, Eventos, evento por dentro, Órdenes y Reportes). Todo se arma con las piezas de
// `V4Componentes.swift` y los tokens de `V4Tokens.swift`: ningún color suelto aquí (el candado `lint:movil` cuenta los literales).
// La lógica que se puede probar sin pantalla vive en `V4AdminLogica`.

// MARK: Lógica pura

enum V4AdminLogica {

    /// Un avance o un ritmo entre 0 y 1 (un valor que no es número cuenta como 0).
    static func fraccion(_ valor: Double) -> Double {
        guard valor.isFinite else { return 0 }
        return min(max(valor, 0), 1)
    }

    /// «72» a partir de 0.72 (entero, sin el signo).
    static func porcentaje(_ valor: Double) -> Int {
        Int((V4AdminLogica.fraccion(valor) * 100).rounded())
    }

    /// La raya de «lo que debería ir» solo dice algo entre 1 % y 99 %: en 0 o en 100 era una raya pegada al arranque del anillo.
    static func hayMarca(_ esperado: Double?) -> Bool {
        guard let esperado, esperado.isFinite else { return false }
        return esperado > 0.005 && esperado < 0.995
    }

    /// Las iniciales de un nombre: la primera letra de la primera palabra y de la última («Ana Lucía Pérez» → «AP»). Sin letras, «?».
    static func iniciales(_ nombre: String) -> String {
        let palabras: [Substring] = nombre
            .split(whereSeparator: { (c: Character) -> Bool in c == " " || c == "\n" || c == "\t" })
            .filter { (p: Substring) -> Bool in p.first?.isLetter ?? false }
        guard let primera = palabras.first else { return "?" }
        var salida: String = String(primera.prefix(1))
        if palabras.count > 1, let ultima = palabras.last {
            salida += String(ultima.prefix(1))
        }
        return salida.uppercased()
    }

    /// El módulo (ícono de color) de cada renglón de «Por atender».
    static func moduloDeAtencion(_ clave: AdminPorAtenderFila.Clave) -> String {
        switch clave {
        case .reembolsos: return "a_reembolsos"
        case .sinEmitir: return "a_sinboletos"
        case .atorados: return "a_atorados"
        case .disputas: return "a_contracargos"
        }
    }

    /// El glifo de un canal de venta (`SalesChannel`): Web, App, Taquilla y Promotor tienen el suyo; el resto, el boleto.
    static func glifoDelCanal(_ clave: String?) -> String {
        switch (clave ?? "").uppercased() {
        case "WEB": return "globe"
        case "MOBILE": return "device-mobile"
        case "TAQUILLA": return "storefront"
        case "PROMOTER", "AFFILIATE": return "megaphone"
        default: return "ticket"
        }
    }

    /// El tono de un chip del sistema v4 para un tono del admin (verde, ámbar, rojo o neutro).
    static func tonoChip(_ tono: AdminTono) -> V4TonoChip {
        switch tono {
        case .exito: return .ok
        case .aviso: return .aviso
        case .peligro: return .malo
        case .neutro: return .neutro
        }
    }

    /// «6 pendientes», «1 pendiente».
    static func textoPendientes(_ cantidad: Int) -> String {
        cantidad == 1 ? "1 pendiente" : "\(Formato.entero(cantidad)) pendientes"
    }

    /// Lo que dice el eje de horas de la gráfica de Hoy: «0:00», «6:00»… «24:00».
    static func horaDelEje(_ hora: Int) -> String {
        String(format: "%02d:00", min(max(hora, 0), 24))
    }

    /// El glifo de cada pestaña del admin en la barra v4.
    static func glifoDePestana(_ id: String) -> String {
        switch id {
        case "hoy": return "house"
        case "eventos": return "calendar-star"
        case "ordenes": return "receipt"
        case "reportes": return "chart-bar"
        case "perfil": return "squares-four"
        default: return "sparkle"
        }
    }

    /// El color de cada pestaña cuando está abierta. Hoy lleva la tinta de la marca.
    static func moduloDePestana(_ id: String) -> String? {
        switch id {
        case "eventos", "ordenes", "reportes": return id
        case "perfil": return "equipo"
        default: return nil
        }
    }

    /// Las pestañas del rol, convertidas a la barra flotante v4 (mismos ids y títulos: las pruebas y las capturas los buscan por nombre).
    static func itemsDeBarra(_ pestanas: [ItemPestana]) -> [V4ItemBarra] {
        pestanas.map { (p: ItemPestana) -> V4ItemBarra in
            V4ItemBarra(id: p.id, titulo: p.titulo, glifo: V4AdminLogica.glifoDePestana(p.id), modulo: V4AdminLogica.moduloDePestana(p.id))
        }
    }

    /// «Falta 1 cosa por corregir» / «Faltan 3 cosas por corregir» en un evento ya publicado; «…para publicar» en uno que aún no.
    static func cosasPorCorregir(_ faltan: Int, publicado: Bool) -> String {
        let cantidad: Int = max(0, faltan)
        let cosas: String = cantidad == 1 ? "1 cosa" : "\(cantidad) cosas"
        let verbo: String = cantidad == 1 ? "Falta" : "Faltan"
        return "\(verbo) \(cosas) \(publicado ? "por corregir" : "para publicar")"
    }

    /// Las iniciales del círculo de una orden: la primera letra de las dos primeras palabras («Ana López Pérez» → «AL»); con una sola
    /// palabra, una letra. Sin letras («—», un número), «?».
    static func inicialesDeOrden(_ nombre: String) -> String {
        let palabras: [Substring] = nombre
            .split(whereSeparator: { (c: Character) -> Bool in c == " " || c == "\n" || c == "\t" })
            .filter { (p: Substring) -> Bool in p.first?.isLetter ?? false }
        guard !palabras.isEmpty else { return "?" }
        let utiles: [Substring] = palabras.filter { (p: Substring) -> Bool in !conectoresDeNombre.contains(p.lowercased()) }
        let base: [Substring] = utiles.isEmpty ? palabras : utiles
        return base.prefix(2).map { (p: Substring) -> String in String(p.prefix(1)) }.joined().uppercased()
    }

    private static let mesesCortos: [String] = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"]

    /// Cuándo se hizo una orden, en hora de México y con el reloj de 24 horas: «hoy 21:36», «ayer 18:05», «14 dic 18:05».
    static func cuandoDeOrden(_ fecha: Date, ahora: Date = Date()) -> String {
        var calendario: Calendar = Calendar(identifier: .gregorian)
        calendario.timeZone = Formato.zona
        let reloj: DateComponents = calendario.dateComponents([.hour, .minute], from: fecha)
        let hora: String = String(format: "%02d:%02d", reloj.hour ?? 0, reloj.minute ?? 0)
        let dias: Int = calendario.dateComponents(
            [.day], from: calendario.startOfDay(for: fecha), to: calendario.startOfDay(for: ahora)).day ?? 0
        if dias == 0 { return "hoy \(hora)" }
        if dias == 1 { return "ayer \(hora)" }
        let dia: DateComponents = calendario.dateComponents([.day, .month], from: fecha)
        let mes: String = mesesCortos[min(max((dia.month ?? 1) - 1, 0), 11)]
        return "\(dia.day ?? 1) \(mes) \(hora)"
    }

    /// El lugar de una zona en la rampa de colores del evento: 0 = la más cara. Va con `V4Tinte.zona(_:de:)`.
    static func puestoDeZona(precio: Double, entre precios: [Double]) -> Int {
        let distintos: [Double] = Array(Set(precios)).sorted { (a: Double, b: Double) -> Bool in a > b }
        guard let lugar = distintos.firstIndex(of: precio) else { return 0 }
        return lugar
    }

    /// El estado de un evento en palabras de la maqueta: «En venta» (programado), «En curso», «Borrador»…, con su tono. El tono de
    /// «Borrador» es neutro (gris), no ámbar: un borrador no es una alerta.
    static func estadoDelEvento(_ estado: String?) -> (texto: String, tono: V4TonoChip) {
        switch (estado ?? "").uppercased() {
        case "SCHEDULED": return ("En venta", .ok)
        case "LIVE": return ("En curso", .ok)
        case "DRAFT": return ("Borrador", .neutro)
        case "COMPLETED": return ("Terminado", .neutro)
        case "CANCELLED": return ("Cancelado", .malo)
        case "RESCHEDULED": return ("Reprogramado", .aviso)
        default: return (AdminEtiquetas.estadoEvento(estado), V4AdminLogica.tonoChip(AdminEtiquetas.tonoEvento(estado)))
        }
    }

    /// La fuente de arte de un evento del admin: la variante que pide la pantalla y, sin `artwork`, la imagen de siempre.
    static func fuenteDeArte(
        arte: EventoArte?, imagen: String?, variante: String, ancho: CGFloat, escala: CGFloat, conTitulo: Bool = false
    ) -> V4ArteFuente {
        let pixeles: Int = Int((ancho * max(escala, 1)).rounded())
        if let arte, let url = arte.url(variante, ancho: pixeles, conTitulo: conTitulo) {
            return V4ArteFuente(
                url: url, aspecto: arte.aspecto(variante, conTitulo: conTitulo), enfoque: arte.enfoque(variante, conTitulo: conTitulo))
        }
        return V4ArteFuente(url: Configuracion.urlImagen(imagen))
    }
}

// MARK: Color de los canales

enum V4AdminColores {
    /// El color de un canal de venta, el mismo en Hoy y en Reportes: Web azul, App violeta, Taquilla verde, Promotor ámbar; el resto
    /// toma uno de la rampa por su puesto.
    static func canal(_ clave: String?, puesto: Int) -> Color {
        switch (clave ?? "").uppercased() {
        case "WEB": return V4Modulos.azul
        case "MOBILE": return V4Modulos.violeta
        case "TAQUILLA": return V4Modulos.esmeralda
        case "PROMOTER": return V4Modulos.ambar
        default:
            let rampa: [Color] = [V4Modulos.coral, V4Modulos.turquesa, V4Modulos.magenta, V4Modulos.orquidea, V4Modulos.pizarra]
            return rampa[abs(puesto) % rampa.count]
        }
    }
}

// MARK: Página

/// El marco de una pantalla del admin: columna que se desplaza, margen de 20, un máximo de ancho centrado (iPad) y el fondo v4.
struct V4AdminPagina<Contenido: View>: View {
    var espacio: CGFloat = V4Espacio.seccion
    /// El tope de ancho de la columna: 720 en teléfono; en iPad (`AdminTabletaV4.anchoDeColumna`) la columna ancha o los dos paneles.
    var anchoMaximo: CGFloat = Adaptable.anchoPanel
    @ViewBuilder var contenido: () -> Contenido

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: espacio) {
                contenido()
            }
            .padding(.horizontal, V4Espacio.margen)
            .padding(.top, V4Espacio.s2)
            .padding(.bottom, V4Espacio.s8)
            .frame(maxWidth: anchoMaximo)
            .frame(maxWidth: .infinity)
        }
        .scrollDismissesKeyboard(.interactively)
        .v4Fondo()
        .v4ScrimBarraEstado()
    }
}

// MARK: Títulos

/// El título de una pestaña («Eventos», «Órdenes», «Reportes») con sus botones a la derecha.
struct V4AdminTitulo<Acciones: View>: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoDeLetra
    let titulo: String
    var identificador: String = ""
    @ViewBuilder var acciones: () -> Acciones

    var body: some View {
        if Adaptable.esLetraGrande(tamanoDeLetra) {
            // Con letra grande el título y sus botones ya no caben juntos: los botones bajan en vez de salirse por la derecha.
            ViewThatFits(in: .horizontal) {
                HStack(alignment: .center, spacing: V4Espacio.s3) {
                    tituloGrande.fixedSize()
                    Spacer(minLength: V4Espacio.s2)
                    acciones()
                }
                VStack(alignment: .leading, spacing: V4Espacio.s3) {
                    tituloGrande
                    HStack(spacing: V4Espacio.s3) { acciones() }
                }
                VStack(alignment: .leading, spacing: V4Espacio.s3) {
                    tituloGrande
                    acciones()
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        } else {
            enUnRenglon
        }
    }

    private var tituloGrande: some View {
        Text(titulo)
            .v4(.titulo)
            .foregroundStyle(piel.v4.tx)
            .lineLimit(1)
            .minimumScaleFactor(0.6)
            .accessibilityAddTraits(.isHeader)
            .accessibilityIdentifier(identificador)
    }

    private var enUnRenglon: some View {
        let c: V4Colores = piel.v4
        return HStack(alignment: .center, spacing: V4Espacio.s3) {
            Text(titulo)
                .v4(.titulo)
                .foregroundStyle(c.tx)
                .lineLimit(1)
                .minimumScaleFactor(0.7)
                .frame(maxWidth: .infinity, alignment: .leading)
                .accessibilityAddTraits(.isHeader)
                .accessibilityIdentifier(identificador)
            acciones()
        }
        .frame(minHeight: V4Espacio.toque)
    }
}

/// El título de una sección con un dato a la derecha («6 pendientes»).
struct V4AdminTituloSeccion: View {
    @Environment(\.piel) private var piel
    let titulo: String
    var detalle: String? = nil
    /// Una cantidad en pastilla gris pegada al título («Próximos 7 días ③»).
    var conteo: String? = nil

    var body: some View {
        let c: V4Colores = piel.v4
        V4FilaAdaptable(alineacion: .firstTextBaseline, espacio: V4Espacio.s2) {
            tituloYConteo(c)
            if let detalle, !detalle.isEmpty {
                Text(detalle)
                    .font(V4Rol.etiqueta.font)
                    .foregroundStyle(c.tx3)
                    .v4Lineas(1)
            }
        }
    }

    private func tituloYConteo(_ c: V4Colores) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: V4Espacio.s3) {
            V4TextoEntero(titulo) { (t: Text) in
                t.v4(.seccion)
                    .foregroundStyle(c.tx)
                    .accessibilityAddTraits(.isHeader)
            }
            if let conteo, !conteo.isEmpty {
                Text(conteo)
                    .font(V4Rol.etiqueta.font)
                    .monospacedDigit()
                    .foregroundStyle(c.tx2)
                    .padding(.horizontal, V4Espacio.s3)
                    .frame(minWidth: 28, minHeight: 26)
                    .background(Capsule(style: .continuous).fill(c.bg2))
                    .accessibilityLabel(conteo)
            }
            Spacer(minLength: 0)
        }
    }
}

// MARK: Pastilla de variación

/// «↗ 18 % vs ayer»: verde si sube, rojo si baja, neutra si no cambia. La flecha dice el sentido, no solo el color.
struct V4AdminVariacion: View {
    @Environment(\.piel) private var piel
    let sentido: AdminDeltaHoy.Sentido
    let texto: String
    var comparacion: String? = nil

    var body: some View {
        let c: V4Colores = piel.v4
        let fondo: Color = sentido == .sube ? c.okBg : (sentido == .baja ? c.badBg : c.bg2)
        let letra: Color = sentido == .sube ? c.ok : (sentido == .baja ? c.bad : c.tx2)
        HStack(spacing: V4Espacio.s1) {
            if sentido != .igual {
                V4Glifo("arrow-up-right", .negrita, tam: 14)
                    .rotationEffect(.degrees(sentido == .baja ? 90 : 0))
            }
            Text(comparacion.map { (cmp: String) -> String in "\(texto) \(cmp)" } ?? texto)
                .font(V4Rol.etiqueta.font)
                .monospacedDigit()
                .v4Lineas(1)
                .minimumScaleFactor(0.8)
        }
        .foregroundStyle(letra)
        .padding(.horizontal, V4Espacio.s3)
        .frame(minHeight: 28)
        .background(RoundedRectangle(cornerRadius: 14, style: .continuous).fill(fondo))
        .accessibilityElement(children: .combine)
    }
}

// MARK: Anillo de avance

/// Un anillo de avance con la raya de «lo que debería ir por la fecha». `cifra` va al centro; `leyenda`, debajo de ella.
struct V4AdminAnillo: View {
    @Environment(\.piel) private var piel
    /// 0 a 1.
    let avance: Double
    var esperado: Double? = nil
    var lado: CGFloat = 70
    var grosor: CGFloat = 8
    /// El color del trazo (el acento del evento o el champaña).
    let color: Color
    /// Sobre una tarjeta oscura: pista y raya claras y cifra blanca.
    var sobreOscuro = false
    var mostrarCifra = true
    var leyenda: String? = nil

    var body: some View {
        let c: V4Colores = piel.v4
        let pista: Color = sobreOscuro ? Color.white.opacity(0.14) : c.bg2
        let raya: Color = sobreOscuro ? Color.white : c.tx
        let texto: Color = sobreOscuro ? Color.white : c.tx
        let radio: CGFloat = (lado - grosor) / 2
        ZStack {
            Circle().inset(by: grosor / 2).stroke(pista, lineWidth: grosor)
            Circle()
                .inset(by: grosor / 2)
                .trim(from: 0, to: CGFloat(V4AdminLogica.fraccion(avance)))
                .stroke(color, style: StrokeStyle(lineWidth: grosor, lineCap: .round))
                .rotationEffect(.degrees(-90))
            if V4AdminLogica.hayMarca(esperado) {
                Capsule(style: .continuous)
                    .fill(raya)
                    .frame(width: 3, height: grosor + 6)
                    .offset(y: -radio)
                    .rotationEffect(.degrees(V4AdminLogica.fraccion(esperado ?? 0) * 360))
            }
            if mostrarCifra {
                VStack(spacing: 0) {
                    HStack(alignment: .firstTextBaseline, spacing: 1) {
                        Text("\(V4AdminLogica.porcentaje(avance))")
                            .font(Font.custom(V4Fuente.anchoBold, size: lado * 0.30, relativeTo: .title3))
                            .monospacedDigit()
                        Text("%")
                            .font(Font.custom(V4Fuente.anchoBold, size: lado * 0.15, relativeTo: .caption))
                    }
                    .foregroundStyle(texto)
                    .lineLimit(1)
                    .minimumScaleFactor(0.6)
                    if let leyenda {
                        Text(leyenda)
                            .font(Font.custom(V4Fuente.medium, size: max(12, lado * 0.12), relativeTo: .caption))
                            .foregroundStyle(sobreOscuro ? Color.white.opacity(0.7) : c.tx3)
                            .lineLimit(1)
                    }
                }
                .padding(grosor + 4)
                // El anillo no crece con la letra: la cifra tampoco, o quedaba en «…%».
                .dynamicTypeSize(...DynamicTypeSize.large)
            }
        }
        .frame(width: lado, height: lado)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(V4AdminLogica.porcentaje(avance)) %")
    }
}

// MARK: Estados de pantalla

/// Un mensaje de pantalla (vacío, sin permiso, error, sin señal): glifo en un círculo, título, detalle y, si hay salida, un botón.
struct V4AdminMensaje: View {
    @Environment(\.piel) private var piel
    let glifo: String
    let titulo: String
    var detalle: String? = nil
    var tono: V4TonoChip = .neutro
    /// Clave del ícono 3D de la sección; sin ella se toma la del glifo y, si no hay, el glifo en su círculo.
    var modulo: String? = nil
    var accionTitulo: String? = nil
    var accion: (() -> Void)? = nil

    /// Un vacío se dibuja con el ícono 3D de lo que falta. Los errores y avisos conservan su glifo de color.
    static func moduloDelGlifo(_ glifo: String, tono: V4TonoChip) -> String? {
        guard tono == .neutro else { return nil }
        switch glifo {
        case "calendar-blank", "calendar-star": return "calendario"
        case "calendar-plus": return "agregar_calendario"
        case "buildings", "map-trifold": return "recintos"
        case "receipt": return "ordenes"
        case "megaphone": return "promotor"
        case "microphone-stage": return "musica"
        case "identification-card": return "abonos"
        case "storefront": return "taquilla"
        case "tag": return "cupones"
        case "ticket": return "boletos"
        case "magnifying-glass": return "buscar"
        case "lock": return "seguridad"
        default: return nil
        }
    }

    var body: some View {
        let modulo: String? = self.modulo ?? Self.moduloDelGlifo(glifo, tono: tono)
        let c: V4Colores = piel.v4
        let fondo: Color = tono == .malo ? c.badBg : (tono == .aviso ? c.warnBg : c.bg2)
        let letra: Color = tono == .malo ? c.bad : (tono == .aviso ? c.warn : c.tx2)
        VStack(spacing: V4Espacio.s3) {
            if let modulo {
                V4IconoModulo(modulo, lado: 64)
            } else {
                V4Glifo(glifo, .relleno, tam: 28)
                    .foregroundStyle(letra)
                    .frame(width: 64, height: 64)
                    .background(Circle().fill(fondo))
            }
            Text(titulo)
                .font(Font.custom(V4Fuente.anchoSemibold, size: 18, relativeTo: .headline))
                .foregroundStyle(c.tx)
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
            if let detalle, !detalle.isEmpty {
                Text(detalle.sinPalabraSola)
                    .accessibilityLabel(detalle)
                    .font(V4Rol.cuerpo.font)
                    .foregroundStyle(c.tx2)
                    .multilineTextAlignment(.center)
                    .fixedSize(horizontal: false, vertical: true)
            }
            if let accionTitulo, let accion {
                V4Boton(titulo: accionTitulo, estilo: .secundario, alto: V4Espacio.toque, ancho: false, accion: accion)
                    .padding(.top, V4Espacio.s1)
            }
        }
        .padding(.horizontal, V4Espacio.s6)
        .padding(.vertical, V4Espacio.s8)
        .frame(maxWidth: .infinity)
        .accessibilityElement(children: .contain)
    }
}

/// «Cargando…» con la ruedita.
struct V4AdminCargando: View {
    @Environment(\.piel) private var piel
    var texto = "Cargando…"

    var body: some View {
        VStack(spacing: V4Espacio.s3) {
            ProgressView().controlSize(.large)
            Text(texto)
                .font(V4Rol.etiqueta.font)
                .foregroundStyle(piel.v4.tx3)
                .multilineTextAlignment(.center)
        }
        .frame(maxWidth: .infinity, minHeight: 220)
        .accessibilityElement(children: .combine)
    }
}

/// «No se pudo actualizar»: una franja de aviso con su salida cuando ya había datos a la vista.
struct V4AdminAvisoActualizar: View {
    @Environment(\.piel) private var piel
    let texto: String
    var reintentar: (() -> Void)? = nil

    var body: some View {
        let c: V4Colores = piel.v4
        HStack(spacing: V4Espacio.s3) {
            V4Glifo("warning", .relleno, tam: 20)
                .foregroundStyle(c.warn)
            Text("No se pudo actualizar. \(texto)")
                .font(V4Rol.meta.font)
                .foregroundStyle(c.tx)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
            if let reintentar {
                Button {
                    Haptica.toque(.light)
                    reintentar()
                } label: {
                    Text("Reintentar")
                        .font(V4Rol.etiqueta.font)
                        .foregroundStyle(c.info)
                        .frame(minHeight: V4Espacio.toqueMinimo)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
            }
        }
        .padding(.horizontal, V4Espacio.s4)
        .padding(.vertical, V4Espacio.s2)
        .background(RoundedRectangle(cornerRadius: V4Radio.md, style: .continuous).fill(c.warnBg))
        .accessibilityElement(children: .contain)
    }
}

/// Pinta una pantalla según su estado (cargando, error con «Sin señal» aparte, sin permiso, sesión vencida o contenido). Si ya había
/// datos y el refresco falló, los datos se quedan y arriba sale un aviso. Mismos estados y textos que `AdminCargaView`.
struct V4AdminCarga<Valor, Contenido: View>: View {
    let pantalla: AdminPantallaEstado<Valor>
    var textoCargando = "Cargando…"
    var detalleSinPermiso = "Tu rol no puede ver esta información. Si la necesitas, pídesela a un administrador."
    var reintentar: (() -> Void)? = nil
    @ViewBuilder var contenido: (Valor) -> Contenido

    var body: some View {
        if pantalla.sinPermiso {
            V4AdminMensaje(
                glifo: "warning", titulo: "Sin permiso para ver esto", detalle: detalleSinPermiso, tono: .aviso)
        } else if pantalla.sesionVencida {
            V4AdminMensaje(
                glifo: "warning", titulo: AdminErrores.tituloSesionVencida, detalle: AdminErrores.detalleSesionVencida,
                tono: .aviso)
        } else {
            cuerpo
        }
    }

    @ViewBuilder private var cuerpo: some View {
        switch pantalla.estado {
        case .inicial, .cargando:
            V4AdminCargando(texto: textoCargando)
        case .fallo(let mensaje, let sinSenal):
            V4AdminMensaje(
                glifo: sinSenal ? "wifi-slash" : "warning", titulo: sinSenal ? "Sin señal" : "No se pudo cargar", detalle: mensaje,
                tono: sinSenal ? .aviso : .malo,
                accionTitulo: reintentar == nil ? nil : "Reintentar", accion: reintentar)
        case .listo(let valor):
            VStack(alignment: .leading, spacing: V4Espacio.s3) {
                if let aviso = pantalla.aviso {
                    V4AdminAvisoActualizar(texto: aviso, reintentar: reintentar)
                }
                contenido(valor)
            }
        }
    }
}

// MARK: Barra inferior del admin

/// La barra flotante v4 del admin en teléfono. Las pantallas en pausa (Perfil) siguen pintando el fondo de la piel anterior: ahí la franja
/// que rodea la píldora lleva ese mismo color y no hay costura.
struct V4AdminBarra: View {
    @Environment(\.piel) private var piel
    let items: [ItemPestana]
    @Binding var seleccion: String

    var body: some View {
        V4BarraInferior(
            items: V4AdminLogica.itemsDeBarra(items),
            seleccion: $seleccion)
    }
}

// MARK: Campo de búsqueda

/// El campo de búsqueda del sistema v4: píldora de 48 pt con la lupa, el texto y una «x» para borrar.
struct V4AdminBusqueda: View {
    @Environment(\.piel) private var piel
    let placeholder: String
    @Binding var texto: String
    var identificador: String = ""
    var identificadorBorrar: String = ""
    var enfoque: FocusState<Bool>.Binding? = nil
    var alEnviar: (() -> Void)? = nil

    var body: some View {
        let c: V4Colores = piel.v4
        HStack(spacing: V4Espacio.s3) {
            V4Glifo("magnifying-glass", .regular, tam: 20)
                .foregroundStyle(c.tx3)
            campo(c)
            if !texto.isEmpty {
                Button {
                    texto = ""
                } label: {
                    V4Glifo("x-circle", .relleno, tam: 20)
                        .foregroundStyle(c.tx3)
                        .frame(width: V4Espacio.toqueMinimo, height: V4Espacio.toqueMinimo)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Borrar búsqueda")
                .accessibilityIdentifier(identificadorBorrar)
            }
        }
        .padding(.leading, V4Espacio.s4)
        .padding(.trailing, texto.isEmpty ? V4Espacio.s4 : V4Espacio.s1)
        .frame(minHeight: V4Espacio.toque)
        .background {
            Capsule(style: .continuous).fill(c.card).v4Sombra(1, radio: V4Espacio.toque / 2, c)
        }
    }

    @ViewBuilder private func campo(_ c: V4Colores) -> some View {
        let base = TextField(
            "", text: $texto,
            prompt: Text(placeholder).foregroundStyle(c.tx3))
            .font(V4Rol.cuerpo.font)
            .foregroundStyle(c.tx)
            .textInputAutocapitalization(.never)
            .autocorrectionDisabled()
            .submitLabel(.search)
            .onSubmit { alEnviar?() }
            .accessibilityLabel(placeholder)
            .accessibilityIdentifier(identificador)
        if let enfoque {
            base.focused(enfoque)
        } else {
            base
        }
    }
}

// MARK: Chip de filtro

/// Un chip de filtro: «Todos», «Próximos»… Activo = tinta; con `flecha`, abre un menú («Estado ⌄»).
struct V4AdminChipFiltro: View {
    @Environment(\.piel) private var piel
    @Environment(\.v4Modulo) private var modulo
    let titulo: String
    var activo = false
    var flecha = false
    var identificador: String = ""
    let accion: () -> Void

    var body: some View {
        let c: V4Colores = piel.v4
        let pintura: (fondo: AnyShapeStyle, letra: Color) = pinturaDeFiltro(modulo, c)
        Button {
            Haptica.toque(.light)
            accion()
        } label: {
            HStack(spacing: V4Espacio.s1) {
                Text(titulo)
                    .font(V4Rol.etiqueta.font)
                    .lineLimit(1)
                if flecha {
                    V4Glifo("caret-down", .negrita, tam: 12)
                }
            }
            .foregroundStyle(activo ? pintura.letra : c.tx)
            .padding(.horizontal, 14)
            // La pastilla se ve de 36 pt (como el diseño); el área que responde al toque sigue siendo de 44 pt.
            .frame(minHeight: 36)
            .background {
                if activo {
                    Capsule(style: .continuous).fill(pintura.fondo)
                } else {
                    Capsule(style: .continuous).fill(c.card).v4Sombra(1, radio: 22, c)
                }
            }
            .frame(minHeight: V4Espacio.toqueMinimo)
            .contentShape(Rectangle())
        }
        .buttonStyle(V4EstiloPulsado(hundimiento: 0.97))
        .accessibilityLabel(titulo)
        .accessibilityIdentifier(identificador)
        .accessibilityAddTraits(activo ? AccessibilityTraits([.isButton, .isSelected]) : AccessibilityTraits.isButton)
    }
}

/// De qué se pinta un filtro puesto: el color del módulo con letra blanca o, fuera de uno, la tinta de siempre.
private func pinturaDeFiltro(_ modulo: String?, _ c: V4Colores) -> (fondo: AnyShapeStyle, letra: Color) {
    guard let modulo, !V4Degradado.esFirma(modulo) else { return (AnyShapeStyle(c.ink), c.onInk) }
    return (AnyShapeStyle(V4Degradado.de(modulo)), Color.white)
}

// MARK: Chip con menú

/// El chip «Estado ⌄»: abre un menú del sistema con sus opciones. Puesto (`activo`) lleva tinta y el valor elegido en lugar del nombre.
struct V4AdminChipMenu<Opciones: View>: View {
    @Environment(\.piel) private var piel
    @Environment(\.v4Modulo) private var modulo
    let titulo: String
    var activo = false
    var identificador: String = ""
    var accesibilidad: String? = nil
    @ViewBuilder var opciones: () -> Opciones

    var body: some View {
        let c: V4Colores = piel.v4
        let pintura: (fondo: AnyShapeStyle, letra: Color) = pinturaDeFiltro(modulo, c)
        Menu {
            opciones()
        } label: {
            HStack(spacing: V4Espacio.s1) {
                Text(titulo)
                    .font(V4Rol.etiqueta.font)
                    .lineLimit(1)
                    .truncationMode(.tail)
                V4Glifo("caret-down", .negrita, tam: 12)
            }
            .foregroundStyle(activo ? pintura.letra : c.tx)
            .padding(.horizontal, V4Espacio.s4)
            .frame(minHeight: V4Espacio.toqueMinimo)
            .frame(maxWidth: 220)
            .background {
                if activo {
                    Capsule(style: .continuous).fill(pintura.fondo)
                } else {
                    Capsule(style: .continuous).fill(c.card).v4Sombra(1, radio: 22, c)
                }
            }
            .contentShape(Capsule(style: .continuous))
        }
        .accessibilityLabel(accesibilidad ?? titulo)
        .accessibilityIdentifier(identificador)
        .accessibilityAddTraits(activo ? AccessibilityTraits([.isButton, .isSelected]) : AccessibilityTraits.isButton)
    }
}

/// Una opción de un menú: con la palomita si es la elegida.
struct V4AdminOpcionMenu: View {
    let titulo: String
    let elegida: Bool
    let accion: () -> Void

    var body: some View {
        Button(action: accion) {
            if elegida {
                Label(titulo, systemImage: "checkmark")
            } else {
                Text(titulo)
            }
        }
    }
}

// MARK: Cartel del evento

/// El cartel (3:4) de un evento del admin: el arte anclado por su punto focal y, si se pide, una franja negra DEBAJO del arte con el día
/// y el mes («12 MAR»). Sin imagen, el fondo del tinte del evento con el ícono de su categoría. Nada va encima del arte: ni letras ni
/// franjas tapan la cara ni el cuerpo de quien sale en el cartel.
struct V4AdminCartel: View {
    @Environment(\.piel) private var piel
    @Environment(\.displayScale) private var escala
    let arte: EventoArte?
    let imagen: String?
    var iso: String? = nil
    var ancho: CGFloat = 84
    var radio: CGFloat = 14
    var conFecha = true

    /// El alto de la franja de la fecha, debajo del arte.
    static let franja: CGFloat = 30

    var body: some View {
        let tinte: V4Tinte = V4Tinte(matiz: arte?.matiz, oscuro: piel.v4.oscuro)
        let alto: CGFloat = (ancho * 4 / 3).rounded()
        let fuente: V4ArteFuente = V4AdminLogica.fuenteDeArte(
            arte: arte, imagen: imagen, variante: "poster", ancho: ancho, escala: escala)
        let partes: (dia: String, mes: String)? = conFecha ? AdminFormato.diaYMes(iso) : nil
        VStack(spacing: 0) {
            V4Arte(fuente, glifo: V4Modulo.glifoDelEvento(icono: arte?.icono, categoria: nil))
                .environment(\.v4Tinte, tinte)
                .frame(width: ancho, height: alto)
            if let partes {
                // La fecha va en su propia franja, debajo del arte: nada sobre el artista.
                HStack(spacing: V4Espacio.s1) {
                    Text(partes.dia)
                        .font(Font.custom(V4Fuente.anchoBold, size: 16, relativeTo: .headline))
                        .foregroundStyle(V4Oro.c200)
                    Text(partes.mes)
                        .font(Font.custom(V4Fuente.semibold, size: 12, relativeTo: .caption))
                        .foregroundStyle(V4Oro.c200.opacity(0.85))
                }
                .lineLimit(1)
                .minimumScaleFactor(0.8)
                .frame(width: ancho, height: Self.franja)
                .background(V4Negro.boleto)
                .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
            }
        }
        .frame(width: ancho, height: alto + (partes == nil ? 0 : Self.franja))
        .clipShape(RoundedRectangle(cornerRadius: radio, style: .continuous))
        .accessibilityHidden(true)
    }
}


// MARK: Tile de color

/// El cuadrado de color con un glifo blanco (módulos de «Editar evento», mosaicos del Resumen): el mismo lenguaje de los íconos de
/// módulo del sistema, con el color de su grupo. Los íconos de módulo definitivos llegan aparte; esto no los reemplaza.
struct V4AdminTile: View {
    let glifo: String
    let color: Color
    var lado: CGFloat = 40

    var body: some View {
        RoundedRectangle(cornerRadius: lado * V4Radio.tile, style: .continuous)
            .fill(color)
            .frame(width: lado, height: lado)
            .overlay {
                V4Glifo(glifo, .relleno, tam: lado * 0.52)
                    .foregroundStyle(Color.white)
            }
            .accessibilityHidden(true)
    }
}

// MARK: Fila de acción

/// Una fila de lista con su tile, título, una línea de apoyo y la flecha. `aviso` va debajo en rojo («Falta la ventana de venta»);
/// `peligro` pone el título en rojo (Cancelar evento). Sin `accion` la fila solo informa y no lleva flecha.
struct V4AdminFila: View {
    @Environment(\.piel) private var piel
    let glifo: String
    let color: Color
    let titulo: String
    var detalle: String? = nil
    var aviso: String? = nil
    var peligro = false
    /// Clave del ícono 3D; sin ella, el tile de color con el glifo.
    var modulo: String? = nil
    var identificador: String = ""
    var accion: (() -> Void)? = nil

    var body: some View {
        if let accion {
            Button {
                Haptica.toque(.light)
                accion()
            } label: {
                contenido
            }
            .buttonStyle(V4EstiloPulsado(hundimiento: 0.985))
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(etiquetaAccesible)
            .accessibilityAddTraits(.isButton)
            .accessibilityIdentifier(identificador)
        } else {
            contenido
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(etiquetaAccesible)
                .accessibilityIdentifier(identificador)
        }
    }

    private var etiquetaAccesible: String {
        [titulo, detalle ?? "", aviso ?? ""].filter { (t: String) -> Bool in !t.isEmpty }.joined(separator: ", ")
    }

    private var contenido: some View {
        let c: V4Colores = piel.v4
        return HStack(spacing: V4Espacio.s3) {
            if let modulo {
                V4IconoModulo(modulo, lado: 44)
            } else {
                V4AdminTile(glifo: glifo, color: color, lado: 44)
            }
            VStack(alignment: .leading, spacing: 2) {
                Text(titulo)
                    .font(V4Rol.fuerte.font)
                    .foregroundStyle(peligro ? c.bad : c.tx)
                    .multilineTextAlignment(.leading)
                    .fixedSize(horizontal: false, vertical: true)
                if let detalle, !detalle.isEmpty {
                    Text(detalle)
                        .font(V4Rol.meta.font)
                        .foregroundStyle(c.tx3)
                        .multilineTextAlignment(.leading)
                        .fixedSize(horizontal: false, vertical: true)
                }
                if let aviso, !aviso.isEmpty {
                    HStack(alignment: .firstTextBaseline, spacing: V4Espacio.s1) {
                        Circle().fill(c.bad).frame(width: 6, height: 6).accessibilityHidden(true)
                        Text(aviso)
                            .font(V4Rol.meta.font)
                            .foregroundStyle(c.bad)
                            .multilineTextAlignment(.leading)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            if accion != nil {
                V4Glifo("caret-right", .regular, tam: 18)
                    .foregroundStyle(c.tx3)
            }
        }
        .padding(.horizontal, V4Espacio.s4)
        .padding(.vertical, V4Espacio.s3)
        .frame(minHeight: 68)
        .contentShape(Rectangle())
    }
}

/// Una tarjeta con filas separadas por un filete (la lista de «Evento», «Venta», «Más»).
struct V4AdminGrupo<Contenido: View>: View {
    @Environment(\.piel) private var piel
    @ViewBuilder var contenido: () -> Contenido

    var body: some View {
        V4Tarjeta(relleno: 0) {
            VStack(spacing: 0) {
                contenido()
            }
        }
    }
}

/// El filete entre dos filas de un grupo, alineado con el texto (no con el tile).
struct V4AdminFilete: View {
    @Environment(\.piel) private var piel
    var sangria: CGFloat = 76

    var body: some View {
        Rectangle()
            .fill(piel.v4.line)
            .frame(height: 1)
            .padding(.leading, sangria)
    }
}
