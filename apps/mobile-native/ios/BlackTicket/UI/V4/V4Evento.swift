import SwiftUI

// Ficha del evento v4 en iPhone vertical (maqueta `02-evento`): el arte a sangre que se funde con la pantalla, los botones de vidrio, el
// título grande, la tarjeta de cuándo y dónde, «Elige tu lugar» con la escena del recinto y la leyenda de zonas, y la barra flotante
// con el precio final. Todo sale de los mismos modelos de siempre (`EventoModelo`, `EventoCatalogo`); el mapa completo es el de siempre.

// MARK: Botón redondo de vidrio oscuro (sobre el arte)

/// Un círculo de vidrio OSCURO con glifo blanco: se lee sobre cualquier arte, claro u oscuro (el vidrio claro de la barra no).
struct V4CaraRedonda: View {
    @Environment(\.piel) private var piel
    let glifo: String
    var peso: V4Peso = .regular
    var lado: CGFloat = 44
    /// Corazón guardado: el glifo va relleno y en coral.
    var activo = false
    /// Fondo de tinta con letra champaña (el asistente).
    var tinta = false
    /// Sobre la barra clara de la ficha plegada (ya no hay arte debajo): disco de la tarjeta con el glifo en tinta, no vidrio oscuro.
    var sobreBarra = false

    var body: some View {
        let c: V4Colores = piel.v4
        V4Glifo(glifo, peso, tam: lado * 0.46)
            .foregroundStyle(tinta ? c.onInk : (activo ? V4Modulos.coral : (sobreBarra ? c.tx : Color.white)))
            .frame(width: lado, height: lado)
            .background {
                if sobreBarra && !tinta {
                    Circle().fill(c.card)
                        .overlay(Circle().strokeBorder(c.line2, lineWidth: 1))
                        .v4Sombra(1, radio: lado / 2, c)
                } else if tinta {
                    Circle().fill(c.ink)
                        .overlay(Circle().strokeBorder(Color.white.opacity(0.14), lineWidth: 1))
                } else {
                    Circle().fill(.ultraThinMaterial)
                        .overlay(Circle().fill(Color.black.opacity(0.34)))
                        .overlay(Circle().strokeBorder(Color.white.opacity(0.18), lineWidth: 1))
                }
            }
            .frame(width: V4Espacio.toque, height: V4Espacio.toque)
            .contentShape(Circle())
    }
}

// MARK: Botones de arriba

/// Volver a la izquierda; asistente, guardar y compartir a la derecha. Flotan sobre el arte (o sobre la franja con el título al bajar).
struct V4EventoBarraSuperior: View {
    @Environment(SessionStore.self) private var sesion
    let evento: EventoCatalogo
    let conAsistente: Bool
    /// El arte ya salió de la pantalla: los botones van sobre la franja clara y no sobre el arte.
    var plegada = false
    /// Tableta y teléfono acostado: «Volver» y los botones de la derecha pueden ir en sitios distintos de la pantalla.
    var conVolver = true
    var conAcciones = true
    var margen: CGFloat = V4Espacio.s2
    let alVolver: () -> Void
    let alAsistente: () -> Void

    var body: some View {
        let guardado: Bool = GuardadosModelo.compartido.estaGuardado(evento.id)
        HStack(spacing: V4Espacio.s1) {
            if conVolver {
                Button {
                    Haptica.toque(.light)
                    alVolver()
                } label: {
                    V4CaraRedonda(glifo: "caret-left", peso: .negrita, sobreBarra: plegada)
                }
                .buttonStyle(V4EstiloPulsado())
                .accessibilityLabel("Volver")
            }
            Spacer(minLength: 0)
            if conAcciones && conAsistente {
                Button {
                    Haptica.toque(.light)
                    alAsistente()
                } label: {
                    V4CaraRedonda(glifo: "sparkle", peso: .relleno, tinta: true)
                }
                .buttonStyle(V4EstiloPulsado())
                .accessibilityLabel("Preguntar sobre este evento")
            }
            if conAcciones {
                Button {
                    Haptica.toque(.light)
                    GuardadosModelo.compartido.alternar(evento.id, api: sesion.comprador)
                } label: {
                    V4CaraRedonda(glifo: "heart", peso: guardado ? .relleno : .regular, activo: guardado, sobreBarra: plegada)
                }
                .buttonStyle(V4EstiloPulsado())
                .accessibilityLabel(guardado ? "Quitar de guardados" : "Guardar evento")
                .accessibilityIdentifier(guardado ? "guardados.quitar" : "guardados.guardar")
                ShareLink(
                    item: Configuracion.urlEvento(slug: evento.slug),
                    subject: Text(evento.title),
                    message: Text(CompraEnlaces.textoCompartir(evento))
                ) {
                    V4CaraRedonda(glifo: "export", sobreBarra: plegada)
                }
                .buttonStyle(V4EstiloPulsado())
                .accessibilityLabel("Compartir evento")
            }
        }
        .padding(.horizontal, margen)
    }
}

// MARK: Cabecera: la foto, el nombre y la cuenta

/// La foto entera del evento a sangre (variante `phone`, anclada por su punto focal) con su nombre, la gira, de qué es, cuánto falta y el
/// crédito si la licencia lo pide. Crece si el nombre es largo o la letra grande.
struct V4EventoCabecera: View {
    @Environment(\.piel) private var piel
    @Environment(\.displayScale) private var escala
    let evento: EventoCatalogo
    /// Alto TOTAL de la foto, contando lo que mide la barra de estado (sube hasta el borde de la pantalla).
    let alto: CGFloat
    /// Lo que mide la barra de estado: la foto sube esto para quedar a sangre.
    let superior: CGFloat
    /// Ancho de la pantalla (pt), para pedir la imagen al tamaño justo.
    let ancho: CGFloat

    /// Lo que la tarjeta de fecha y recinto se monta sobre la foto.
    static let solape: CGFloat = 38

