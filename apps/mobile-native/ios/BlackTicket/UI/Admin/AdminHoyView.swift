import Charts
import SwiftUI

// Pestaña «Hoy»: lo vendido, comparado con el periodo anterior, ingresos por canal y el ritmo de
// venta de los próximos eventos. Se refresca sola cada 30 s mientras se ve.

@MainActor
struct AdminHoyView: View {
    let modelo: AdminHoyModelo
    /// Cambia a la pestaña de eventos («Ver eventos»).
    let alVerEventos: () -> Void

    @Environment(\.api) private var api
    @Environment(\.piel) private var piel
    @Environment(\.scenePhase) private var escena
    @Environment(SessionStore.self) private var sesion
    @State private var fichaAbierta: AdminEventoFicha?

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    cabecera
                    selectorPeriodo
                    contenido
                }
                .padding(.horizontal, 16)
                .padding(.top, 8)
                .padding(.bottom, 24)
            }
            .background(piel.fondo.ignoresSafeArea())
            .refreshable { await modelo.cargarTodo(api: api) }
            .toolbar(.hidden, for: .navigationBar)
            .task(id: AdminCicloID(activa: escena == .active, periodo: modelo.periodo)) {
                guard escena == .active else { return }
                await modelo.mantener(api: api)
            }
            .sheet(item: $fichaAbierta) { ficha in
                AdminEventoDetalleView(ficha: ficha)
            }
        }
    }

    // MARK: Cabecera

    private var nombrePila: String? {
        guard let completo = sesion.usuario?.firstName else { return nil }
        guard let primera = completo.split(separator: " ").first else { return nil }
        return String(primera)
    }

    private var tituloCabecera: String {
        if let nombre = nombrePila { return "Hola, \(nombre)" }
        return "Hoy"
    }

    private var cabecera: some View {
        HStack(alignment: .top, spacing: 12) {
            EncabezadoPantalla(titulo: tituloCabecera, subtitulo: sesion.usuario?.organizationName)
            estadoEnVivo
        }
    }

    @ViewBuilder private var estadoEnVivo: some View {
        if let hora = modelo.actualizadoEn {
            if modelo.resumen.aviso != nil {
                AdminIndicadorVivo(texto: "Sin señal · \(Formato.hora(hora))", color: piel.aviso)
            } else {
                AdminIndicadorVivo(texto: "En vivo · \(Formato.hora(hora))", color: piel.exito)
            }
        }
    }

    private var selectorPeriodo: some View {
        HStack(spacing: 8) {
            ForEach(AdminPeriodo.allCases) { periodo in
                AdminChip(titulo: periodo.titulo, activo: periodo == modelo.periodo, expandir: true) {
                    modelo.periodo = periodo
                }
            }
        }
    }

    // MARK: Contenido

    @ViewBuilder private var contenido: some View {
        if modelo.resumen.sinPermiso && modelo.ritmo.sinPermiso {
            AdminSinPermisoView()
        } else {
            bloqueResumen
            bloqueRitmo
        }
    }

    private var bloqueResumen: some View {
        AdminCargaView(
            pantalla: modelo.resumen,
            textoCargando: "Cargando ventas…",
            reintentar: { Task { await modelo.cargarTodo(api: api) } }
        ) { resumen in
            AdminResumenContenido(resumen: resumen, periodo: modelo.periodo)
        }
    }

    private var bloqueRitmo: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                AdminSeccionTitulo(titulo: "Ritmo de ventas")
                Spacer(minLength: 8)
                if modelo.ritmo.valor != nil {
                    BotonTexto(titulo: "Ver eventos", accion: alVerEventos)
                }
            }
            AdminCargaView(
                pantalla: modelo.ritmo,
                textoCargando: "Revisando eventos…",
                reintentar: { Task { await modelo.cargarTodo(api: api) } }
            ) { eventos in
                AdminRitmoLista(eventos: eventos) { evento in
                    fichaAbierta = AdminEventoFicha.combinar(evento: nil, ritmo: evento)
                }
            }
        }
    }
}

// MARK: Resumen del periodo

struct AdminResumenContenido: View {
    let resumen: AdminResumen
    let periodo: AdminPeriodo

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            AdminTarjetaVendido(resumen: resumen, periodo: periodo)
            AdminRejillaKpis(resumen: resumen, periodo: periodo)
            if !resumen.canales.isEmpty {
                AdminCanalesCard(canales: resumen.canales)
            }
            if let proyeccion = resumen.proyeccion, proyeccion.esExtrapolacion {
                AdminProyeccionCard(proyeccion: proyeccion)
            }
        }
    }
}

