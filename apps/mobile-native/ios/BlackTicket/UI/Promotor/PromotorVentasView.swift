import SwiftUI
import Charts

/// Un archivo CSV ya guardado en la carpeta temporal, listo para la hoja de compartir.
struct PromotorArchivoCSV: Identifiable {
    let id = UUID()
    let url: URL
}

/// Ventas del evento abierto: avance de venta, ingreso, cada zona, ventas por día y el CSV para compartir.
@MainActor
struct PromotorVentasView: View {
    @Environment(\.piel) private var piel
    @Environment(\.api) private var api

    let evento: PromotorEvento
    let eventos: PromotorEventosModelo
    let resumen: PromotorResumenModelo

    @State private var metrica: PromotorMetrica = .boletos
    @State private var preparando = false
    @State private var archivo: PromotorArchivoCSV?
    @State private var ultimaURL: URL?
    @State private var mensaje: MensajeHoja?

    var body: some View {
        ScrollView {
            VStack(spacing: 14) {
                PromotorAvisoRefresco(resumen: resumen)
                contenido
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 12)
        }
        .background(piel.fondo)
        .promotorVigilar(eventoId: evento.id, eventos: eventos, resumen: resumen)
        .hojaMensaje($mensaje)
        .sheet(item: $archivo, onDismiss: alCerrarHoja) { (elegido: PromotorArchivoCSV) in
            HojaCompartir(elementos: [elegido.url])
                .presentationDetents([.medium, .large])
        }
    }

    // MARK: Estados

    @ViewBuilder
    private var contenido: some View {
        if resumen.eventoId != evento.id {
            EstadoCargandoView(texto: "Cargando ventas…")
        } else {
            switch resumen.estado {
            case .inicial, .cargando:
                EstadoCargandoView(texto: "Cargando ventas…")
            case .fallo(let detalle, let sinSenal):
                EstadoErrorView(mensaje: detalle, sinSenal: sinSenal, reintentar: reintentar)
            case .listo(let datos):
                PromotorVentasContenido(
                    datos: datos,
                    metrica: $metrica,
                    preparando: preparando,
                    actualizado: resumen.actualizado,
                    refrescando: resumen.refrescando,
                    alCompartir: compartirCsv
                )
            }
        }
    }

    private func reintentar() {
        Task { @MainActor in
            await resumen.cargar(api: api, eventoId: evento.id)
        }
    }

    // MARK: CSV

    /// Baja el CSV (`promoter/events/:id/sales.csv`), lo deja en la carpeta temporal y abre la hoja de compartir.
    private func compartirCsv() {
        guard !preparando else { return }
        preparando = true
        let cliente = api
        let id = evento.id
        let slug = resumen.estado.valor?.evento.slug
        let titulo = evento.titulo
        Task { @MainActor in
            do {
                let url = try await PromotorExportador.prepararVentas(
                    api: cliente, eventoId: id, slug: slug, titulo: titulo
                )
                Haptica.exito()
                ultimaURL = url
                archivo = PromotorArchivoCSV(url: url)
            } catch {
                if !esCancelacion(error) {
                    Haptica.error()
                    mensaje = MensajeHoja.error(textoDeError(error), titulo: "No se pudo preparar el archivo")
                }
            }
            preparando = false
        }
    }

    private func textoDeError(_ error: Error) -> String {
        if let propio = error as? PromotorArchivoError { return propio.mensaje }
        return mensajeDe(error)
    }

    /// Al cerrar la hoja de compartir, el archivo se borra un poco después (AirDrop o Mail pueden seguir leyéndolo).
    private func alCerrarHoja() {
        if let url = ultimaURL {
            PromotorArchivos.borrarDespues(url)
            ultimaURL = nil
        }
    }
}

// MARK: Contenido con datos

private struct PromotorVentasContenido: View {
    let datos: PromotorResumen
    @Binding var metrica: PromotorMetrica
    let preparando: Bool
    let actualizado: Date?
    let refrescando: Bool
    let alCompartir: () -> Void

    var body: some View {
        VStack(spacing: 14) {
            PromotorActualizado(actualizado: actualizado, refrescando: refrescando)
            PromotorHeroVentas(totales: datos.totales)
            BotonPrincipal(
                titulo: "Compartir ventas (CSV)",
                icono: "square.and.arrow.up",
                cargando: preparando,
                accion: alCompartir
            )
            PromotorTituloSeccion("Por zona")
            PromotorZonasCard(zonas: datos.zonas)
            PromotorTituloSeccion("Ventas por día")
            PromotorGraficaDias(dias: datos.dias, metrica: $metrica)
        }
    }
}

// MARK: Tarjeta héroe

