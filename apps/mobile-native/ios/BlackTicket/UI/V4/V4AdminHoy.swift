import Charts
import SwiftUI

// Hoy del admin, en el orden en que se decide: lo que espera tu decisión (lo más urgente en grande, con su botón), las ventas de hoy
// contra ayer y los próximos eventos con su ritmo. Quien opera un recinto ve primero la función que viene; quien lleva las cuentas, lo
// que hay por pagar; quien promociona, los eventos que van atrasados. 7 y 30 días y el reparto por canal viven en Reportes.
// Gemelo de `V4AdminHoy.kt`.

/// Lo que espera decisión y lo que se debe a promotores. Vive en la raíz del admin: «Más» también dice cuántos reembolsos hay.
@MainActor
@Observable
final class AdminDecisionesModelo {
    var pendientes = AdminPantallaEstado<AdminPendientesDeDecidir>()
    var cuentas = AdminPantallaEstado<[NegPagoLiquidacion]>()

    func mantener(api: ApiClient, rol: String?, conCuentas: Bool) async {
        while !Task.isCancelled {
            await cargar(api: api, rol: rol, conCuentas: conCuentas)
            if Task.isCancelled { break }
            try? await Task.sleep(nanoseconds: 60_000_000_000)
        }
    }

    func cargar(api: ApiClient, rol: String?, conCuentas: Bool) async {
        async let uno: Void = cargarPendientes(api: api, rol: rol)
        async let dos: Void = cargarCuentas(api: api, activa: conCuentas)
        await uno
        await dos
    }

    func cargarPendientes(api: ApiClient, rol: String?) async {
        guard AdminDecisiones.tiene(rol) else { return }
        pendientes.empezar()
        do {
            pendientes.exito(try await AdminDecisiones.leer(api: api, rol: rol))
        } catch {
            if esCancelacion(error) { return }
            pendientes.fallo(error)
        }
    }

    private func cargarCuentas(api: ApiClient, activa: Bool) async {
        guard activa else { return }
        cuentas.empezar()
        do {
            let todo: NegLiquidaciones = try await NegServicio(api: api).liquidaciones(
                periodo: .treintaDias, ahora: Date(), organizacionId: nil)
            cuentas.exito(todo.pagos.filter { (p: NegPagoLiquidacion) -> Bool in
                ["PENDING", "PROCESSING"].contains(p.estado.uppercased())
            })
        } catch {
            if esCancelacion(error) { return }
            cuentas.fallo(error)
        }
    }

    /// «3» reembolsos por revisar; `nil` si no se sabe cuántos son (faltó leer o hay más páginas) o si no hay.
    var reembolsosPorRevisar: Int? {
        guard let p = pendientes.valor, !p.incompleto, !p.hayMasReembolsos, !p.reembolsos.isEmpty else { return nil }
        return p.reembolsos.count
    }
}

/// A dónde lleva Hoy. `nil` = este rol no tiene esa pantalla y la fila no promete un toque.
struct AdminSalidasDeHoy {
    /// Una cifra de ventas: su lista o, para quien no ve las ventas de personas, Reportes.
    let verVentas: (AdminOrdenesConsulta) -> Void
    /// El rol lee las órdenes: puede abrir una venta y buscar.
    let veOrdenes: Bool
    var buscar: (() -> Void)? = nil
    var verEventos: (() -> Void)? = nil
    var verReembolsos: (() -> Void)? = nil
    var verReportes: (() -> Void)? = nil
    var verCuentas: (() -> Void)? = nil
    /// «Cajas»; `nil` si el rol no las supervisa.
    var verCajas: (() -> Void)? = nil
}

private struct AdminCicloDeDecisiones: Equatable {
    let activa: Bool
    let rol: String?
    let cuentas: Bool
}

private let cifraDeHoy = V4Rol(
    fuente: V4Fuente.anchoBold, tam: 44, estilo: .largeTitle, linea: 46, rastro: -0.035, natural: 1.088, cifras: true)

@MainActor
struct V4AdminHoyView: View {
    let modelo: AdminHoyModelo
    let decisiones: AdminDecisionesModelo
    let salidas: AdminSalidasDeHoy
    /// Los eventos de la lista de Eventos: de ahí salen la foto y el lugar (el ritmo de venta no los trae).
    var catalogo: [AdminEvento] = []
    /// Lo que mide el contenido en iPad (ventana menos riel) y el alto de la ventana: con 0 se supone teléfono (una columna).
    var anchoUtil: CGFloat = 0
    var alto: CGFloat = 0

    @Environment(\.api) private var api
    @Environment(\.piel) private var piel
    @Environment(\.scenePhase) private var escena
    @Environment(SessionStore.self) private var sesion
    @State private var vivo: AdminHoyV2Modelo = AdminHoyV2Modelo()
    @State private var fichaAbierta: AdminEventoFicha?
    @State private var ordenAbierta: AdminOrdenFila?
    @State private var alertasAbiertas: Bool = false
    @State private var todas: Bool = false

    private static let aLaVista: Int = 4

    private var rol: String? { sesion.usuario?.role }
    private var modo: AdminTabletaV4.Modo { AdminTabletaV4.modo(anchoUtil: anchoUtil, alto: alto) }
    /// Finanzas: lleva las cuentas y no ve eventos.
    private var llevaCuentas: Bool { salidas.verCuentas != nil && salidas.verEventos == nil && salidas.veOrdenes }
    /// Quien opera un recinto (ve eventos, no ventas de personas) abre con la función que sigue.
    private var funcionArriba: Bool { salidas.verEventos != nil && !salidas.veOrdenes }

    var body: some View {
        NavigationStack {
            V4AdminPagina(anchoMaximo: AdminTabletaV4.anchoDeColumna(modo: modo)) {
                cabecera
                if fallo(vivo.hoy), fallo(modelo.ritmo) {
                    // Si todo falló por lo mismo, un solo aviso y un solo «Reintentar».
                    V4AdminCarga(pantalla: vivo.hoy, reintentar: { Task { await recargar() } }) { (_: AdminHoyDatos) in EmptyView() }
                } else {
                    contenido
                }
            }
            .refreshable { await recargar() }
            .toolbar(.hidden, for: .navigationBar)
            .task(id: escena == .active) {
                guard escena == .active else { return }
                // Hoy siempre es hoy: los otros periodos viven en Reportes.
                modelo.periodo = .hoy
                await modelo.mantener(api: api)
            }
            .task(id: escena == .active) {
                guard escena == .active else { return }
                await vivo.mantener(api: api)
            }
            .task(id: AdminCicloDeDecisiones(activa: escena == .active, rol: rol, cuentas: llevaCuentas)) {
                guard escena == .active else { return }
                await decisiones.mantener(api: api, rol: rol, conCuentas: llevaCuentas)
            }
            .fullScreenCover(item: $fichaAbierta) { (ficha: AdminEventoFicha) in
                V4AdminEventoDetalleView(ficha: ficha, alVerOrdenes: salidas.verVentas)
                    .pielV2()
            }
            .sheet(item: $ordenAbierta) { (fila: AdminOrdenFila) in
                AdminOrdenDetalleView(fila: fila, alCambiar: { Task { await recargarDecisiones() } })
            }
            .sheet(isPresented: $alertasAbiertas) {
                AdminAlertasHoja(alertas: alertas, alVerOrdenes: salidas.verVentas)
            }
        }
    }

