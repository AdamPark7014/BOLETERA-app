import SwiftUI

/// Interfaz del comprador: Inicio, Buscar, Boletos y Perfil. Barra nativa negra con la pestaña activa en dorado y
/// las demás en gris cálido (los colores los pone `pintarBarraDePestanas`; aquí los íconos son plantillas del sistema).
@MainActor
struct CompradorRaizView: View {
    @Environment(\.piel) private var piel
    @Environment(SessionStore.self) private var sesion
    /// Lo inyecta `RootView`: así la hoja de la lista de espera comparte la misma navegación.
    @Environment(CompradorNavegacion.self) private var nav

    private var pestanaElegida: Binding<CompradorPestana> {
        Binding(get: { nav.pestana }, set: { nav.pestana = $0 })
    }

    var body: some View {
        TabView(selection: pestanaElegida) {
            InicioView()
                .tabItem { Label("Inicio", systemImage: "house.fill") }
                .tag(CompradorPestana.inicio)
            BuscarView()
                .tabItem { Label("Buscar", systemImage: "magnifyingglass") }
                .tag(CompradorPestana.buscar)
            BoletosView()
                .tabItem { Label("Boletos", systemImage: "ticket.fill") }
                .badge(CompradorLogica.boletosProximos(nav.carteras, ahora: Date()))
                .tag(CompradorPestana.boletos)
            PerfilCompradorView()
                .tabItem { Label("Perfil", systemImage: "person.crop.circle.fill") }
                .tag(CompradorPestana.perfil)
        }
        .tint(Marca.doradoSuave)
        .task(id: nav.versionBoletos) { await nav.refrescarCuenta(api: sesion.comprador) }
    }
}

/// Perfil del comprador: la pantalla común con sus tres cifras (próximos, pasados, en reventa) y un grupo «Compras».
/// Términos, privacidad y «Eliminar mi cuenta» ya vienen dentro de `PerfilEquipoView`.
@MainActor
struct PerfilCompradorView: View {
    @Environment(CompradorNavegacion.self) private var nav
    @State private var verVentas = false

    private var cifras: [CifraPerfil] {
        guard nav.cuentaCargada else { return [] }
        return CompradorLogica.cifrasPerfil(carteras: nav.carteras, ventas: nav.ventas, ahora: Date())
    }

    private var grupoCompras: GrupoPerfil {
        let proximos: Int = CompradorLogica.boletosProximos(nav.carteras, ahora: Date())
        return GrupoPerfil(titulo: "Compras", filas: [
            DatosFila(
                titulo: "Mis boletos",
                icono: "ticket",
                valor: proximos > 0 ? "\(proximos)" : nil,
                accion: { nav.pestana = .boletos }
            ),
            DatosFila(
                titulo: "Mis ventas en reventa",
                icono: "tag",
                accion: { verVentas = true }
            ),
        ])
    }

    var body: some View {
        NavigationStack {
            PerfilEquipoView(cifras: cifras, gruposExtra: [grupoCompras])
                .toolbar(.hidden, for: .navigationBar)
                .navigationDestination(isPresented: $verVentas) {
                    ReventaView(pestanaInicial: .ventas)
                }
        }
    }
}
