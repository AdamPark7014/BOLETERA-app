import SwiftUI

// Boletos (iPhone v4, maqueta 12): el título con «Reventa» al lado, el subtítulo de una línea, «Próximos» y «Pasados» con su cuenta y
// una tarjeta por evento (cartel con el día en una franja negra, título, cuándo, dónde, «En N días» y cuántos boletos). Solo la
// presentación: de dónde salen los boletos, cómo se ordenan, qué pasa al tocar un evento y las copias sin señal son los de siempre.

// MARK: Lógica pura

/// El chip que acompaña a un evento de la lista: lo que cambió (cancelado, nueva fecha) manda sobre la cuenta de días.
struct V4ChipDeEvento: Equatable {
    enum Tono: Equatable { case dias, aviso, malo }

    let texto: String
    let tono: Tono
}

enum V4BoletosLogica {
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
            partes.append(Formato.fechaHoraDelEvento(cartera.event.startsAt, zonaId: cartera.event.timezone))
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

/// El título de una sección con su cuenta en una pastilla: «Próximos 2».
struct V4TituloConCuenta: View {
    @Environment(\.piel) private var piel
    let titulo: String
    let cuenta: Int

    var body: some View {
        let c: V4Colores = piel.v4
        HStack(alignment: .center, spacing: V4Espacio.s3) {
            Text(titulo)
                .v4(.seccion)
                .foregroundStyle(c.tx)
            Text("\(cuenta)")
                .font(V4Rol.fuerte.font)
                .foregroundStyle(c.tx2)
                .padding(.horizontal, V4Espacio.s3)
                .frame(minWidth: 32, minHeight: 32)
                .background(Capsule(style: .continuous).fill(c.bg2))
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(titulo), \(cuenta)")
        .accessibilityAddTraits(.isHeader)
    }
}

// MARK: Tarjeta del evento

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
                    Text(Formato.fechaHoraDelEvento(cartera.event.startsAt, zonaId: cartera.event.timezone))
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
