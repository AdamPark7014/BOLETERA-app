import SwiftUI

// Ficha del evento, sistema v2 (solo el comprador): el cartel a sangre con el título encima, los botones de arriba en vidrio
// (volver, asistente, compartir) y los datos de cuándo y dónde ANTES del mapa. La barra de navegación del sistema se oculta
// mientras el cartel está a la vista: ya no hay un título de una línea cortado por debajo de la barra (COMP-R4-07).

/// El cartel de la ficha: a todo el ancho, con la categoría y la fecha en dorado y el título grande al pie sobre un velo oscuro.
/// Siempre es un bloque oscuro (como el héroe de Inicio): el texto es blanco en Noche y en Marfil.
struct EventoHeroeV2: View {
    let evento: EventoCatalogo
    /// Alto TOTAL del cartel, contando lo que mide la barra de estado (el cartel sube hasta el borde de la pantalla).
    let alto: CGFloat
    /// Lo que mide la barra de estado: el cartel sube esto para quedar a sangre.
    let superior: CGFloat

    private var noche: BtColores { BtTemas.noche }

    /// «SÁB 20 DIC · 20:30» en dorado; si la fecha no llegó, solo la categoría.
    private var sobretitulo: String {
        var partes: [String] = []
        let categoria: String = CategoriaEvento.nombre(evento.category)
        if !categoria.isEmpty { partes.append(categoria) }
        let cuando: String = CompradorLogica.diaYHora(evento.startsAt, zona: Formato.zonaDelEvento(evento.timezone))
        if !cuando.isEmpty { partes.append(cuando) }
        return partes.joined(separator: " · ").uppercased()
    }

    var body: some View {
        // La base es un bloque vacío del ancho que le dan y del alto del cartel: la imagen, el velo y el texto van en `overlay`,
        // que NO le cambian el tamaño. Antes eran hijos de un `ZStack` y la imagen (`scaledToFill`) lo ensanchaba más que la
        // pantalla: toda la columna de la ficha quedaba corrida a la izquierda y cortada («A EN EL FORO», captura de CI 20-12).
        Color.clear
            .frame(maxWidth: .infinity)
            .frame(height: alto)
            .overlay {
                CarteleraCartel(
                    url: Configuracion.urlImagen(evento.image), categoria: evento.category, id: evento.id,
                    conGlifo: false, titulo: evento.title
                )
            }
            .overlay {
                LinearGradient(
                    stops: [
                        .init(color: Color.black.opacity(0.35), location: 0),
                        .init(color: Color.black.opacity(0), location: 0.28),
                        .init(color: noche.canvas.opacity(0.55), location: 0.62),
                        .init(color: noche.canvas.opacity(0.96), location: 1)
                    ],
                    startPoint: .top, endPoint: .bottom
                )
            }
            .overlay(alignment: .bottomLeading) {
                VStack(alignment: .leading, spacing: Esp.s) {
                    if !sobretitulo.isEmpty {
                        Text(sobretitulo)
                            .btRol(BtLetra.overline)
                            .foregroundStyle(noche.gold)
                            .lineLimit(2)
                    }
                    Text(evento.title)
                        .btRol(BtLetra.hero)
                        .foregroundStyle(noche.text1)
                        .multilineTextAlignment(.leading)
                        .lineLimit(4)
                        .minimumScaleFactor(0.7)
                        .accessibilityAddTraits(.isHeader)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, Esp.margen)
                .padding(.bottom, Esp.m)
            }
            .clipped()
            .padding(.top, -superior)
    }
}

/// Botón redondo de vidrio sobre el cartel (44 pt visibles, 48 de toque).
struct EventoBotonVidrio: View {
    let icono: String
    let etiqueta: String
    /// El corazón de guardados se rellena y se enciende en oro al estar guardado.
    var relleno = false
    var tinta: Color? = nil
    var accion: (() -> Void)? = nil

    private var cara: some View {
        IconoBT(icono, tam: 22, relleno: relleno)
            .foregroundStyle(tinta ?? BtTemas.noche.text1)
            .frame(width: BtTamano.tactilMinimo - 4, height: BtTamano.tactilMinimo - 4)
            // Más oscuro que el vidrio común: con la franja del color de la pantalla (Marfil, crema) detrás, el vidrio fino se veía gris
            // claro con el ícono blanco casi perdido (captura de CI 20-12).
            .background(Color.black.opacity(0.32), in: Capsule())
            .btVidrio()
            .frame(width: BtTamano.tactilMinimo, height: BtTamano.tactilMinimo)
            .contentShape(Rectangle())
    }

