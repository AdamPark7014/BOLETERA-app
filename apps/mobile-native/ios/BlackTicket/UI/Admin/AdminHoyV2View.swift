import Charts
import SwiftUI

// «Hoy» v2 (Noche / Marfil): lo vendido contra ayer A ESTA HORA con la línea acumulada, las alertas, las cifras (Órdenes, Boletos y
// Ticket promedio en un renglón plano, y el Neto debajo), los canales, lo que hay que atender y los eventos en riesgo. Rediseño
// 11 (20-12-2026): sin cajas dentro de cajas; Por atender baja al final, como en la maqueta. Cada cifra abre su lista de órdenes ya
// filtrada. Se refresca sola cada 30 s.
//
// Dos modelos: `AdminHoyV2Modelo` (hoy, por hora, pendientes y alertas) y `AdminHoyModelo` (7 y 30 días, neto, canales y ritmo).

// MARK: Lo que se calcula (sin pantalla)

/// Una cifra de las cuatro de «Hoy» y la lista a la que lleva.
struct AdminKpiV2Dato: Identifiable, Equatable {
    let id: String
    let titulo: String
    let valor: String
    let consulta: AdminOrdenesConsulta

    var etiquetaAccesible: String { "\(titulo): \(valor)" }
}

enum AdminHoyV2Vista {

    /// El renglón de «Por atender» cuando no hay órdenes pendientes. «Todo al corriente» solo si tampoco hay alertas arriba.
    static func textoSinPendientes(hayAlertas: Bool) -> String {
        hayAlertas ? "Sin órdenes por atender" : "Todo al corriente"
    }

    /// Alto de la línea de «Vendido hoy». Con una o dos lecturas el día es casi un escalón plano: 140 pt de línea sin
    /// nada que leer se llevaban el 40 % de la pantalla (capturas iPhone, ronda 1); ahí queda en 72 y crece con los datos.
    static func altoDeLaGrafica(puntosDeHoy: Int) -> CGFloat {
        puntosDeHoy <= 2 ? 72 : 140
    }

    /// «1 boleto», «12 boletos».
    static func boletos(_ cantidad: Int) -> String {
        cantidad == 1 ? "1 boleto" : "\(Formato.entero(cantidad)) boletos"
    }

    /// «1 orden», «8 órdenes».
    static func ordenes(_ cantidad: Int) -> String {
        cantidad == 1 ? "1 orden" : "\(Formato.entero(cantidad)) órdenes"
    }

    /// Las órdenes COMPLETADAS del periodo: la lista que respalda cada cifra de venta.
    static func consultaVendidas(periodo: AdminPeriodo) -> AdminOrdenesConsulta {
        AdminOrdenesConsulta(filtro: .completadas, rango: periodo.rangoOrdenes)
    }

    /// Boletos, órdenes, ticket promedio y neto. «—» cuando todavía no hay de dónde sacar la cifra.
    static func kpis(periodo: AdminPeriodo, datos: AdminHoyDatos?, resumen: AdminResumen?) -> [AdminKpiV2Dato] {
        let consulta: AdminOrdenesConsulta = consultaVendidas(periodo: periodo)
        var boletos: String = "—"
        var ordenes: String = "—"
        var ticket: String = "—"
        var neto: String = "—"
        if periodo == .hoy, let datos {
            boletos = Formato.entero(datos.hoy.boletos)
            ordenes = Formato.entero(datos.hoy.ordenes)
            ticket = datos.hoy.ordenes > 0 ? AdminHoyCalculo.pesos(datos.hoy.ticketPromedio) : "—"
            // El neto de hoy lo manda el mismo tablero: ventas − comisión − reembolsos de hoy.
            if let netoDeHoy = datos.hoy.neto { neto = AdminHoyCalculo.pesos(netoDeHoy) }
        } else if let resumen {
            boletos = Formato.entero(Int(resumen.boletos.valor.rounded()))
            ordenes = Formato.entero(resumen.ordenes.enteroValor)
            if let promedio = resumen.ticketPromedio {
                ticket = resumen.ordenes.enteroValor > 0 ? AdminHoyCalculo.pesos(promedio.valor) : "—"
            }
        }
        if neto == "—", let neta = resumen?.ingresosNetos {
            neto = AdminHoyCalculo.pesos(neta.valor)
        }
        return [
            AdminKpiV2Dato(id: "boletos", titulo: "Boletos", valor: boletos, consulta: consulta),
            AdminKpiV2Dato(id: "ordenes", titulo: "Órdenes", valor: ordenes, consulta: consulta),
            AdminKpiV2Dato(id: "ticket", titulo: "Ticket promedio", valor: ticket, consulta: consulta),
            AdminKpiV2Dato(id: "neto", titulo: "Neto", valor: neto, consulta: consulta),
        ]
    }

    /// Lo vendido hoy por canal, listo para la barra: solo los que vendieron, el mayor primero, con su parte del total.
    static func canalesDeHoy(_ canales: [AdminCanalHoy]) -> [AdminCanalIngreso] {
        let conVenta: [AdminCanalHoy] = canales.filter { (c: AdminCanalHoy) -> Bool in c.monto > 0 }
        let total: Double = conVenta.reduce(0) { (suma: Double, c: AdminCanalHoy) -> Double in suma + c.monto }
        guard total > 0 else { return [] }
        let ordenados: [AdminCanalHoy] = conVenta.sorted { (a: AdminCanalHoy, b: AdminCanalHoy) -> Bool in a.monto > b.monto }
        return ordenados.map { (c: AdminCanalHoy) -> AdminCanalIngreso in
            AdminCanalIngreso(clave: c.canalDeOrdenes, valor: c.monto, porcentaje: c.monto / total * 100)
        }
    }

