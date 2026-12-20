import SwiftUI

/// Los cuatro destinos de la barra inferior del admin.
enum AdminDestino: String {
    case hoy
    case eventos
    case ordenes
    case perfil
}

/// Interfaz del admin: Hoy, Eventos, Órdenes y Perfil. Lo que se lee aquí es del equipo; lo único que se puede
/// hacer es, desde el detalle de una orden, reenviar los boletos y pedir un reembolso (según el rol).
///
/// `RootView` la monta con la piel Admin ya aplicada (`.conPiel(.admin)`); aquí solo se lee `piel`.
/// Los modelos viven aquí para que al cambiar de pestaña no se pierdan ni la búsqueda ni lo ya cargado.
///
/// Cada cifra lleva a su lista: tocar «Vendido hoy» o un canal en Hoy, o «Ver órdenes» en un evento o una zona, abre
/// Órdenes ya filtrada. «Buscar» de Hoy abre Órdenes con el cursor en el buscador.
///
/// Roles (API): `metrics/*` lo ven ADMIN, SUPER_ADMIN, PROMOTER, VENUE_MANAGER, FINANCE, MARKETING y AUDITOR;
/// `admin/events` y `admin/orders` solo ADMIN, SUPER_ADMIN, PROMOTER y VENUE_MANAGER. Cada pestaña explica
/// un 403 con una pantalla de «sin permiso» en lugar de un error técnico.
@MainActor
struct AdminRaizView: View {
    @Environment(\.api) private var api
    @Environment(SessionStore.self) private var sesion
    @State private var seleccion: String = AdminDestino.hoy.rawValue
    @State private var hoy = AdminHoyModelo()
    @State private var eventos = AdminEventosModelo()
    @State private var ordenes = AdminOrdenesModelo()
    /// «Buscar» de Hoy: Órdenes se abre con el cursor en el buscador.
    @State private var enfocarBusqueda = false
    /// «Equipo» del Perfil: quién tiene cuenta, altas y bajas (M9).
    @State private var equipoAbierto = false
    /// «Recintos y mapas» del Perfil: los mapas de cada recinto, con IA, voz o la foto de un plano (solo quien administra o es
    /// gerente de recinto; el Promotor no).
    @State private var recintosAbierto = false

    init() {}

    private static let items: [ItemPestana] = [
        ItemPestana(id: AdminDestino.hoy.rawValue, titulo: "Hoy", icono: "chart.bar.xaxis", color: ColorModulo.oro),
        ItemPestana(id: AdminDestino.eventos.rawValue, titulo: "Eventos", icono: "calendar", color: ColorModulo.morado),
        ItemPestana(id: AdminDestino.ordenes.rawValue, titulo: "Órdenes", icono: "doc.text.fill", color: ColorModulo.azul),
        ItemPestana(id: AdminDestino.perfil.rawValue, titulo: "Perfil", icono: "person.crop.circle.fill", color: ColorModulo.coral),
    ]

    var body: some View {
        // Barra abajo con menos de 600 pt de ancho; riel a la izquierda desde 600 pt (iPad, teléfono acostado). El
        // marco entrega las medidas de la ventana: Eventos reparte lista y detalle en dos paneles solo si caben.
        AdminMarcoAdaptable(items: Self.items, seleccion: $seleccion) { (medidas: MedidasBT) in
            destinoActual(medidas)
        }
        .task {
            // La lista de eventos sirve a Eventos, al filtro de Órdenes y a la cifra del Perfil.
            if eventos.lista.valor == nil {
                await eventos.cargar(api: api)
            }
        }
        .sheet(isPresented: $equipoAbierto) {
            AdminEquipoView()
        }
        .fullScreenCover(isPresented: $recintosAbierto) {
            RecintosRaizView()
        }
        // Sistema v2 (Noche / Marfil): al final, para que las hojas de arriba también lo hereden.
        .pielV2()
    }

