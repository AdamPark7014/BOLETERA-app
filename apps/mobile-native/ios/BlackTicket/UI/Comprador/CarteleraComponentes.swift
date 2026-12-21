import SwiftUI

// Piezas compartidas de Inicio, Buscar, la ficha del evento y la página del artista:
// cartel con su tinta, tarjeta de evento, cartel destacado y chips de categoría.

/// A dónde se navega desde la cartelera y la búsqueda (los resuelve la pila de cada pestaña).
enum CarteleraDestino: Hashable {
    case evento(String)
    case artista(String)
}

/// Resuelve un destino de la cartelera a su pantalla.
struct CarteleraDestinoVista: View {
    let destino: CarteleraDestino

    var body: some View {
        switch destino {
        case .evento(let slug):
            EventoDetalleView(slug: slug)
        case .artista(let slug):
            ArtistaView(slug: slug)
        }
    }
}

/// Color propio de cada categoría: los íconos nunca van en gris.
enum CarteleraEstilo {
    static func color(_ categoria: String?) -> Color {
        switch (categoria ?? "").uppercased() {
        case "MUSIC": return BtAccion.marca
        case "SPORTS": return BtAccion.marca
        case "THEATER": return BtAccion.marca
        case "COMEDY": return BtAccion.marca
        case "FESTIVAL": return BtAccion.marca
        case "FAMILY": return BtAccion.marca
        case "CONFERENCE": return BtAccion.marca
        case "ARTS": return BtAccion.marca
        default: return BtAccion.marca
        }
    }
}

// MARK: Cartel

/// Cartel de un evento: la imagen sobre una tinta por categoría, así nunca queda un hueco gris
/// mientras carga o si el evento no tiene imagen. El tamaño lo pone quien lo usa.
struct CarteleraCartel: View {
    @Environment(\.piel) private var piel
    let url: URL?
    let categoria: String?
    let id: String
    /// El ícono de la categoría cuando no hay imagen (o mientras carga). Un evento agotado no lo lleva: «Agotado» ya lo dice
    /// su etiqueta y el cartel solo se atenúa (COMP-R5-01).
    var conGlifo = true
    /// El título del evento: su inicial es el monograma del cartel sin imagen (sistema v2).
    var titulo = ""

    var body: some View {
        if piel.v2 {
            ZStack {
                BtCartelReserva(id: id, titulo: titulo)
                if let url {
                    AsyncImage(url: url) { (fase: AsyncImagePhase) in
                        switch fase {
                        case .success(let imagen):
                            imagen.resizable().scaledToFill()
                        default:
                            Color.clear
                        }
                    }
                }
            }
        } else {
            clasico
        }
    }

    private var clasico: some View {
        let tinta: CarteleraTinta = CarteleraLogica.tinta(categoria: categoria, id: id)
        return ZStack {
            LinearGradient(
                colors: [Color(hex: tinta.claro), Color(hex: tinta.oscuro)],
                startPoint: .topLeading,
                endPoint: .bottomTrailing
            )
            if let url {
                AsyncImage(url: url) { (fase: AsyncImagePhase) in
                    switch fase {
                    case .success(let imagen):
                        imagen.resizable().scaledToFill()
                    default:
                        // Mientras carga o si falla, el ícono de la categoría. Con la imagen puesta ya no se dibuja debajo:
                        // se transparentaba y quedaba un «boleto fantasma» sobre la foto (COMP-R5-01).
                        glifo
                    }
                }
            } else {
                glifo
            }
        }
    }

    /// El ícono de la categoría, solo para cuando no hay imagen.
    @ViewBuilder
    private var glifo: some View {
        if conGlifo {
            IconoBT(CategoriaEvento.icono(categoria), tam: 37)
                .font(.system(size: 34, weight: .semibold))
                .foregroundStyle(piel.acento.opacity(0.8))
                .accessibilityHidden(true)
        } else {
            Color.clear
        }
    }
}

// MARK: Una línea con ícono de color

