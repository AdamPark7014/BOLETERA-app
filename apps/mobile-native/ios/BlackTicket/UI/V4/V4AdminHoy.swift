import Charts
import SwiftUI

// «Hoy» del admin en el sistema v4 (maqueta `07-admin`): la marca con la lupa y la campana, «Hola, Ana», el periodo, la tarjeta de lo
// vendido contra ayer con su línea y las tres cifras, y «Por atender» con un ícono de color por renglón. Mismos modelos, mismas rutas y
// mismos permisos que `AdminHoyV2View` (que se conserva): solo cambia cómo se ve. Debajo de lo que dibuja la maqueta van, con las mismas
// piezas, lo que la pantalla ya traía: alertas, canales y eventos en riesgo.

@MainActor
struct V4AdminHoyView: View {
    let modelo: AdminHoyModelo
    /// Cambia a la pestaña de eventos.
    let alVerEventos: () -> Void
    /// Abre la pestaña de órdenes ya filtrada: cada cifra lleva a su lista.
    let alVerOrdenes: (AdminOrdenesConsulta) -> Void
    /// Abre la pestaña de órdenes con el buscador listo para escribir.
    let alBuscar: () -> Void
    /// Los eventos de la lista de Eventos: de ahí salen el cartel y el arte de «Eventos en riesgo» (el ritmo no los trae).
    var catalogo: [AdminEvento] = []
    /// El rol lee las órdenes (Mercadotecnia y Auditoría no): sin eso no hay lupa que abra una pantalla que daría 403.
    var puedeBuscarOrdenes = true
    /// Lo que mide el contenido en iPad (ventana menos riel) y el alto de la ventana: con 0 se supone teléfono (una columna).
    var anchoUtil: CGFloat = 0
    var alto: CGFloat = 0

    @Environment(\.api) private var api
    @Environment(\.piel) private var piel
    @Environment(\.scenePhase) private var escena
    @Environment(SessionStore.self) private var sesion
    @State private var vivo: AdminHoyV2Modelo = AdminHoyV2Modelo()
    @State private var fichaAbierta: AdminEventoFicha?
    @State private var alertasAbiertas: Bool = false

    /// Una columna (teléfono), columna ancha con bloques de dos en dos (iPad de pie) o dos columnas (iPad acostado).
    private var modo: AdminTabletaV4.Modo {
        AdminTabletaV4.modo(anchoUtil: anchoUtil, alto: alto)
    }

    var body: some View {
        NavigationStack {
            V4AdminPagina(anchoMaximo: AdminTabletaV4.anchoDeColumna(modo: modo)) {
                if modo == .telefono {
                    VStack(alignment: .leading, spacing: V4Espacio.s5) {
                        cabecera
                        saludo
                        selectorPeriodo
                    }
                    contenido
                } else {
                    cabeceraTableta
                    contenidoTableta
                }
            }
            .refreshable { await recargar() }
            .toolbar(.hidden, for: .navigationBar)
            .task(id: AdminCicloID(activa: escena == .active, periodo: modelo.periodo)) {
                guard escena == .active else { return }
                await modelo.mantener(api: api)
            }
            .task(id: escena == .active) {
                guard escena == .active else { return }
                await vivo.mantener(api: api)
            }
            .fullScreenCover(item: $fichaAbierta) { (ficha: AdminEventoFicha) in
                V4AdminEventoDetalleView(ficha: ficha, alVerOrdenes: alVerOrdenes)
                    .pielV2()
            }
            .sheet(isPresented: $alertasAbiertas) {
                AdminAlertasHoja(alertas: vivo.alertas.valor?.alertas ?? [], alVerOrdenes: alVerOrdenes)
            }
        }
    }

    private func recargar() async {
        async let uno: Void = modelo.cargarTodo(api: api)
        async let dos: Void = vivo.cargar(api: api)
        await uno
        await dos
    }

    // MARK: Cabecera y saludo

    private var nombrePila: String? {
        guard let completo = sesion.usuario?.firstName else { return nil }
        guard let primera = completo.split(separator: " ").first else { return nil }
        return String(primera)
    }

    /// «Black Ticket · sábado 20 de febrero»: la organización y el día (el día solo si no hay organización).
    private var piezasDelSubtitulo: [String] {
        let dia: String = AdminComparacion.conMayuscula(Formato.fechaLargaMx(Date()))
        if let organizacion = sesion.usuario?.organizationName, !organizacion.isEmpty {
            return [organizacion, dia]
        }
        return [dia]
    }

    private var alertasPendientes: [AdminAlerta] {
        vivo.alertas.valor?.alertas ?? []
    }

    private var cabecera: some View {
        HStack(spacing: V4Espacio.s3) {
            LogoMarca(lado: 44)
                .shadow(color: Color.black.opacity(0.18), radius: 6, x: 0, y: 4)
            Spacer(minLength: 0)
            botonesDeCabecera
        }
    }