/// La tarjeta negra: lo vendido, boletos, comparación y las ventas en la gráfica.
struct AdminTarjetaVendido: View {
    @Environment(\.piel) private var piel
    let resumen: AdminResumen
    let periodo: AdminPeriodo

    private var puntos: [AdminPuntoGrafica] {
        AdminSerieLogica.puntos(de: resumen.serie, rango: resumen.rango, generadoEn: resumen.generadoEn)
    }

    private var lineaBoletos: String {
        let boletos = AdminFormato.boletos(resumen.boletos.enteroValor)
        let ordenes = resumen.ordenes.enteroValor
        let textoOrdenes = ordenes == 1 ? "1 orden" : "\(Formato.entero(ordenes)) órdenes"
        return "\(boletos) · \(textoOrdenes)"
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(periodo.tituloVendido)
                .font(Tipografia.texto(14, .semibold))
                .foregroundStyle(Marca.dorado)
            Text(Formato.moneda(resumen.ingresosBrutos.valor, centavos: false))
                .font(Tipografia.cifra(44, .heavy))
                .foregroundStyle(piel.sobreDestacado)
                .lineLimit(1)
                .minimumScaleFactor(0.6)
            Text(lineaBoletos)
                .font(Tipografia.texto(15, .medium))
                .foregroundStyle(piel.sobreDestacado)
            AdminVariacionView(kpi: resumen.ingresosBrutos, comparacion: periodo.comparacion, sobreOscuro: true)
            lineaAyer
            grafica
        }
        .padding(20)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(piel.destacado, in: RoundedRectangle(cornerRadius: 24, style: .continuous))
    }

    @ViewBuilder private var lineaAyer: some View {
        if periodo == .hoy, let ayer = resumen.ingresosBrutos.anteriorTexto(centavos: false),
           (resumen.ingresosBrutos.anterior ?? 0) > 0 {
            Text("Ayer, día completo: \(ayer)")
                .font(Tipografia.texto(13).monospacedDigit())
                .foregroundStyle(piel.sobreDestacado.opacity(0.75))
        }
    }

    @ViewBuilder private var grafica: some View {
        let lista = puntos
        if !lista.isEmpty {
            VStack(spacing: 4) {
                AdminGraficaBarras(
                    puntos: lista,
                    color: Marca.dorado,
                    textoSinDatos: resumen.sinVentas ? "Todavía no hay ventas en este periodo" : nil)
                HStack {
                    Text(lista.first?.etiqueta ?? "")
                    Spacer()
                    Text(periodo == .hoy ? "ahora" : (lista.last?.etiqueta ?? ""))
                }
                .font(Tipografia.texto(12))
                .foregroundStyle(piel.sobreDestacado.opacity(0.7))
            }
            .padding(.top, 12)
        }
    }
}

/// Mini-gráfica de barras con Swift Charts (parte del SDK de Apple).
struct AdminGraficaBarras: View {
    @Environment(\.piel) private var piel
    let puntos: [AdminPuntoGrafica]
    let color: Color
    var textoSinDatos: String? = nil
    var alto: CGFloat = 70

    private var techo: Double {
        var maximo: Double = 0
        for punto in puntos { maximo = max(maximo, punto.valor) }
        return max(maximo, 1)
    }

    private var valorAccesible: String {
        var suma: Double = 0
        for punto in puntos { suma += punto.valor }
        return "Total \(Formato.moneda(suma, centavos: false)) en \(puntos.count) periodos"
    }

