import SwiftUI

// Inicio con boleto (iPhone v4, pantalla 47): la tarjeta del próximo evento con foto, cuenta regresiva viva y «Abrir QR», la fila de
// accesos (Mis boletos, Cómo llegar, Agregar al calendario, Transferir) y, si hay otra función el mismo día, su tarjeta compacta.
// Solo se monta cuando la cuenta tiene un boleto próximo; sin boleto el Inicio queda con la cartelera. La cuenta se repinta cada
// minuto (`TimelineView(.everyMinute)`): no corre mientras la pantalla no se ve y no gasta batería de más.

/// El crédito de la foto (obligatorio cuando el arte lo trae): texto y, si hay, la página de donde salió.
struct V4CreditoDeArte: Equatable {
    let texto: String
    let url: URL?
}

// MARK: Pantalla

struct V4InicioBoleto: View {
    @Environment(\.piel) private var piel
    @Environment(\.displayScale) private var escala
    @Environment(\.dynamicTypeSize) private var tamanoDeLetra
    @Environment(\.medidasComprador) private var medidas
    @Environment(\.accessibilityReduceMotion) private var sinMovimiento
    @Environment(\.openURL) private var abrirURL
    @Environment(\.v4AltoExtraHeroe) private var altoExtraDelHeroe
    @Environment(CompradorNavegacion.self) private var nav
    let carteras: [Wallet]
    let eventos: [EventoCatalogo]
    @State private var intercambiado: String?

    var body: some View {
        TimelineView(.everyMinute) { contexto in
            contenido(ahora: contexto.date)
        }
    }

    @ViewBuilder
    private func contenido(ahora: Date) -> some View {
        let funciones: [V4FuncionConBoleto] = V4InicioBoletoLogica.funciones(carteras: carteras, ahora: ahora)
        if let primera = funciones.first {
            let fichaPrimera: EventoCatalogo? = V4InicioLogica.evento(id: primera.eventoId, en: eventos)
            let zonaDeLaCartera: String? = carteras.first(where: { (w: Wallet) -> Bool in w.event.id == primera.eventoId })?.event.timezone
            let zona: TimeZone = V4InicioBoletoLogica.zona(fichaPrimera?.timezone ?? zonaDeLaCartera)
            if let seleccion = V4InicioBoletoLogica.seleccionar(funciones, intercambiado: intercambiado, zona: zona) {
                bloque(seleccion, ahora: ahora)
            }
        }
    }

    private func bloque(_ seleccion: V4SeleccionDeInicio, ahora: Date) -> some View {
        let f: V4FuncionConBoleto = seleccion.principal
        let ficha: EventoCatalogo? = V4InicioLogica.evento(id: f.eventoId, en: eventos)
        let zonaDeLaCartera: String? = carteras.first(where: { (w: Wallet) -> Bool in w.event.id == f.eventoId })?.event.timezone
        let zona: TimeZone = V4InicioBoletoLogica.zona(ficha?.timezone ?? zonaDeLaCartera)
        let cuenta: V4CuentaRegresiva? = f.inicio.map { (d: Date) -> V4CuentaRegresiva in V4CuentaRegresiva.calcular(inicio: d, ahora: ahora) }
        let dias: Int? = f.inicio.map { (d: Date) -> Int in V4InicioBoletoLogica.dias(inicio: d, ahora: ahora, zona: zona) }
        let esHoy: Bool = (dias ?? 1) <= 0
        let tinte: V4Tinte = V4Tinte(matiz: ficha?.artwork?.matiz, oscuro: piel.v4.oscuro)
        let modo: V4PortadaModo = V4InicioBoletoLogica.modoDePortada(artwork: ficha?.artwork, imagen: ficha?.image)
        let wallet: Wallet? = carteras.first(where: { (w: Wallet) -> Bool in w.event.id == f.eventoId })
        let boleto: WalletTicket? = wallet?.tickets.first(where: { (t: WalletTicket) -> Bool in t.id == f.boletoQrId })
        let url: URL? = CompraEnlaces.urlMaps(
            recinto: ficha?.venueName ?? wallet?.event.venue, ciudad: ficha?.city, latitud: ficha?.venueLat, longitud: ficha?.venueLng)
        let accesos: [V4Acceso] = V4InicioBoletoLogica.accesos(
            cuenta: cuenta, esHoy: esHoy,
            puedeTransferir: V4InicioBoletoLogica.puedeTransferir(boleto: boleto, cuenta: cuenta, propiedad: nav.propiedad),
            hayLugar: url != nil,
            hayCalendario: wallet.flatMap { (w: Wallet) -> EventoParaCalendario? in RecordatoriosLogica.paraCalendario(w.event) } != nil)
        let ancho: CGFloat = max(220, medidas.ancho - 2 * V4Espacio.margen)
        return VStack(alignment: .leading, spacing: V4Espacio.s5) {
            V4TarjetaConBoleto(
                funcion: f,
                sobretitulo: V4InicioBoletoLogica.sobretitulo(cuenta: cuenta, dias: dias),
                fecha: V4InicioBoletoLogica.fechaYHora(f.inicio, zona: zona),
                cuenta: cuenta, esHoy: esHoy, modo: modo, ancho: ancho,
                fuente: fuenteDePortada(ficha, modo: modo, ancho: ancho),
                glifo: V4Imagen.glifo(ficha), credito: credito(ficha, modo: modo), tinte: tinte, slug: ficha?.slug,
                alAbrirQR: { nav.irABoletos(abrirEvento: f.eventoId, boleto: f.boletoQrId) })
            if let otro = seleccion.mismoDia.first {
                otroDelMismoDia(otro, principal: f, esHoy: esHoy, zona: zona, masDelMismoDia: seleccion.mismoDia.count - 1, intercambiable: true)
            }
            V4AccesosDelBoleto(
                accesos: accesos, urlDelMapa: url,
                alMisBoletos: { nav.irABoletos(abrirEvento: f.eventoId) },
                alComoLlegar: { if let url { abrirURL(url) } },
                alCalendario: { nav.irABoletos(abrirEvento: f.eventoId, boleto: f.boletoQrId, accion: .calendario) },
                alTransferir: { nav.irABoletos(abrirEvento: f.eventoId, boleto: f.boletoQrId, accion: .transferir) })
        }
        .environment(\.v4Tinte, tinte)
    }