struct CarteleraDato: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    let icono: String
    let color: Color
    let texto: String
    var tamano: CGFloat = 14

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 6) {
            IconoBT(icono, tam: piel.v2 ? 16 : 20)
                .foregroundStyle(piel.v2 ? piel.tintaSuave : color)
                .frame(width: 18)
                .accessibilityHidden(true)
            // Fechas, horas y precios van en Archivo con cifras tabulares; con letra grande la línea crece, no se corta.
            Text(texto)
                .font(Tipografia.cifra(tamano, .regular))
                .foregroundStyle(piel.tintaSuave)
                .lineLimit(Adaptable.esLetraGrande(tamanoLetra) ? nil : 2)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}

// MARK: Tarjeta de la lista

struct CarteleraTarjeta: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    @Environment(\.medidasComprador) private var medidas
    let evento: EventoCatalogo

    var body: some View {
        HStack(alignment: .top, spacing: 14) {
            cartel
            textos
        }
        .tarjeta(piel, relleno: 12)
        .accessibilityElement(children: .combine)
        .accessibilityHint("Abre el evento")
    }

    /// El cartel. Si el evento está agotado, SOLO el cartel se atenúa (más oscuro y con menos color): el texto y las etiquetas
    /// quedan a opacidad plena para leerse a 4.5:1 o más (COMP-R5-01).
    private var cartel: some View {
        let agotado: Bool = CarteleraLogica.estaAgotado(evento)
        return CarteleraCartel(
            url: Configuracion.urlImagen(evento.image), categoria: evento.category, id: evento.id, conGlifo: !agotado,
            titulo: evento.title
        )
        .frame(width: 92, height: 124)
        .saturation(agotado ? 0.35 : 1)
        .overlay {
            if agotado { Color.black.opacity(0.45) }
        }
        .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
    }

    private var textos: some View {
        VStack(alignment: .leading, spacing: 6) {
            // Las etiquetas van en un flujo: si no caben juntas, la segunda baja entera a otro renglón (no se parte en dos).
            CompradorFlujo {
                InsigniaLegible(
                    texto: CategoriaEvento.nombre(evento.category),
                    hex: CarteleraChipLegible.hexCategoria(evento.category),
                    tamano: 12
                )
                if let urgencia = CompradorLogica.etiquetaUrgencia(evento, ahora: Date()), urgencia != "Agotado" {
                    InsigniaLegible(texto: urgencia, hex: HexModulo.ambar, tamano: 12)
                }
            }
            // En un panel ancho (iPad) el texto sube de escalón: título 20 y datos a 16 pt, no 16 y 14 (COMP-R6-01).
            Text(evento.title)
                .font(Tipografia.texto(TabletaRonda8.tituloTarjeta(ancho: medidas.ancho), .bold))
                .foregroundStyle(piel.tinta)
                .lineLimit(Adaptable.esLetraGrande(tamanoLetra) ? nil : 2)
                .fixedSize(horizontal: false, vertical: true)
                .multilineTextAlignment(.leading)
            CarteleraDato(
                icono: "calendar", color: BtAccion.marca, texto: fechaTexto,
                tamano: TabletaRonda8.fecha(ancho: medidas.ancho)
            )
            let lugar: String = CarteleraLogica.lugar(evento)
            if !lugar.isEmpty {
                CarteleraDato(
                    icono: "mappin.and.ellipse", color: BtAccion.marca, texto: lugar,
                    tamano: TabletaRonda8.apoyo(ancho: medidas.ancho)
                )
            }
            Spacer(minLength: 0)
            precio
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    /// «Sáb 20 dic · 20:30»; si la fecha no se puede leer, lo que mande el API.
    private var fechaTexto: String {
        let texto: String = CompradorLogica.diaYHora(evento.startsAt, zona: Formato.zonaDelEvento(evento.timezone))
        return texto.isEmpty ? Formato.fechaHora(evento.startsAt, zona: Formato.zonaDelEvento(evento.timezone)) : texto
    }

    @ViewBuilder
    private var precio: some View {
        if CarteleraLogica.estaAgotado(evento) {
            InsigniaLegible(texto: "Agotado", hex: piel.hex.peligro, tamano: 12)
        } else if let desde = CarteleraLogica.desdeTexto(evento) {
            // v2: el precio va en blanco (el oro es solo para la acción).
            Text(desde)
                .font(Tipografia.cifra(16))
                .foregroundStyle(piel.v2 ? piel.tinta : piel.acento)
        }
    }
}

// MARK: Tarjeta de carril

/// Tarjeta vertical de los carriles de Inicio: cartel, etiqueta de urgencia, título y «Vie 19 · Arena CDMX».
struct CarteleraTarjetaCompacta: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    let evento: EventoCatalogo
    /// El ancho lo pone quien la usa con `Adaptable.anchoTarjeta`: crece con la letra para que «desde $982.80» quepa.
    var ancho: CGFloat = Adaptable.anchoTarjeta(.large)

    var body: some View {
        if piel.v2 { v2 } else { clasica }
    }

    // MARK: v2: cartel 3:4 con la fecha en vidrio, título, lugar y el precio en blanco

    /// «SÁB 20 DIC» sacado de «Sáb 20 dic · 20:30».
    private var fechaCorta: String {
        let completa: String = CompradorLogica.diaYHora(evento.startsAt, zona: Formato.zonaDelEvento(evento.timezone))
        let dia: String = completa.components(separatedBy: " · ").first ?? completa
        return dia.uppercased()
    }

    private var v2: some View {
        let agotado: Bool = CarteleraLogica.estaAgotado(evento)
        return VStack(alignment: .leading, spacing: Esp.s) {
            CarteleraCartel(
                url: Configuracion.urlImagen(evento.image), categoria: evento.category, id: evento.id,
                conGlifo: false, titulo: evento.title
            )
            .frame(width: ancho, height: ancho * 4 / 3)
            .saturation(agotado ? 0.35 : 1)
            .overlay { if agotado { Color.black.opacity(0.45) } }
            .overlay(alignment: .topLeading) {
                if !fechaCorta.isEmpty {
                    Text(fechaCorta)
                        .font(BtFuente.captionSemibold)
                        .tracking(0.4)
                        .foregroundStyle(Color.white)
                        .padding(.horizontal, 10)
                        .padding(.vertical, 5)
                        .btVidrio()
                        .padding(Esp.s)
                }
            }
            .overlay(alignment: .bottomLeading) {
                if let urgencia = CompradorLogica.etiquetaUrgencia(evento, ahora: Date()) {
                    EtiquetaUrgencia(texto: urgencia).padding(Esp.s)
                }
            }
            .clipShape(RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous).stroke(piel.bt.hairline, lineWidth: 1))
            Text(evento.title)
                .btRol(BtLetra.subhead)
                .foregroundStyle(piel.tinta)
                .lineLimit(Adaptable.esLetraGrande(tamanoLetra) ? 4 : 2, reservesSpace: true)
                .fixedSize(horizontal: false, vertical: true)
                .multilineTextAlignment(.leading)
                .frame(width: ancho, alignment: .leading)
            let lugar: String = CarteleraLogica.lugar(evento)
            if !lugar.isEmpty {
                Text(lugar)
                    .btRol(BtLetra.callout)
                    .foregroundStyle(piel.tintaSuave)
                    .lineLimit(Adaptable.esLetraGrande(tamanoLetra) ? 3 : 1)
                    .fixedSize(horizontal: false, vertical: true)
                    .multilineTextAlignment(.leading)
                    .frame(width: ancho, alignment: .leading)
            }
            if agotado {
                Text("Agotado")
                    .btRol(BtLetra.callout)
                    .foregroundStyle(piel.peligro)
            } else if let desde = CarteleraLogica.desdeTexto(evento) {
                Text(desde)
                    .font(BtFuente.calloutSemibold.monospacedDigit())
                    .foregroundStyle(piel.tinta)
            }
        }
        .frame(width: ancho, alignment: .leading)
        .accessibilityElement(children: .combine)
        .accessibilityHint("Abre el evento")
    }

    private var clasica: some View {
        VStack(alignment: .leading, spacing: Esp.s) {
            CarteleraCartel(url: Configuracion.urlImagen(evento.image), categoria: evento.category, id: evento.id)
                .frame(width: ancho, height: ancho * 4 / 3)
                .overlay(alignment: .topLeading) {
                    if let urgencia = CompradorLogica.etiquetaUrgencia(evento, ahora: Date()) {
                        EtiquetaUrgencia(texto: urgencia)
                            .padding(Esp.s)
                    }
                }
                .clipShape(RoundedRectangle(cornerRadius: Radio.boton, style: .continuous))
                .overlay(
                    RoundedRectangle(cornerRadius: Radio.boton, style: .continuous).stroke(piel.borde, lineWidth: 1)
                )
            // El título reserva sus renglones: así el precio cae en la misma línea en todas las tarjetas del carril, tenga
            // el título uno o dos renglones (COMP-R4).
            Text(evento.title)
                .font(Tipo.cuerpoNegrita)
                .foregroundStyle(piel.tinta)
                .lineLimit(Adaptable.esLetraGrande(tamanoLetra) ? 4 : 2, reservesSpace: true)
                .fixedSize(horizontal: false, vertical: true)
                .multilineTextAlignment(.leading)
                .frame(width: ancho, alignment: .leading)
            Text(CompradorLogica.lineaTarjeta(evento))
                .font(Tipografia.cifra(14, .regular))
                .foregroundStyle(piel.tintaSuave)
                .lineLimit(Adaptable.esLetraGrande(tamanoLetra) ? 3 : 1)
                .fixedSize(horizontal: false, vertical: true)
                .multilineTextAlignment(.leading)
                .frame(width: ancho, alignment: .leading)
            if let desde = CarteleraLogica.desdeTexto(evento) {
                Text(desde)
                    .font(Tipografia.cifra(14))
                    .foregroundStyle(piel.acento)
            }
        }
        .frame(width: ancho, alignment: .leading)
        .accessibilityElement(children: .combine)
        .accessibilityHint("Abre el evento")
    }
}

