import SwiftUI

// Boletos (iPhone v4): «Mis boletos» con «Reventa» al lado, «Próximos» o «Pasados» con su cuenta y una tarjeta por evento. Los que vienen
// llevan la foto grande con el nombre encima, tus lugares y «Abrir»; los que ya pasaron, una tarjeta chica con el día. Solo la
// presentación: de dónde salen los boletos, cómo se ordenan, qué pasa al tocar un evento y las copias sin señal son los de siempre.

// MARK: Lógica pura

/// El chip que acompaña a un evento de la lista: lo que cambió (cancelado, nueva fecha) manda sobre la cuenta de días.
struct V4ChipDeEvento: Equatable {
    enum Tono: Equatable { case dias, aviso, malo }

    let texto: String
    let tono: Tono
}

enum V4BoletosLogica {
    /// Las dos pestañas de la lista: «Próximos 2», «Pasados 12»; sin cuenta cuando no hay ninguno.
    static func pestanas(proximos: Int, pasados: Int) -> [String] {
        [("Próximos", proximos), ("Pasados", pasados)].map { (p: (String, Int)) -> String in p.1 > 0 ? "\(p.0) \(p.1)" : p.0 }
    }

    /// El renglón de abajo de la tarjeta: «Fila C, 7 y 8» si todos son de una fila numerada; si no, «2 boletos».
    static func lugares(_ cartera: Wallet) -> String {
        let fila: String = (cartera.tickets.first?.row ?? "").trimmingCharacters(in: .whitespaces)
        guard let asientos = V4InicioBoletoLogica.lugares(cartera.tickets), !fila.isEmpty else {
            return CompradorBoletosLogica.resumenCantidad(cartera)
        }
        return "Fila \(fila), \(asientos)"
    }

    /// Más allá de esto la fecha ya dice todo y «En 400 días» solo estorba.
    static let maximoDeDias = 60

    /// «Hoy», «Mañana», «En 7 días»; `nil` si el evento ya pasó, no trae fecha o falta mucho.
    static func etiquetaDeDias(_ inicio: String?, ahora: Date, zonaId: String? = nil) -> String? {
        guard let dias = Formato.diasDeCalendarioHasta(inicio, ahora: ahora, zona: Formato.zonaDelEvento(zonaId)) else { return nil }
        if CompradorBoletosLogica.eventoYaPaso(inicio, ahora: ahora) { return nil }
        if dias < 0 || dias > maximoDeDias { return nil }
        if dias == 0 { return "Hoy" }
        if dias == 1 { return "Mañana" }
        return "En \(dias) días"
    }

    /// El chip de la tarjeta. Un evento cancelado o con nueva fecha lo dice aunque ya haya pasado; la cuenta de días solo en los próximos.
    static func chip(de evento: WalletEvent, pasado: Bool, ahora: Date) -> V4ChipDeEvento? {
        if evento.cancelado { return V4ChipDeEvento(texto: "Cancelado", tono: .malo) }
        if evento.reprogramado { return V4ChipDeEvento(texto: "Nueva fecha", tono: .aviso) }
        if pasado { return nil }
        guard let texto = etiquetaDeDias(evento.startsAt, ahora: ahora, zonaId: evento.timezone) else { return nil }
        return V4ChipDeEvento(texto: texto, tono: .dias)
    }

    /// Lo que lee VoiceOver de una tarjeta: título, cuándo, dónde, el chip y cuántos boletos.
    static func etiquetaAccesible(_ cartera: Wallet, chip: V4ChipDeEvento?) -> String {
        var partes: [String] = [cartera.event.title]
        if Formato.fecha(cartera.event.startsAt) != nil {
            partes.append(Formato.fechaHoraDelEvento(cartera.event.startsAt, zonaId: cartera.event.timezone).conInicialMayuscula)
        }
        if let recinto = cartera.event.venue, !recinto.isEmpty { partes.append(recinto) }
        if let chip { partes.append(chip.texto) }
        partes.append(CompradorBoletosLogica.resumenCantidad(cartera))
        return partes.joined(separator: ", ")
    }
}

// MARK: Encabezado

/// «Reventa»: pastilla blanca con la etiqueta. Mismo nombre accesible que siempre.
struct V4BotonReventa: View {
    @Environment(\.piel) private var piel
    let accion: () -> Void

