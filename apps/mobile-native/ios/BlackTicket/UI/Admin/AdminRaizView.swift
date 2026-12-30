import SwiftUI

/// Los destinos de la barra inferior del admin. Cada rol ve solo los que el API le deja abrir (`NegPestana.deRol`).
enum AdminDestino: String {
    case hoy
    case eventos
    case ordenes
    case reportes
    case perfil
}

/// Interfaz del admin: Hoy, Eventos, Ventas, Reportes y Más, y de cada una solo lo que el rol puede abrir, igual que
/// Android. Una pestaña que daría 403 ni se dibuja. Aquí solo va la administración: vender y escanear son otros perfiles.
///
/// `RootView` la monta con la piel Admin ya aplicada (`.conPiel(.admin)`); aquí solo se lee `piel`.
/// Los modelos viven aquí para que al cambiar de pestaña no se pierdan ni la búsqueda ni lo ya cargado.
///
/// Cada cifra lleva a su lista: tocar «Vendido hoy» o un canal en Hoy, o «Ver ventas» en un evento o una zona, abre
/// Ventas ya filtrada. «Buscar» de Hoy abre Ventas con el cursor en el buscador.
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
    /// «Equipo» de Más: quién tiene cuenta, altas y bajas (M9).
    @State private var equipoAbierto = false
    /// «Recintos» de Más: los mapas de cada recinto, con IA, voz o la foto de un plano (solo quien administra o es
    /// gerente de recinto; el Promotor no).
    @State private var recintosAbierto = false
    /// «Pagos» de Más: lo que se le debe a organizadores y a quien revendió un boleto.
    @State private var pagosAbiertos = false
    @State private var mensajesAbiertos = false
    @State private var calendarioAbierto = false
    @State private var cobrosAbiertos = false
    @State private var facturacionAbierta = false
    @State private var cajasAbiertas = false
    @State private var organizacionAbierta: MiOrganizacionModulo? = nil
    /// «Tu cuenta y ajustes», dentro de Más.
    @State private var cuentaAbierta = false
    @State private var decisiones = AdminDecisionesModelo()
    @State private var seccionDeVentas: NegSeccionOrdenes = .ordenes
    @State private var reportesEnCuentas = false
    @State private var aperturaDeReportes = 0
    /// La pestaña desde la que se abrió Reportes cuando no está en la barra: sigue marcada y «Atrás» regresa a ella.
    @State private var origenDeReportes: String = AdminDestino.perfil.rawValue

    init() {}

    /// Todas las pestañas que existen; la matriz por rol (`NegPestana.deRol`) elige cuáles y en qué orden.
    static let todas: [String: ItemPestana] = [
        AdminDestino.hoy.rawValue: ItemPestana(id: AdminDestino.hoy.rawValue, titulo: "Hoy", icono: "chart.bar.xaxis", color: ColorModulo.oro),
        AdminDestino.eventos.rawValue: ItemPestana(id: AdminDestino.eventos.rawValue, titulo: "Eventos", icono: "calendar", color: ColorModulo.morado),
        AdminDestino.ordenes.rawValue: ItemPestana(id: AdminDestino.ordenes.rawValue, titulo: "Ventas", icono: "doc.text.fill", color: ColorModulo.azul),
        AdminDestino.reportes.rawValue: AdminNegocioPestanas.itemReportes,
        AdminDestino.perfil.rawValue: ItemPestana(id: AdminDestino.perfil.rawValue, titulo: "Módulos", icono: "square.grid.2x2.fill", color: ColorModulo.coral),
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
        if seleccion == AdminDestino.reportes.rawValue && NegPermisos.puedeVerReportes(rol) { return seleccion }
        if tiene(AdminDestino(rawValue: seleccion) ?? .hoy) { return seleccion }
        return items.first?.id ?? AdminDestino.perfil.rawValue
    }

    /// La que se marca en la barra: con Reportes abierto desde otra pestaña, la de origen.
    private var pestanaMarcada: String {
        let vigente: String = seleccionVigente
        if tiene(AdminDestino(rawValue: vigente) ?? .hoy) { return vigente }
        if tiene(AdminDestino(rawValue: origenDeReportes) ?? .hoy) { return origenDeReportes }
        return AdminDestino.perfil.rawValue
    }

    /// Un toque en la barra.
    private func elegir(_ nueva: String) {
        cuentaAbierta = false
        reportesEnCuentas = false
        seleccion = nueva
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
            seleccion: Binding<String>(get: { pestanaMarcada }, set: { (nueva: String) in elegir(nueva) })
        ) { (medidas: MedidasBT) in
            destinoActual(medidas)
                .v4Modulo(moduloActual)
        }
        .onChange(of: seleccionVigente, initial: true) { _, destino in AvisoDeFallas.compartido.enPantalla("/admin/" + destino) }
        .task(id: leeLaListaDeEventos) {
            // La lista de eventos sirve a Eventos, a las fotos de Hoy y al filtro de Ventas.
            if leeLaListaDeEventos, eventos.lista.valor == nil {
                await eventos.cargar(api: api)
            }
        }
        .sheet(isPresented: $equipoAbierto) {
            AdminEquipoView().v4Modulo("equipo")
        }
        .fullScreenCover(isPresented: $recintosAbierto) {
            RecintosRaizView().v4Modulo("recintos")
        }
        .fullScreenCover(isPresented: $pagosAbiertos) {
            AdminPagosView().v4Modulo("transferencias")
        }
        .fullScreenCover(isPresented: $mensajesAbiertos) {
            V4AdminMensajesView(alAtras: { mensajesAbiertos = false }).v4Modulo("soporte")
        }
        .fullScreenCover(isPresented: $calendarioAbierto) {
            AdminNegocioRaiz(destino: .calendario, alAtras: { calendarioAbierto = false }).v4Modulo("calendario")
        }
        .fullScreenCover(isPresented: $cajasAbiertas) {
            V4AdminCajasView(
                servicio: CajasServicio.de(sesion.api), rol: rol, organizacionId: sesion.usuario?.organizationId,
                alAtras: { cajasAbiertas = false })
                .v4Modulo("taquilla")
                .pielV2()
        }
        .fullScreenCover(isPresented: $facturacionAbierta) {
            V4AdminFacturacionView(
                servicio: FacturacionServicio.de(sesion.api), organizacionId: sesion.usuario?.organizationId,
                soloLectura: !Facturacion.puedeFacturar(rol),
                alAtras: { facturacionAbierta = false })
                .v4Modulo("ordenes")
                .pielV2()
        }
        .fullScreenCover(item: $organizacionAbierta) { (m: MiOrganizacionModulo) in
            moduloDeOrganizacion(m).v4Modulo(claveDeModulo(m)).pielV2()
        }
        .fullScreenCover(isPresented: $cobrosAbiertos) {
            V4AdminCobrosView(
                servicio: CobrosServicio.de(sesion.api), rol: rol, organizacionId: sesion.usuario?.organizationId,
                alAtras: { cobrosAbiertos = false })
                .v4Modulo("cupones")
                .pielV2()
        }
        // Sistema v2 (Noche / Marfil): al final, para que las hojas de arriba también lo hereden.
        .pielV2()
    }

    /// Una cifra lleva a su lista. Si el rol no tiene esa pestaña (Mercadotecnia y Auditoría no ven Ventas ni Eventos) se queda
    /// en Reportes, donde sí ve esas ventas: nada abre una pantalla que el API le negaría.
    private func irA(_ destino: AdminDestino) {
        if tiene(destino) {
            seleccion = destino.rawValue
        } else if NegPermisos.puedeVerReportes(rol) {
            verReportes()
        }
    }

    /// Una cifra o un evento llevan a su lista: se pone la consulta completa y se cambia de pestaña.
    private func verOrdenes(_ consulta: AdminOrdenesConsulta) {
        if tiene(.ordenes) {
            seccionDeVentas = .ordenes
            ordenes.aplicar(consulta)
        }
        irA(.ordenes)
    }

    /// «Buscar»: lista limpia, cursor en el buscador.
    private func buscar() {
        guard tiene(.ordenes) else { return }
        seccionDeVentas = .ordenes
        ordenes.aplicar(AdminOrdenesConsulta())
        enfocarBusqueda = true
        irA(.ordenes)
    }

    /// Reportes: desde la barra o, para quien no la tiene ahí, desde «Módulos» y desde las cifras de Hoy (con su regreso).
    private func verReportes(enCuentas: Bool = false) {
        origenDeReportes = pestanaMarcada
        reportesEnCuentas = enCuentas
        aperturaDeReportes += 1
        seleccion = AdminDestino.reportes.rawValue
    }

    /// Una sección de Ventas abierta directo: Clientes o Reembolsos.
    private func verSeccion(_ seccion: NegSeccionOrdenes) {
        seccionDeVentas = seccion
        irA(.ordenes)
    }

    /// A dónde lleva Hoy según lo que este rol puede abrir.
    private var salidasDeHoy: AdminSalidasDeHoy {
        let secciones: [NegSeccionOrdenes] = tiene(.ordenes) ? NegSeccionOrdenes.deRol(rol) : []
        let ordenes: Bool = secciones.contains(.ordenes)
        return AdminSalidasDeHoy(
            verVentas: { (consulta: AdminOrdenesConsulta) in verOrdenes(consulta) },
            veOrdenes: ordenes,
            buscar: ordenes ? { buscar() } : nil,
            verEventos: tiene(.eventos) ? { irA(.eventos) } : nil,
            verReembolsos: secciones.contains(.reembolsos) ? { verSeccion(.reembolsos) } : nil,
            verReportes: NegPermisos.puedeVerReportes(rol) ? { verReportes() } : nil,
            verCuentas: NegPermisos.puedeVerLiquidaciones(rol) ? { verReportes(enCuentas: true) } : nil,
            verCajas: Cajas.puedeVer(rol) ? { cajasAbiertas = true } : nil)
    }

    /// Las tarjetas de «Módulos»: solo lo que este rol puede abrir.
    private var modulosDeMas: [ModuloDeMas] {
        let secciones: [NegSeccionOrdenes] = tiene(.ordenes) ? NegSeccionOrdenes.deRol(rol) : []
        var lista: [ModuloDeMas] = []
        if secciones.contains(.compradores) {
            lista.append(ModuloDeMas(id: "compradores", icono: "compradores", nombre: "Clientes") { verSeccion(.compradores) })
        }
        if NegPermisos.puedeVerReportes(rol) && !tiene(.reportes) {
            lista.append(ModuloDeMas(id: "reportes", icono: "reportes", nombre: "Reportes") { verReportes() })
        }
        if AdminEvPermisos.puedeVerRecintos(rol: rol) {
            lista.append(ModuloDeMas(id: "recintos", icono: "recintos", nombre: "Recintos") { recintosAbierto = true })
        }
        if AdminEquipoCalculo.puedeVer(rol: rol) {
            lista.append(ModuloDeMas(id: "equipo", icono: "equipo", nombre: "Equipo") { equipoAbierto = true })
        }
        if NegPermisos.puedeVerLiquidaciones(rol) {
            lista.append(ModuloDeMas(id: "liquidaciones", icono: "liquidaciones", nombre: "Cuentas") { verReportes(enCuentas: true) })
        }
        if secciones.contains(.reembolsos) {
            let dato: String? = decisiones.reembolsosPorRevisar.map { (n: Int) -> String in "\(n) por revisar" }
            lista.append(ModuloDeMas(id: "reembolsos", icono: "reembolsos", nombre: "Reembolsos", dato: dato) { verSeccion(.reembolsos) })
        }
        if modulosDe(rol).contains("admin.salas") {
            lista.append(ModuloDeMas(id: "mensajes", icono: "soporte", nombre: "Mensajes") { mensajesAbiertos = true })
        }
        if AdminOperacionPermisos.puedeVerPagos(rol) {
            lista.append(ModuloDeMas(id: "pagos", icono: "transferencias", nombre: "Pagos") { pagosAbiertos = true })
        }
        if Cajas.puedeVer(rol) {
            lista.append(ModuloDeMas(id: "cajas", icono: "taquilla", nombre: "Cajas") { cajasAbiertas = true })
        }
        if Cobros.puedeVer(rol) {
            lista.append(ModuloDeMas(id: "comisiones", icono: "cupones", nombre: "Comisiones e IVA") { cobrosAbiertos = true })
        }
        if Facturacion.puedeVer(rol) {
            lista.append(ModuloDeMas(id: "facturacion", icono: "ordenes", nombre: "Facturación") { facturacionAbierta = true })
        }
        let org: String? = sesion.usuario?.organizationId
        if MiOrganizacion.veArtistas(rol, org: org) {
            lista.append(ModuloDeMas(id: "artistas", icono: "musica", nombre: "Artistas") { organizacionAbierta = .artistas })
        }
        if MiOrganizacion.vePromotores(rol, org: org) {
            lista.append(ModuloDeMas(id: "promotores", icono: "promotor", nombre: "Promotores") { organizacionAbierta = .promotores })
        }
        if MiOrganizacion.veAbonos(rol, org: org) {
            lista.append(ModuloDeMas(id: "abonos", icono: "abonos", nombre: "Abonos") { organizacionAbierta = .abonos })
        }
        if MiOrganizacion.veMarca(rol, org: org) {
            lista.append(ModuloDeMas(id: "marca", icono: "arte", nombre: "Marca y tienda") { organizacionAbierta = .marca })
        }
        if NegPermisos.puedeVerCalendario(rol) {
            lista.append(ModuloDeMas(id: "calendario", icono: "calendario", nombre: "Calendario") { calendarioAbierto = true })
        }
        return lista
    }

    /// El módulo que da su color a la pantalla: cada sección de Ventas lleva el suyo (Clientes en rosa, Reembolsos en naranja) y Cuentas
    /// el de su tarjeta. «Módulos» va en champaña.
    private var moduloActual: String {
        switch AdminDestino(rawValue: seleccionVigente) ?? .hoy {
        case .hoy, .perfil: return "hoy"
        case .eventos: return "eventos"
        case .ordenes:
            switch seccionDeVentas {
            case .ordenes: return "ordenes"
            case .compradores: return "compradores"
            case .reembolsos: return "reembolsos"
            }
        case .reportes: return reportesEnCuentas ? "liquidaciones" : "reportes"
        }
    }

    /// La misma clave que su tarjeta de «Módulos».
    private func claveDeModulo(_ m: MiOrganizacionModulo) -> String {
        switch m {
        case .marca: return "arte"
        case .artistas: return "musica"
        case .promotores: return "promotor"
        case .abonos: return "abonos"
        }
    }

    @ViewBuilder
    private func moduloDeOrganizacion(_ m: MiOrganizacionModulo) -> some View {
        let servicio: MiOrganizacionServicio = MiOrganizacionServicio.de(sesion.api)
        let org: String? = sesion.usuario?.organizationId
        let salir: () -> Void = { organizacionAbierta = nil }
        switch m {
        case .marca: V4AdminMarcaView(servicio: servicio, rol: rol, organizacionId: org, alAtras: salir)
        case .artistas: V4AdminArtistasView(servicio: servicio, rol: rol, organizacionId: org, alAtras: salir)
        case .promotores: V4AdminPromotoresView(servicio: servicio, organizacionId: org, alAtras: salir)
        case .abonos: V4AdminAbonosView(servicio: servicio, rol: rol, organizacionId: org, alAtras: salir)
        }
    }

    @ViewBuilder
    private func mas(anchoUtil: CGFloat) -> some View {
        if cuentaAbierta {
            NavigationStack {
                V4AdminCuentaView(alAtras: { cuentaAbierta = false })
                    .toolbar(.hidden, for: .navigationBar)
            }
        } else {
            V4AdminMasView(
                cuenta: sesion.usuario?.id ?? "",
                nombre: sesion.usuario?.nombreCompleto, correo: sesion.usuario?.email, cargo: nombreDeRol(rol),
                organizacion: sesion.usuario?.organizationName, modulos: modulosDeMas, anchoUtil: anchoUtil,
                puedeCambiarDePerfil: sesion.perfilesAlcanzables.count > 1,
                alBuscarEnVentas: salidasDeHoy.veOrdenes ? { (texto: String) in verOrdenes(AdminOrdenesConsulta(texto: texto)) } : nil,
                alAbrirCuenta: { cuentaAbierta = true })
        }
    }

    private var reportes: some View {
        V4AdminReportesView(
            catalogo: eventos.lista.valor ?? [],
            enCuentas: reportesEnCuentas && NegPermisos.puedeVerLiquidaciones(rol),
            alAtras: tiene(.reportes) ? nil : { seleccion = origenDeReportes })
            // Cada entrada desde «Módulos» u Hoy abre en su sección, no en la que quedó.
            .id(aperturaDeReportes)
    }

    /// Un `NavigationStack` por destino (cada vista de pestaña trae el suyo; «Tu cuenta» lo recibe aquí).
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
                decisiones: decisiones,
                salidas: salidasDeHoy,
                catalogo: eventos.lista.valor ?? [],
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
            // «Todas» es la lista; «Reembolsos» y «Clientes» se suman como secciones solo a quien el API deja entrar.
            let horizontal: Bool = AdminTabletaV4.modo(anchoUtil: anchoUtil, alto: medidas.alto) == .horizontal
            AdminNegocioOrdenesSecciones(
                rol: rol, v4: true,
                anchoEncabezado: horizontal ? AdminTabletaV4.anchoLista(anchoUtil: anchoUtil) : nil,
                seccion: $seccionDeVentas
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
            reportes
        case .perfil:
            mas(anchoUtil: anchoUtil)
        }
    }

    /// Lo de antes del v4 en iPad (tableta con dos paneles de `AdminTabletaR8`); en teléfono es igual al v4.
    @ViewBuilder
    private func destinoClasico(_ medidas: MedidasBT) -> some View {
        switch AdminDestino(rawValue: seleccionVigente) ?? .hoy {
        case .hoy:
            V4AdminHoyView(
                modelo: hoy,
                decisiones: decisiones,
                salidas: salidasDeHoy,
                catalogo: eventos.lista.valor ?? [])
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
            // «Todas» es la lista; «Reembolsos» y «Clientes» se suman como secciones solo a quien el API deja entrar.
            let dosPaneles: Bool = AdminTabletaR8.usaDosPaneles(destino: .ordenes, ancho: medidas.ancho, alto: medidas.alto)
            AdminNegocioOrdenesSecciones(rol: rol, v4: !dosPaneles, seccion: $seccionDeVentas) {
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
            reportes
        case .perfil:
            mas(anchoUtil: medidas.ancho)
        }
    }
}
