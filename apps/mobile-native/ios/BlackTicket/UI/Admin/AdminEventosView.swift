import SwiftUI

// Pestaña «Eventos»: la lista de `admin/events` con las cifras de venta de `metrics/events/sales-pace`
// pegadas por evento. Tocar un evento abre su ficha en una hoja: ritmo contra la fecha (con palabras), las zonas que
// mejor y peor van, las ventas por día y, solo para el equipo, el dinero. De ahí se salta a las órdenes del evento
// o de una zona.
//
// Ronda 3 del capataz: con ancho y alto de sobra (iPad, 840 x 480 pt o más) la lista va a la izquierda y la ficha del
// evento elegido a la derecha, sin hoja. Con menos, la ficha sigue abriéndose en una hoja. La tarjeta del evento se
// reacomoda con letra grande o poco ancho, la ficha lleva una sola fila fija de chips que marca la sección que se ve
// y el dinero no repite ni adivina.

@MainActor
struct AdminEventosView: View {
    let modelo: AdminEventosModelo
    /// Lista y ficha juntas (tableta). La decide la raíz con el ancho y el alto reales de la ventana.
    var dosPaneles = false
    /// Abre la pestaña de órdenes ya filtrada (por evento o por zona).
    let alVerOrdenes: (AdminOrdenesConsulta) -> Void

    @Environment(\.api) private var api
    @Environment(\.piel) private var piel
    @State private var fichaAbierta: AdminEventoFicha?

    private var busquedaEnlazada: Binding<String> {
        Binding<String>(
            get: { modelo.busqueda },
            set: { (nuevo: String) in modelo.busqueda = nuevo })
    }