    private var deQue: String {
        let categoria: String = CategoriaEvento.nombre(evento.category)
        let edad: String = (evento.ageSummary ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        return [categoria, edad.count <= 26 ? edad : ""].filter { (t: String) -> Bool in !t.isEmpty }.joined(separator: " · ")
    }

    var body: some View {
        let tinte: V4Tinte = V4Tinte(evento: evento, oscuro: piel.v4.oscuro)
        let partes: (principal: String, secundario: String?) = V4EventoLogica.partirTitulo(evento.title)
        let corto: Bool = partes.principal.count <= 24
        VStack(alignment: .leading, spacing: V4Espacio.s2) {
            if !deQue.isEmpty {
                Text(deQue)
                    .font(Font.custom(V4Fuente.semibold, size: 14, relativeTo: .subheadline))
                    .foregroundStyle(V4Oro.c200)
                    .lineLimit(2)
                    // Con letra grande sube a la parte clara de la foto: la sombra la separa de cualquier arte.
                    .shadow(color: Color.black.opacity(0.85), radius: 5, x: 0, y: 1)
            }
            Text(partes.principal)
                .font(Font.custom(V4Fuente.anchoBold, size: corto ? 46 : 40, relativeTo: .largeTitle))
                .tracking(corto ? -1.4 : -1.2)
                .foregroundStyle(Color.white)
                .lineLimit(5)
                .minimumScaleFactor(0.7)
                .multilineTextAlignment(.leading)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityLabel(evento.title)
                .accessibilityAddTraits(.isHeader)
            if let secundario = partes.secundario {
                Text(secundario)
                    .font(Font.custom(V4Fuente.medium, size: 18, relativeTo: .body))
                    .foregroundStyle(Color.white.opacity(0.87))
                    .lineLimit(3)
                    .accessibilityHidden(true)
            }
            V4CuentaDelEvento(inicio: Formato.fecha(evento.startsAt))
                .padding(.top, 6)
            V4EventoCredito(evento: evento, sobreFoto: true)
        }
        .padding(.horizontal, 22)
        // Arriba, lo que ocupan los botones de vidrio; abajo, lo que tapa la tarjeta.
        .padding(.top, 76)
        .padding(.bottom, V4EventoCabecera.solape + 22)
        .frame(maxWidth: .infinity, minHeight: max(0, alto - superior), alignment: .bottomLeading)
        .background {
            foto
                .clipped()
                .padding(.top, -superior)
        }
        .environment(\.v4Tinte, tinte)
    }

    /// Los botones y la hora se leen arriba y el nombre abajo, sobre cualquier foto; en medio la foto queda limpia.
    private var foto: some View {
        ZStack {
            V4Negro.marca
            V4Arte(V4Imagen.fuente(evento, variante: "phone", ancho: ancho, escala: escala), glifo: V4Imagen.glifo(evento))
            LinearGradient(
                stops: [
                    .init(color: V4Negro.marca.opacity(0.60), location: 0),
                    .init(color: V4Negro.marca.opacity(0), location: 0.22),
                    .init(color: V4Negro.marca.opacity(0), location: 0.36),
                    // Donde va la categoría: sobre un arte claro (naranja, blanco) el champaña no se leía.
                    .init(color: V4Negro.marca.opacity(0.62), location: 0.58),
                    .init(color: V4Negro.marca.opacity(0.88), location: 0.76),
                    .init(color: V4Negro.marca, location: 1),
                ],
                startPoint: .top, endPoint: .bottom)
        }
        .accessibilityHidden(true)
    }
}

/// Cuánto falta, en celdas de vidrio («20 días», «6 horas», «14 min»). Corre sola; cuando el evento empieza, se quita.
struct V4CuentaDelEvento: View {
    let inicio: Date?

    var body: some View {
        if let inicio {
            TimelineView(.everyMinute) { contexto in
                celdas(V4CuentaRegresiva.calcular(inicio: inicio, ahora: contexto.date))
            }
        }
    }

    @ViewBuilder
    private func celdas(_ cuenta: V4CuentaRegresiva) -> some View {
        if !cuenta.celdas.isEmpty {
            let forma: RoundedRectangle = RoundedRectangle(cornerRadius: V4Radio.md, style: .continuous)
            HStack(spacing: V4Espacio.s2) {
                ForEach(Array(cuenta.celdas.enumerated()), id: \.offset) { (item: (offset: Int, element: (valor: String, rotulo: String))) in
                    VStack(spacing: 0) {
                        Text(item.element.valor)
                            .v4(.cifraM)
                            .foregroundStyle(Color.white)
                        Text(item.element.rotulo)
                            .font(V4Rol.meta.font)
                            .foregroundStyle(Color.white.opacity(0.78))
                    }
                    .lineLimit(1)
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, V4Espacio.s2)
                    .background(forma.fill(Color.white.opacity(0.12)))
                    .overlay(forma.strokeBorder(Color.white.opacity(0.16), lineWidth: 1))
                }
            }
            // De lado a lado, como el diseño; en un panel ancho no se estira de más.
            .frame(maxWidth: 420, alignment: .leading)
            .dynamicTypeSize(...DynamicTypeSize.accessibility1)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(cuenta.frase)
        }
    }
}

// MARK: Chips y crédito del evento

/// La categoría (con el color y el glifo de su módulo), el género y la edad, en chips que se acomodan en varias líneas.
struct V4EventoChips: View {
    @Environment(\.piel) private var piel
    let evento: EventoCatalogo
    let tinte: V4Tinte

    var body: some View {
        chips(tinte, piel.v4)
    }

