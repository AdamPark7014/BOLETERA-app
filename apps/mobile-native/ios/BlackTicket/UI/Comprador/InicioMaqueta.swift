import SwiftUI

// Inicio del comprador, sistema v2 en teléfono vertical (maqueta 01): arriba la ciudad y la lupa, UN evento principal (la foto aparte, el
// texto debajo y un solo botón dorado), las fichas de filtro y una lista plana de eventos. Sin carruseles ni pósters recortados.

/// El evento principal: foto arriba, y debajo cuándo, el título grande, dónde, «desde $X» y «Ver boletos».
struct InicioPrincipalTarjeta: View {
    @Environment(\.piel) private var piel
    let evento: EventoCatalogo
    let ahora: Date

    private var colores: BtColores { piel.bt }

    var body: some View {
        let agotado: Bool = CarteleraLogica.estaAgotado(evento)
        let sobretitulo: String = InicioMaquetaLogica.sobretitulo(evento, ahora: ahora)
        let lugar: String = CarteleraLogica.lugar(evento)
        VStack(alignment: .leading, spacing: 0) {
            NavigationLink(value: CarteleraDestino.evento(evento.slug)) {
                VStack(alignment: .leading, spacing: 0) {
                    CarteleraCartel(
                        url: Configuracion.urlImagen(evento.image), categoria: evento.category, id: evento.id,
                        conGlifo: false, titulo: evento.title
                    )
                    .frame(maxWidth: .infinity)
                    .frame(height: 176)
                    .clipped()
                    VStack(alignment: .leading, spacing: Esp.s) {
                        if !sobretitulo.isEmpty {
                            Text(sobretitulo)
                                .btRol(BtLetra.overline)
                                .foregroundStyle(colores.goldText)
                                .lineLimit(2)
                        }
                        Text(evento.title)
                            .btRol(BtLetra.hero)
                            .foregroundStyle(colores.text1)
                            .multilineTextAlignment(.leading)
                            .lineLimit(3)
                            .minimumScaleFactor(0.7)
                            .accessibilityAddTraits(.isHeader)
                        if !lugar.isEmpty {
                            Text(lugar)
                                .btRol(BtLetra.callout)
                                .foregroundStyle(colores.text2)
                                .lineLimit(2)
                        }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.horizontal, Esp.m)
                    .padding(.top, Esp.m)
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(EstiloPresionado())
            filaDeCompra(agotado: agotado)
                .padding(.horizontal, Esp.m)
                .padding(.top, Esp.m)
                .padding(.bottom, Esp.m)
        }
        .background(colores.surface2, in: RoundedRectangle(cornerRadius: Radio.tarjeta + 8, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: Radio.tarjeta + 8, style: .continuous).strokeBorder(colores.hairline, lineWidth: 1))
        .clipShape(RoundedRectangle(cornerRadius: Radio.tarjeta + 8, style: .continuous))
        .accessibilityIdentifier("inicio.principal")
    }

    /// «desde $870.48» a la izquierda y «Ver boletos» a la derecha. Con letra grande el botón baja y ocupa el ancho.
    @ViewBuilder
    private func filaDeCompra(agotado: Bool) -> some View {
        let boton = NavigationLink(value: CarteleraDestino.evento(evento.slug)) {
            Text(agotado ? "Ver evento" : "Ver boletos")
                .btRol(BtLetra.bodyStrong)
                .lineLimit(1)
                .minimumScaleFactor(0.85)
        }
        .buttonStyle(BtEstiloBoton(tipo: .principal, colores: colores, habilitado: true))
        .accessibilityIdentifier("inicio.ver-boletos")
        ViewThatFits(in: .horizontal) {
            HStack(alignment: .center, spacing: Esp.m) {
                precio(agotado: agotado)
                    .frame(maxWidth: .infinity, alignment: .leading)
                boton.frame(width: 148)
            }
            VStack(alignment: .leading, spacing: Esp.s) {
                precio(agotado: agotado)
                boton
            }
        }
    }

    @ViewBuilder
    private func precio(agotado: Bool) -> some View {
        if agotado {
            Text("Agotado")
                .btRol(BtLetra.headline)
                .foregroundStyle(colores.text2)
        } else if evento.minPriceAllIn > 0 {
            VStack(alignment: .leading, spacing: 0) {
                Text("desde")
                    .btRol(BtLetra.callout)
                    .foregroundStyle(colores.text2)
                Text(PrecioFicha.texto(evento.minPriceAllIn))
                    .font(Tipografia.cifra(32, .bold))
                    .foregroundStyle(colores.text1)
                    .lineLimit(1)
                    .minimumScaleFactor(0.7)
            }
            .accessibilityElement(children: .combine)
        } else {
            EmptyView()
        }
    }
}

/// Una fila de la lista plana: foto cuadrada, título, «Vie 25 dic · Arena Monterrey» y «desde $480.00» a la derecha.
struct InicioFilaPlana: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamano
    let evento: EventoCatalogo
    /// Para el aviso de una preventa («Venta abre vie 19 · 11:00»).
    var ahora: Date = Date()

    private var colores: BtColores { piel.bt }

    var body: some View {
        let agotado: Bool = CarteleraLogica.estaAgotado(evento)
        Group {
            if Adaptable.esLetraGrande(tamano) {
                // Letra grande: la foto a un lado y el precio debajo del texto, nada se corta.
                HStack(alignment: .top, spacing: Esp.m) {
                    foto(agotado: agotado)
                    VStack(alignment: .leading, spacing: Esp.mini) {
                        textos
                        precio(agotado: agotado, alineado: .leading)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
            } else {
                HStack(alignment: .center, spacing: Esp.m) {
                    foto(agotado: agotado)
                    textos.frame(maxWidth: .infinity, alignment: .leading)
                    precio(agotado: agotado, alineado: .trailing)
                }
            }
        }
        .padding(.vertical, Esp.s + 2)
        .frame(minHeight: 72)
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
        .accessibilityHint("Abre el evento")
    }

    private func foto(agotado: Bool) -> some View {
        CarteleraCartel(
            url: Configuracion.urlImagen(evento.image), categoria: evento.category, id: evento.id,
            conGlifo: false, titulo: evento.title
        )
        .frame(width: 56, height: 56)
        .saturation(agotado ? 0.35 : 1)
        .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
    }

    private var textos: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(evento.title)
                .btRol(BtLetra.headline)
                .foregroundStyle(colores.text1)
                .lineLimit(2)
                .multilineTextAlignment(.leading)
            let subtitulo: String = InicioMaquetaLogica.subtitulo(evento)
            if !subtitulo.isEmpty {
                Text(subtitulo)
                    .btRol(BtLetra.callout)
                    .foregroundStyle(colores.text2)
                    .lineLimit(2)
                    .multilineTextAlignment(.leading)
            }
            if let venta = InicioMaquetaLogica.avisoDeVenta(evento, ahora: ahora) {
                Text(venta)
                    .btRol(BtLetra.callout)
                    .foregroundStyle(colores.goldText)
                    .lineLimit(2)
                    .multilineTextAlignment(.leading)
            }
        }
    }

    @ViewBuilder
    private func precio(agotado: Bool, alineado: HorizontalAlignment) -> some View {
        if agotado {
            Text("Agotado")
                .btRol(BtLetra.callout)
                .foregroundStyle(colores.text2)
        } else if evento.minPriceAllIn > 0 {
            VStack(alignment: alineado, spacing: 0) {
                Text("desde")
                    .btRol(BtLetra.callout)
                    .foregroundStyle(colores.text2)
                Text(PrecioFicha.texto(evento.minPriceAllIn))
                    .font(Tipografia.cifra(18, .bold))
                    .foregroundStyle(colores.text1)
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
            }
            .fixedSize(horizontal: true, vertical: false)
            .accessibilityElement(children: .combine)
        }
    }
}

/// La lista plana de Inicio: una fila por evento, con filete entre ellas.
struct InicioListaPlana: View {
    @Environment(\.piel) private var piel
    let eventos: [EventoCatalogo]
    var ahora: Date = Date()

    var body: some View {
        LazyVStack(spacing: 0) {
            ForEach(Array(eventos.enumerated()), id: \.element.id) { (indice: Int, evento: EventoCatalogo) in
                NavigationLink(value: CarteleraDestino.evento(evento.slug)) {
                    InicioFilaPlana(evento: evento, ahora: ahora)
                }
                .buttonStyle(EstiloPresionado())
                if indice < eventos.count - 1 {
                    Rectangle().fill(piel.bt.hairline).frame(height: 1)
                }
            }
        }
    }
}