    var body: some View {
        Chart(puntos) { punto in
            BarMark(
                x: .value("Periodo", String(punto.id)),
                y: .value("Ventas", punto.valor),
                width: .ratio(0.7)
            )
            .foregroundStyle(punto.esUltimo ? color : color.opacity(0.55))
            .cornerRadius(2)
        }
        .chartXAxis(.hidden)
        .chartYAxis(.hidden)
        .chartYScale(domain: 0.0...techo)
        .frame(height: alto)
        .overlay {
            if let texto = textoSinDatos {
                Text(texto)
                    .font(Tipografia.texto(13))
                    .foregroundStyle(piel.sobreDestacado.opacity(0.85))
                    .multilineTextAlignment(.center)
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Gráfica de ventas")
        .accessibilityValue(valorAccesible)
    }
}

/// Órdenes, boletos, pagos aprobados, ticket promedio e ingresos netos.
struct AdminRejillaKpis: View {
    let resumen: AdminResumen
    let periodo: AdminPeriodo

    private var columnas: [GridItem] {
        [GridItem(.flexible(), spacing: 12), GridItem(.flexible(), spacing: 12)]
    }

    var body: some View {
        LazyVGrid(columns: columnas, spacing: 12) {
            AdminKpiTile(
                icono: "doc.text.fill", color: ColorModulo.azul, titulo: "Órdenes",
                valor: resumen.ordenes.valorTexto(), kpi: resumen.ordenes, comparacion: periodo.comparacion)
            AdminKpiTile(
                icono: "ticket.fill", color: ColorModulo.morado, titulo: "Boletos",
                valor: resumen.boletos.valorTexto(), kpi: resumen.boletos, comparacion: periodo.comparacion)
            if let pagos = resumen.pagosAprobados {
                AdminKpiTile(
                    icono: "checkmark.seal.fill", color: ColorModulo.verde, titulo: "Pagos aprobados",
                    valor: pagos.valorTexto(), kpi: pagos, comparacion: periodo.comparacion)
            }
            if let promedio = resumen.ticketPromedio {
                AdminKpiTile(
                    icono: "tag.fill", color: ColorModulo.ambar, titulo: "Ticket promedio",
                    valor: promedio.valorTexto(centavos: true), kpi: promedio, comparacion: periodo.comparacion)
            }
            if let netos = resumen.ingresosNetos {
                AdminKpiTile(
                    icono: "banknote.fill", color: ColorModulo.turquesa, titulo: "Ingresos netos",
                    valor: netos.valorTexto(), kpi: netos, comparacion: periodo.comparacion)
            }
        }
    }
}

/// Ingresos por canal de venta, de mayor a menor.
struct AdminCanalesCard: View {
    @Environment(\.piel) private var piel
    let canales: [AdminCanalIngreso]

    private var colores: [Color] {
        [ColorModulo.azul, ColorModulo.morado, ColorModulo.verde, ColorModulo.ambar,
         ColorModulo.coral, ColorModulo.turquesa, ColorModulo.oro]
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            AdminSeccionTitulo(titulo: "Ingresos por canal")
            ForEach(Array(canales.enumerated()), id: \.element.id) { indice, canal in
                filaCanal(canal, color: colores[indice % colores.count])
            }
        }
        .tarjeta(piel)
    }

    private func filaCanal(_ canal: AdminCanalIngreso, color: Color) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text(canal.etiqueta)
                    .font(Tipografia.texto(15, .semibold))
                    .foregroundStyle(piel.tinta)
                Spacer(minLength: 8)
                Text(Formato.moneda(canal.valor, centavos: false))
                    .font(Tipografia.cifra(15))
                    .foregroundStyle(piel.tinta)
                Text(Formato.porcentaje(canal.porcentaje, decimales: 0))
                    .font(Tipografia.cifra(13, .semibold))
                    .foregroundStyle(piel.tintaSuave)
                    .frame(width: 52, alignment: .trailing)
            }
            AdminBarraAvance(avance: canal.porcentaje / 100, color: color)
        }
        .accessibilityElement(children: .combine)
    }
}

/// Proyección al cierre del periodo. Solo sale cuando el servidor de verdad extrapola.
struct AdminProyeccionCard: View {
    @Environment(\.piel) private var piel
    let proyeccion: AdminProyeccion

    var body: some View {
        HStack(spacing: 12) {
            IconoCuadro(sistema: "chart.line.uptrend.xyaxis", color: ColorModulo.turquesa, lado: 40)
            VStack(alignment: .leading, spacing: 2) {
                Text("Proyección al cierre")
                    .font(Tipografia.texto(14, .semibold))
                    .foregroundStyle(piel.tintaSuave)
                Text(Formato.moneda(proyeccion.ingresos, centavos: false))
                    .font(Tipografia.cifra(22))
                    .foregroundStyle(piel.tinta)
                Text("\(AdminFormato.boletos(proyeccion.boletos)) con el ritmo de estos \(proyeccion.diasTranscurridos) días")
                    .font(Tipografia.texto(13))
                    .foregroundStyle(piel.tintaSuave)
            }
            Spacer(minLength: 0)
        }
        .tarjeta(piel)
        .accessibilityElement(children: .combine)
    }
}

// MARK: Ritmo de ventas

/// La alerta de eventos atrasados y los próximos eventos con su avance.
struct AdminRitmoLista: View {
    @Environment(\.piel) private var piel
    let eventos: [AdminRitmoEvento]
    let abrir: (AdminRitmoEvento) -> Void