    @ViewBuilder
    private func chips(_ tinte: V4Tinte, _ c: V4Colores) -> some View {
        let categoria: String = CategoriaEvento.nombre(evento.category)
        let edad: String = (evento.ageSummary ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        let genero: String = (evento.genre ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        if !categoria.isEmpty || !edad.isEmpty || !genero.isEmpty {
            CompradorFlujo {
                if !categoria.isEmpty {
                    chipDeCategoria(categoria, tinte)
                }
                if !genero.isEmpty {
                    chipPlano(genero.capitalized, c)
                }
                if !edad.isEmpty {
                    chipPlano(edad, c)
                }
            }
        }
    }

    private func chipDeCategoria(_ categoria: String, _ tinte: V4Tinte) -> some View {
        let modulo: V4Modulo = V4Catalogos.categoria(evento.category)
        return HStack(spacing: 7) {
            V4Glifo(modulo.glifo, .relleno, tam: 12)
                .foregroundStyle(Color.white)
                .frame(width: 20, height: 20)
                .background(RoundedRectangle(cornerRadius: 6, style: .continuous).fill(modulo.color))
            Text(categoria)
                .font(V4Rol.etiqueta.font)
                .lineLimit(1)
        }
        .foregroundStyle(tinte.evInk)
        .padding(.leading, 8)
        .padding(.trailing, 12)
        .frame(height: 32)
        .background(Capsule(style: .continuous).fill(tinte.evSoft))
        .fixedSize(horizontal: true, vertical: false)
    }

    private func chipPlano(_ texto: String, _ c: V4Colores) -> some View {
        Text(texto)
            .font(V4Rol.etiqueta.font)
            .foregroundStyle(c.tx)
            .lineLimit(1)
            .padding(.horizontal, 12)
            .frame(height: 32)
            .background(Capsule(style: .continuous).fill(c.card))
            .overlay(Capsule(style: .continuous).strokeBorder(c.line2, lineWidth: 1))
            .fixedSize(horizontal: true, vertical: false)
    }
}

/// El crédito de la foto, obligatorio cuando la licencia lo pide (CC BY): 13 pt, con enlace a la página de la foto si la hay.
struct V4EventoCredito: View {
    @Environment(\.piel) private var piel
    let evento: EventoCatalogo
    /// Sobre la foto oscura de la ficha: en blanco.
    var sobreFoto = false

    var body: some View {
        if let texto = evento.artwork?.creditoVisible {
            credito(texto, piel.v4)
        }
    }

    @ViewBuilder
    private func credito(_ texto: String, _ c: V4Colores) -> some View {
        if let enlace = evento.artwork?.enlaceDelCredito {
            CreditoDeFoto(credito: texto, fuente: enlace) {
                Text(texto)
                    .font(V4Rol.meta.font)
                    .underline()
                    .foregroundStyle(sobreFoto ? Color.white.opacity(0.78) : c.tx3)
                    .lineLimit(2)
                    .multilineTextAlignment(.leading)
            }
        } else {
            Text(texto)
                .font(V4Rol.meta.font)
                .foregroundStyle(sobreFoto ? Color.white.opacity(0.78) : c.tx3)
                .lineLimit(2)
        }
    }
}

// MARK: Cuándo y dónde

/// La tarjeta de cuándo y dónde: fecha larga con la hora y los días que faltan, y el recinto con el botón de «Cómo llegar».
struct V4EventoInfo: View {
    @Environment(\.piel) private var piel
    let evento: EventoCatalogo

    var body: some View {
        let c: V4Colores = piel.v4
        let ahora: Date = Date()
        let fecha: String = V4EventoLogica.fechaLarga(evento.startsAt, zonaId: evento.timezone)
        let hora: String = V4EventoLogica.lineaDeHora(evento.startsAt, ahora: ahora, zonaId: evento.timezone)
        V4Tarjeta(relleno: 0) {
            VStack(spacing: 0) {
                filaDeFecha(fecha.isEmpty ? "Fecha por confirmar" : fecha, hora, c)
                if let recinto = evento.venueName, !recinto.isEmpty {
                    Rectangle().fill(c.line).frame(height: 1)
                        .padding(.leading, 68)
                        .padding(.trailing, V4Espacio.s4)
                    filaDeRecinto(recinto, c)
                }
            }
        }
        .accessibilityElement(children: .contain)
        // Lo que se abre cuenta para «Para ti» (se queda en el teléfono y se apaga en «Mis gustos»).
        .task(id: evento.id) { GustosModelo.compartido.visto(evento) }
    }

    private func textos(_ titulo: String, _ detalle: String, _ c: V4Colores) -> some View {
        VStack(alignment: .leading, spacing: 1) {
            Text(titulo)
                .font(Font.custom(V4Fuente.anchoSemibold, size: 17, relativeTo: .headline))
                .foregroundStyle(c.tx)
                .v4Lineas(2)
                .multilineTextAlignment(.leading)
            if !detalle.isEmpty {
                Text(detalle)
                    .font(Font.custom(V4Fuente.regular, size: 15, relativeTo: .subheadline))
                    .foregroundStyle(c.tx2)
                    .v4Lineas(2)
                    .multilineTextAlignment(.leading)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func filaDeFecha(_ titulo: String, _ detalle: String, _ c: V4Colores) -> some View {
        HStack(spacing: V4Espacio.s3) {
            V4IconoModulo("calendario", lado: 38)
            textos(titulo, detalle, c)
        }
        .padding(.horizontal, V4Espacio.s4)
        .padding(.vertical, V4Espacio.s3)
        .frame(minHeight: 56)
        .accessibilityElement(children: .combine)
    }

    private func filaDeRecinto(_ recinto: String, _ c: V4Colores) -> some View {
        HStack(spacing: V4Espacio.s3) {
            // El renglón abre la página del recinto (próximos eventos, taquilla, 3D); «Cómo llegar» sigue siendo su botón.
            if let slug = evento.venueSlug, !slug.isEmpty {
                NavigationLink {
                    RecintoView(slug: slug)
                } label: {
                    nombreDelRecinto(recinto, c)
                }
                .buttonStyle(V4EstiloPulsado(hundimiento: 0.98))
                .accessibilityHint("Abre la página del recinto")
                .accessibilityIdentifier("evento.recinto")
            } else {
                nombreDelRecinto(recinto, c)
            }
            comoLlegar
        }
        .padding(.horizontal, V4Espacio.s4)
        .padding(.vertical, V4Espacio.s3)
        .frame(minHeight: 56)
    }

    private func nombreDelRecinto(_ recinto: String, _ c: V4Colores) -> some View {
        HStack(spacing: V4Espacio.s3) {
            V4IconoModulo("recintos", lado: 38)
            textos(recinto, V4EventoLogica.detalleDelRecinto(evento) ?? "", c)
        }
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
    }

    @ViewBuilder
    private var comoLlegar: some View {
        if let url = CompraEnlaces.urlMaps(
            recinto: evento.venueName, ciudad: evento.city, latitud: evento.venueLat, longitud: evento.venueLng
        ) {
            Link(destination: url) {
                V4Glifo("navigation-arrow", .relleno, tam: 20)
                    .foregroundStyle(piel.v4.goldText)
                    .frame(width: 44, height: 44)
                    .background(Circle().fill(piel.v4.bg2))
                    .frame(width: V4Espacio.toque, height: V4Espacio.toque)
                    .contentShape(Circle())
            }
            .accessibilityLabel("Cómo llegar")
            .accessibilityHint("Abre el mapa")
        }
    }
}

// MARK: Leyenda de zonas

/// Las zonas del evento por nivel, de la más cara a la más barata: color de la rampa del evento, precio final, barra de lo que sigue
/// libre y cuántos lugares quedan. Se desliza de lado si hay más de las que caben.
struct V4LeyendaZonas: View {
    @Environment(\.piel) private var piel
    @Environment(\.v4Tinte) private var tinte
    let niveles: [V4NivelLeyenda]

    var body: some View {
        let c: V4Colores = piel.v4
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(alignment: .top, spacing: 0) {
                ForEach(Array(niveles.enumerated()), id: \.element.id) { (item: (offset: Int, element: V4NivelLeyenda)) in
                    columna(item.element, c)
                        .overlay(alignment: .leading) {
                            if item.offset > 0 {
                                Rectangle().fill(c.line).frame(width: 1).padding(.vertical, 4)
                            }
                        }
                }
            }
            .padding(.vertical, V4Espacio.s3 + 2)
            .padding(.leading, V4Espacio.s2)
        }
    }

    private func columna(_ nivel: V4NivelLeyenda, _ c: V4Colores) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 5) {
                RoundedRectangle(cornerRadius: 3, style: .continuous)
                    .fill(nivel.agotado ? c.seatOff : nivel.color.map { (hex: UInt32) -> Color in V4Plano.color(hex) } ?? tinte.zona(nivel.puesto, de: niveles.count))
                    .frame(width: 9, height: 9)
                Text(nivel.nombre)
                    .font(Font.custom(V4Fuente.medium, size: 13, relativeTo: .footnote))
                    .foregroundStyle(c.tx2)
                    .lineLimit(1)
            }
            Text(PrecioFicha.texto(nivel.desde))
                .font(Font.custom(V4Fuente.semibold, size: 15, relativeTo: .subheadline).monospacedDigit())
                .foregroundStyle(nivel.agotado ? c.tx3 : c.tx)
                .lineLimit(1)
                .minimumScaleFactor(0.8)
                .padding(.top, 4)
            if let fraccion = nivel.fraccionLibre, !nivel.agotado {
                barra(fraccion, c)
                    .padding(.top, 8)
            }
            if let libres = nivel.textoLibres {
                Text(libres)
                    .font(V4Rol.meta.font)
                    .foregroundStyle(nivel.agotado ? c.bad : c.tx3)
                    .lineLimit(1)
                    .padding(.top, 5)
            }
        }
        .frame(width: 132, alignment: .leading)
        .padding(.horizontal, V4Espacio.s3 + 2)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(etiqueta(nivel))
    }

    private func barra(_ fraccion: Double, _ c: V4Colores) -> some View {
        GeometryReader { (geo: GeometryProxy) in
            ZStack(alignment: .leading) {
                Capsule(style: .continuous).fill(c.bg2)
                Capsule(style: .continuous)
                    .fill(tinte.ev)
                    .frame(width: max(4, geo.size.width * CGFloat(fraccion)))
            }
        }
        .frame(height: 4)
    }

    private func etiqueta(_ nivel: V4NivelLeyenda) -> String {
        var partes: [String] = [nivel.nombre, "desde " + PrecioFicha.texto(nivel.desde)]
        if let libres = nivel.textoLibres { partes.append(libres) }
        return partes.joined(separator: ", ")
    }
}

// MARK: Elige tu lugar

/// «Elige tu lugar»: el título con «Mapa completo» y una tarjeta con la escena del recinto (3D si el evento lo trae; si no, la silueta),
/// el selector Plano | 3D, «Explorar en 3D» y la leyenda de zonas. Todo lo que se toca abre el mapa a pantalla completa, donde se eligen
/// la zona y los asientos.
@MainActor
struct V4EventoRecinto: View {
    @Environment(SessionStore.self) private var sesion
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoDeLetra
    let modelo: EventoModelo
    let evento: EventoCatalogo
    let alAbrirMapa: () -> Void

