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
        case "MUSIC": return ColorModulo.oro
        case "SPORTS": return ColorModulo.azul
        case "THEATER": return ColorModulo.coral
        case "COMEDY": return ColorModulo.ambar
        case "FESTIVAL": return ColorModulo.turquesa
        case "FAMILY": return ColorModulo.verde
        case "CONFERENCE": return ColorModulo.morado
        case "ARTS": return ColorModulo.morado
        default: return ColorModulo.oro
        }
    }
}

// MARK: Cartel

/// Cartel de un evento: la imagen sobre una tinta por categoría, así nunca queda un hueco gris
/// mientras carga o si el evento no tiene imagen. El tamaño lo pone quien lo usa.
struct CarteleraCartel: View {
    let url: URL?
    let categoria: String?
    let id: String

    var body: some View {
        let tinta: CarteleraTinta = CarteleraLogica.tinta(categoria: categoria, id: id)
        ZStack {
            LinearGradient(
                colors: [Color(hex: tinta.claro), Color(hex: tinta.oscuro)],
                startPoint: .topLeading,
                endPoint: .bottomTrailing
            )
            Image(systemName: CategoriaEvento.icono(categoria))
                .font(.system(size: 34, weight: .semibold))
                .foregroundStyle(Marca.doradoSuave.opacity(0.8))
                .accessibilityHidden(true)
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
    }
}

// MARK: Una línea con ícono de color

struct CarteleraDato: View {
    @Environment(\.piel) private var piel
    let icono: String
    let color: Color
    let texto: String
    var tamano: CGFloat = 14

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 6) {
            Image(systemName: icono)
                .font(.system(size: tamano - 1, weight: .semibold))
                .foregroundStyle(color)
                .frame(width: 18)
                .accessibilityHidden(true)
            Text(texto)
                .font(Tipografia.texto(tamano))
                .foregroundStyle(piel.tintaSuave)
                .lineLimit(2)
                .frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}

// MARK: Tarjeta de la lista

struct CarteleraTarjeta: View {
    @Environment(\.piel) private var piel
    let evento: EventoCatalogo

    var body: some View {
        HStack(alignment: .top, spacing: 14) {
            CarteleraCartel(url: Configuracion.urlImagen(evento.image), categoria: evento.category, id: evento.id)
                .frame(width: 92, height: 124)
                .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
            textos
        }
        .tarjeta(piel, relleno: 12)
        .accessibilityElement(children: .combine)
        .accessibilityHint("Abre el evento")
    }

    private var textos: some View {
        VStack(alignment: .leading, spacing: 6) {
            Insignia(
                texto: CategoriaEvento.nombre(evento.category),
                color: CarteleraEstilo.color(evento.category),
                tamano: 11
            )
            Text(evento.title)
                .font(Tipografia.texto(17, .bold))
                .foregroundStyle(piel.tinta)
                .lineLimit(2)
                .multilineTextAlignment(.leading)
            CarteleraDato(icono: "calendar", color: ColorModulo.azul, texto: Formato.fechaHora(evento.startsAt))
            let lugar: String = CarteleraLogica.lugar(evento)
            if !lugar.isEmpty {
                CarteleraDato(icono: "mappin.and.ellipse", color: ColorModulo.coral, texto: lugar)
            }
            Spacer(minLength: 0)
            precio
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    @ViewBuilder
    private var precio: some View {
        if CarteleraLogica.estaAgotado(evento) {
            Insignia(texto: "Agotado", color: piel.peligro, tamano: 12)
        } else if let desde = CarteleraLogica.desdeTexto(evento) {
            Text(desde)
                .font(Tipografia.cifra(16))
                .foregroundStyle(Marca.doradoSuave)
        }
    }
}

// MARK: Cartel grande

/// El evento que va grande arriba de la cartelera.
struct CarteleraDestacado: View {
    @Environment(\.piel) private var piel
    let evento: EventoCatalogo

    var body: some View {
        Color.clear
            .frame(maxWidth: .infinity)
            .frame(height: 420)
            .overlay {
                CarteleraCartel(url: Configuracion.urlImagen(evento.image), categoria: evento.category, id: evento.id)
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
            HStack(spacing: 8) {
                Insignia(
                    texto: CategoriaEvento.nombre(evento.category),
                    color: CarteleraEstilo.color(evento.category),
                    tamano: 12
                )
                if CarteleraLogica.estaAgotado(evento) {
                    Insignia(texto: "Agotado", color: piel.peligro, tamano: 12)
                }
            }
            Text(evento.title.uppercased())
                .font(Tipografia.titulo(32))
                .foregroundStyle(piel.tinta)
                .lineLimit(3)
                .minimumScaleFactor(0.7)
                .multilineTextAlignment(.leading)
            Text(Formato.fechaHora(evento.startsAt))
                .font(Tipografia.texto(15, .semibold))
                .foregroundStyle(piel.tinta)
            let lugar: String = CarteleraLogica.lugar(evento)
            if !lugar.isEmpty {
                Text(lugar)
                    .font(Tipografia.texto(14))
                    .foregroundStyle(piel.tintaSuave)
                    .lineLimit(1)
            }
            if !CarteleraLogica.estaAgotado(evento), let desde = CarteleraLogica.desdeTexto(evento) {
                Text(desde)
                    .font(Tipografia.cifra(18))
                    .foregroundStyle(Marca.doradoSuave)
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
        Button(action: accion) {
            HStack(spacing: 6) {
                Image(systemName: icono)
                    .font(.system(size: 14, weight: .semibold))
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
                        color: ColorModulo.oro,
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

/// Tarjetas de evento que abren la ficha. Se usa en Inicio, Buscar y la página del artista.
struct CarteleraLista: View {
    let eventos: [EventoCatalogo]

    var body: some View {
        LazyVStack(spacing: 12) {
            ForEach(eventos, id: \.id) { (evento: EventoCatalogo) in
                NavigationLink(value: CarteleraDestino.evento(evento.slug)) {
                    CarteleraTarjeta(evento: evento)
                }
                .buttonStyle(EstiloPresionado())
            }
        }
    }
}
