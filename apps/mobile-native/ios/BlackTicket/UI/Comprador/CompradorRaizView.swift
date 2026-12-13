import SwiftUI

/// Interfaz del comprador: Inicio, Buscar, Boletos y Perfil. Con menos de 600 pt de ancho (iPhone vertical) va la
/// barra nativa de abajo; desde 600 pt (iPad, iPhone acostado) las mismas cuatro secciones pasan a un riel a la
/// izquierda con la activa en dorado vivo. Siempre es UN solo `TabView`: al girar el teléfono no se pierde la pestaña
/// abierta ni lo que cada una tenía navegado. `CompradorNavegacion.pestana` sigue siendo la única fuente de verdad.
@MainActor
struct CompradorRaizView: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamano
    @Environment(\.horizontalSizeClass) private var claseHorizontal
    @Environment(SessionStore.self) private var sesion
    /// Lo inyecta `RootView`: así la hoja de la lista de espera comparte la misma navegación.
    @Environment(CompradorNavegacion.self) private var nav

    private var pestanaElegida: Binding<CompradorPestana> {
        Binding(get: { nav.pestana }, set: { nav.pestana = $0 })
    }

    var body: some View {
        GeometryReader { (geo: GeometryProxy) in
            let total: MedidasBT = MedidasBT(geo, claseRegular: claseHorizontal == .regular)
            let panel: MedidasBT = CompradorMedidas.panel(de: total, tamano: tamano)
            HStack(spacing: 0) {
                if total.usaRiel {
                    CompradorRiel(
                        seleccion: pestanaElegida,
                        proximos: CompradorLogica.boletosProximos(nav.carteras, ahora: Date()),
                        alto: total.alto
                    )
                }
                pestanas(conRiel: total.usaRiel)
                    .environment(\.medidasComprador, panel)
            }
        }
        .task(id: nav.versionBoletos) { await nav.refrescarCuenta(api: sesion.comprador) }
    }

    /// Las cuatro secciones. Con riel la barra de abajo se esconde (la pestaña sigue siendo la del `TabView`).
    private func pestanas(conRiel: Bool) -> some View {
        let barra: Visibility = conRiel ? .hidden : .automatic
        return TabView(selection: pestanaElegida) {
            InicioView()
                .toolbar(barra, for: .tabBar)
                .tabItem { Label(CompradorPestana.inicio.titulo, systemImage: CompradorPestana.inicio.icono) }
                .tag(CompradorPestana.inicio)
            BuscarView()
                .toolbar(barra, for: .tabBar)
                .tabItem { Label(CompradorPestana.buscar.titulo, systemImage: CompradorPestana.buscar.icono) }
                .tag(CompradorPestana.buscar)
            BoletosView()
                .toolbar(barra, for: .tabBar)
                .tabItem { Label(CompradorPestana.boletos.titulo, systemImage: CompradorPestana.boletos.icono) }
                .badge(CompradorLogica.boletosProximos(nav.carteras, ahora: Date()))
                .tag(CompradorPestana.boletos)
            PerfilCompradorView()
                .toolbar(barra, for: .tabBar)
                .tabItem { Label(CompradorPestana.perfil.titulo, systemImage: CompradorPestana.perfil.icono) }
                .tag(CompradorPestana.perfil)
        }
        .tint(piel.acento)
    }
}

/// Perfil del comprador: la pantalla común con hasta tres cifras (boletos próximos, eventos asistidos y ventas
/// activas, solo las que tienen datos) y un grupo «Compras». Términos, privacidad y «Eliminar mi cuenta» ya vienen
/// dentro de `PerfilEquipoView`.
@MainActor
struct PerfilCompradorView: View {
    @Environment(CompradorNavegacion.self) private var nav
    @State private var verVentas = false

    private var ventasActivas: Int {
        CompradorLogica.ventasActivas(nav.ventas ?? [])
    }

    private var cifras: [CifraPerfil] {
        guard nav.cuentaCargada else { return [] }
        return CompradorLogica.cifrasComprador(carteras: nav.carteras, ahora: Date(), ventasActivas: ventasActivas)
    }

    private var grupoCompras: GrupoPerfil {
        let proximos: Int = CompradorLogica.boletosProximos(nav.carteras, ahora: Date())
        return GrupoPerfil(titulo: "Compras", filas: [
            DatosFila(
                titulo: "Mis boletos",
                icono: "ticket",
                valor: proximos > 0 ? Formato.entero(proximos) : nil,
                accion: { nav.pestana = .boletos }
            ),
            DatosFila(
                titulo: "Mis ventas en reventa",
                icono: "tag",
                subtitulo: CompradorLogica.subtituloVentas(activas: ventasActivas),
                accion: { verVentas = true }
            ),
        ])
    }

    var body: some View {
        NavigationStack {
            PerfilEquipoView(cifras: cifras, gruposExtra: [grupoCompras])
                .contenidoCentrado(maximo: Adaptable.anchoForma)
                .toolbar(.hidden, for: .navigationBar)
                .navigationDestination(isPresented: $verVentas) {
                    ReventaView(pestanaInicial: .ventas)
                }
        }
    }
}