    /// Alto de la escena: 168 pt en el teléfono; en tableta crece para que el recinto llene su tarjeta.
    var altoEscena: CGFloat = 168
    /// La leyenda de niveles al pie. En el teléfono la lista de zonas va justo debajo y diría lo mismo dos veces.
    var conLeyenda = true

    var body: some View {
        let c: V4Colores = piel.v4
        VStack(alignment: .leading, spacing: V4Espacio.tituloContenido) {
            // Con letra grande no caben en un renglón: el enlace baja completo en vez de quedar en «Mapa comp…».
            ViewThatFits(in: .horizontal) {
                HStack(alignment: .firstTextBaseline) {
                    titulo(c).lineLimit(1)
                    Spacer(minLength: V4Espacio.s3)
                    mapaCompleto(c)
                }
                VStack(alignment: .leading, spacing: 0) {
                    titulo(c)
                    mapaCompleto(c)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            tarjeta(c)
        }
    }

    private func titulo(_ c: V4Colores) -> some View {
        Text("Elige tu lugar")
            .v4(.seccion)
            .foregroundStyle(c.tx)
            .accessibilityAddTraits(.isHeader)
    }

    private func mapaCompleto(_ c: V4Colores) -> some View {
        Button {
            Haptica.toque(.light)
            alAbrirMapa()
        } label: {
            HStack(spacing: 6) {
                V4Glifo("arrows-out", .regular, tam: 16)
                Text("Mapa completo")
                    .font(V4Rol.etiqueta.font)
                    .lineLimit(1)
            }
            .foregroundStyle(c.goldText)
            .frame(minHeight: V4Espacio.toqueMinimo)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Mapa completo")
        .accessibilityHint("Abre el mapa del recinto a pantalla completa")
        // Mismo identificador que tenía «Ver el mapa en pantalla completa»: las pruebas de interfaz y las capturas lo buscan.
        .accessibilityIdentifier("mapa.completo.abrir")
    }

    private func tarjeta(_ c: V4Colores) -> some View {
        let niveles: [V4NivelLeyenda] = V4EventoLogica.niveles(ofertas: evento.offers, zonas: modelo.zonasMapa)
        return VStack(spacing: 0) {
            if modelo.puedeVer3D {
                franjaDelSelector(c)
            }
            escena(c)
            if let aviso = modelo.vista3D.avisoDeFallo {
                // El 3D no abrió y la ficha pasó sola al plano: el aviso dice por qué y lleva un botón al plano completo.
                VStack(alignment: .leading, spacing: V4Espacio.s1) {
                    Text(aviso)
                        .font(V4Rol.meta.font)
                        .foregroundStyle(c.tx3)
                        .multilineTextAlignment(.leading)
                        .fixedSize(horizontal: false, vertical: true)
                    Button {
                        Haptica.toque(.light)
                        alAbrirMapa()
                    } label: {
                        HStack(spacing: 6) {
                            V4Glifo("map-trifold", .regular, tam: 16)
                            Text("Ver el plano")
                                .font(V4Rol.etiqueta.font)
                                .lineLimit(2)
                        }
                        .foregroundStyle(c.goldText)
                        .frame(minHeight: V4Espacio.toqueMinimo)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Ver el plano")
                    .accessibilityHint("Abre el plano del recinto a pantalla completa")
                    .accessibilityIdentifier("ficha.ver-plano")
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, V4Espacio.s4)
                .padding(.top, V4Espacio.s3)
            }
            if conLeyenda, !niveles.isEmpty {
                V4LeyendaZonas(niveles: niveles)
            }
        }
        .background {
            RoundedRectangle(cornerRadius: V4Radio.xl, style: .continuous)
                .fill(c.card)
                .v4Sombra(2, radio: V4Radio.xl, c)
        }
        .clipShape(RoundedRectangle(cornerRadius: V4Radio.xl, style: .continuous))
    }

    /// La franja de arriba de la tarjeta: la escena en 3D (si ya está armada), la silueta del recinto si no, y encima los controles.
    private func escena(_ c: V4Colores) -> some View {
        let vista: Vista3DDeFicha = modelo.vista3D
        let puede3D: Bool = modelo.puedeVer3D
        let en3D: Bool = puede3D && vista.activa
        return ZStack {
            // El fondo de la escena es el del plano del recinto: neutro, el mismo en Marfil y en Noche. No lo tiñe el evento.
            V4Plano.color(PaletaMapa.fondo)
            if en3D {
                Mapa3DDeFicha(modelo: modelo, alto: altoEscena, conControles: false, esquinas: false, alTocarEscena: alAbrirMapa)
            } else {
                Button(action: alAbrirMapa) {
                    planoDelRecinto
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Abrir el mapa del recinto")
                .accessibilityIdentifier("ficha.abrir-mapa")
            }
        }
        .frame(height: altoEscena)
        .frame(maxWidth: .infinity)
        .clipped()
        .overlay(alignment: .bottomTrailing) {
            explorar
                .padding(V4Espacio.s3)
        }
    }

    /// El recinto de verdad: el mismo plano de la compra, encuadrado completo y de solo lectura. La silueta queda solo para el instante
    /// en que el mapa todavía no llegó (nunca un icono en lugar del recinto cuando ya hay mapa).
    @ViewBuilder
    private var planoDelRecinto: some View {
        if let mapa = modelo.mapaUi.mapa, let zonas = modelo.zonasMapa, let pintura = modelo.pintura, !zonas.zonas.isEmpty {
            let elegidos: [AsientoElegido] = modelo.asientosElegidos
            MapaDeVistaPrevia(
                mapa: mapa, pintura: pintura,
                datos: DatosDeCuadro(
                    zonaElegida: zonas.indiceDeOferta(modelo.ofertaId) ?? -1,
                    zonaPastilla: -1,
                    elegidos: elegidos,
                    idsElegidos: Set(elegidos.map { (a: AsientoElegido) -> String in a.id }),
                    estados: nil,
                    escalaLetra: 1
                )
            )
            .id(ObjectIdentifier(pintura))
            .padding(.horizontal, V4Espacio.s3)
            .padding(.vertical, V4Espacio.s2)
        } else {
            SiluetaDelRecinto(encendido: 0.6)
                .padding(.horizontal, V4Espacio.s8)
                .padding(.vertical, V4Espacio.s2)
        }
    }

    /// «Plano | 3D» en su propia franja sobre la escena (no encima de ella): antes tapaba los rótulos de arriba del recinto («Platea»).
    private func franjaDelSelector(_ c: V4Colores) -> some View {
        HStack(spacing: V4Espacio.s3) {
            selector(en3D: modelo.puedeVer3D && modelo.vista3D.activa)
                .frame(width: 168)
            Spacer(minLength: 0)
        }
        .padding(.horizontal, V4Espacio.s3)
        .padding(.vertical, V4Espacio.s2)
        .frame(maxWidth: .infinity)
        .background(c.card)
    }

    private func selector(en3D: Bool) -> some View {
        let alElegir: Binding<Int> = Binding<Int>(
            get: { en3D ? 1 : 0 },
            set: { (nuevo: Int) in
                if nuevo == 1 {
                    modelo.abrir3D(api: sesion.comprador, oscuro: piel.oscura)
                } else {
                    modelo.vista3D.elegirPlano()
                }
            }
        )
        return V4Segmentado(opciones: ["Plano", "3D"], seleccion: alElegir, alto: 36)
    }

    private var explorar: some View {
        let en3D: Bool = modelo.puedeVer3D
        // Con letra grande el texto tapaba las zonas del recinto: queda solo el dibujo.
        let conTexto: Bool = !Adaptable.esLetraGrande(tamanoDeLetra)
        return Button {
            Haptica.toque(.light)
            alAbrirMapa()
        } label: {
            HStack(spacing: 7) {
                V4Glifo(en3D ? "cube" : "map-trifold", .regular, tam: 16)
                if conTexto {
                    Text(en3D ? "Explorar en 3D" : "Ver el mapa")
                        .font(Font.custom(V4Fuente.semibold, size: 14, relativeTo: .subheadline))
                        .lineLimit(1)
                }
            }
            .foregroundStyle(Color.white)
            .padding(.leading, conTexto ? 11 : 14)
            .padding(.trailing, 14)
            .frame(height: 36)
            .background {
                Capsule(style: .continuous).fill(.ultraThinMaterial)
                    .overlay(Capsule(style: .continuous).fill(Color.black.opacity(0.42)))
                    .overlay(Capsule(style: .continuous).strokeBorder(Color.white.opacity(0.18), lineWidth: 1))
            }
            .frame(minHeight: V4Espacio.toqueMinimo)
            .contentShape(Capsule(style: .continuous))
        }
        .buttonStyle(V4EstiloPulsado(hundimiento: 0.96))
        .accessibilityLabel(en3D ? "Explorar el recinto en 3D" : "Ver el mapa del recinto")
        .accessibilityHint("Abre el mapa a pantalla completa")
        .accessibilityIdentifier("ficha.explorar-3d")
    }
}

// MARK: Barra de abajo

/// La barra flotante de la ficha: «desde · precio final» y «Elegir lugares»; con zona elegida, el total con su desglose y «Comprar»;
/// con lugares apartados, la cuenta atrás y «Continuar al pago». Mismos estados y mismas funciones que `EventoBarraAccion`.
@MainActor
struct V4EventoBarraAccion: View {
    @Environment(\.dynamicTypeSize) private var tamanoDeLetra
    @Environment(SessionStore.self) private var sesion
    @Environment(\.piel) private var piel
    let modelo: EventoModelo
    let evento: EventoCatalogo
    /// «Elegir lugares»: abre el mapa a pantalla completa (o lleva a la lista de zonas si no hay mapa).
    var alElegirLugares: () -> Void = {}
    /// Dentro de la hoja de «Elegir lugares»: sin pastilla de vidrio ni degradado (la hoja ya es el fondo), con el padding justo para
    /// que quepa en la altura en reposo de la hoja.
    var embebida = false
    @State private var verDesglose = false
    /// El desglose desplegado sobre el botón de comprar (maqueta 85); dentro de la hoja del mapa sigue siendo una hoja.
    @State private var desgloseAbierto = false

    var body: some View {
        if case .libre = modelo.fila {
            let c: V4Colores = piel.v4
            let forma: RoundedRectangle = RoundedRectangle(cornerRadius: V4Radio.xxl - 4, style: .continuous)
            VStack(spacing: V4Espacio.s2) {
                if let aviso = modelo.avisoVencido {
                    BannerAviso(texto: aviso, tipo: .aviso)
                }
                if let error = modelo.errorApartar {
                    BannerAviso(texto: error, tipo: .error)
                }
                if let apartado = modelo.apartado {
                    apartadoActivo(apartado, c)
                } else {
                    accion(c)
                }
            }
            // La hoja del mapa en reposo mide siempre lo mismo: ahí la letra crece hasta donde cabe el botón entero.
            .dynamicTypeSize(...(embebida ? DynamicTypeSize.accessibility1 : DynamicTypeSize.accessibility3))
            .padding(embebida ? 0 : V4Espacio.s4)
            .background {
                if !embebida {
                    // Opaca: por debajo de la barra pasa la ficha al desplazarse y su texto no debe verse a través de ella.
                    forma.fill(c.card)
                        .overlay(forma.strokeBorder(c.glassLine, lineWidth: 1))
                        .v4Sombra(2, radio: V4Radio.xxl - 4, c)
                }
            }
            // La barra mide lo mismo que la lista de arriba, no 640: en iPad quedaba metida hacia adentro.
            .compradorAnchoLegible(embebida ? Adaptable.anchoContenido : Adaptable.anchoPanel)
            .padding(.horizontal, embebida ? V4Espacio.margen : V4Espacio.s4)
            .padding(.top, embebida ? V4Espacio.s1 : V4Espacio.s2)
            .padding(.bottom, embebida ? V4Espacio.s1 : V4Espacio.s2)
            .frame(maxWidth: .infinity)
            .background(alignment: .bottom) {
                if embebida {
                    // Dentro de la hoja la lista de zonas se desplaza por debajo de la barra: se tapa con el color de la hoja (con una línea
                    // arriba) para que ningún texto se vea a través de ella.
                    Rectangle().fill(c.card)
                        .overlay(alignment: .top) { Rectangle().fill(c.line).frame(height: 1) }
                        .ignoresSafeArea(edges: .bottom)
                        .allowsHitTesting(false)
                } else {
                    LinearGradient(
                        stops: [.init(color: c.bg.opacity(0), location: 0), .init(color: c.bg, location: 0.38), .init(color: c.bg, location: 1)],
                        startPoint: .top, endPoint: .bottom
                    )
                    .ignoresSafeArea(edges: .bottom)
                    .allowsHitTesting(false)
                }
            }
            .sheet(isPresented: $verDesglose) {
                if let oferta = modelo.ofertaElegida {
                    CompradorHojaDesglose(
                        zona: CompradorLogica.interpretarZona(oferta).rotulo,
                        lineas: CompradorLogica.lineasDesglose(oferta, cantidad: modelo.cantidadEfectiva)
                    )
                }
            }
        }
    }

    // MARK: Estados

    @ViewBuilder
    private func accion(_ c: V4Colores) -> some View {
        if evento.cancelado {
            V4Boton(titulo: "Evento cancelado", glifo: "x-circle", estilo: .tonal) {}
                .disabled(true)
        } else if CompraZonas.ventaAunNoAbre(evento) {
            AvisoDeVentaAccion(
                eventId: evento.id,
                cuando: CompradorLogica.etiquetaVenta(evento.salesStartAt, ahora: Date(), zona: Formato.zonaDelEvento(evento.timezone))
                    ?? "La venta abre el " + Formato.fechaHoraDelEvento(evento.salesStartAt, zonaId: evento.timezone)
            )
        } else if let oferta = modelo.ofertaElegida {
            barraDeCompra(oferta, c)
        } else if evento.offers.contains(where: { (o: Oferta) -> Bool in !o.agotada }) {
            elegirLugares(c)
        } else {
            V4Boton(titulo: "Agotado", glifo: "x-circle", estilo: .tonal) {}
                .disabled(true)
        }
    }

    /// Sin zona elegida: «desde · precio final» a la izquierda y el botón de tinta a la derecha.
    @ViewBuilder
    private func elegirLugares(_ c: V4Colores) -> some View {
        let desde: Double? = CarteleraLogica.estaAgotado(evento) || evento.minPriceAllIn <= 0 ? nil : evento.minPriceAllIn
        let apoyo: (arriba: String, abajo: String?)? = FichaTresD.apoyoDeElegir(zonaAgotada: modelo.zonaAgotadaTocada, desde: desde)
        // Dentro de la hoja del mapa ya se está eligiendo: el botón no repite «Elegir lugares», pide la zona y se apaga hasta que haya una.
        // Sin mapa del recinto (maqueta 83) la lista de zonas ya está en la pantalla: el botón pide una zona y se apaga hasta que haya una.
        let sinMapa: Bool = !embebida && modelo.mapaUi.fase == .sinMapa
        let yaEligiendo: Bool = (embebida || sinMapa) && modelo.zonaAgotadaTocada == nil
        let titulo: String = yaEligiendo ? "Elige una zona" : FichaTresD.botonDeElegir(zonaAgotada: modelo.zonaAgotadaTocada)
        // En la hoja plegada y con letra grande solo cabe el botón; el «desde» ya va en los chips de zona de arriba.
        if let apoyo, !sinMapa, !(embebida && yaEligiendo && Adaptable.esLetraGrande(tamanoDeLetra)) {
            ViewThatFits(in: .horizontal) {
                HStack(alignment: .center, spacing: V4Espacio.s3) {
                    apoyoDePrecio(apoyo, c)
                    Spacer(minLength: V4Espacio.s2)
                    botonElegir(titulo, ancho: false, apagado: yaEligiendo)
                }
                VStack(alignment: .leading, spacing: V4Espacio.s2) {
                    apoyoDePrecio(apoyo, c)
                    botonElegir(titulo, ancho: true, apagado: yaEligiendo)
                }
            }
        } else {
            botonElegir(titulo, ancho: true, apagado: yaEligiendo)
        }
    }

    private func botonElegir(_ titulo: String, ancho: Bool, apagado: Bool = false) -> some View {
        V4Boton(titulo: titulo, estilo: .principal, ancho: ancho, accion: alElegirLugares)
            .disabled(apagado)
            .accessibilityHint(apagado ? "Toca una zona del mapa o de la lista para elegirla" : "Abre el mapa para elegir la zona y los asientos")
            .accessibilityIdentifier("comprar-elige-zona")
    }

    private func apoyoDePrecio(_ apoyo: (arriba: String, abajo: String?), _ c: V4Colores) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(apoyo.abajo == nil ? apoyo.arriba : apoyo.arriba + " · precio final")
                .font(Font.custom(V4Fuente.regular, size: 15, relativeTo: .subheadline))
                .foregroundStyle(c.tx2)
                .lineLimit(2)
            if let abajo = apoyo.abajo {
                Text(abajo)
                    .v4(.cifraL)
                    .foregroundStyle(c.tx)
                    .lineLimit(1)
                    .minimumScaleFactor(0.7)
            }
        }
        .accessibilityElement(children: .combine)
    }

    /// Con zona elegida: el total (se toca para ver de qué se compone) y «Comprar».
    @ViewBuilder
    private func barraDeCompra(_ oferta: Oferta, _ c: V4Colores) -> some View {
        let cantidad: Int = modelo.cantidadEfectiva
        let total: Double = CompradorLogica.totalVisible(oferta, cantidad: cantidad)
        let zonaRotulo: String = CompradorLogica.interpretarZona(oferta).rotulo
        let lugares: String? = modelo.asientosElegidos.isEmpty ? nil : SeleccionAsientos.resumen(modelo.asientosElegidos)
        let apoyo: String = CompradorLogica.apoyoDeCompra(cantidad: cantidad, zona: zonaRotulo, asientos: lugares)
        let lineaApoyo: String = TextoBarraMapa.linea(cantidad: cantidad, zona: zonaRotulo, asientos: modelo.asientosElegidos)
        if embebida, Adaptable.esLetraGrande(tamanoDeLetra) {
            // Con letra grande el total va dentro del botón: arriba de él quedaba tapado por el asa de la hoja.
            comprar(ancho: true, titulo: "Comprar · " + PrecioFicha.texto(total))
        } else if embebida {
            ViewThatFits(in: .horizontal) {
                HStack(alignment: .center, spacing: V4Espacio.s3) {
                    totalYApoyo(total: total, lineaApoyo: lineaApoyo, apoyo: apoyo, c)
                    comprar(ancho: false)
                }
                VStack(alignment: .leading, spacing: V4Espacio.s2) {
                    totalYApoyo(total: total, lineaApoyo: lineaApoyo, apoyo: apoyo, c)
                    comprar(ancho: true)
                }
            }
        } else {
            // Maquetas 84 y 85: «2 boletos · Preferente» con «Ver desglose», el desglose desplegado encima y un solo botón con el total.
            VStack(spacing: V4Espacio.s3) {
                if desgloseAbierto {
                    V4DesgloseEnLinea(lineas: CompradorLogica.lineasDesglose(oferta, cantidad: cantidad))
                        .transition(.opacity)
                }
                ViewThatFits(in: .horizontal) {
                    HStack(alignment: .center, spacing: V4Espacio.s2) {
                        resumenDeLaCompra(lineaApoyo, apoyo: apoyo, total: total, c)
                        Spacer(minLength: V4Espacio.s2)
                        botonDesglose(c)
                    }
                    VStack(alignment: .leading, spacing: V4Espacio.s1) {
                        resumenDeLaCompra(lineaApoyo, apoyo: apoyo, total: total, c)
                        botonDesglose(c)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
                // Con letra grande el botón no repite cuántos boletos (ya lo dice el resumen de arriba): en tres renglones tapaba media ficha.
                comprar(
                    ancho: true,
                    titulo: Adaptable.esLetraGrande(tamanoDeLetra)
                        ? "Comprar · " + PrecioFicha.texto(total)
                        : "Comprar · " + CompraTextos.boletos(cantidad) + " · " + PrecioFicha.texto(total))
            }
            .animation(V4Mov.suave, value: desgloseAbierto)
        }
        if modelo.apartando {
            Text("Apartando tus lugares. A veces verificamos que eres una persona; tarda un momento.")
                .font(V4Rol.meta.font)
                .foregroundStyle(c.tx2)
                .multilineTextAlignment(.center)
        }
    }

    private func resumenDeLaCompra(_ lineaApoyo: String, apoyo: String, total: Double, _ c: V4Colores) -> some View {
        Text(lineaApoyo)
            .font(Font.custom(V4Fuente.regular, size: 15, relativeTo: .subheadline))
            .foregroundStyle(c.tx2)
            .lineLimit(2)
            .multilineTextAlignment(.leading)
            .fixedSize(horizontal: false, vertical: true)
            .accessibilityLabel(CompradorLogica.etiquetaDelTotal(total: total, apoyo: apoyo))
    }

    private func botonDesglose(_ c: V4Colores) -> some View {
        Button {
            Haptica.toque(.light)
            desgloseAbierto.toggle()
        } label: {
            HStack(spacing: V4Espacio.s1) {
                Text(desgloseAbierto ? "Ocultar desglose" : "Ver desglose")
                    .font(V4Rol.etiqueta.font)
                V4Glifo("caret-down", .regular, tam: 14)
                    .rotationEffect(.degrees(desgloseAbierto ? 180 : 0))
            }
            .foregroundStyle(c.goldText)
            .frame(minHeight: V4Espacio.toque)
            .contentShape(Rectangle())
        }
        .buttonStyle(V4EstiloPulsado(hundimiento: 0.97))
        .accessibilityValue(desgloseAbierto ? "Abierto" : "Cerrado")
        .accessibilityHint("Muestra de qué se compone el precio")
        .accessibilityIdentifier("ficha.ver-desglose")
    }

    private func totalYApoyo(total: Double, lineaApoyo: String, apoyo: String, _ c: V4Colores) -> some View {
        Button {
            verDesglose = true
        } label: {
            VStack(alignment: .leading, spacing: 1) {
                HStack(spacing: V4Espacio.s1) {
                    Text(PrecioFicha.texto(total))
                        .v4(.cifraL)
                        .foregroundStyle(c.tx)
                        .lineLimit(1)
                        .minimumScaleFactor(0.7)
                    V4Glifo("info", .regular, tam: 16)
                        .foregroundStyle(c.tx3)
                }
                Text(lineaApoyo)
                    .font(V4Rol.meta.font)
                    .foregroundStyle(c.tx2)
                    .lineLimit(2)
                    .multilineTextAlignment(.leading)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .frame(maxWidth: .infinity, minHeight: V4Espacio.toque, alignment: .leading)
            .contentShape(Rectangle())
        }
        .buttonStyle(V4EstiloPulsado(hundimiento: 0.98))
        .accessibilityLabel(CompradorLogica.etiquetaDelTotal(total: total, apoyo: apoyo))
        .accessibilityHint("Muestra de qué se compone el precio")
    }

    private func comprar(ancho: Bool, titulo: String = "Comprar") -> some View {
        V4Boton(
            titulo: modelo.apartando ? "Apartando…" : titulo, glifo: "ticket",
            estilo: .principal, ancho: ancho, cargando: modelo.apartando
        ) {
            Task { await modelo.apartar(api: sesion.comprador) }
        }
        .accessibilityIdentifier("ficha.apartar")
    }

    /// Lugares ya apartados: cuenta atrás y salida al pago.
    private func apartadoActivo(_ apartado: CompraApartado, _ c: V4Colores) -> some View {
        VStack(spacing: V4Espacio.s2) {
            TimelineView(.periodic(from: Date(), by: 1)) { contexto in
                let restantes: Int? = CompraReloj.segundosRestantes(expiraEn: apartado.expiresAt, ahora: contexto.date)
                cuenta(apartado, restantes, c)
            }
            V4Boton(titulo: "Continuar al pago", glifo: "credit-card") {
                modelo.continuarAlPago()
            }
            V4Boton(titulo: "Elegir otra vez", estilo: .texto, alto: V4Espacio.toque) {
                modelo.olvidarApartado()
            }
        }
    }

    private func cuenta(_ apartado: CompraApartado, _ restantes: Int?, _ c: V4Colores) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: V4Espacio.s2) {
            V4Glifo("clock-countdown", .relleno, tam: 20)
                .foregroundStyle(c.goldText)
            if let restantes {
                Text("Apartado: \(apartado.resumen) · vence en \(CompraReloj.texto(restantes))")
                    .font(V4Rol.etiqueta.font.monospacedDigit())
                    .foregroundStyle(CompraReloj.estaPorVencer(restantes) ? c.bad : c.tx)
            } else {
                Text("Apartado: \(apartado.resumen)")
                    .font(V4Rol.etiqueta.font)
                    .foregroundStyle(c.tx)
            }
        }
        .multilineTextAlignment(.leading)
        .accessibilityElement(children: .combine)
    }
}


// MARK: Desglose desplegado

/// El desglose del precio dentro de la barra de compra (maqueta 85): «2 boletos × $700.00», cargo por servicio, IVA y el total, con las
/// mismas líneas que la hoja de siempre.
struct V4DesgloseEnLinea: View {
    @Environment(\.piel) private var piel
    let lineas: [CompradorLineaDesglose]

    var body: some View {
        let c: V4Colores = piel.v4
        VStack(spacing: V4Espacio.s2) {
            ForEach(0..<lineas.count, id: \.self) { (posicion: Int) in
                let linea: CompradorLineaDesglose = lineas[posicion]
                if linea.esTotal {
                    Rectangle().fill(c.line).frame(height: 1)
                }
                ViewThatFits(in: .horizontal) {
                    HStack(alignment: .firstTextBaseline) {
                        Text(linea.etiqueta)
                            .font(linea.esTotal ? V4Rol.fuerte.font : Font.custom(V4Fuente.regular, size: 15, relativeTo: .subheadline))
                            .foregroundStyle(linea.esTotal ? c.tx : c.tx2)
                        Spacer(minLength: V4Espacio.s3)
                        valor(linea, c)
                    }
                    VStack(alignment: .leading, spacing: 1) {
                        Text(linea.etiqueta)
                            .font(linea.esTotal ? V4Rol.fuerte.font : Font.custom(V4Fuente.regular, size: 15, relativeTo: .subheadline))
                            .foregroundStyle(linea.esTotal ? c.tx : c.tx2)
                        valor(linea, c)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
                .accessibilityElement(children: .combine)
            }
        }
        .padding(V4Espacio.s3)
        .frame(maxWidth: .infinity)
        .background(RoundedRectangle(cornerRadius: V4Radio.md, style: .continuous).fill(c.bg2))
    }

    private func valor(_ linea: CompradorLineaDesglose, _ c: V4Colores) -> some View {
        Text(linea.valor)
            .font(linea.esTotal ? V4Rol.cifraS.font : Font.custom(V4Fuente.medium, size: 15, relativeTo: .subheadline))
            .foregroundStyle(c.tx)
            .monospacedDigit()
            .fixedSize(horizontal: false, vertical: true)
    }
}