    var body: some View {
        if let accion {
            Button(action: accion) { cara }
                .buttonStyle(EstiloPresionado())
                .accessibilityLabel(etiqueta)
        } else {
            cara.accessibilityLabel(etiqueta)
        }
    }
}

/// Los botones de arriba de la ficha con el cartel a sangre: volver a la izquierda; asistente y compartir a la derecha.
struct EventoBarraFlotante: View {
    @Environment(SessionStore.self) private var sesion
    let evento: EventoCatalogo
    let conAsistente: Bool
    let alVolver: () -> Void
    let alAsistente: () -> Void

    var body: some View {
        let guardado: Bool = GuardadosModelo.compartido.estaGuardado(evento.id)
        HStack(spacing: Esp.s) {
            EventoBotonVidrio(icono: "ph_caret_left", etiqueta: "Volver", accion: alVolver)
            Spacer(minLength: 0)
            if conAsistente {
                EventoBotonVidrio(icono: "ph_sparkle", etiqueta: "Preguntar sobre este evento", accion: alAsistente)
            }
            EventoBotonVidrio(
                icono: "ph_heart",
                etiqueta: guardado ? "Quitar de guardados" : "Guardar evento",
                relleno: guardado,
                tinta: guardado ? BtTemas.noche.gold : nil,
                accion: { GuardadosModelo.compartido.alternar(evento.id, api: sesion.comprador) }
            )
            ShareLink(
                item: Configuracion.urlEvento(slug: evento.slug),
                subject: Text(evento.title),
                message: Text(CompraEnlaces.textoCompartir(evento))
            ) {
                EventoBotonVidrio(icono: "ph_export", etiqueta: "Compartir evento")
            }
        }
        .padding(.horizontal, Esp.s)
    }
}

/// La barra fija de abajo cuando todavía no hay zona elegida (maqueta 02): a la izquierda «desde» y el precio más bajo, a la derecha una
/// pastilla dorada VIVA «Elegir lugares». Al tocarla la ficha lleva al mapa (o a la lista de zonas). Si la zona que se tocó está
/// agotada, la izquierda la nombra («Platea sin lugares») y el botón dice «Elegir otra».
struct EventoElegirBoletosV2: View {
    @Environment(\.piel) private var piel
    let evento: EventoCatalogo
    /// La zona agotada que se acaba de tocar: la barra la nombra en vez de seguir con «desde $…» de otra zona.
    var zonaAgotada: String? = nil
    let accion: () -> Void

    /// La frase completa, para VoiceOver («Elegir boletos · desde $870.48»).
    private var titulo: String {
        CarteleraLogica.tituloElegirBoletos(desde: CarteleraLogica.desdeTexto(evento), zonaAgotada: zonaAgotada)
    }

    private var apoyo: (arriba: String, abajo: String?)? {
        let desde: Double? = CarteleraLogica.estaAgotado(evento) || evento.minPriceAllIn <= 0 ? nil : evento.minPriceAllIn
        return FichaTresD.apoyoDeElegir(zonaAgotada: zonaAgotada, desde: desde)
    }

    private var boton: some View {
        BotonPrincipal(titulo: FichaTresD.botonDeElegir(zonaAgotada: zonaAgotada), tamano: 16, accion: accion)
            .accessibilityLabel(titulo)
            .accessibilityHint("Lleva al mapa para elegir la zona y los asientos")
            .accessibilityIdentifier("comprar-elige-zona")
    }

    private func textoDeApoyo(_ apoyo: (arriba: String, abajo: String?)) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(apoyo.arriba)
                .btRol(BtLetra.callout)
                .foregroundStyle(piel.bt.text2)
                .lineLimit(2)
            if let abajo = apoyo.abajo {
                Text(abajo)
                    .font(Tipografia.cifra(24, .bold))
                    .foregroundStyle(piel.bt.text1)
                    .lineLimit(1)
                    .minimumScaleFactor(0.7)
            }
        }
        .accessibilityHidden(true)
    }

    var body: some View {
        if let apoyo {
            ViewThatFits(in: .horizontal) {
                HStack(alignment: .center, spacing: Esp.m) {
                    textoDeApoyo(apoyo)
                        .fixedSize(horizontal: true, vertical: false)
                    boton
                }
                VStack(alignment: .leading, spacing: Esp.s) {
                    textoDeApoyo(apoyo)
                    boton
                }
            }
        } else {
            boton
        }
    }
}