    private func irAEventos() {
        seleccion = AdminDestino.eventos.rawValue
    }

    /// Una cifra o un evento llevan a su lista: se pone la consulta completa y se cambia de pestaña.
    private func verOrdenes(_ consulta: AdminOrdenesConsulta) {
        ordenes.aplicar(consulta)
        seleccion = AdminDestino.ordenes.rawValue
    }

    /// «Buscar»: lista limpia, cursor en el buscador.
    private func buscar() {
        ordenes.aplicar(AdminOrdenesConsulta())
        enfocarBusqueda = true
        seleccion = AdminDestino.ordenes.rawValue
    }

    private var cifrasDelPerfil: [CifraPerfil] {
        let proximos: Int? = eventos.lista.valor.map { (lista: [AdminEvento]) -> Int in
            AdminCifrasPerfil.proximos(lista)
        }
        return AdminCifrasPerfil.cifras(
            ventasHoy: hoy.ventasHoy, ordenesHoy: hoy.ordenesHoy, eventosProximos: proximos)
    }

    /// «Administración» del Perfil: «Recintos y mapas» (quien administra o gerencia un recinto) y el equipo (quien lo maneja).
    private var gruposDelPerfil: [GrupoPerfil] {
        let rol: String? = sesion.usuario?.role
        var filas: [DatosFila] = []
        if AdminEvPermisos.puedeVerRecintos(rol: rol) {
            var recintos = DatosFila(titulo: "Recintos y mapas")
            recintos.icono = "ph_map_trifold"
            recintos.subtitulo = "Crea y edita los mapas con IA, voz o la foto de un plano"
            recintos.subtituloCompleto = true
            recintos.accion = { recintosAbierto = true }
            filas.append(recintos)
        }
        if AdminEquipoCalculo.puedeAdministrar(rol: rol) {
            var equipo = DatosFila(titulo: "Equipo")
            equipo.icono = "ph_users"
            equipo.subtitulo = "Altas, bajas y quién puede entrar"
            equipo.subtituloCompleto = true
            equipo.accion = { equipoAbierto = true }
            filas.append(equipo)
        }
        if filas.isEmpty { return [] }
        return [GrupoPerfil(titulo: "Administración", filas: filas)]
    }

    /// Un `NavigationStack` por destino (cada vista de pestaña trae el suyo; Perfil lo recibe aquí).
    @ViewBuilder
    private func destinoActual(_ medidas: MedidasBT) -> some View {
        switch AdminDestino(rawValue: seleccion) ?? .hoy {
        case .hoy:
            AdminHoyV2View(
                modelo: hoy,
                alVerEventos: { irAEventos() },
                alVerOrdenes: { (consulta: AdminOrdenesConsulta) in verOrdenes(consulta) },
                alBuscar: { buscar() },
                catalogo: eventos.lista.valor ?? [])
        case .eventos:
            AdminEventosView(
                modelo: eventos,
                dosPaneles: AdminTabletaR8.usaDosPaneles(destino: .eventos, ancho: medidas.ancho, alto: medidas.alto),
                anchoLista: AdminTabletaR8.anchoLista(anchoVentana: medidas.ancho),
                alVerOrdenes: { (consulta: AdminOrdenesConsulta) in verOrdenes(consulta) })
        case .ordenes:
            AdminOrdenesView(
                modelo: ordenes,
                eventos: eventos,
                enfocarBusqueda: $enfocarBusqueda,
                dosPaneles: AdminTabletaR8.usaDosPaneles(destino: .ordenes, ancho: medidas.ancho, alto: medidas.alto),
                anchoLista: AdminTabletaR8.anchoLista(anchoVentana: medidas.ancho))
        case .perfil:
            NavigationStack {
                PerfilEquipoView(cifras: cifrasDelPerfil, gruposExtra: gruposDelPerfil)
                    .toolbar(.hidden, for: .navigationBar)
            }
        }
    }
}