/// Etiqueta sobre el cartel («Hoy 20:00», «Agotado», «Venta abre mañana 11:00»): legible sobre cualquier imagen.
struct EtiquetaUrgencia: View {
    @Environment(\.piel) private var piel
    let texto: String

    var body: some View {
        if piel.v2 {
            // v2: vidrio con letra de estado (rojo si está agotado, oro si apura), nunca un relleno macizo sobre el cartel.
            Text(texto)
                .font(BtFuente.captionSemibold)
                .foregroundStyle(texto == "Agotado" ? BtTemas.noche.danger : BtTemas.noche.goldText)
                .lineLimit(1)
                .padding(.horizontal, 10)
                .padding(.vertical, 5)
                .btVidrio()
        } else {
            Text(texto)
                .font(Tipo.etiquetaNegrita)
                .foregroundStyle(texto == "Agotado" ? Color.white : Color.black)
                .lineLimit(1)
                .padding(.horizontal, Esp.s)
                .padding(.vertical, Esp.mini)
                .background(texto == "Agotado" ? piel.peligroRelleno : piel.acento, in: Capsule())
        }
    }
}

// MARK: Cartel grande

/// El evento que va grande arriba de la cartelera.
struct CarteleraDestacado: View {
    @Environment(\.piel) private var piel
    let evento: EventoCatalogo
    /// «Hoy 20:00», «Agotado»… sobre el cartel; `nil` si no hay nada que apurar.
    var etiqueta: String? = nil
    /// Lo pone quien la usa con `Adaptable.altoHeroe` (crece con la letra); por omisión, el de letra normal.
    var alto: CGFloat = Adaptable.altoHeroe(.large)
    /// v2 a todo el ancho: sin esquinas arriba, el cartel sube bajo la barra de estado (`superior` es lo que mide esa barra).
    var sangrado = false
    var superior: CGFloat = 0
    @Environment(\.dynamicTypeSize) private var tamanoLetra