    var body: some View {
        let c: V4Colores = piel.v4
        Button {
            Haptica.toque(.light)
            accion()
        } label: {
            HStack(spacing: V4Espacio.s2) {
                V4Glifo("tag", .regular, tam: 24)
                Text("Reventa")
                    .font(V4Rol.fuerte.font)
                    .lineLimit(1)
            }
            .foregroundStyle(c.tx)
            .padding(.horizontal, V4Espacio.s5)
            .frame(minHeight: 52)
            .background(Capsule(style: .continuous).fill(c.card).v4Sombra(1, radio: 18, c))
            .overlay { if c.oscuro { Capsule(style: .continuous).strokeBorder(c.line, lineWidth: 1) } }
            .contentShape(Capsule(style: .continuous))
        }
        .buttonStyle(V4EstiloPulsado(hundimiento: 0.96))
        .fixedSize()
        .accessibilityLabel("Reventa de boletos")
    }
}

// MARK: Tarjeta del evento

/// El boleto de un evento que viene: foto grande con «En 6 días» y el nombre encima; abajo, tus lugares y «Abrir». Toda la tarjeta se toca.
struct V4BoletoGrande: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoLetra

    let cartera: Wallet
    let fuente: V4ArteFuente
    let glifo: String
    let ahora: Date

    private var donde: String {
        [CompradorLogica.diaYHoraDelEvento(cartera.event.startsAt, zonaId: cartera.event.timezone), cartera.event.venue ?? ""]
            .filter { (t: String) -> Bool in !t.isEmpty }
            .joined(separator: " · ")
    }

    var body: some View {
        let c: V4Colores = piel.v4
        let chip: V4ChipDeEvento? = V4BoletosLogica.chip(de: cartera.event, pasado: false, ahora: ahora)
        let forma: RoundedRectangle = RoundedRectangle(cornerRadius: 24, style: .continuous)
        VStack(spacing: 0) {
            VStack(alignment: .leading, spacing: V4Espacio.s1) {
                if let chip { chipView(chip) }
                Spacer(minLength: 56)
                Text(cartera.event.title)
                    .font(Font.custom(V4Fuente.anchoBold, size: 26, relativeTo: .title))
                    .tracking(-0.7)
                    .foregroundStyle(Color.white)
                    .lineLimit(3)
                    .fixedSize(horizontal: false, vertical: true)
                if !donde.isEmpty {
                    V4Renglones(linea: donde)
                        .font(V4Rol.etiqueta.font)
                        .foregroundStyle(Color.white.opacity(0.82))
                        .lineLimit(3)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            .multilineTextAlignment(.leading)
            .padding(.horizontal, 18)
            .padding(.top, 14)
            .padding(.bottom, V4Espacio.s3)
            .frame(maxWidth: .infinity, minHeight: 220, alignment: .topLeading)
            .background { foto }
            lugaresYAbrir
        }
        .background(V4Negro.marca)
        .clipShape(forma)
        .overlay(forma.strokeBorder(V4Oro.c400.opacity(0.25), lineWidth: 1))
        .background { forma.fill(V4Negro.marca).v4Sombra(2, radio: 24, c) }
        .contentShape(forma)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(V4BoletosLogica.etiquetaAccesible(cartera, chip: chip))
        .accessibilityHint("Abre tus boletos de este evento")
        .accessibilityAddTraits(.isButton)
    }

    private var foto: some View {
        ZStack {
            V4Arte(fuente, glifo: glifo)
                .opacity(cartera.event.cancelado ? 0.6 : 1)
            LinearGradient(
                stops: [
                    .init(color: V4Negro.marca.opacity(0.25), location: 0),
                    .init(color: V4Negro.marca.opacity(0), location: 0.35),
                    .init(color: V4Negro.marca.opacity(0.80), location: 0.75),
                    .init(color: V4Negro.marca, location: 1),
                ],
                startPoint: .top, endPoint: .bottom)
        }
    }

    private var lugaresYAbrir: some View {
        let disposicion: AnyLayout = Adaptable.esLetraGrande(tamanoLetra)
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: V4Espacio.s3))
            : AnyLayout(HStackLayout(alignment: .center, spacing: V4Espacio.s3))
        return disposicion {
            Text(V4BoletosLogica.lugares(cartera))
                .v4(.cifraS)
                .foregroundStyle(Color.white)
                .lineLimit(2)
                .multilineTextAlignment(.leading)
                .frame(maxWidth: .infinity, alignment: .leading)
            HStack(spacing: V4Espacio.s2) {
                if !cartera.event.cancelado { V4Glifo("qr-code", .regular, tam: 22) }
                Text("Abrir")
                    .font(V4Rol.fuerte.font)
                    .lineLimit(1)
            }
            .foregroundStyle(V4Negro.marca)
            .padding(.horizontal, 18)
            .frame(minHeight: 48)
            .background(Capsule(style: .continuous).fill(V4Oro.c200))
            .fixedSize()
        }
        .padding(.leading, 18)
        .padding(.trailing, V4Espacio.s3)
        .padding(.vertical, V4Espacio.s3)
    }

    /// La cuenta de días va en vidrio; cancelado y nueva fecha llevan su color.
    @ViewBuilder
    private func chipView(_ chip: V4ChipDeEvento) -> some View {
        switch chip.tono {
        case .dias:
            Text(chip.texto)
                .font(Font.custom(V4Fuente.semibold, size: 14, relativeTo: .subheadline))
                .foregroundStyle(Color.white)
                .lineLimit(1)
                .padding(.horizontal, 14)
                .frame(minHeight: 34)
                .background(Capsule(style: .continuous).fill(V4Negro.marca.opacity(0.55)))
                .overlay(Capsule(style: .continuous).strokeBorder(Color.white.opacity(0.14), lineWidth: 1))
        case .aviso:
            V4Chip(texto: chip.texto, tono: .aviso)
        case .malo:
            V4Chip(texto: chip.texto, tono: .malo)
        }
    }
}