    /// La lupa y la campana con su punto de alerta.
    private var botonesDeCabecera: some View {
        let cantidad: Int = alertasPendientes.count
        return HStack(spacing: V4Espacio.s3) {
            if puedeBuscarOrdenes {
                V4BotonRedondo(glifo: "magnifying-glass", etiqueta: "Buscar una orden", lado: V4Espacio.toque, accion: alBuscar)
            }
            V4BotonRedondo(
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
    }

    /// iPad: el saludo a la izquierda y, a la derecha, el periodo con la lupa y la campana en el mismo renglón (el logo ya va en el riel).
    private var cabeceraTableta: some View {
        ViewThatFits(in: .horizontal) {
            HStack(alignment: .center, spacing: V4Espacio.s4) {
                saludo
                Spacer(minLength: V4Espacio.s3)
                selectorPeriodo.frame(width: 330)
                botonesDeCabecera
            }
            VStack(alignment: .leading, spacing: V4Espacio.s3) {
                HStack(alignment: .center, spacing: V4Espacio.s3) {
                    saludo
                    Spacer(minLength: V4Espacio.s3)
                    botonesDeCabecera
                }
                selectorPeriodo
            }
        }
    }

    private var colorDeLaCampana: Color {
        let c: V4Colores = piel.v4
        switch AdminHoyCalculo.peorSeveridad(alertasPendientes) {
        case .critica?: return c.bad
        case .advertencia?: return c.warn
        default: return c.info
        }
    }

    private var saludo: some View {
        let c: V4Colores = piel.v4
        return VStack(alignment: .leading, spacing: V4Espacio.s1) {
            Text(nombrePila.map { (n: String) -> String in "Hola, \(n)" } ?? "Hoy")
                .v4(.titulo)
                .foregroundStyle(c.tx)
                .lineLimit(1)
                .minimumScaleFactor(0.7)
                .accessibilityAddTraits(.isHeader)
            AdminLineaDeDatos(piezas: piezasDelSubtitulo, fuente: V4Rol.cuerpo.font, color: c.tx3)
        }
    }

    private var selectorPeriodo: some View {
        let periodos: [AdminPeriodo] = AdminPeriodo.allCases
        let seleccion: Binding<Int> = Binding<Int>(
            get: { periodos.firstIndex(of: modelo.periodo) ?? 0 },
            set: { (nuevo: Int) in
                if periodos.indices.contains(nuevo) { modelo.periodo = periodos[nuevo] }
            })
        return V4Segmentado(
            opciones: periodos.map { (p: AdminPeriodo) -> String in p.titulo }, seleccion: seleccion)
    }

    // MARK: Contenido

    @ViewBuilder private var contenido: some View {
        VStack(alignment: .leading, spacing: V4Espacio.seccion) {
            if modelo.periodo == .hoy {
                contenidoHoy
            } else {
                contenidoPeriodo
            }
            bloquesComunes
        }
    }

    private var consultaDelPeriodo: AdminOrdenesConsulta {
        AdminHoyV2Vista.consultaVendidas(periodo: modelo.periodo)
    }

    @ViewBuilder private var contenidoHoy: some View {
        heroHoy
        bloqueAlertas
    }

    @ViewBuilder private var contenidoPeriodo: some View {
        heroPeriodo
        bloqueAlertas
    }

    @ViewBuilder private var heroHoy: some View {
        V4AdminCarga(
            pantalla: vivo.hoy,
            textoCargando: "Cargando ventas…",
            reintentar: { Task { await vivo.cargar(api: api) } }
        ) { (datos: AdminHoyDatos) in
            V4AdminHeroHoy(
                datos: datos, actualizadoEn: vivo.actualizadoEn,
                kpis: AdminHoyV2Vista.kpis(periodo: .hoy, datos: datos, resumen: modelo.resumen.valor),
                alVerOrdenes: alVerOrdenes)
        }
    }

    @ViewBuilder private var heroPeriodo: some View {
        V4AdminCarga(
            pantalla: modelo.resumen,
            textoCargando: "Cargando ventas…",
            reintentar: { Task { await modelo.cargarTodo(api: api) } }
        ) { (resumen: AdminResumen) in
            V4AdminHeroPeriodo(
                resumen: resumen, periodo: modelo.periodo,
                kpis: AdminHoyV2Vista.kpis(periodo: modelo.periodo, datos: vivo.hoy.valor, resumen: resumen),
                alVerOrdenes: alVerOrdenes)
        }
    }

    @ViewBuilder private var bloqueAlertas: some View {
        if !alertasPendientes.isEmpty {
            V4AdminAlertasTarjeta(alertas: alertasPendientes) { alertasAbiertas = true }
        }
    }

    // MARK: iPad

    /// Las órdenes del periodo elegido: van al centro de la dona de canales (las mismas cifras que el héroe).
    private var ordenesDelPeriodo: Int? {
        if modelo.periodo == .hoy { return vivo.hoy.valor?.hoy.ordenes }
        return modelo.resumen.valor?.ordenes.enteroValor
    }

    @ViewBuilder private var bloquePorAtender: some View {
        if let datos = vivo.hoy.valor {
            V4AdminPorAtender(pendientes: datos.pendientes, hayAlertas: !alertasPendientes.isEmpty, alVerOrdenes: alVerOrdenes)
        }
    }

    @ViewBuilder private var bloqueCanales: some View {
        let canales: [AdminCanalIngreso] = AdminHoyV2Vista.canales(
            periodo: modelo.periodo, datos: vivo.hoy.valor, resumen: modelo.resumen.valor)
        if !canales.isEmpty {
            V4AdminCanales(
                canales: canales, periodo: modelo.periodo, alVerOrdenes: alVerOrdenes, dona: true, ordenes: ordenesDelPeriodo,
                detalle: modelo.periodo.tituloVendido)
        }
    }

    @ViewBuilder private var bloqueRiesgo: some View {
        if let eventos = modelo.ritmo.valor {
            V4AdminEventosEnRiesgo(
                eventos: eventos, catalogo: catalogo,
                alAbrir: { (evento: AdminRitmoEvento) in
                    let completo: AdminEvento? = catalogo.first(where: { (e: AdminEvento) -> Bool in e.id == evento.id })
                    fichaAbierta = AdminEventoFicha.combinar(evento: completo, ritmo: evento)
                },
                alVerEventos: alVerEventos,
                enDosColumnas: true)
        }
    }

    /// iPad acostado: a la izquierda lo vendido y los eventos en riesgo; a la derecha lo que espera una persona, las alertas y los
    /// canales. iPad de pie: lo vendido a todo lo ancho y, debajo, los bloques de dos en dos.
    @ViewBuilder private var contenidoTableta: some View {
        if modo == .horizontal {
            HStack(alignment: .top, spacing: V4Espacio.s6) {
                VStack(alignment: .leading, spacing: V4Espacio.seccion) {
                    heroDelPeriodo
                    bloqueRiesgo
                }
                .frame(maxWidth: .infinity, alignment: .topLeading)
                VStack(alignment: .leading, spacing: V4Espacio.seccion) {
                    bloquePorAtender
                    bloqueAlertas
                    bloqueCanales
                }
                .frame(width: AdminTabletaV4.anchoColumnaDerechaHoy(anchoUtil: anchoUtil), alignment: .topLeading)
            }
        } else {
            VStack(alignment: .leading, spacing: V4Espacio.seccion) {
                heroDelPeriodo
                HStack(alignment: .top, spacing: V4Espacio.s5) {
                    bloquePorAtender
                        .frame(maxWidth: .infinity, alignment: .topLeading)
                    bloqueCanales
                        .frame(maxWidth: .infinity, alignment: .topLeading)
                }
                bloqueAlertas
                bloqueRiesgo
            }
        }
    }

    @ViewBuilder private var heroDelPeriodo: some View {
        if modelo.periodo == .hoy {
            heroHoy
        } else {
            heroPeriodo
        }
    }

    /// Por atender, canales y eventos en riesgo: salen debajo en los tres periodos, solo cuando ya llegaron. «Por atender» viene del
    /// tablero de hoy (`vivo`), igual en 7 y 30 días: lo pendiente no depende del periodo.
    @ViewBuilder private var bloquesComunes: some View {
        if let datos = vivo.hoy.valor {
            V4AdminPorAtender(pendientes: datos.pendientes, hayAlertas: !alertasPendientes.isEmpty, alVerOrdenes: alVerOrdenes)
        }
        let canales: [AdminCanalIngreso] = AdminHoyV2Vista.canales(
            periodo: modelo.periodo, datos: vivo.hoy.valor, resumen: modelo.resumen.valor)
        if !canales.isEmpty {
            V4AdminCanales(
                canales: canales, periodo: modelo.periodo, alVerOrdenes: alVerOrdenes, detalle: modelo.periodo.tituloVendido)
        }
        if let eventos = modelo.ritmo.valor {
            V4AdminEventosEnRiesgo(
                eventos: eventos, catalogo: catalogo,
                alAbrir: { (evento: AdminRitmoEvento) in
                    let completo: AdminEvento? = catalogo.first(where: { (e: AdminEvento) -> Bool in e.id == evento.id })
                    fichaAbierta = AdminEventoFicha.combinar(evento: completo, ritmo: evento)
                },
                alVerEventos: alVerEventos)
        }
    }
}

// MARK: Las tres cifras

/// Boletos, Órdenes y Ticket promedio en un renglón, separadas por un filete (con letra de accesibilidad, una debajo de otra). Cada una
/// abre su lista de órdenes ya filtrada.
struct V4AdminTrio: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    let datos: [AdminKpiV2Dato]
    let alVerOrdenes: (AdminOrdenesConsulta) -> Void

    /// El orden de la maqueta; si el tablero no manda alguna, simplemente no sale.
    private var cifras: [AdminKpiV2Dato] {
        return ["boletos", "ordenes", "ticket"].compactMap { (clave: String) -> AdminKpiV2Dato? in
            datos.first(where: { (d: AdminKpiV2Dato) -> Bool in d.id == clave })
        }
    }

    var body: some View {
        let c: V4Colores = piel.v4
        let lista: [AdminKpiV2Dato] = cifras
        if tamanoLetra.isAccessibilitySize {
            VStack(alignment: .leading, spacing: V4Espacio.s2) {
                ForEach(lista) { (kpi: AdminKpiV2Dato) in
                    celda(kpi)
                }
            }
        } else {
            HStack(alignment: .top, spacing: 0) {
                ForEach(Array(lista.enumerated()), id: \.element.id) { (item: (offset: Int, element: AdminKpiV2Dato)) in
                    if item.offset > 0 {
                        Rectangle().fill(c.line).frame(width: 1).padding(.vertical, V4Espacio.s1)
                    }
                    celda(item.element)
                        .padding(.leading, item.offset > 0 ? V4Espacio.s3 : 0)
                }
            }
            .fixedSize(horizontal: false, vertical: true)
        }
    }

    private func celda(_ kpi: AdminKpiV2Dato) -> some View {
        let c: V4Colores = piel.v4
        return Button {
            alVerOrdenes(kpi.consulta)
        } label: {
            VStack(alignment: .leading, spacing: 2) {
                Text(kpi.valor)
                    .v4(.cifraM)
                    .foregroundStyle(c.tx)
                    .lineLimit(1)
                    .minimumScaleFactor(0.6)
                Text(kpi.titulo)
                    .font(V4Rol.meta.font)
                    .foregroundStyle(c.tx2)
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
            }
            .frame(maxWidth: .infinity, minHeight: V4Espacio.toque, alignment: .leading)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(kpi.etiquetaAccesible)
        .accessibilityHint("Abre las órdenes de este periodo")
        .accessibilityAddTraits(.isButton)
    }
}

/// «Neto de hoy $…»: un renglón debajo de las cifras, solo si el tablero ya trae el neto.
private struct V4AdminFilaNeto: View {
    @Environment(\.piel) private var piel
    let kpi: AdminKpiV2Dato
    let titulo: String
    let alVerOrdenes: (AdminOrdenesConsulta) -> Void

    var body: some View {
        let c: V4Colores = piel.v4
        Button {
            alVerOrdenes(kpi.consulta)
        } label: {
            HStack(spacing: V4Espacio.s2) {
                Text(titulo)
                    .font(V4Rol.cuerpo.font)
                    .foregroundStyle(c.tx2)
                Spacer(minLength: V4Espacio.s2)
                Text(kpi.valor)
                    .v4(.cifraS)
                    .foregroundStyle(c.tx)
                    .lineLimit(1)
                    .minimumScaleFactor(0.7)
                V4Glifo("caret-right", .regular, tam: 16)
                    .foregroundStyle(c.tx3)
            }
            .frame(minHeight: V4Espacio.toque)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(titulo): \(kpi.valor)")
        .accessibilityHint("Abre las órdenes de este periodo")
        .accessibilityAddTraits(.isButton)
    }
}

// MARK: Hoy: la línea acumulada contra ayer

struct V4AdminHeroHoy: View {
    @Environment(\.piel) private var piel
    let datos: AdminHoyDatos
    let actualizadoEn: Date?
    let kpis: [AdminKpiV2Dato]
    let alVerOrdenes: (AdminOrdenesConsulta) -> Void

    @State private var horaElegida: Int?

    private var puntosHoy: [AdminPuntoAcumulado] { AdminHoyCalculo.puntosHoy(datos) }
    private var puntosAyer: [AdminPuntoAcumulado] { AdminHoyCalculo.puntosAyer(datos) }

    private var delta: AdminDeltaHoy? {
        AdminHoyCalculo.delta(hoy: datos.hoy.monto, ayerHastaAhora: datos.ayer.montoHastaAhora, ordenesHoy: datos.hoy.ordenes)
    }

    private var etiquetaAccesible: String {
        "Vendido hoy · \(AdminHoyV2Vista.boletos(datos.hoy.boletos)) · \(AdminHoyV2Vista.ordenes(datos.hoy.ordenes)). \(AdminHoyCalculo.pesos(datos.hoy.monto))"
    }

    private var consulta: AdminOrdenesConsulta {
        AdminHoyV2Vista.consultaVendidas(periodo: .hoy)
    }

    var body: some View {
        V4Tarjeta(relleno: V4Espacio.s5) {
            VStack(alignment: .leading, spacing: V4Espacio.s4) {
                filaSuperior
                cifraPrincipal
                avisoSinComparacion
                grafica
                pieDeLaGrafica
                filete
                V4AdminTrio(datos: kpis, alVerOrdenes: alVerOrdenes)
                if let neto = kpis.first(where: { (k: AdminKpiV2Dato) -> Bool in k.id == "neto" }), neto.valor != "—" {
                    filete
                    V4AdminFilaNeto(kpi: neto, titulo: "Neto de hoy", alVerOrdenes: alVerOrdenes)
                }
            }
        }
    }

    private var filete: some View {
        Rectangle().fill(piel.v4.line).frame(height: 1)
    }

    // MARK: Arriba

    @ViewBuilder private var enVivo: some View {
        let c: V4Colores = piel.v4
        if let hora = actualizadoEn {
            HStack(spacing: V4Espacio.s2) {
                Circle().fill(c.ok).frame(width: 8, height: 8)
                Text("En vivo · \(Formato.hora(hora))")
                    .font(V4Rol.etiqueta.font)
                    .foregroundStyle(c.tx2)
                    .lineLimit(1)
            }
            .accessibilityElement(children: .combine)
        }
    }

    @ViewBuilder private var chipDelta: some View {
        if let delta {
            V4AdminVariacion(sentido: delta.sentido, texto: delta.texto, comparacion: "vs ayer")
        }
    }

    private var filaSuperior: some View {
        ViewThatFits(in: .horizontal) {
            HStack(spacing: V4Espacio.s2) {
                enVivo
                Spacer(minLength: 0)
                chipDelta
            }
            VStack(alignment: .leading, spacing: V4Espacio.s2) {
                enVivo
                chipDelta
            }
        }
    }

    private var cifraPrincipal: some View {
        let c: V4Colores = piel.v4
        return Button {
            alVerOrdenes(consulta)
        } label: {
            VStack(alignment: .leading, spacing: V4Espacio.s1) {
                Text(Formato.pesos(datos.hoy.monto, decimales: 2))
                    .v4(.cifraXL)
                    .foregroundStyle(c.tx)
                    .lineLimit(1)
                    .minimumScaleFactor(0.5)
                Text("Vendido hoy")
                    .font(V4Rol.etiqueta.font)
                    .foregroundStyle(c.tx2)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(etiquetaAccesible)
        .accessibilityHint("Abre las órdenes de este periodo")
        .accessibilityAddTraits(.isButton)
    }

    @ViewBuilder private var avisoSinComparacion: some View {
        if delta == nil && datos.ayer.montoHastaAhora <= 0 {
            Text("Ayer a esta hora no hubo ventas con qué comparar")
                .font(V4Rol.meta.font)
                .foregroundStyle(piel.v4.tx3)
        }
    }

    // MARK: Gráfica

    private var hayAlgoQueGraficar: Bool {
        datos.hoy.monto > 0 || datos.ayer.montoDiaCompleto > 0
    }

    @ViewBuilder private var grafica: some View {
        let c: V4Colores = piel.v4
        if hayAlgoQueGraficar {
            let hoy: [AdminPuntoAcumulado] = puntosHoy
            let ayer: [AdminPuntoAcumulado] = puntosAyer
            let ultimo: AdminPuntoAcumulado? = hoy.last
            let relleno: LinearGradient = LinearGradient(
                colors: [V4Oro.c300.opacity(c.oscuro ? 0.40 : 0.55), V4Oro.c300.opacity(0)],
                startPoint: .top, endPoint: .bottom)
            Chart {
                ForEach(ayer) { (p: AdminPuntoAcumulado) in
                    LineMark(
                        x: .value("Hora", p.hora),
                        y: .value("Ayer", p.valor),
                        series: .value("Día", "Ayer"))
                        .foregroundStyle(c.tx3)
                        .lineStyle(StrokeStyle(lineWidth: 1.5, lineCap: .round, dash: [3, 4]))
                }
                ForEach(hoy) { (p: AdminPuntoAcumulado) in
                    AreaMark(
                        x: .value("Hora", p.hora),
                        yStart: .value("Base", 0.0),
                        yEnd: .value("Hoy", p.valor))
                        .foregroundStyle(relleno)
                    LineMark(
                        x: .value("Hora", p.hora),
                        y: .value("Hoy", p.valor),
                        series: .value("Día", "Hoy"))
                        .foregroundStyle(c.tx)
                        .lineStyle(StrokeStyle(lineWidth: 2.5, lineCap: .round, lineJoin: .round))
                }
                if let ultimo {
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
                        Text(etiquetaDeHora(valor))
                            .font(V4Rol.meta.font)
                            .foregroundStyle(c.tx3)
                    }
                }
            }
            .chartXSelection(value: $horaElegida)
            .frame(height: AdminHoyV2Vista.altoDeLaGrafica(puntosDeHoy: hoy.count) + 16)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel("Ventas acumuladas de hoy contra ayer")
            .accessibilityValue(resumenAccesible)
        } else {
            Text("Cuando entre la primera venta, aquí se dibuja cómo va el día contra ayer.")
                .font(V4Rol.cuerpo.font)
                .foregroundStyle(c.tx2)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.vertical, V4Espacio.s2)
        }
    }

    private func etiquetaDeHora(_ valor: AxisValue) -> String {
        guard let hora = valor.as(Int.self) else { return "" }
        return V4AdminLogica.horaDelEje(hora)
    }

    private var resumenAccesible: String {
        let ahora: String = AdminHoyCalculo.horaTexto(datos.horaActual)
        let deAyer: String = AdminHoyCalculo.pesos(datos.ayer.montoHastaAhora)
        return "A las \(ahora) llevas \(AdminHoyCalculo.pesos(datos.hoy.monto)); ayer a esa hora llevaba \(deAyer)."
    }

    @ViewBuilder private var pieDeLaGrafica: some View {
        let c: V4Colores = piel.v4
        if hayAlgoQueGraficar {
            HStack(spacing: V4Espacio.s4) {
                if let elegida = horaElegida {
                    Text(AdminHoyV2Vista.lecturaDeLaHora(elegida, hoy: puntosHoy, ayer: puntosAyer))
                        .font(V4Rol.meta.font)
                        .foregroundStyle(c.tx)
                        .lineLimit(2)
                } else {
                    leyenda(color: c.tx, texto: "Hoy", punteada: false)
                    leyenda(color: c.tx3, texto: "Ayer", punteada: true)
                }
                Spacer(minLength: 0)
            }
        }
    }

    private func leyenda(color: Color, texto: String, punteada: Bool) -> some View {
        HStack(spacing: V4Espacio.s2) {
            Capsule()
                .fill(color)
                .frame(width: punteada ? 12 : 16, height: punteada ? 2 : 3)
            Text(texto)
                .font(V4Rol.meta.font)
                .foregroundStyle(piel.v4.tx2)
        }
        .accessibilityElement(children: .combine)
    }
}

// MARK: 7 y 30 días

struct V4AdminHeroPeriodo: View {
    @Environment(\.piel) private var piel
    let resumen: AdminResumen
    let periodo: AdminPeriodo
    let kpis: [AdminKpiV2Dato]
    let alVerOrdenes: (AdminOrdenesConsulta) -> Void

    private var puntos: [AdminPuntoGrafica] {
        AdminSerieLogica.puntos(de: resumen.serie, rango: resumen.rango, generadoEn: resumen.generadoEn)
    }

    private var etiqueta: String {
        let boletos: Int = Int(resumen.boletos.valor.rounded())
        return "\(periodo.tituloVendido) · \(AdminHoyV2Vista.boletos(boletos)) · \(AdminHoyV2Vista.ordenes(resumen.ordenes.enteroValor))"
    }

    private var hayVentas: Bool {
        for punto in puntos where punto.valor > 0 { return true }
        return false
    }

    private var consulta: AdminOrdenesConsulta {
        AdminHoyV2Vista.consultaVendidas(periodo: periodo)
    }

    var body: some View {
        let c: V4Colores = piel.v4
        V4Tarjeta(relleno: V4Espacio.s5) {
            VStack(alignment: .leading, spacing: V4Espacio.s4) {
                Button {
                    alVerOrdenes(consulta)
                } label: {
                    VStack(alignment: .leading, spacing: V4Espacio.s1) {
                        Text(Formato.pesos(resumen.ingresosBrutos.valor, decimales: 2))
                            .v4(.cifraXL)
                            .foregroundStyle(c.tx)
                            .lineLimit(1)
                            .minimumScaleFactor(0.5)
                        Text(periodo.tituloVendido)
                            .font(V4Rol.etiqueta.font)
                            .foregroundStyle(c.tx2)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityElement(children: .ignore)
                .accessibilityLabel("\(etiqueta). \(AdminHoyCalculo.pesos(resumen.ingresosBrutos.valor))")
                .accessibilityHint("Abre las órdenes de este periodo")
                .accessibilityAddTraits(.isButton)
                if let delta = AdminHoyV2Vista.deltaDelPeriodo(resumen.ingresosBrutos) {
                    V4AdminVariacion(sentido: delta.sentido, texto: delta.texto, comparacion: "vs. el periodo anterior")
                }
                if hayVentas {
                    Chart(puntos) { (p: AdminPuntoGrafica) in
                        BarMark(x: .value("Día", p.id), y: .value("Ventas", p.valor))
                            .foregroundStyle(p.esUltimo ? V4Oro.c500 : (c.oscuro ? Color.white.opacity(0.30) : V4Negro.marca))
                            .cornerRadius(4)
                    }
                    .chartXAxis(.hidden)
                    .chartYAxis(.hidden)
                    .frame(height: 110)
                    .accessibilityHidden(true)
                } else {
                    Text("Todavía no hay ventas en este periodo.")
                        .font(V4Rol.cuerpo.font)
                        .foregroundStyle(c.tx2)
                }
                Rectangle().fill(c.line).frame(height: 1)
                V4AdminTrio(datos: kpis, alVerOrdenes: alVerOrdenes)
                if let neto = kpis.first(where: { (k: AdminKpiV2Dato) -> Bool in k.id == "neto" }), neto.valor != "—" {
                    Rectangle().fill(c.line).frame(height: 1)
                    V4AdminFilaNeto(kpi: neto, titulo: "Neto del periodo", alVerOrdenes: alVerOrdenes)
                }
            }
        }
    }
}

// MARK: Por atender

/// Lo que espera a una persona: cada renglón abre su lista. Sin pendientes: «Todo al corriente».
struct V4AdminPorAtender: View {
    @Environment(\.piel) private var piel
    let pendientes: AdminPendientes
    /// Con alertas arriba, «Todo al corriente» sería falso: solo se dice lo que sí es cierto (no hay órdenes que atender).
    var hayAlertas = false
    let alVerOrdenes: (AdminOrdenesConsulta) -> Void

    var body: some View {
        let c: V4Colores = piel.v4
        let filas: [AdminPorAtenderFila] = AdminHoyCalculo.porAtender(pendientes)
        let total: Int = filas.reduce(0) { (suma: Int, f: AdminPorAtenderFila) -> Int in suma + f.cantidad }
        VStack(alignment: .leading, spacing: V4Espacio.tituloContenido) {
            V4AdminTituloSeccion(titulo: "Por atender", detalle: filas.isEmpty ? nil : V4AdminLogica.textoPendientes(total))
            if filas.isEmpty {
                V4Tarjeta(relleno: V4Espacio.s4) {
                    HStack(spacing: V4Espacio.s3) {
                        V4Glifo("check-circle", .relleno, tam: 24)
                            .foregroundStyle(c.ok)
                        Text(AdminHoyV2Vista.textoSinPendientes(hayAlertas: hayAlertas))
                            .font(V4Rol.fuerte.font)
                            .foregroundStyle(c.tx)
                        Spacer(minLength: 0)
                    }
                    .frame(minHeight: V4Espacio.toque)
                    .accessibilityElement(children: .combine)
                }
            } else {
                V4Tarjeta(relleno: 0) {
                    VStack(spacing: 0) {
                        ForEach(Array(filas.enumerated()), id: \.element.id) { (item: (offset: Int, element: AdminPorAtenderFila)) in
                            fila(item.element)
                            if item.offset < filas.count - 1 {
                                Rectangle().fill(c.line).frame(height: 1).padding(.leading, 76)
                            }
                        }
                    }
                }
            }
        }
    }

    @ViewBuilder private func fila(_ fila: AdminPorAtenderFila) -> some View {
        if let destino = fila.destino {
            Button {
                Haptica.toque(.light)
                alVerOrdenes(destino)
            } label: {
                contenido(fila, conFlecha: true)
            }
            .buttonStyle(V4EstiloPulsado(hundimiento: 0.985))
            .accessibilityElement(children: .combine)
            .accessibilityHint("Abre la lista")
        } else {
            contenido(fila, conFlecha: false)
                .accessibilityElement(children: .combine)
        }
    }

    private func contenido(_ fila: AdminPorAtenderFila, conFlecha: Bool) -> some View {
        let c: V4Colores = piel.v4
        let grave: Bool = fila.tono == .peligro
        return HStack(spacing: V4Espacio.s3) {
            V4IconoModulo(V4AdminLogica.moduloDeAtencion(fila.clave), lado: 44)
            VStack(alignment: .leading, spacing: 2) {
                Text(fila.titulo)
                    .font(V4Rol.fuerte.font)
                    .foregroundStyle(c.tx)
                    .multilineTextAlignment(.leading)
                    .fixedSize(horizontal: false, vertical: true)
                Text(fila.detalle)
                    .font(V4Rol.meta.font)
                    .foregroundStyle(c.tx3)
                    .multilineTextAlignment(.leading)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            Text(Formato.entero(fila.cantidad))
                .font(V4Rol.etiqueta.font)
                .monospacedDigit()
                .foregroundStyle(grave ? c.bad : c.tx)
                .padding(.horizontal, V4Espacio.s3)
                .frame(minWidth: 36, minHeight: 28)
                .background(Capsule(style: .continuous).fill(grave ? c.badBg : c.bg2))
            if conFlecha {
                V4Glifo("caret-right", .regular, tam: 18)
                    .foregroundStyle(c.tx3)
            }
        }
        .padding(.horizontal, V4Espacio.s4)
        .padding(.vertical, V4Espacio.s3)
        .frame(minHeight: 72)
        .contentShape(Rectangle())
    }
}

// MARK: Alertas

/// La tarjeta de Hoy: cuántas alertas hay y la más grave. Se toca para abrir la lista.
struct V4AdminAlertasTarjeta: View {
    @Environment(\.piel) private var piel
    let alertas: [AdminAlerta]
    let alAbrir: () -> Void

    private var tono: V4TonoChip {
        switch AdminHoyCalculo.peorSeveridad(alertas) {
        case .critica?: return .malo
        case .advertencia?: return .aviso
        case .info?, nil: return .info
        }
    }

    var body: some View {
        let c: V4Colores = piel.v4
        let principal: AdminAlerta? = alertas.first
        Button {
            Haptica.toque(.light)
            alAbrir()
        } label: {
            V4Tarjeta(relleno: V4Espacio.s4) {
                VStack(alignment: .leading, spacing: V4Espacio.s2) {
                    HStack(spacing: V4Espacio.s2) {
                        V4Chip(texto: alertas.count == 1 ? "1 alerta" : "\(alertas.count) alertas", glifo: "warning", tono: tono)
                        Spacer(minLength: 0)
                        V4Glifo("caret-right", .regular, tam: 18)
                            .foregroundStyle(c.tx3)
                    }
                    if let principal {
                        Text(principal.titulo)
                            .font(V4Rol.fuerte.font)
                            .foregroundStyle(c.tx)
                            .multilineTextAlignment(.leading)
                            .fixedSize(horizontal: false, vertical: true)
                        Text(principal.explicacion)
                            .font(V4Rol.meta.font)
                            .foregroundStyle(c.tx2)
                            .multilineTextAlignment(.leading)
                            .lineLimit(2)
                    }
                }
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(V4EstiloPulsado(hundimiento: 0.985))
        .accessibilityElement(children: .combine)
        .accessibilityHint("Abre la lista de alertas")
    }
}

// MARK: Canales

/// Una barra apilada con la parte de cada canal y, debajo, un renglón por canal que abre sus órdenes.
struct V4AdminCanales: View {
    @Environment(\.piel) private var piel
    let canales: [AdminCanalIngreso]
    let periodo: AdminPeriodo
    let alVerOrdenes: (AdminOrdenesConsulta) -> Void
    /// iPad: una dona con el total de órdenes al centro en lugar de la barra apilada (lámina 139).
    var dona = false
    /// Las órdenes del periodo, al centro de la dona; `nil` si no se sabe (entonces el centro queda vacío).
    var ordenes: Int? = nil
    /// Lo que se dice al lado del título: «Vendido hoy». Las cifras por canal son ventas, no neto.
    var detalle: String? = nil

    private func color(_ canal: AdminCanalIngreso, _ puesto: Int) -> Color {
        V4AdminColores.canal(canal.clave, puesto: puesto)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: V4Espacio.tituloContenido) {
            V4AdminTituloSeccion(titulo: "Por canal", detalle: detalle)
            V4Tarjeta(relleno: V4Espacio.s4) {
                if dona {
                    conDona
                } else {
                    VStack(alignment: .leading, spacing: V4Espacio.s3) {
                        barra
                        filas
                    }
                }
            }
        }
    }

    private var filas: some View {
        VStack(spacing: 0) {
            ForEach(Array(canales.enumerated()), id: \.element.id) { (item: (offset: Int, element: AdminCanalIngreso)) in
                fila(item.element, color: color(item.element, item.offset))
            }
        }
    }

    /// La dona a un lado y las filas al otro; si no caben (letra grande, columna angosta) la dona va arriba, centrada.
    private var conDona: some View {
        ViewThatFits(in: .horizontal) {
            HStack(alignment: .center, spacing: V4Espacio.s4) {
                graficaDona.frame(width: 128, height: 128)
                filas
            }
            VStack(alignment: .center, spacing: V4Espacio.s3) {
                graficaDona.frame(width: 128, height: 128)
                filas
            }
        }
    }

    private var graficaDona: some View {
        let c: V4Colores = piel.v4
        return Chart {
            ForEach(Array(canales.enumerated()), id: \.element.id) { (item: (offset: Int, element: AdminCanalIngreso)) in
                SectorMark(
                    angle: .value("Parte", max(item.element.valor, 0.01)),
                    innerRadius: .ratio(0.64),
                    angularInset: 1.5)
                    .cornerRadius(3)
                    .foregroundStyle(color(item.element, item.offset))
            }
        }
        .chartLegend(.hidden)
        .overlay {
            if let ordenes {
                VStack(spacing: 0) {
                    Text(Formato.entero(ordenes))
                        .v4(.cifraM)
                        .foregroundStyle(c.tx)
                        .lineLimit(1)
                        .minimumScaleFactor(0.6)
                    Text(ordenes == 1 ? "orden" : "órdenes")
                        .font(V4Rol.meta.font)
                        .foregroundStyle(c.tx3)
                        .lineLimit(1)
                        .minimumScaleFactor(0.7)
                }
                .padding(.horizontal, V4Espacio.s6)
            }
        }
        .accessibilityHidden(true)
    }

    private var barra: some View {
        GeometryReader { (geo: GeometryProxy) in
            HStack(spacing: 2) {
                ForEach(Array(canales.enumerated()), id: \.element.id) { (item: (offset: Int, element: AdminCanalIngreso)) in
                    let parte: CGFloat = max(0, CGFloat(item.element.porcentaje) / 100)
                    RoundedRectangle(cornerRadius: 3, style: .continuous)
                        .fill(color(item.element, item.offset))
                        .frame(width: max(4, (geo.size.width - CGFloat(canales.count - 1) * 2) * parte))
                }
            }
        }
        .frame(height: 10)
        .clipShape(Capsule())
        .accessibilityHidden(true)
    }

    @ViewBuilder private func fila(_ canal: AdminCanalIngreso, color: Color) -> some View {
        let clave: String = canal.clave.uppercased()
        let abre: Bool = AdminEtiquetas.canalesFiltro.contains(clave)
        if abre {
            Button {
                var consulta: AdminOrdenesConsulta = AdminHoyV2Vista.consultaVendidas(periodo: periodo)
                consulta.canal = clave
                alVerOrdenes(consulta)
            } label: {
                contenido(canal, color: color)
            }
            .buttonStyle(.plain)
            .accessibilityElement(children: .combine)
            .accessibilityHint("Abre las órdenes de este canal")
        } else {
            contenido(canal, color: color)
                .accessibilityElement(children: .combine)
        }
    }

    private func contenido(_ canal: AdminCanalIngreso, color: Color) -> some View {
        let c: V4Colores = piel.v4
        return HStack(spacing: V4Espacio.s3) {
            Circle().fill(color).frame(width: 10, height: 10).accessibilityHidden(true)
            Text(canal.etiqueta)
                .font(V4Rol.cuerpo.font)
                .foregroundStyle(c.tx)
                .lineLimit(2)
                .multilineTextAlignment(.leading)
            Spacer(minLength: V4Espacio.s2)
            VStack(alignment: .trailing, spacing: 0) {
                Text(AdminHoyCalculo.pesos(canal.valor))
                    .font(V4Rol.fuerte.font)
                    .monospacedDigit()
                    .foregroundStyle(c.tx)
                    .lineLimit(1)
                Text(AdminFormato.porcentaje(canal.porcentaje))
                    .font(V4Rol.meta.font)
                    .foregroundStyle(c.tx3)
                    .lineLimit(1)
            }
        }
        .frame(minHeight: V4Espacio.toque)
        .contentShape(Rectangle())
    }
}

// MARK: Eventos en riesgo

/// Hasta tres eventos que van abajo de su ritmo, el más grave primero, y «Ver los N» si hay más.
struct V4AdminEventosEnRiesgo: View {
    @Environment(\.piel) private var piel
    let eventos: [AdminRitmoEvento]
    /// Los eventos completos, para el arte (el ritmo de ventas no lo trae). Puede venir vacío.
    var catalogo: [AdminEvento] = []
    let alAbrir: (AdminRitmoEvento) -> Void
    let alVerEventos: () -> Void
    /// iPad: las tarjetas de dos en dos (con un solo evento, una sola).
    var enDosColumnas = false

    var body: some View {
        let enAlerta: [AdminRitmoEvento] = AdminRitmoLogica.eventosEnAlerta(eventos)
        if !enAlerta.isEmpty {
            let visibles: [AdminRitmoEvento] = Array(enAlerta.prefix(3))
            VStack(alignment: .leading, spacing: V4Espacio.tituloContenido) {
                V4AdminTituloSeccion(titulo: "Eventos en riesgo")
                if enDosColumnas {
                    LazyVGrid(
                        columns: [GridItem(.flexible(), spacing: V4Espacio.s3, alignment: .top), GridItem(.flexible(), alignment: .top)],
                        spacing: V4Espacio.s3
                    ) {
                        ForEach(visibles) { (evento: AdminRitmoEvento) in
                            fila(evento)
                        }
                    }
                } else {
                    VStack(spacing: V4Espacio.s3) {
                        ForEach(visibles) { (evento: AdminRitmoEvento) in
                            fila(evento)
                        }
                    }
                }
                if enAlerta.count > visibles.count {
                    V4Boton(titulo: "Ver los \(enAlerta.count) eventos", estilo: .texto, alto: V4Espacio.toque, accion: alVerEventos)
                }
            }
        }
    }

    private func fila(_ evento: AdminRitmoEvento) -> some View {
        let c: V4Colores = piel.v4
        let completo: AdminEvento? = catalogo.first(where: { (e: AdminEvento) -> Bool in e.id == evento.id })
        let critico: Bool = evento.riesgo == .critico
        return Button {
            Haptica.toque(.light)
            alAbrir(evento)
        } label: {
            V4Tarjeta(relleno: V4Espacio.s3) {
                HStack(spacing: V4Espacio.s3) {
                    V4AdminCartel(arte: completo?.artwork, imagen: completo?.imagen, ancho: 48, radio: 10, conFecha: false)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(evento.titulo)
                            .font(V4Rol.fuerte.font)
                            .foregroundStyle(c.tx)
                            .multilineTextAlignment(.leading)
                            .lineLimit(2)
                        Text(detalle(evento))
                            .font(V4Rol.meta.font)
                            .foregroundStyle(critico ? c.bad : c.tx2)
                            .multilineTextAlignment(.leading)
                            .lineLimit(3)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    V4Glifo("caret-right", .regular, tam: 18)
                        .foregroundStyle(c.tx3)
                }
                .frame(minHeight: 64)
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(V4EstiloPulsado(hundimiento: 0.985))
        .accessibilityElement(children: .combine)
        .accessibilityHint("Abre el detalle del evento")
    }

    /// «Va en 18 % y debería ir en 40 % · empieza en 5 días».
    private func detalle(_ evento: AdminRitmoEvento) -> String {
        let real: String = Formato.porcentaje(evento.ritmoReal * 100, decimales: 0)
        let esperado: String = Formato.porcentaje(evento.ritmoEsperado * 100, decimales: 0)
        return "Va en \(real) y debería ir en \(esperado) · \(AdminFormato.cuandoEmpieza(dias: evento.diasParaEvento))"
    }
}
