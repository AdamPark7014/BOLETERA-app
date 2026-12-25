import SwiftUI

/// Los destinos de la barra inferior del admin. Cada rol ve solo los que el API le deja abrir (`NegPestana.deRol`).
enum AdminDestino: String {
    case hoy
    case eventos
    case ordenes
    case reportes
    case perfil
}

/// Interfaz del admin: Hoy, Eventos, Órdenes, Reportes y Perfil, y de cada una solo lo que el rol puede abrir (igual que
/// Android): ADMIN y SUPER_ADMIN las cinco; VENUE_MANAGER y FINANCE Hoy, Órdenes, Reportes y Perfil; MARKETING y AUDITOR Hoy,
/// Reportes y Perfil. Una pestaña que daría 403 ni se dibuja. Lo que se lee aquí es del equipo; lo único que se puede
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
    /// «Pagos y liquidaciones» del Perfil: lo que se le debe a organizadores y a quien revendió un boleto.
    @State private var pagosAbiertos = false

    init() {}

    /// Todas las pestañas que existen; la matriz por rol (`NegPestana.deRol`) elige cuáles y en qué orden.
    static let todas: [String: ItemPestana] = [
        AdminDestino.hoy.rawValue: ItemPestana(id: AdminDestino.hoy.rawValue, titulo: "Hoy", icono: "chart.bar.xaxis", color: ColorModulo.oro),
        AdminDestino.eventos.rawValue: ItemPestana(id: AdminDestino.eventos.rawValue, titulo: "Eventos", icono: "calendar", color: ColorModulo.morado),
        AdminDestino.ordenes.rawValue: ItemPestana(id: AdminDestino.ordenes.rawValue, titulo: "Órdenes", icono: "doc.text.fill", color: ColorModulo.azul),
        AdminDestino.reportes.rawValue: AdminNegocioPestanas.itemReportes,
        AdminDestino.perfil.rawValue: ItemPestana(id: AdminDestino.perfil.rawValue, titulo: "Perfil", icono: "person.crop.circle.fill", color: ColorModulo.coral),
    ]

    private var rol: String? { sesion.usuario?.role }

    /// Las pestañas de este rol, en su orden.
    private var items: [ItemPestana] {
        AdminNegocioPestanas.deRol(rol).compactMap { (p: NegPestana) -> ItemPestana? in Self.todas[p.rawValue] }
    }

    private func tiene(_ destino: AdminDestino) -> Bool {
        items.contains { (i: ItemPestana) -> Bool in i.id == destino.rawValue }
    }

    /// La pestaña que se ve: la elegida si este rol la tiene; si no (otra cuenta entró, o es Hoy y el rol no la ve), la primera.
    private var seleccionVigente: String {
        if tiene(AdminDestino(rawValue: seleccion) ?? .hoy) { return seleccion }
        return items.first?.id ?? AdminDestino.perfil.rawValue
    }

    /// Solo quien lee `admin/events` (o una sesión vieja sin rol) pide la lista: a los demás roles el API les daría 403.
    private var leeLaListaDeEventos: Bool {
        guard let r = rol, !r.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return true }
        return NegPermisos.puedeVerEventosAdmin(r)
    }

    var body: some View {
        // Barra abajo con menos de 600 pt de ancho; riel a la izquierda desde 600 pt (iPad, teléfono acostado). El
        // marco entrega las medidas de la ventana: Eventos reparte lista y detalle en dos paneles solo si caben.
        AdminMarcoAdaptable(
            items: items,
            seleccion: Binding<String>(get: { seleccionVigente }, set: { (nueva: String) in seleccion = nueva })
        ) { (medidas: MedidasBT) in
            destinoActual(medidas)
        }
        .task(id: leeLaListaDeEventos) {
            // La lista de eventos sirve a Eventos, al filtro de Órdenes y a la cifra del Perfil.
            if leeLaListaDeEventos, eventos.lista.valor == nil {
                await eventos.cargar(api: api)
            }
        }
        .sheet(isPresented: $equipoAbierto) {
            AdminEquipoView()
        }
        .fullScreenCover(isPresented: $recintosAbierto) {
            RecintosRaizView()
        }
        .fullScreenCover(isPresented: $pagosAbiertos) {
            AdminPagosView()
        }
        // Sistema v2 (Noche / Marfil): al final, para que las hojas de arriba también lo hereden.
        .pielV2()
    }

    /// Una cifra lleva a su lista. Si el rol no tiene esa pestaña (Mercadotecnia y Auditoría no ven Órdenes ni Eventos) se queda
    /// en Reportes, donde sí ve esas ventas: nada abre una pantalla que el API le negaría.
    private func irA(_ destino: AdminDestino) {
        seleccion = tiene(destino) ? destino.rawValue : (tiene(.reportes) ? AdminDestino.reportes.rawValue : seleccionVigente)
    }

    private func irAEventos() {
        irA(.eventos)
    }

    /// Una cifra o un evento llevan a su lista: se pone la consulta completa y se cambia de pestaña.
    private func verOrdenes(_ consulta: AdminOrdenesConsulta) {
        if tiene(.ordenes) { ordenes.aplicar(consulta) }
        irA(.ordenes)
    }

    /// «Buscar»: lista limpia, cursor en el buscador.
    private func buscar() {
        guard tiene(.ordenes) else { return }
        ordenes.aplicar(AdminOrdenesConsulta())
        enfocarBusqueda = true
        irA(.ordenes)
    }

    private var cifrasDelPerfil: [CifraPerfil] {
        let proximos: Int? = eventos.lista.valor.map { (lista: [AdminEvento]) -> Int in
            AdminCifrasPerfil.proximos(lista)
        }
        return AdminCifrasPerfil.cifras(
            ventasHoy: hoy.ventasHoy, ordenesHoy: hoy.ordenesHoy, eventosProximos: proximos,
            veEventos: tiene(.eventos))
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
        if AdminOperacionPermisos.puedeVerPagos(rol) {
            var pagos = DatosFila(titulo: "Pagos y liquidaciones")
            pagos.icono = "ph_bank"
            pagos.subtitulo = "Lo que se le paga a organizadores y a quien revendió un boleto"
            pagos.subtituloCompleto = true
            pagos.accion = { pagosAbiertos = true }
            filas.append(pagos)
        }
        if AdminEquipoCalculo.puedeVer(rol: rol) {
            var equipo = DatosFila(titulo: "Equipo")
            equipo.icono = "ph_users"
            equipo.subtitulo = AdminEquipoCalculo.subtituloDeLaFila(rol: rol)
            equipo.subtituloCompleto = true
            equipo.accion = { equipoAbierto = true }
            filas.append(equipo)
        }
        if !filas.isEmpty && AdminEquipoCalculo.puedeAdministrar(rol: rol) {
            // Lo que solo se hace en la computadora: se dice sin estorbar, para quien lo busque aquí.
            var compu = DatosFila(titulo: "Facturas, marca, integraciones y llaves")
            compu.icono = "desktopcomputer"
            compu.subtitulo = "Se manejan desde la computadora, en el panel web"
            compu.subtituloCompleto = true
            compu.chevron = false
            filas.append(compu)
        }
        if filas.isEmpty { return [] }
        return [GrupoPerfil(titulo: "Administración", filas: filas)]
    }

    /// Un `NavigationStack` por destino (cada vista de pestaña trae el suyo; Perfil lo recibe aquí).
    @ViewBuilder
    private func destinoActual(_ medidas: MedidasBT) -> some View {
        // El iPad con el diseño v4 (láminas 139 a 146) queda apagado hasta que Adam vea las capturas: mientras tanto, lo de siempre.
        if AdminTabletaV4.activo {
            destinoV4(medidas)
        } else {
            destinoClasico(medidas)
        }
    }

    @ViewBuilder
    private func destinoV4(_ medidas: MedidasBT) -> some View {
        // Lo que queda de ancho junto al riel flotante; en teléfono, la ventana entera.
        let anchoUtil: CGFloat = AdminTabletaV4.anchoUtil(ventana: medidas.ancho, alto: medidas.alto)
        switch AdminDestino(rawValue: seleccionVigente) ?? .hoy {
        case .hoy:
            V4AdminHoyView(
                modelo: hoy,
                alVerEventos: { irAEventos() },
                alVerOrdenes: { (consulta: AdminOrdenesConsulta) in verOrdenes(consulta) },
                alBuscar: { buscar() },
                catalogo: eventos.lista.valor ?? [],
                puedeBuscarOrdenes: tiene(.ordenes),
                anchoUtil: anchoUtil,
                alto: medidas.alto)
        case .eventos:
            // Teléfono: una columna. iPad de pie: una columna ancha con tarjetas más altas. iPad acostado: lista y evento juntos
            // (láminas 139 a 146; antes la tableta usaba `AdminEventosView`, que queda sin uso).
            V4AdminEventosView(
                modelo: eventos,
                alVerOrdenes: { (consulta: AdminOrdenesConsulta) in verOrdenes(consulta) },
                anchoUtil: anchoUtil,
                alto: medidas.alto)
        case .ordenes:
            // «Órdenes» es lo de siempre; «Reembolsos» y «Compradores» se suman como secciones solo a quien el API deja entrar.
            let horizontal: Bool = AdminTabletaV4.modo(anchoUtil: anchoUtil, alto: medidas.alto) == .horizontal
            AdminNegocioOrdenesSecciones(
                rol: rol, v4: true,
                anchoEncabezado: horizontal ? AdminTabletaV4.anchoLista(anchoUtil: anchoUtil) : nil
            ) {
                V4AdminOrdenesView(
                    modelo: ordenes,
                    eventos: eventos,
                    enfocarBusqueda: $enfocarBusqueda,
                    tituloAfuera: NegSeccionOrdenes.deRol(rol).count > 1,
                    anchoUtil: anchoUtil,
                    alto: medidas.alto)
            }
        case .reportes:
            V4AdminReportesView(catalogo: eventos.lista.valor ?? [])
        case .perfil:
            NavigationStack {
                PerfilEquipoView(cifras: cifrasDelPerfil, gruposExtra: gruposDelPerfil)
                    .toolbar(.hidden, for: .navigationBar)
            }
        }
    }

    /// Lo de antes del v4 en iPad (tableta con dos paneles de `AdminTabletaR8`); en teléfono es igual al v4.
    @ViewBuilder
    private func destinoClasico(_ medidas: MedidasBT) -> some View {
        switch AdminDestino(rawValue: seleccionVigente) ?? .hoy {
        case .hoy:
            V4AdminHoyView(
                modelo: hoy,
                alVerEventos: { irAEventos() },
                alVerOrdenes: { (consulta: AdminOrdenesConsulta) in verOrdenes(consulta) },
                alBuscar: { buscar() },
                catalogo: eventos.lista.valor ?? [],
                puedeBuscarOrdenes: tiene(.ordenes))
        case .eventos:
            if AdminTabletaR8.usaDosPaneles(destino: .eventos, ancho: medidas.ancho, alto: medidas.alto) {
                // Tableta con lista y ficha juntas: se queda como estaba.
                AdminEventosView(
                    modelo: eventos,
                    dosPaneles: true,
                    anchoLista: AdminTabletaR8.anchoLista(anchoVentana: medidas.ancho),
                    alVerOrdenes: { (consulta: AdminOrdenesConsulta) in verOrdenes(consulta) })
            } else {
                V4AdminEventosView(
                    modelo: eventos,
                    alVerOrdenes: { (consulta: AdminOrdenesConsulta) in verOrdenes(consulta) })
            }
        case .ordenes:
            // «Órdenes» es lo de siempre; «Reembolsos» y «Compradores» se suman como secciones solo a quien el API deja entrar.
            let dosPaneles: Bool = AdminTabletaR8.usaDosPaneles(destino: .ordenes, ancho: medidas.ancho, alto: medidas.alto)
            AdminNegocioOrdenesSecciones(rol: rol, v4: !dosPaneles) {
                if dosPaneles {
                    // Tableta con lista y orden juntas: se queda como estaba.
                    AdminOrdenesView(
                        modelo: ordenes,
                        eventos: eventos,
                        enfocarBusqueda: $enfocarBusqueda,
                        dosPaneles: true,
                        anchoLista: AdminTabletaR8.anchoLista(anchoVentana: medidas.ancho),
                        tituloAfuera: NegSeccionOrdenes.deRol(rol).count > 1)
                } else {
                    V4AdminOrdenesView(
                        modelo: ordenes,
                        eventos: eventos,
                        enfocarBusqueda: $enfocarBusqueda,
                        tituloAfuera: NegSeccionOrdenes.deRol(rol).count > 1)
                }
            }
        case .reportes:
            V4AdminReportesView(catalogo: eventos.lista.valor ?? [])
        case .perfil:
            NavigationStack {
                PerfilEquipoView(cifras: cifrasDelPerfil, gruposExtra: gruposDelPerfil)
                    .toolbar(.hidden, for: .navigationBar)
            }
        }
    }
}