/// Una tarjeta de la lista: cartel (82 × 108) con el día en una franja negra, título, cuándo, dónde y, abajo, el chip y los boletos. Los
/// eventos que ya pasaron se ven en una tarjeta más tenue y con la franja gris; nunca con el texto a medias de opacidad.
struct V4TarjetaBoletos: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoLetra

    let cartera: Wallet
    var pasado = false
    /// La ruta del cartel que trae la cartelera; `nil` = respaldo con el glifo.
    var imagen: String? = nil
    let ahora: Date

    private var letraGrande: Bool { Adaptable.esLetraGrande(tamanoLetra) }

    var body: some View {
        let c: V4Colores = piel.v4
        let chip: V4ChipDeEvento? = V4BoletosLogica.chip(de: cartera.event, pasado: pasado, ahora: ahora)
        let forma: RoundedRectangle = RoundedRectangle(cornerRadius: V4Radio.lg, style: .continuous)
        HStack(alignment: .center, spacing: V4Espacio.s4) {
            cartel(c)
            VStack(alignment: .leading, spacing: 2) {
                Text(cartera.event.title)
                    .font(V4Rol.fuerte.font)
                    .foregroundStyle(pasado ? c.tx2 : c.tx)
                    .lineLimit(letraGrande ? nil : 2)
                    .multilineTextAlignment(.leading)
                    .fixedSize(horizontal: false, vertical: true)
                if Formato.fecha(cartera.event.startsAt) != nil {
                    // En la hora del recinto; con «hora de Cancún» detrás cabe en dos renglones, no se corta.
                    Text(Formato.fechaHoraDelEvento(cartera.event.startsAt, zonaId: cartera.event.timezone).conInicialMayuscula)
                        .font(V4Rol.cuerpo.font)
                        .foregroundStyle(c.tx2)
                        .lineLimit(letraGrande ? nil : (Formato.notaDeZona(id: cartera.event.timezone) == nil ? 1 : 2))
                        .fixedSize(horizontal: false, vertical: true)
                }
                if let recinto = cartera.event.venue, !recinto.isEmpty {
                    Text(recinto)
                        .font(V4Rol.cuerpo.font)
                        .foregroundStyle(c.tx3)
                        .lineLimit(letraGrande ? nil : 1)
                        .fixedSize(horizontal: false, vertical: true)
                }
                pie(chip, c)
                    .padding(.top, V4Espacio.s2)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            V4Glifo("caret-right", .regular, tam: 22)
                .foregroundStyle(c.tx3)
        }
        .padding(V4Espacio.s3)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background {
            if pasado {
                forma.fill(c.card2)
            } else {
                forma.fill(c.card).v4Sombra(1, radio: V4Radio.lg, c)
            }
        }
        .overlay { if c.oscuro { forma.strokeBorder(c.line, lineWidth: 1) } }
        .contentShape(forma)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(V4BoletosLogica.etiquetaAccesible(cartera, chip: chip))
        .accessibilityHint("Abre tus boletos de este evento")
        .accessibilityAddTraits(.isButton)
    }

    /// El chip de días (o de estado) y cuántos boletos, en un renglón; con letra grande uno debajo del otro.
    private func pie(_ chip: V4ChipDeEvento?, _ c: V4Colores) -> some View {
        ViewThatFits(in: .horizontal) {
            HStack(spacing: V4Espacio.s3) {
                if let chip { chipView(chip, c) }
                cuantosBoletos(c)
            }
            VStack(alignment: .leading, spacing: V4Espacio.s2) {
                if let chip { chipView(chip, c) }
                cuantosBoletos(c)
            }
        }
    }

    private func cuantosBoletos(_ c: V4Colores) -> some View {
        HStack(spacing: V4Espacio.s2) {
            V4Glifo("ticket", .regular, tam: 22)
            Text(CompradorBoletosLogica.resumenCantidad(cartera))
                .font(V4Rol.fuerte.font)
                .lineLimit(letraGrande ? nil : 1)
                .fixedSize(horizontal: false, vertical: true)
        }
        .foregroundStyle(pasado ? c.tx2 : c.tx)
    }

    @ViewBuilder
    private func chipView(_ chip: V4ChipDeEvento, _ c: V4Colores) -> some View {
        switch chip.tono {
        case .dias:
            HStack(spacing: V4Espacio.s2) {
                Circle().fill(c.info).frame(width: 8, height: 8)
                Text(chip.texto)
                    .font(V4Rol.fuerte.font)
                    .lineLimit(1)
            }
            .foregroundStyle(c.info)
            .padding(.horizontal, V4Espacio.s4)
            .frame(minHeight: 40)
            .background(Capsule(style: .continuous).fill(c.infoBg))
            .fixedSize(horizontal: true, vertical: false)
        case .aviso:
            V4Chip(texto: chip.texto, tono: .aviso)
        case .malo:
            V4Chip(texto: chip.texto, tono: .malo)
        }
    }

    /// El cartel con el día y el mes en una franja negra abajo (gris en los pasados): el texto claro queda a más de 4.5:1 sobre cualquier foto.
    private func cartel(_ c: V4Colores) -> some View {
        let fecha: (dia: String, mes: String)? = CompradorBoletosLogica.diaYMes(cartera.event.startsAt, zonaId: cartera.event.timezone)
        return V4Arte(url: Configuracion.urlImagen(imagen), glifo: "ticket")
            .frame(width: 82, height: 108)
            .overlay(alignment: .bottom) { franja(fecha) }
            .clipShape(RoundedRectangle(cornerRadius: V4Radio.md, style: .continuous))
            .layoutPriority(1)
            .accessibilityHidden(true)
    }

    private func franja(_ fecha: (dia: String, mes: String)?) -> some View {
        VStack(spacing: 0) {
            if let fecha {
                Text(fecha.dia)
                    .v4(.cifraM)
                    .foregroundStyle(V4Oro.c200)
                    .lineLimit(1)
                    .minimumScaleFactor(0.6)
                Text(fecha.mes)
                    .font(V4Rol.pestana.font)
                    .tracking(1.4)
                    .foregroundStyle(V4Oro.c300)
                    .lineLimit(1)
                    .minimumScaleFactor(0.6)
            } else {
                V4Glifo("ticket", .relleno, tam: 20)
                    .foregroundStyle(V4Oro.c200)
            }
        }
        .padding(.vertical, V4Espacio.s2)
        .frame(maxWidth: .infinity)
        .background(pasado ? Color.black.opacity(0.74) : V4Negro.boleto)
    }
}