    private var grande: Bool { Adaptable.esLetraGrande(tamanoLetra) }

    var body: some View {
        if piel.v2 { heroeV2 } else { clasico }
    }

    // MARK: v2

    /// «SÁB 20 DIC · 20:30» (la fecha del evento) para la línea de oro; si hay una urgencia («Hoy 20:00») va esa.
    private var sobreTitulo: String {
        let zona: TimeZone = Formato.zonaDelEvento(evento.timezone)
        let fecha: String = CompradorLogica.diaYHora(evento.startsAt, zona: zona).isEmpty
            ? Formato.fechaHora(evento.startsAt, zona: zona)
            : CompradorLogica.diaYHora(evento.startsAt, zona: zona)
        return fecha.uppercased()
    }

    private var heroeV2: some View {
        let agotado: Bool = CarteleraLogica.estaAgotado(evento)
        let n = BtTemas.noche
        let forma = UnevenRoundedRectangle(
            topLeadingRadius: sangrado ? 0 : BtRadio.lg, bottomLeadingRadius: BtRadio.lg,
            bottomTrailingRadius: BtRadio.lg, topTrailingRadius: sangrado ? 0 : BtRadio.lg, style: .continuous
        )
        return Color.clear
            .frame(maxWidth: .infinity)
            .frame(height: alto + superior)
            .overlay {
                CarteleraCartel(
                    url: Configuracion.urlImagen(evento.image), categoria: evento.category, id: evento.id,
                    conGlifo: false, titulo: evento.title
                )
                .saturation(agotado ? 0.4 : 1)
            }
            .overlay(alignment: .bottom) {
                // Un velo de abajo hacia arriba: el título y el precio siempre se leen, sea cual sea el cartel.
                LinearGradient(
                    stops: [
                        Gradient.Stop(color: Color.black.opacity(0), location: 0),
                        Gradient.Stop(color: Color.black.opacity(0.55), location: 0.45),
                        Gradient.Stop(color: Color.black.opacity(0.94), location: 1),
                    ],
                    startPoint: .top, endPoint: .bottom
                )
                .frame(height: (alto + superior) * 0.78)
                .allowsHitTesting(false)
            }
            .overlay(alignment: .bottomLeading) { textosV2(agotado: agotado, n: n) }
            .clipShape(forma)
            .accessibilityElement(children: .combine)
            .accessibilityHint("Abre el evento")
    }

