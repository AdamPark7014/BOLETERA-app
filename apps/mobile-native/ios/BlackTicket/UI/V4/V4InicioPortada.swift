import SwiftUI

// La portada de Inicio en iPhone vertical (diseño aprobado por Adam el 25-12-2026): los destacados a sangre, uno por página, con su foto
// grande, el precio y «Ver lugares»; encima, el logo y la ciudad; abajo, montado sobre el borde, tu próximo boleto. Y la tarjeta de cartel
// (foto grande con su fecha y el nombre debajo) que comparten Inicio, Buscar y Guardados. Igual que Android (`V4InicioPortada.kt`).

// MARK: Barra de estado

/// La foto de la portada sigue bajo el reloj: la hora va en blanco y sin velo.
struct V4PortadaBajoElReloj: PreferenceKey {
    static let defaultValue: Bool = false
    static func reduce(value: inout Bool, nextValue: () -> Bool) {
        value = value || nextValue()
    }
}

/// La portada ya se movió: sus textos pasan bajo el reloj y hace falta oscurecer esa franja.
struct V4PortadaDesplazada: PreferenceKey {
    static let defaultValue: Bool = false
    static func reduce(value: inout Bool, nextValue: () -> Bool) {
        value = value || nextValue()
    }
}

/// La franja oscura bajo el reloj mientras la portada se desplaza.
struct V4VeloDePortada: View {
    let activo: Bool

    var body: some View {
        let arriba: CGFloat = MainActor.assumeIsolated { AreaSegura.arriba }
        VStack(spacing: 0) {
            // Opaco: al 94 % el precio y los botones de la portada se leían detrás de la hora.
            V4Negro.marca.frame(height: arriba)
            LinearGradient(colors: [V4Negro.marca, V4Negro.marca.opacity(0)], startPoint: .top, endPoint: .bottom)
                .frame(height: 24)
        }
        .opacity(activo ? 1 : 0)
        .animation(V4Mov.suave, value: activo)
        .allowsHitTesting(false)
        .accessibilityHidden(true)
        .ignoresSafeArea(edges: .top)
    }
}

// MARK: Medidas

enum V4PortadaMedidas {
    /// Lo que el boleto se monta sobre la foto.
    static let montado: CGFloat = 46

    /// El alto de la foto, contando la barra de estado: deja ver el boleto y el principio de lo que sigue en cualquier teléfono.
    static func alto(contenido: CGFloat, arriba: CGFloat, letraGrande: Bool) -> CGFloat {
        if letraGrande { return 680 }
        return min(640, max(500, contenido + arriba - 130))
    }
}

// MARK: Portada

struct V4PortadaDeInicio: View {
    let destacados: [EventoCatalogo]
    let ancho: CGFloat
    let alto: CGFloat
    /// Lo que mide la barra de estado: el logo y la ciudad van debajo de ella.
    let arriba: CGFloat
    let ciudad: String
    let variasCiudades: Bool
    let hayBoleto: Bool
    let ahora: Date
    @Binding var pagina: String?
    let elegirCiudad: () -> Void

    private var pie: CGFloat { hayBoleto ? V4PortadaMedidas.montado + 18 : 22 }
    private var actual: String? { pagina ?? destacados.first?.id }

    var body: some View {
        let forma: UnevenRoundedRectangle = UnevenRoundedRectangle(bottomLeadingRadius: 40, bottomTrailingRadius: 40, style: .continuous)
        ZStack(alignment: .bottomLeading) {
            V4Negro.marca
            ScrollView(.horizontal, showsIndicators: false) {
                LazyHStack(spacing: 0) {
                    ForEach(destacados) { (evento: EventoCatalogo) in
                        V4LaminaDePortada(
                            evento: evento, ancho: ancho, alto: alto,
                            abajo: pie + (destacados.count > 1 ? 24 : 0), ahora: ahora)
                            .id(evento.id)
                    }
                }
                .scrollTargetLayout()
            }
            .scrollTargetBehavior(.paging)
            .scrollPosition(id: $pagina)
            if destacados.count > 1 {
                puntos
                    .padding(.leading, 22)
                    .padding(.bottom, pie)
            }
        }
        .frame(width: ancho, height: alto)
        .overlay(alignment: .top) {
            HStack(spacing: 10) {
                LogoMarca(lado: 48)
                botonDeCiudad
                Spacer(minLength: 0)
            }
            .padding(.horizontal, V4Espacio.margen)
            .padding(.top, arriba + V4Espacio.s2)
        }
        .clipShape(forma)
        .background(
            GeometryReader { (geo: GeometryProxy) in
                Color.clear
                    .preference(key: V4PortadaBajoElReloj.self, value: geo.frame(in: .global).maxY > arriba + 24)
                    .preference(key: V4PortadaDesplazada.self, value: geo.frame(in: .global).minY < -12)
            }
        )
    }