    var body: some View {
        HStack(spacing: 0) {
            panelLista
                .frame(maxWidth: dosPaneles ? AdminDisposicion.anchoLista : CGFloat.infinity)
            if dosPaneles {
                Rectangle().fill(piel.borde).frame(width: 1)
                panelDetalle
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
    }

    // MARK: Lista

    private var panelLista: some View {
        NavigationStack {
            VStack(spacing: 0) {
                selector
                cuerpo
            }
            .background(piel.fondo.ignoresSafeArea())
            .adminTituloBarra("Eventos")
            .searchable(
                text: busquedaEnlazada,
                placement: .navigationBarDrawer(displayMode: .always),
                prompt: "Buscar evento, recinto o ciudad")
            .task {
                if modelo.lista.valor == nil {
                    await modelo.cargar(api: api)
                }
            }
            .sheet(item: $fichaAbierta) { (ficha: AdminEventoFicha) in
                AdminEventoDetalleView(ficha: ficha, alVerOrdenes: alVerOrdenes)
            }
        }
    }

    private var selector: some View {
        HStack(spacing: 8) {
            AdminChip(titulo: "Próximos", activo: modelo.verProximos, expandir: true) {
                modelo.verProximos = true
            }
            AdminChip(titulo: "Anteriores", activo: !modelo.verProximos, expandir: true) {
                modelo.verProximos = false
            }
        }
        // Dos chips de tamaño razonable, pegados al borde izquierdo de las tarjetas (no dos de 420 pt) (ADM-09).
        .frame(maxWidth: 360)
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, Esp.margen)
        .padding(.vertical, 8)
        .frame(maxWidth: dosPaneles ? CGFloat.infinity : Adaptable.anchoContenido, alignment: .leading)
        .frame(maxWidth: .infinity)
    }

    private var cuerpo: some View {
        GeometryReader { (geo: GeometryProxy) in
            // Tarjetas en dos columnas con ancho de sobra (iPad vertical); con dos paneles, una sola columna angosta.
            let anchoUtil: CGFloat = Adaptable.anchoUtil(geo.size.width, maximo: Adaptable.anchoContenido) - 2 * Esp.margen
            let columnas: Int = dosPaneles ? 1 : AdminDisposicion.columnas(anchoUtil: anchoUtil, maximo: 2)
            let anchoTarjeta: CGFloat = (anchoUtil - CGFloat(columnas - 1) * 12) / CGFloat(columnas)
            ScrollView {
                AdminCargaView(
                    pantalla: modelo.lista,
                    textoCargando: "Cargando eventos…",
                    detalleSinPermiso: "Tu rol no puede ver la lista de eventos. Las ventas de hoy sí las ves en la pestaña Hoy.",
                    reintentar: { Task { await modelo.cargar(api: api) } }
                ) { _ in
                    contenidoLista(anchoTarjeta: anchoTarjeta, columnas: columnas)
                }
                .padding(.horizontal, Esp.margen)
                .padding(.bottom, 24)
                .frame(maxWidth: dosPaneles ? Adaptable.anchoPanel : Adaptable.anchoContenido)
                .frame(maxWidth: .infinity)
            }
            .refreshable { await modelo.cargar(api: api) }
        }
    }

    @ViewBuilder
    private func contenidoLista(anchoTarjeta: CGFloat, columnas: Int) -> some View {
        let eventos = modelo.visibles
        if !modelo.ritmoDisponible {
            BannerAviso(
                texto: "No se pudieron leer las ventas de los eventos. Ves la lista sin cifras; jala hacia abajo para reintentar.",
                tipo: .aviso)
        }
        if eventos.isEmpty {
            vacio
        } else {
            let grupos: [AdminGrupoEventos] = modelo.verProximos
                ? AdminAgrupacion.agruparProximos(eventos)
                : [AdminGrupoEventos(titulo: "", eventos: eventos)]
            // La raya de las barras se explica una sola vez, ANTES de la primera barra (no al final de la lista).
            if eventos.contains(where: { (e: AdminEvento) -> Bool in modelo.ficha(de: e)?.tieneVentas ?? false }) {
                Text(AdminSemaforo.leyenda)
                    .font(Tipografia.texto(12))
                    .foregroundStyle(piel.tintaSuave)
                    .multilineTextAlignment(.leading)
                    .fixedSize(horizontal: false, vertical: true)
            }
            LazyVStack(alignment: .leading, spacing: 12) {
                ForEach(grupos) { (grupo: AdminGrupoEventos) in
                    if !grupo.titulo.isEmpty && grupo.titulo != AdminAgrupacion.tituloSinGrupos {
                        Text(grupo.titulo)
                            .font(Tipo.secundarioNegrita)
                            .foregroundStyle(piel.tintaSuave)
                            .padding(.top, Esp.s)
                            .accessibilityAddTraits(.isHeader)
                    }
                    let renglones: [[AdminEvento]] = Adaptable.partirEnFilas(grupo.eventos, columnas: columnas)
                    ForEach(Array(renglones.enumerated()), id: \.offset) { (_: Int, fila: [AdminEvento]) in
                        HStack(alignment: .top, spacing: 12) {
                            ForEach(fila, id: \.id) { (evento: AdminEvento) in
                                AdminEventoFila(
                                    evento: evento,
                                    ficha: modelo.ficha(de: evento),
                                    anchoTarjeta: anchoTarjeta,
                                    resaltado: dosPaneles && modelo.eventoElegido == evento.id
                                ) {
                                    abrir(evento)
                                }
                            }
                            if fila.count < columnas {
                                ForEach(0..<(columnas - fila.count), id: \.self) { (_: Int) in
                                    Color.clear.frame(maxWidth: .infinity, maxHeight: 1)
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    /// Con dos paneles el evento se abre a la derecha; si no, en una hoja.
    private func abrir(_ evento: AdminEvento) {
        if dosPaneles {
            modelo.eventoElegido = evento.id
        } else {
            fichaAbierta = modelo.ficha(de: evento)
        }
    }

    @ViewBuilder private var vacio: some View {
        if !modelo.consultaTexto.isEmpty {
            EstadoVacioView(
                icono: "magnifyingglass",
                titulo: "Nada con «\(modelo.consultaTexto)»",
                detalle: "Buscamos en el nombre del evento, el recinto y la ciudad. Prueba con otra palabra.",
                color: ColorModulo.morado)
        } else if modelo.verProximos {
            EstadoVacioView(
                icono: "calendar",
                titulo: "No hay eventos próximos",
                detalle: "Cuando se programe un evento, aparecerá aquí con sus ventas.",
                color: ColorModulo.morado,
                accionTitulo: "Actualizar",
                accion: { Task { await modelo.cargar(api: api) } })
        } else {
            EstadoVacioView(
                icono: "clock.arrow.circlepath",
                titulo: "Todavía no hay eventos anteriores",
                detalle: "Los eventos que ya terminaron o se cancelaron se guardan aquí.",
                color: ColorModulo.morado)
        }
    }

    // MARK: Panel de la derecha

    @ViewBuilder private var panelDetalle: some View {
        if let ficha = modelo.fichaElegida {
            AdminEventoDetalleView(ficha: ficha, alVerOrdenes: alVerOrdenes, incrustado: true)
                .id(ficha.id)
                .contenidoCentrado(maximo: Adaptable.anchoPanel)
        } else {
            EstadoVacioView(
                icono: "calendar",
                titulo: "Elige un evento",
                detalle: "Toca uno de la lista para ver su venta, sus zonas y su dinero.",
                color: ColorModulo.morado)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .background(piel.fondo.ignoresSafeArea())
        }
    }
}

// MARK: Renglón de evento

struct AdminEventoFila: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    let evento: AdminEvento
    let ficha: AdminEventoFicha?
    /// Ancho de la tarjeta: con poco ancho (teléfono chico, panel de tableta) la etiqueta baja debajo del texto.
    var anchoTarjeta: CGFloat = 390
    /// Es el evento abierto en el panel de la derecha (tableta).
    var resaltado = false
    let accion: () -> Void

    private var lugar: String {
        AdminTextoSinCortes.lugar(recinto: evento.recinto, ciudad: evento.ciudad)
    }

    /// Con letra grande o tarjeta angosta, el título y la sede mandan y la etiqueta baja debajo de ellos.
    private var apilada: Bool {
        AdminDisposicion.tarjetaApilada(
            escalaDeLetra: Adaptable.escalaDeLetra(tamanoLetra), anchoTarjeta: anchoTarjeta)
    }

    /// Agotado, Adelantado, Borrador… El semáforo del ritmo no va aquí: la tarjeta ya lo dice abajo, con su explicación.
    private var etiqueta: AdminEtiquetaEvento? {
        guard let calculada = AdminEtiquetaDeEvento.para(evento: evento, ficha: ficha) else { return nil }
        return calculada.esDeRiesgo ? nil : calculada
    }

    var body: some View {
        Button(action: accion) {
            VStack(alignment: .leading, spacing: 12) {
                encabezado
                if let ficha, ficha.tieneVentas {
                    AdminEventoAvanceResumen(ficha: ficha)
                }
            }
            // Con dos columnas las tarjetas de una fila miden lo mismo (ADM-09).
            .frame(maxHeight: .infinity, alignment: .top)
            .tarjeta(piel, relleno: 14)
            .overlay {
                if resaltado {
                    RoundedRectangle(cornerRadius: Radio.tarjeta, style: .continuous)
                        .stroke(piel.seleccionRelleno, lineWidth: 2)
                }
            }
            .contentShape(RoundedRectangle(cornerRadius: Radio.tarjeta, style: .continuous))
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityHint("Abre el detalle del evento")
        .accessibilityAddTraits(resaltado ? AccessibilityTraits.isSelected : AccessibilityTraits())
    }

    private func etiquetaVista(_ e: AdminEtiquetaEvento) -> some View {
        AdminEtiquetita(texto: e.texto, color: e.tono.color(piel))
    }

    private var textos: some View {
        VStack(alignment: .leading, spacing: Esp.mini) {
            Text(AdminTextoSinCortes.sinHuerfano(evento.titulo))
                .font(Tipografia.texto(17, .bold))
                .foregroundStyle(piel.tinta)
                .multilineTextAlignment(.leading)
                .lineLimit(3)
            if !lugar.isEmpty {
                Text(lugar)
                    .font(Tipografia.texto(14))
                    .foregroundStyle(piel.tintaSuave)
                    .multilineTextAlignment(.leading)
                    .lineLimit(2)
            }
            Text(AdminTextoSinCortes.fechaYCuando(evento.inicia))
                .font(Tipografia.texto(13))
                .foregroundStyle(piel.tintaSuave)
                .multilineTextAlignment(.leading)
                .lineLimit(2)
            if apilada, let etiqueta {
                etiquetaVista(etiqueta)
                    .padding(.top, Esp.mini)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private var encabezado: some View {
        HStack(alignment: .top, spacing: 12) {
            AdminCuadroFecha(iso: evento.inicia)
            textos
            if !apilada, let etiqueta {
                etiquetaVista(etiqueta)
                    .fixedSize(horizontal: true, vertical: false)
            }
        }
    }
}

/// Cuadrito con el día y el mes del evento (en la tarjeta destacada de la piel, sin colores fijos).
struct AdminCuadroFecha: View {
    @Environment(\.piel) private var piel
    let iso: String?

    var body: some View {
        let partes = AdminFormato.diaYMes(iso)
        VStack(spacing: 0) {
            Text(partes?.mes ?? "—")
                .font(Tipografia.texto(12, .bold))
                .foregroundStyle(piel.doradoSobreDestacado)
            Text(partes?.dia ?? "")
                .font(Tipografia.cifra(22))
                .foregroundStyle(piel.sobreDestacado)
        }
        .lineLimit(1)
        .padding(.horizontal, Esp.mini)
        .frame(minWidth: 52, minHeight: 56)
        .background(piel.destacado, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
        // El cuadrito es un adorno de la fecha: la letra grande no lo agranda más que a la barra.
        .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
        .accessibilityHidden(true)
    }
}

/// Avance de venta de un evento: porcentaje, barra de ancho completo con la marca de lo esperado, boletos y el
/// semáforo con palabras.
struct AdminEventoAvanceResumen: View {
    @Environment(\.piel) private var piel
    let ficha: AdminEventoFicha

    private var riesgo: AdminNivelRiesgo? { ficha.riesgo }
    /// Solo se dice el estado cuando difiere de lo esperado («Atrasado»…); «Va bien» era relleno repetido (ADM-08).
    /// «Agotado» lo dice la etiqueta de la tarjeta o de la cabecera, no esta línea.
    private var estado: AdminEstadoRitmo? { ficha.estadoDeRitmo }
    private var color: Color { (estado?.tono ?? (riesgo ?? .alCorriente).tono).color(piel) }
    private var colorTexto: Color { AdminColores.textoSobreTinte(color, piel: piel) }

    private var lineaBoletos: String {
        let vendidos = Formato.entero(ficha.vendidos ?? 0)
        if let capacidad = ficha.capacidad, capacidad > 0 {
            return "\(vendidos) de \(Formato.entero(capacidad)) boletos"
        }
        return AdminFormato.boletos(ficha.vendidos ?? 0)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .firstTextBaseline) {
                Text(Formato.pctTexto(ficha.porcentajeVendido ?? 0))
                    .font(Tipografia.cifra(22))
                    .foregroundStyle(riesgo == nil ? piel.tinta : colorTexto)
                Text("vendido")
                    .font(Tipografia.texto(13))
                    .foregroundStyle(piel.tintaSuave)
                Spacer(minLength: 8)
            }
            // La barra ocupa todo el ancho en todas las filas: así se pueden comparar a simple vista.
            AdminBarraAvance(
                avance: ficha.fraccionReal ?? 0,
                esperado: riesgo == nil ? nil : ficha.ritmoEsperado,
                color: color)
            Text(lineaBoletos)
                .font(Tipografia.texto(13, .semibold))
                .foregroundStyle(piel.tinta)
                .tnum()
            if let estado {
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    Image(systemName: estado.icono)
                        .font(.system(size: 12, weight: .semibold))
                        .foregroundStyle(colorTexto)
                    Text(estado.texto)
                        .font(Tipografia.texto(12, .bold))
                        .foregroundStyle(colorTexto)
                    Spacer(minLength: 0)
                }
                if let explicacion = estado.explicacion {
                    Text(explicacion)
                        .font(Tipografia.texto(12))
                        .foregroundStyle(piel.tintaSuave)
                }
            }
        }
        .accessibilityElement(children: .combine)
    }
}

// MARK: Ficha del evento (hoja o panel)

/// Lo que mide cada sección del detalle: dónde empieza (respecto al borde de arriba de lo que se ve) y cuánto mide.
private struct AdminMedidaSeccion: Equatable {
    var minY: CGFloat
    var alto: CGFloat
}

private struct AdminMedidasSeccionClave: PreferenceKey {
    static let defaultValue: [String: AdminMedidaSeccion] = [:]

    static func reduce(value: inout [String: AdminMedidaSeccion], nextValue: () -> [String: AdminMedidaSeccion]) {
        value.merge(nextValue()) { (_: AdminMedidaSeccion, nueva: AdminMedidaSeccion) -> AdminMedidaSeccion in nueva }
    }
}

private struct AdminAltoVistaClave: PreferenceKey {
    static let defaultValue: CGFloat = 0

    static func reduce(value: inout CGFloat, nextValue: () -> CGFloat) {
        value = max(value, nextValue())
    }
}

private let adminEspacioDetalle = "adminDetalleEvento"

private extension View {
    /// Avisa dónde está y cuánto mide esta sección dentro del desplazamiento del detalle.
    func medirSeccion(_ id: String) -> some View {
        background(
            GeometryReader { (geo: GeometryProxy) in
                Color.clear.preference(
                    key: AdminMedidasSeccionClave.self,
                    value: [id: AdminMedidaSeccion(
                        minY: geo.frame(in: .named(adminEspacioDetalle)).minY,
                        alto: geo.size.height)])
            }
        )
    }
}

struct AdminEventoDetalleView: View {
    @Environment(\.api) private var api
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar
    let ficha: AdminEventoFicha
    /// Abre la pestaña de órdenes ya filtrada por este evento (o por una de sus zonas).
    let alVerOrdenes: (AdminOrdenesConsulta) -> Void
    /// Va en un panel al lado de la lista (tableta): sin botón de cerrar y sin cerrar nada al saltar a las órdenes.
    var incrustado = false
    @State private var resumen = AdminEventoDetalleModelo()
    @State private var gruposAbiertos: Set<String> = []
    /// El chip que está prendido: la sección que se está viendo.
    @State private var activa = 0
    @State private var alturaVista: CGFloat = 0
    @State private var alturaUltima: CGFloat = 0

    private var lugar: String {
        AdminTextoSinCortes.lugar(recinto: ficha.recinto, ciudad: ficha.ciudad)
    }

    private var filtroEvento: AdminEventoFiltro {
        AdminEventoFiltro(id: ficha.id, titulo: ficha.titulo)
    }

    private var datos: AdminResumenEvento? { resumen.pantalla.valor }
    private var zonas: [PromotorZona] { datos?.base.zonas ?? [] }
    private var dias: [PromotorDia] { datos?.base.dias ?? [] }
    private var interno: AdminInterno? { datos?.interno }

    /// Los días con venta (un día en cero no dice nada).
    private var diasConVenta: [PromotorDia] {
        dias.filter { (d: PromotorDia) -> Bool in d.boletos > 0 || d.ingreso > 0 }
    }

    /// El evento no tiene ni una orden ligada. Mientras la ficha no llega no se sabe, y no se afirma.
    private var sinOrdenes: Bool {
        guard let totales = datos?.base.totales else { return false }
        return totales.ordenes == 0
    }

    private var saltos: [AdminSeccionEvento] {
        AdminSeccionesEvento.visibles(
            hayZonas: !zonas.isEmpty, hayDias: !diasConVenta.isEmpty, sinOrdenes: sinOrdenes, conDinero: interno != nil)
    }

    /// Espacio al final para que hasta la última sección pueda subir al borde de arriba.
    private var huecoFinal: CGFloat {
        AdminSeccionesEvento.huecoFinal(alturaVista: alturaVista, alturaUltima: alturaUltima, relleno: Esp.l)
    }

    var body: some View {
        ScrollViewReader { (lector: ScrollViewProxy) in
            VStack(spacing: 0) {
                filaFija(lector)
                ScrollView {
                    VStack(alignment: .leading, spacing: 16) {
                        cabecera
                        seccionResumen
                        seccionZonas
                        seccionDias
                        seccionDinero
                        Color.clear.frame(height: huecoFinal)
                    }
                    .padding(.horizontal, Esp.margen)
                    .padding(.top, Esp.s)
                    .padding(.bottom, Esp.l)
                }
                .coordinateSpace(.named(adminEspacioDetalle))
                .background(
                    GeometryReader { (geo: GeometryProxy) in
                        Color.clear.preference(key: AdminAltoVistaClave.self, value: geo.size.height)
                    }
                )
                .onPreferenceChange(AdminAltoVistaClave.self) { (alto: CGFloat) in
                    if abs(alto - alturaVista) > 0.5 { alturaVista = alto }
                }
                .onPreferenceChange(AdminMedidasSeccionClave.self) { (medidas: [String: AdminMedidaSeccion]) in
                    recalcular(medidas)
                }
            }
        }
        // En la hoja: alta, con filo en la piel oscura; incrustada en el panel de iPad, solo el fondo.
        .adminHoja(esHoja: !incrustado)
        .refreshable { await resumen.cargar(api: api, id: ficha.id) }
        .task { await resumen.cargar(api: api, id: ficha.id) }
    }

    // MARK: Fila fija: chips de sección y cerrar

    /// Una sola fila que no se desplaza: los saltos (con el de la sección que se ve prendido) y, en la hoja, cerrar. Un
    /// segmentado de iguales: las cuatro secciones siempre a la vista, ninguna recortada ni escondida (ADM-14).
    @ViewBuilder
    private func filaFija(_ lector: ScrollViewProxy) -> some View {
        if !incrustado || saltos.count > 1 {
            HStack(alignment: .top, spacing: Esp.s) {
                if saltos.count > 1 {
                    AdminSegmentado(
                        opciones: saltos.map { (s: AdminSeccionEvento) -> AdminOpcionSegmento in
                            AdminOpcionSegmento(id: s.rawValue, titulo: s.titulo)
                        },
                        activo: activa
                    ) { (indice: Int) in
                        if saltos.indices.contains(indice) {
                            saltar(a: saltos[indice], con: lector)
                        }
                    }
                    .padding(.leading, Esp.margen)
                    .padding(.trailing, incrustado ? Esp.margen : 0)
                } else {
                    Spacer(minLength: 0)
                }
                if !incrustado {
                    AdminBotonCerrar()
                        .padding(.trailing, Esp.s)
                }
            }
            .frame(minHeight: Alto.toque)
            .padding(.top, incrustado ? 0 : Esp.m)
        }
    }

    private func saltar(a salto: AdminSeccionEvento, con lector: ScrollViewProxy) {
        if let indice = saltos.firstIndex(of: salto) { activa = indice }
        withAnimation { lector.scrollTo(salto.rawValue, anchor: .top) }
    }

    /// Qué chip se prende y cuánto mide la última sección, a partir de lo que reportan las secciones al desplazarse.
    private func recalcular(_ medidas: [String: AdminMedidaSeccion]) {
        let lista = saltos
        var indices: [Int] = []
        var visibles: [AdminSeccionVisible] = []
        for (i, seccion) in lista.enumerated() {
            indices.append(i)
            if let medida = medidas[seccion.rawValue] {
                visibles.append(AdminSeccionVisible(indice: i, desfase: Int(medida.minY.rounded())))
            }
        }
        let nueva = AdminSeccionesEvento.activa(
            indices: indices, visibles: visibles, umbral: Int(AdminSeccionesEvento.umbral))
        if nueva != activa { activa = nueva }
        if let ultima = lista.last, let medida = medidas[ultima.rawValue], abs(medida.alto - alturaUltima) > 0.5 {
            alturaUltima = medida.alto
        }
    }

    // MARK: Cabecera

    /// Borrador, Agotado, Terminado…; el semáforo ya va en la tarjeta de ventas.
    private var etiquetaCabecera: AdminEtiquetaEvento? {
        guard let calculada = AdminEtiquetaDeEvento.para(ficha: ficha) else { return nil }
        return calculada.esDeRiesgo ? nil : calculada
    }

    private var cabecera: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(AdminTextoSinCortes.sinHuerfano(ficha.titulo))
                .font(Tipografia.texto(24, .bold))
                .foregroundStyle(piel.tinta)
                .multilineTextAlignment(.leading)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityAddTraits(.isHeader)
            HStack(spacing: 8) {
                if let etiqueta = etiquetaCabecera {
                    AdminEtiquetita(texto: etiqueta.texto, color: etiqueta.tono.color(piel))
                }
                Text(AdminFormato.cuando(ficha.inicia))
                    .font(Tipografia.texto(13, .semibold))
                    .foregroundStyle(piel.tintaSuave)
            }
            Text(Formato.fechaHora(ficha.inicia))
                .font(Tipografia.texto(15))
                .foregroundStyle(piel.tintaSuave)
            if !lugar.isEmpty {
                Label(lugar, systemImage: "mappin.and.ellipse")
                    .font(Tipografia.texto(15))
                    .foregroundStyle(piel.tintaSuave)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    // MARK: Resumen

    @ViewBuilder private var seccionResumen: some View {
        VStack(alignment: .leading, spacing: 12) {
            if ficha.tieneVentas {
                AdminEventoVentasDetalle(ficha: ficha, mostrarIngresos: !sinOrdenes)
            } else {
                BannerAviso(
                    texto: "Este evento todavía no tiene cifras de venta aquí. Solo se muestran los eventos próximos o de los últimos 30 días.",
                    tipo: .info)
            }
            if let totales = datos?.base.totales {
                if let nota = AdminNotaDinero.texto(
                    vendidos: totales.vendidos, ordenes: totales.ordenes,
                    valorVendido: totales.valorVendido, ingresoBoletos: totales.ingresoBoletos) {
                    BannerAviso(texto: nota, tipo: .info, tamano: 13)
                }
            }
            if !sinOrdenes {
                botonVerOrdenes
            }
            datosGenerales
        }
        .medirSeccion(AdminSeccionEvento.resumen.rawValue)
        .id(AdminSeccionEvento.resumen.rawValue)
    }

    @ViewBuilder private var botonVerOrdenes: some View {
        let cantidad = datos?.base.totales.ordenes ?? ficha.ordenesRegistradas
        let titulo: String = {
            if let cantidad, cantidad > 0 { return "Ver \(PromotorTexto.ordenes(cantidad))" }
            return "Ver órdenes"
        }()
        BotonBT(titulo: titulo, estilo: .secundario, icono: "doc.text") {
            verOrdenes(AdminOrdenesConsulta(filtro: .completadas, evento: filtroEvento))
        }
    }

    private func verOrdenes(_ consulta: AdminOrdenesConsulta) {
        if !incrustado { cerrar() }
        alVerOrdenes(consulta)
    }

    // MARK: Zonas

    @ViewBuilder private var seccionZonas: some View {
        switch resumen.pantalla.estado {
        case .fallo(let mensaje, let sinSenal):
            if resumen.pantalla.sesionVencida {
                AdminSesionVencidaView()
            } else if !resumen.pantalla.sinPermiso {
                VStack(alignment: .leading, spacing: 8) {
                    AdminSeccionTitulo(titulo: "Zonas")
                    EstadoErrorView(mensaje: mensaje, sinSenal: sinSenal) {
                        Task { await resumen.cargar(api: api, id: ficha.id) }
                    }
                    .tarjeta(piel)
                }
            }
        case .inicial, .cargando:
            VStack(alignment: .leading, spacing: 8) {
                AdminSeccionTitulo(titulo: "Zonas")
                EstadoCargandoView(texto: "Cargando zonas…")
            }
        case .listo:
            if !zonas.isEmpty {
                zonasListas
                    .medirSeccion(AdminSeccionEvento.zonas.rawValue)
                    .id(AdminSeccionEvento.zonas.rawValue)
            }
        }
    }

    private var zonasListas: some View {
        VStack(alignment: .leading, spacing: 16) {
            if AdminZonas.hayResumen(zonas) {
                bloqueDeZonas(titulo: "Las más vendidas", lista: AdminZonas.mejores(zonas))
                bloqueDeZonas(titulo: "Las menos vendidas", lista: AdminZonas.peores(zonas))
            }
            VStack(alignment: .leading, spacing: 8) {
                AdminSeccionTitulo(titulo: AdminZonas.hayResumen(zonas) ? "Todas las zonas" : "Zonas")
                VStack(spacing: 0) {
                    let grupos = AdminZonas.agrupar(zonas)
                    ForEach(Array(grupos.enumerated()), id: \.element.id) { indice, grupo in
                        if indice > 0 { Divider().overlay(piel.borde) }
                        filaDeGrupo(grupo)
                    }
                }
                .tarjeta(piel, relleno: 14)
            }
        }
    }

    private func bloqueDeZonas(titulo: String, lista: [PromotorZona]) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            AdminSeccionTitulo(titulo: titulo)
            VStack(spacing: 0) {
                ForEach(Array(lista.enumerated()), id: \.element.id) { indice, zona in
                    if indice > 0 { Divider().overlay(piel.borde) }
                    AdminFilaZona(zona: zona, mostrarIngreso: !sinOrdenes) { verOrdenes(ordenesDe(zona)) }
                }
            }
            .tarjeta(piel, relleno: 14)
        }
    }

    private func ordenesDe(_ zona: PromotorZona) -> AdminOrdenesConsulta {
        AdminOrdenesConsulta(
            filtro: .completadas, evento: filtroEvento, zona: AdminZonaFiltro(id: zona.id, nombre: zona.nombre))
    }

    /// Un grupo con una sola zona se pinta directo; con varias, se pliega y enseña su suma.
    @ViewBuilder
    private func filaDeGrupo(_ grupo: AdminGrupoZonas) -> some View {
        if grupo.zonas.count == 1, let zona = grupo.zonas.first {
            AdminFilaZona(zona: zona, mostrarIngreso: !sinOrdenes) { verOrdenes(ordenesDe(zona)) }
        } else {
            let abierto = gruposAbiertos.contains(grupo.nombre)
            VStack(alignment: .leading, spacing: 0) {
                Button {
                    if abierto {
                        gruposAbiertos.remove(grupo.nombre)
                    } else {
                        gruposAbiertos.insert(grupo.nombre)
                    }
                } label: {
                    cabeceraDeGrupo(grupo, abierto: abierto)
                }
                .buttonStyle(EstiloPresionado())
                .accessibilityHint(abierto ? "Pliega las zonas" : "Muestra las zonas")
                if abierto {
                    VStack(spacing: 0) {
                        ForEach(grupo.zonas, id: \.id) { (zona: PromotorZona) in
                            Divider().overlay(piel.borde)
                            AdminFilaZona(zona: zona, mostrarIngreso: !sinOrdenes) { verOrdenes(ordenesDe(zona)) }
                                .padding(.leading, 12)
                        }
                    }
                }
            }
        }
    }

    private func cabeceraDeGrupo(_ grupo: AdminGrupoZonas, abierto: Bool) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Image(systemName: abierto ? "chevron.down" : "chevron.right")
                    .font(.system(size: 12, weight: .bold))
                    .foregroundStyle(piel.tintaSuave)
                    .frame(width: 14)
                Text(grupo.nombre)
                    .font(Tipografia.texto(16, .semibold))
                    .foregroundStyle(piel.tinta)
                    .lineLimit(2)
                Text("\(grupo.zonas.count) zonas")
                    .font(Tipografia.texto(13))
                    .foregroundStyle(piel.tintaSuave)
                Spacer(minLength: 8)
                Text(Formato.pctTexto(grupo.porcentaje))
                    .font(Tipografia.cifra(18))
                    .foregroundStyle(piel.tinta)
            }
            AdminBarraAvance(avance: Double(grupo.porcentaje) / 100, color: ColorModulo.morado)
            AdminBoletosEIngreso(
                boletos: "\(Formato.entero(grupo.vendidos)) de \(Formato.entero(grupo.capacidad)) boletos",
                ingreso: AdminZonas.textoIngreso(
                    vendidos: grupo.vendidos, ingreso: grupo.ingreso, mostrarIngreso: !sinOrdenes))
        }
        .padding(.vertical, 10)
        .frame(maxWidth: .infinity, minHeight: 48, alignment: .leading)
        .contentShape(Rectangle())
    }

    // MARK: Ventas por día

    @ViewBuilder private var seccionDias: some View {
        if !diasConVenta.isEmpty && !sinOrdenes {
            let recientes = Array(diasConVenta.suffix(10).reversed())
            VStack(alignment: .leading, spacing: 8) {
                AdminSeccionTitulo(titulo: "Ventas por día")
                VStack(spacing: 6) {
                    ForEach(recientes, id: \.id) { (dia: PromotorDia) in
                        AdminFilaDato(titulo: PromotorFechas.etiquetaDia(dia.dia), valor: valorDelDia(dia))
                    }
                }
                .tarjeta(piel, relleno: 14)
            }
            .medirSeccion(AdminSeccionEvento.dias.rawValue)
            .id(AdminSeccionEvento.dias.rawValue)
        }
    }

    /// «2 boletos · $1,000»; sin «0 boletos» cuando el día solo trae dinero.
    private func valorDelDia(_ dia: PromotorDia) -> String {
        var partes: [String] = []
        if let boletos = AdminOrdenesTexto.boletos(dia.boletos) { partes.append(boletos) }
        partes.append(Formato.pesos(dia.ingreso))
        return partes.joined(separator: " · ")
    }

    // MARK: Dinero (solo para el equipo)

    @ViewBuilder private var seccionDinero: some View {
        if let interno {
            VStack(alignment: .leading, spacing: 8) {
                AdminSeccionTitulo(titulo: "Dinero del evento")
                VStack(spacing: 6) {
                    if sinOrdenes || interno.sinCobros {
                        // Ocho renglones en $0 no ayudan a decidir nada: una sola frase, sin adivinar el motivo.
                        Text(sinOrdenes ? AdminDineroTexto.sinOrdenes : AdminDineroTexto.sinCobros)
                            .font(Tipografia.texto(14))
                            .foregroundStyle(piel.tintaSuave)
                            .frame(maxWidth: .infinity, alignment: .leading)
                    } else {
                        // Una línea por concepto distinto: sin la misma cifra con dos nombres ni renglones en $0 (ADM-11).
                        ForEach(AdminDineroLogica.filas(interno)) { (fila: AdminFilaDinero) in
                            AdminFilaDato(titulo: fila.titulo, valor: Formato.pesos(fila.monto), destacado: fila.destacado)
                        }
                        if let calculo = AdminDineroLogica.calculo(interno) {
                            Text(calculo)
                                .font(Tipografia.texto(13))
                                .foregroundStyle(piel.tintaSuave)
                                .multilineTextAlignment(.leading)
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .padding(.top, Esp.mini)
                        }
                    }
                }
                .tarjeta(piel, relleno: 14)
                Text("Esto solo lo ve el equipo de la boletera; el promotor no lo recibe.")
                    .font(Tipografia.texto(12))
                    .foregroundStyle(piel.tintaSuave)
            }
            .medirSeccion(AdminSeccionEvento.dinero.rawValue)
            .id(AdminSeccionEvento.dinero.rawValue)
        }
    }

    // MARK: Datos generales

    @ViewBuilder private var datosGenerales: some View {
        VStack(alignment: .leading, spacing: 8) {
            AdminSeccionTitulo(titulo: "Datos del evento")
            VStack(spacing: 6) {
                if let aforo = ficha.capacidad {
                    AdminFilaDato(
                        titulo: ficha.capacidadEsDeVenta ? "Boletos a la venta" : "Aforo del evento",
                        valor: Formato.entero(aforo))
                }
                if let ordenes = ficha.ordenesRegistradas {
                    AdminFilaDato(titulo: "Órdenes registradas", valor: Formato.entero(ordenes))
                }
                AdminFilaDato(titulo: "Estado", valor: AdminEtiquetas.estadoEvento(ficha.estado))
            }
            .tarjeta(piel, relleno: 14)
        }
    }
}

/// Boletos de una zona y lo que dejó: en un renglón; con letra grande o poco ancho, uno debajo del otro. Sin cifra de
/// dinero (`ingreso` nulo) solo se dicen los boletos.
private struct AdminBoletosEIngreso: View {
    @Environment(\.piel) private var piel
    let boletos: String
    let ingreso: String?

    private var textoBoletos: some View {
        Text(boletos)
            .font(Tipografia.texto(13))
            .foregroundStyle(piel.tintaSuave)
            .tnum()
    }

    private func textoIngreso(_ texto: String) -> some View {
        Text(texto)
            .font(Tipografia.texto(13, .semibold))
            .foregroundStyle(piel.tinta)
            .tnum()
    }

    var body: some View {
        if let ingreso {
            ViewThatFits(in: .horizontal) {
                HStack(spacing: Esp.s) {
                    textoBoletos
                    Spacer(minLength: Esp.s)
                    textoIngreso(ingreso)
                }
                VStack(alignment: .leading, spacing: Esp.mini) {
                    textoBoletos
                    textoIngreso(ingreso)
                }
            }
        } else {
            textoBoletos
                .frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}

/// Una zona con su avance. Con acción, se toca y lleva a las órdenes de esa zona.
struct AdminFilaZona: View {
    @Environment(\.piel) private var piel
    let zona: PromotorZona
    /// Con órdenes, lo que dejó la zona; sin órdenes en el evento no se pone cifra en cada fila.
    var mostrarIngreso = true
    var alTocar: (() -> Void)? = nil

    var body: some View {
        if let alTocar {
            Button(action: alTocar) { contenido }
                .buttonStyle(EstiloPresionado())
                .accessibilityHint("Abre las órdenes de esta zona")
        } else {
            contenido
        }
    }

    private var contenido: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text(zona.nombre)
                    .font(Tipografia.texto(16, .semibold))
                    .foregroundStyle(piel.tinta)
                    .lineLimit(2)
                    .multilineTextAlignment(.leading)
                Spacer(minLength: 8)
                Text(Formato.pctTexto(zona.porcentajeVendido))
                    .font(Tipografia.cifra(18))
                    .foregroundStyle(piel.tinta)
            }
            AdminBarraAvance(avance: zona.fraccionVendida, color: ColorModulo.morado)
            AdminBoletosEIngreso(
                boletos: "\(Formato.entero(zona.vendidos)) de \(Formato.entero(zona.capacidad)) boletos",
                ingreso: AdminZonas.textoIngreso(
                    vendidos: zona.vendidos, ingreso: zona.ingreso, mostrarIngreso: mostrarIngreso))
        }
        .padding(.vertical, 10)
        .frame(maxWidth: .infinity, minHeight: 48, alignment: .leading)
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
    }
}

/// Cifras de venta de un evento con el ritmo contra lo esperado por la fecha.
struct AdminEventoVentasDetalle: View {
    @Environment(\.piel) private var piel
    let ficha: AdminEventoFicha
    /// Sin órdenes no hay «Ingresos» que enseñar: lo dice una sola vez la sección de dinero.
    var mostrarIngresos = true

    private var color: Color { (ficha.riesgo ?? .alCorriente).tono.color(piel) }
    private var colorTexto: Color { AdminColores.textoSobreTinte(color, piel: piel) }

    private var columnas: [GridItem] {
        [GridItem(.flexible(), spacing: 12), GridItem(.flexible(), spacing: 12)]
    }

    private var vendidosDeAforo: String {
        let vendidos = Formato.entero(ficha.vendidos ?? 0)
        if let capacidad = ficha.capacidad, capacidad > 0 {
            return "\(vendidos) de \(Formato.entero(capacidad))"
        }
        return vendidos
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            AdminEventoAvanceResumen(ficha: ficha)
                .tarjeta(piel, relleno: 14)
            LazyVGrid(columns: columnas, spacing: 12) {
                AdminMiniDato(
                    titulo: "Boletos vendidos",
                    valor: vendidosDeAforo,
                    color: piel.tinta)
                if mostrarIngresos {
                    AdminMiniDato(
                        titulo: "Ingresos",
                        valor: Formato.pesos(ficha.ingresos ?? 0),
                        color: piel.tinta)
                }
            }
            if let real = ficha.porcentajeVendido, let esperado = ficha.porcentajeEsperado, ficha.estadoDeRitmo != nil {
                Text(AdminHoyTexto.textoDeAlerta(real: real, esperado: esperado, otras: 0))
                    .font(Tipografia.texto(14))
                    .foregroundStyle(piel.tintaSuave)
            }
        }
    }
}