    private func recargar() async {
        async let uno: Void = modelo.cargarTodo(api: api)
        async let dos: Void = vivo.cargar(api: api)
        async let tres: Void = decisiones.cargar(api: api, rol: rol, conCuentas: llevaCuentas)
        await uno
        await dos
        await tres
    }

    private func recargarDecisiones() async {
        await decisiones.cargarPendientes(api: api, rol: rol)
    }

    private func fallo<T>(_ p: AdminPantallaEstado<T>) -> Bool {
        if case .fallo = p.estado { return true }
        return false
    }

    /// La silueta de la tarjeta mientras llega; después, el contenido o el error con «Reintentar».
    @ViewBuilder
    private func cargado<T, V: View>(
        _ p: AdminPantallaEstado<T>, alto: CGFloat, reintentar: @escaping () -> Void, @ViewBuilder contenido: @escaping (T) -> V
    ) -> some View {
        if p.valor == nil && !fallo(p) && !p.sesionVencida {
            V4EsqueletoTarjeta(alto: alto)
        } else {
            V4AdminCarga(pantalla: p, reintentar: reintentar, contenido: contenido)
        }
    }

    // MARK: Cabecera

    private var alertas: [AdminAlerta] { vivo.alertas.valor?.alertas ?? [] }

    private var saludo: String {
        guard let primera = (sesion.usuario?.firstName ?? "").split(separator: " ").first else { return "Hoy" }
        return "Hola, \(primera)"
    }

