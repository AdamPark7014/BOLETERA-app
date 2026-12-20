import SwiftUI
import Charts

/// Un CSV de ventas ya guardado en la carpeta temporal, listo para el botón de compartir (`ShareLink`).
struct PromotorArchivoListo: Identifiable, Equatable {
    let id = UUID()
    let url: URL
    let nombre: String
}

/// Ventas del evento abierto: avance de venta, ingreso, cada zona (de la que más dejó a la que menos), ritmo de venta,
/// ventas por día y el CSV para compartir. El porcentaje sale de `Formato.pct`, igual que en el admin.
@MainActor
struct PromotorVentasView: View {
    @Environment(\.piel) private var piel
    @Environment(\.api) private var api
    @Environment(\.scenePhase) private var fase

    let evento: PromotorEvento
    let eventos: PromotorEventosModelo
    let resumen: PromotorResumenModelo

    /// Ventas por tipo de comprador: se piden solo con Ventas a la vista y se refrescan junto con el resumen.
    @State private var tipos = PromotorTiposModelo()
    @State private var metrica: PromotorMetrica = .boletos
    @State private var preparando = false
    @State private var archivo: PromotorArchivoListo?
    @State private var mensaje: MensajeHoja?
    /// «Operación del evento» (venta en vivo, avísame, lista de espera, meta, cupones, exportar) y «Estado de cuenta».
    @State private var operacionAbierta = false
    @State private var estadoDeCuentaAbierto = false
    /// Ancho de la zona de contenido: hasta que se mide se supone un teléfono de pie (una columna).
    @State private var ancho: CGFloat = 390

    var body: some View {
        ScrollView {
            VStack(spacing: 14) {
                PromotorAvisoRefresco(resumen: resumen)
                contenido
                if resumen.eventoId == evento.id, resumen.estado.valor != nil {
                    masDelEvento
                }
            }
            .padding(.horizontal, 16)
            .padding(.top, 12)
            .padding(.bottom, 24)
            .columnaCentrada(maximo: PromotorMedidas.anchoMaximo)
        }
        .background(piel.fondo)
        .background(
            GeometryReader { (geo: GeometryProxy) in
                Color.clear.preference(key: PromotorAnchoClave.self, value: geo.size.width)
            }
        )
        .onPreferenceChange(PromotorAnchoClave.self) { (nuevo: CGFloat) in
            if nuevo > 0 && nuevo != ancho { ancho = nuevo }
        }
        .promotorVigilar(eventoId: evento.id, eventos: eventos, resumen: resumen, tambien: recargarTipos)
        .task(id: "\(evento.id)|\(fase == .active)") {
            // Con la app en segundo plano no se pide nada; al volver se pide de inmediato y sigue cada 30 s.
            guard fase == .active else { return }
            await tipos.vigilar(api: api, eventoId: evento.id)
        }
        .hojaMensaje($mensaje)
        .sheet(isPresented: $operacionAbierta) {
            AdminOperacionEventoHoja(eventoId: evento.id, titulo: evento.titulo)
        }
        .sheet(isPresented: $estadoDeCuentaAbierto) {
            PromotorEstadoCuentaView(eventoId: evento.id, titulo: evento.titulo)
        }
        .onChange(of: evento.id) { _, _ in
            // Otro evento: el archivo del anterior ya no sirve.
            soltarArchivo()
        }
        .onDisappear { soltarArchivo() }
    }

    // MARK: Más sobre el evento