    /// Los canales que dibuja la barra: en «Hoy», los del tablero de hoy; en 7 y 30 días (o si el API de hoy no los manda),
    /// los del resumen del periodo.
    static func canales(periodo: AdminPeriodo, datos: AdminHoyDatos?, resumen: AdminResumen?) -> [AdminCanalIngreso] {
        if periodo == .hoy, let datos {
            let deHoy: [AdminCanalIngreso] = canalesDeHoy(datos.hoy.porCanal)
            if !deHoy.isEmpty { return deHoy }
        }
        return resumen?.canales ?? []
    }

    /// La diferencia contra el periodo anterior (7 y 30 días), con las mismas palabras que la de hoy.
    static func deltaDelPeriodo(_ kpi: AdminKpi) -> AdminDeltaHoy? {
        guard let pct = kpi.deltaPorcentaje, pct.isFinite else { return nil }
        if abs(pct) < 0.05 {
            return AdminDeltaHoy(sentido: .igual, texto: "Igual que antes", absoluta: false)
        }
        let sube: Bool = pct > 0
        let signo: String = sube ? "+" : "−"
        return AdminDeltaHoy(sentido: sube ? .sube : .baja, texto: signo + AdminFormato.variacion(pct), absoluta: false)
    }

    /// Lo que se lee al arrastrar el dedo por la gráfica: «3 p. m. · hoy $1,200 · ayer $900».
    static func lecturaDeLaHora(_ hora: Int, hoy: [AdminPuntoAcumulado], ayer: [AdminPuntoAcumulado]) -> String {
        let deHoy: String = AdminHoyCalculo.valor(en: hora, de: hoy).map { (v: Double) -> String in AdminHoyCalculo.pesos(v) } ?? "—"
        let deAyer: String = AdminHoyCalculo.valor(en: hora, de: ayer).map { (v: Double) -> String in AdminHoyCalculo.pesos(v) } ?? "—"
        return "\(AdminHoyCalculo.horaTexto(hora)) · hoy \(deHoy) · ayer \(deAyer)"
    }
}

// MARK: Pantalla

@MainActor
struct AdminHoyV2View: View {
    let modelo: AdminHoyModelo
    /// Cambia a la pestaña de eventos.
    let alVerEventos: () -> Void
    /// Abre la pestaña de órdenes ya filtrada: cada cifra lleva a su lista.
    let alVerOrdenes: (AdminOrdenesConsulta) -> Void
    /// Abre la pestaña de órdenes con el buscador listo para escribir.
    let alBuscar: () -> Void
    /// Los eventos de la lista de Eventos: de ahí salen el cartel y la sede de «Eventos en riesgo» (el ritmo no los trae).
    var catalogo: [AdminEvento] = []
    /// El rol lee las órdenes (Mercadotecnia y Auditoría no): sin eso no hay lupa que abra una pantalla que daría 403.
    var puedeBuscarOrdenes = true

    @Environment(\.api) private var api
    @Environment(\.piel) private var piel
    @Environment(\.scenePhase) private var escena
    @Environment(SessionStore.self) private var sesion
    @State private var vivo: AdminHoyV2Modelo = AdminHoyV2Modelo()
    @State private var fichaAbierta: AdminEventoFicha?
    @State private var alertasAbiertas: Bool = false