    /// El bloque de texto del cartel. Con letra de accesibilidad crece y, anclado abajo, subía bajo el chip de ciudad y la lupa
    /// (en 375 pt tapaban «HOY 05:25» y la primera línea del título). Por eso arriba se reserva la barra de estado y el
    /// renglón de chips (`superior` + 60 pt) y el bloque prueba tres versiones, de la completa a la compacta, y se queda con
    /// la primera que cabe en lo que queda. En letra normal siempre cabe la completa.
    private func textosV2(agotado: Bool, n: BtColores) -> some View {
        ViewThatFits(in: .vertical) {
            bloqueV2(agotado: agotado, n: n, nivel: 0)
            bloqueV2(agotado: agotado, n: n, nivel: 1)
            bloqueV2(agotado: agotado, n: n, nivel: 2)
        }
        .padding(.horizontal, BtEspacio.margen)
        .padding(.bottom, 30)
        .padding(.top, 60 + superior)
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    /// `nivel` 0: completo. 1: el lugar en un solo renglón. 2: sin el lugar y con el título en dos renglones como mucho.
    private func bloqueV2(agotado: Bool, n: BtColores, nivel: Int) -> some View {
        VStack(alignment: .leading, spacing: nivel == 0 ? Esp.s : Esp.mini) {
            Text(agotado ? "AGOTADO" : (etiqueta.map { (e: String) -> String in e.uppercased() } ?? sobreTitulo))
                .btRol(BtLetra.overline)
                .foregroundStyle(agotado ? n.danger : n.gold)
                .lineLimit(nivel == 0 ? 2 : 1)
            Text(evento.title)
                .btRol(BtLetra.hero)
                .foregroundStyle(n.text1)
                .lineLimit(nivel == 2 ? 2 : (grande ? 5 : 3))
                .minimumScaleFactor(nivel == 2 ? 0.55 : (grande ? 0.7 : 0.75))
                .multilineTextAlignment(.leading)
                .fixedSize(horizontal: false, vertical: true)
            let lugar: String = CarteleraLogica.lugar(evento)
            if !lugar.isEmpty && nivel < 2 {
                // Con letra grande el lugar baja de renglón: «Ciudad de M…» cortado era COMP-06. Si aun así no cabe, un renglón.
                Text(lugar)
                    .btRol(BtLetra.callout)
                    .foregroundStyle(n.text2)
                    .lineLimit(grande && nivel == 0 ? nil : 1)
                    .fixedSize(horizontal: false, vertical: true)
            }
            if !agotado {
                // El precio en blanco y UN botón de oro: lo que se hace, no lo que se paga.
                ViewThatFits(in: .horizontal) {
                    HStack(spacing: Esp.m) {
                        precioV2(n)
                        Spacer(minLength: Esp.s)
                        BtPildora(titulo: "Ver boletos", tipo: .principal, sobreImagen: true)
                    }
                    VStack(alignment: .leading, spacing: Esp.s) {
                        precioV2(n)
                        BtPildora(titulo: "Ver boletos", tipo: .principal, sobreImagen: true, expandida: true)
                    }
                }
                .padding(.top, Esp.mini)
            }
        }
    }

    @ViewBuilder
    private func precioV2(_ n: BtColores) -> some View {
        if let desde = CarteleraLogica.desdeTexto(evento) {
            Text(desde)
                .btRol(BtLetra.figure)
                .foregroundStyle(n.text1)
                .lineLimit(1)
                .minimumScaleFactor(0.7)
        }
    }

    // MARK: Clásico

    private var clasico: some View {
        Color.clear
            .frame(maxWidth: .infinity)
            .frame(height: alto)
            .overlay {
                CarteleraCartel(url: Configuracion.urlImagen(evento.image), categoria: evento.category, id: evento.id)
            }
            .overlay(alignment: .topLeading) {
                if let etiqueta {
                    EtiquetaUrgencia(texto: etiqueta)
                        .padding(Esp.m)
                }
            }
            .overlay(alignment: .bottomLeading) { textos }
            .clipShape(RoundedRectangle(cornerRadius: 22, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: 22, style: .continuous).stroke(piel.borde, lineWidth: 1)
            )
            .accessibilityElement(children: .combine)
            .accessibilityHint("Abre el evento")
    }

    private var textos: some View {
        VStack(alignment: .leading, spacing: 8) {
            CompradorFlujo {
                InsigniaLegible(
                    texto: CategoriaEvento.nombre(evento.category),
                    hex: CarteleraChipLegible.hexCategoria(evento.category),
                    tamano: 12
                )
                if etiqueta == nil, CarteleraLogica.estaAgotado(evento) {
                    InsigniaLegible(texto: "Agotado", hex: piel.hex.peligro, tamano: 12)
                }
            }
            Text(evento.title.uppercased())
                .font(Tipografia.titulo(32))
                .foregroundStyle(piel.tinta)
                .lineLimit(grande ? 5 : 3)
                .minimumScaleFactor(grande ? 0.8 : 0.7)
                .multilineTextAlignment(.leading)
                .fixedSize(horizontal: false, vertical: true)
            Text(CompradorLogica.diaYHora(evento.startsAt).isEmpty
                 ? Formato.fechaHora(evento.startsAt, zona: Formato.zonaDelEvento(evento.timezone))
                 : CompradorLogica.diaYHoraDelEvento(evento.startsAt, zonaId: evento.timezone))
                .font(Tipografia.cifra(16, .semibold))
                .foregroundStyle(piel.tinta)
                .fixedSize(horizontal: false, vertical: true)
            let lugar: String = CarteleraLogica.lugar(evento)
            if !lugar.isEmpty {
                // Con letra grande el lugar baja de renglón: «Ciudad de M…» cortado era COMP-06.
                Text(lugar)
                    .font(Tipo.secundario)
                    .foregroundStyle(piel.tintaSuave)
                    .lineLimit(grande ? nil : 1)
                    .fixedSize(horizontal: false, vertical: true)
            }
            if !CarteleraLogica.estaAgotado(evento), let desde = CarteleraLogica.desdeTexto(evento) {
                Text(desde)
                    .font(Tipografia.cifra(18))
                    .foregroundStyle(piel.acento)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .padding(18)
        .padding(.top, 70)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(
            LinearGradient(
                colors: [Color.black.opacity(0), Color.black.opacity(0.9)],
                startPoint: .top,
                endPoint: .bottom
            )
        )
    }
}

// MARK: Chips de categoría

struct CarteleraChip: View {
    @Environment(\.piel) private var piel
    let titulo: String
    let icono: String
    let color: Color
    let activo: Bool
    let accion: () -> Void

    var body: some View {
        if piel.v2 {
            ChipBT(titulo: titulo, icono: nil, elegido: activo, accion: accion)
        } else {
            clasico
        }
    }

    private var clasico: some View {
        Button(action: accion) {
            HStack(spacing: 6) {
                IconoBT(icono, tam: 15)
                    .foregroundStyle(activo ? piel.sobreAcento : color)
                Text(titulo)
                    .font(Tipografia.texto(14, .semibold))
                    .foregroundStyle(activo ? piel.sobreAcento : piel.tinta)
            }
            .padding(.horizontal, 14)
            .frame(minHeight: 44)
            .background(activo ? piel.acento : piel.superficie, in: Capsule())
            .overlay(Capsule().stroke(activo ? Color.clear : piel.borde, lineWidth: 1))
            .contentShape(Capsule())
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityLabel(titulo)
        .accessibilityAddTraits(activo ? AccessibilityTraits.isSelected : AccessibilityTraits())
    }
}

/// Fila de chips: «Todo» y una por cada categoría; `seleccion` nil = todo.
struct CarteleraChips: View {
    let categorias: [String]
    @Binding var seleccion: String?
    var incluirTodo = true

    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                if incluirTodo {
                    CarteleraChip(
                        titulo: "Todo",
                        icono: "square.grid.2x2.fill",
                        color: BtAccion.marca,
                        activo: seleccion == nil
                    ) {
                        seleccion = nil
                    }
                }
                ForEach(categorias, id: \.self) { (clave: String) in
                    CarteleraChip(
                        titulo: CategoriaEvento.nombre(clave),
                        icono: CategoriaEvento.icono(clave),
                        color: CarteleraEstilo.color(clave),
                        activo: seleccion == clave
                    ) {
                        seleccion = (seleccion == clave && incluirTodo) ? nil : clave
                    }
                }
            }
            .padding(.vertical, 2)
        }
    }
}

// MARK: Lista de eventos

/// Tarjetas de evento que abren la ficha. Se usa en Inicio y Buscar. Con `columnas` en 1 es la lista de siempre; con 2
/// o 3 (iPad, iPhone acostado) las tarjetas se reparten en columnas en vez de estirarse a todo el ancho.
struct CarteleraLista: View {
    let eventos: [EventoCatalogo]
    /// Cuántas columnas; lo calcula quien la usa con `CompradorMedidas.columnas`.
    var columnas: Int = 1

    var body: some View {
        // Los eventos con boletos primero y los agotados al final (COMP-14): un evento agotado no es lo primero que alguien
        // quiere ver. Se atenúa solo su cartel (en `CarteleraTarjeta`); la tarjeta entera NO baja de opacidad, o el texto y
        // las etiquetas no llegaban a 4.5:1 (COMP-R5-01).
        CompradorRejilla(
            elementos: CompradorLogica.agotadosAlFinal(eventos),
            columnas: columnas,
            separacion: Esp.s + Esp.mini
        ) { (evento: EventoCatalogo) in
            NavigationLink(value: CarteleraDestino.evento(evento.slug)) {
                CarteleraTarjeta(evento: evento)
            }
            .buttonStyle(EstiloPresionado())
            .conCorazon(evento.id, titulo: evento.title, en: .bottomTrailing, sobreImagen: false, margen: 6)
        }
    }
}