    /// «Hola, Mariana», la fecha, la lupa y la campana.
    private var cabecera: some View {
        let c: V4Colores = piel.v4
        return HStack(alignment: .center, spacing: V4Espacio.s3) {
            VStack(alignment: .leading, spacing: 2) {
                V4TextoEntero(saludo) { (t: Text) in
                    t.v4(.titulo)
                        .foregroundStyle(c.tx)
                        .lineLimit(2)
                        .minimumScaleFactor(0.8)
                        .accessibilityAddTraits(.isHeader)
                }
                Text(AdminComparacion.conMayuscula(Formato.fechaLargaMx(Date())))
                    .font(V4Rol.etiqueta.font)
                    .foregroundStyle(c.tx2)
                    .v4Lineas(1)
                    .minimumScaleFactor(0.8)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            if let buscar = salidas.buscar {
                V4BotonRedondo(
                    glifo: "magnifying-glass", etiqueta: "Buscar una venta, boleto o persona", lado: V4Espacio.toque, accion: buscar)
            }
            campana
        }
    }

    private var campana: some View {
        let cantidad: Int = alertas.count
        return V4BotonRedondo(
            glifo: cantidad > 0 ? "bell-ringing" : "bell",
            etiqueta: cantidad == 0 ? "Alertas, ninguna" : "Alertas, \(cantidad)",
            peso: cantidad > 0 ? .relleno : .regular,
            lado: V4Espacio.toque
        ) {
            alertasAbiertas = true
        }
        .overlay(alignment: .topTrailing) {
            if cantidad > 0 {
                Circle()
                    .fill(colorDeLaCampana)
                    .frame(width: 12, height: 12)
                    .overlay(Circle().strokeBorder(piel.v4.bg, lineWidth: 2))
                    .offset(x: -6, y: 6)
                    .accessibilityHidden(true)
            }
        }
    }

    private var colorDeLaCampana: Color {
        let c: V4Colores = piel.v4
        switch AdminHoyCalculo.peorSeveridad(alertas) {
        case .critica?: return c.bad
        case .advertencia?: return c.warn
        default: return c.info
        }
    }

    // MARK: Contenido

    @ViewBuilder private var contenido: some View {
        if funcionArriba {
            if let primera = proximos.first {
                V4AdminFuncionConFoto(ficha: primera, alAbrir: alTocarEvento)
            } else if modelo.ritmo.valor == nil, !fallo(modelo.ritmo) {
                V4EsqueletoTarjeta(alto: 300)
            }
        }
        if llevaCuentas, let verCuentas = salidas.verCuentas {
            cargado(decisiones.cuentas, alto: 170, reintentar: { Task { await recargar() } }) { (pagos: [NegPagoLiquidacion]) in
                V4AdminPorPagar(pagos: pagos, alVer: verCuentas).v4SobreColor("transferencias")
            }
        }
        if modo == .horizontal {
            // iPad acostado: las ventas a la izquierda; lo que espera decisión y los eventos, a la derecha.
            HStack(alignment: .top, spacing: V4Espacio.seccion) {
                VStack(alignment: .leading, spacing: V4Espacio.seccion) {
                    devolver
                    ventas
                }
                .frame(maxWidth: .infinity, alignment: .topLeading)
                VStack(alignment: .leading, spacing: V4Espacio.seccion) {
                    decidir
                    eventos
                }
                .frame(maxWidth: .infinity, alignment: .topLeading)
            }
        } else {
            decidir
            devolver
            ventas
            eventos
        }
    }

    /// Lo cobrado sin boleto que falta devolver, arriba de las ventas; abre Ventas con ese filtro.
    @ViewBuilder private var devolver: some View {
        if salidas.veOrdenes, let p = decisiones.pendientes.valor?.porDevolver {
            V4AdminPorDevolver(datos: p) {
                var consulta = AdminOrdenesConsulta()
                consulta.filtro = .porReembolsar
                salidas.verVentas(consulta)
            }
        }
    }

    private var ventas: some View {
        cargado(vivo.hoy, alto: 340, reintentar: { Task { await vivo.cargar(api: api) } }) { (datos: AdminHoyDatos) in
            V4AdminVentasDeHoy(datos: datos) { salidas.verVentas(AdminHoyV2Vista.consultaVendidas(periodo: .hoy)) }
                .v4SobreColor("hoy")
        }
    }

    // MARK: Lo que espera tu decisión

    @ViewBuilder private var decidir: some View {
        if AdminDecisiones.tiene(rol) {
            cargado(decisiones.pendientes, alto: 230, reintentar: { Task { await recargarDecisiones() } }) {
                (p: AdminPendientesDeDecidir) in
                listaDeDecisiones(p)
            }
        }
    }

    private func listaDeDecisiones(_ p: AdminPendientesDeDecidir) -> some View {
        // Los avisos de lugares agotados son de quien lleva los eventos: a Finanzas no le piden una decisión que no puede tomar.
        let avisos: [AdminAlerta] = salidas.verEventos != nil
            ? alertas : alertas.filter { (a: AdminAlerta) -> Bool in a.dominio == "fraud" }
        let lista: AdminListaDeDecisiones = AdminDecisiones.armar(
            p, contracargos: vivo.hoy.valor?.pendientes.disputas ?? 0, alertas: avisos)
        let caben: Bool = lista.filas.count <= Self.aLaVista
        let resto: [AdminDecision] = Array(lista.filas.dropFirst().prefix(todas ? Int.max : Self.aLaVista - 1))
        let ahora: Date = Date()
        return VStack(alignment: .leading, spacing: V4Espacio.tituloContenido) {
            V4AdminSeccionConAccion(
                titulo: AdminDecisiones.titulo(lista.total),
                accion: caben ? nil : (todas ? "Ver menos" : "Ver las \(lista.total)"),
                alTocar: { todas.toggle() })
            if p.incompleto {
                V4AdminAvisoDePendientes { Task { await recargarDecisiones() } }
            } else if lista.filas.isEmpty {
                todoEnOrden
            }
            if let primera = lista.filas.first {
                V4AdminSiguiente(
                    decision: primera, ahora: ahora, alVer: accion(de: primera.destino, pendientes: p),
                    alEntregar: { Task { await recargarDecisiones() } })
                    .id(primera.id)
            }
            if !resto.isEmpty {
                V4Tarjeta(relleno: 0) {
                    VStack(spacing: 0) {
                        ForEach(Array(resto.enumerated()), id: \.element.id) { (item: (offset: Int, element: AdminDecision)) in
                            if item.offset > 0 { V4AdminFilete() }
                            V4AdminFilaDeDecision(
                                decision: item.element, ahora: ahora, alVer: accion(de: item.element.destino, pendientes: p))
                        }
                    }
                }
            }
        }
    }

    private var todoEnOrden: some View {
        let c: V4Colores = piel.v4
        return V4Tarjeta {
            HStack(spacing: V4Espacio.s3) {
                Text("Todo en orden")
                    .font(V4Rol.fuerte.font)
                    .foregroundStyle(c.tx)
                    .frame(maxWidth: .infinity, alignment: .leading)
                V4Glifo("check-circle", .relleno, tam: 24).foregroundStyle(c.ok)
            }
            .frame(minHeight: 32)
        }
        .accessibilityElement(children: .combine)
    }

    /// Qué abre cada destino; `nil` = no hay a dónde ir desde el teléfono.
    private func accion(de destino: AdminDestinoDeDecision, pendientes: AdminPendientesDeDecidir) -> (() -> Void)? {
        switch destino {
        case .ninguno:
            return nil
        case .reembolsos:
            return salidas.verReembolsos
        case .cajas:
            return salidas.verCajas
        case .eventos:
            return salidas.verEventos
        case .evento(let id):
            guard salidas.verEventos != nil else { return nil }
            return { abrirEvento(id: id) }
        case .ordenes(let filtro):
            guard salidas.veOrdenes else { return nil }
            return {
                var consulta = AdminOrdenesConsulta()
                consulta.filtro = filtro
                salidas.verVentas(consulta)
            }
        case .orden(let id, let folio):
            guard salidas.veOrdenes else { return nil }
            if let fila = pendientes.porReembolsar.first(where: { (f: AdminOrdenFila) -> Bool in f.id == id }) {
                return { ordenAbierta = fila }
            }
            return { Task { await abrirOrden(id: id, folio: folio) } }
        }
    }

    /// Busca la fila por su folio y abre la venta; si no la puede leer, manda a Ventas con el folio escrito (ahí se ve el error).
    private func abrirOrden(id: String, folio: String) async {
        let consulta = AdminOrdenesConsulta(texto: folio)
        let pagina: AdminOrdenesPagina? = try? await api.get(
            AdminConsultas.rutaOrdenes, consulta: AdminConsultas.ordenes(consulta: consulta, cursor: nil), como: AdminOrdenesPagina.self)
        if let fila = pagina?.filas.first(where: { (f: AdminOrdenFila) -> Bool in f.id == id }) {
            ordenAbierta = fila
        } else {
            salidas.verVentas(consulta)
        }
    }

    // MARK: Eventos

    private func ficha(_ ritmo: AdminRitmoEvento) -> AdminEventoFicha? {
        let completo: AdminEvento? = catalogo.first(where: { (e: AdminEvento) -> Bool in e.id == ritmo.id })
        return AdminEventoFicha.combinar(evento: completo, ritmo: ritmo)
    }

    /// Los que todavía no terminan, el más cercano primero.
    private var proximos: [AdminEventoFicha] {
        AdminRitmoLogica.proximos(modelo.ritmo.valor ?? [])
            .compactMap { (r: AdminRitmoEvento) -> AdminEventoFicha? in ficha(r) }
            .sorted { (a: AdminEventoFicha, b: AdminEventoFicha) -> Bool in (a.inicia ?? "9") < (b.inicia ?? "9") }
    }

    private var alTocarEvento: ((AdminEventoFicha) -> Void)? {
        guard salidas.verEventos != nil else { return nil }
        return { (f: AdminEventoFicha) in fichaAbierta = f }
    }

    /// Un evento que no está en el ritmo ni en la lista cargada se busca en Eventos.
    private func abrirEvento(id: String) {
        let ritmo: AdminRitmoEvento? = (modelo.ritmo.valor ?? []).first(where: { (r: AdminRitmoEvento) -> Bool in r.id == id })
        let completo: AdminEvento? = catalogo.first(where: { (e: AdminEvento) -> Bool in e.id == id })
        if let ficha = AdminEventoFicha.combinar(evento: completo, ritmo: ritmo) {
            fichaAbierta = ficha
        } else {
            salidas.verEventos?()
        }
    }

    private var eventos: some View {
        cargado(modelo.ritmo, alto: 280, reintentar: { Task { await modelo.cargarTodo(api: api) } }) { (ritmo: [AdminRitmoEvento]) in
            VStack(alignment: .leading, spacing: V4Espacio.seccion) {
                // Quien promociona (ni eventos ni cuentas): lo que va atrasado, primero.
                if salidas.verEventos == nil && !llevaCuentas {
                    empujon(AdminRitmoLogica.eventosEnAlerta(ritmo).prefix(3).compactMap { (r: AdminRitmoEvento) -> AdminEventoFicha? in
                        ficha(r)
                    })
                }
                losProximos(funcionArriba ? Array(proximos.dropFirst()) : proximos)
            }
        }
    }

    @ViewBuilder private func empujon(_ lista: [AdminEventoFicha]) -> some View {
        if !lista.isEmpty {
            VStack(alignment: .leading, spacing: V4Espacio.tituloContenido) {
                V4AdminSeccionConAccion(
                    titulo: "Necesitan un empujón", accion: salidas.verReportes == nil ? nil : "Ver reportes",
                    alTocar: { salidas.verReportes?() })
                tarjetaDeEventos(lista)
            }
        }
    }

    @ViewBuilder private func losProximos(_ lista: [AdminEventoFicha]) -> some View {
        if !(lista.isEmpty && funcionArriba) {
            VStack(alignment: .leading, spacing: V4Espacio.tituloContenido) {
                V4AdminSeccionConAccion(
                    titulo: "Próximos eventos", accion: salidas.verEventos != nil && !lista.isEmpty ? "Ver todos" : nil,
                    alTocar: { salidas.verEventos?() })
                if let primera = lista.first {
                    if !funcionArriba { V4AdminFuncionConFoto(ficha: primera, alAbrir: alTocarEvento) }
                    let filas: [AdminEventoFicha] = funcionArriba ? Array(lista.prefix(4)) : Array(lista.dropFirst().prefix(3))
                    if !filas.isEmpty { tarjetaDeEventos(filas) }
                } else {
                    V4Tarjeta {
                        V4AdminMensaje(
                            glifo: "calendar-star", titulo: "Sin eventos próximos",
                            detalle: "Cuando publiques uno, aquí verás cómo va su venta.")
                    }
                }
            }
        }
    }

    private func tarjetaDeEventos(_ lista: [AdminEventoFicha]) -> some View {
        V4Tarjeta(relleno: 0) {
            VStack(spacing: 0) {
                ForEach(Array(lista.enumerated()), id: \.element.id) { (item: (offset: Int, element: AdminEventoFicha)) in
                    if item.offset > 0 { V4AdminFilete() }
                    V4AdminFilaDeEvento(ficha: item.element, alAbrir: alTocarEvento)
                }
            }
        }
    }
}

// MARK: Piezas

/// El título de una sección con su botón de letra a la derecha («Ver todos»).
struct V4AdminSeccionConAccion: View {
    @Environment(\.piel) private var piel
    let titulo: String
    var accion: String? = nil
    var alTocar: () -> Void = {}

