import SwiftUI

/// Los tres destinos de la barra inferior del promotor.
enum PromotorDestino: String {
    case ventas
    case entradas
    case perfil
}

/// Interfaz del promotor: Ventas, Entradas y Perfil. Solo ve los eventos que el equipo le dio y nunca el cargo por
/// servicio ni la comisión (el servicio no se los manda y esta interfaz no los modela).
///
/// `RootView` la monta con la piel Promotor ya aplicada (`.conPiel(.promotor)`); aquí solo se lee `piel`.
@MainActor
struct PromotorRaizView: View {
    @Environment(\.api) private var api

    @State private var seleccion: String = PromotorDestino.ventas.rawValue
    @State private var eventos = PromotorEventosModelo()
    @State private var resumen = PromotorResumenModelo()

    init() {}

    private static let items: [ItemPestana] = [
        ItemPestana(id: PromotorDestino.ventas.rawValue, titulo: "Ventas", icono: "chart.line.uptrend.xyaxis", color: ColorModulo.verde),
        ItemPestana(id: PromotorDestino.entradas.rawValue, titulo: "Entradas", icono: "person.2.fill", color: ColorModulo.azul),
        ItemPestana(id: PromotorDestino.perfil.rawValue, titulo: "Perfil", icono: "person.crop.circle.fill", color: ColorModulo.coral),
    ]

    var body: some View {
        MarcoConBarra(items: Self.items, seleccion: $seleccion) {
            destinoActual
        }
        .task {
            await eventos.cargar(api: api)
        }
    }

    /// Un `NavigationStack` por destino. Las pestañas guardan sus datos en `eventos` y `resumen`, que viven aquí:
    /// al cambiar de pestaña no se pierde el evento elegido ni lo ya cargado.
    @ViewBuilder
    private var destinoActual: some View {
        switch PromotorDestino(rawValue: seleccion) ?? .ventas {
        case .ventas:
            NavigationStack {
                PromotorMarcoEventos(titulo: "Ventas", eventos: eventos) { (evento: PromotorEvento) in
                    PromotorVentasView(evento: evento, eventos: eventos, resumen: resumen)
                }
            }
        case .entradas:
            NavigationStack {
                PromotorMarcoEventos(titulo: "Entradas", eventos: eventos) { (evento: PromotorEvento) in
                    PromotorEntradasView(evento: evento, eventos: eventos, resumen: resumen)
                }
            }
        case .perfil:
            NavigationStack {
                PerfilEquipoView()
                    .toolbar(.hidden, for: .navigationBar)
            }
        }
    }
}

/// Lo que comparten Ventas y Entradas: el título de la pantalla, el selector de evento arriba y los estados de la
/// lista de eventos (cargando, sin permiso, error, sin eventos). Con un evento a la vista, enseña `contenido`.
@MainActor
struct PromotorMarcoEventos<Contenido: View>: View {
    @Environment(\.piel) private var piel
    @Environment(\.api) private var api

    let titulo: String
    let eventos: PromotorEventosModelo
    @ViewBuilder var contenido: (PromotorEvento) -> Contenido

    @State private var eligiendo = false

    var body: some View {
        VStack(spacing: 0) {
            EncabezadoPantalla(titulo: titulo, tamano: 30)
                .padding(.horizontal, 16)
                .padding(.top, 8)
                .padding(.bottom, 8)
            cuerpo
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(piel.fondo.ignoresSafeArea())
        .toolbar(.hidden, for: .navigationBar)
    }

    @ViewBuilder
    private var cuerpo: some View {
        switch eventos.estado {
        case .inicial, .cargando:
            EstadoCargandoView(texto: "Cargando tus eventos…")
            Spacer(minLength: 0)
        case .fallo(let detalle, let sinSenal):
            ScrollView {
                if eventos.sinPermiso {
                    sinAcceso
                } else {
                    EstadoErrorView(mensaje: detalle, sinSenal: sinSenal, reintentar: reintentar)
                }
            }
            .refreshable { await eventos.cargar(api: api) }
        case .listo(let lista):
            if let actual = eventos.actual {
                conEvento(lista, actual)
            } else {
                ScrollView { sinEventos }
                    .refreshable { await eventos.cargar(api: api) }
            }
        }
    }

    private func reintentar() {
        Task { @MainActor in
            await eventos.cargar(api: api)
        }
    }

    private var sinEventos: some View {
        EstadoVacioView(
            icono: "calendar",
            titulo: "Todavía no tienes eventos",
            detalle: "Cuando el equipo de Black Ticket te dé acceso a uno, aquí verás sus ventas y entradas.",
            color: ColorModulo.verde
        )
    }

    private var sinAcceso: some View {
        EstadoVacioView(
            icono: "lock.fill",
            titulo: "Tu cuenta no tiene acceso a esta sección",
            detalle: "El portal del promotor es para cuentas de promotor. Si crees que es un error, avisa al equipo de Black Ticket.",
            color: ColorModulo.ambar
        )
    }

    private func conEvento(_ lista: [PromotorEvento], _ actual: PromotorEvento) -> some View {
        VStack(spacing: 0) {
            PromotorSelectorEvento(evento: actual, puedeCambiar: lista.count > 1) {
                eligiendo = true
            }
            contenido(actual)
        }
        .sheet(isPresented: $eligiendo) {
            PromotorHojaEventos(lista: lista, actualId: actual.id) { (id: String) in
                eventos.elegir(id)
                eligiendo = false
            }
        }
    }
}
