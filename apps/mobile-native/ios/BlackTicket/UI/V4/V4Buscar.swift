import SwiftUI

// Buscar (iPhone v4, maquetas 10 y 11): el título, el campo, lo que se ofrece en reposo (recientes, populares, categorías, frases de
// prueba), la fila de filtros con chips que se quitan y la lista de resultados como tarjetas con el cartel. Solo la presentación: la
// búsqueda (inteligente con su caída a la normal), las sugerencias, los filtros y los recientes los sigue decidiendo `BuscarView`.

// MARK: Campo

/// El campo de búsqueda: pastilla blanca (tarjeta) de 52 pt, lupa, el texto, la equis que borra y, con el teclado, «Cancelar» como palabra.
/// Mismos identificadores y nombres accesibles que el campo de siempre (`buscar-campo`, `buscar-borrar`, `buscar-cancelar`).
struct V4BuscarCampo: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoLetra

    @Binding var texto: String
    var enfocado: FocusState<Bool>.Binding
    /// La tecla «Buscar» del teclado.
    let alEnviar: () -> Void

    private var letraGrande: Bool { Adaptable.esLetraGrande(tamanoLetra) }

    var body: some View {
        let cancelarVisible: Bool = BuscarCampoLogica.muestraCancelar(enfocado: enfocado.wrappedValue)
        Group {
            if BuscarCampoLogica.cancelarDebajo(letraGrande: letraGrande) {
                VStack(alignment: .trailing, spacing: 0) {
                    campo
                    if cancelarVisible { cancelar }
                }
            } else {
                HStack(spacing: V4Espacio.s3) {
                    campo
                    if cancelarVisible { cancelar }
                }
            }
        }
        .animation(.easeOut(duration: 0.15), value: enfocado.wrappedValue)
    }

    private var campo: some View {
        let c: V4Colores = piel.v4
        let forma: Capsule = Capsule(style: .continuous)
        return HStack(spacing: V4Espacio.s3) {
            V4Glifo("magnifying-glass", .regular, tam: 22)
                .foregroundStyle(c.tx2)
                .accessibilityHidden(true)
            TextField(
                "",
                text: $texto,
                prompt: Text(BuscarCampoLogica.prompt(letraGrande: letraGrande)).foregroundStyle(c.tx3)
            )
            .focused(enfocado)
            .font(V4Rol.cuerpo.font)
            .foregroundStyle(c.tx)
            .textInputAutocapitalization(.never)
            .submitLabel(.search)
            .onSubmit { alEnviar() }
            .accessibilityLabel("Buscar eventos, artistas o frases")
            .accessibilityIdentifier("buscar-campo")
            if BuscarCampoLogica.muestraBorrar(texto: texto) {
                borrar
            }
        }
        .padding(.leading, V4Espacio.s5)
        .padding(.trailing, texto.isEmpty ? V4Espacio.s5 : V4Espacio.s1)
        .frame(minHeight: 52)
        .background(forma.fill(c.card).v4Sombra(1, radio: 24, c))
        .overlay(forma.strokeBorder(enfocado.wrappedValue ? c.goldText : (c.oscuro ? c.line : Color.clear), lineWidth: enfocado.wrappedValue ? 1.5 : 1))
        .contentShape(Rectangle())
        .onTapGesture { enfocado.wrappedValue = true }
    }

    /// La única equis: borra lo escrito y deja el teclado listo para escribir otra cosa.
    private var borrar: some View {
        let c: V4Colores = piel.v4
        return Button {
            texto = ""
            enfocado.wrappedValue = true
        } label: {
            V4Glifo("x", .negrita, tam: 12)
                .foregroundStyle(c.card)
                .frame(width: 24, height: 24)
                .background(Circle().fill(c.tx2))
                .frame(width: V4Espacio.toque, height: V4Espacio.toque)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Borrar texto")
        .accessibilityIdentifier("buscar-borrar")
    }

    /// Palabra, no equis: vacía el campo y cierra el teclado.
    private var cancelar: some View {
        let c: V4Colores = piel.v4
        return Button {
            texto = ""
            enfocado.wrappedValue = false
        } label: {
            Text("Cancelar")
                .font(V4Rol.cuerpo.font)
                .foregroundStyle(c.info)
                .lineLimit(1)
                .fixedSize(horizontal: true, vertical: false)
                .frame(minHeight: V4Espacio.toque)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("buscar-cancelar")
    }
}

// MARK: Reposo

/// Una lista de frases que se tocan para buscar: lo reciente (reloj y flecha que la sube al campo) o los ejemplos (destello champaña).
struct V4FrasesBuscar: View {
    enum Tipo { case recientes, ejemplos }

    @Environment(\.piel) private var piel
    let frases: [String]
    let tipo: Tipo
    let accion: (String) -> Void

    var body: some View {
        let c: V4Colores = piel.v4
        VStack(spacing: 0) {
            ForEach(frases.indices, id: \.self) { (indice: Int) in
                let frase: String = frases[indice]
                Button {
                    Haptica.toque(.light)
                    accion(frase)
                } label: {
                    HStack(spacing: V4Espacio.s4) {
                        switch tipo {
                        case .recientes:
                            V4Glifo("clock-counter-clockwise", .regular, tam: 24)
                                .foregroundStyle(c.tx3)
                        case .ejemplos:
                            V4Glifo("sparkle", .relleno, tam: 24)
                                .foregroundStyle(c.goldText)
                        }
                        Text(frase)
                            .font(V4Rol.cuerpo.font)
                            .foregroundStyle(c.tx)
                            .multilineTextAlignment(.leading)
                            .fixedSize(horizontal: false, vertical: true)
                            .frame(maxWidth: .infinity, alignment: .leading)
                        if tipo == .recientes {
                            V4Glifo("arrow-up-left", .regular, tam: 20)
                                .foregroundStyle(c.tx3)
                        }
                    }
                    .padding(.vertical, V4Espacio.s3)
                    .frame(maxWidth: .infinity, minHeight: 52, alignment: .leading)
                    .contentShape(Rectangle())
                }
                .buttonStyle(V4EstiloPulsado(hundimiento: 0.985))
                .accessibilityLabel(frase)
                .accessibilityHint("Busca esta frase")
                if indice < frases.count - 1 {
                    Rectangle().fill(c.line).frame(height: 1).padding(.leading, 24 + V4Espacio.s4)
                }
            }
        }
    }
}

/// Una búsqueda popular: pastilla blanca con la llama coral.
struct V4ChipPopular: View {
    @Environment(\.piel) private var piel
    let texto: String
    let accion: () -> Void

    var body: some View {
        let c: V4Colores = piel.v4
        Button {
            Haptica.toque(.light)
            accion()
        } label: {
            HStack(spacing: V4Espacio.s2) {
                V4Glifo("fire", .relleno, tam: 18)
                    .foregroundStyle(V4Modulos.coral)
                Text(texto)
                    .font(V4Rol.fuerte.font)
                    .foregroundStyle(c.tx)
                    .lineLimit(1)
            }
            .padding(.horizontal, V4Espacio.s5)
            .frame(minHeight: V4Espacio.toque)
            .background(Capsule(style: .continuous).fill(c.card).v4Sombra(1, radio: 12, c))
            .overlay { if c.oscuro { Capsule(style: .continuous).strokeBorder(c.line, lineWidth: 1) } }
            .contentShape(Capsule(style: .continuous))
        }
        .buttonStyle(V4EstiloPulsado(hundimiento: 0.96))
        .accessibilityLabel(texto)
        .accessibilityHint("Busca \(texto)")
    }
}

/// «Busca por categoría»: una fila de tiles de color que se desliza de lado; la elegida lleva un filo de tinta.
struct V4CategoriasBuscar: View {
    @Environment(\.piel) private var piel
    let items: [V4CategoriaItem]
    @Binding var seleccion: String?

    var body: some View {
        let c: V4Colores = piel.v4
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(alignment: .top, spacing: V4Espacio.s4) {
                ForEach(items) { (item: V4CategoriaItem) in
                    let activa: Bool = seleccion == item.clave
                    Button {
                        Haptica.toque(.light)
                        seleccion = item.clave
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
                        }
                        .frame(minWidth: 66)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(V4EstiloPulsado(hundimiento: 0.95))
                    .accessibilityLabel(item.modulo.nombre)
                    .accessibilityAddTraits(activa ? AccessibilityTraits([.isButton, .isSelected]) : AccessibilityTraits.isButton)
                    .accessibilityIdentifier("buscar.categoria." + item.clave)
                }
            }
            .padding(.vertical, V4Espacio.s2)
        }
        .contentMargins(.horizontal, V4Espacio.margen, for: .scrollContent)
    }
}