    private var puntos: some View {
        HStack(spacing: 6) {
            ForEach(destacados) { (evento: EventoCatalogo) in
                let activo: Bool = evento.id == actual
                Capsule(style: .continuous)
                    .fill(activo ? V4Oro.c300 : Color.white.opacity(0.4))
                    .frame(width: activo ? 24 : 7, height: 7)
            }
        }
        .animation(V4Mov.suave, value: actual)
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }

    private var botonDeCiudad: some View {
        Button {
            Haptica.toque(.light)
            if variasCiudades { elegirCiudad() }
        } label: {
            HStack(spacing: V4Espacio.s2) {
                V4Glifo("map-pin", .relleno, tam: 18)
                Text(ciudad)
                    .font(V4Rol.fuerte.font)
                    .lineLimit(1)
                if variasCiudades {
                    V4Glifo("caret-down", .negrita, tam: 14)
                }
            }
            .foregroundStyle(Color.white)
            .padding(.horizontal, V4Espacio.s4)
            .frame(minHeight: V4Espacio.toque)
            .background {
                Capsule(style: .continuous).fill(.ultraThinMaterial)
                    .overlay(Capsule(style: .continuous).fill(V4Negro.marca.opacity(0.42)))
                    .overlay(Capsule(style: .continuous).strokeBorder(Color.white.opacity(0.14), lineWidth: 1))
            }
            .contentShape(Capsule(style: .continuous))
        }
        .buttonStyle(V4EstiloPulsado(hundimiento: 0.97))
        .dynamicTypeSize(...DynamicTypeSize.accessibility1)
        .accessibilityLabel("Ciudad: \(ciudad)")
        .accessibilityHint(variasCiudades ? "Cambia la ciudad" : "")
    }
}

/// Una página: la foto entera del evento y, abajo, su nombre, cuándo y dónde, el precio, el corazón y «Ver lugares».
private struct V4LaminaDePortada: View {
    @Environment(\.displayScale) private var escala
    @Environment(\.dynamicTypeSize) private var tamanoDeLetra
    @Environment(\.piel) private var piel
    let evento: EventoCatalogo
    let ancho: CGFloat
    let alto: CGFloat
    let abajo: CGFloat
    let ahora: Date

    private var agotado: Bool { CarteleraLogica.estaAgotado(evento) }

    private var cuando: String {
        let zona: TimeZone = Formato.zonaDelEvento(evento.timezone)
        let lugar: String? = CarteleraFechas.fechas(evento) ?? CompradorLogica.recintoCorto(evento.venueName)
        return [CompradorLogica.diaYHora(evento.startsAt, zona: zona), lugar ?? ""]
            .filter { (t: String) -> Bool in !t.isEmpty }
            .joined(separator: " · ")
    }