    // MARK: Portada

    private func fuenteDePortada(_ ficha: EventoCatalogo?, modo: V4PortadaModo, ancho: CGFloat) -> V4ArteFuente {
        guard let ficha else { return .ninguna }
        switch modo {
        case .foto:
            let variante: String = ficha.artwork.flatMap { (a: EventoArte) -> String? in V4InicioBoletoLogica.varianteDeFoto(a) } ?? "poster"
            // Con letra grande la foto pasa a banda de lado a lado (maqueta 9a): se pide al ancho de la tarjeta.
            return V4Imagen.fuente(ficha, variante: variante, ancho: Adaptable.esLetraGrande(tamanoDeLetra) ? ancho : 252, escala: escala)
        case .cartel:
            let variante: String = ficha.artwork.flatMap { (a: EventoArte) -> String? in V4InicioBoletoLogica.varianteDeCartel(a) } ?? "poster"
            let anchoDelCartel: CGFloat = 92 * V4InicioBoletoLogica.escalaDelCartel(altoExtra: altoExtraDelHeroe)
            return V4Imagen.fuente(ficha, variante: variante, ancho: Adaptable.esLetraGrande(tamanoDeLetra) ? ancho : anchoDelCartel, escala: escala)
        case .banda:
            let variante: String = ["web", "banner", "tablet"].first(where: { (v: String) -> Bool in ficha.artwork?.archivo(v) != nil }) ?? "web"
            return V4Imagen.fuente(ficha, variante: variante, ancho: ancho, escala: escala)
        case .sinImagen:
            return .ninguna
        }
    }

    private func credito(_ ficha: EventoCatalogo?, modo: V4PortadaModo) -> V4CreditoDeArte? {
        guard modo != .sinImagen, let arte = ficha?.artwork, let texto = arte.creditoVisible else { return nil }
        return V4CreditoDeArte(texto: texto, url: arte.enlaceDelCredito)
    }

    // MARK: Otro evento el mismo día