// MARK: Filtros

/// Un filtro puesto o algo que la búsqueda entendió: chip champaña que se quita con un toque (la × va en el chip).
struct V4ChipQuitable: View {
    @Environment(\.piel) private var piel
    let texto: String
    var etiquetaAccesible: String? = nil
    var pistaAccesible: String? = nil
    let accion: () -> Void

    var body: some View {
        let c: V4Colores = piel.v4
        Button {
            Haptica.toque(.light)
            accion()
        } label: {
            HStack(spacing: V4Espacio.s2) {
                Text(texto)
                    .font(V4Rol.cuerpo.font)
                    .lineLimit(1)
                V4Glifo("x", .regular, tam: 14)
                    .accessibilityHidden(true)
            }
            .foregroundStyle(c.goldText)
            .padding(.horizontal, V4Espacio.s4)
            .frame(minHeight: V4Espacio.toque)
            .background(Capsule(style: .continuous).fill(c.oscuro ? V4Oro.c300.opacity(0.16) : V4Oro.c100))
            .contentShape(Capsule(style: .continuous))
        }
        .buttonStyle(V4EstiloPulsado(hundimiento: 0.96))
        .accessibilityLabel(etiquetaAccesible ?? "Quitar \(texto)")
        .accessibilityHint(pistaAccesible ?? "Quita este filtro")
    }
}