    private var colores: BtColores { piel.bt }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: BtEspacio.grupo) {
                    barraSuperior
                    selectorPeriodo
                    contenido
                }
                .padding(.horizontal, Esp.margen)
                .padding(.top, Esp.s)
                .padding(.bottom, Esp.xl)
                .frame(maxWidth: Adaptable.anchoPanel)
                .frame(maxWidth: .infinity)
            }
            .refreshable { await recargar() }
            .background(colores.canvas.ignoresSafeArea())
            .scrimBarraEstado()
            .toolbar(.hidden, for: .navigationBar)
            .task(id: AdminCicloID(activa: escena == .active, periodo: modelo.periodo)) {
                guard escena == .active else { return }
                await modelo.mantener(api: api)
            }
            .task(id: escena == .active) {
                guard escena == .active else { return }
                await vivo.mantener(api: api)
            }
            .sheet(item: $fichaAbierta) { (ficha: AdminEventoFicha) in
                AdminEventoDetalleView(ficha: ficha, alVerOrdenes: alVerOrdenes)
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

    // MARK: Barra superior

    private var nombrePila: String? {
        guard let completo = sesion.usuario?.firstName else { return nil }
        guard let primera = completo.split(separator: " ").first else { return nil }
        return String(primera)
    }

    private var piezasDelSubtitulo: [String] {
        let dia: String = AdminComparacion.conMayuscula(Formato.fechaLargaMx(Date()))
        if let organizacion = sesion.usuario?.organizationName, !organizacion.isEmpty {
            return [dia, organizacion]
        }
        return [dia]
    }

    private var barraSuperior: some View {
        HStack(alignment: .center, spacing: Esp.s) {
            VStack(alignment: .leading, spacing: 2) {
                Text(nombrePila.map { (n: String) -> String in "Hola, \(n)" } ?? "Hoy")
                    .btRol(BtLetra.headline)
                    .foregroundStyle(colores.text1)
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
                    .accessibilityAddTraits(.isHeader)
                AdminLineaDeDatos(piezas: piezasDelSubtitulo, fuente: BtFuente.calloutMedium)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            botonAlertas
            if puedeBuscarOrdenes { botonBuscar }
        }
    }

    private var botonBuscar: some View {
        Button(action: alBuscar) {
            IconoBT("ph_magnifying_glass", tam: 22)
                .foregroundStyle(colores.text1)
                .frame(width: BtTamano.tactilMinimo, height: BtTamano.tactilMinimo)
                .background(colores.surface2, in: Circle())
                .overlay(Circle().stroke(colores.hairline, lineWidth: 1))
                .contentShape(Circle())
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityLabel("Buscar una orden")
        .accessibilityHint("Abre las órdenes con el buscador listo")
    }

    private var alertasPendientes: [AdminAlerta] {
        vivo.alertas.valor?.alertas ?? []
    }

    private var colorDeLaCampana: Color {
        switch AdminHoyCalculo.peorSeveridad(alertasPendientes) {
        case .critica?: return colores.danger
        case .advertencia?: return colores.warn
        default: return colores.text1
        }
    }

    private var botonAlertas: some View {
        let cantidad: Int = alertasPendientes.count
        return Button {
            alertasAbiertas = true
        } label: {
            ZStack(alignment: .topTrailing) {
                IconoBT(cantidad > 0 ? "ph_bell_ringing" : "ph_bell", tam: 22)
                    .foregroundStyle(colorDeLaCampana)
                    .frame(width: BtTamano.tactilMinimo, height: BtTamano.tactilMinimo)
                    .background(colores.surface2, in: Circle())
                    .overlay(Circle().stroke(colores.hairline, lineWidth: 1))
                if cantidad > 0 {
                    Circle()
                        .fill(colorDeLaCampana)
                        .frame(width: 10, height: 10)
                        .overlay(Circle().stroke(colores.canvas, lineWidth: 2))
                        .offset(x: -2, y: 2)
                        .accessibilityHidden(true)
                }
            }
            .contentShape(Circle())
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityLabel(cantidad == 0 ? "Alertas, ninguna" : "Alertas, \(cantidad)")
        .accessibilityHint("Abre la lista de alertas")
    }

    // MARK: Periodo

    private var selectorPeriodo: some View {
        AdminSegmentoPeriodo(elegido: modelo.periodo) { (nuevo: AdminPeriodo) in
            modelo.periodo = nuevo
        }
    }

    // MARK: Contenido

    @ViewBuilder private var contenido: some View {
        if modelo.periodo == .hoy {
            contenidoHoy
        } else {
            contenidoPeriodo
        }
    }

    private var consultaDelPeriodo: AdminOrdenesConsulta {
        AdminHoyV2Vista.consultaVendidas(periodo: modelo.periodo)
    }

    @ViewBuilder private var contenidoHoy: some View {
        AdminCargaView(
            pantalla: vivo.hoy,
            textoCargando: "Cargando ventas…",
            reintentar: { Task { await vivo.cargar(api: api) } }
        ) { (datos: AdminHoyDatos) in
            VStack(alignment: .leading, spacing: BtEspacio.grupo) {
                AdminHeroHoy(datos: datos, actualizadoEn: vivo.actualizadoEn) {
                    alVerOrdenes(consultaDelPeriodo)
                }
                if !alertasPendientes.isEmpty {
                    AdminAlertasTarjeta(alertas: alertasPendientes) { alertasAbiertas = true }
                }
                AdminKpisRejilla(
                    datos: AdminHoyV2Vista.kpis(periodo: .hoy, datos: datos, resumen: modelo.resumen.valor),
                    alVerOrdenes: alVerOrdenes)
            }
        }
        bloquesComunes
    }

    @ViewBuilder private var contenidoPeriodo: some View {
        AdminCargaView(
            pantalla: modelo.resumen,
            textoCargando: "Cargando ventas…",
            reintentar: { Task { await modelo.cargarTodo(api: api) } }
        ) { (resumen: AdminResumen) in
            VStack(alignment: .leading, spacing: BtEspacio.grupo) {
                AdminHeroPeriodo(resumen: resumen, periodo: modelo.periodo) {
                    alVerOrdenes(consultaDelPeriodo)
                }
                if !alertasPendientes.isEmpty {
                    AdminAlertasTarjeta(alertas: alertasPendientes) { alertasAbiertas = true }
                }
                AdminKpisRejilla(
                    datos: AdminHoyV2Vista.kpis(periodo: modelo.periodo, datos: vivo.hoy.valor, resumen: resumen),
                    alVerOrdenes: alVerOrdenes)
            }
        }
        bloquesComunes
    }

    /// Canales, lo que hay por atender y eventos en riesgo: salen debajo en los tres periodos, solo cuando ya llegaron. «Por atender»
    /// viene del tablero de hoy (`vivo`), igual en 7 y 30 días: lo pendiente no depende del periodo.
    @ViewBuilder private var bloquesComunes: some View {
        let canales: [AdminCanalIngreso] = AdminHoyV2Vista.canales(
            periodo: modelo.periodo, datos: vivo.hoy.valor, resumen: modelo.resumen.valor)
        if !canales.isEmpty {
            AdminCanalesV2(canales: canales, periodo: modelo.periodo, alVerOrdenes: alVerOrdenes)
        }
        if let datos = vivo.hoy.valor {
            AdminPorAtenderGrupo(pendientes: datos.pendientes, hayAlertas: !alertasPendientes.isEmpty, alVerOrdenes: alVerOrdenes)
        }
        if let eventos = modelo.ritmo.valor {
            AdminEventosEnRiesgo(eventos: eventos, catalogo: catalogo, alAbrir: { (evento: AdminRitmoEvento) in
                let completo: AdminEvento? = catalogo.first(where: { (e: AdminEvento) -> Bool in e.id == evento.id })
                fichaAbierta = AdminEventoFicha.combinar(evento: completo, ritmo: evento)
            }, alVerEventos: alVerEventos)
        }
    }
}

// MARK: Selector de periodo

/// Hoy / 7 días / 30 días. El dorado marca lo elegido; cada opción mide 44 pt de alto o más.
struct AdminSegmentoPeriodo: View {
    @Environment(\.piel) private var piel
    let elegido: AdminPeriodo
    let alElegir: (AdminPeriodo) -> Void

    var body: some View {
        let colores: BtColores = piel.bt
        HStack(spacing: Esp.mini) {
            ForEach(AdminPeriodo.allCases) { (periodo: AdminPeriodo) in
                let activo: Bool = periodo == elegido
                Button {
                    alElegir(periodo)
                } label: {
                    Text(periodo.titulo)
                        .font(BtFuente.calloutSemibold)
                        .foregroundStyle(activo ? colores.onGold : colores.text2)
                        .lineLimit(1)
                        .minimumScaleFactor(0.8)
                        .frame(maxWidth: .infinity, minHeight: 44)
                        .background(
                            RoundedRectangle(cornerRadius: BtRadio.sm, style: .continuous)
                                .fill(activo ? colores.gold : Color.clear))
                        .contentShape(Rectangle())
                }
                .buttonStyle(EstiloPresionado())
                .accessibilityLabel(periodo.titulo)
                .accessibilityAddTraits(activo ? AccessibilityTraits([.isButton, .isSelected]) : AccessibilityTraits.isButton)
            }
        }
        .padding(Esp.mini)
        .background(colores.surface2, in: RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous).stroke(colores.hairline, lineWidth: 1))
    }
}

// MARK: Tarjeta grande (siempre oscura)

/// Pieza común de las dos tarjetas grandes: se pinta siempre con el degradado oscuro de la marca, también en Marfil.
private struct AdminTarjetaOscura<Contenido: View>: View {
    @ViewBuilder var contenido: () -> Contenido

    var body: some View {
        let noche: BtColores = BtTemas.noche
        let forma = RoundedRectangle(cornerRadius: BtRadio.lg, style: .continuous)
        contenido()
            .padding(Esp.m)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(noche.heroFill, in: forma)
            .overlay(forma.stroke(noche.heroEdge, lineWidth: 1))
    }
}

/// «▲ +12 % vs. ayer a esta hora». Verde sube, rojo baja; la flecha dice el sentido, no solo el color.
private struct AdminChipDelta: View {
    let delta: AdminDeltaHoy

    var body: some View {
        let noche: BtColores = BtTemas.noche
        let color: Color = delta.sentido == .baja ? noche.danger : (delta.sentido == .sube ? noche.success : noche.text2)
        HStack(spacing: 4) {
            if delta.sentido != .igual {
                IconoBT(delta.sentido == .sube ? "ph_arrow_up_right" : "ph_arrow_down_right", tam: 14)
            }
            Text(delta.texto)
                .font(BtFuente.calloutSemibold)
                .monospacedDigit()
        }
        .foregroundStyle(color)
        .padding(.horizontal, 10)
        .padding(.vertical, 5)
        .background(color.opacity(0.16), in: Capsule())
        .accessibilityElement(children: .combine)
    }
}

/// Un renglón de la tarjeta: la etiqueta dorada («VENDIDO HOY · 12 BOLETOS · 8 ÓRDENES») y la cifra grande, sin centavos.
private struct AdminCifraHero: View {
    let etiqueta: String
    let monto: Double
    let accesible: String
    let alTocar: () -> Void

    var body: some View {
        let noche: BtColores = BtTemas.noche
        Button(action: alTocar) {
            VStack(alignment: .leading, spacing: Esp.mini) {
                Text(etiqueta)
                    .btRol(BtLetra.overline)
                    .foregroundStyle(noche.gold)
                    .lineLimit(2)
                    .multilineTextAlignment(.leading)
                Text(AdminHoyCalculo.pesos(monto))
                    .btRol(BtLetra.moneyXL)
                    .foregroundStyle(noche.text1)
                    .lineLimit(1)
                    .minimumScaleFactor(0.5)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .contentShape(Rectangle())
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(accesible)
        .accessibilityHint("Abre las órdenes de este periodo")
        .accessibilityAddTraits(.isButton)
    }
}

// MARK: Hoy: la línea acumulada contra ayer

struct AdminHeroHoy: View {
    let datos: AdminHoyDatos
    let actualizadoEn: Date?
    let alTocar: () -> Void

    @State private var horaElegida: Int?

    private var puntosHoy: [AdminPuntoAcumulado] { AdminHoyCalculo.puntosHoy(datos) }
    private var puntosAyer: [AdminPuntoAcumulado] { AdminHoyCalculo.puntosAyer(datos) }

    private var delta: AdminDeltaHoy? {
        AdminHoyCalculo.delta(hoy: datos.hoy.monto, ayerHastaAhora: datos.ayer.montoHastaAhora, ordenesHoy: datos.hoy.ordenes)
    }

    private var etiqueta: String {
        "Vendido hoy · \(AdminHoyV2Vista.boletos(datos.hoy.boletos)) · \(AdminHoyV2Vista.ordenes(datos.hoy.ordenes))"
    }

    private var accesible: String {
        "\(etiqueta). \(AdminHoyCalculo.pesos(datos.hoy.monto))"
    }

    var body: some View {
        AdminTarjetaOscura {
            VStack(alignment: .leading, spacing: Esp.m) {
                AdminCifraHero(etiqueta: etiqueta, monto: datos.hoy.monto, accesible: accesible, alTocar: alTocar)
                lineaDeComparacion
                grafica
                pieDeLaGrafica
            }
        }
    }

    @ViewBuilder private var lineaDeComparacion: some View {
        let noche: BtColores = BtTemas.noche
        if let delta {
            HStack(spacing: Esp.s) {
                AdminChipDelta(delta: delta)
                Text("vs. ayer a esta hora")
                    .btRol(BtLetra.caption)
                    .foregroundStyle(noche.text2)
                    .lineLimit(2)
            }
        } else if datos.ayer.montoHastaAhora <= 0 {
            Text("Ayer a esta hora no hubo ventas con qué comparar")
                .btRol(BtLetra.caption)
                .foregroundStyle(noche.text2)
        }
    }

    private var hayAlgoQueGraficar: Bool {
        datos.hoy.monto > 0 || datos.ayer.montoDiaCompleto > 0
    }

    @ViewBuilder private var grafica: some View {
        let noche: BtColores = BtTemas.noche
        if hayAlgoQueGraficar {
            let hoy: [AdminPuntoAcumulado] = puntosHoy
            let ayer: [AdminPuntoAcumulado] = puntosAyer
            let ultimo: AdminPuntoAcumulado? = hoy.last
            Chart {
                ForEach(ayer) { (p: AdminPuntoAcumulado) in
                    LineMark(
                        x: .value("Hora", p.hora),
                        y: .value("Ayer", p.valor),
                        series: .value("Día", "Ayer"))
                        .foregroundStyle(noche.text3)
                        .lineStyle(StrokeStyle(lineWidth: 1.5, lineCap: .round, dash: [2, 4]))
                }
                ForEach(hoy) { (p: AdminPuntoAcumulado) in
                    LineMark(
                        x: .value("Hora", p.hora),
                        y: .value("Hoy", p.valor),
                        series: .value("Día", "Hoy"))
                        .foregroundStyle(noche.gold)
                        .lineStyle(StrokeStyle(lineWidth: 2.5, lineCap: .round, lineJoin: .round))
                }
                if let ultimo {
                    PointMark(x: .value("Hora", ultimo.hora), y: .value("Hoy", ultimo.valor))
                        .symbolSize(260)
                        .foregroundStyle(noche.gold.opacity(0.22))
                    PointMark(x: .value("Hora", ultimo.hora), y: .value("Hoy", ultimo.valor))
                        .symbolSize(56)
                        .foregroundStyle(noche.gold)
                }
                if let elegida = horaElegida {
                    RuleMark(x: .value("Hora", elegida))
                        .lineStyle(StrokeStyle(lineWidth: 1))
                        .foregroundStyle(noche.text3.opacity(0.7))
                }
            }
            .chartXScale(domain: 0...23)
            .chartYAxis(.hidden)
            .chartXAxis {
                AxisMarks(values: [0, 6, 12, 18]) { (valor: AxisValue) in
                    AxisValueLabel {
                        Text(etiquetaDeHora(valor))
                            .font(BtFuente.captionSemibold)
                            .foregroundStyle(noche.text3)
                    }
                }
            }
            .chartXSelection(value: $horaElegida)
            .frame(height: AdminHoyV2Vista.altoDeLaGrafica(puntosDeHoy: hoy.count))
            .accessibilityElement(children: .ignore)
            .accessibilityLabel("Ventas acumuladas de hoy contra ayer")
            .accessibilityValue(resumenAccesible)
        } else {
            Text("Cuando entre la primera venta, aquí se dibuja cómo va el día contra ayer.")
                .btRol(BtLetra.callout)
                .foregroundStyle(noche.text2)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.vertical, Esp.s)
        }
    }

    private func etiquetaDeHora(_ valor: AxisValue) -> String {
        guard let hora = valor.as(Int.self) else { return "" }
        return AdminHoyCalculo.horaTexto(hora)
    }

    private var resumenAccesible: String {
        let ahora: String = AdminHoyCalculo.horaTexto(datos.horaActual)
        let deAyer: String = AdminHoyCalculo.pesos(datos.ayer.montoHastaAhora)
        return "A las \(ahora) llevas \(AdminHoyCalculo.pesos(datos.hoy.monto)); ayer a esa hora llevaba \(deAyer)."
    }

    @ViewBuilder private var pieDeLaGrafica: some View {
        let noche: BtColores = BtTemas.noche
        HStack(spacing: Esp.s) {
            if let elegida = horaElegida {
                Text(AdminHoyV2Vista.lecturaDeLaHora(elegida, hoy: puntosHoy, ayer: puntosAyer))
                    .btRol(BtLetra.caption)
                    .foregroundStyle(noche.text1)
                    .lineLimit(2)
            } else {
                leyenda(color: noche.gold, texto: "Hoy", punteada: false)
                leyenda(color: noche.text3, texto: "Ayer", punteada: true)
            }
            Spacer(minLength: Esp.s)
            if let hora = actualizadoEn {
                HStack(spacing: 6) {
                    Circle().fill(noche.success).frame(width: 8, height: 8)
                    Text("En vivo · \(Formato.hora(hora))")
                        .btRol(BtLetra.caption)
                        .foregroundStyle(noche.text2)
                        .lineLimit(1)
                }
                .accessibilityElement(children: .combine)
            }
        }
    }

    private func leyenda(color: Color, texto: String, punteada: Bool) -> some View {
        HStack(spacing: 6) {
            Capsule()
                .fill(color)
                .frame(width: punteada ? 10 : 14, height: punteada ? 2 : 3)
                .opacity(punteada ? 0.8 : 1)
            Text(texto)
                .btRol(BtLetra.caption)
                .foregroundStyle(BtTemas.noche.text2)
        }
        .accessibilityElement(children: .combine)
    }
}

// MARK: 7 y 30 días

struct AdminHeroPeriodo: View {
    let resumen: AdminResumen
    let periodo: AdminPeriodo
    let alTocar: () -> Void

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

    var body: some View {
        let noche: BtColores = BtTemas.noche
        AdminTarjetaOscura {
            VStack(alignment: .leading, spacing: Esp.m) {
                AdminCifraHero(
                    etiqueta: etiqueta,
                    monto: resumen.ingresosBrutos.valor,
                    accesible: "\(etiqueta). \(AdminHoyCalculo.pesos(resumen.ingresosBrutos.valor))",
                    alTocar: alTocar)
                if let delta = AdminHoyV2Vista.deltaDelPeriodo(resumen.ingresosBrutos) {
                    HStack(spacing: Esp.s) {
                        AdminChipDelta(delta: delta)
                        Text("vs. el periodo anterior")
                            .btRol(BtLetra.caption)
                            .foregroundStyle(noche.text2)
                    }
                }
                if hayVentas {
                    Chart(puntos) { (p: AdminPuntoGrafica) in
                        BarMark(x: .value("Día", p.id), y: .value("Ventas", p.valor))
                            .foregroundStyle(p.esUltimo ? noche.gold : noche.gold.opacity(0.45))
                            .cornerRadius(3)
                    }
                    .chartXAxis(.hidden)
                    .chartYAxis(.hidden)
                    .frame(height: 96)
                    .accessibilityHidden(true)
                } else {
                    Text("Todavía no hay ventas en este periodo.")
                        .btRol(BtLetra.callout)
                        .foregroundStyle(noche.text2)
                }
            }
        }
    }
}

// MARK: Por atender

/// Lo que espera a una persona: cada renglón abre su lista. Sin pendientes: «Todo al corriente».
struct AdminPorAtenderGrupo: View {
    @Environment(\.piel) private var piel
    let pendientes: AdminPendientes
    /// Con alertas arriba, «Todo al corriente» sería falso: solo se dice lo que sí es cierto (no hay órdenes que atender).
    var hayAlertas: Bool = false
    let alVerOrdenes: (AdminOrdenesConsulta) -> Void

    var body: some View {
        let filas: [AdminPorAtenderFila] = AdminHoyCalculo.porAtender(pendientes)
        if filas.isEmpty {
            HStack(spacing: Esp.s + 4) {
                IconoBT("ph_check_circle", tam: 22).foregroundStyle(piel.bt.success)
                Text(AdminHoyV2Vista.textoSinPendientes(hayAlertas: hayAlertas))
                    .btRol(BtLetra.bodyStrong)
                    .foregroundStyle(piel.bt.text1)
                Spacer(minLength: 0)
            }
            .padding(.horizontal, Esp.m)
            .frame(minHeight: BtTamano.fila)
            .background(piel.bt.surface2, in: RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous).stroke(piel.bt.hairline, lineWidth: 1))
            .accessibilityElement(children: .combine)
        } else {
            // Pantalla 11: renglones planos con su filete, sin la caja del grupo; el título dice cuántos hay.
            VStack(alignment: .leading, spacing: Esp.s) {
                AdminV2TituloGrupo(texto: "Por atender · \(filas.count)")
                VStack(spacing: 0) {
                    ForEach(Array(filas.enumerated()), id: \.offset) { indice, fila in
                        FilaBT(datos: datos(de: fila), divisor: indice < filas.count - 1)
                    }
                }
            }
        }
    }

    private func datos(de fila: AdminPorAtenderFila) -> DatosFila {
        let destino: AdminOrdenesConsulta? = fila.destino
        var d = DatosFila(titulo: fila.titulo)
        d.icono = fila.icono
        d.subtitulo = fila.detalle
        d.valor = Formato.entero(fila.cantidad)
        d.valorDestacado = true
        d.peligro = fila.tono == .peligro
        d.chevron = destino != nil
        if let destino {
            d.accion = { alVerOrdenes(destino) }
        }
        return d
    }
}

// MARK: Alertas (M4)

/// La tarjeta de Hoy: cuántas alertas hay y la más grave. Se toca para abrir la lista.
struct AdminAlertasTarjeta: View {
    @Environment(\.piel) private var piel
    let alertas: [AdminAlerta]
    let alAbrir: () -> Void

    private var tono: AdminTono {
        AdminHoyCalculo.peorSeveridad(alertas)?.tono ?? .neutro
    }

    var body: some View {
        let colores: BtColores = piel.bt
        let principal: AdminAlerta? = alertas.first
        Button(action: alAbrir) {
            VStack(alignment: .leading, spacing: Esp.s) {
                HStack(spacing: Esp.s) {
                    AdminV2Estado(
                        texto: alertas.count == 1 ? "1 alerta" : "\(alertas.count) alertas",
                        tono: tono)
                    Spacer(minLength: 0)
                    IconoBT("ph_caret_right", tam: 16).foregroundStyle(colores.text3)
                }
                if let principal {
                    Text(principal.titulo)
                        .btRol(BtLetra.bodyStrong)
                        .foregroundStyle(colores.text1)
                        .multilineTextAlignment(.leading)
                        .fixedSize(horizontal: false, vertical: true)
                    Text(principal.explicacion)
                        .btRol(BtLetra.callout)
                        .foregroundStyle(colores.text2)
                        .multilineTextAlignment(.leading)
                        .lineLimit(2)
                }
            }
            .padding(Esp.m)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(colores.surface2, in: RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous).stroke(colores.hairline, lineWidth: 1))
            .contentShape(Rectangle())
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityElement(children: .combine)
        .accessibilityHint("Abre la lista de alertas")
    }
}

/// Todas las alertas, la crítica primero: qué pasa, qué hacer y, si habla de un evento, un botón a sus órdenes.
struct AdminAlertasHoja: View {
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar
    let alertas: [AdminAlerta]
    let alVerOrdenes: (AdminOrdenesConsulta) -> Void
    @Environment(\.api) private var api
    /// La orden de un cobro repetido, abierta encima de la hoja de alertas.
    @State private var ordenAbierta: AdminOrdenFila?

    var body: some View {
        AdminHojaMarco(
            titulo: "Alertas",
            subtitulo: alertas.isEmpty ? nil : (alertas.count == 1 ? "1 sin resolver" : "\(alertas.count) sin resolver")
        ) {
            if alertas.isEmpty {
                EstadoVacioView(
                    icono: "ph_check_circle", titulo: "Sin alertas",
                    detalle: "Nada pide tu atención ahora. Si algo cambia, aparece aquí.",
                    color: piel.bt.success)
            } else {
                ForEach(alertas) { (alerta: AdminAlerta) in
                    tarjeta(alerta)
                }
            }
        }
        .sheet(item: $ordenAbierta) { (fila: AdminOrdenFila) in
            AdminOrdenDetalleView(fila: fila)
        }
    }

    /// Busca la fila de la orden por su folio y abre el detalle. Si no la puede leer, manda a Órdenes con el folio escrito (allí
    /// se ve el error y se puede reintentar).
    @MainActor
    private func abrir(_ cobro: AdminCobroRepetido) async {
        let consulta = AdminOrdenesConsulta(texto: cobro.folio)
        let pagina: AdminOrdenesPagina? = try? await api.get(
            AdminConsultas.rutaOrdenes,
            consulta: AdminConsultas.ordenes(consulta: consulta, cursor: nil),
            como: AdminOrdenesPagina.self)
        if let fila = pagina?.filas.first(where: { (f: AdminOrdenFila) -> Bool in f.id == cobro.ordenId }) {
            ordenAbierta = fila
        } else {
            cerrar()
            alVerOrdenes(consulta)
        }
    }

    private func tarjeta(_ alerta: AdminAlerta) -> some View {
        let colores: BtColores = piel.bt
        let destino: AdminOrdenesConsulta? = AdminHoyCalculo.destino(de: alerta)
        return VStack(alignment: .leading, spacing: Esp.s) {
            AdminV2Estado(texto: alerta.severidad.etiqueta, tono: alerta.severidad.tono)
            Text(alerta.titulo)
                .btRol(BtLetra.bodyStrong)
                .foregroundStyle(colores.text1)
                .fixedSize(horizontal: false, vertical: true)
            Text(alerta.explicacion)
                .btRol(BtLetra.callout)
                .foregroundStyle(colores.text2)
                .fixedSize(horizontal: false, vertical: true)
            if let sugerida = alerta.accionSugerida, !sugerida.isEmpty {
                Text("Qué hacer: \(sugerida)")
                    .btRol(BtLetra.callout)
                    .foregroundStyle(colores.text1)
                    .fixedSize(horizontal: false, vertical: true)
            }
            if let destino {
                BotonBT(titulo: "Ver las órdenes", estilo: .secundario, icono: "ph_receipt") {
                    cerrar()
                    alVerOrdenes(destino)
                }
            }
            if let cobro = AdminHoyCalculo.cobroRepetido(de: alerta) {
                BotonBT(titulo: "Abrir la orden", estilo: .secundario, icono: "ph_receipt") {
                    Task { await abrir(cobro) }
                }
            }
        }
        .padding(Esp.m)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(colores.surface2, in: RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous).stroke(colores.hairline, lineWidth: 1))
    }
}

// MARK: Las cifras

/// Órdenes, Boletos y Ticket promedio en un solo renglón, sin cajas (con letra de accesibilidad, una debajo de otra), y el Neto
/// debajo como renglón. Cada una abre su lista de órdenes ya filtrada, como las cuatro tarjetas de antes.
struct AdminKpisRejilla: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    let datos: [AdminKpiV2Dato]
    let alVerOrdenes: (AdminOrdenesConsulta) -> Void

    /// El orden de la maqueta; si el tablero no manda alguna, simplemente no sale.
    private var cifras: [AdminKpiV2Dato] {
        return ["ordenes", "boletos", "ticket"].compactMap { (clave: String) -> AdminKpiV2Dato? in
            datos.first(where: { (d: AdminKpiV2Dato) -> Bool in d.id == clave })
        }
    }

    private var neto: AdminKpiV2Dato? {
        return datos.first(where: { (d: AdminKpiV2Dato) -> Bool in d.id == "neto" })
    }

    var body: some View {
        let colores: BtColores = piel.bt
        let apilada: Bool = tamanoLetra.isAccessibilitySize
        let disposicion: AnyLayout = apilada
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: Esp.s))
            : AnyLayout(HStackLayout(alignment: .top, spacing: Esp.s))
        VStack(alignment: .leading, spacing: 0) {
            disposicion {
                ForEach(cifras) { (kpi: AdminKpiV2Dato) in
                    celda(kpi)
                }
            }
            .padding(.vertical, Esp.s)
            if let neto {
                Rectangle().fill(colores.hairline).frame(height: 1)
                filaDelNeto(neto)
            }
        }
        .overlay(alignment: .top) {
            Rectangle().fill(colores.hairline).frame(height: 1)
        }
    }

    private func celda(_ kpi: AdminKpiV2Dato) -> some View {
        let colores: BtColores = piel.bt
        return Button {
            alVerOrdenes(kpi.consulta)
        } label: {
            VStack(alignment: .leading, spacing: 2) {
                Text(kpi.valor)
                    .btRol(BtLetra.figure)
                    .foregroundStyle(colores.text1)
                    .lineLimit(1)
                    .minimumScaleFactor(0.6)
                Text(kpi.titulo)
                    .btRol(BtLetra.caption)
                    .foregroundStyle(colores.text2)
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
            }
            .frame(maxWidth: .infinity, minHeight: 56, alignment: .leading)
            .contentShape(Rectangle())
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(kpi.etiquetaAccesible)
        .accessibilityHint("Abre las órdenes de este periodo")
        .accessibilityAddTraits(.isButton)
    }

    private func filaDelNeto(_ kpi: AdminKpiV2Dato) -> some View {
        let colores: BtColores = piel.bt
        return Button {
            alVerOrdenes(kpi.consulta)
        } label: {
            HStack(spacing: Esp.s) {
                Text(kpi.titulo)
                    .btRol(BtLetra.body)
                    .foregroundStyle(colores.text2)
                Spacer(minLength: Esp.s)
                Text(kpi.valor)
                    .btRol(BtLetra.bodyStrong)
                    .foregroundStyle(colores.text1)
                    .lineLimit(1)
                    .minimumScaleFactor(0.7)
                IconoBT("ph_caret_right", tam: 16)
                    .foregroundStyle(colores.text3)
            }
            .frame(minHeight: BtTamano.fila)
            .contentShape(Rectangle())
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(kpi.etiquetaAccesible)
        .accessibilityHint("Abre las órdenes de este periodo")
        .accessibilityAddTraits(.isButton)
    }
}

// MARK: Canales

/// Una barra apilada con la parte de cada canal y, debajo, un renglón por canal que abre sus órdenes.
struct AdminCanalesV2: View {
    @Environment(\.piel) private var piel
    let canales: [AdminCanalIngreso]
    let periodo: AdminPeriodo
    let alVerOrdenes: (AdminOrdenesConsulta) -> Void

    private var matices: [BtMatiz] {
        [BtModulos.oro, BtModulos.azul, BtModulos.verde, BtModulos.violeta, BtModulos.coral, BtModulos.turquesa]
    }

    private func color(_ indice: Int) -> Color {
        matices[indice % matices.count].de(oscuro: piel.oscura)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: Esp.s) {
            AdminV2TituloGrupo(texto: "Por canal")
            // Pantalla 11: la barra y los renglones por canal, planos (sin la caja de antes).
            VStack(alignment: .leading, spacing: Esp.s) {
                barra
                VStack(spacing: 0) {
                    ForEach(Array(canales.enumerated()), id: \.element.id) { indice, canal in
                        fila(canal, color: color(indice))
                    }
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    private var barra: some View {
        GeometryReader { (geo: GeometryProxy) in
            HStack(spacing: 2) {
                ForEach(Array(canales.enumerated()), id: \.element.id) { indice, canal in
                    let parte: CGFloat = max(0, CGFloat(canal.porcentaje) / 100)
                    RoundedRectangle(cornerRadius: 3, style: .continuous)
                        .fill(color(indice))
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
            .buttonStyle(EstiloPresionado())
            .accessibilityElement(children: .combine)
            .accessibilityHint("Abre las órdenes de este canal")
        } else {
            contenido(canal, color: color)
                .accessibilityElement(children: .combine)
        }
    }

    private func contenido(_ canal: AdminCanalIngreso, color: Color) -> some View {
        HStack(spacing: Esp.s + 4) {
            Circle().fill(color).frame(width: 10, height: 10).accessibilityHidden(true)
            Text(canal.etiqueta)
                .btRol(BtLetra.body)
                .foregroundStyle(piel.bt.text1)
                .lineLimit(2)
                .multilineTextAlignment(.leading)
            Spacer(minLength: Esp.s)
            VStack(alignment: .trailing, spacing: 0) {
                Text(AdminHoyCalculo.pesos(canal.valor))
                    .btRol(BtLetra.bodyStrong)
                    .foregroundStyle(piel.bt.text1)
                    .lineLimit(1)
                Text(AdminFormato.porcentaje(canal.porcentaje))
                    .btRol(BtLetra.caption)
                    .foregroundStyle(piel.bt.text2)
                    .lineLimit(1)
            }
        }
        .frame(minHeight: 48)
        .contentShape(Rectangle())
    }
}

// MARK: Eventos en riesgo

/// Hasta tres eventos que van abajo de su ritmo, el más grave primero, y «Ver los N» si hay más.
struct AdminEventosEnRiesgo: View {
    @Environment(\.piel) private var piel
    let eventos: [AdminRitmoEvento]
    /// Los eventos completos, para el cartel (el ritmo de ventas no lo trae). Puede venir vacío.
    var catalogo: [AdminEvento] = []
    let alAbrir: (AdminRitmoEvento) -> Void
    let alVerEventos: () -> Void

    var body: some View {
        let enAlerta: [AdminRitmoEvento] = AdminRitmoLogica.eventosEnAlerta(eventos)
        if !enAlerta.isEmpty {
            let visibles: [AdminRitmoEvento] = Array(enAlerta.prefix(3))
            VStack(alignment: .leading, spacing: Esp.s) {
                AdminV2TituloGrupo(texto: "Eventos en riesgo")
                VStack(spacing: Esp.s) {
                    ForEach(visibles) { (evento: AdminRitmoEvento) in
                        fila(evento)
                    }
                }
                if enAlerta.count > visibles.count {
                    BotonBT(titulo: "Ver los \(enAlerta.count) eventos", estilo: .texto, accion: alVerEventos)
                }
            }
        }
    }

    private func fila(_ evento: AdminRitmoEvento) -> some View {
        let colores: BtColores = piel.bt
        let completo: AdminEvento? = catalogo.first(where: { (e: AdminEvento) -> Bool in e.id == evento.id })
        let critico: Bool = evento.riesgo == .critico
        let forma = RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous)
        return Button {
            alAbrir(evento)
        } label: {
            HStack(spacing: Esp.m) {
                AdminCartel(id: evento.id, titulo: evento.titulo, imagen: completo?.imagen, ancho: 48)
                VStack(alignment: .leading, spacing: 2) {
                    Text(evento.titulo)
                        .btRol(BtLetra.bodyStrong)
                        .foregroundStyle(colores.text1)
                        .multilineTextAlignment(.leading)
                        .lineLimit(2)
                    Text(detalle(evento))
                        .btRol(BtLetra.caption)
                        .foregroundStyle(critico ? colores.danger : colores.text2)
                        .multilineTextAlignment(.leading)
                        .lineLimit(3)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                IconoBT("ph_caret_right", tam: 16)
                    .foregroundStyle(colores.text3)
            }
            .padding(Esp.m)
            .frame(maxWidth: .infinity, minHeight: BtTamano.fila, alignment: .leading)
            .background(colores.surface1, in: forma)
            .overlay(forma.stroke(colores.hairline, lineWidth: 1))
            .contentShape(forma)
        }
        .buttonStyle(EstiloPresionado())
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