/// Tarjeta verde oscuro: boletos vendidos del aforo con barra, ingreso de boletos, órdenes, apartados y disponibles.
struct PromotorHeroVentas: View {
    @Environment(\.piel) private var piel
    let totales: PromotorTotales

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            vendidos
            separador
            ingreso
            separador
            cifrasChicas
        }
        .padding(20)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(piel.destacado, in: RoundedRectangle(cornerRadius: 24, style: .continuous))
    }

    private var separador: some View {
        Rectangle()
            .fill(piel.sobreDestacado.opacity(0.16))
            .frame(height: 1)
            .accessibilityHidden(true)
    }

    private var vendidos: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text("Boletos vendidos")
                .font(Tipografia.texto(14))
                .foregroundStyle(piel.sobreDestacado.opacity(0.8))
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text(Formato.entero(totales.vendidos))
                    .font(Tipografia.cifra(44, .heavy))
                    .foregroundStyle(piel.sobreDestacado)
                    .lineLimit(1)
                    .minimumScaleFactor(0.6)
                Text("de \(Formato.entero(totales.capacidad))")
                    .font(Tipografia.cifra(17, .semibold))
                    .foregroundStyle(piel.sobreDestacado.opacity(0.85))
                    .lineLimit(1)
                Spacer(minLength: 0)
                Text("\(totales.porcentajeVendido) %")
                    .font(Tipografia.cifra(22, .bold))
                    .foregroundStyle(PromotorColores.verdeClaro)
            }
            PromotorBarra(
                fraccion: totales.fraccionVendida,
                color: PromotorColores.verdeClaro,
                alto: 10,
                pista: piel.sobreDestacado.opacity(0.16)
            )
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(
            "Boletos vendidos: \(totales.vendidos) de \(totales.capacidad), \(totales.porcentajeVendido) por ciento."
        )
    }

    private var ingreso: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text("Ingreso de boletos")
                .font(Tipografia.texto(14))
                .foregroundStyle(piel.sobreDestacado.opacity(0.8))
            Text(Formato.moneda(totales.ingresoBoletos, centavos: false))
                .font(Tipografia.cifra(36, .heavy))
                .foregroundStyle(piel.sobreDestacado)
                .lineLimit(1)
                .minimumScaleFactor(0.6)
            Text("De las órdenes pagadas, con los descuentos ya restados. No incluye el cargo por servicio ni las cortesías.")
                .font(Tipografia.texto(12))
                .foregroundStyle(piel.sobreDestacado.opacity(0.75))
            if mostrarValorDeLista {
                Text("Los boletos vendidos, a precio de lista, valen \(Formato.moneda(totales.valorVendido, centavos: false)). No es dinero cobrado: cuenta también taquilla, ventas fuera de línea y cortesías.")
                    .font(Tipografia.texto(12))
                    .foregroundStyle(piel.sobreDestacado.opacity(0.75))
            }
        }
        .accessibilityElement(children: .combine)
    }

    /// El valor a precio de lista solo se enseña si cuenta una historia distinta al ingreso (taquilla, fuera de línea).
    private var mostrarValorDeLista: Bool {
        totales.valorVendido > 0 && abs(totales.valorVendido - totales.ingresoBoletos) >= 1
    }

    private var cifrasChicas: some View {
        HStack(alignment: .top, spacing: 12) {
            cifraChica("Órdenes", totales.ordenes)
            cifraChica("Apartados", totales.apartados)
            cifraChica("Disponibles", totales.disponibles)
        }
    }

    private func cifraChica(_ etiqueta: String, _ valor: Int) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(etiqueta)
                .font(Tipografia.texto(13))
                .foregroundStyle(piel.sobreDestacado.opacity(0.8))
            Text(Formato.entero(valor))
                .font(Tipografia.cifra(22, .bold))
                .foregroundStyle(piel.sobreDestacado)
                .lineLimit(1)
                .minimumScaleFactor(0.7)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
    }
}

// MARK: Por zona

struct PromotorZonasCard: View {
    @Environment(\.piel) private var piel
    let zonas: [PromotorZona]

    var body: some View {
        if zonas.isEmpty {
            Text("Este evento todavía no tiene zonas a la venta.")
                .font(Tipografia.texto(15))
                .foregroundStyle(piel.tintaSuave)
                .tarjeta(piel)
        } else {
            VStack(spacing: 12) {
                ForEach(zonas) { zona in
                    PromotorFilaZona(zona: zona)
                    if zona.id != zonas.last?.id {
                        PromotorSeparador()
                    }
                }
            }
            .tarjeta(piel)
        }
    }
}