/// «Filtros · N» (tinta) y, a su lado, los filtros puestos y lo que la búsqueda entendió, cada uno con su × (se quitan con un toque).
/// Se desliza de lado cuando no caben. Lo entendido va en un grupo llamado «Lo que entendí» para VoiceOver.
struct V4BarraDeFiltros: View {
    @Environment(\.piel) private var piel
    let cantidad: Int
    let puestos: [V4FiltroPuesto]
    let entendidos: [V4FiltroPuesto]
    let alAbrir: () -> Void
    let alQuitarTodo: (() -> Void)?

    var body: some View {
        let c: V4Colores = piel.v4
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: V4Espacio.s2) {
                Button {
                    Haptica.toque(.light)
                    alAbrir()
                } label: {
                    HStack(spacing: V4Espacio.s2) {
                        V4Glifo("sliders-horizontal", .relleno, tam: 20)
                        Text(cantidad > 0 ? "Filtros · \(cantidad)" : "Filtros")
                            .font(V4Rol.fuerte.font)
                            .lineLimit(1)
                    }
                    .foregroundStyle(c.onInk)
                    .padding(.horizontal, V4Espacio.s5)
                    .frame(minHeight: V4Espacio.toque)
                    .background(Capsule(style: .continuous).fill(c.ink))
                    .contentShape(Capsule(style: .continuous))
                }
                .buttonStyle(V4EstiloPulsado(hundimiento: 0.96))
                .accessibilityLabel(cantidad > 0 ? "Filtros, \(cantidad) puestos" : "Filtros")
                .accessibilityIdentifier("buscar.filtros")
                ForEach(puestos) { (chip: V4FiltroPuesto) in
                    V4ChipQuitable(
                        texto: chip.texto, etiquetaAccesible: chip.etiquetaAccesible, pistaAccesible: chip.pistaAccesible, accion: chip.quitar)
                }
                if !entendidos.isEmpty {
                    HStack(spacing: V4Espacio.s2) {
                        ForEach(entendidos) { (chip: V4FiltroPuesto) in
                            V4ChipQuitable(
                                texto: chip.texto, etiquetaAccesible: chip.etiquetaAccesible, pistaAccesible: chip.pistaAccesible,
                                accion: chip.quitar)
                        }
                    }
                    .accessibilityElement(children: .contain)
                    .accessibilityLabel("Lo que entendí")
                }
                if let alQuitarTodo, puestos.count > 1 {
                    Button {
                        Haptica.toque(.light)
                        alQuitarTodo()
                    } label: {
                        Text("Quitar todo")
                            .font(V4Rol.etiqueta.font)
                            .foregroundStyle(c.info)
                            .padding(.horizontal, V4Espacio.s2)
                            .frame(minHeight: V4Espacio.toque)
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Quitar todos los filtros")
                }
            }
            .padding(.vertical, 2)
        }
        .contentMargins(.horizontal, V4Espacio.margen, for: .scrollContent)
    }
}

/// Un chip de la barra: lo que dice, cómo lo lee VoiceOver y cómo se quita.
struct V4FiltroPuesto: Identifiable {
    let id: String
    let texto: String
    var etiquetaAccesible: String? = nil
    var pistaAccesible: String? = nil
    let quitar: () -> Void
}

// MARK: Resultados

/// Un resultado: cartel a 3:4, la categoría con el color del evento, el título, cuándo, dónde y «desde» el precio final. Agotado atenúa
/// solo el cartel. El corazón queda FUERA del enlace: tocarlo no abre el evento.
struct V4TarjetaResultado: View {
    @Environment(\.piel) private var piel
    @Environment(\.displayScale) private var escala
    let evento: EventoCatalogo