    @ViewBuilder
    private func otroDelMismoDia(
        _ otro: V4FuncionConBoleto, principal: V4FuncionConBoleto, esHoy: Bool, zona: TimeZone, masDelMismoDia: Int, intercambiable: Bool
    ) -> some View {
        let ficha: EventoCatalogo? = V4InicioLogica.evento(id: otro.eventoId, en: eventos)
        VStack(alignment: .leading, spacing: V4Espacio.s2) {
            V4OtroEventoDelDia(
                rotulo: V4InicioBoletoLogica.rotuloDelOtroEvento(principal: principal, otro: otro, esHoy: esHoy),
                funcion: otro,
                hora: otro.inicio.map { (d: Date) -> String in V4InicioLogica.formatear("HH:mm", d, zona: zona) } ?? "",
                fuente: ficha.map { (e: EventoCatalogo) -> V4ArteFuente in V4Imagen.fuente(e, variante: "icon", ancho: 52, escala: escala) } ?? .ninguna,
                glifo: V4Imagen.glifo(ficha)
            ) {
                guard intercambiable else { return }
                withAnimation(sinMovimiento ? nil : .easeInOut(duration: 0.22)) { intercambiado = otro.id }
            }
            if masDelMismoDia > 0 {
                Button {
                    Haptica.toque(.light)
                    nav.irABoletos()
                } label: {
                    V4Chip(texto: "+\(masDelMismoDia) más \(esHoy ? "hoy" : "ese día")", tono: .oro)
                        .frame(minHeight: V4Espacio.toqueMinimo)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Ver en Boletos \(masDelMismoDia) \(masDelMismoDia == 1 ? "evento más" : "eventos más") de ese día")
            }
        }
    }
}

// MARK: Tarjeta

struct V4TarjetaConBoleto: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoDeLetra
    /// Lo que la tarjeta crece (o cede) sobre los 396 pt del teléfono vertical: 474 en tablet vertical, ~440 en tablet horizontal.
    @Environment(\.v4AltoExtraHeroe) private var altoExtra
    let funcion: V4FuncionConBoleto
    let sobretitulo: String
    let fecha: String
    let cuenta: V4CuentaRegresiva?
    let esHoy: Bool
    let modo: V4PortadaModo
    /// Ancho de la tarjeta (el del panel menos los márgenes): de él salen la columna del texto y los renglones del título.
    let ancho: CGFloat
    let fuente: V4ArteFuente
    let glifo: String
    let credito: V4CreditoDeArte?
    let tinte: V4Tinte
    /// Abre la ficha del evento al tocar la cabeza de la tarjeta; `nil` si la ficha no está a mano.
    let slug: String?
    let alAbrirQR: () -> Void

    private var letraGrande: Bool { Adaptable.esLetraGrande(tamanoDeLetra) }

    /// Con letra grande (maqueta 9a) el texto ya no cabe junto a la foto: la foto o el cartel pasan a una banda de lado a lado arriba y
    /// el título baja debajo. Sin imagen sigue el tile de la categoría.
    private var modoEfectivo: V4PortadaModo {
        guard letraGrande else { return modo }
        switch modo {
        case .foto, .cartel: return .banda
        case .banda, .sinImagen: return modo
        }
    }

    /// La banda lleva una foto o cartel vertical recortado por su punto focal (y no la foto horizontal que ya es banda).
    private var bandaDeFotoVertical: Bool { modo == .foto || modo == .cartel }

    private var enCurso: Bool {
        if case .enCurso = cuenta { return true }
        return false
    }

    /// La tarjeta en un panel angosto (teléfono acostado): el cartel se achica y «Abrir QR» baja a su propio renglón.
    private var angosta: Bool { ancho < 300 }

    /// Hoy, en curso o en un panel angosto: «Abrir QR» ocupa todo el ancho, así que el pie baja a dos renglones y la cabeza cede un poco
    /// de alto.
    private var pieAnchoCompleto: Bool { esHoy || enCurso || angosta }

    /// El pie en columna: el resumen arriba y «Abrir QR» a todo el ancho (hoy, en curso o con letra grande).
    private var pieEnColumna: Bool { pieAnchoCompleto || letraGrande }

    var body: some View {
        let c: V4Colores = piel.v4
        let forma: RoundedRectangle = RoundedRectangle(cornerRadius: V4Radio.xl, style: .continuous)
        VStack(spacing: 0) {
            superior
            filaDeCuenta
                .padding(.horizontal, V4Espacio.s4)
                .padding(.bottom, V4Espacio.s4)
            V4Rasgado()
            pie
                .padding(.horizontal, V4Espacio.s5)
                .padding(.top, V4Espacio.s3)
                .padding(.bottom, V4Espacio.s5)
        }
        .dynamicTypeSize(...DynamicTypeSize.accessibility2)
        .background(alignment: .topTrailing) { fondoDeFoto }
        .background {
            forma.fill(LinearGradient(colors: [tinte.evDeepAlto, tinte.evDeep], startPoint: .topTrailing, endPoint: .bottomLeading))
        }
        .clipShape(forma)
        .overlay {
            if c.oscuro { forma.strokeBorder(c.line, lineWidth: 1) }
        }
        .shadow(color: tinte.evGlow, radius: 22, x: 0, y: 16)
        .shadow(color: V4Sombra.tinta(c.oscuro ? 0 : 0.10), radius: 2, x: 0, y: 2)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("inicio.tarjeta-boleto")
    }

    // MARK: Foto