struct PromotorFilaZona: View {
    @Environment(\.piel) private var piel
    let zona: PromotorZona

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(zona.nombre)
                        .font(Tipografia.texto(16, .semibold))
                        .foregroundStyle(piel.tinta)
                        .lineLimit(2)
                    Text("\(Formato.moneda(zona.precio, centavos: false)) c/u")
                        .font(Tipografia.texto(13))
                        .foregroundStyle(piel.tintaSuave)
                }
                Spacer(minLength: 8)
                Text(Formato.moneda(zona.ingreso, centavos: false))
                    .font(Tipografia.cifra(17, .bold))
                    .foregroundStyle(piel.tinta)
                    .lineLimit(1)
            }
            PromotorBarra(fraccion: zona.fraccionVendida, color: ColorModulo.verde)
            HStack(spacing: 8) {
                Text("\(Formato.entero(zona.vendidos)) de \(Formato.entero(zona.capacidad)) · \(zona.porcentajeVendido) %")
                    .font(Tipografia.texto(12))
                    .foregroundStyle(piel.tintaSuave)
                Spacer(minLength: 0)
                if zona.apartados > 0 {
                    Text("Apartados \(Formato.entero(zona.apartados))")
                        .font(Tipografia.texto(12))
                        .foregroundStyle(piel.tintaSuave)
                }
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(etiquetaAccesible)
    }

    private var etiquetaAccesible: String {
        let ingreso = Formato.moneda(zona.ingreso, centavos: false)
        return "\(zona.nombre). \(zona.vendidos) de \(zona.capacidad) boletos vendidos, \(zona.porcentajeVendido) por ciento. Ingreso \(ingreso)."
    }
}

// MARK: Ventas por día

struct PromotorGraficaDias: View {
    @Environment(\.piel) private var piel
    let dias: [PromotorDia]
    @Binding var metrica: PromotorMetrica

    private var puntos: [PromotorPuntoDia] {
        PromotorGrafica.puntos(dias: dias, metrica: metrica, limite: 30)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            if dias.isEmpty {
                Text("Todavía no hay ventas en los últimos 60 días.")
                    .font(Tipografia.texto(15))
                    .foregroundStyle(piel.tintaSuave)
            } else {
                selector
                grafica
                ultimosDias
                verTodos
            }
        }
        .tarjeta(piel)
    }

    private var selector: some View {
        Picker("Qué graficar", selection: $metrica) {
            ForEach(PromotorMetrica.allCases) { opcion in
                Text(opcion.titulo).tag(opcion)
            }
        }
        .pickerStyle(.segmented)
    }

    private var grafica: some View {
        Chart(puntos) { punto in
            BarMark(
                x: .value("Día", punto.fecha, unit: .day),
                y: .value(metrica.titulo, punto.valor)
            )
            .foregroundStyle(piel.acento)
        }
        .chartYAxis {
            AxisMarks(position: .leading)
        }
        .frame(height: 190)
        .accessibilityLabel("Gráfica de \(metrica.titulo.lowercased()) por día, últimos \(puntos.count) días con ventas")
    }

    /// Los últimos 7 días en renglones: la gráfica no se lee con VoiceOver y los números exactos ayudan a todos.
    private var ultimosDias: some View {
        VStack(spacing: 0) {
            ForEach(Array(dias.suffix(7).reversed())) { dia in
                PromotorFilaDia(dia: dia)
            }
        }
    }

    @ViewBuilder
    private var verTodos: some View {
        if dias.count > 7 {
            NavigationLink {
                PromotorDiasView(dias: dias)
            } label: {
                HStack {
                    Text("Ver los \(dias.count) días")
                        .font(Tipografia.texto(15, .semibold))
                        .foregroundStyle(piel.acento)
                    Spacer(minLength: 0)
                    Image(systemName: "chevron.right")
                        .font(.system(size: 13, weight: .semibold))
                        .foregroundStyle(piel.acento)
                        .accessibilityHidden(true)
                }
                .frame(minHeight: 44)
                .contentShape(Rectangle())
            }
            .buttonStyle(EstiloPresionado())
        }
    }
}

struct PromotorFilaDia: View {
    @Environment(\.piel) private var piel
    let dia: PromotorDia

    var body: some View {
        HStack(spacing: 12) {
            VStack(alignment: .leading, spacing: 2) {
                Text(PromotorFechas.etiquetaDia(dia.dia))
                    .font(Tipografia.texto(15, .medium))
                    .foregroundStyle(piel.tinta)
                Text("\(PromotorTexto.boletos(dia.boletos)) · \(PromotorTexto.ordenes(dia.ordenes))")
                    .font(Tipografia.texto(12))
                    .foregroundStyle(piel.tintaSuave)
            }
            Spacer(minLength: 8)
            Text(Formato.moneda(dia.ingreso, centavos: false))
                .font(Tipografia.cifra(16, .bold))
                .foregroundStyle(piel.tinta)
                .lineLimit(1)
        }
        .frame(minHeight: 44)
        .accessibilityElement(children: .combine)
    }
}

/// Todos los días con ventas (el servicio manda hasta 60), del más nuevo al más viejo.
struct PromotorDiasView: View {
    @Environment(\.piel) private var piel
    let dias: [PromotorDia]

    var body: some View {
        ScrollView {
            LazyVStack(spacing: 0) {
                ForEach(Array(dias.reversed())) { dia in
                    PromotorFilaDia(dia: dia)
                        .padding(.horizontal, 16)
                    PromotorSeparador()
                        .padding(.horizontal, 16)
                }
            }
            .padding(.vertical, 8)
        }
        .background(piel.fondo.ignoresSafeArea())
        .navigationTitle("Ventas por día")
        .navigationBarTitleDisplayMode(.inline)
    }
}