    var body: some View {
        ZStack(alignment: .bottom) {
            NavigationLink(value: CarteleraDestino.evento(evento.slug)) {
                ZStack {
                    V4Arte(V4Imagen.fuente(evento, variante: "phone", ancho: ancho, escala: escala), glifo: V4Imagen.glifo(evento))
                    LinearGradient(
                        stops: [
                            .init(color: V4Negro.marca.opacity(0.60), location: 0),
                            .init(color: V4Negro.marca.opacity(0), location: 0.20),
                            .init(color: V4Negro.marca.opacity(0), location: 0.44),
                            .init(color: V4Negro.marca.opacity(0.79), location: 0.72),
                            .init(color: V4Negro.marca.opacity(0.95), location: 1),
                        ],
                        startPoint: .top, endPoint: .bottom)
                }
                .frame(width: ancho, height: alto)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel([evento.title, cuando].filter { (t: String) -> Bool in !t.isEmpty }.joined(separator: ", "))
            .accessibilityHint("Abre el evento")
            VStack(alignment: .leading, spacing: V4Espacio.s2) {
                VStack(alignment: .leading, spacing: V4Espacio.s2) {
                    if let urgencia = CompradorLogica.etiquetaUrgencia(evento, ahora: ahora) {
                        // «Mañana», sin la hora: el renglón del día y la hora va justo debajo del título.
                        Text(V4InicioLogica.urgenciaSinHora(urgencia))
                            .font(Font.custom(V4Fuente.semibold, size: 14, relativeTo: .subheadline))
                            .foregroundStyle(V4Oro.c300)
                            .lineLimit(1)
                    }
                    Text(evento.title)
                        .v4(.display)
                        .foregroundStyle(Color.white)
                        .lineLimit(3)
                        .minimumScaleFactor(0.7)
                        .multilineTextAlignment(.leading)
                    if !cuando.isEmpty {
                        V4Renglones(linea: cuando)
                            .font(V4Rol.cuerpo.font)
                            .foregroundStyle(Color.white.opacity(0.87))
                            .lineLimit(2)
                            .multilineTextAlignment(.leading)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .allowsHitTesting(false)
                .accessibilityHidden(true)
                if Adaptable.esLetraGrande(tamanoDeLetra) {
                    // Con letra grande el botón baja a su propio renglón: al lado del precio no cabría.
                    precioYCorazon
                    boton(ancho: true)
                } else {
                    HStack(spacing: V4Espacio.s3) {
                        precioYCorazon
                        boton(ancho: false)
                    }
                    .padding(.top, V4Espacio.s1)
                }
            }
            .padding(.horizontal, 22)
            .padding(.bottom, abajo)
            .dynamicTypeSize(...DynamicTypeSize.accessibility1)
        }
        .frame(width: ancho, height: alto)
        .environment(\.v4Tinte, V4Tinte(evento: evento, oscuro: piel.v4.oscuro))
    }

    private var precioYCorazon: some View {
        HStack(spacing: V4Espacio.s3) {
            VStack(alignment: .leading, spacing: 0) {
                if agotado {
                    Text("Agotado")
                        .v4(.cifraM)
                        .foregroundStyle(Color.white)
                        .lineLimit(1)
                } else if evento.minPriceAllIn > 0 {
                    Text("desde")
                        .font(V4Rol.etiqueta.font)
                        .foregroundStyle(Color.white.opacity(0.87))
                    Text(PrecioFicha.texto(evento.minPriceAllIn))
                        .font(Font.custom(V4Fuente.anchoBold, size: 24, relativeTo: .title2).monospacedDigit())
                        .foregroundStyle(Color.white)
                        .lineLimit(1)
                        .minimumScaleFactor(0.7)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityElement(children: .combine)
            V4Corazon(eventId: evento.id, titulo: evento.title, lado: 48)
        }
    }

    private func boton(ancho completo: Bool) -> some View {
        NavigationLink(value: CarteleraDestino.evento(evento.slug)) {
            Text(agotado ? "Ver evento" : "Ver lugares")
                .font(V4Rol.fuerte.font)
                .foregroundStyle(V4Negro.marca)
                .lineLimit(1)
                .padding(.horizontal, V4Espacio.s6)
                .frame(maxWidth: completo ? .infinity : nil, minHeight: 54)
                .background(Capsule(style: .continuous).fill(V4Oro.c200))
                .contentShape(Capsule(style: .continuous))
        }
        .buttonStyle(V4EstiloPulsado(hundimiento: 0.96))
        .fixedSize(horizontal: !completo, vertical: false)
        .accessibilityLabel("\(agotado ? "Ver evento" : "Ver lugares"): \(evento.title)")
    }
}

// MARK: Tu próximo boleto

/// El boleto que sigue y, si hay otra función el mismo día, su tarjeta compacta: tocarla los intercambia. La hora corre sola.
struct V4ProximoBoleto: View {
    @Environment(\.displayScale) private var escala
    @Environment(\.piel) private var piel
    @Environment(\.accessibilityReduceMotion) private var sinMovimiento
    @Environment(CompradorNavegacion.self) private var nav
    let eventos: [EventoCatalogo]
    @State private var intercambiado: String?

    var body: some View {
        TimelineView(.everyMinute) { contexto in
            contenido(ahora: contexto.date)
        }
    }

    private func ficha(_ f: V4FuncionConBoleto) -> EventoCatalogo? { V4InicioLogica.evento(id: f.eventoId, en: eventos) }

    private func zona(_ f: V4FuncionConBoleto) -> TimeZone {
        let deLaCartera: String? = nav.carteras.first(where: { (w: Wallet) -> Bool in w.event.id == f.eventoId })?.event.timezone
        return V4InicioBoletoLogica.zona(ficha(f)?.timezone ?? deLaCartera)
    }

    @ViewBuilder
    private func contenido(ahora: Date) -> some View {
        let funciones: [V4FuncionConBoleto] = V4InicioBoletoLogica.funciones(carteras: nav.carteras, ahora: ahora)
        if let primera = funciones.first,
            let seleccion = V4InicioBoletoLogica.seleccionar(funciones, intercambiado: intercambiado, zona: zona(primera)) {
            VStack(alignment: .leading, spacing: V4Espacio.s3) {
                tarjeta(seleccion.principal, ahora: ahora)
                if let otro = seleccion.mismoDia.first {
                    otroDelDia(otro, de: seleccion, ahora: ahora)
                }
            }
        }
    }

    private func tarjeta(_ f: V4FuncionConBoleto, ahora: Date) -> some View {
        let evento: EventoCatalogo? = ficha(f)
        let detalle: String = [f.recinto ?? "", CompradorBoletosLogica.textoBoletos(f.boletos)]
            .filter { (t: String) -> Bool in !t.isEmpty }
            .joined(separator: " · ")
        return V4BoletoEnInicio(
            titulo: f.titulo,
            cuando: V4InicioBoletoLogica.renglonDeCuando(f.inicio, ahora: ahora, zona: zona(f)),
            detalle: detalle,
            fuente: evento.map { (e: EventoCatalogo) -> V4ArteFuente in V4Imagen.fuente(e, variante: "icon", ancho: 80, escala: escala) } ?? .ninguna,
            glifo: V4Imagen.glifo(evento),
            alAbrirQR: { nav.irABoletos(abrirEvento: f.eventoId, boleto: f.boletoQrId) })
            .environment(\.v4Tinte, V4Tinte(evento: evento, oscuro: piel.v4.oscuro))
    }

    @ViewBuilder
    private func otroDelDia(_ otro: V4FuncionConBoleto, de seleccion: V4SeleccionDeInicio, ahora: Date) -> some View {
        let principal: V4FuncionConBoleto = seleccion.principal
        let evento: EventoCatalogo? = ficha(otro)
        let suZona: TimeZone = zona(otro)
        let dias: Int = principal.inicio.map { (d: Date) -> Int in V4InicioBoletoLogica.dias(inicio: d, ahora: ahora, zona: zona(principal)) } ?? 1
        let mas: Int = seleccion.mismoDia.count - 1
        V4OtroEventoDelDia(
            rotulo: V4InicioBoletoLogica.rotuloDelOtroEvento(principal: principal, otro: otro, esHoy: dias <= 0),
            funcion: otro,
            hora: otro.inicio.map { (d: Date) -> String in V4InicioLogica.formatear("HH:mm", d, zona: suZona) } ?? "",
            fuente: evento.map { (e: EventoCatalogo) -> V4ArteFuente in V4Imagen.fuente(e, variante: "icon", ancho: 52, escala: escala) } ?? .ninguna,
            glifo: V4Imagen.glifo(evento)
        ) {
            withAnimation(sinMovimiento ? nil : .easeInOut(duration: 0.22)) { intercambiado = otro.id }
        }
        if mas > 0 {
            Button {
                Haptica.toque(.light)
                nav.irABoletos()
            } label: {
                V4Chip(texto: "+\(mas) más \(dias <= 0 ? "hoy" : "ese día")", tono: .oro)
                    .frame(minHeight: V4Espacio.toqueMinimo)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Ver en Boletos \(mas) \(mas == 1 ? "evento más" : "eventos más") de ese día")
        }
    }
}

/// El boleto negro con su talón: foto, cuándo, nombre y cuántos boletos; toda la tarjeta abre el código.
struct V4BoletoEnInicio: View {
    @Environment(\.dynamicTypeSize) private var tamanoDeLetra
    let titulo: String
    let cuando: String
    let detalle: String
    let fuente: V4ArteFuente
    let glifo: String
    let alAbrirQR: () -> Void

    /// Lo que mide el talón de «Abrir QR».
    private let talon: CGFloat = 98

    var body: some View {
        let forma: RoundedRectangle = RoundedRectangle(cornerRadius: 26, style: .continuous)
        Button {
            Haptica.toque(.light)
            alAbrirQR()
        } label: {
            HStack(spacing: 0) {
                V4Arte(fuente, glifo: glifo)
                    .frame(width: 72, height: 80)
                    .clipShape(RoundedRectangle(cornerRadius: V4Radio.md, style: .continuous))
                    .padding(.leading, V4Espacio.s3)
                VStack(alignment: .leading, spacing: 2) {
                    if !cuando.isEmpty {
                        V4Renglones(linea: cuando)
                            .font(Font.custom(V4Fuente.semibold, size: 14, relativeTo: .subheadline))
                            .foregroundStyle(V4Oro.c300)
                            .lineLimit(2)
                    }
                    Text(titulo)
                        .v4(.cifraS)
                        .foregroundStyle(Color.white)
                        .lineLimit(2)
                    if !detalle.isEmpty {
                        V4Renglones(linea: detalle)
                            .font(V4Rol.meta.font)
                            .foregroundStyle(Color.white.opacity(0.78))
                            .lineLimit(2)
                    }
                }
                .multilineTextAlignment(.leading)
                .padding(.horizontal, 14)
                .padding(.vertical, V4Espacio.s3)
                .frame(maxWidth: .infinity, alignment: .leading)
                VStack(spacing: 5) {
                    V4Glifo("qr-code", .regular, tam: 34)
                    Text("Abrir QR")
                        .font(Font.custom(V4Fuente.semibold, size: 13, relativeTo: .footnote))
                        .lineLimit(2)
                        .multilineTextAlignment(.center)
                }
                .foregroundStyle(V4Oro.c300)
                .frame(width: talon)
                .frame(maxHeight: .infinity)
                .overlay(alignment: .leading) {
                    V4PunteoVertical()
                        .stroke(Color.white.opacity(0.25), style: StrokeStyle(lineWidth: 1.5, dash: [5, 4]))
                        .frame(width: 1.5)
                        .padding(.vertical, 14)
                }
            }
            .fixedSize(horizontal: false, vertical: true)
            .frame(minHeight: 104)
            .background {
                ZStack {
                    V4Negro.marca
                    LinearGradient(colors: [V4Oro.c700.opacity(0.28), V4Oro.c700.opacity(0)], startPoint: .leading, endPoint: .trailing)
                }
            }
            .clipShape(forma)
            .overlay(forma.strokeBorder(V4Oro.c400.opacity(0.3), lineWidth: 1))
            // Las dos muescas del talón recortan la tarjeta: se ve lo que hay detrás, sea foto o fondo.
            .overlay(alignment: .topTrailing) { muesca.offset(x: 9 - talon, y: -9) }
            .overlay(alignment: .bottomTrailing) { muesca.offset(x: 9 - talon, y: 9) }
            .compositingGroup()
            .shadow(color: V4Sombra.tinta(0.35), radius: 16, x: 0, y: 10)
            .contentShape(forma)
        }
        .buttonStyle(V4EstiloPulsado(hundimiento: 0.98))
        .dynamicTypeSize(...DynamicTypeSize.accessibility1)
        .accessibilityElement(children: .ignore)
        .accessibilityAddTraits(.isButton)
        .accessibilityLabel((["Abrir QR", titulo, cuando, detalle].filter { (t: String) -> Bool in !t.isEmpty }).joined(separator: ", "))
        .accessibilityIdentifier("inicio.abrir-qr")
    }

    private var muesca: some View {
        Circle().fill(Color.black).frame(width: 18, height: 18).blendMode(.destinationOut)
    }
}

private struct V4PunteoVertical: Shape {
    func path(in rect: CGRect) -> Path {
        var p = Path()
        p.move(to: CGPoint(x: rect.midX, y: rect.minY))
        p.addLine(to: CGPoint(x: rect.midX, y: rect.maxY))
        return p
    }
}

// MARK: Tarjeta de cartel

/// La foto con su fecha y su corazón, el nombre debajo y lo que cada pantalla ponga al pie. El corazón queda FUERA del enlace: tocarlo no
/// abre el evento.
struct V4CartelConPie<Pie: View>: View {
    @Environment(\.piel) private var piel
    let eventId: String
    let slug: String
    let titulo: String
    let fuente: V4ArteFuente
    let glifo: String
    /// «5» y «mar»; `nil` sin fecha.
    let fecha: (dia: String, mes: String)?
    var apagado = false
    var alto: CGFloat = 212
    /// Cómo se abre el evento; `nil` = la ruta de la cartelera.
    var abrir: (() -> Void)? = nil
    @ViewBuilder var pie: () -> Pie

    var body: some View {
        Group {
            if let abrir {
                Button(action: abrir) { tarjeta }
            } else {
                NavigationLink(value: CarteleraDestino.evento(slug)) { tarjeta }
            }
        }
        .buttonStyle(V4EstiloPulsado(hundimiento: 0.98))
        .accessibilityElement(children: .combine)
        .accessibilityHint("Abre el evento")
        .overlay(alignment: .topTrailing) {
            V4Corazon(eventId: eventId, titulo: titulo, lado: 46).padding(V4Espacio.s2)
        }
        .accessibilityElement(children: .contain)
    }

    private var tarjeta: some View {
        let c: V4Colores = piel.v4
        let forma: RoundedRectangle = RoundedRectangle(cornerRadius: 26, style: .continuous)
        return VStack(alignment: .leading, spacing: 11) {
            V4Arte(fuente, glifo: glifo)
                .frame(maxWidth: .infinity)
                .frame(height: alto)
                .opacity(apagado ? 0.55 : 1)
                .clipShape(forma)
                .overlay {
                    if c.oscuro { forma.strokeBorder(c.line, lineWidth: 1) }
                }
                .overlay(alignment: .topLeading) {
                    if let fecha { V4CuadroDeFecha(dia: fecha.dia, mes: fecha.mes).padding(V4Espacio.s3) }
                }
            VStack(alignment: .leading, spacing: 2) {
                Text(titulo)
                    .v4(.cifraS)
                    .foregroundStyle(c.tx)
                    .lineLimit(2)
                    .multilineTextAlignment(.leading)
                pie()
            }
            .padding(.horizontal, V4Espacio.s1)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .contentShape(Rectangle())
    }
}

/// «5 mar» en un cuadro claro sobre la foto.
struct V4CuadroDeFecha: View {
    let dia: String
    let mes: String

    var body: some View {
        VStack(spacing: 0) {
            Text(dia)
                .font(Font.custom(V4Fuente.anchoBold, size: 22, relativeTo: .title3))
            Text(mes.lowercased())
                .font(Font.custom(V4Fuente.semibold, size: 13, relativeTo: .footnote))
        }
        .lineLimit(1)
        .foregroundStyle(V4Negro.marca)
        .dynamicTypeSize(...DynamicTypeSize.xLarge)
        .frame(minWidth: 50)
        .padding(.top, 5)
        .padding(.bottom, 6)
        .background(RoundedRectangle(cornerRadius: 15, style: .continuous).fill(Color.white.opacity(0.94)))
        .fixedSize()
        .accessibilityElement(children: .combine)
    }
}

/// El cartel de un evento de la cartelera: al pie, dónde y desde cuánto.
struct V4TarjetaDeCartel: View {
    @Environment(\.piel) private var piel
    @Environment(\.displayScale) private var escala
    let evento: EventoCatalogo
    /// El ancho al que se pide la foto (la tarjeta toma el que le den).
    var ancho: CGFloat = 200
    var alto: CGFloat = 212
    /// Por qué sale en «Para ti»; `nil` en el resto de la cartelera.
    var motivo: String? = nil
    /// Abre «Lo ves porque».
    var alOpciones: (() -> Void)? = nil

    var body: some View {
        let c: V4Colores = piel.v4
        let agotado: Bool = CarteleraLogica.estaAgotado(evento)
        let lugar: String? = CarteleraFechas.fechas(evento) ?? CompradorLogica.recintoCorto(evento.venueName) ?? evento.city
        V4CartelConPie(
            eventId: evento.id, slug: evento.slug, titulo: evento.title,
            fuente: V4Imagen.fuente(evento, variante: "card", ancho: ancho, escala: escala),
            glifo: V4Imagen.glifo(evento),
            fecha: CompradorBoletosLogica.diaYMes(evento.startsAt, zonaId: evento.timezone),
            apagado: agotado, alto: alto
        ) {
            if let lugar, !lugar.isEmpty {
                Text(lugar)
                    .font(Font.custom(V4Fuente.regular, size: 14, relativeTo: .subheadline))
                    .foregroundStyle(c.tx2)
                    .lineLimit(1)
            }
            if agotado {
                Text("Agotado")
                    .font(Font.custom(V4Fuente.semibold, size: 14, relativeTo: .subheadline))
                    .foregroundStyle(c.warn)
            } else if evento.minPriceAllIn > 0 {
                HStack(alignment: .firstTextBaseline, spacing: 5) {
                    Text("desde")
                        .font(Font.custom(V4Fuente.regular, size: 14, relativeTo: .subheadline))
                        .foregroundStyle(c.tx2)
                    Text(PrecioFicha.texto(evento.minPriceAllIn))
                        .font(Font.custom(V4Fuente.anchoBold, size: 16, relativeTo: .headline).monospacedDigit())
                        .foregroundStyle(c.tx)
                        .lineLimit(1)
                        .minimumScaleFactor(0.7)
                }
            }
            if let motivo {
                Text(motivo)
                    .font(Font.custom(V4Fuente.semibold, size: 14, relativeTo: .subheadline))
                    .foregroundStyle(c.goldText)
                    .lineLimit(2)
                    .multilineTextAlignment(.leading)
            }
        }
        .overlay(alignment: .topTrailing) {
            if let alOpciones {
                Button(action: alOpciones) {
                    V4Glifo("dots-three", .negrita, tam: 22)
                        .foregroundStyle(Color.white)
                        .frame(width: 38, height: 38)
                        .background(Circle().fill(Color.black.opacity(0.42)))
                        .frame(width: V4Espacio.toque, height: V4Espacio.toque)
                        .contentShape(Rectangle())
                }
                .buttonStyle(V4EstiloPulsado(hundimiento: 0.92))
                .accessibilityLabel("Por qué lo ves")
                .accessibilityValue(evento.title)
                .accessibilityIdentifier("gustos.por-que")
                // Abajo de la foto, para no encimarse con el corazón de arriba.
                .padding(.top, alto - V4Espacio.toque - V4Espacio.s1)
                .padding(.trailing, V4Espacio.s1)
            }
        }
        .environment(\.v4Tinte, V4Tinte(evento: evento, oscuro: c.oscuro))
    }
}

/// Cuántos carteles caben por renglón: dos en el teléfono, tres con más ancho y uno con la letra más grande.
enum V4Cuadricula {
    static func porRenglon(ancho: CGFloat, escalaDeLetra: CGFloat) -> Int {
        if escalaDeLetra >= 1.5 { return 1 }
        return ancho >= 600 ? 3 : 2
    }

    static func columnas(ancho: CGFloat, escalaDeLetra: CGFloat) -> [GridItem] {
        Array(
            repeating: GridItem(.flexible(), spacing: V4Espacio.s3, alignment: .top),
            count: porRenglon(ancho: ancho, escalaDeLetra: escalaDeLetra))
    }
}
