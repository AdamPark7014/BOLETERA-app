import Observation
import SwiftUI

// La página de un recinto para el comprador: foto, próximos eventos, cómo llegar, taquilla y el recinto en 3D, sin salir de la app.
// `GET discovery/venues/{slug}` (público). Port de Android: `V4Recinto.kt`.

@MainActor
@Observable
final class RecintoModelo {
    static let noEncontrado = "No encontramos este recinto. Puede que ya no esté en la cartelera."

    private(set) var estado: EstadoCarga<RecintoPublico> = .inicial
    /// El recinto no existe: no tiene caso ofrecer «Reintentar».
    private(set) var noExiste = false
    @ObservationIgnored private var cargando = false

    func cargarSiHaceFalta(slug: String, api: ApiComprador) async {
        if estado.valor == nil { await cargar(slug: slug, api: api) }
    }

    func cargar(slug: String, api: ApiComprador) async {
        if cargando { return }
        cargando = true
        defer { cargando = false }
        if estado.valor == nil { estado = .cargando }
        noExiste = false
        do {
            if let recinto = try await api.recinto(slug: slug) {
                estado = .listo(recinto)
            } else {
                noExiste = true
                estado = .fallo(mensaje: Self.noEncontrado, sinSenal: false)
            }
        } catch {
            if esCancelacion(error) { return }
            // Con datos en pantalla, un refresco fallido no los borra.
            if estado.valor != nil { return }
            if let fallo = error as? ApiError, fallo.codigo == 404 {
                noExiste = true
                estado = .fallo(mensaje: Self.noEncontrado, sinSenal: false)
            } else {
                estado = .desde(error)
            }
        }
    }
}

@MainActor
struct RecintoView: View {
    @Environment(SessionStore.self) private var sesion
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar
    @State private var modelo = RecintoModelo()
    @State private var plano = PlanoRecintoModelo()
    /// La foto ya salió de la pantalla: los botones van sobre la franja clara.
    @State private var plegada = false
    @State private var ver3D = false
    let slug: String

    var body: some View {
        let c: V4Colores = piel.v4
        GeometryReader { (geo: GeometryProxy) in
            let acostada: Bool = geo.size.width > geo.size.height && geo.size.width >= 640
            contenido(geo, acostada: acostada)
                .overlay(alignment: .top) { barra(superior: geo.safeAreaInsets.top, solida: acostada || plegada, c) }
        }
        .background(c.bg.ignoresSafeArea())
        .background { HabilitarGestoDeVolver() }
        .toolbar(.hidden, for: .navigationBar)
        .ocultaBarraInferior()
        .task { await modelo.cargarSiHaceFalta(slug: slug, api: sesion.comprador) }
        .fullScreenCover(isPresented: $ver3D) {
            if let r = modelo.estado.valor, r.tiene3D {
                EventoMapa3DHoja(
                    eventId: r.eventoDel3D, planoId: r.planoSinEvento, titulo: r.nombre, seatMapJson: plano.json,
                    subtitulo: r.linea.isEmpty ? nil : r.linea, conCapas: false
                )
            }
        }
    }

    @ViewBuilder
    private func contenido(_ geo: GeometryProxy, acostada: Bool) -> some View {
        switch modelo.estado {
        case .inicial, .cargando:
            ScrollView {
                VStack(alignment: .leading, spacing: V4Espacio.s4) {
                    V4Hueco(alto: 200, radio: V4Radio.xl)
                    V4Hueco(ancho: 240, alto: 32, radio: V4Radio.sm)
                    V4Hueco(alto: 56, radio: V4Radio.xl)
                    ForEach(0..<3, id: \.self) { _ in V4Hueco(alto: 72, radio: V4Radio.lg) }
                }
                .padding(.horizontal, V4Espacio.margen)
                .padding(.top, 64)
                .compradorAnchoLegible(Adaptable.anchoPanel)
            }
            .scrollDisabled(true)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel("Cargando el recinto")
        case .fallo(let mensaje, let sinSenal):
            ScrollView {
                V4EstadoError(mensaje: mensaje, sinSenal: sinSenal, reintentar: modelo.noExiste ? nil : { recargar() })
                    .padding(.top, 64)
                    .compradorAnchoLegible(Adaptable.anchoPanel)
            }
        case .listo(let r):
            if acostada {
                dosColumnas(r)
            } else {
                unaColumna(r, geo)
            }
        }
    }

    private func recargar() {
        Task { await modelo.cargar(slug: slug, api: sesion.comprador) }
    }

    // MARK: Teléfono y tableta en vertical