    var body: some View {
        let c: V4Colores = piel.v4
        V4FilaAdaptable {
            V4TextoEntero(titulo) { (t: Text) in
                t.v4(.seccion)
                    .foregroundStyle(c.tx)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityAddTraits(.isHeader)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            if let accion {
                Button {
                    Haptica.toque(.light)
                    alTocar()
                } label: {
                    Text(accion)
                        .font(Font.custom(V4Fuente.semibold, size: 14, relativeTo: .subheadline))
                        .foregroundStyle(c.goldText)
                        .lineLimit(1)
                        .frame(minHeight: V4Espacio.toqueMinimo)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
            }
        }
    }
}

private struct V4AdminAvisoDePendientes: View {
    @Environment(\.piel) private var piel
    let reintentar: () -> Void

    var body: some View {
        let c: V4Colores = piel.v4
        V4Tarjeta {
            HStack(spacing: V4Espacio.s3) {
                Text("No pudimos revisar todos tus pendientes")
                    .font(V4Rol.fuerte.font)
                    .foregroundStyle(c.tx)
                    .fixedSize(horizontal: false, vertical: true)
                    .frame(maxWidth: .infinity, alignment: .leading)
                Button {
                    Haptica.toque(.light)
                    reintentar()
                } label: {
                    Text("Reintentar")
                        .font(Font.custom(V4Fuente.semibold, size: 14, relativeTo: .subheadline))
                        .foregroundStyle(c.goldText)
                        .frame(minHeight: V4Espacio.toqueMinimo)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
            }
        }
    }
}

private func textoDeAccion(_ tipo: AdminTipoDeDecision) -> String {
    switch tipo {
    case .sinBoletos: return "Ver venta"
    case .reembolso: return "Revisar reembolso"
    case .sinRed: return "Revisar ventas"
    case .pagos: return "Ver pagos"
    case .contracargos, .aviso: return "Revisar"
    }
}

/// Lo más urgente: filo rojo, desde cuándo espera, cuánto dinero es y el botón que lo resuelve.
private struct V4AdminSiguiente: View {
    @Environment(\.piel) private var piel
    let decision: AdminDecision
    let ahora: Date
    let alVer: (() -> Void)?
    let alEntregar: () -> Void

    var body: some View {
        let c: V4Colores = piel.v4
        let hace: String = AdminDecisiones.haceCuanto(decision.desde, ahora: ahora)
        V4Tarjeta(relleno: 0) {
            VStack(alignment: .leading, spacing: 14) {
                HStack(alignment: .top, spacing: V4Espacio.s3) {
                    V4IconoModulo(decision.icono, lado: 48)
                    VStack(alignment: .leading, spacing: 3) {
                        Text(hace.isEmpty ? "Lo siguiente" : "Lo siguiente · \(hace)")
                            .font(Font.custom(V4Fuente.semibold, size: 14, relativeTo: .subheadline))
                            .foregroundStyle(c.goldText)
                        Text(decision.titulo)
                            .v4(.seccion)
                            .foregroundStyle(c.tx)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
                if !decision.detalle.isEmpty || decision.monto != nil {
                    HStack(alignment: .center, spacing: V4Espacio.s3) {
                        Text(decision.detalle)
                            .font(V4Rol.etiqueta.font)
                            .foregroundStyle(c.tx2)
                            .fixedSize(horizontal: false, vertical: true)
                            .frame(maxWidth: .infinity, alignment: .leading)
                        if let monto = decision.monto {
                            Text(Formato.pesos(monto))
                                .v4(.cifraM)
                                .foregroundStyle(c.tx)
                                .lineLimit(1)
                                .layoutPriority(1)
                        }
                    }
                }
                V4AdminBotonesDeSiguiente(decision: decision, alVer: alVer, alEntregar: alEntregar)
            }
            .padding(.vertical, V4Espacio.s4)
            .padding(.horizontal, V4Espacio.s4)
        }
    }
}

/// El botón que resuelve. Una venta cobrada sin boletos ofrece «Entregar boletos» solo si el servidor dice que todavía puede darlos
/// (`GET admin/orders/:id/entrega`); si no, o con un servidor que no tiene esa ruta, queda «Ver venta».
private struct V4AdminBotonesDeSiguiente: View {
    @Environment(\.api) private var api
    @Environment(\.piel) private var piel
    let decision: AdminDecision
    let alVer: (() -> Void)?
    let alEntregar: () -> Void

    @State private var puedeEntregar = false
    @State private var enviando = false
    @State private var porConfirmar: String?
    @State private var error: String?

    private var orden: String? {
        guard decision.tipo == .sinBoletos, case .orden(let id, _) = decision.destino else { return nil }
        return id
    }

    var body: some View {
        let c: V4Colores = piel.v4
        VStack(alignment: .leading, spacing: V4Espacio.s3) {
            if let porConfirmar { nota(porConfirmar, c.warn) }
            if let error { nota(error, c.bad) }
            if let orden, puedeEntregar {
                ViewThatFits(in: .horizontal) {
                    HStack(spacing: V4Espacio.s2) { botones(orden) }
                    VStack(spacing: V4Espacio.s2) { botones(orden) }
                }
            } else if let alVer {
                V4Boton(titulo: textoDeAccion(decision.tipo), alto: V4Espacio.toque, accion: alVer)
            }
        }
        .task(id: orden) {
            guard let orden else { return }
            puedeEntregar = await AdminDecisiones.puedeEntregar(api: api, orden: orden)
        }
    }

    private func nota(_ texto: String, _ color: Color) -> some View {
        Text(texto)
            .font(V4Rol.etiqueta.font)
            .foregroundStyle(color)
            .fixedSize(horizontal: false, vertical: true)
    }

    @ViewBuilder private func botones(_ orden: String) -> some View {
        V4Boton(
            titulo: porConfirmar == nil ? "Entregar boletos" : "Sí, entregar", alto: V4Espacio.toque, cargando: enviando
        ) {
            Task { await entregar(orden) }
        }
        if let alVer {
            V4Boton(titulo: "Ver venta", estilo: .tonal, alto: V4Espacio.toque, accion: alVer)
        }
    }

    private func entregar(_ orden: String) async {
        guard !enviando else { return }
        enviando = true
        error = nil
        defer { enviando = false }
        do {
            try await AdminDecisiones.entregar(api: api, orden: orden, confirmado: porConfirmar != nil)
            porConfirmar = nil
            alEntregar()
        } catch let fallo as ApiError where fallo.codigoError == "CONFIRMAR" {
            porConfirmar = fallo.mensajeServidor ?? fallo.mensaje
        } catch let fallo {
            if esCancelacion(fallo) { return }
            error = "No se entregaron. \(AdminErrores.mensaje(fallo))"
        }
    }
}

private struct V4AdminFilaDeDecision: View {
    @Environment(\.piel) private var piel
    let decision: AdminDecision
    let ahora: Date
    let alVer: (() -> Void)?

    var body: some View {
        if let alVer {
            Button {
                Haptica.toque(.light)
                alVer()
            } label: {
                contenido
            }
            .buttonStyle(V4EstiloPulsado(hundimiento: 0.985))
            .accessibilityElement(children: .combine)
            .accessibilityHint(textoDeAccion(decision.tipo))
        } else {
            contenido.accessibilityElement(children: .combine)
        }
    }

    private var contenido: some View {
        let c: V4Colores = piel.v4
        let hace: String = AdminDecisiones.haceCuanto(decision.desde, ahora: ahora)
        return HStack(spacing: V4Espacio.s3) {
            V4IconoModulo(decision.icono, lado: 44)
            VStack(alignment: .leading, spacing: 2) {
                Text(decision.titulo)
                    .font(V4Rol.fuerte.font)
                    .foregroundStyle(c.tx)
                    .lineLimit(3)
                if !decision.detalle.isEmpty {
                    Text(decision.detalle)
                        .font(V4Rol.meta.font)
                        .foregroundStyle(c.tx2)
                        .lineLimit(2)
                }
            }
            .multilineTextAlignment(.leading)
            .frame(maxWidth: .infinity, alignment: .leading)
            if decision.monto != nil || !hace.isEmpty {
                VStack(alignment: .trailing, spacing: 2) {
                    if let monto = decision.monto {
                        Text(Formato.pesos(monto)).v4(.cifraS).foregroundStyle(c.tx)
                    }
                    if !hace.isEmpty {
                        Text(hace)
                            .font(V4Rol.meta.font)
                            .foregroundStyle(AdminDecisiones.yaEsViejo(decision.desde, ahora: ahora) ? c.warn : c.tx3)
                    }
                }
                .lineLimit(1)
                .fixedSize(horizontal: true, vertical: false)
            }
        }
        .padding(.horizontal, V4Espacio.s4)
        .padding(.vertical, V4Espacio.s3)
        .frame(minHeight: 72)
        .contentShape(Rectangle())
    }
}

// MARK: Por devolver

/// «Por devolver»: una cifra por moneda y desde cuándo espera el cobro más viejo.
private struct V4AdminPorDevolver: View {
    @Environment(\.piel) private var piel
    let datos: AdminPorDevolver
    let alVer: () -> Void

    var body: some View {
        let c: V4Colores = piel.v4
        let ahora: Date = Date()
        Button {
            Haptica.toque(.light)
            alVer()
        } label: {
            V4Tarjeta {
                HStack(spacing: V4Espacio.s3) {
                    V4IconoModulo("reembolsos", lado: 48)
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Por devolver").font(V4Rol.fuerte.font).foregroundStyle(c.tx)
                        ForEach(datos.montos, id: \.moneda) { (m: AdminMontoPorMoneda) in
                            Text(m.cifra)
                                .v4(.cifraM)
                                .foregroundStyle(c.bad)
                                .lineLimit(1)
                                .minimumScaleFactor(0.6)
                        }
                        Text(datos.detalle(ahora: ahora))
                            .font(V4Rol.etiqueta.font)
                            .foregroundStyle(AdminDecisiones.yaEsViejo(datos.desde, ahora: ahora) ? c.warn : c.tx2)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .combine)
        .accessibilityHint("Abre las ventas por devolver")
    }
}

// MARK: Ventas de hoy

struct V4AdminVentasDeHoy: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    let datos: AdminHoyDatos
    let alVer: () -> Void

    @State private var horaElegida: Int?

    private var sinVentas: Bool { datos.hoy.monto <= 0 && datos.hoy.ordenes == 0 }

    private var delta: AdminDeltaHoy? {
        AdminHoyCalculo.delta(hoy: datos.hoy.monto, ayerHastaAhora: datos.ayer.montoHastaAhora, ordenesHoy: datos.hoy.ordenes)
    }

    var body: some View {
        V4Tarjeta(relleno: V4Espacio.s5, radio: V4Radio.xl) {
            VStack(alignment: .leading, spacing: V4Espacio.s4) {
                Button(action: tocar) {
                    HStack(alignment: .center, spacing: V4Espacio.s3) {
                        arriba
                        if sinVentas { V4IconoModulo("reportes", lado: 56) }
                    }
                    .contentShape(Rectangle())
                }
                    .buttonStyle(.plain)
                    .accessibilityElement(children: .combine)
                    .accessibilityHint("Abre las ventas de hoy")
                if !sinVentas {
                    grafica
                    pie
                    Button(action: tocar) { cifras }
                        .buttonStyle(.plain)
                        .accessibilityElement(children: .combine)
                        .accessibilityHint("Abre las ventas de hoy")
                }
            }
        }
    }

    private func tocar() {
        Haptica.toque(.light)
        alVer()
    }

    private var arriba: some View {
        let c: V4Colores = piel.v4
        return VStack(alignment: .leading, spacing: V4Espacio.s1) {
            ViewThatFits(in: .horizontal) {
                HStack(spacing: V4Espacio.s2) {
                    rotulo
                    Spacer(minLength: V4Espacio.s2)
                    cambio
                }
                VStack(alignment: .leading, spacing: V4Espacio.s2) {
                    rotulo
                    cambio
                }
            }
            .frame(minHeight: 28)
            Text(Formato.pesos(datos.hoy.monto))
                .v4(cifraDeHoy)
                .foregroundStyle(c.tx)
                .lineLimit(1)
                .minimumScaleFactor(0.5)
            if sinVentas {
                // Una frase en lugar de tres ceros y una curva vacía.
                Text(datos.ayer.montoHastaAhora > 0
                    ? "Ayer a esta hora iban \(Formato.pesos(datos.ayer.montoHastaAhora))" : "Aún no hay ventas hoy")
                    .font(V4Rol.cuerpo.font)
                    .foregroundStyle(c.tx2)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .contentShape(Rectangle())
    }

    private var rotulo: some View {
        Text("Ventas de hoy").font(V4Rol.etiqueta.font).foregroundStyle(piel.v4.tx2)
    }

    @ViewBuilder private var cambio: some View {
        if !sinVentas, let delta {
            V4AdminVariacion(sentido: delta.sentido, texto: delta.texto, comparacion: delta.sentido == .igual ? nil : "vs ayer")
        }
    }

    // MARK: Curva

    private var grafica: some View {
        let c: V4Colores = piel.v4
        let hoy: [AdminPuntoAcumulado] = AdminHoyCalculo.puntosHoy(datos)
        let ayer: [AdminPuntoAcumulado] = AdminHoyCalculo.puntosAyer(datos)
        let relleno: LinearGradient = LinearGradient(
            colors: [V4Oro.c300.opacity(c.oscuro ? 0.40 : 0.55), V4Oro.c300.opacity(0)], startPoint: .top, endPoint: .bottom)
        return Chart {
            ForEach(ayer) { (p: AdminPuntoAcumulado) in
                LineMark(x: .value("Hora", p.hora), y: .value("Ayer", p.valor), series: .value("Día", "Ayer"))
                    .foregroundStyle(c.tx3)
                    .lineStyle(StrokeStyle(lineWidth: 1.5, lineCap: .round, dash: [3, 4]))
            }
            ForEach(hoy) { (p: AdminPuntoAcumulado) in
                AreaMark(x: .value("Hora", p.hora), yStart: .value("Base", 0.0), yEnd: .value("Hoy", p.valor))
                    .foregroundStyle(relleno)
                LineMark(x: .value("Hora", p.hora), y: .value("Hoy", p.valor), series: .value("Día", "Hoy"))
                    .foregroundStyle(V4Oro.c200)
                    .lineStyle(StrokeStyle(lineWidth: 3, lineCap: .round, lineJoin: .round))
            }
            if let ultimo = hoy.last {
                PointMark(x: .value("Hora", ultimo.hora), y: .value("Hoy", ultimo.valor))
                    .symbolSize(300)
                    .foregroundStyle(V4Oro.c500.opacity(0.28))
                PointMark(x: .value("Hora", ultimo.hora), y: .value("Hoy", ultimo.valor))
                    .symbolSize(80)
                    .foregroundStyle(V4Oro.c500)
            }
            if let elegida = horaElegida {
                RuleMark(x: .value("Hora", elegida))
                    .lineStyle(StrokeStyle(lineWidth: 1))
                    .foregroundStyle(c.tx3.opacity(0.7))
            }
        }
        .chartXScale(domain: 0...24)
        .chartYAxis(.hidden)
        .chartXAxis {
            AxisMarks(values: [0, 6, 12, 18, 24]) { (valor: AxisValue) in
                AxisValueLabel {
                    Text(valor.as(Int.self).map { (h: Int) -> String in V4AdminLogica.horaDelEje(h) } ?? "")
                        .font(V4Rol.meta.font)
                        .foregroundStyle(c.tx3)
                }
            }
        }
        .chartXSelection(value: $horaElegida)
        .frame(height: 156)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Ventas acumuladas de hoy contra ayer")
        .accessibilityValue(
            "A las \(AdminHoyCalculo.horaTexto(datos.horaActual)) llevas \(AdminHoyCalculo.pesos(datos.hoy.monto)); "
                + "ayer a esa hora llevaba \(AdminHoyCalculo.pesos(datos.ayer.montoHastaAhora)).")
    }

    private var pie: some View {
        let c: V4Colores = piel.v4
        return HStack(spacing: V4Espacio.s4) {
            if let elegida = horaElegida {
                Text(AdminHoyV2Vista.lecturaDeLaHora(
                    elegida, hoy: AdminHoyCalculo.puntosHoy(datos), ayer: AdminHoyCalculo.puntosAyer(datos)))
                    .font(V4Rol.meta.font)
                    .foregroundStyle(c.tx)
                    .lineLimit(2)
            } else {
                leyenda(color: V4Oro.c200, texto: "Hoy", ancho: 16, grosor: 3)
                leyenda(color: c.tx3, texto: "Ayer", ancho: 12, grosor: 2)
            }
            Spacer(minLength: 0)
        }
    }

    private func leyenda(color: Color, texto: String, ancho: CGFloat, grosor: CGFloat) -> some View {
        HStack(spacing: V4Espacio.s2) {
            Capsule().fill(color).frame(width: ancho, height: grosor)
            Text(texto).font(V4Rol.meta.font).foregroundStyle(piel.v4.tx2)
        }
        .accessibilityElement(children: .combine)
    }

    // MARK: Tres cifras

    private var tres: [(etiqueta: String, icono: String, valor: String)] {
        [
            ("boletos", "boletos", Formato.entero(datos.hoy.boletos)),
            ("ventas", "ordenes", Formato.entero(datos.hoy.ordenes)),
            ("por venta", "tarjeta", datos.hoy.ordenes > 0 ? Formato.pesos(datos.hoy.ticketPromedio) : "–"),
        ]
    }

    @ViewBuilder private var cifras: some View {
        let c: V4Colores = piel.v4
        if Adaptable.esLetraGrande(tamanoLetra) {
            // Con letra grande van una debajo de otra para que ninguna se corte.
            VStack(spacing: V4Espacio.s2) {
                ForEach(tres, id: \.etiqueta) { (d: (etiqueta: String, icono: String, valor: String)) in
                    HStack {
                        Text(d.etiqueta).font(V4Rol.etiqueta.font).foregroundStyle(c.tx2)
                        Spacer(minLength: V4Espacio.s2)
                        Text(d.valor).v4(.cifraS).foregroundStyle(c.tx).lineLimit(1).minimumScaleFactor(0.7)
                    }
                }
            }
            .contentShape(Rectangle())
        } else {
            HStack(alignment: .top, spacing: 0) {
                ForEach(Array(tres.enumerated()), id: \.offset) { (item: (offset: Int, element: (etiqueta: String, icono: String, valor: String))) in
                    if item.offset > 0 { Rectangle().fill(c.line).frame(width: 1) }
                    VStack(alignment: .leading, spacing: 2) {
                        V4IconoModulo(item.element.icono, lado: 28)
                            .padding(.bottom, V4Espacio.s1)
                        Text(item.element.etiqueta).font(V4Rol.meta.font).foregroundStyle(c.tx3).lineLimit(1)
                        Text(item.element.valor).v4(.cifraM).foregroundStyle(c.tx).lineLimit(1).minimumScaleFactor(0.6)
                    }
                    .padding(.leading, item.offset > 0 ? 14 : 0)
                    .padding(.trailing, 6)
                    .frame(maxWidth: .infinity, minHeight: V4Espacio.toqueMinimo, alignment: .leading)
                }
            }
            .fixedSize(horizontal: false, vertical: true)
            .contentShape(Rectangle())
        }
    }
}

// MARK: Cuentas por pagar

/// Lo que se debe a promotores en las cuentas de los últimos 30 días; la barra reparte el total entre las cuentas.
private struct V4AdminPorPagar: View {
    @Environment(\.piel) private var piel
    let pagos: [NegPagoLiquidacion]
    let alVer: () -> Void

    private var total: Double { pagos.reduce(0) { (s: Double, p: NegPagoLiquidacion) -> Double in s + p.neto } }

    private var partes: [Double] {
        Array(pagos.map { (p: NegPagoLiquidacion) -> Double in p.neto }
            .filter { (n: Double) -> Bool in n > 0 }
            .sorted(by: >)
            .prefix(8))
    }

    private var cuantas: String {
        switch pagos.count {
        case 0: return "Ninguna cuenta pendiente"
        case 1: return "1 cuenta pendiente"
        default: return "\(pagos.count) cuentas pendientes"
        }
    }

    var body: some View {
        let c: V4Colores = piel.v4
        Button {
            Haptica.toque(.light)
            alVer()
        } label: {
            V4Tarjeta(relleno: V4Espacio.s5, radio: V4Radio.xl) {
                VStack(alignment: .leading, spacing: V4Espacio.s3) {
                    VStack(alignment: .leading, spacing: V4Espacio.s1) {
                        Text("Por pagar a promotores, últimos 30 días")
                            .font(V4Rol.etiqueta.font)
                            .foregroundStyle(c.tx2)
                            .multilineTextAlignment(.leading)
                        Text(Formato.pesos(total))
                            .v4(cifraDeHoy)
                            .foregroundStyle(c.tx)
                            .lineLimit(1)
                            .minimumScaleFactor(0.5)
                    }
                    if !partes.isEmpty { tira }
                    Text(cuantas).font(V4Rol.etiqueta.font).foregroundStyle(c.tx2)
                }
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(V4EstiloPulsado(hundimiento: 0.985))
        .accessibilityElement(children: .combine)
        .accessibilityHint("Abre las cuentas")
    }

    private var tira: some View {
        let tonos: [Color] = [V4Oro.c300, V4Oro.c400, V4Oro.c500, V4Oro.c600]
        let lista: [Double] = partes
        let suma: Double = max(lista.reduce(0, +), 0.01)
        return GeometryReader { (geo: GeometryProxy) in
            let libre: CGFloat = max(0, geo.size.width - CGFloat(lista.count - 1) * 3)
            HStack(spacing: 3) {
                ForEach(Array(lista.enumerated()), id: \.offset) { (item: (offset: Int, element: Double)) in
                    Rectangle()
                        .fill(tonos[min(item.offset, tonos.count - 1)])
                        .frame(width: libre * CGFloat(item.element / suma))
                }
            }
        }
        .frame(height: 14)
        .clipShape(Capsule())
        .accessibilityHidden(true)
    }
}

// MARK: Eventos

enum V4AdminCuando {
    /// «Hoy, 21:00», «Mañana, 20:30» o «sáb 27 feb · 21:00», en la hora del recinto.
    static func texto(_ inicia: String?, zonaId: String, ahora: Date = Date()) -> String {
        let fecha: String = V4AdminCuando.fecha(inicia, zonaId: zonaId)
        let dias: Int? = Formato.diasDeCalendarioHasta(inicia, ahora: ahora, zona: Formato.zonaDelEvento(zonaId))
        guard let dias, dias == 0 || dias == 1 else { return fecha }
        let partes: [String] = fecha.components(separatedBy: " · ")
        guard partes.count > 1 else { return fecha }
        return (dias == 0 ? "Hoy, " : "Mañana, ") + partes.dropFirst().joined(separator: " · ")
    }

    /// «sáb 27 feb · 21:00», con «hora de Cancún» detrás si el reloj del recinto no es el de la Ciudad de México.
    private static func fecha(_ inicia: String?, zonaId: String) -> String {
        guard let instante = Formato.fecha(inicia) else { return "Fecha por confirmar" }
        let z: TimeZone = Formato.zonaDelEvento(zonaId)
        let dia = DateFormatter()
        dia.locale = Locale(identifier: "es_MX")
        dia.timeZone = z
        dia.dateFormat = "EEE d MMM"
        let hora = DateFormatter()
        hora.locale = Locale(identifier: "en_US_POSIX")
        hora.timeZone = z
        hora.dateFormat = "HH:mm"
        let texto: String = dia.string(from: instante).replacingOccurrences(of: ".", with: "")
        let base: String = "\(texto) · \(hora.string(from: instante))"
        guard let nota = AdminEvFecha.notaDeZona(zonaId, en: instante) else { return base }
        return "\(base) · \(nota)"
    }
}

/// Lo vendido y, con una raya, dónde debería ir por la fecha.
private struct V4AdminBarraConRaya: View {
    let avance: Double
    var esperado: Double? = nil
    let color: Color
    let pista: Color
    let raya: Color

    var body: some View {
        GeometryReader { (geo: GeometryProxy) in
            ZStack(alignment: .leading) {
                Capsule(style: .continuous).fill(pista).frame(height: 8)
                if avance > 0 {
                    Capsule(style: .continuous)
                        .fill(color)
                        .frame(width: max(8, geo.size.width * CGFloat(V4AdminLogica.fraccion(avance))), height: 8)
                }
                if let esperado, esperado > 0 {
                    Capsule(style: .continuous)
                        .fill(raya)
                        .frame(width: 3, height: 16)
                        .offset(x: (geo.size.width - 3) * CGFloat(V4AdminLogica.fraccion(esperado)))
                }
            }
            .frame(maxHeight: .infinity)
        }
        .frame(height: 16)
        .accessibilityHidden(true)
    }
}

/// La función que sigue, con su foto grande: el texto va abajo, sobre el velo, y la cara del artista queda libre.
private struct V4AdminFuncionConFoto: View {
    @Environment(\.piel) private var piel
    @Environment(\.displayScale) private var escala
    let ficha: AdminEventoFicha
    let alAbrir: ((AdminEventoFicha) -> Void)?

    var body: some View {
        if let alAbrir {
            Button {
                Haptica.toque(.light)
                alAbrir(ficha)
            } label: {
                tarjeta
            }
            .buttonStyle(V4EstiloPulsado(hundimiento: 0.985))
            .accessibilityElement(children: .combine)
            .accessibilityHint("Abre el evento")
        } else {
            tarjeta.accessibilityElement(children: .combine)
        }
    }

    /// El recorte ancho si existe; si no, el cartel.
    private var variante: String {
        guard let arte = ficha.artwork else { return "card" }
        return ["card", "phone", "poster"].first(where: { (v: String) -> Bool in arte.archivo(v) != nil }) ?? "card"
    }

    private var tarjeta: some View {
        let forma: RoundedRectangle = RoundedRectangle(cornerRadius: V4Radio.xl, style: .continuous)
        return VStack(alignment: .leading, spacing: 0) {
            Text(V4AdminCuando.texto(ficha.inicia, zonaId: ficha.zonaHoraria))
                .font(Font.custom(V4Fuente.semibold, size: 14, relativeTo: .subheadline))
                .foregroundStyle(Color.white)
                .padding(.horizontal, V4Espacio.s3)
                .padding(.vertical, 7)
                .background(Capsule(style: .continuous).fill(Color.black.opacity(0.66)))
            Spacer(minLength: 96)
            datos
        }
        .padding(V4Espacio.s5)
        .frame(maxWidth: .infinity, minHeight: 300, alignment: .leading)
        .background {
            ZStack {
                V4Negro.marca
                V4Arte(
                    V4AdminLogica.fuenteDeArte(
                        arte: ficha.artwork, imagen: ficha.imagen, variante: variante, ancho: 400, escala: escala),
                    glifo: V4Modulo.glifoDelEvento(icono: ficha.artwork?.icono, categoria: nil))
                    .environment(\.v4Tinte, V4Tinte(matiz: ficha.artwork?.matiz, oscuro: true))
                LinearGradient(
                    stops: [
                        Gradient.Stop(color: Color.clear, location: 0.35),
                        Gradient.Stop(color: Color.black.opacity(0.72), location: 0.68),
                        Gradient.Stop(color: Color.black.opacity(0.92), location: 1),
                    ],
                    startPoint: .top, endPoint: .bottom)
            }
        }
        .clipShape(forma)
        .contentShape(forma)
        .background { forma.fill(V4Negro.marca).v4Sombra(1, radio: V4Radio.xl, piel.v4) }
    }

    private var datos: some View {
        let claro: Color = Color.white.opacity(0.82)
        return VStack(alignment: .leading, spacing: V4Espacio.s1) {
            Text(ficha.titulo)
                .v4(.titulo)
                .foregroundStyle(Color.white)
                .lineLimit(3)
                .minimumScaleFactor(0.7)
            let lugar: [String] = AdminLineaDeDatosLogica.limpiar([ficha.recinto ?? "", ficha.ciudad ?? ""])
            if !lugar.isEmpty {
                V4Renglones(lugar).font(V4Rol.etiqueta.font).foregroundStyle(claro).lineLimit(2)
            }
            if let vendidos = ficha.vendidos, let capacidad = ficha.capacidad, capacidad > 0 {
                HStack(alignment: .firstTextBaseline, spacing: V4Espacio.s1) {
                    Text(Formato.entero(vendidos)).v4(.cifraM).foregroundStyle(Color.white)
                    Text("de \(Formato.entero(capacidad)) vendidos").font(V4Rol.etiqueta.font).foregroundStyle(claro)
                }
                .padding(.top, V4Espacio.s2)
                V4AdminBarraConRaya(
                    avance: ficha.fraccionReal ?? 0, color: V4Oro.c300, pista: Color.white.opacity(0.22), raya: Color.white)
            }
        }
        .multilineTextAlignment(.leading)
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

private struct V4AdminFilaDeEvento: View {
    @Environment(\.piel) private var piel
    @Environment(\.displayScale) private var escala
    let ficha: AdminEventoFicha
    let alAbrir: ((AdminEventoFicha) -> Void)?

    var body: some View {
        if let alAbrir {
            Button {
                Haptica.toque(.light)
                alAbrir(ficha)
            } label: {
                contenido
            }
            .buttonStyle(V4EstiloPulsado(hundimiento: 0.985))
            .accessibilityElement(children: .combine)
            .accessibilityHint("Abre el evento")
        } else {
            contenido.accessibilityElement(children: .combine)
        }
    }

    private func color(_ tono: V4TonoChip) -> Color {
        let c: V4Colores = piel.v4
        switch tono {
        case .ok: return c.ok
        case .aviso: return c.warn
        case .malo: return c.bad
        case .info: return c.info
        default: return V4Degradado.acento("eventos", oscuro: c.oscuro)
        }
    }

    private var contenido: some View {
        let c: V4Colores = piel.v4
        let etiqueta: AdminEtiquetaEvento? = AdminEtiquetaDeEvento.para(ficha: ficha)
        let tono: V4TonoChip = etiqueta.map { (e: AdminEtiquetaEvento) -> V4TonoChip in V4AdminListaEventos.tonoDeEstado(e) } ?? .neutro
        return V4FilaAdaptable(espacio: 14) {
            V4Arte(
                V4AdminLogica.fuenteDeArte(arte: ficha.artwork, imagen: ficha.imagen, variante: "poster", ancho: 66, escala: escala),
                glifo: V4Modulo.glifoDelEvento(icono: ficha.artwork?.icono, categoria: nil))
                .environment(\.v4Tinte, V4Tinte(matiz: ficha.artwork?.matiz, oscuro: c.oscuro))
                .frame(width: 66, height: 78)
                .clipShape(RoundedRectangle(cornerRadius: V4Radio.md, style: .continuous))
            VStack(alignment: .leading, spacing: 3) {
                V4FilaAdaptable(alineacion: .firstTextBaseline, espacio: 10) {
                    V4TextoEntero(ficha.titulo) { (t: Text) in
                        t.font(V4Rol.fuerte.font)
                            .foregroundStyle(c.tx)
                            .v4Lineas(2)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    if let vendidos = ficha.vendidos, let capacidad = ficha.capacidad, capacidad > 0 {
                        Text("\(Formato.pct(parte: vendidos, total: capacidad)) %")
                            .v4(.cifraS)
                            .foregroundStyle(c.tx)
                            .lineLimit(1)
                            .fixedSize()
                    }
                }
                Text(V4AdminCuando.texto(ficha.inicia, zonaId: ficha.zonaHoraria))
                    .font(V4Rol.meta.font)
                    .foregroundStyle(c.tx2)
                    .lineLimit(2)
                if let etiqueta {
                    V4AdminChipConPunto(texto: etiqueta.texto, tono: tono).padding(.top, 2)
                }
                if (ficha.capacidad ?? 0) > 0, ficha.vendidos != nil {
                    V4AdminBarraConRaya(
                        avance: ficha.fraccionReal ?? 0, esperado: ficha.ritmoEsperado, color: color(tono), pista: c.bg2, raya: c.tx)
                        .padding(.top, 2)
                }
            }
            .multilineTextAlignment(.leading)
        }
        .padding(V4Espacio.s4)
        .contentShape(Rectangle())
    }
}