// MARK: ¿Compraste sin cuenta?

/// «¿Compraste sin cuenta?»: fila discontinua que abre la hoja del código de orden. Mismo nombre accesible que siempre.
struct V4SinCuentaTarjeta: View {
    @Environment(\.piel) private var piel
    let accion: () -> Void

    var body: some View {
        let c: V4Colores = piel.v4
        let forma: RoundedRectangle = RoundedRectangle(cornerRadius: V4Radio.lg, style: .continuous)
        Button {
            Haptica.toque(.light)
            accion()
        } label: {
            HStack(spacing: V4Espacio.s3) {
                V4Glifo("receipt", .regular, tam: 24)
                    .foregroundStyle(c.goldText)
                    .frame(width: 44, height: 44)
                VStack(alignment: .leading, spacing: 2) {
                    Text("¿Compraste sin cuenta?")
                        .font(V4Rol.fuerte.font)
                        .foregroundStyle(c.tx)
                    Text("Agregar con código de orden")
                        .font(V4Rol.etiqueta.font)
                        .foregroundStyle(c.goldText)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                V4Glifo("caret-right", .regular, tam: 20)
                    .foregroundStyle(c.tx3)
            }
            .padding(V4Espacio.s3)
            .frame(maxWidth: .infinity, minHeight: 68, alignment: .leading)
            .background(forma.strokeBorder(c.line2, style: StrokeStyle(lineWidth: 1.5, dash: [6, 5])))
            .contentShape(forma)
        }
        .buttonStyle(V4EstiloPulsado(hundimiento: 0.985))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("¿Compraste sin cuenta? Agregar con código de orden")
        .accessibilityAddTraits(.isButton)
    }
}