    /// La foto va a la derecha (252 pt de ancho, 36 pt fuera del borde) y se desvanece hacia la izquierda y hacia abajo: el título nunca
    /// queda sobre la cara.
    @ViewBuilder
    private var fondoDeFoto: some View {
        if modoEfectivo == .foto {
            V4Arte(fuente, glifo: glifo)
                .frame(width: 252, height: 336)
                .mask {
                    LinearGradient(
                        stops: [
                            .init(color: Color.clear, location: 0),
                            .init(color: Color.black, location: 0.42),
                            .init(color: Color.black, location: 1),
                        ],
                        startPoint: .leading, endPoint: .trailing)
                    .mask(
                        LinearGradient(
                            stops: [
                                .init(color: Color.black, location: 0),
                                .init(color: Color.black, location: 0.56),
                                .init(color: Color.clear, location: 0.80),
                            ],
                            startPoint: .top, endPoint: .bottom))
                }
                .offset(x: 36)
                .accessibilityHidden(true)
        }
    }

    // MARK: Parte de arriba

    /// La cabeza mide lo que falta para que la tarjeta llegue a los 396 pt de la maqueta (247 con tres celdas y el pie en una fila).
    /// En tableta el cartel ya llena la cabeza: mide lo que él, sin dejar un hueco antes de la cuenta.
    private var alturaMinimaDeLaCabeza: CGFloat {
        if altoExtra > 0, modoEfectivo == .cartel {
            return 123 * V4InicioBoletoLogica.escalaDelCartel(altoExtra: altoExtra) + V4Espacio.s5 + V4Espacio.s4
        }
        return max(150, (pieAnchoCompleto ? 208 : 247) + altoExtra)
    }

    private var superior: some View {
        ZStack(alignment: .bottomTrailing) {
            cabeza
            if modoEfectivo == .foto, let credito {
                lineaDeCredito(credito)
                    .padding(.trailing, V4Espacio.s3)
                    .padding(.bottom, V4Espacio.s1)
            }
        }
        .frame(maxWidth: .infinity, minHeight: alturaMinimaDeLaCabeza, alignment: .topLeading)
    }

    @ViewBuilder
    private var cabeza: some View {
        if let slug {
            NavigationLink(value: CarteleraDestino.evento(slug)) { composicion }
                .buttonStyle(V4EstiloPulsado(hundimiento: 0.985))
        } else {
            composicion
        }
    }