    /// Dos entradas debajo de las ventas: lo que se maneja del evento y su estado de cuenta.
    private var masDelEvento: some View {
        var operacion = DatosFila(titulo: "Operación del evento")
        operacion.icono = "ph_sliders_horizontal"
        operacion.subtitulo = "Venta en vivo, avísame, lista de espera, meta, cupones y archivos"
        operacion.subtituloCompleto = true
        operacion.accion = { operacionAbierta = true }
        var estado = DatosFila(titulo: "Estado de cuenta")
        estado.icono = "ph_bank"
        estado.subtitulo = "Cobrado, descuentos, reserva y neto, para compartir"
        estado.subtituloCompleto = true
        estado.accion = { estadoDeCuentaAbierto = true }
        return GrupoBT(titulo: "Más sobre este evento", filas: [operacion, estado])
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
                    tipos: tipos,
                    eventoId: evento.id,
                    titulo: evento.titulo,
                    dosColumnas: PromotorMedidas.usaDosColumnas(ancho: ancho),
                    metrica: $metrica,
                    preparando: preparando,
                    archivo: archivo,
                    actualizado: resumen.actualizado,
                    refrescando: resumen.refrescando,
                    alActualizar: reintentar,
                    alPrepararCsv: prepararCsv
                )
            }
        }
    }

    private func reintentar() {
        Task { @MainActor in
            await resumen.cargar(api: api, eventoId: evento.id)
            await recargarTipos()
        }
    }

    /// Al jalar o tocar «Actualizar» también se vuelven a pedir los tipos de comprador.
    private func recargarTipos() async {
        await tipos.cargar(api: api, eventoId: evento.id)
    }

    // MARK: CSV

    /// Baja el CSV (`promoter/events/:id/sales.csv`) a la carpeta temporal. Después aparece «Archivo listo» con el botón
    /// de compartir de iOS (en dos pasos para que el archivo ya exista cuando la persona elige a dónde mandarlo).
    private func prepararCsv() {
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
                soltarArchivo()
                archivo = PromotorArchivoListo(url: url, nombre: url.lastPathComponent)
                // Sin hoja que avise cuándo se cerró: el archivo temporal se borra solo pasado un rato.
                PromotorArchivos.borrarDespues(url, segundos: 600)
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

    /// Borra el archivo anterior (si lo hay) y deja la pantalla sin «Archivo listo».
    private func soltarArchivo() {
        if let actual = archivo {
            PromotorArchivos.borrarDespues(actual.url, segundos: 120)
            archivo = nil
        }
    }
}

// MARK: Contenido con datos

private struct PromotorVentasContenido: View {
    let datos: PromotorResumen
    let tipos: PromotorTiposModelo
    let eventoId: String
    let titulo: String
    /// iPad y teléfono acostado: el héroe a un lado y zonas y ritmo al otro (PR-03).
    let dosColumnas: Bool
    @Binding var metrica: PromotorMetrica
    let preparando: Bool
    let archivo: PromotorArchivoListo?
    let actualizado: Date?
    let refrescando: Bool
    let alActualizar: () -> Void
    let alPrepararCsv: () -> Void

    var body: some View {
        VStack(spacing: 14) {
            // «Actualizar» a mano también en Ventas, igual que en Entradas (PR-09).
            PromotorActualizado(actualizado: actualizado, refrescando: refrescando, alActualizar: alActualizar)
            if dosColumnas {
                // Ronda 7 (PR3-02): a la izquierda el héroe, su nota y el ritmo; a la derecha las zonas y los tipos. Antes el
                // ritmo iba a la derecha y la columna del héroe quedaba con la mitad vacía en iPad.
                HStack(alignment: .top, spacing: 16) {
                    VStack(spacing: 14) {
                        PromotorHeroVentas(totales: datos.totales)
                        notaDeDinero
                        ritmoDeVenta
                    }
                    .frame(maxWidth: .infinity)
                    VStack(spacing: 14) {
                        zonasYTipos
                    }
                    .frame(maxWidth: .infinity)
                }
            } else {
                PromotorHeroVentas(totales: datos.totales)
                notaDeDinero
                zonasYTipos
                ritmoDeVenta
            }
            PromotorTituloSeccion("Ventas por día")
            PromotorGraficaDias(dias: datos.dias, metrica: $metrica)
            PromotorCompartirVentas(
                titulo: titulo,
                slug: datos.evento.slug,
                totales: datos.totales,
                preparando: preparando,
                archivo: archivo,
                alPrepararCsv: alPrepararCsv)
        }
    }

    @ViewBuilder
    private var notaDeDinero: some View {
        if let nota = PromotorNotaDinero.texto(totales: datos.totales) {
            BannerAviso(texto: nota, tipo: .info, tamano: 13)
        }
    }

