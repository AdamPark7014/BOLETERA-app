import Observation
import SwiftUI

/// Cartelera del comprador: el evento destacado, filtros por categoría y la lista de eventos.
/// Datos: `GET discovery/events` (público). Sin señal con lista previa: se queda la lista y un aviso.
@MainActor
@Observable
final class InicioModelo {

    private(set) var estado: EstadoCarga<[EventoCatalogo]> = .inicial
    /// Aviso cuando falló un refresco pero ya había lista en pantalla.
    private(set) var aviso: String?
    /// Categoría elegida en los chips; nil = todo.
    var categoria: String?

    @ObservationIgnored private var ultimaCarga: Date?
    @ObservationIgnored private var cargando = false

    /// Segundos tras los que volver a la pestaña refresca la cartelera sola.
    private let vigenciaSegundos: TimeInterval = 120

    func cargarSiHaceFalta(api: ApiComprador) async {
        if let ultima = ultimaCarga, estado.valor != nil, Date().timeIntervalSince(ultima) < vigenciaSegundos {
            return
        }
        await cargar(api: api)
    }

    func cargar(api: ApiComprador) async {
        if cargando { return }
        cargando = true
        defer { cargando = false }
        if estado.valor == nil { estado = .cargando }
        do {
            let lista = try await api.eventos(limite: 40)
            estado = .listo(lista)
            aviso = nil
            ultimaCarga = Date()
            if let elegida = categoria, !CarteleraLogica.categoriasPresentes(lista).contains(elegida) {
                categoria = nil
            }
        } catch {
            if esCancelacion(error) { return }
            if estado.valor != nil {
                let sinSenal = (error as? ApiError)?.esSinSenal ?? false
                aviso = sinSenal
                    ? "Sin conexión · se muestra la cartelera de la última vez."
                    : mensajeDe(error) + " Se muestra la cartelera de la última vez."
            } else {
                estado = .desde(error)
            }
        }
    }
}

@MainActor
struct InicioView: View {
    @Environment(SessionStore.self) private var sesion
    @Environment(\.piel) private var piel
    @State private var modelo = InicioModelo()

    init() {}

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    EncabezadoPantalla(titulo: "Cartelera", subtitulo: "Lo que viene, con boletos de verdad")
                    if let aviso = modelo.aviso {
                        BannerAviso(texto: aviso, tipo: .aviso)
                    }
                    cuerpo
                }
                .padding(.horizontal, 16)
                .padding(.top, 8)
                .padding(.bottom, 28)
            }
            .refreshable { await modelo.cargar(api: sesion.comprador) }
            .background(piel.fondo.ignoresSafeArea())
            .toolbar(.hidden, for: .navigationBar)
            .navigationDestination(for: CarteleraDestino.self) { (destino: CarteleraDestino) in
                CarteleraDestinoVista(destino: destino)
            }
        }
        .task { await modelo.cargarSiHaceFalta(api: sesion.comprador) }
    }

    @ViewBuilder
    private var cuerpo: some View {
        switch modelo.estado {
        case .inicial, .cargando:
            EstadoCargandoView(texto: "Buscando eventos…")
        case .fallo(let mensaje, let sinSenal):
            EstadoErrorView(mensaje: mensaje, sinSenal: sinSenal, reintentar: {
                Task { await modelo.cargar(api: sesion.comprador) }
            })
        case .listo(let eventos):
            if eventos.isEmpty {
                EstadoVacioView(
                    icono: "ticket.fill",
                    titulo: "Aún no hay eventos",
                    detalle: "Vuelve pronto: aquí aparecen los próximos eventos con boletos.",
                    color: ColorModulo.oro,
                    accionTitulo: "Actualizar",
                    accion: { Task { await modelo.cargar(api: sesion.comprador) } }
                )
            } else {
                InicioContenido(eventos: eventos, categoria: $modelo.categoria)
            }
        }
    }
}

/// Chips, evento destacado y lista, ya con eventos en mano.
struct InicioContenido: View {
    @Environment(\.piel) private var piel
    let eventos: [EventoCatalogo]
    @Binding var categoria: String?

    var body: some View {
        let categorias: [String] = CarteleraLogica.categoriasPresentes(eventos)
        let filtrados: [EventoCatalogo] = CarteleraLogica.filtrar(eventos, categoria: categoria)
        let destacado: EventoCatalogo? = CarteleraLogica.destacado(filtrados)
        let resto: [EventoCatalogo] = CarteleraLogica.sinDestacado(filtrados, destacado: destacado)

        VStack(alignment: .leading, spacing: 16) {
            if categorias.count > 1 {
                CarteleraChips(categorias: categorias, seleccion: $categoria)
            }
            if let destacado {
                NavigationLink(value: CarteleraDestino.evento(destacado.slug)) {
                    CarteleraDestacado(evento: destacado)
                }
                .buttonStyle(EstiloPresionado())
            }
            if !resto.isEmpty {
                Text("Próximos eventos".uppercased())
                    .font(Tipografia.titulo(22))
                    .foregroundStyle(piel.tinta)
                    .accessibilityAddTraits(.isHeader)
                CarteleraLista(eventos: resto)
            }
        }
    }
}