    @ViewBuilder
    private var composicion: some View {
        switch modoEfectivo {
        case .foto:
            HStack(spacing: 0) {
                bloqueDeTexto(columna: columnaDeFoto)
                    .frame(width: columnaDeFoto, alignment: .leading)
                Spacer(minLength: 0)
            }
            .padding(.leading, V4Espacio.s5)
            .padding(.top, V4Espacio.s5)
            .padding(.bottom, V4Espacio.s3)
        case .cartel:
            // En tableta la tarjeta crece y el cartel crece con ella (hasta 1.8 veces): no queda un hueco entre el título y la cuenta.
            let factor: CGFloat = angosta ? 0.8 : V4InicioBoletoLogica.escalaDelCartel(altoExtra: altoExtra)
            let anchoDelCartel: CGFloat = 92 * factor
            HStack(alignment: .top, spacing: V4Espacio.s3) {
                V4Arte(fuente, glifo: glifo)
                    .frame(width: anchoDelCartel, height: 123 * factor)
                    .clipShape(RoundedRectangle(cornerRadius: V4Radio.sm, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: V4Radio.sm, style: .continuous).strokeBorder(Color.white.opacity(0.18), lineWidth: 1))
                    .shadow(color: Color.black.opacity(0.35), radius: 10, x: 0, y: 8)
                bloqueDeTexto(columna: ancho - anchoDelCartel - V4Espacio.s3 - 2 * V4Espacio.s5)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
            .padding(.horizontal, V4Espacio.s5)
            .padding(.top, V4Espacio.s5)
            .padding(.bottom, V4Espacio.s3)
        case .banda:
            VStack(alignment: .leading, spacing: bandaDeFotoVertical ? 0 : V4Espacio.s3) {
                V4Arte(fuente, glifo: glifo)
                    .frame(maxWidth: .infinity)
                    .frame(height: bandaDeFotoVertical ? alturaDeLaBandaVertical : 128)
                    .clipped()
                    .overlay(alignment: .bottom) {
                        // La foto vertical se funde con el azul de la tarjeta: el título cae sobre el color y nunca sobre la cara.
                        LinearGradient(
                            colors: [tinte.evDeepAlto.opacity(0), tinte.evDeepAlto.opacity(bandaDeFotoVertical ? 1 : 0.55)],
                            startPoint: .top, endPoint: .bottom)
                            .frame(height: bandaDeFotoVertical ? 110 : 48)
                    }
                    .overlay(alignment: .topLeading) {
                        if !bandaDeFotoVertical {
                            encabezadoDeEtiqueta
                                .padding(.horizontal, V4Espacio.s5)
                                .padding(.top, V4Espacio.s4)
                        }
                    }
                    .overlay(alignment: .bottomTrailing) {
                        if let credito {
                            lineaDeCredito(credito)
                                .padding(.trailing, V4Espacio.s3)
                                .padding(.bottom, V4Espacio.s1)
                        }
                    }
                bloqueDeTexto(columna: ancho - 2 * V4Espacio.s5, conSobretitulo: bandaDeFotoVertical)
                    .padding(.horizontal, V4Espacio.s5)
                    .padding(.top, bandaDeFotoVertical ? -V4Espacio.s4 : 0)
            }
            .padding(.bottom, V4Espacio.s3)
        case .sinImagen:
            HStack(alignment: .top, spacing: V4Espacio.s3) {
                V4Arte(.ninguna, glifo: glifo)
                    .frame(width: 88, height: 88)
                    .clipShape(RoundedRectangle(cornerRadius: V4Radio.lg, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: V4Radio.lg, style: .continuous).strokeBorder(Color.white.opacity(0.18), lineWidth: 1))
                bloqueDeTexto(columna: ancho - 88 - V4Espacio.s3 - 2 * V4Espacio.s5)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
            .padding(.horizontal, V4Espacio.s5)
            .padding(.top, V4Espacio.s5)
            .padding(.bottom, V4Espacio.s3)
        }
    }

    /// Alto de la banda cuando lleva una foto vertical (letra grande): el rostro cabe y el recorte sigue el punto focal.
    private var alturaDeLaBandaVertical: CGFloat { min(300, max(200, (ancho * 0.78).rounded())) }

    /// El texto ocupa el 55 % de la izquierda (menos el margen); la foto, el resto.
    private var columnaDeFoto: CGFloat { (ancho * 0.55 - V4Espacio.s5).rounded() }

    private var encabezadoDeEtiqueta: some View {
        HStack(spacing: V4Espacio.s2) {
            if enCurso {
                Circle().fill(piel.v4.ok).frame(width: 8, height: 8)
            }
            Text(sobretitulo)
                .font(V4Rol.etiqueta.font)
                .foregroundStyle(V4Oro.c300)
                .lineLimit(letraGrande ? 2 : 1)
        }
    }

    // MARK: Texto

    private func bloqueDeTexto(columna: CGFloat, conSobretitulo: Bool = true) -> some View {
        let partes: (principal: String, secundario: String?) = V4EventoLogica.partirTitulo(funcion.titulo)
        let tam: CGFloat = V4InicioBoletoLogica.tamanoDelTitulo(partes.principal, columna: columna - 8)
        let lineas: Int = min(3, V4InicioBoletoLogica.renglones(partes.principal, tam: tam, columna: columna))
        let lineasDelRecinto: Int = (funcion.recinto ?? "").count > 22 ? 2 : 1
        // Con letra grande la tarjeta crece hacia abajo: el subtítulo se queda.
        let sinSubtitulo: Bool = !letraGrande && (pieAnchoCompleto
            || V4InicioBoletoLogica.ocultarSubtitulo(renglonesDelTitulo: lineas, renglonesDelRecinto: lineasDelRecinto))
        return VStack(alignment: .leading, spacing: 0) {
            if conSobretitulo {
                encabezadoDeEtiqueta
            }
            Text(partes.principal)
                .font(Font.custom(V4Fuente.anchoBold, fixedSize: tam))
                .tracking(-0.5)
                .lineSpacing(0)
                .foregroundStyle(Color.white)
                .lineLimit(3)
                .truncationMode(.tail)
                .multilineTextAlignment(.leading)
                .padding(.top, conSobretitulo ? V4Espacio.s2 - 2 : 0)
                .accessibilityAddTraits(.isHeader)
            if let sub = partes.secundario, !sinSubtitulo {
                Text(sub)
                    .font(V4Rol.cuerpo.font)
                    .foregroundStyle(Color.white.opacity(0.72))
                    .lineLimit(letraGrande ? 2 : 1)
                    .padding(.top, V4Espacio.s2)
            }
            fila(glifo: "calendar-dots", texto: fecha, fuerte: true)
                .padding(.top, V4Espacio.s3)
            if let recinto = funcion.recinto, !recinto.isEmpty {
                fila(glifo: "map-pin", texto: recinto, fuerte: false)
                    .padding(.top, V4Espacio.s1)
            }
        }
    }

    private func fila(glifo: String, texto: String, fuerte: Bool) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: V4Espacio.s2) {
            V4Glifo(glifo, .regular, tam: 18)
                .foregroundStyle(Color.white.opacity(0.72))
            Group {
                // «mié 30 dic · 20:00»: si no cabe en un renglón (teléfono acostado), la hora baja entera y el punto no cuelga.
                if let punto = texto.range(of: " · ", options: .backwards) {
                    ViewThatFits(in: .horizontal) {
                        Text(texto)
                        Text(texto.replacingCharacters(in: punto, with: "\n"))
                    }
                    .accessibilityLabel(texto)
                } else {
                    Text(texto)
                }
            }
                .font(fuerte ? V4Rol.fuerte.font : V4Rol.cuerpo.font)
                .foregroundStyle(Color.white.opacity(fuerte ? 1 : 0.85))
                .lineLimit(letraGrande ? 3 : 2)
                .minimumScaleFactor(letraGrande ? 1 : 0.85)
        }
    }