    private func unaColumna(_ r: RecintoPublico, _ geo: GeometryProxy) -> some View {
        let superior: CGFloat = geo.safeAreaInsets.top
        let alto: CGFloat = geo.size.width >= 700 ? 400 : 300
        let limite: CGFloat = superior + 64
        return ScrollView {
            VStack(alignment: .leading, spacing: V4Espacio.s5) {
                foto(r)
                    .frame(maxWidth: .infinity)
                    .frame(height: alto)
                    .overlay(alignment: .top) {
                        // La hora y la batería se leen también sobre una foto clara.
                        LinearGradient(colors: [Color.black.opacity(0.6), Color.black.opacity(0)], startPoint: .top, endPoint: .bottom)
                            .frame(height: superior + 72)
                    }
                    .clipShape(UnevenRoundedRectangle(bottomLeadingRadius: V4Radio.xl, bottomTrailingRadius: V4Radio.xl, style: .continuous))
                    .background {
                        GeometryReader { (g: GeometryProxy) in
                            Color.clear.onChange(of: g.frame(in: .global).maxY < limite, initial: true) { _, fuera in plegada = fuera }
                        }
                    }
                    .padding(.top, -superior)
                VStack(alignment: .leading, spacing: V4Espacio.seccion) {
                    VStack(alignment: .leading, spacing: V4Espacio.s4) {
                        titulo(r)
                        acciones(r)
                    }
                    V4RecintoEventos(recinto: r)
                    V4PlanoRecinto(recinto: r, modelo: plano) { ver3D = true }
                    V4RecintoDatos(recinto: r)
                }
                .padding(.horizontal, V4Espacio.margen)
                .padding(.bottom, V4Espacio.s8)
                .compradorAnchoLegible(Adaptable.anchoPanel)
            }
        }
        .refreshable { await modelo.cargar(slug: slug, api: sesion.comprador) }
    }

    // MARK: Acostado: el lugar a la izquierda, la cartelera a la derecha

    private func dosColumnas(_ r: RecintoPublico) -> some View {
        HStack(alignment: .top, spacing: V4Espacio.s6) {
            ScrollView {
                VStack(alignment: .leading, spacing: V4Espacio.s4) {
                    foto(r)
                        .frame(maxWidth: .infinity)
                        .frame(height: 180)
                        .clipShape(RoundedRectangle(cornerRadius: V4Radio.xl, style: .continuous))
                    titulo(r)
                    acciones(r)
                    V4RecintoDatos(recinto: r)
                }
                .padding(.bottom, V4Espacio.s8)
            }
            ScrollView {
                VStack(alignment: .leading, spacing: V4Espacio.seccion) {
                    V4RecintoEventos(recinto: r)
                    V4PlanoRecinto(recinto: r, modelo: plano) { ver3D = true }
                }
                .padding(.bottom, V4Espacio.s8)
            }
        }
        .scrollIndicators(.hidden)
        .padding(.top, 60)
        .padding(.horizontal, V4Espacio.margen)
        .frame(maxWidth: 1080)
        .frame(maxWidth: .infinity)
    }

    // MARK: Piezas

    private func foto(_ r: RecintoPublico) -> some View {
        // Sin foto propia, el arte de su próximo evento: nunca una franja de color vacía.
        let propia: String? = (r.imagen?.isEmpty ?? true) ? nil : r.imagen
        let deEvento: String? = r.eventos.lazy.compactMap { $0.image }.first { !$0.isEmpty }
        return V4Arte(url: Configuracion.urlImagen(propia ?? deEvento), glifo: "map-pin")
            .accessibilityHidden(true)
    }

    private func titulo(_ r: RecintoPublico) -> some View {
        let c: V4Colores = piel.v4
        return VStack(alignment: .leading, spacing: 6) {
            Text(r.nombre)
                .v4(.titulo)
                .foregroundStyle(c.tx)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityAddTraits(.isHeader)
            if !r.linea.isEmpty {
                V4Renglones(linea: r.linea)
                    .font(V4Rol.cuerpo.font)
                    .foregroundStyle(c.tx2)
            }
        }
    }

    private func acciones(_ r: RecintoPublico) -> some View {
        VStack(alignment: .leading, spacing: V4Espacio.s3) {
            if r.tiene3D {
                V4Boton(titulo: "Ver en 3D", glifo: "cube") { ver3D = true }
            }
            BotonSeguir(tipo: .recinto, objetivoId: r.id, nombre: r.nombre)
        }
    }