    var body: some View {
        let c: V4Colores = piel.v4
        let tinte: V4Tinte = V4Tinte(evento: evento, oscuro: c.oscuro)
        let agotado: Bool = CarteleraLogica.estaAgotado(evento)
        let forma: RoundedRectangle = RoundedRectangle(cornerRadius: V4Radio.lg, style: .continuous)
        ZStack(alignment: .bottomTrailing) {
            NavigationLink(value: CarteleraDestino.evento(evento.slug)) {
                HStack(alignment: .top, spacing: V4Espacio.s4) {
                    V4Arte(V4Imagen.fuente(evento, variante: "poster", ancho: 88, escala: escala), glifo: V4Imagen.glifo(evento))
                        .frame(width: 88, height: 118)
                        .clipShape(RoundedRectangle(cornerRadius: V4Radio.md, style: .continuous))
                        .saturation(agotado ? 0.4 : 1)
                    VStack(alignment: .leading, spacing: 2) {
                        V4Chip(
                            texto: CategoriaEvento.nombre(evento.category),
                            glifo: V4Modulo.glifoDeCategoria(evento.category), tono: .evento)
                        Text(evento.title)
                            .font(V4Rol.seccion.font)
                            .foregroundStyle(c.tx)
                            .lineLimit(2)
                            .multilineTextAlignment(.leading)
                            .padding(.top, V4Espacio.s1)
                        Text(CompradorLogica.diaYHora(evento.startsAt, zona: Formato.zonaDelEvento(evento.timezone)))
                            .font(V4Rol.fuerte.font)
                            .foregroundStyle(c.tx)
                            .lineLimit(1)
                        Text(CarteleraFechas.fechas(evento) ?? CompradorLogica.recintoCorto(evento.venueName) ?? "")
                            .font(V4Rol.cuerpo.font)
                            .foregroundStyle(c.tx3)
                            .lineLimit(2)
                        precio(agotado: agotado, c)
                            .padding(.top, V4Espacio.s1)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
                .padding(V4Espacio.s3)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background {
                    forma.fill(c.card)
                        .shadow(color: tinte.evGlow.opacity(c.oscuro ? 0.35 : 0.5), radius: 18, x: 0, y: 10)
                        .shadow(color: V4Sombra.tinta(c.oscuro ? 0 : 0.06), radius: 2, x: 0, y: 1)
                }
                .overlay { if c.oscuro { forma.strokeBorder(c.line, lineWidth: 1) } }
                .contentShape(forma)
            }
            .buttonStyle(V4EstiloPulsado(hundimiento: 0.985))
            .accessibilityHint("Abre el evento")
            V4Corazon(eventId: evento.id, titulo: evento.title)
                .padding(.trailing, V4Espacio.s1)
                .padding(.bottom, V4Espacio.s1)
        }
        .environment(\.v4Tinte, tinte)
    }

    @ViewBuilder
    private func precio(agotado: Bool, _ c: V4Colores) -> some View {
        if agotado {
            V4Chip(texto: "Agotado", tono: .neutro)
        } else if evento.minPriceAllIn > 0 {
            HStack(alignment: .firstTextBaseline, spacing: V4Espacio.s1) {
                Text("desde")
                    .font(V4Rol.cuerpo.font)
                    .foregroundStyle(c.tx3)
                Text(PrecioFicha.texto(evento.minPriceAllIn))
                    .v4(.cifraM)
                    .foregroundStyle(c.tx)
                    .lineLimit(1)
                    .minimumScaleFactor(0.7)
            }
        }
    }
}

/// La lista de resultados: los eventos con boletos primero y los agotados al final.
struct V4ListaDeResultados: View {
    let eventos: [EventoCatalogo]

    var body: some View {
        LazyVStack(spacing: V4Espacio.s3) {
            ForEach(CompradorLogica.agotadosAlFinal(eventos)) { (evento: EventoCatalogo) in
                V4TarjetaResultado(evento: evento)
            }
        }
    }
}

// MARK: Sugerencias mientras se escribe

/// Lo que sale mientras se escribe y todavía no se manda: «Buscar «…»» (entiende frases) y, debajo, artistas, eventos, recintos y ciudades.
struct V4BuscarSugerencias: View {
    @Environment(\.piel) private var piel

    let escrito: String
    let sugerencias: SugerenciasBusqueda
    let cargando: Bool
    let alBuscar: () -> Void
    let alAbrirArtista: (SugerenciaArtista) -> Void
    let alAbrirEvento: (SugerenciaEvento) -> Void
    let alElegirRecinto: (SugerenciaRecinto) -> Void
    let alElegirCiudad: (SugerenciaCiudad) -> Void

    private var hayEscrito: Bool { BuscarInteligenteLogica.frasePermitida(escrito) != nil }

    var body: some View {
        let c: V4Colores = piel.v4
        VStack(alignment: .leading, spacing: V4Espacio.seccion) {
            V4Tarjeta(relleno: V4Espacio.s2) {
                fila(
                    glifo: "sparkle", color: c.goldText,
                    titulo: BuscarInteligenteLogica.textoDeBuscar(escrito),
                    subtitulo: "Entiende fecha, ciudad, precio y género", accion: alBuscar)
            }
            if hayEscrito {
                if cargando && sugerencias.estaVacia {
                    EsqueletoLista(filas: 2, alto: 64)
                } else if sugerencias.estaVacia {
                    Text("Sin coincidencias exactas. Toca «Buscar» y la búsqueda entiende tu frase.")
                        .font(V4Rol.cuerpo.font)
                        .foregroundStyle(c.tx2)
                        .fixedSize(horizontal: false, vertical: true)
                } else {
                    grupos(c)
                }
            }
        }
    }

    @ViewBuilder
    private func grupos(_ c: V4Colores) -> some View {
        if !sugerencias.artistas.isEmpty {
            grupo("Artistas") {
                ForEach(sugerencias.artistas) { (a: SugerenciaArtista) in
                    fila(glifo: "microphone-stage", color: c.tx2, titulo: a.name, subtitulo: a.genre.map { (g: String) -> String in g.capitalized }) {
                        alAbrirArtista(a)
                    }
                }
            }
        }
        if !sugerencias.eventos.isEmpty {
            grupo("Eventos") {
                ForEach(sugerencias.eventos) { (e: SugerenciaEvento) in
                    fila(glifo: "ticket", color: c.tx2, titulo: e.title, subtitulo: BuscarSugerenciasPanel.subtituloDeEvento(e)) {
                        alAbrirEvento(e)
                    }
                }
            }
        }
        if !sugerencias.recintos.isEmpty {
            grupo("Recintos") {
                ForEach(sugerencias.recintos) { (r: SugerenciaRecinto) in
                    fila(glifo: "storefront", color: c.tx2, titulo: r.title, subtitulo: r.subtitle) { alElegirRecinto(r) }
                }
            }
        }
        if !sugerencias.ciudades.isEmpty {
            grupo("Ciudades") {
                ForEach(sugerencias.ciudades) { (ciudad: SugerenciaCiudad) in
                    fila(glifo: "map-pin", color: c.tx2, titulo: ciudad.title, subtitulo: "Ver los eventos de esta ciudad") {
                        alElegirCiudad(ciudad)
                    }
                }
            }
        }
    }

    private func grupo<Contenido: View>(_ titulo: String, @ViewBuilder _ contenido: () -> Contenido) -> some View {
        // Se arma aquí, fuera del cierre de `V4Tarjeta` (que escapa): el parámetro no puede entrar en él.
        let cuerpo: Contenido = contenido()
        return VStack(alignment: .leading, spacing: V4Espacio.tituloContenido) {
            V4TituloSeccion(titulo: titulo)
            V4Tarjeta(relleno: V4Espacio.s2) {
                VStack(spacing: 0) { cuerpo }
            }
        }
    }

    private func fila(glifo: String, color: Color, titulo: String, subtitulo: String?, accion: @escaping () -> Void) -> some View {
        let c: V4Colores = piel.v4
        return Button {
            Haptica.toque(.light)
            accion()
        } label: {
            HStack(spacing: V4Espacio.s3) {
                V4Glifo(glifo, .relleno, tam: 22)
                    .foregroundStyle(color)
                    .frame(width: 40, height: 40)
                    .background(Circle().fill(c.bg2))
                VStack(alignment: .leading, spacing: 2) {
                    Text(titulo)
                        .font(V4Rol.fuerte.font)
                        .foregroundStyle(c.tx)
                        .multilineTextAlignment(.leading)
                        .lineLimit(2)
                    if let subtitulo, !subtitulo.isEmpty {
                        Text(subtitulo)
                            .font(V4Rol.meta.font)
                            .foregroundStyle(c.tx3)
                            .multilineTextAlignment(.leading)
                            .lineLimit(2)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .padding(.horizontal, V4Espacio.s2)
            .padding(.vertical, V4Espacio.s2)
            .frame(maxWidth: .infinity, minHeight: 56, alignment: .leading)
            .contentShape(Rectangle())
        }
        .buttonStyle(V4EstiloPulsado(hundimiento: 0.985))
        .accessibilityElement(children: .combine)
    }
}