    var body: some View {
        let alertas = AdminRitmoLogica.eventosEnAlerta(eventos)
        let proximos = Array(AdminRitmoLogica.proximos(eventos).prefix(5))
        VStack(alignment: .leading, spacing: 12) {
            if let peor = alertas.first {
                alerta(peor, total: alertas.count)
            }
            if proximos.isEmpty {
                EstadoVacioView(
                    icono: "calendar", titulo: "Sin eventos próximos",
                    detalle: "Cuando haya un evento a la venta, aquí verás cómo va.",
                    color: ColorModulo.morado)
                    .tarjeta(piel)
            } else {
                filas(proximos)
            }
        }
    }

    private func alerta(_ peor: AdminRitmoEvento, total: Int) -> some View {
        let titulo = peor.riesgo == .critico
            ? "\(peor.titulo) va muy abajo de su meta"
            : "\(peor.titulo) va abajo de su meta"
        var detalle = "Lleva \(AdminFormato.fraccion(peor.ritmoReal)) del aforo vendido y por la fecha debería ir en \(AdminFormato.fraccion(peor.ritmoEsperado))."
        if total > 1 { detalle += " Y \(total - 1) más van igual." }
        return Button {
            abrir(peor)
        } label: {
            HStack(alignment: .top, spacing: 12) {
                Image(systemName: peor.riesgo.icono)
                    .font(.system(size: 24, weight: .semibold))
                    .foregroundStyle(piel.aviso)
                VStack(alignment: .leading, spacing: 3) {
                    Text(titulo)
                        .font(Tipografia.texto(16, .bold))
                        .foregroundStyle(piel.tinta)
                        .multilineTextAlignment(.leading)
                    Text(detalle)
                        .font(Tipografia.texto(14))
                        .foregroundStyle(piel.tintaSuave)
                        .multilineTextAlignment(.leading)
                }
                Spacer(minLength: 0)
                Image(systemName: "chevron.right")
                    .font(.system(size: 13, weight: .semibold))
                    .foregroundStyle(piel.tintaSuave)
            }
            .padding(14)
            .frame(maxWidth: .infinity, minHeight: 72, alignment: .leading)
            .background(piel.aviso.opacity(0.14), in: RoundedRectangle(cornerRadius: 16, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).stroke(piel.aviso, lineWidth: 1))
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityHint("Abre el detalle del evento")
    }

    private func filas(_ lista: [AdminRitmoEvento]) -> some View {
        VStack(spacing: 0) {
            ForEach(Array(lista.enumerated()), id: \.element.id) { indice, evento in
                if indice > 0 {
                    Divider().overlay(piel.borde).padding(.horizontal, 16)
                }
                AdminFilaRitmo(evento: evento) { abrir(evento) }
            }
        }
        .background(piel.superficie, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).stroke(piel.borde, lineWidth: 1))
    }
}

struct AdminFilaRitmo: View {
    @Environment(\.piel) private var piel
    let evento: AdminRitmoEvento
    let accion: () -> Void

    private var color: Color { evento.riesgo.tono.color(piel) }

    private var subtitulo: String {
        let fecha = Formato.fechaHora(evento.inicia)
        return "\(fecha) · \(AdminFormato.cuandoEmpieza(dias: evento.diasParaEvento))"
    }

    private var ocupacion: String { Formato.porcentaje(evento.ocupacion, decimales: 0) }

    var body: some View {
        Button(action: accion) {
            VStack(alignment: .leading, spacing: 8) {
                HStack(alignment: .firstTextBaseline, spacing: 10) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(evento.titulo)
                            .font(Tipografia.texto(16, .semibold))
                            .foregroundStyle(piel.tinta)
                            .lineLimit(1)
                        Text(subtitulo)
                            .font(Tipografia.texto(13))
                            .foregroundStyle(piel.tintaSuave)
                            .lineLimit(1)
                    }
                    Spacer(minLength: 8)
                    Text(ocupacion)
                        .font(Tipografia.cifra(22))
                        .foregroundStyle(color)
                }
                AdminBarraAvance(avance: evento.avance, esperado: evento.capacidad > 0 ? evento.ritmoEsperado : nil, color: color)
                HStack(spacing: 6) {
                    Image(systemName: evento.riesgo.icono)
                        .font(.system(size: 12, weight: .semibold))
                        .foregroundStyle(color)
                    Text(evento.capacidad > 0 ? evento.riesgo.etiquetaCorta : "Sin boletos a la venta")
                        .font(Tipografia.texto(12, .semibold))
                        .foregroundStyle(color)
                    Spacer(minLength: 0)
                }
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 12)
            .frame(maxWidth: .infinity, minHeight: 76, alignment: .leading)
            .contentShape(Rectangle())
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityLabel("\(evento.titulo). \(ocupacion) vendido. \(evento.riesgo.etiqueta)")
        .accessibilityHint("Abre el detalle del evento")
    }
}