    private func barra(superior: CGFloat, solida: Bool, _ c: V4Colores) -> some View {
        let recinto: RecintoPublico? = modelo.estado.valor
        // Mientras carga o si falló no hay foto debajo: los botones van como sobre fondo claro.
        let sobreFondo: Bool = solida || recinto == nil
        return HStack(spacing: V4Espacio.s2) {
            Button {
                Haptica.toque(.light)
                cerrar()
            } label: {
                V4CaraRedonda(glifo: "caret-left", peso: .negrita, sobreBarra: sobreFondo)
            }
            .buttonStyle(V4EstiloPulsado())
            .accessibilityLabel("Volver")
            Text(solida ? (recinto?.nombre ?? "") : "")
                .font(Font.custom(V4Fuente.anchoSemibold, size: 17, relativeTo: .headline))
                .foregroundStyle(c.tx)
                .lineLimit(1)
                .minimumScaleFactor(0.8)
                .frame(maxWidth: .infinity, alignment: .leading)
                .accessibilityHidden(true)
            if let recinto {
                ShareLink(item: Configuracion.urlRecinto(slug: recinto.slug), subject: Text(recinto.nombre), message: Text(recinto.nombre)) {
                    V4CaraRedonda(glifo: "export", sobreBarra: sobreFondo)
                }
                .buttonStyle(V4EstiloPulsado())
                .accessibilityLabel("Compartir recinto")
            }
        }
        .padding(.horizontal, V4Espacio.s2)
        .padding(.vertical, V4Espacio.s1)
        .background(alignment: .bottom) {
            if solida && recinto != nil {
                Rectangle().fill(c.bg)
                    .overlay(alignment: .bottom) { Rectangle().fill(c.line).frame(height: 1) }
                    .padding(.top, -superior)
                    .ignoresSafeArea(edges: .horizontal)
            }
        }
    }
}

// MARK: Próximos eventos

struct V4RecintoEventos: View {
    @Environment(\.piel) private var piel
    let recinto: RecintoPublico

    var body: some View {
        let c: V4Colores = piel.v4
        VStack(alignment: .leading, spacing: V4Espacio.tituloContenido) {
            V4TituloSeccion(titulo: "Próximos eventos")
            if recinto.eventos.isEmpty {
                V4Vacio(glifo: "calendar-blank", titulo: "Sin fechas por ahora", detalle: "Si sigues este recinto, te avisamos cuando anuncie una.")
            } else {
                V4Tarjeta(relleno: 0) {
                    VStack(spacing: 0) {
                        ForEach(Array(recinto.eventos.enumerated()), id: \.element.id) { (item: (offset: Int, element: EventoCatalogo)) in
                            if item.offset > 0 {
                                Rectangle().fill(c.line).frame(height: 1).padding(.horizontal, V4Espacio.s4)
                            }
                            NavigationLink {
                                EventoDetalleView(slug: item.element.slug)
                            } label: {
                                V4RecintoRenglonEvento(evento: item.element)
                            }
                            .buttonStyle(V4EstiloPulsado(hundimiento: 0.98))
                        }
                    }
                }
            }
        }
    }
}

/// Un evento del recinto: cuadro con el día, título, cuándo y desde cuánto.
struct V4RecintoRenglonEvento: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var letra
    let evento: EventoCatalogo

    private var agotado: Bool {
        !evento.offers.isEmpty && !evento.offers.contains { (o: Oferta) -> Bool in !o.agotada }
    }

    private var cuando: String {
        evento.fechasTotal > 1 ? "\(evento.fechasTotal) fechas" : CompradorLogica.diaYHoraDelEvento(evento.startsAt, zonaId: evento.timezone)
    }

    var body: some View {
        let c: V4Colores = piel.v4
        // Con letra de accesibilidad el precio baja debajo del título: al lado lo partía letra por letra.
        let grande: Bool = letra.isAccessibilitySize
        HStack(spacing: V4Espacio.s3) {
            if !grande, let dia = Formato.diaYMes(evento.startsAt, zona: Formato.zonaDelEvento(evento.timezone)) {
                VStack(spacing: 0) {
                    Text(dia.dia).v4(.cifraS).foregroundStyle(c.tx)
                    Text(dia.mes.lowercased()).font(V4Rol.meta.font).foregroundStyle(c.tx2)
                }
                .frame(minWidth: 52, minHeight: 52)
                .background(RoundedRectangle(cornerRadius: V4Radio.sm, style: .continuous).fill(c.bg2))
                .accessibilityHidden(true)
            }
            VStack(alignment: .leading, spacing: 2) {
                Text(evento.title)
                    .font(V4Rol.fuerte.font)
                    .foregroundStyle(c.tx)
                    .lineLimit(grande ? 4 : 2)
                    .multilineTextAlignment(.leading)
                V4Renglones(linea: cuando)
                    .font(V4Rol.meta.font)
                    .foregroundStyle(c.tx2)
                    .multilineTextAlignment(.leading)
                if grande { precio(c, alineado: .leading) }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            if !grande { precio(c, alineado: .trailing) }
        }
        .padding(.horizontal, V4Espacio.s4)
        .padding(.vertical, V4Espacio.s3)
        .frame(minHeight: 72)
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
    }

    @ViewBuilder
    private func precio(_ c: V4Colores, alineado: HorizontalAlignment) -> some View {
        if agotado {
            Text("Agotado").font(V4Rol.etiqueta.font).foregroundStyle(c.tx2)
        } else if evento.minPriceAllIn > 0 {
            VStack(alignment: alineado, spacing: 0) {
                Text("Desde").font(V4Rol.meta.font).foregroundStyle(c.tx2)
                Text(Formato.precio(evento.minPriceAllIn)).v4(.cifraS).foregroundStyle(c.tx).lineLimit(1)
            }
            .fixedSize(horizontal: true, vertical: false)
        }
    }
}

