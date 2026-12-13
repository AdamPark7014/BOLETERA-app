import SwiftUI

/// Los cuatro destinos de la barra inferior del admin.
enum AdminDestino: String {
    case hoy
    case eventos
    case ordenes
    case perfil
}

/// Interfaz del admin: Hoy, Eventos, Órdenes y Perfil. Solo lectura.
///
/// `RootView` la monta con la piel Admin ya aplicada (`.conPiel(.admin)`); aquí solo se lee `piel`.
/// Los modelos viven aquí para que al cambiar de pestaña no se pierdan ni la búsqueda ni lo ya cargado.
///
/// Roles (API): `metrics/*` lo ven ADMIN, SUPER_ADMIN, PROMOTER, VENUE_MANAGER, FINANCE, MARKETING y AUDITOR;
/// `admin/events` y `admin/orders` solo ADMIN, SUPER_ADMIN, PROMOTER y VENUE_MANAGER. Cada pestaña explica
/// un 403 con una pantalla de «sin permiso» en lugar de un error técnico.
@MainActor
struct AdminRaizView: View {
    @State private var seleccion: String = AdminDestino.hoy.rawValue
    @State private var hoy = AdminHoyModelo()
    @State private var eventos = AdminEventosModelo()
    @State private var ordenes = AdminOrdenesModelo()

    init() {}

    private static let items: [ItemPestana] = [
        ItemPestana(id: AdminDestino.hoy.rawValue, titulo: "Hoy", icono: "chart.bar.xaxis", color: ColorModulo.oro),
        ItemPestana(id: AdminDestino.eventos.rawValue, titulo: "Eventos", icono: "calendar", color: ColorModulo.morado),
        ItemPestana(id: AdminDestino.ordenes.rawValue, titulo: "Órdenes", icono: "doc.text.fill", color: ColorModulo.azul),
        ItemPestana(id: AdminDestino.perfil.rawValue, titulo: "Perfil", icono: "person.crop.circle.fill", color: ColorModulo.coral),
    ]

    var body: some View {
        MarcoConBarra(items: Self.items, seleccion: $seleccion) {
            destinoActual
        }
    }

    private func irAEventos() {
        seleccion = AdminDestino.eventos.rawValue
    }

    /// Un `NavigationStack` por destino (cada vista de pestaña trae el suyo; Perfil lo recibe aquí).
    @ViewBuilder
    private var destinoActual: some View {
        switch AdminDestino(rawValue: seleccion) ?? .hoy {
        case .hoy:
            AdminHoyView(modelo: hoy, alVerEventos: { irAEventos() })
        case .eventos:
            AdminEventosView(modelo: eventos)
        case .ordenes:
            AdminOrdenesView(modelo: ordenes)
        case .perfil:
            NavigationStack {
                PerfilEquipoView()
                    .toolbar(.hidden, for: .navigationBar)
            }
        }
    }
}
