import SwiftUI

// Inicio v4 en iPhone vertical (maqueta `01-inicio`): la marca, la ciudad y la lupa; «Hola, Ana» con la fecha; la tarjeta teñida de
// «Tu próximo evento» (o el evento destacado si no hay boletos); las categorías con sus íconos de módulo; la franja de pósters de
// «Esta semana» y la lista de lo demás. Todo sale de los mismos modelos de siempre (`InicioModelo`, la cartera de la raíz).

// MARK: Corazón sobre el arte

/// El corazón de guardados (mismo comportamiento y mismos identificadores de prueba que `CorazonGuardar`), en vidrio sobre el arte.
struct V4Corazon: View {
    @Environment(SessionStore.self) private var sesion
    let eventId: String
    var titulo: String = ""
    var lado: CGFloat = 40

    var body: some View {
        let guardado: Bool = GuardadosModelo.compartido.estaGuardado(eventId)
        V4BotonRedondo(
            glifo: "heart", etiqueta: guardado ? "Quitar de guardados" : "Guardar evento",
            peso: guardado ? .relleno : .regular, lado: lado, sobreArte: true, activo: guardado
        ) {
            GuardadosModelo.compartido.alternar(eventId, api: sesion.comprador)
        }
        .accessibilityValue(titulo)
        .accessibilityIdentifier(guardado ? "guardados.quitar" : "guardados.guardar")
    }
}

// MARK: Anillo de días

/// El anillo de la tarjeta de próximo evento: los días que faltan dentro de una vuelta de 30. Se llena al aparecer (360 ms; sin
/// movimiento si la persona lo pidió).
struct V4AnilloDias: View {
    @Environment(\.accessibilityReduceMotion) private var sinMovimiento
    let progreso: Double
    let grande: String
    let chico: String
    @State private var visto = false

    var body: some View {
        let valor: Double = (visto || sinMovimiento) ? progreso : 0
        ZStack {
            Circle().stroke(Color.white.opacity(0.16), lineWidth: 5)
            Circle()
                .trim(from: 0, to: valor)
                .stroke(V4Oro.c300, style: StrokeStyle(lineWidth: 5, lineCap: .round))
                .rotationEffect(.degrees(-90))
            VStack(spacing: 0) {
                Text(grande)
                    .v4(.cifraM)
                    .foregroundStyle(Color.white)
                    .lineLimit(1)
                    .minimumScaleFactor(0.6)
                Text(chico)
                    .font(V4Rol.meta.font)
                    .foregroundStyle(Color.white.opacity(0.7))
                    .lineLimit(1)
            }
            .padding(.horizontal, 6)
        }
        .frame(width: 64, height: 64)
        .onAppear {
            withAnimation(.easeOut(duration: V4Mov.t3)) { visto = true }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(chico.isEmpty ? grande : "\(grande) \(chico)")
    }
}

// MARK: Línea de rasgado

private struct V4LineaDePunteo: Shape {
    func path(in rect: CGRect) -> Path {
        var p = Path()
        p.move(to: CGPoint(x: rect.minX, y: rect.midY))
        p.addLine(to: CGPoint(x: rect.maxX, y: rect.midY))
        return p
    }
}

/// El corte del boleto: línea de puntos y una muesca a cada lado, del color del fondo de pantalla.
struct V4Rasgado: View {
    @Environment(\.piel) private var piel

    var body: some View {
        let c: V4Colores = piel.v4
        ZStack {
            V4LineaDePunteo()
                .stroke(Color.white.opacity(0.28), style: StrokeStyle(lineWidth: 1.5, dash: [5, 6]))
                .frame(height: 1.5)
                .padding(.horizontal, 28)
            HStack {
                Circle().fill(c.bg).frame(width: 24, height: 24).offset(x: -12)
                Spacer(minLength: 0)
                Circle().fill(c.bg).frame(width: 24, height: 24).offset(x: 12)
            }
        }
        .frame(height: 24)
        .accessibilityHidden(true)
    }
}

// MARK: Tarjeta del evento principal

/// La tarjeta teñida del evento: póster, título, fecha y recinto, anillo de días, corte y pie con la acción. Sirve para «Tu próximo
/// evento» (con boletos) y, sin boletos, para el evento destacado.
struct V4TarjetaDeEvento: View {
    @Environment(\.piel) private var piel
    let sobretitulo: String
    let titulo: String
    let fecha: String
    let recinto: String?
    let fuente: V4ArteFuente
    let glifo: String
    let tinte: V4Tinte
    let dias: Int?
    let hora: String
    let pieTitulo: String
    let pieDetalle: String
    let accionTitulo: String
    /// Abre la ficha del evento al tocar el póster y el título; `nil` si la ficha no está a mano.
    let slug: String?
    /// Si no es `nil`, el botón del pie abre la ficha de ese evento (el destacado); si lo es, ejecuta `accion` (abrir los boletos).
    var botonAbreEvento: String? = nil
    let accion: () -> Void

    var body: some View {
        let c: V4Colores = piel.v4
        let forma: RoundedRectangle = RoundedRectangle(cornerRadius: V4Radio.xl, style: .continuous)
        VStack(spacing: 0) {
            cabeza
                .padding(.horizontal, V4Espacio.s4)
                .padding(.top, V4Espacio.s4)
                .padding(.bottom, V4Espacio.s4)
            V4Rasgado()
            pie
                .padding(.horizontal, V4Espacio.s5)
                .padding(.top, V4Espacio.s4)
                .padding(.bottom, V4Espacio.s5)
        }
        .background {
            forma.fill(LinearGradient(colors: [tinte.evDeepAlto, tinte.evDeep], startPoint: .topTrailing, endPoint: .bottomLeading))
        }
        .clipShape(forma)
        .overlay {
            if c.oscuro { forma.strokeBorder(c.line, lineWidth: 1) }
        }
        .shadow(color: tinte.evGlow, radius: 22, x: 0, y: 16)
        .shadow(color: V4Sombra.tinta(c.oscuro ? 0 : 0.10), radius: 2, x: 0, y: 2)
    }

    @ViewBuilder
    private var cabeza: some View {
        if let slug {
            NavigationLink(value: CarteleraDestino.evento(slug)) { cabezaContenido }
                .buttonStyle(V4EstiloPulsado(hundimiento: 0.985))
        } else {
            cabezaContenido
        }
    }

