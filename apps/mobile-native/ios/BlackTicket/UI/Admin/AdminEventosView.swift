import Charts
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
        // Con dos paneles el de la derecha no se queda en «Elige un evento»: se elige el primero (ADM-R3-11).
        .onChange(of: claveDeSeleccion, initial: true) { _, _ in
            elegirPrimeroSiHaceFalta()
        }
    }

    private var idsVisibles: [String] {
        modelo.visibles.map { (e: AdminEvento) -> String in e.id }
    }

    /// Cambia cuando se arma la lista, se busca algo, se cambia de «Próximos» a «Anteriores» o se pasa a dos paneles.
    private var claveDeSeleccion: String {
        (dosPaneles ? "2|" : "1|") + (modelo.eventoElegido ?? "") + "|" + idsVisibles.joined(separator: ",")
    }

    private func elegirPrimeroSiHaceFalta() {
        if let id = AdminSeleccionInicial.idPorElegir(
            elegido: modelo.eventoElegido, visibles: idsVisibles, dosPaneles: dosPaneles) {
            modelo.eventoElegido = id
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
            let lineas: [AdminLineaEventos] = AdminLineaEventos.armar(grupos: grupos, columnas: columnas)
            LazyVStack(alignment: .leading, spacing: 12) {
                ForEach(lineas) { (linea: AdminLineaEventos) in
                    switch linea {
                    case .encabezado(let titulo):
                        Text(titulo)
                            .font(Tipo.secundarioNegrita)
                            .foregroundStyle(piel.tintaSuave)
                            .padding(.top, Esp.s)
                            .accessibilityAddTraits(.isHeader)
                    case .fila(_, let fila):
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

    /// La sede y la ciudad como dos piezas: juntas con «·» si caben; si no, una debajo de la otra.
    private var piezasDeLugar: [String] {
        AdminLineaDeDatosLogica.limpiar([evento.recinto ?? "", evento.ciudad ?? ""])
    }

    /// Con letra grande o tarjeta angosta, el título y la sede mandan y la etiqueta baja debajo de ellos.
    private var apilada: Bool {
        AdminDisposicion.tarjetaApilada(
            escalaDeLetra: Adaptable.escalaDeLetra(tamanoLetra), anchoTarjeta: anchoTarjeta)
    }

    /// El estado del evento en UNA sola señal: el chip (Agotado, Adelantado, Atrasado, Borrador…). La tarjeta ya no lo
    /// repite con ícono, palabra y frase; la frase explicativa se queda en el detalle (ADM-R3-05).
    private var etiqueta: AdminEtiquetaEvento? {
        AdminEtiquetaDeEvento.para(evento: evento, ficha: ficha)
    }

    var body: some View {
        Button(action: accion) {
            VStack(alignment: .leading, spacing: 12) {
                encabezado
                if let ficha, ficha.tieneVentas {
                    AdminEventoAvanceResumen(ficha: ficha, conEstado: false)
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
            if !piezasDeLugar.isEmpty {
                AdminLineaDeDatos(piezas: piezasDeLugar, fuente: Tipografia.texto(14))
            }
            // «sáb 14 dic · 20:00 · en 3 días»: si no cabe, «en 3 días» baja entero; el «·» no queda colgado (ADM-R3-03).
            AdminLineaDeDatos(
                piezas: AdminLineaDeDatosLogica.piezasDeFechaYCuando(evento.inicia),
                fuente: Tipografia.texto(13))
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
    /// `false` en la tarjeta de la lista: ahí el estado lo dice el chip y la frase explicativa solo va en el detalle.
    var conEstado = true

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
            if conEstado, let estado {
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
    /// La pestaña elegida. Cada una enseña solo lo suyo (ADM-R3-04): ya no son anclas de una sola página.
    @State private var elegida: AdminSeccionEvento = .resumen

    /// La sede y la ciudad como dos piezas: se juntan con «·» si caben y, si no, una debajo de la otra.
    private var piezasDeLugar: [String] {
        AdminLineaDeDatosLogica.limpiar([ficha.recinto ?? "", ficha.ciudad ?? ""])
    }

    /// «dom 3 ene · 2:00 p. m. · en 20 días» como piezas: la fecha, la hora y cuándo es.
    private var piezasDeFecha: [String] {
        AdminLineaDeDatosLogica.piezasDeFechaYHora(ficha.inicia) + [AdminFormato.cuando(ficha.inicia)]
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

    /// Las pestañas que hay: sin zonas no hay «Zonas»; sin órdenes no hay «Días»; el «Dinero» es solo del equipo.
    private var pestanas: [AdminSeccionEvento] {
        AdminSeccionesEvento.visibles(
            hayZonas: !zonas.isEmpty, hayDias: !diasConVenta.isEmpty, sinOrdenes: sinOrdenes, conDinero: interno != nil)
    }

    /// La pestaña que se ve: la elegida si todavía existe; si no, la primera.
    private var pestanaActiva: AdminSeccionEvento {
        AdminPestanasEvento.activa(elegida: elegida, visibles: pestanas)
    }

    var body: some View {
        VStack(spacing: 0) {
            filaFija
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    cabecera
                    contenidoDeLaPestana
                }
                .padding(.horizontal, Esp.margen)
                // 12 pt entre la fila de pestañas y el título de lo que sigue (ADM-R3-04).
                .padding(.top, 12)
                .padding(.bottom, Esp.l)
            }
            // Cada pestaña arranca arriba: no hereda el desplazamiento de la anterior.
            .id(pestanaActiva.rawValue)
        }
        // En la hoja: alta, con filo en la piel oscura; incrustada en el panel de iPad, solo el fondo.
        .adminHoja(esHoja: !incrustado)
        .refreshable { await resumen.cargar(api: api, id: ficha.id) }
        .task { await resumen.cargar(api: api, id: ficha.id) }
    }

    // MARK: Fila fija: pestañas y cerrar

    /// Una sola fila que no se desplaza: las pestañas (la activa prendida) y, en la hoja, cerrar. Con letra grande las
    /// píldoras toman el ancho de su texto completo y la fila se desplaza de lado: nada se parte ni se corta (ADM-R3-01).
    @ViewBuilder private var filaFija: some View {
        if !incrustado || pestanas.count > 1 {
            HStack(alignment: .center, spacing: Esp.s) {
                if pestanas.count > 1 {
                    AdminPestanasEventoBarra(pestanas: pestanas, activa: pestanaActiva) { (pestana: AdminSeccionEvento) in
                        elegida = pestana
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

    // MARK: Lo que enseña cada pestaña

    @ViewBuilder private var contenidoDeLaPestana: some View {
        switch pestanaActiva {
        case .resumen:
            seccionResumen
            estadoDeCarga
        case .zonas:
            zonasListas
        case .dias:
            seccionDias
        case .dinero:
            seccionDinero
        }
    }

    // MARK: Cabecera

    /// Borrador, Agotado, Terminado…; el semáforo ya va en la tarjeta de ventas. Y si esa tarjeta ya dice la misma
    /// palabra con su frase («Adelantado»), el chip se calla: una sola señal de estado (ADM-R3-05).
    private var etiquetaCabecera: AdminEtiquetaEvento? {
        guard let calculada = AdminEtiquetaDeEvento.para(ficha: ficha) else { return nil }
        let propia: AdminEtiquetaEvento? = calculada.esDeRiesgo ? nil : calculada
        return AdminSenalUnica.etiqueta(propia, estadoDeRitmo: ficha.estadoDeRitmo)
    }

    private var cabecera: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(AdminTextoSinCortes.sinHuerfano(ficha.titulo))
                .font(Tipografia.texto(24, .bold))
                .foregroundStyle(piel.tinta)
                .multilineTextAlignment(.leading)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityAddTraits(.isHeader)
            if let etiqueta = etiquetaCabecera {
                AdminEtiquetita(texto: etiqueta.texto, color: etiqueta.tono.color(piel))
            }
            // La fecha, la hora y «en 3 días»: si no caben juntas, «en 3 días» baja entero, sin «·» colgado (ADM-R3-03).
            AdminLineaDeDatos(piezas: piezasDeFecha, fuente: Tipografia.texto(15))
            if !piezasDeLugar.isEmpty {
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    Image(systemName: "mappin.and.ellipse")
                        .font(.system(size: 14, weight: .semibold))
                        .foregroundStyle(piel.tintaSuave)
                        .accessibilityHidden(true)
                    AdminLineaDeDatos(piezas: piezasDeLugar, fuente: Tipografia.texto(15))
                }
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

    // MARK: Estado de la carga

    /// Mientras el detalle no llega, o si falla: el estado (con «Reintentar») va al pie del Resumen, porque sin zonas ni
    /// dinero todavía no hay otras pestañas que lo muestren.
    @ViewBuilder private var estadoDeCarga: some View {
        switch resumen.pantalla.estado {
        case .fallo(let mensaje, let sinSenal):
            if resumen.pantalla.sesionVencida {
                AdminSesionVencidaView()
            } else if !resumen.pantalla.sinPermiso {
                EstadoErrorView(mensaje: mensaje, sinSenal: sinSenal) {
                    Task { await resumen.cargar(api: api, id: ficha.id) }
                }
                .tarjeta(piel)
            }
        case .inicial, .cargando:
            EstadoCargandoView(texto: "Cargando zonas y dinero…")
        case .listo:
            EmptyView()
        }
    }

    // MARK: Zonas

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
            let puntos: [AdminPuntoGrafica] = AdminVentasPorDia.puntos(diasConVenta, maximo: AdminVentasPorDia.maximoRotulado)
            VStack(alignment: .leading, spacing: 8) {
                AdminSeccionTitulo(titulo: "Ventas por día")
                // Con dos días o más se ve la línea de venta antes de leer renglón por renglón (ADM-R3-10). ADM-R4-03: cada
                // barra lleva su fecha debajo y su valor encima; la última (la más nueva) va más oscura.
                if AdminVentasPorDia.hayGrafica(puntos) {
                    AdminGraficaDias(puntos: puntos, color: ColorModulo.morado)
                        .tarjeta(piel, relleno: 14)
                }
                VStack(spacing: 6) {
                    ForEach(recientes, id: \.id) { (dia: PromotorDia) in
                        AdminFilaDato(titulo: PromotorFechas.etiquetaDia(dia.dia), valor: valorDelDia(dia))
                    }
                }
                .tarjeta(piel, relleno: 14)
            }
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
            VStack(alignment: .leading, spacing: 16) {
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
                }
                if !sinOrdenes && !interno.sinCobros {
                    ingresosPorZona
                }
                Text("Esto solo lo ve el equipo de la boletera; el promotor no lo recibe.")
                    .font(Tipografia.texto(12))
                    .foregroundStyle(piel.tintaSuave)
            }
        }
    }

    /// Lo que dejó cada zona y qué parte del total es: sale de los mismos datos de la pestaña Zonas, pero dicho como
    /// dinero (la pestaña Zonas habla de boletos). Sin inventar nada que el servidor no mande.
    @ViewBuilder private var ingresosPorZona: some View {
        let filas: [AdminFilaDineroZona] = AdminDineroPorZona.filas(zonas)
        if !filas.isEmpty {
            VStack(alignment: .leading, spacing: 8) {
                AdminSeccionTitulo(titulo: "Ingresos por zona")
                VStack(spacing: 10) {
                    ForEach(filas) { (fila: AdminFilaDineroZona) in
                        VStack(alignment: .leading, spacing: Esp.mini) {
                            AdminFilaDato(titulo: fila.nombre, valor: Formato.pesos(fila.ingreso))
                            AdminBarraAvance(avance: fila.fraccion, color: ColorModulo.morado)
                        }
                    }
                }
                .tarjeta(piel, relleno: 14)
                Text("La barra es la parte de los ingresos del evento que dejó cada zona.")
                    .font(Tipografia.texto(12))
                    .foregroundStyle(piel.tintaSuave)
            }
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
                VStack(alignment: .leading, spacing: Esp.mini) {
                    Text(zona.nombre)
                        .font(Tipografia.texto(16, .semibold))
                        .foregroundStyle(piel.tinta)
                        .lineLimit(2)
                        .multilineTextAlignment(.leading)
                    // La zona que llegó al 100 % lo dice con el mismo chip que el evento agotado (ADM-R3-10).
                    if AdminZonaAgotada.esAgotada(zona) {
                        AdminEtiquetita(texto: AdminZonaAgotada.etiqueta, color: AdminTono.exito.color(piel))
                    }
                }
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

/// Cifras de venta de un evento con el ritmo contra lo esperado por la fecha. Cada cifra sale una sola vez: los boletos
/// vendidos ya van en la tarjeta de ritmo («58 de 178 boletos») y la frase del ritmo ya trae su explicación, así que
/// aquí solo se agrega lo que la tarjeta no dice: los ingresos (ADM-R3-05).
struct AdminEventoVentasDetalle: View {
    @Environment(\.piel) private var piel
    let ficha: AdminEventoFicha
    /// Sin órdenes no hay «Ingresos» que enseñar: lo dice una sola vez la sección de dinero.
    var mostrarIngresos = true

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            AdminEventoAvanceResumen(ficha: ficha)
                .tarjeta(piel, relleno: 14)
            if mostrarIngresos {
                AdminMiniDato(
                    titulo: "Ingresos",
                    valor: Formato.pesos(ficha.ingresos ?? 0),
                    color: piel.tinta)
            }
        }
    }
}

/// ADM-R4-03: «Ventas por día» con fecha bajo cada barra y valor encima (antes eran barras sin eje ni valores, ilegibles sin la
/// lista de abajo). El orden es cronológico, de izquierda a derecha, y la barra más nueva va más oscura.
struct AdminGraficaDias: View {
    @Environment(\.piel) private var piel
    let puntos: [AdminPuntoGrafica]
    let color: Color

    private var techo: Double {
        var maximo: Double = 0
        for punto in puntos { maximo = max(maximo, punto.valor) }
        return max(maximo, 1)
    }

    var body: some View {
        Chart(puntos) { (punto: AdminPuntoGrafica) in
            BarMark(
                x: .value("Día", punto.etiqueta),
                y: .value("Ventas", punto.valor),
                width: .ratio(0.7)
            )
            .foregroundStyle(punto.esUltimo ? color : color.opacity(0.55))
            .cornerRadius(3)
            .annotation(position: .top, alignment: .center, spacing: 2) {
                Text(AdminVentasPorDia.valorCorto(punto.valor))
                    .font(Tipo.etiqueta)
                    .foregroundStyle(piel.tintaSuave)
                    .lineLimit(1)
                    .fixedSize()
            }
        }
        .chartXAxis {
            AxisMarks()
        }
        .chartYAxis(.hidden)
        .chartYScale(domain: 0.0...(techo * 1.25))
        .frame(height: 150)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Gráfica de ventas por día")
        .accessibilityValue(
            puntos.map { (p: AdminPuntoGrafica) -> String in "\(p.etiqueta): \(AdminVentasPorDia.valorCorto(p.valor))" }
                .joined(separator: ". ")
        )
    }
}