    private func lineaDeCredito(_ credito: V4CreditoDeArte) -> some View {
        let texto: Text = Text(credito.texto)
            .font(Font.custom(V4Fuente.regular, size: 12, relativeTo: .caption))
        return Group {
            if let url = credito.url {
                CreditoDeFoto(credito: credito.texto, fuente: url) { texto.underline() }
            } else {
                texto
            }
        }
        .foregroundStyle(Color.white.opacity(0.78))
        .lineLimit(1)
        .frame(maxWidth: ancho * 0.5, alignment: .trailing)
        .padding(.horizontal, V4Espacio.s2)
        .padding(.vertical, 2)
        .background(Capsule(style: .continuous).fill(Color.black.opacity(0.28)))
    }

    // MARK: Cuenta

    @ViewBuilder
    private var filaDeCuenta: some View {
        if let cuenta {
            switch cuenta {
            case .enCurso(let hace):
                celda(valor: V4CuentaRegresiva.textoEnCurso(haceMinutos: hace), rotulo: nil, ancha: true)
                    .accessibilityElement(children: .ignore)
                    .accessibilityLabel(cuenta.frase)
            case .terminada:
                EmptyView()
            default:
                HStack(spacing: V4Espacio.s2) {
                    ForEach(Array(cuenta.celdas.enumerated()), id: \.offset) { (item: (offset: Int, element: (valor: String, rotulo: String))) in
                        celda(valor: item.element.valor, rotulo: item.element.rotulo, ancha: false)
                    }
                }
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(cuenta.frase)
                .accessibilityIdentifier("inicio.cuenta-regresiva")
            }
        }
    }

    private func celda(valor: String, rotulo: String?, ancha: Bool) -> some View {
        let forma: RoundedRectangle = RoundedRectangle(cornerRadius: V4Radio.md, style: .continuous)
        return VStack(spacing: 2) {
            Text(valor)
                .v4(ancha ? V4Rol.fuerte : V4Rol.cifraL)
                .foregroundStyle(Color.white)
                .lineLimit(1)
                .minimumScaleFactor(0.6)
            if let rotulo {
                Text(rotulo)
                    .font(V4Rol.etiqueta.font)
                    .foregroundStyle(Color.white.opacity(0.72))
                    .lineLimit(1)
            }
        }
        .frame(maxWidth: .infinity, minHeight: ancha ? 56 : 68)
        .background(forma.fill(Color.white.opacity(0.07)))
        .overlay(forma.strokeBorder(Color.white.opacity(0.14), lineWidth: 1))
    }

    // MARK: Pie

    @ViewBuilder
    private var pie: some View {
        if pieEnColumna {
            VStack(alignment: .leading, spacing: V4Espacio.s3) {
                // Letra grande: «2 boletos» y el lugar en dos renglones; hoy o en curso, en uno solo.
                resumenDelPie(unRenglon: !letraGrande)
                botonQR(ancho: true)
            }
        } else {
            HStack(alignment: .center, spacing: V4Espacio.s3) {
                resumenDelPie(unRenglon: false)
                    .frame(maxWidth: .infinity, alignment: .leading)
                botonQR(ancho: false)
                    .fixedSize(horizontal: true, vertical: false)
            }
        }
    }

    private func resumenDelPie(unRenglon: Bool) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            if unRenglon {
                Text(([Formato.boletos(funcion.boletos), funcion.detalleDelPie].filter { (t: String) -> Bool in !t.isEmpty }).joined(separator: " · "))
                    .font(V4Rol.etiqueta.font)
                    .foregroundStyle(Color.white.opacity(0.8))
                    .lineLimit(1)
            } else {
                Text(Formato.boletos(funcion.boletos))
                    .font(Font.custom(V4Fuente.anchoSemibold, size: 18, relativeTo: .headline))
                    .foregroundStyle(Color.white)
                    .lineLimit(letraGrande ? nil : 1)
                    .minimumScaleFactor(letraGrande ? 1 : 0.8)
                if !funcion.detalleDelPie.isEmpty {
                    Text(funcion.detalleDelPie)
                        .font(V4Rol.etiqueta.font)
                        .foregroundStyle(Color.white.opacity(0.72))
                        .lineLimit(letraGrande ? nil : 2)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
        }
    }