    private var cabezaContenido: some View {
        HStack(alignment: .top, spacing: V4Espacio.s4) {
            V4Arte(fuente, glifo: glifo)
                .frame(width: 112, height: 150)
                .clipShape(RoundedRectangle(cornerRadius: V4Radio.md, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: V4Radio.md, style: .continuous).strokeBorder(Color.white.opacity(0.18), lineWidth: 1))
                .shadow(color: Color.black.opacity(0.35), radius: 10, x: 0, y: 8)
            VStack(alignment: .leading, spacing: V4Espacio.s2) {
                HStack(alignment: .top, spacing: V4Espacio.s2) {
                    VStack(alignment: .leading, spacing: V4Espacio.s1) {
                        Text(sobretitulo)
                            .font(V4Rol.etiqueta.font)
                            .foregroundStyle(V4Oro.c300)
                            .lineLimit(1)
                        Text(titulo)
                            .font(Font.custom(V4Fuente.anchoBold, size: 24, relativeTo: .title2))
                            .tracking(-0.5)
                            .foregroundStyle(Color.white)
                            .lineLimit(3)
                            .minimumScaleFactor(0.7)
                            .multilineTextAlignment(.leading)
                            .accessibilityAddTraits(.isHeader)
                    }
                    Spacer(minLength: 0)
                    if dias != nil {
                        let t: (grande: String, chico: String) = V4InicioLogica.textoDelAnillo(dias: dias, hora: hora)
                        V4AnilloDias(progreso: V4InicioLogica.progresoDelAnillo(dias: dias), grande: t.grande, chico: t.chico)
                    }
                }
                if !fecha.isEmpty {
                    Text(fecha)
                        .font(V4Rol.fuerte.font)
                        .foregroundStyle(Color.white)
                        .lineLimit(1)
                        .minimumScaleFactor(0.8)
                }
                if let recinto, !recinto.isEmpty {
                    Text(recinto)
                        .font(V4Rol.cuerpo.font)
                        .foregroundStyle(Color.white.opacity(0.7))
                        .lineLimit(2)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    private var pie: some View {
        HStack(alignment: .center, spacing: V4Espacio.s3) {
            VStack(alignment: .leading, spacing: 2) {
                Text(pieTitulo)
                    .font(Font.custom(V4Fuente.anchoSemibold, size: 18, relativeTo: .headline))
                    .foregroundStyle(Color.white)
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
                if !pieDetalle.isEmpty {
                    Text(pieDetalle)
                        .font(V4Rol.etiqueta.font)
                        .foregroundStyle(Color.white.opacity(0.7))
                        .lineLimit(2)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            botonDelPie
                .fixedSize(horizontal: true, vertical: false)
        }
    }

    private var etiquetaDelBoton: some View {
        Text(accionTitulo)
            .font(V4Rol.fuerte.font)
            .foregroundStyle(V4Negro.marca)
            .lineLimit(1)
            .padding(.horizontal, V4Espacio.s6)
            .frame(minHeight: V4Espacio.toque + 4)
            .background(Capsule(style: .continuous).fill(V4Oro.c200))
            .contentShape(Capsule(style: .continuous))
    }

    @ViewBuilder
    private var botonDelPie: some View {
        if let destino = botonAbreEvento {
            NavigationLink(value: CarteleraDestino.evento(destino)) { etiquetaDelBoton }
                .buttonStyle(V4EstiloPulsado(hundimiento: 0.96))
                .accessibilityLabel(accionTitulo)
        } else {
            Button {
                Haptica.toque(.light)
                accion()
            } label: { etiquetaDelBoton }
                .buttonStyle(V4EstiloPulsado(hundimiento: 0.96))
                .accessibilityLabel(accionTitulo)
        }
    }
}

// MARK: Categorías

/// Las categorías: UNA fila de íconos de módulo que se desliza de lado (maqueta 01), sin tarjeta: ninguna queda huérfana en un segundo
/// renglón ni cortada a la mitad. Tocar una la filtra; tocar la elegida la quita. Con una elegida, las demás se atenúan.
struct V4Categorias: View {
    @Environment(\.piel) private var piel
    let items: [V4CategoriaItem]
    let elegida: String?
    let alElegir: (String) -> Void

    /// Ancho de cada celda: el ícono de 56 pt más aire a los lados; «Conferencias» y «Festivales» caben sin encogerse mucho.
    private let anchoDeCelda: CGFloat = 84

    var body: some View {
        let c: V4Colores = piel.v4
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(alignment: .top, spacing: V4Espacio.s1) {
                ForEach(items) { (item: V4CategoriaItem) in
                    celda(item, c)
                        .frame(width: anchoDeCelda)
                }
            }
            .padding(.vertical, V4Espacio.s2)
        }
        // La primera celda arranca en el margen de la pantalla (su ícono lleva 14 pt de aire dentro de la celda) y la última llega al borde.
        .contentMargins(.horizontal, V4Espacio.margen - 14, for: .scrollContent)
    }

    private func celda(_ item: V4CategoriaItem, _ c: V4Colores) -> some View {
        let activa: Bool = elegida == item.clave
        let atenuada: Bool = elegida != nil && !activa
        return Button {
            Haptica.toque(.light)
            alElegir(item.clave)
        } label: {
            VStack(spacing: V4Espacio.s2) {
                V4IconoModulo(item.modulo.id, lado: 56)
                    .padding(3)
                    .overlay {
                        if activa {
                            RoundedRectangle(cornerRadius: 56 * V4Radio.tile + 3, style: .continuous)
                                .strokeBorder(c.ink, lineWidth: 2)
                        }
                    }
                Text(item.modulo.nombre)
                    .font(V4Rol.etiqueta.font)
                    .foregroundStyle(c.tx)
                    .lineLimit(1)
                    .minimumScaleFactor(0.72)
            }
            .frame(maxWidth: .infinity)
            .opacity(atenuada ? 0.45 : 1)
            .contentShape(Rectangle())
        }
        .buttonStyle(V4EstiloPulsado(hundimiento: 0.95))
        .accessibilityLabel(item.modulo.nombre)
        .accessibilityAddTraits(activa ? AccessibilityTraits([.isButton, .isSelected]) : AccessibilityTraits.isButton)
        .accessibilityIdentifier("inicio.categoria." + item.clave)
    }
}

// MARK: Póster de la franja

/// Un póster de «Esta semana»: el arte a 4:5, la fecha en una pastilla de vidrio, el corazón y, abajo sobre un degradado, el título,
/// el lugar y el precio. El corazón queda FUERA del enlace: tocarlo no abre el evento.
struct V4TarjetaCartel: View {
    @Environment(\.piel) private var piel
    @Environment(\.displayScale) private var escala
    let evento: EventoCatalogo
    let ancho: CGFloat
    let ahora: Date

    var body: some View {
        let c: V4Colores = piel.v4
        let tinte: V4Tinte = V4Tinte(evento: evento, oscuro: c.oscuro)
        let alto: CGFloat = (ancho * 1.25).rounded()
        let forma: RoundedRectangle = RoundedRectangle(cornerRadius: V4Radio.xl, style: .continuous)
        NavigationLink(value: CarteleraDestino.evento(evento.slug)) {
            ZStack(alignment: .bottomLeading) {
                V4Arte(V4Imagen.fuente(evento, variante: "card", ancho: ancho, escala: escala), glifo: V4Imagen.glifo(evento))
                    .frame(width: ancho, height: alto)
                    .saturation(CarteleraLogica.estaAgotado(evento) ? 0.4 : 1)
                LinearGradient(
                    colors: [Color.black.opacity(0), Color.black.opacity(0.78)],
                    startPoint: UnitPoint(x: 0.5, y: 0.42), endPoint: .bottom)
                textos
                    .padding(V4Espacio.s4)
            }
            .frame(width: ancho, height: alto)
            .clipShape(forma)
            .overlay(alignment: .topLeading) {
                fecha(c).padding(V4Espacio.s3)
            }
            .overlay {
                if c.oscuro { forma.strokeBorder(c.line, lineWidth: 1) }
            }
            .shadow(color: tinte.evGlow, radius: 20, x: 0, y: 14)
            .contentShape(forma)
        }
        .buttonStyle(V4EstiloPulsado(hundimiento: 0.98))
        .overlay(alignment: .topTrailing) {
            V4Corazon(eventId: evento.id, titulo: evento.title).padding(V4Espacio.s2)
        }
        .environment(\.v4Tinte, tinte)
        .accessibilityElement(children: .contain)
    }

    private func fecha(_ c: V4Colores) -> some View {
        Text(CompradorLogica.diaLargo(evento.startsAt, zona: Formato.zonaDelEvento(evento.timezone)))
            .font(V4Rol.etiqueta.font)
            .foregroundStyle(c.tx)
            .lineLimit(1)
            .padding(.horizontal, V4Espacio.s3)
            .frame(minHeight: 32)
            .background {
                Capsule(style: .continuous)
                    .fill(.ultraThinMaterial)
                    .overlay(Capsule(style: .continuous).fill(c.glass))
            }
            .opacity(CompradorLogica.diaLargo(evento.startsAt, zona: Formato.zonaDelEvento(evento.timezone)).isEmpty ? 0 : 1)
    }

    private var textos: some View {
        VStack(alignment: .leading, spacing: V4Espacio.s1) {
            if let etiqueta = CompradorLogica.etiquetaUrgencia(evento, ahora: ahora) {
                Text(etiqueta)
                    .font(V4Rol.etiqueta.font)
                    .foregroundStyle(V4Oro.c200)
                    .lineLimit(1)
            }
            Text(evento.title)
                .font(Font.custom(V4Fuente.anchoBold, size: 20, relativeTo: .title3))
                .tracking(-0.3)
                .foregroundStyle(Color.white)
                .lineLimit(2)
                .minimumScaleFactor(0.8)
                .multilineTextAlignment(.leading)
            let lugar: String = CompradorLogica.recintoCorto(evento.venueName) ?? ""
            if !lugar.isEmpty {
                Text(lugar)
                    .font(V4Rol.meta.font)
                    .foregroundStyle(Color.white.opacity(0.78))
                    .lineLimit(1)
            }
            Text(precio)
                .font(V4Rol.fuerte.font)
                .foregroundStyle(Color.white)
                .lineLimit(1)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private var precio: String {
        if CarteleraLogica.estaAgotado(evento) { return "Agotado" }
        return evento.minPriceAllIn > 0 ? "desde " + PrecioFicha.texto(evento.minPriceAllIn) : ""
    }
}

// MARK: Fila de la lista

private struct V4AnchoDeFilaClave: PreferenceKey {
    static let defaultValue: CGFloat = 0
    static func reduce(value: inout CGFloat, nextValue: () -> CGFloat) {
        let siguiente: CGFloat = nextValue()
        if siguiente > 0 { value = siguiente }
    }
}

/// Una fila de «Más eventos»: miniatura cuadrada, título, día y lugar, y el precio a la derecha.
struct V4FilaEvento: View {
    @Environment(\.piel) private var piel
    @Environment(\.displayScale) private var escala
    let evento: EventoCatalogo
    let ahora: Date
    /// El ancho que le dieron a la fila. En un panel angosto (teléfono acostado) el precio baja bajo el texto en vez de apretarlo.
    @State private var anchoDeLaFila: CGFloat = 0
    @Environment(\.dynamicTypeSize) private var tamanoDeLetra

    private var angosta: Bool {
        Adaptable.esLetraGrande(tamanoDeLetra) || (anchoDeLaFila > 0 && anchoDeLaFila < V4FilaEvento.anchoMinimoParaElPrecioALaDerecha)
    }

    /// Debajo de este ancho (pt) no caben la miniatura de 72, el título y el precio en una sola fila sin partir palabras.
    static let anchoMinimoParaElPrecioALaDerecha: CGFloat = 300

    var body: some View {
        let c: V4Colores = piel.v4
        let tinte: V4Tinte = V4Tinte(evento: evento, oscuro: c.oscuro)
        let agotado: Bool = CarteleraLogica.estaAgotado(evento)
        NavigationLink(value: CarteleraDestino.evento(evento.slug)) {
            HStack(spacing: V4Espacio.s3) {
                V4Arte(V4Imagen.fuente(evento, variante: "card", ancho: 72, escala: escala), glifo: V4Imagen.glifo(evento))
                    .frame(width: 72, height: 72)
                    .clipShape(RoundedRectangle(cornerRadius: V4Radio.md, style: .continuous))
                    .saturation(agotado ? 0.4 : 1)
                VStack(alignment: .leading, spacing: 2) {
                    V4TextoSinCortes(evento.title, rol: V4Rol.fuerte, maxLineas: Adaptable.esLetraGrande(tamanoDeLetra) ? 5 : 2)
                        .foregroundStyle(c.tx)
                    V4Renglones(linea: CompradorLogica.lineaTarjeta(evento))
                        .font(V4Rol.meta.font)
                        .foregroundStyle(c.tx3)
                        .v4Lineas(2)
                        .multilineTextAlignment(.leading)
                    if let venta = InicioMaquetaLogica.avisoDeVenta(evento, ahora: ahora) {
                        Text(venta)
                            .font(V4Rol.meta.font)
                            .foregroundStyle(c.goldText)
                            .lineLimit(2)
                    }
                    if angosta {
                        precioEnLinea(agotado: agotado, c)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                if !angosta {
                    precio(agotado: agotado, c)
                }
            }
            .padding(.vertical, V4Espacio.s3)
            .contentShape(Rectangle())
            .background(
                GeometryReader { (geo: GeometryProxy) in
                    Color.clear.preference(key: V4AnchoDeFilaClave.self, value: geo.size.width)
                }
            )
            .onPreferenceChange(V4AnchoDeFilaClave.self) { (ancho: CGFloat) in
                if abs(ancho - anchoDeLaFila) > 0.5 { anchoDeLaFila = ancho }
            }
        }
        .buttonStyle(V4EstiloPulsado(hundimiento: 0.98))
        .environment(\.v4Tinte, tinte)
        .accessibilityElement(children: .combine)
        .accessibilityHint("Abre el evento")
    }

    /// El precio bajo el texto, cuando la fila es angosta.
    @ViewBuilder
    private func precioEnLinea(agotado: Bool, _ c: V4Colores) -> some View {
        if agotado {
            V4Chip(texto: "Agotado", tono: .neutro)
        } else if evento.minPriceAllIn > 0 {
            Text("desde " + PrecioFicha.texto(evento.minPriceAllIn))
                .v4(.cifraS)
                .foregroundStyle(c.tx)
                .v4Lineas(1)
                .minimumScaleFactor(0.7)
        }
    }

    @ViewBuilder
    private func precio(agotado: Bool, _ c: V4Colores) -> some View {
        if agotado {
            V4Chip(texto: "Agotado", tono: .neutro)
        } else if evento.minPriceAllIn > 0 {
            VStack(alignment: .trailing, spacing: 0) {
                Text("desde")
                    .font(V4Rol.meta.font)
                    .foregroundStyle(c.tx3)
                Text(PrecioFicha.texto(evento.minPriceAllIn))
                    .v4(.cifraS)
                    .foregroundStyle(c.tx)
                    .lineLimit(1)
                    .minimumScaleFactor(0.7)
            }
            .fixedSize(horizontal: true, vertical: false)
        }
    }
}

// MARK: Imágenes del evento

enum V4Imagen {
    /// La imagen de un evento para una variante del arte (`card` 4:5, `poster` 3:4, `icon` 1:1, `phone` 9:19.5, `banner` 12:5) a un ancho en
    /// puntos × `escala` de la pantalla, con su proporción y su punto focal para anclar el recorte. `conTitulo` solo para una imagen que va
    /// SOLA (la pantalla que ya escribe el título usa la limpia). Sin arte del API, la imagen de siempre (`image`), centrada.
    static func fuente(_ evento: EventoCatalogo, variante: String, ancho: CGFloat, conTitulo: Bool = false, escala: CGFloat = 3) -> V4ArteFuente {
        let pixeles: Int = Int((ancho * max(escala, 1)).rounded())
        if let arte = evento.artwork, let url = arte.url(variante, ancho: pixeles, conTitulo: conTitulo) {
            return V4ArteFuente(
                url: url, aspecto: arte.aspecto(variante, conTitulo: conTitulo), enfoque: arte.enfoque(variante, conTitulo: conTitulo))
        }
        return V4ArteFuente(url: Configuracion.urlImagen(evento.image))
    }

    /// El glifo del respaldo mientras la imagen carga o si no hay: el ícono del arte y, sin él, el de la categoría.
    static func glifo(_ evento: EventoCatalogo?) -> String {
        V4Modulo.glifoDelEvento(icono: evento?.artwork?.icono, categoria: evento?.category)
    }
}

// MARK: Disposición

private struct V4AltoExtraHeroeKey: EnvironmentKey {
    static let defaultValue: CGFloat = 0
}

extension EnvironmentValues {
    /// Cuánto crece la tarjeta del boleto de Inicio sobre su alto de teléfono vertical (396 pt). Negativo = cede.
    var v4AltoExtraHeroe: CGFloat {
        get { self[V4AltoExtraHeroeKey.self] }
        set { self[V4AltoExtraHeroeKey.self] = newValue }
    }
}

/// Cómo se reparte Inicio según el panel (maquetas 90): una columna en teléfono vertical, una columna más ancha en tablet vertical y dos
/// paneles —el boleto a la izquierda, la cartelera a la derecha— en tablet horizontal y teléfono acostado.
enum V4DisposicionInicio: Equatable {
    case telefono
    case tableta
    case dosPaneles(acostado: Bool)

    static func para(ancho: CGFloat, alto: CGFloat) -> V4DisposicionInicio {
        if ancho < 600 { return .telefono }
        if Adaptable.dosPaneles(ancho: ancho, alto: alto) { return .dosPaneles(acostado: alto < 600) }
        return .tableta
    }

    var esDosPaneles: Bool {
        if case .dosPaneles = self { return true }
        return false
    }

    /// La tarjeta del boleto: 474 pt en tablet vertical, 440 en tablet horizontal y 358 en teléfono acostado (cabe sin desplazar).
    var altoExtraDelHeroe: CGFloat {
        switch self {
        case .telefono: return 0
        case .tableta: return 78
        case .dosPaneles(let acostado): return acostado ? -38 : 44
        }
    }

    /// El ancho de la columna de una sola pieza en tablet vertical: 704 pt centrada, sin estirarse.
    static let columnaDeTableta: CGFloat = 704
}

// MARK: Pantalla

/// Inicio v4. Lo monta `InicioContenido`, que conserva la hoja de ciudades y los modelos.
struct V4InicioContenido: View {
    @Environment(\.piel) private var piel
    @Environment(\.displayScale) private var escala
    @Environment(\.medidasComprador) private var medidas
    @Environment(\.dynamicTypeSize) private var tamanoDeLetra
    @Environment(SessionStore.self) private var sesion
    @Environment(CompradorNavegacion.self) private var nav
    let eventos: [EventoCatalogo]
    @Binding var filtro: CompradorFiltroInicio
    var aviso: String? = nil
    var elegirCiudad: () -> Void = {}
    /// Jalar para actualizar en el panel de la cartelera (solo con dos paneles: ahí cada panel se desplaza solo).
    var alRefrescar: (() async -> Void)? = nil
    /// El destacado que se ve en la portada.
    @State private var enPortada: String?

    /// Un teléfono vertical usa esta pantalla; con más ancho sigue la portada de siempre.
    static func aplica(ancho: CGFloat) -> Bool { ancho < 600 }

    var body: some View {
        let disposicion: V4DisposicionInicio = V4DisposicionInicio.para(ancho: medidas.ancho, alto: medidas.alto)
        switch disposicion {
        case .telefono:
            telefono
        case .tableta:
            tableta
        case .dosPaneles(let acostado):
            dosPaneles(acostado: acostado)
        }
    }

    // MARK: Tablet vertical

    /// Una columna de 704 pt centrada: el saludo, el boleto (474 pt), los accesos, las categorías y «Esta semana» en tres carteles.
    private var tableta: some View {
        let c: V4Colores = piel.v4
        let ahora: Date = Date()
        let ciudades: [String] = CompradorLogica.ciudadesPresentes(eventos)
        let base: [EventoCatalogo] = CompradorLogica.filtrarInicio(eventos, filtro, ahora: ahora)
        let columna: CGFloat = min(medidas.ancho, V4DisposicionInicio.columnaDeTableta)
        return VStack(alignment: .leading, spacing: V4Espacio.seccion) {
            VStack(alignment: .leading, spacing: V4Espacio.s5) {
                cabecera(ciudades: ciudades, c, conLogo: false)
                saludo(ahora: ahora, c)
            }
            .padding(.horizontal, V4Espacio.margen)
            avisoDeSenal
            tarjetaPrincipal(ahora: ahora)
                .padding(.horizontal, V4Espacio.margen)
            if filtro.hayFiltros {
                categorias(c)
                resultados(base, ahora: ahora, c)
                    .padding(.horizontal, V4Espacio.margen)
            } else {
                let s: V4SeccionesInicio = V4InicioLogica.secciones(base, ahora: ahora)
                V4SeccionParaTi(eventos: base, ahora: ahora)
                franja(s, ahora: ahora, ancho: columna, visibles: 3)
                categorias(c)
                if !s.resto.isEmpty {
                    listaPlana(titulo: "Más eventos", eventos: s.resto, ahora: ahora)
                        .padding(.horizontal, V4Espacio.margen)
                }
            }
        }
        .frame(maxWidth: columna, alignment: .leading)
        .frame(maxWidth: .infinity, alignment: .center)
        .environment(\.medidasComprador, MedidasBT(ancho: columna, alto: medidas.alto, claseRegular: medidas.claseRegular))
        .environment(\.v4AltoExtraHeroe, V4DisposicionInicio.tableta.altoExtraDelHeroe)
        .environment(\.v4Tinte, V4Tinte(oscuro: c.oscuro))
    }

    // MARK: Dos paneles

    /// Tablet horizontal y teléfono acostado: el boleto a la izquierda y la cartelera a la derecha, cada panel con su propio desplazamiento.
    /// En el teléfono acostado no hay saludo (el alto no alcanza) y la ciudad y la lupa van sobre la cartelera.
    private func dosPaneles(acostado: Bool) -> some View {
        let c: V4Colores = piel.v4
        let ahora: Date = Date()
        let ciudades: [String] = CompradorLogica.ciudadesPresentes(eventos)
        let base: [EventoCatalogo] = CompradorLogica.filtrarInicio(eventos, filtro, ahora: ahora)
        let total: CGFloat = min(medidas.ancho, Adaptable.anchoContenido)
        let izquierdo: CGFloat = (total * (acostado ? 0.5 : 0.46)).rounded()
        let derecho: CGFloat = max(0, total - izquierdo)
        let disposicion: V4DisposicionInicio = .dosPaneles(acostado: acostado)
        let s: V4SeccionesInicio = V4InicioLogica.secciones(base, ahora: ahora)
        return HStack(alignment: .top, spacing: 0) {
            ScrollView {
                VStack(alignment: .leading, spacing: V4Espacio.s5) {
                    if !acostado {
                        cabecera(ciudades: ciudades, c, conLogo: false, conBuscar: false)
                        saludo(ahora: ahora, c)
                    }
                    avisoDeSenal
                    tarjetaPrincipal(ahora: ahora)
                }
                .padding(.horizontal, V4Espacio.margen)
                .padding(.vertical, V4Espacio.s2)
                .padding(.bottom, V4Espacio.s6)
            }
            .scrollIndicators(.hidden)
            .environment(\.medidasComprador, MedidasBT(ancho: izquierdo, alto: medidas.alto, claseRegular: medidas.claseRegular))
            .environment(\.v4AltoExtraHeroe, disposicion.altoExtraDelHeroe)
            .frame(width: izquierdo)
            ScrollView {
                VStack(alignment: .leading, spacing: V4Espacio.seccion) {
                    if acostado {
                        cabecera(ciudades: ciudades, c, conLogo: false)
                    }
                    if filtro.hayFiltros {
                        if !acostado {
                            HStack { Spacer(minLength: 0); botonBuscar }
                        }
                        resultados(base, ahora: ahora, c)
                    } else {
                        columnaDeLaCartelera(s, ahora: ahora, conBuscar: !acostado)
                        if !acostado {
                            categorias(c)
                                .padding(.horizontal, -V4Espacio.margen)
                        }
                    }
                }
                .padding(.horizontal, V4Espacio.margen)
                .padding(.vertical, V4Espacio.s2)
                .padding(.bottom, V4Espacio.s6)
            }
            .scrollIndicators(.hidden)
            .refreshable { await alRefrescar?() }
            // Teléfono acostado (maqueta 90): la lista se funde con el fondo en los últimos 84 pt, en vez de cortarse contra el borde.
            .mask {
                if acostado {
                    VStack(spacing: 0) {
                        Rectangle().fill(Color.black)
                        LinearGradient(colors: [Color.black, Color.black.opacity(0)], startPoint: .top, endPoint: .bottom)
                            .frame(height: 84)
                    }
                } else {
                    Rectangle().fill(Color.black)
                }
            }
            .frame(width: derecho)
        }
        .frame(width: total, alignment: .topLeading)
        .frame(maxWidth: .infinity, alignment: .center)
        .frame(height: medidas.alto, alignment: .top)
        .environment(\.v4Tinte, V4Tinte(oscuro: c.oscuro))
    }

    /// «Esta semana» (o «Próximos eventos») como una pila de tarjetas con cartel; con la lupa a la derecha del título en tablet.
    private func columnaDeLaCartelera(_ s: V4SeccionesInicio, ahora: Date, conBuscar: Bool) -> some View {
        let verTodo: (() -> Void)? = s.esSemana ? { withAnimation(V4Mov.suave) { filtro.estaSemana = true } } : nil
        return VStack(alignment: .leading, spacing: V4Espacio.tituloContenido) {
            HStack(alignment: .center, spacing: V4Espacio.s3) {
                V4TituloSeccion(
                    titulo: s.tituloFranja,
                    accionTitulo: s.esSemana ? "Ver todo" : nil,
                    accion: verTodo)
                if conBuscar { botonBuscar }
            }
            LazyVStack(spacing: V4Espacio.s3) {
                ForEach(s.franja + s.resto) { (evento: EventoCatalogo) in
                    V4Tarjeta(relleno: V4Espacio.s2, radio: V4Radio.xl) {
                        V4FilaEvento(evento: evento, ahora: ahora)
                            .padding(.horizontal, V4Espacio.s2)
                    }
                }
            }
        }
    }

    private var botonBuscar: some View {
        V4BotonRedondo(glifo: "magnifying-glass", etiqueta: "Buscar", lado: V4Espacio.toque) {
            nav.pestana = .buscar
        }
    }

    @ViewBuilder
    private var avisoDeSenal: some View {
        if let aviso {
            V4LineaSinSenal(texto: aviso)
                .padding(.horizontal, V4Espacio.margen)
        }
    }

    // MARK: Teléfono vertical

    /// Los destacados a sangre con tu boleto montado sobre el borde, «Esta semana» en carteles, las categorías y lo demás.
    private var telefono: some View {
        let c: V4Colores = piel.v4
        let ahora: Date = Date()
        let ciudades: [String] = CompradorLogica.ciudadesPresentes(eventos)
        let base: [EventoCatalogo] = CompradorLogica.filtrarInicio(eventos, filtro, ahora: ahora)
        let conBoleto: Set<String> = Set(
            V4InicioBoletoLogica.funciones(carteras: nav.carteras, ahora: ahora).map { (f: V4FuncionConBoleto) -> String in f.eventoId })
        let portada: [EventoCatalogo] = destacados(sin: conBoleto, ahora: ahora)
        return VStack(alignment: .leading, spacing: V4Espacio.seccion) {
            VStack(alignment: .leading, spacing: 0) {
                if portada.isEmpty {
                    cabecera(ciudades: ciudades, c, conBuscar: false)
                        .padding(.horizontal, V4Espacio.margen)
                        .padding(.bottom, conBoleto.isEmpty ? 0 : V4Espacio.s5)
                } else {
                    portadaDeDestacados(portada, ciudades: ciudades, hayBoleto: !conBoleto.isEmpty, ahora: ahora)
                }
                if !conBoleto.isEmpty {
                    V4ProximoBoleto(eventos: eventos)
                        .padding(.horizontal, V4Espacio.s4)
                        .padding(.top, portada.isEmpty ? 0 : -V4PortadaMedidas.montado)
                }
                creditoDeLaPortada(portada)
            }
            avisoDeSenal
            if filtro.hayFiltros {
                categorias(c)
                resultados(base, ahora: ahora, c)
                    .padding(.horizontal, V4Espacio.margen)
            } else {
                let s: V4SeccionesInicio = V4InicioLogica.secciones(base, ahora: ahora)
                V4SeccionParaTi(eventos: base, ahora: ahora)
                franjaDeCarteles(s)
                categorias(c)
                if !s.resto.isEmpty {
                    listaPlana(titulo: "Más eventos", eventos: s.resto, ahora: ahora)
                        .padding(.horizontal, V4Espacio.margen)
                }
            }
        }
        .environment(\.v4Tinte, V4Tinte(oscuro: c.oscuro))
    }

    /// Hasta cinco, de la ciudad elegida y sin repetir los eventos de los que ya tienes boleto (salvo que no haya otros).
    private func destacados(sin conBoleto: Set<String>, ahora: Date) -> [EventoCatalogo] {
        var soloCiudad: CompradorFiltroInicio = CompradorFiltroInicio()
        soloCiudad.ciudad = filtro.ciudad
        let enCiudad: [EventoCatalogo] = CompradorLogica.filtrarInicio(eventos, soloCiudad, ahora: ahora)
        let nuevos: [EventoCatalogo] = enCiudad.filter { (e: EventoCatalogo) -> Bool in !conBoleto.contains(e.id) }
        return CompradorLogica.elegirDestacados(nuevos.isEmpty ? enCiudad : nuevos)
    }

    private func portadaDeDestacados(_ lista: [EventoCatalogo], ciudades: [String], hayBoleto: Bool, ahora: Date) -> some View {
        let arriba: CGFloat = MainActor.assumeIsolated { AreaSegura.arriba }
        return V4PortadaDeInicio(
            destacados: lista, ancho: medidas.ancho,
            alto: V4PortadaMedidas.alto(contenido: medidas.alto, arriba: arriba, letraGrande: Adaptable.esLetraGrande(tamanoDeLetra)),
            arriba: arriba,
            ciudad: filtro.ciudad ?? ciudades.first ?? "Todas las ciudades", variasCiudades: ciudades.count > 1,
            hayBoleto: hayBoleto, ahora: ahora, pagina: $enPortada, elegirCiudad: elegirCiudad)
            // La foto sube hasta el borde de la pantalla: lo que mide la barra de estado más el aire que pone la página.
            .padding(.top, -(arriba + Esp.s))
    }

    /// El crédito de la foto que se ve (licencias que lo exigen). El renglón se aparta para que la pantalla no brinque al pasar de página.
    @ViewBuilder
    private func creditoDeLaPortada(_ lista: [EventoCatalogo]) -> some View {
        if lista.contains(where: { (e: EventoCatalogo) -> Bool in e.artwork?.creditoVisible != nil }) {
            let actual: EventoCatalogo? = lista.first(where: { (e: EventoCatalogo) -> Bool in e.id == enPortada }) ?? lista.first
            ZStack(alignment: .bottomTrailing) {
                Color.clear.frame(height: 26)
                if let actual { V4EventoCredito(evento: actual) }
            }
            .padding(.horizontal, V4Espacio.margen)
        }
    }

    /// «Esta semana»: carteles de 224 pt que se deslizan de lado, con su fecha, su corazón y el texto debajo.
    @ViewBuilder
    private func franjaDeCarteles(_ s: V4SeccionesInicio) -> some View {
        if !s.franja.isEmpty {
            let verTodo: (() -> Void)? = s.esSemana ? { withAnimation(V4Mov.suave) { filtro.estaSemana = true } } : nil
            VStack(alignment: .leading, spacing: V4Espacio.tituloContenido) {
                V4TituloSeccion(titulo: s.tituloFranja, accionTitulo: s.esSemana ? "Ver todo" : nil, accion: verTodo)
                    .padding(.horizontal, V4Espacio.margen)
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(alignment: .top, spacing: 14) {
                        ForEach(s.franja) { (evento: EventoCatalogo) in
                            V4TarjetaDeCartel(evento: evento, ancho: 224, alto: 296)
                                .frame(width: 224)
                        }
                    }
                    .scrollTargetLayout()
                }
                .contentMargins(.horizontal, V4Espacio.margen, for: .scrollContent)
                .scrollTargetBehavior(.viewAligned)
            }
        }
    }

    // MARK: Cabecera

    private func cabecera(ciudades: [String], _ c: V4Colores, conLogo: Bool = true, conBuscar: Bool = true) -> some View {
        let ciudad: String = filtro.ciudad ?? ciudades.first ?? "Todas las ciudades"
        let varias: Bool = ciudades.count > 1
        return HStack(spacing: V4Espacio.s3) {
            if conLogo {
                LogoMarca(lado: 44)
                    .shadow(color: Color.black.opacity(0.18), radius: 6, x: 0, y: 4)
            }
            Button {
                if varias { elegirCiudad() }
            } label: {
                HStack(spacing: V4Espacio.s2) {
                    V4Glifo("map-pin", .relleno, tam: 18)
                        .foregroundStyle(c.goldText)
                    Text(ciudad)
                        .font(V4Rol.fuerte.font)
                        .foregroundStyle(c.tx)
                        .lineLimit(1)
                    if varias {
                        V4Glifo("caret-down", .negrita, tam: 14)
                            .foregroundStyle(c.tx2)
                    }
                }
                .padding(.horizontal, V4Espacio.s4)
                .frame(minHeight: V4Espacio.toque)
                .background {
                    Capsule(style: .continuous).fill(c.card).v4Sombra(1, radio: 24, c)
                }
                .contentShape(Capsule(style: .continuous))
            }
            .buttonStyle(V4EstiloPulsado(hundimiento: 0.97))
            .accessibilityLabel("Ciudad: \(ciudad)")
            .accessibilityHint(varias ? "Cambia la ciudad" : "")
            Spacer(minLength: 0)
            if conBuscar { botonBuscar }
        }
    }

    private func saludo(ahora: Date, _ c: V4Colores) -> some View {
        VStack(alignment: .leading, spacing: V4Espacio.s1) {
            Text(CompradorLogica.saludo(sesion.usuario?.nombreCompleto))
                .v4(.titulo)
                .foregroundStyle(c.tx)
                .lineLimit(2)
                .minimumScaleFactor(0.7)
                .accessibilityAddTraits(.isHeader)
            Text(V4InicioLogica.fechaDeHoy(ahora))
                .font(V4Rol.cuerpo.font)
                .foregroundStyle(c.tx3)
        }
    }

    // MARK: Evento principal

    @ViewBuilder
    private func tarjetaPrincipal(ahora: Date) -> some View {
        let conBoleto: [V4FuncionConBoleto] = V4InicioBoletoLogica.funciones(carteras: nav.carteras, ahora: ahora)
        if !conBoleto.isEmpty {
            // Con boleto próximo: la tarjeta con foto, cuenta regresiva y «Abrir QR», y los accesos. El «Destacado» baja debajo.
            V4InicioBoleto(carteras: nav.carteras, eventos: eventos)
            if !filtro.hayFiltros, let destacado = V4InicioBoletoLogica.destacadoSinBoleto(eventos, funciones: conBoleto) {
                VStack(alignment: .leading, spacing: V4Espacio.tituloContenido) {
                    V4TituloSeccion(titulo: "Destacado")
                    V4ListaDeEventos(eventos: [destacado], ahora: ahora)
                }
            }
        } else if !filtro.hayFiltros, let destacado = InicioMaquetaLogica.principal(eventos) {
            let tinte: V4Tinte = V4Tinte(evento: destacado, oscuro: piel.v4.oscuro)
            V4TarjetaDeEvento(
                sobretitulo: "Destacado",
                titulo: destacado.title,
                fecha: V4InicioLogica.fechaDelEvento(destacado.startsAt, zonaId: destacado.timezone),
                recinto: CompradorLogica.recintoCorto(destacado.venueName),
                fuente: V4Imagen.fuente(destacado, variante: "poster", ancho: 112, escala: escala),
                glifo: V4Imagen.glifo(destacado),
                tinte: tinte, dias: nil, hora: "",
                pieTitulo: CarteleraLogica.estaAgotado(destacado) ? "Agotado" : (destacado.minPriceAllIn > 0 ? "desde " + PrecioFicha.texto(destacado.minPriceAllIn) : "Boletos disponibles"),
                pieDetalle: InicioMaquetaLogica.avisoDeVenta(destacado, ahora: ahora) ?? "",
                accionTitulo: "Ver evento", slug: destacado.slug, botonAbreEvento: destacado.slug,
                accion: {})
        }
    }

    // MARK: Categorías

    @ViewBuilder
    private func categorias(_ c: V4Colores) -> some View {
        let items: [V4CategoriaItem] = V4InicioLogica.categorias(eventos)
        if !items.isEmpty {
            VStack(alignment: .leading, spacing: V4Espacio.tituloContenido) {
                V4TituloSeccion(titulo: "Categorías")
                    .padding(.horizontal, V4Espacio.margen)
                V4Categorias(items: items, elegida: filtro.categoria) { (clave: String) in
                    withAnimation(V4Mov.suave) {
                        filtro.categoria = filtro.categoria == clave ? nil : clave
                    }
                }
            }
        }
    }

    // MARK: Franja y lista

    @ViewBuilder
    private func franja(_ s: V4SeccionesInicio, ahora: Date, ancho columna: CGFloat, visibles: Int? = nil) -> some View {
        if !s.franja.isEmpty {
            let util: CGFloat = columna - 2 * V4Espacio.margen
            let ancho: CGFloat = visibles.map { (n: Int) -> CGFloat in
                ((util - CGFloat(n - 1) * V4Espacio.s3) / CGFloat(n)).rounded(.down)
            } ?? min(280, (util * 0.72).rounded())
            let verTodo: (() -> Void)? = s.esSemana ? { withAnimation(V4Mov.suave) { filtro.estaSemana = true } } : nil
            VStack(alignment: .leading, spacing: V4Espacio.tituloContenido) {
                V4TituloSeccion(
                    titulo: s.tituloFranja,
                    accionTitulo: s.esSemana ? "Ver todo" : nil,
                    accion: verTodo)
                    .padding(.horizontal, V4Espacio.margen)
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(alignment: .top, spacing: V4Espacio.s3) {
                        ForEach(s.franja) { (evento: EventoCatalogo) in
                            V4TarjetaCartel(evento: evento, ancho: ancho, ahora: ahora)
                        }
                    }
                    .padding(.vertical, V4Espacio.s4)
                    .scrollTargetLayout()
                }
                .contentMargins(.horizontal, V4Espacio.margen, for: .scrollContent)
                .scrollTargetBehavior(.viewAligned)
                .padding(.vertical, -V4Espacio.s4)
            }
        }
    }

    private func listaPlana(titulo: String, eventos: [EventoCatalogo], ahora: Date) -> some View {
        VStack(alignment: .leading, spacing: V4Espacio.tituloContenido) {
            V4TituloSeccion(titulo: titulo)
            V4ListaDeEventos(eventos: eventos, ahora: ahora)
        }
    }

    // MARK: Con filtros

    @ViewBuilder
    private func resultados(_ lista: [EventoCatalogo], ahora: Date, _ c: V4Colores) -> some View {
        VStack(alignment: .leading, spacing: V4Espacio.tituloContenido) {
            V4TituloSeccion(titulo: CompradorLogica.tituloLista(filtro))
            filtrosActivos(c)
            if lista.isEmpty {
                V4EstadoPantalla(
                    clave: "buscar", glifo: "magnifying-glass", color: V4Modulos.azul,
                    titulo: "No hay eventos con esos filtros",
                    detalle: "Prueba con otra ciudad o categoría.",
                    accionTitulo: "Quitar filtros",
                    accion: { withAnimation(V4Mov.suave) { filtro = CompradorFiltroInicio() } }
                )
            } else {
                V4ListaDeEventos(eventos: lista, ahora: ahora)
            }
        }
    }

    private func filtrosActivos(_ c: V4Colores) -> some View {
        HStack(spacing: V4Espacio.s2) {
            if let ciudad = filtro.ciudad {
                quitar(ciudad, c) { filtro.ciudad = nil }
            }
            if let categoria = filtro.categoria {
                quitar(CategoriaEvento.nombre(categoria), c) { filtro.categoria = nil }
            }
            if filtro.estaSemana {
                quitar("Esta semana", c) { filtro.estaSemana = false }
            }
            Spacer(minLength: 0)
        }
    }

    private func quitar(_ texto: String, _ c: V4Colores, _ accion: @escaping () -> Void) -> some View {
        Button {
            Haptica.toque(.light)
            withAnimation(V4Mov.suave) { accion() }
        } label: {
            HStack(spacing: V4Espacio.s1) {
                Text(texto)
                    .font(V4Rol.etiqueta.font)
                    .lineLimit(1)
                V4Glifo("x", .negrita, tam: 12)
            }
            .foregroundStyle(c.onInk)
            .padding(.horizontal, V4Espacio.s3)
            .frame(minHeight: 32)
            .background(Capsule(style: .continuous).fill(c.ink))
            .frame(minHeight: V4Espacio.toqueMinimo)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Quitar filtro \(texto)")
    }
}

/// La lista de eventos en una sola tarjeta, con filetes entre filas.
struct V4ListaDeEventos: View {
    @Environment(\.piel) private var piel
    let eventos: [EventoCatalogo]
    let ahora: Date

    var body: some View {
        let c: V4Colores = piel.v4
        V4Tarjeta(relleno: V4Espacio.s4) {
            LazyVStack(spacing: 0) {
                ForEach(Array(eventos.enumerated()), id: \.element.id) { (item: (offset: Int, element: EventoCatalogo)) in
                    V4FilaEvento(evento: item.element, ahora: ahora)
                    if item.offset < eventos.count - 1 {
                        Rectangle().fill(c.line).frame(height: 1)
                    }
                }
            }
        }
    }
}

/// Estado vacío del sistema v4: un círculo con glifo, el título, el detalle y, si hace falta, un botón.
struct V4Vacio: View {
    @Environment(\.piel) private var piel
    let glifo: String
    let titulo: String
    var detalle: String? = nil
    var accionTitulo: String? = nil
    var accion: (() -> Void)? = nil

    var body: some View {
        let c: V4Colores = piel.v4
        V4Tarjeta(relleno: V4Espacio.s6) {
            VStack(spacing: V4Espacio.s3) {
                V4Glifo(glifo, .regular, tam: 28)
                    .foregroundStyle(c.tx2)
                    .frame(width: 64, height: 64)
                    .background(Circle().fill(c.bg2))
                Text(titulo)
                    .font(V4Rol.fuerte.font)
                    .foregroundStyle(c.tx)
                    .multilineTextAlignment(.center)
                if let detalle {
                    Text(detalle)
                        .font(V4Rol.cuerpo.font)
                        .foregroundStyle(c.tx2)
                        .multilineTextAlignment(.center)
                }
                if let accionTitulo, let accion {
                    V4Boton(titulo: accionTitulo, estilo: .tonal, alto: V4Espacio.toque, ancho: false, accion: accion)
                        .padding(.top, V4Espacio.s1)
                }
            }
            .frame(maxWidth: .infinity)
        }
    }
}