// MARK: Datos del lugar

/// Cómo llegar, taquilla, teléfono, sitio y la descripción; solo lo que el recinto sí tiene.
struct V4RecintoDatos: View {
    @Environment(\.piel) private var piel
    let recinto: RecintoPublico

    var body: some View {
        let c: V4Colores = piel.v4
        VStack(alignment: .leading, spacing: V4Espacio.seccion) {
            V4Tarjeta(relleno: 0) {
                VStack(spacing: 0) {
                    fila("como_llegar", "Cómo llegar", recinto.direccion ?? recinto.ciudad, c, url: CompraEnlaces.urlMaps(
                        recinto: [recinto.nombre, recinto.direccion ?? ""].filter { (t: String) -> Bool in !t.isEmpty }.joined(separator: ", "),
                        ciudad: recinto.ciudad, latitud: recinto.latitud, longitud: recinto.longitud))
                    if let horario = recinto.horarioTaquilla {
                        linea(c)
                        fila("taquilla", "Taquilla del recinto", horario, c, url: nil)
                    }
                    if let url = recinto.urlTelefono {
                        linea(c)
                        fila("soporte", "Llamar", recinto.telefono, c, url: url)
                    }
                    if let url = recinto.sitio {
                        linea(c)
                        fila("recintos", "Sitio del recinto", url.host, c, url: url)
                    }
                }
            }
            if let texto = recinto.descripcion {
                VStack(alignment: .leading, spacing: V4Espacio.tituloContenido) {
                    V4TituloSeccion(titulo: "Sobre el recinto")
                    Text(texto)
                        .font(V4Rol.cuerpo.font)
                        .foregroundStyle(c.tx2)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
        }
    }

    private func linea(_ c: V4Colores) -> some View {
        Rectangle().fill(c.line).frame(height: 1).padding(.leading, 68).padding(.trailing, V4Espacio.s4)
    }

    @ViewBuilder
    private func fila(_ modulo: String, _ titulo: String, _ detalle: String?, _ c: V4Colores, url: URL?) -> some View {
        if let url {
            Link(destination: url) { renglon(modulo, titulo, detalle, c, conFlecha: true) }
                .buttonStyle(V4EstiloPulsado(hundimiento: 0.98))
        } else {
            renglon(modulo, titulo, detalle, c, conFlecha: false)
        }
    }

    private func renglon(_ modulo: String, _ titulo: String, _ detalle: String?, _ c: V4Colores, conFlecha: Bool) -> some View {
        HStack(spacing: V4Espacio.s3) {
            V4IconoModulo(modulo, lado: 38)
            VStack(alignment: .leading, spacing: 2) {
                Text(titulo).font(V4Rol.fuerte.font).foregroundStyle(c.tx)
                if let detalle, !detalle.isEmpty {
                    Text(detalle).font(V4Rol.meta.font).foregroundStyle(c.tx2)
                }
            }
            .multilineTextAlignment(.leading)
            .frame(maxWidth: .infinity, alignment: .leading)
            if conFlecha {
                V4Glifo("caret-right", .negrita, tam: 16).foregroundStyle(c.tx3)
            }
        }
        .padding(.horizontal, V4Espacio.s4)
        .padding(.vertical, V4Espacio.s3)
        .frame(minHeight: 64)
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
    }
}