    @ViewBuilder
    private var zonasYTipos: some View {
        PromotorTituloSeccion("Por zona")
        PromotorZonasCard(zonas: datos.zonas)
        // Adulto, niño, INAPAM…: solo con dos tipos o más y con ventas (ver `PromotorTiposSeccion`).
        PromotorTiposSeccion(modelo: tipos, eventoId: eventoId)
    }

    @ViewBuilder
    private var ritmoDeVenta: some View {
        PromotorTituloSeccion("Ritmo de venta")
        PromotorRitmoCard(
            dias: datos.dias,
            faltan: max(0, datos.totales.capacidad - datos.totales.vendidos),
            empieza: datos.evento.empieza,
            vendidos: datos.totales.vendidos)
    }
}

// MARK: Tarjeta héroe

/// Tarjeta verde oscuro: boletos vendidos del aforo con barra, ingreso de boletos, órdenes, apartados y disponibles.
struct PromotorHeroVentas: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoLetra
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
            // PR7-02: con letra grande el porcentaje baja debajo de «12 de 60» (una línea con las dos cifras) y «20 %» nunca se
            // parte; con letra normal va a la derecha si cabe (`ViewThatFits`) y, si no, también debajo.
            if PromotorLetraGrande.porcentajeDebajoDeVendidos(letraGrande: Adaptable.esLetraGrande(tamanoLetra)) {
                vendidosApilados
            } else {
                ViewThatFits(in: .horizontal) {
                    vendidosEnFila
                    vendidosApilados
                }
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

    private var cifraVendidos: some View {
        Text(Formato.entero(totales.vendidos))
            .font(Tipografia.cifra(44, .heavy))
            .foregroundStyle(piel.sobreDestacado)
            .lineLimit(1)
            .minimumScaleFactor(0.6)
    }

    private var deCapacidad: some View {
        Text("de \(Formato.entero(totales.capacidad))")
            .font(Tipografia.cifra(17, .semibold))
            .foregroundStyle(piel.sobreDestacado.opacity(0.85))
            .lineLimit(1)
            .fixedSize(horizontal: true, vertical: false)
    }

    private var porcentajeVendido: some View {
        Text(PromotorLetraGrande.sinCorteDeLinea(Formato.pctTexto(totales.porcentajeVendido)))
            .font(Tipografia.cifra(22, .bold))
            .foregroundStyle(PromotorColores.verdeClaro)
            .lineLimit(1)
            .fixedSize(horizontal: true, vertical: false)
    }

    /// «12 de 60» y el porcentaje a la derecha, en un renglón; cada cifra a su ancho natural para que `ViewThatFits` la descarte si no
    /// cabe.
    private var vendidosEnFila: some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            cifraVendidos.fixedSize(horizontal: true, vertical: false)
            deCapacidad
            Spacer(minLength: 0)
            porcentajeVendido
        }
    }

    /// «12 de 60» en una línea y el porcentaje debajo. Si ni así cabe, la cifra grande se encoge (hasta 0.6) y «de 60» no se corta.
    private var vendidosApilados: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                cifraVendidos
                deCapacidad
            }
            porcentajeVendido
        }
    }

    private var ingreso: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text("Ingreso de boletos")
                .font(Tipografia.texto(14))
                .foregroundStyle(piel.sobreDestacado.opacity(0.8))
            Text(Formato.pesos(totales.ingresoBoletos))
                .font(Tipografia.cifra(36, .heavy))
                .foregroundStyle(piel.sobreDestacado)
                .lineLimit(1)
                .minimumScaleFactor(0.6)
            Text("De las órdenes pagadas, con los descuentos ya restados. No incluye el cargo por servicio ni las cortesías.")
                .font(Tipografia.texto(12))
                .foregroundStyle(piel.sobreDestacado.opacity(0.75))
            if mostrarValorDeLista {
                Text("Los boletos vendidos, a precio de lista, valen \(Formato.pesos(totales.valorVendido)). No es dinero cobrado: cuenta también taquilla, ventas fuera de línea y cortesías.")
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

    /// Letra normal: tres columnas. Letra grande: un renglón por cifra, etiqueta arriba y valor abajo; en columnas
    /// «Apartados» y «Disponibles» se partían a media palabra (PR-02).
    @ViewBuilder
    private var cifrasChicas: some View {
        if Adaptable.esLetraGrande(tamanoLetra) {
            VStack(alignment: .leading, spacing: 12) {
                filaChica("Órdenes", totales.ordenes)
                filaChica("Apartados", totales.apartados)
                filaChica("Disponibles", totales.disponibles)
            }
        } else {
            HStack(alignment: .top, spacing: 12) {
                cifraChica("Órdenes", totales.ordenes)
                cifraChica("Apartados", totales.apartados)
                cifraChica("Disponibles", totales.disponibles)
            }
        }
    }

    private func filaChica(_ etiqueta: String, _ valor: Int) -> some View {
        EtiquetaValorBT {
            Text(etiqueta)
                .font(Tipografia.texto(14))
                .foregroundStyle(piel.sobreDestacado.opacity(0.8))
        } valor: {
            Text(Formato.entero(valor))
                .font(Tipografia.cifra(22, .bold))
                .foregroundStyle(piel.sobreDestacado)
                .lineLimit(1)
        }
        .accessibilityElement(children: .combine)
    }

    private func cifraChica(_ etiqueta: String, _ valor: Int) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(etiqueta)
                .font(Tipografia.texto(13))
                .foregroundStyle(piel.sobreDestacado.opacity(0.8))
                .lineLimit(1)
                .minimumScaleFactor(0.8)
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

/// Las zonas de la que más dinero dejó a la que menos. Con más de 5, se ven las primeras y un botón «Ver las N zonas».
struct PromotorZonasCard: View {
    @Environment(\.piel) private var piel
    let zonas: [PromotorZona]
    @State private var verTodas = false

    var body: some View {
        if zonas.isEmpty {
            Text("Este evento todavía no tiene zonas a la venta.")
                .font(Tipografia.texto(15))
                .foregroundStyle(piel.tintaSuave)
                .frame(maxWidth: .infinity, alignment: .leading)
                .tarjeta(piel)
        } else {
            let visibles = PromotorZonasOrden.visibles(zonas, verTodas: verTodas)
            // PR6-06: el color de cada barra sale de TODAS las zonas (no solo de las visibles), con la regla del mapa.
            let colores: [String: UInt32] = PromotorColoresZona.colores(zonas)
            VStack(spacing: 12) {
                ForEach(visibles) { (zona: PromotorZona) in
                    PromotorFilaZona(zona: zona, colorHex: colores[zona.id])
                    if zona.id != visibles.last?.id {
                        PromotorSeparador()
                    }
                }
                if let titulo = PromotorZonasOrden.textoDelBoton(total: zonas.count, verTodas: verTodas) {
                    PromotorSeparador()
                    Button {
                        withAnimation(.easeInOut(duration: 0.2)) { verTodas.toggle() }
                    } label: {
                        HStack {
                            Text(titulo)
                                .font(Tipografia.texto(15, .semibold))
                                .foregroundStyle(piel.acento)
                            Spacer(minLength: 0)
                            Image(systemName: verTodas ? "chevron.up" : "chevron.down")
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
            .tarjeta(piel)
        }
    }
}

struct PromotorFilaZona: View {
    @Environment(\.piel) private var piel
    let zona: PromotorZona
    /// El color de la barra (el del mapa del comprador); sin él, el verde del promotor.
    var colorHex: UInt32? = nil

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(zona.nombre)
                        .font(Tipografia.texto(16, .semibold))
                        .foregroundStyle(piel.tinta)
                        .lineLimit(2)
                    Text("\(Formato.pesos(zona.precio)) c/u")
                        .font(Tipografia.texto(13))
                        .foregroundStyle(piel.tintaSuave)
                }
                Spacer(minLength: 8)
                Text(Formato.pesos(zona.ingreso))
                    .font(Tipografia.cifra(17, .bold))
                    .foregroundStyle(piel.tinta)
                    .lineLimit(1)
            }
            if let colorHex {
                PromotorBarra(
                    fraccion: zona.fraccionVendida,
                    color: Color(hex: colorHex),
                    alto: 10,
                    contorno: Color(hex: PromotorColoresZona.contorno(de: colorHex)))
            } else {
                PromotorBarra(fraccion: zona.fraccionVendida, color: ColorModulo.verde)
            }
            HStack(spacing: 8) {
                Text(PromotorTextoLinea.pegarSeparadores("\(Formato.entero(zona.vendidos)) de \(Formato.entero(zona.capacidad)) · \(Formato.pctTexto(zona.porcentajeVendido))"))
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
        let ingreso = Formato.pesos(zona.ingreso)
        return "\(zona.nombre). \(zona.vendidos) de \(zona.capacidad) boletos vendidos, \(zona.porcentajeVendido) por ciento. Ingreso \(ingreso)."
    }
}

// MARK: Ritmo de venta

/// Cuántos boletos se vendieron hoy hasta ahora, ayer y en promedio por día la última semana, y en cuántos días se
/// vendería lo que falta si sigue así.
struct PromotorRitmoCard: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    let dias: [PromotorDia]
    let faltan: Int
    let empieza: String?
    /// Todos los boletos vendidos del evento: la misma cifra de la tarjeta de arriba (PR6-01).
    let vendidos: Int

    var body: some View {
        let ahora = Date()
        // PR6-01: el ritmo y lo que dice la tarjeta salen de `PromotorRitmoUnico`: nunca «no hay ventas» junto a «12 boletos
        // vendidos». Solo con días anteriores se comparan Ayer y el promedio; con solo ventas de hoy se enseña «Hoy hasta ahora»
        // y una línea que dice que aún no hay con qué comparar.
        let ritmo = PromotorRitmoUnico.ritmo(dias: dias, ahora: ahora)
        let estado = PromotorRitmoUnico.estado(ritmo, vendidos: vendidos)
        VStack(alignment: .leading, spacing: 12) {
            if PromotorRitmoUnico.mostrarAyerYPromedio(estado) {
                if Adaptable.esLetraGrande(tamanoLetra) {
                    // Letra grande: una cifra por renglón, sin partir las etiquetas.
                    VStack(alignment: .leading, spacing: 12) {
                        dato("Hoy hasta ahora", Formato.entero(ritmo.hoy))
                        dato("Ayer", Formato.entero(ritmo.ayer))
                        dato("Promedio 7 días", PromotorRitmoLogica.textoPromedio(ritmo.promedio7))
                    }
                } else {
                    HStack(alignment: .top, spacing: 12) {
                        dato("Hoy hasta ahora", Formato.entero(ritmo.hoy))
                        dato("Ayer", Formato.entero(ritmo.ayer))
                        dato("Promedio 7 días", PromotorRitmoLogica.textoPromedio(ritmo.promedio7))
                    }
                }
            } else if PromotorRitmoUnico.mostrarHoy(estado) {
                dato("Hoy hasta ahora", Formato.entero(ritmo.hoy))
            }
            if let linea = PromotorRitmoUnico.linea(estado) {
                Text(linea)
                    .font(Tipografia.texto(14))
                    .foregroundStyle(piel.tintaSuave)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier("promotor-ritmo-linea")
            } else if let frase = PromotorRitmoLogica.frase(
                faltan: faltan, promedio: ritmo.promedio7, empieza: empieza, ahora: ahora) {
                Text(frase)
                    .font(Tipografia.texto(14))
                    .foregroundStyle(piel.tintaSuave)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .tarjeta(piel)
    }

    private func dato(_ etiqueta: String, _ valor: String) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(etiqueta)
                .font(Tipografia.texto(12))
                .foregroundStyle(piel.tintaSuave)
                .lineLimit(2)
            Text(valor)
                .font(Tipografia.cifra(24, .bold))
                .foregroundStyle(piel.tinta)
                .lineLimit(1)
                .minimumScaleFactor(0.7)
            Text("boletos")
                .font(Tipografia.texto(12))
                .foregroundStyle(piel.tintaSuave)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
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
        .frame(maxWidth: .infinity, alignment: .leading)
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
        let conEtiquetas: Bool = PromotorEtiquetasGrafica.mostrar(puntos: puntos.count, metrica: metrica)
        // PR4-02: con uno a tres días la barra tiene ancho fijo; con el automático, un solo día era un bloque de 2/3 del ancho.
        let anchoBarra: MarkDimension = PromotorEtiquetasGrafica.anchoDeBarra(puntos: puntos.count)
            .map { (ancho: CGFloat) -> MarkDimension in .fixed(ancho) } ?? .automatic
        return Chart(puntos) { punto in
            BarMark(
                x: .value("Día", punto.fecha, unit: .day),
                y: .value(metrica.titulo, punto.valor),
                width: anchoBarra
            )
            .foregroundStyle(piel.acento)
            .annotation(position: .top, alignment: .center, spacing: 2) {
                if conEtiquetas {
                    Text(PromotorEtiquetasGrafica.texto(punto.valor, metrica: metrica))
                        .font(Tipo.etiqueta)
                        .foregroundStyle(piel.tintaSuave)
                        .lineLimit(1)
                        .fixedSize()
                }
            }
        }
        // PR4-02: con un solo día el eje caía en horas («12 a. m., 6 a. m.…») y la barra se leía como un tramo de horas. El eje
        // marca DÍAS («14 dic»), uno por barra y, con muchos días, uno de cada tantos.
        .chartXAxis {
            AxisMarks(values: .stride(by: .day, count: PromotorEtiquetasGrafica.cadaCuantosDias(puntos: puntos.count))) { (_: AxisValue) in
                AxisGridLine()
                AxisValueLabel(format: .dateTime.day().month(.abbreviated), centered: true)
            }
        }
        .environment(\.locale, Locale(identifier: "es_MX"))
        .chartYAxis {
            AxisMarks(position: .leading)
        }
        .frame(height: 190)
        .accessibilityLabel("Gráfica de \(metrica.titulo.lowercased()) por día, últimos \(puntos.count) días con ventas")
    }

    /// Los últimos 7 días en renglones: la gráfica no se lee con VoiceOver y los números exactos ayudan a todos.
    private var ultimosDias: some View {
        let lista: [PromotorDia] = Array(dias.suffix(7).reversed())
        return VStack(spacing: 0) {
            ForEach(lista) { (dia: PromotorDia) in
                PromotorFilaDia(dia: dia)
                // PR6-02: una línea fina entre un día y el siguiente (con letra grande las filas se pegaban sin separador).
                if dia.id != lista.last?.id {
                    PromotorSeparador()
                }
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
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    let dia: PromotorDia

    private var letraGrande: Bool { Adaptable.esLetraGrande(tamanoLetra) }

    var body: some View {
        Group {
            if PromotorFilaDiaMedidas.importeJuntoAlDia(letraGrande: letraGrande) {
                // PR6-02: con letra grande el importe baja bajo el día, pegado a él, y no queda lejos a la derecha.
                VStack(alignment: .leading, spacing: 2) {
                    diaYDetalle(importeArriba: true)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            } else {
                HStack(spacing: 12) {
                    VStack(alignment: .leading, spacing: 2) {
                        diaYDetalle(importeArriba: false)
                    }
                    Spacer(minLength: 8)
                    importe
                }
            }
        }
        .padding(.vertical, 6)
        .frame(minHeight: PromotorFilaDiaMedidas.alturaMinima(letraGrande: letraGrande))
        .accessibilityElement(children: .combine)
    }

    @ViewBuilder
    private func diaYDetalle(importeArriba: Bool) -> some View {
        Text(PromotorFechas.etiquetaDia(dia.dia))
            .font(Tipografia.texto(15, .medium))
            .foregroundStyle(piel.tinta)
        if importeArriba {
            importe
        }
        Text(PromotorTextoLinea.pegarSeparadores("\(PromotorTexto.boletos(dia.boletos)) · \(PromotorTexto.ordenes(dia.ordenes))"))
            .font(Tipografia.texto(12))
            .foregroundStyle(piel.tintaSuave)
    }

    private var importe: some View {
        Text(Formato.pesos(dia.ingreso))
            .font(Tipografia.cifra(16, .bold))
            .foregroundStyle(piel.tinta)
            .lineLimit(1)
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

// MARK: Compartir

/// Dos formas de compartir: el resumen en texto con el enlace público del evento, y el CSV de ventas (se prepara
/// primero y luego aparece «Archivo listo» con el botón de compartir de iOS).
struct PromotorCompartirVentas: View {
    @Environment(\.piel) private var piel
    let titulo: String
    let slug: String?
    let totales: PromotorTotales
    let preparando: Bool
    let archivo: PromotorArchivoListo?
    let alPrepararCsv: () -> Void

    @State private var toquesCsv = 0

    private var textoResumen: String {
        let vendidos = "\(Formato.entero(totales.vendidos)) de \(Formato.entero(totales.capacidad)) boletos vendidos"
        return "Ventas de \(titulo): \(vendidos) (\(Formato.pctTexto(totales.porcentajeVendido)))."
    }

    var body: some View {
        VStack(spacing: 10) {
            if let slug, !slug.isEmpty {
                ShareLink(
                    item: Configuracion.urlEvento(slug: slug),
                    subject: Text(titulo),
                    message: Text(textoResumen)
                ) {
                    PromotorEtiquetaBoton(texto: "Compartir resumen", icono: "square.and.arrow.up")
                }
                .buttonStyle(EstiloPresionado())
            }
            if let archivo {
                ShareLink(item: archivo.url, preview: SharePreview(archivo.nombre)) {
                    HStack(spacing: 12) {
                        Image(systemName: "doc.text.fill")
                            .font(.system(size: 22, weight: .semibold))
                            .foregroundStyle(piel.exito)
                            .accessibilityHidden(true)
                        VStack(alignment: .leading, spacing: 2) {
                            Text("Archivo listo")
                                .font(Tipografia.texto(16, .bold))
                                .foregroundStyle(piel.tinta)
                            Text(archivo.nombre)
                                .font(Tipografia.texto(12))
                                .foregroundStyle(piel.tintaSuave)
                                .lineLimit(1)
                                .truncationMode(.middle)
                        }
                        Spacer(minLength: 8)
                        Text("Compartir")
                            .font(Tipografia.texto(15, .semibold))
                            .foregroundStyle(piel.acento)
                        Image(systemName: "square.and.arrow.up")
                            .font(.system(size: 16, weight: .semibold))
                            .foregroundStyle(piel.acento)
                            .accessibilityHidden(true)
                    }
                    .padding(.horizontal, 16)
                    .frame(maxWidth: .infinity, minHeight: 60, alignment: .leading)
                    .background(piel.superficie, in: RoundedRectangle(cornerRadius: Radio.boton, style: .continuous))
                    .overlay(
                        RoundedRectangle(cornerRadius: Radio.boton, style: .continuous)
                            .stroke(piel.borde, lineWidth: 1))
                    .contentShape(RoundedRectangle(cornerRadius: Radio.boton, style: .continuous))
                }
                .buttonStyle(EstiloPresionado())
            }
            botonCsv
        }
    }

    /// «Descargar ventas» (o «Preparar de nuevo»): contorno, hasta dos renglones y el ícono centrado, con aire arriba y abajo
    /// (PR7-03). Mientras se prepara muestra el girador y no atiende más toques.
    private var botonCsv: some View {
        let textoBoton: String = PromotorArchivoTexto.titulo(hayArchivo: archivo != nil)
        return Button {
            guard !preparando else { return }
            toquesCsv += 1
            alPrepararCsv()
        } label: {
            PromotorEtiquetaBoton(texto: textoBoton, icono: "tablecells", lleno: false, cargando: preparando)
        }
        .buttonStyle(EstiloPresionado())
        .sensoryFeedback(.impact(weight: .light), trigger: toquesCsv)
        .accessibilityLabel(textoBoton)
    }
}