    private func botonQR(ancho completo: Bool) -> some View {
        Button {
            Haptica.toque(.light)
            alAbrirQR()
        } label: {
            HStack(spacing: V4Espacio.s2) {
                V4Glifo("qr-code", .regular, tam: 22)
                Text("Abrir QR")
                    .font(V4Rol.fuerte.font)
                    .lineLimit(1)
            }
            .foregroundStyle(V4Negro.marca)
            .padding(.horizontal, V4Espacio.s6)
            .frame(maxWidth: completo ? .infinity : nil, minHeight: 52)
            .background(Capsule(style: .continuous).fill(V4Oro.c200))
            .contentShape(Capsule(style: .continuous))
        }
        .buttonStyle(V4EstiloPulsado(hundimiento: 0.96))
        .accessibilityLabel("Abrir QR")
        .accessibilityHint("Abre el código de tu primer boleto; funciona sin señal")
        .accessibilityIdentifier("inicio.abrir-qr")
    }
}

// MARK: Otro evento el mismo día

/// La tarjeta compacta de otra función del mismo día (76 pt); al tocarla pasa al frente y la principal ocupa su lugar.
struct V4OtroEventoDelDia: View {
    @Environment(\.piel) private var piel
    let rotulo: String
    let funcion: V4FuncionConBoleto
    let hora: String
    let fuente: V4ArteFuente
    let glifo: String
    let accion: () -> Void

    var body: some View {
        let c: V4Colores = piel.v4
        Button {
            Haptica.toque(.light)
            accion()
        } label: {
            V4Tarjeta(relleno: V4Espacio.s3, radio: V4Radio.lg) {
                HStack(spacing: V4Espacio.s3) {
                    V4Arte(fuente, glifo: glifo)
                        .frame(width: 52, height: 52)
                        .clipShape(RoundedRectangle(cornerRadius: V4Radio.sm, style: .continuous))
                    VStack(alignment: .leading, spacing: 2) {
                        Text(rotulo)
                            .font(V4Rol.meta.font)
                            .foregroundStyle(c.goldText)
                            .lineLimit(1)
                        Text(funcion.titulo)
                            .font(V4Rol.fuerte.font)
                            .foregroundStyle(c.tx)
                            .lineLimit(1)
                        Text(([hora, Formato.boletos(funcion.boletos)].filter { (t: String) -> Bool in !t.isEmpty }).joined(separator: " · "))
                            .font(V4Rol.meta.font)
                            .foregroundStyle(c.tx2)
                            .lineLimit(1)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    V4Glifo("arrows-left-right", .relleno, tam: 20)
                        .foregroundStyle(c.tx3)
                }
                .frame(minHeight: 52)
            }
        }
        .buttonStyle(V4EstiloPulsado(hundimiento: 0.98))
        .accessibilityLabel("\(rotulo): \(funcion.titulo), \(hora)")
        .accessibilityHint("Pasa esta función al frente")
        .accessibilityIdentifier("inicio.otro-evento-del-dia")
    }
}

// MARK: Accesos

/// Mis boletos, Cómo llegar, Agregar al calendario y Transferir: cada uno lleva a la función real. Sin boleto transferible no sale
/// «Transferir»; sin lugar al que llevar, no sale «Cómo llegar».
struct V4AccesosDelBoleto: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoDeLetra
    let accesos: [V4Acceso]
    let urlDelMapa: URL?
    let alMisBoletos: () -> Void
    let alComoLlegar: () -> Void
    let alCalendario: () -> Void
    let alTransferir: () -> Void

    /// Letra grande (maqueta 9a): 2 × 2 con el ícono a la izquierda y, con letra enorme (2×), una sola columna.
    private var columnas: Int {
        let escala: CGFloat = Adaptable.escalaDeLetra(tamanoDeLetra)
        if escala >= 1.8 { return 1 }
        return Adaptable.esLetraGrande(tamanoDeLetra) ? 2 : accesos.count
    }

    var body: some View {
        Group {
            if Adaptable.esLetraGrande(tamanoDeLetra) {
                LazyVGrid(
                    columns: Array(repeating: GridItem(.flexible(), spacing: V4Espacio.s2, alignment: .leading), count: columnas),
                    alignment: .leading, spacing: V4Espacio.s3
                ) {
                    ForEach(accesos, id: \.self) { (acceso: V4Acceso) in
                        boton(acceso, enFila: true)
                    }
                }
            } else {
                HStack(alignment: .top, spacing: V4Espacio.s2) {
                    ForEach(accesos, id: \.self) { (acceso: V4Acceso) in
                        boton(acceso, enFila: false)
                    }
                }
            }
        }
        .dynamicTypeSize(...DynamicTypeSize.accessibility2)
    }

    private func boton(_ acceso: V4Acceso, enFila: Bool) -> some View {
        let c: V4Colores = piel.v4
        let datos: (titulo: String, glifo: String, id: String, accion: () -> Void) = datosDe(acceso)
        return Button {
            Haptica.toque(.light)
            datos.accion()
        } label: {
            Group {
                if enFila {
                    HStack(spacing: V4Espacio.s3) {
                        tile(acceso, glifo: datos.glifo)
                        Text(datos.titulo)
                            .font(V4Rol.fuerte.font)
                            .foregroundStyle(c.tx)
                            .multilineTextAlignment(.leading)
                            .fixedSize(horizontal: false, vertical: true)
                            .frame(maxWidth: .infinity, alignment: .leading)
                    }
                } else {
                    VStack(spacing: V4Espacio.s2) {
                        tile(acceso, glifo: datos.glifo)
                        // La palabra más larga («Transferir») baja de tamaño antes de partirse en dos renglones (teléfono acostado).
                        V4TextoSinCortes(datos.titulo, rol: V4Rol.etiqueta, maxLineas: 2, alineacion: .center)
                            .foregroundStyle(c.tx)
                    }
                }
            }
            .frame(maxWidth: .infinity, minHeight: V4Espacio.toque, alignment: enFila ? .leading : .center)
            .contentShape(Rectangle())
        }
        .buttonStyle(V4EstiloPulsado(hundimiento: 0.95))
        .accessibilityIdentifier(datos.id)
    }

    private func datosDe(_ acceso: V4Acceso) -> (titulo: String, glifo: String, id: String, accion: () -> Void) {
        switch acceso {
        case .misBoletos: return ("Mis boletos", "ticket", "inicio.acceso-boletos", alMisBoletos)
        case .comoLlegar: return ("Cómo llegar", "navigation-arrow", "inicio.acceso-llegar", alComoLlegar)
        case .calendario: return ("Agregar al calendario", "calendar-dots", "inicio.acceso-calendario", alCalendario)
        case .transferir: return ("Transferir", "paper-plane-tilt", "inicio.acceso-transferir", alTransferir)
        }
    }

    /// La clave del ícono de módulo (set v5, 3D) de cada acceso.
    private func claveDeIcono(_ acceso: V4Acceso) -> String {
        switch acceso {
        case .misBoletos: return "boletos"
        case .comoLlegar: return "como_llegar"
        case .calendario: return "agregar_calendario"
        case .transferir: return "transferencias"
        }
    }

    /// El ícono de 56 pt del set v5; mientras una clave no tenga imagen, el tile de color con el glifo relleno.
    @ViewBuilder
    private func tile(_ acceso: V4Acceso, glifo: String) -> some View {
        let clave: String = claveDeIcono(acceso)
        if V4IconoModulo.tieneImagen(clave) {
            V4IconoModulo(clave, lado: 56)
        } else {
            tileDeRespaldo(acceso, glifo: glifo)
        }
    }

    /// El tile de 56 pt con el color de su módulo y el glifo relleno.
    private func tileDeRespaldo(_ acceso: V4Acceso, glifo: String) -> some View {
        let forma: RoundedRectangle = RoundedRectangle(cornerRadius: 56 * V4Radio.tile, style: .continuous)
        let color: Color = colorDe(acceso)
        let letra: Color = acceso == .misBoletos ? V4Oro.c300 : Color.white
        return ZStack {
            forma.fill(LinearGradient(colors: [color.opacity(0.9), color], startPoint: .top, endPoint: .bottom))
            forma.strokeBorder(Color.white.opacity(0.18), lineWidth: 1)
            V4Glifo(glifo, .relleno, tam: 30)
                .foregroundStyle(letra)
        }
        .frame(width: 56, height: 56)
        .shadow(color: color.opacity(0.32), radius: 10, x: 0, y: 6)
        .accessibilityHidden(true)
    }

    private func colorDe(_ acceso: V4Acceso) -> Color {
        switch acceso {
        case .misBoletos: return V4Negro.boleto
        case .comoLlegar: return V4Modulos.esmeralda
        case .calendario: return V4Modulos.ambar
        case .transferir: return V4Modulos.violeta
        }
    }
}
