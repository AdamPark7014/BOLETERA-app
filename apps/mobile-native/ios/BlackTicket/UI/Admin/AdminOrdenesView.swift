import SwiftUI
import UIKit

// Pestaña «Órdenes»: abre con las «Últimas órdenes» (arrastra para actualizar), con chips de estado, una hoja de
// filtros (canal, fecha, evento), búsqueda y paginación. Tocar una orden abre su detalle (`admin/orders/:id`) en una
// hoja, con acciones: copiar el folio, escribir o llamar al comprador, reenviar los boletos y pedir el reembolso
// (solo ADMIN, SUPER_ADMIN y FINANCE; el API vuelve a revisarlo).

@MainActor
struct AdminOrdenesView: View {
    let modelo: AdminOrdenesModelo
    /// Para el filtro de evento de la hoja de filtros.
    let eventos: AdminEventosModelo
    /// «Buscar» desde Hoy abre esta pestaña con el cursor ya en el buscador.
    @Binding var enfocarBusqueda: Bool
    /// Lista y orden juntas (iPad, también vertical): la raíz lo decide con el ancho y el alto reales de la ventana (ADM-R6-03).
    var dosPaneles = false
    /// Ancho de la lista cuando hay dos paneles (la raíz lo calcula con `AdminTabletaR8.anchoLista`).
    var anchoLista: CGFloat = AdminDisposicion.anchoLista
    /// El título «ÓRDENES» lo pone la pieza de afuera (la que lleva Órdenes · Reembolsos · Compradores): con esas secciones
    /// encima, la barra de esta pantalla no se dibujaba y la pestaña quedaba sin título, a diferencia de «EVENTOS».
    var tituloAfuera = false

    @Environment(\.api) private var api
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    /// La orden abierta en una hoja (teléfono).
    @State private var ordenAbierta: AdminOrdenFila?
    /// La orden abierta en el panel de la derecha (tableta).
    @State private var ordenElegidaId: String?
    @FocusState private var campoEnfocado: Bool
    @State private var filtrosAbiertos = false

    private var busquedaEnlazada: Binding<String> {
        Binding<String>(
            get: { modelo.busqueda },
            set: { (nuevo: String) in modelo.busqueda = nuevo })
    }

    var body: some View {
        HStack(spacing: 0) {
            panelLista
                .frame(maxWidth: dosPaneles ? anchoLista : CGFloat.infinity)
            if dosPaneles {
                Rectangle().fill(piel.borde).frame(width: 1)
                panelDetalle
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        // Con dos paneles el de la derecha no se queda en «Elige una orden»: se elige la primera (ADM-R6-03).
        .onChange(of: claveDeSeleccion, initial: true) { _, _ in
            elegirPrimeraSiHaceFalta()
        }
    }

    private var idsVisibles: [String] {
        modelo.visibles.map { (f: AdminOrdenFila) -> String in f.id }
    }

    /// Cambia cuando llegan órdenes, se busca o se filtra, o se pasa de una columna a dos paneles.
    private var claveDeSeleccion: String {
        (dosPaneles ? "2|" : "1|") + (ordenElegidaId ?? "") + "|" + idsVisibles.joined(separator: ",")
    }

    private func elegirPrimeraSiHaceFalta() {
        if let id = AdminSeleccionInicial.idPorElegir(
            elegido: ordenElegidaId, visibles: idsVisibles, dosPaneles: dosPaneles) {
            ordenElegidaId = id
        }
    }

    /// Tocar una orden: en una hoja (teléfono) o en el panel de la derecha (tableta).
    private func abrir(_ fila: AdminOrdenFila) {
        if dosPaneles {
            ordenElegidaId = fila.id
        } else {
            ordenAbierta = fila
        }
    }

    // MARK: Panel de la derecha

    @ViewBuilder private var panelDetalle: some View {
        if let id = ordenElegidaId, let fila = modelo.visibles.first(where: { (f: AdminOrdenFila) -> Bool in f.id == id }) {
            AdminOrdenDetalleView(fila: fila, alCambiar: {
                Task { await modelo.recargar(api: api) }
            }, incrustado: true)
                .id(fila.id)
                .contenidoCentrado(maximo: Adaptable.anchoPanel)
        } else {
            AdminOrdenSinElegir()
        }
    }

    // MARK: Lista

    private var panelLista: some View {
        NavigationStack {
            // La búsqueda queda fija debajo del título; los chips y los filtros puestos van dentro de lo que se desplaza:
            // al bajar por la lista la cabecera se recoge y deja el espacio a las órdenes (ADM-10).
            VStack(spacing: 0) {
                campoDeBusqueda
                cuerpo
            }
            .background(piel.fondo.ignoresSafeArea())
            .adminTituloBarra("Órdenes", fueraDeLaBarra: tituloAfuera)
            .task(id: modelo.consulta) {
                await modelo.alCambiarConsulta(api: api)
            }
            .task {
                await enfocarSiHaceFalta()
            }
            .onChange(of: enfocarBusqueda) { _, nuevo in
                if nuevo { Task { await enfocarSiHaceFalta() } }
            }
            .sheet(item: $ordenAbierta) { (fila: AdminOrdenFila) in
                AdminOrdenDetalleView(fila: fila, alCambiar: {
                    Task { await modelo.recargar(api: api) }
                })
            }
            .sheet(isPresented: $filtrosAbiertos) {
                AdminFiltrosOrdenesView(modelo: modelo, eventos: eventos)
            }
        }
    }

    /// Da un momento a que la pestaña termine de aparecer y entonces pone el cursor en el buscador.
    private func enfocarSiHaceFalta() async {
        guard enfocarBusqueda else { return }
        try? await Task.sleep(nanoseconds: 350_000_000)
        campoEnfocado = true
        enfocarBusqueda = false
    }

    // MARK: Búsqueda

    /// Fijo arriba y con UNA sola «x» (ADM-R3-09): en un teléfono acostado el teclado ya no lo tapa ni deja dos «x».
    private var campoDeBusqueda: some View {
        AdminCampoBusqueda(texto: busquedaEnlazada, enfocado: $campoEnfocado, marcador: "Folio, correo o nombre")
            .padding(.horizontal, Esp.margen)
            .padding(.top, Esp.s)
            .padding(.bottom, Esp.mini)
            .frame(maxWidth: dosPaneles ? CGFloat.infinity : Adaptable.anchoContenido)
            .frame(maxWidth: .infinity)
    }

    // MARK: Filtros

    /// «Filtros» y un chip por estado, en el orden de siempre.
    @ViewBuilder private var contenidoDeChips: some View {
        botonFiltros
        ForEach(AdminFiltroEstado.allCases, id: \.id) { (filtro: AdminFiltroEstado) in
            AdminChip(titulo: filtro.titulo, activo: filtro == modelo.filtro) {
                modelo.filtro = filtro
            }
            .id(filtro.id)
        }
    }

    /// En tableta y con letra grande los chips se envuelven en varios renglones: todos se ven completos. En un teléfono de
    /// pie y con letra normal van en una fila que se desliza, con los bordes desvanecidos y el chip activo a la vista
    /// (ADM-R6-05, ADM-R4-07). Antes el último quedaba cortado a media palabra.
    @ViewBuilder private func chipsDeEstado(modo: AdminChipsR8.Modo) -> some View {
        switch modo {
        case .envolver:
            AdminFlujoChips(espacio: Esp.s) {
                contenidoDeChips
            }
            .padding(.horizontal, Esp.margen)
            .padding(.vertical, Esp.s)
            .frame(maxWidth: .infinity, alignment: .leading)
        case .menu:
            AdminFlujoChips(espacio: Esp.s) {
                botonFiltros
                menuDeEstado
            }
            .padding(.horizontal, Esp.margen)
            .padding(.vertical, Esp.s)
            .frame(maxWidth: .infinity, alignment: .leading)
        case .desplazar:
            ScrollViewReader { (lector: ScrollViewProxy) in
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: Esp.s) {
                        contenidoDeChips
                    }
                    .padding(.leading, Esp.margen)
                    .padding(.trailing, AdminChipsR8.anchoDelDegradadoFinal)
                    .padding(.vertical, Esp.s + AdminChipsR8.aireVertical)
                }
                .mask { AdminDesvanecidoDeBordes() }
                .onAppear { lector.scrollTo(modelo.filtro.id, anchor: .center) }
                .onChange(of: modelo.filtro) { _, nuevo in
                    withAnimation { lector.scrollTo(nuevo.id, anchor: .center) }
                }
            }
        }
    }

    /// Con letra grande en el teléfono (ADM-R4-07) los ocho estados van en UN botón con menú: la lista de órdenes recupera
    /// la pantalla que se llevaban los chips envueltos.
    private var menuDeEstado: some View {
        Menu {
            ForEach(AdminFiltroEstado.allCases, id: \.id) { (filtro: AdminFiltroEstado) in
                Button {
                    modelo.filtro = filtro
                } label: {
                    if filtro == modelo.filtro {
                        Label(filtro.titulo, systemImage: "checkmark")
                    } else {
                        Text(filtro.titulo)
                    }
                }
            }
        } label: {
            AdminEtiquetaDeMenu(
                titulo: AdminChipsR8.tituloDelMenu(filtro: modelo.filtro),
                activo: modelo.filtro != .todas)
        }
        .accessibilityIdentifier("admin-ordenes-estado")
        .accessibilityHint("Abre la lista de estados de las órdenes")
    }

    private func barraDeFiltros(ancho: CGFloat) -> some View {
        VStack(spacing: 0) {
            chipsDeEstado(modo: AdminChipsR8.modo(ancho: ancho, letraGrande: Adaptable.esLetraGrande(tamanoLetra)))
                .frame(maxWidth: .infinity, alignment: .leading)
            filtrosActivos
        }
    }

    private var botonFiltros: some View {
        let cuantos = modelo.consulta.cantidadEnHoja
        return Button {
            filtrosAbiertos = true
        } label: {
            HStack(spacing: 6) {
                Image(systemName: "line.3.horizontal.decrease")
                    .font(.system(size: 14, weight: .bold))
                Text(cuantos > 0 ? "Filtros · \(cuantos)" : "Filtros")
                    .font(Tipografia.texto(14, cuantos > 0 ? .bold : .medium))
            }
            .foregroundStyle(cuantos > 0 ? piel.seleccionTexto : piel.tinta)
            .padding(.horizontal, 14)
            .frame(minHeight: 44)
            .background(cuantos > 0 ? piel.seleccionRelleno : piel.superficie, in: Capsule())
            .overlay(Capsule().stroke(cuantos > 0 ? piel.seleccionRelleno : piel.borde, lineWidth: cuantos > 0 ? 2 : 1))
            .contentShape(Capsule())
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityLabel(cuantos > 0 ? "Filtros, \(cuantos) puestos" : "Filtros")
        .accessibilityHint("Abre los filtros de canal, fecha y evento")
    }

    /// Lo que está filtrado, con una «x» para quitarlo uno por uno.
    @ViewBuilder private var filtrosActivos: some View {
        let consulta = modelo.consulta
        if consulta.cantidadEnHoja > 0 {
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 8) {
                    if let canal = consulta.canal {
                        AdminChipQuitable(titulo: "Canal: \(AdminEtiquetas.canal(canal))") { modelo.canal = nil }
                    }
                    if let evento = consulta.evento {
                        AdminChipQuitable(titulo: "Evento: \(evento.titulo)") {
                            modelo.evento = nil
                            modelo.zona = nil
                        }
                    }
                    if let zona = consulta.zona {
                        AdminChipQuitable(titulo: "Zona: \(zona.nombre)") { modelo.zona = nil }
                    }
                    if consulta.rango != .cualquiera {
                        AdminChipQuitable(titulo: consulta.rango.titulo) { modelo.rango = .cualquiera }
                    }
                    BotonTexto(titulo: "Quitar filtros", tamano: 14) { modelo.quitarFiltros() }
                }
                .padding(.horizontal, Esp.margen)
                .padding(.bottom, 8)
            }
        }
    }

    // MARK: Cuerpo

    private var cuerpo: some View {
        GeometryReader { (geo: GeometryProxy) in
            // Las órdenes van en dos columnas cuando el ancho útil lo permite (iPad vertical, teléfono acostado) y en tres
            // en iPad horizontal. Los chips y las tarjetas comparten la misma columna centrada (ADM-09).
            let anchoUtil: CGFloat = Adaptable.anchoUtil(geo.size.width, maximo: Adaptable.anchoContenido) - 2 * Esp.margen
            let columnas: Int = AdminDisposicion.columnas(anchoUtil: anchoUtil, maximo: 3)
            ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    barraDeFiltros(ancho: geo.size.width)
                    AdminCargaView(
                        pantalla: modelo.lista,
                        textoCargando: "Cargando órdenes…",
                        detalleSinPermiso: "Tu rol no puede ver las órdenes. Las ventas del día sí las ves en la pestaña Hoy.",
                        reintentar: { Task { await modelo.recargar(api: api) } }
                    ) { _ in
                        contenidoLista(columnas: columnas)
                    }
                    .padding(.horizontal, Esp.margen)
                    .padding(.bottom, 24)
                }
                .frame(maxWidth: Adaptable.anchoContenido)
                .frame(maxWidth: .infinity)
            }
            .refreshable { await modelo.recargar(api: api) }
        }
    }

    @ViewBuilder
    private func contenidoLista(columnas: Int) -> some View {
        avisos
        let filas = modelo.visibles
        if filas.isEmpty {
            vacio
        } else {
            encabezadoLista(cantidad: filas.count)
            // Filas de `columnas` tarjetas del mismo alto: sin huecos bajo la tarjeta corta.
            let renglones: [[AdminOrdenFila]] = Adaptable.partirEnFilas(filas, columnas: columnas)
            LazyVStack(spacing: 0) {
                ForEach(Array(renglones.enumerated()), id: \.offset) { (_: Int, grupo: [AdminOrdenFila]) in
                    HStack(alignment: .top, spacing: 10) {
                        ForEach(grupo, id: \.id) { (fila: AdminOrdenFila) in
                            AdminOrdenRenglon(
                                fila: fila,
                                resaltada: dosPaneles && ordenElegidaId == fila.id
                            ) {
                                abrir(fila)
                            }
                            .onAppear {
                                if fila.id == filas.last?.id {
                                    Task { await modelo.cargarMas(api: api) }
                                }
                            }
                        }
                        if grupo.count < columnas {
                            ForEach(0..<(columnas - grupo.count), id: \.self) { (_: Int) in
                                Color.clear.frame(maxWidth: .infinity, maxHeight: 1)
                            }
                        }
                    }
                }
            }
            pie
        }
    }

    /// «Últimas órdenes» cuando no hay nada filtrado; «Resultados» cuando sí.
    private func encabezadoLista(cantidad: Int) -> some View {
        HStack(alignment: .firstTextBaseline) {
            AdminSeccionTitulo(titulo: modelo.consulta.esVacia ? "Últimas órdenes" : "Resultados")
            Spacer(minLength: 8)
            Text(PromotorTexto.ordenes(cantidad))
                .font(Tipografia.texto(13))
                .foregroundStyle(piel.tintaSuave)
                .tnum()
        }
        .padding(.top, 4)
    }

    @ViewBuilder private var avisos: some View {
        if modelo.cargandoConsulta {
            ProgressView()
                .frame(maxWidth: .infinity, minHeight: 28)
                .accessibilityLabel("Actualizando")
        }
        if let aviso = modelo.avisoFiltroLocal {
            BannerAviso(texto: aviso, tipo: .info)
        }
        // Nunca se enseña el aviso crudo del servidor (habla de índices y de parámetros): solo se dice el periodo en
        // palabras y se ofrece ampliarlo (ADM-01).
        if AdminPeriodoOrdenes.mostrarFranja(avisos: modelo.avisos, consulta: modelo.consulta) {
            AdminFranjaPeriodo {
                modelo.rango = .todoElHistorial
            }
        }
    }

    /// Lo que va debajo de la lista: girador, error al paginar o el final.
    @ViewBuilder private var pie: some View {
        if modelo.cargandoMas {
            ProgressView()
                .frame(maxWidth: .infinity, minHeight: 44)
                .accessibilityLabel("Cargando más órdenes")
        } else if let error = modelo.errorMas {
            VStack(spacing: 4) {
                BannerAviso(texto: "No se pudieron cargar más órdenes. \(error)", tipo: .aviso)
                BotonTexto(titulo: "Reintentar") {
                    Task { await modelo.cargarMas(api: api) }
                }
            }
        } else if !modelo.hayMas {
            Text("Eso es todo: \(Formato.entero(modelo.cargadas)) órdenes cargadas")
                .font(Tipografia.texto(13))
                .foregroundStyle(piel.tintaSuave)
                .tnum()
                .frame(maxWidth: .infinity, minHeight: 44)
        }
    }

    /// Lo que dice la lista cuando no hay nada: «Nada con «x»» si lo que no apareció fue un texto, y nunca culpa a
    /// «los filtros» cuando no hay ninguno puesto (frases en `AdminOrdenesTexto`, gemelas de Android).
    @ViewBuilder private var vacio: some View {
        let mensaje = AdminOrdenesTexto.mensajeVacias(modelo.consulta)
        let accion = accionVacio
        EstadoVacioView(
            icono: modelo.consulta.esVacia ? "doc.text" : "magnifyingglass",
            titulo: mensaje.titulo,
            detalle: mensaje.detalle,
            color: ColorModulo.azul,
            accionTitulo: accion.titulo,
            accion: accion.accion)
    }

    /// Con más páginas por pedir se ofrece «Buscar en más órdenes»; si no, quitar los filtros o actualizar.
    private var accionVacio: (titulo: String?, accion: (() -> Void)?) {
        if modelo.hayMas {
            let pedir: () -> Void = { Task { await modelo.cargarMas(api: api) } }
            return ("Buscar en más órdenes", pedir)
        }
        if modelo.consulta.cantidadDeFiltros > 0 {
            let quitar: () -> Void = { modelo.quitarFiltros() }
            return ("Quitar filtros", quitar)
        }
        if modelo.consulta.esVacia {
            let actualizar: () -> Void = { Task { await modelo.recargar(api: api) } }
            return ("Actualizar", actualizar)
        }
        return (nil, nil)
    }
}

/// «Mostrando los últimos 90 días · Buscar en todo el historial»: una línea fina con el enlace que amplía el periodo.
/// Antes era un bloque tintado con botón con borde y una frase que contradecía al título (ADM-R3-09). Si no cabe en un
/// renglón (letra grande, teléfono acostado), el enlace baja sin «·». Sin nombres de parámetros ni de índices (ADM-01).
struct AdminFranjaPeriodo: View {
    @Environment(\.piel) private var piel
    let ampliar: () -> Void

    private var textoPeriodo: some View {
        Text(AdminPeriodoOrdenes.texto)
            .font(Tipografia.texto(13))
            .foregroundStyle(piel.tintaSuave)
            .multilineTextAlignment(.leading)
    }

    private var enlace: some View {
        Button(action: ampliar) {
            Text(AdminPeriodoOrdenes.botonAmpliar)
                .font(Tipografia.texto(13, .semibold))
                .foregroundStyle(piel.tinta)
                .underline()
                .multilineTextAlignment(.leading)
                .frame(minHeight: Alto.toque, alignment: .leading)
                .contentShape(Rectangle())
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityHint("Busca en todas las órdenes, no solo en las de los últimos 90 días")
    }

    var body: some View {
        ViewThatFits(in: .horizontal) {
            HStack(spacing: Esp.s) {
                textoPeriodo
                Text("·")
                    .font(Tipografia.texto(13, .bold))
                    .foregroundStyle(piel.tintaSuave)
                    .accessibilityHidden(true)
                enlace
            }
            VStack(alignment: .leading, spacing: 0) {
                textoPeriodo
                enlace
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .contain)
    }
}

/// Un filtro puesto, con su «x» para quitarlo.
struct AdminChipQuitable: View {
    @Environment(\.piel) private var piel
    let titulo: String
    let quitar: () -> Void

    var body: some View {
        Button(action: quitar) {
            HStack(spacing: 6) {
                // Un nombre largo baja a un segundo renglón en lugar de cortarse con «…» a media palabra.
                Text(titulo)
                    .font(Tipografia.texto(13, .semibold))
                    .lineLimit(2)
                    .multilineTextAlignment(.leading)
                Image(systemName: "xmark")
                    .font(.system(size: 10, weight: .bold))
            }
            .foregroundStyle(piel.tinta)
            .padding(.horizontal, 12)
            .padding(.vertical, Esp.mini)
            .frame(maxWidth: Adaptable.anchoPanel / 2, minHeight: Alto.toque)
            .background(piel.superficie, in: Capsule())
            .overlay(Capsule().stroke(piel.borde, lineWidth: 1))
            .contentShape(Capsule())
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityLabel("Quitar filtro \(titulo)")
    }
}

// MARK: Hoja de filtros

/// Canal, fecha y evento. Los cambios se aplican al momento: la lista de atrás se actualiza sola.
@MainActor
struct AdminFiltrosOrdenesView: View {
    let modelo: AdminOrdenesModelo
    let eventos: AdminEventosModelo

    @Environment(\.dismiss) private var cerrar
    @Environment(\.piel) private var piel

    private var columnas: [GridItem] {
        [GridItem(.adaptive(minimum: 110), spacing: 8)]
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 20) {
                    seccion("Fecha") {
                        LazyVGrid(columns: columnas, alignment: .leading, spacing: 8) {
                            ForEach(AdminRangoFecha.allCases) { (rango: AdminRangoFecha) in
                                AdminChip(titulo: rango.titulo, activo: modelo.rango == rango, expandir: true) {
                                    modelo.rango = rango
                                }
                            }
                        }
                    }
                    seccion("Canal de venta") {
                        LazyVGrid(columns: columnas, alignment: .leading, spacing: 8) {
                            AdminChip(titulo: "Todos", activo: modelo.canal == nil, expandir: true) {
                                modelo.canal = nil
                            }
                            ForEach(AdminEtiquetas.canalesFiltro, id: \.self) { (canal: String) in
                                AdminChip(
                                    titulo: AdminEtiquetas.canal(canal), activo: modelo.canal == canal, expandir: true
                                ) {
                                    modelo.canal = canal
                                }
                            }
                        }
                    }
                    seccion("Evento") {
                        listaDeEventos
                    }
                    if let zona = modelo.zona {
                        seccion("Zona") {
                            AdminChipQuitable(titulo: zona.nombre) { modelo.zona = nil }
                        }
                    }
                }
                .padding(.horizontal, Esp.margen)
                .padding(.vertical, 16)
            }
            .adminTituloBarra("Filtros", centrado: true)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Listo") { cerrar() }
                        .font(Tipografia.texto(16, .bold))
                }
                ToolbarItem(placement: .cancellationAction) {
                    Button("Quitar todos") { modelo.quitarFiltros() }
                        .font(Tipografia.texto(16))
                        .disabled(modelo.consulta.cantidadDeFiltros == 0)
                }
            }
        }
        .adminHoja()
    }

    private func seccion<Contenido: View>(_ titulo: String, @ViewBuilder contenido: () -> Contenido) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            AdminSeccionTitulo(titulo: titulo)
            contenido()
        }
    }

    @ViewBuilder private var listaDeEventos: some View {
        let lista = eventos.lista.valor ?? []
        if lista.isEmpty {
            Text(eventos.lista.estado.estaCargando ? "Cargando eventos…" : "No hay eventos para elegir.")
                .font(Tipografia.texto(14))
                .foregroundStyle(piel.tintaSuave)
        } else {
            VStack(spacing: 8) {
                AdminChip(titulo: "Todos los eventos", activo: modelo.evento == nil, expandir: true) {
                    modelo.evento = nil
                    modelo.zona = nil
                }
                ForEach(lista, id: \.id) { (evento: AdminEvento) in
                    AdminChip(
                        titulo: evento.titulo, activo: modelo.evento?.id == evento.id, expandir: true
                    ) {
                        if modelo.evento?.id != evento.id { modelo.zona = nil }
                        modelo.evento = AdminEventoFiltro(id: evento.id, titulo: evento.titulo)
                    }
                }
            }
        }
    }
}

// MARK: Renglón de orden

struct AdminOrdenRenglon: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    let fila: AdminOrdenFila
    /// Es la orden abierta en el panel de la derecha (tableta).
    var resaltada = false
    let accion: () -> Void

    private var tono: AdminTono { AdminEtiquetas.tonoOrden(fila.estado, devolucion: fila.devolucion) }

    /// «2 boletos · 1 reembolso»; una orden sin partidas no dice «0 boletos» (se calla ese dato).
    private var lineaBoletos: String? {
        var partes: [String] = []
        if let boletos = AdminOrdenesTexto.boletos(fila.boletos) { partes.append(boletos) }
        if fila.reembolsos > 0 {
            partes.append(fila.reembolsos == 1 ? "1 reembolso" : "\(fila.reembolsos) reembolsos")
        }
        return partes.isEmpty ? nil : partes.joined(separator: " · ")
    }

    var body: some View {
        Button(action: accion) {
            VStack(alignment: .leading, spacing: Adaptable.esLetraGrande(tamanoLetra) ? 4 : 8) {
                primeraLinea
                if let evento = fila.evento {
                    // El evento va en su propia línea y se lee completo (hasta dos renglones).
                    Text(evento)
                        .font(Tipografia.texto(14))
                        .foregroundStyle(piel.tintaSuave)
                        .lineLimit(2)
                        .multilineTextAlignment(.leading)
                }
                segundaLinea
                if let devolucion = fila.devolucion {
                    Text(AdminEtiquetas.fraseDevolucion(devolucion))
                        .font(Tipografia.texto(13))
                        .foregroundStyle(piel.tintaSuave)
                        .multilineTextAlignment(.leading)
                        .fixedSize(horizontal: false, vertical: true)
                }
                if fila.descuadre {
                    descuadre
                }
            }
            // Con varias columnas todos los renglones de una fila miden lo mismo (ADM-09).
            .frame(maxHeight: .infinity, alignment: .top)
            .renglonPlano(resaltado: resaltada)
            .contentShape(Rectangle())
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityHint("Abre el detalle de la orden")
        .accessibilityAddTraits(resaltada ? AccessibilityTraits.isSelected : AccessibilityTraits())
    }

    private var textoTitulo: some View {
        Text(fila.titulo)
            .font(Tipografia.texto(16, .bold))
            .foregroundStyle(piel.tinta)
            .multilineTextAlignment(.leading)
    }

    private var textoImporte: some View {
        Text(AdminFormato.importe(fila.esperado, moneda: fila.moneda))
            .font(Tipografia.cifra(17))
            .foregroundStyle(piel.tinta)
            .lineLimit(1)
            .fixedSize(horizontal: true, vertical: false)
    }

    /// El nombre hasta en dos renglones y el importe fijo a la derecha, igual en todas las tarjetas (ADM-10);
    /// con letra grande el nombre puede usar hasta tres renglones y el importe baja debajo, sin cortarse.
    @ViewBuilder private var primeraLinea: some View {
        if Adaptable.esLetraGrande(tamanoLetra) {
            // Con letra grande el importe se queda al lado del nombre si caben los dos en un renglón (una línea menos por
            // orden: se ven más órdenes por pantalla, ADM-R4-07); si no, baja debajo y el nombre usa hasta tres renglones.
            ViewThatFits(in: .horizontal) {
                HStack(alignment: .firstTextBaseline, spacing: Esp.s) {
                    textoTitulo
                        .lineLimit(1)
                        .fixedSize(horizontal: true, vertical: false)
                    Spacer(minLength: Esp.s)
                    textoImporte
                }
                VStack(alignment: .leading, spacing: Esp.mini) {
                    textoTitulo.lineLimit(3)
                    textoImporte
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        } else {
            EtiquetaValorBT(espacio: Esp.s) {
                // Hasta dos renglones: «María Fernanda de los Ángeles» ya no se corta con «…» donde sobra ancho (ADM-R6-05).
                textoTitulo.lineLimit(2)
            } valor: {
                textoImporte
            }
        }
    }

    private var etiquetaEstado: some View {
        AdminEtiquetita(
            texto: AdminEtiquetas.etiquetaOrden(fila.estado, devolucion: fila.devolucion),
            color: tono.color(piel), lineas: 2)
    }

    @ViewBuilder private var textoBoletos: some View {
        if let linea = lineaBoletos {
            Text(linea)
                .font(Tipografia.texto(13))
                .foregroundStyle(piel.tintaSuave)
                .tnum()
        }
    }

    @ViewBuilder private var textoFecha: some View {
        if let fecha = AdminFormato.fechaHora(fila.creada) {
            Text(fecha)
                .font(Tipografia.texto(12))
                .foregroundStyle(piel.tintaSuave)
                .tnum()
        }
    }

    /// Estado, boletos y fecha: los tres en un renglón; si no caben, la fecha baja; con letra muy grande, los tres uno
    /// debajo del otro. Nada se corta con «…».
    private var segundaLinea: some View {
        ViewThatFits(in: .horizontal) {
            HStack(alignment: .center, spacing: 8) {
                etiquetaEstado
                textoBoletos.lineLimit(1)
                Spacer(minLength: 8)
                textoFecha.lineLimit(1)
            }
            VStack(alignment: .leading, spacing: Esp.mini) {
                HStack(alignment: .center, spacing: 8) {
                    etiquetaEstado
                    textoBoletos.lineLimit(1)
                }
                textoFecha.lineLimit(1)
            }
            VStack(alignment: .leading, spacing: Esp.mini) {
                etiquetaEstado
                textoBoletos
                textoFecha
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private var descuadre: some View {
        HStack(spacing: 6) {
            Image(systemName: "exclamationmark.triangle.fill")
                .font(.system(size: 12, weight: .semibold))
                .foregroundStyle(piel.aviso)
            Text("El cobro no coincide con lo facturado")
                .font(Tipografia.texto(12, .semibold))
                .foregroundStyle(AdminColores.textoSobreTinte(piel.aviso, piel: piel))
        }
    }
}

// MARK: Detalle de la orden (hoja)

/// La hoja de una orden, con los DATOS primero: monto, estado y folio arriba; luego las acciones frecuentes en una sola
/// fila, el comprador, el pago, los importes, los boletos y la línea de tiempo; y, al final, «Solicitar reembolso» con su
/// confirmación (ADM-03). Siempre a alto completo: a media altura cortaba el contenido y en iPad ocupaba el 30 %.
@MainActor
struct AdminOrdenDetalleView: View {
    @Environment(\.api) private var api
    @Environment(\.piel) private var piel
    @Environment(\.openURL) private var abrirURL
    @Environment(SessionStore.self) private var sesion
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    let fila: AdminOrdenFila
    /// Se llama cuando la orden cambió (un reembolso pedido): la lista de atrás se vuelve a pedir.
    var alCambiar: () -> Void = {}
    /// Va en un panel al lado de la lista (tableta): sin botón de cerrar ni filo de hoja.
    var incrustado = false
    @State private var modelo = AdminOrdenDetalleModelo()
    /// «Solicitar reembolso» abre la hoja de Admin de negocio: todo o una parte, con el importe escrito para confirmar.
    @State private var ordenParaReembolsar: NegOrdenParaReembolso?
    @State private var confirmarCancelar = false
    @State private var folioCopiado = false

    private var rol: String? { sesion.usuario?.role }

    /// En la hoja, con letra normal, la cabecera no se desliza. Con letra grande se comería media pantalla.
    private var cabeceraFija: Bool { !incrustado && !Adaptable.esLetraGrande(tamanoLetra) }

    private var cabecera: some View {
        AdminOrdenCabecera(
            fila: fila, conCerrar: !incrustado,
            devolucion: modelo.pantalla.valor?.devolucion ?? fila.devolucion)
    }

    var body: some View {
        VStack(spacing: 0) {
            // El título y la X se quedan arriba: al deslizar, el contenido ya no sube encima del asa de la hoja.
            if cabeceraFija {
                cabecera
                    .frame(maxWidth: Adaptable.anchoPanel, alignment: .leading)
                    .frame(maxWidth: .infinity)
                    .padding(.horizontal, Esp.margen)
                    .padding(.top, V4Espacio.s6)
                    .padding(.bottom, V4Espacio.s2)
                    .v4CabeceraFundida()
            }
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    if !cabeceraFija { cabecera }
                    AdminCargaView(
                        pantalla: modelo.pantalla,
                        textoCargando: "Cargando la orden…",
                        detalleSinPermiso: "Tu rol no puede ver el detalle de las órdenes.",
                        reintentar: { Task { await modelo.cargar(api: api, id: fila.id) } }
                    ) { (detalle: AdminOrdenDetalle) in
                        VStack(alignment: .leading, spacing: 16) {
                            // Con letra normal las acciones van en una barra fija abajo. Con letra grande esa barra comería
                            // media pantalla, y al final de la hoja nadie las veía (ADM-R3-08): pasan a la página, JUSTO
                            // debajo de la cabecera, en una fila que se acomoda sin dejar un hueco (ADM-R4-01).
                            if accionesEnLaPagina {
                                acciones(detalle)
                            }
                            AdminOrdenSecciones(detalle: detalle, fila: fila)
                            if AdminPermisos.puedeReembolsar(rol: rol, estado: detalle.estado) {
                                AdminOrdenReembolsoAccion(
                                    cargando: modelo.accionEnCurso == .reembolsar,
                                    deshabilitado: modelo.accionEnCurso != nil,
                                    solicitar: {
                                        ordenParaReembolsar = NegOrdenParaReembolso(
                                            id: fila.id, folio: fila.folio, titulo: fila.evento ?? "Tu evento")
                                    })
                            }
                            if AdminCancelacionCalculo.puedeCancelar(rol: rol, estado: detalle.estado) {
                                AdminOrdenCancelarAccion(
                                    cargando: modelo.accionEnCurso == .cancelar,
                                    deshabilitado: modelo.accionEnCurso != nil,
                                    solicitar: { confirmarCancelar = true })
                            }
                        }
                    }
                }
                // En iPad la hoja es ancha: el contenido se queda en una columna legible y centrada.
                .frame(maxWidth: Adaptable.anchoPanel, alignment: .leading)
                .frame(maxWidth: .infinity)
                .padding(.horizontal, Esp.margen)
                .padding(.top, cabeceraFija ? V4Espacio.s3 : (incrustado ? 16 : V4Espacio.s6))
                .padding(.bottom, 32)
            }
        }
        .safeAreaInset(edge: .bottom, spacing: 0) {
            if !accionesEnLaPagina, let detalle = modelo.pantalla.valor {
                VStack(spacing: 0) {
                    Divider().overlay(piel.borde)
                    acciones(detalle)
                        .frame(maxWidth: Adaptable.anchoPanel)
                        .padding(.horizontal, Esp.margen)
                        .padding(.top, Esp.m)
                        .padding(.bottom, Esp.s)
                }
                .frame(maxWidth: .infinity)
                .background(piel.fondo)
            }
        }
        .adminHoja(esHoja: !incrustado)
        .refreshable { await modelo.cargar(api: api, id: fila.id) }
        .task { await modelo.cargar(api: api, id: fila.id) }
        .onChange(of: modelo.cambios) { _, _ in alCambiar() }
        // La hoja dice por sí sola cómo terminó (hecho, ya estaba o respuesta perdida); aquí solo se vuelve a leer la orden y
        // se avisa a la lista de atrás.
        .hojaReembolsoNegocio($ordenParaReembolsar) { (_: String, ok: Bool) in
            if ok { Task { await modelo.despuesDeUnReembolso(api: api, id: fila.id) } }
        }
        .hojaConfirmacion(
            $confirmarCancelar,
            titulo: "¿Cancelar la orden \(fila.folio)?",
            mensaje: AdminCancelacionCalculo.mensajeDeConfirmacion(folio: fila.folio),
            textoAccion: "Sí, cancelar la orden",
            peligro: true,
            alConfirmar: {
                if let detalle = modelo.pantalla.valor {
                    Task { await modelo.cancelar(api: api, orden: detalle, motivo: "Cancelada desde la app") }
                }
            }
        )
        .hojaMensaje($modelo.mensaje)
    }

    /// Con letra grande las acciones van en la página, debajo de la cabecera; con la normal, en la barra fija de abajo.
    private var accionesEnLaPagina: Bool { Adaptable.esLetraGrande(tamanoLetra) }

    private func acciones(_ detalle: AdminOrdenDetalle) -> AdminOrdenAcciones {
        AdminOrdenAcciones(
            detalle: detalle,
            rol: rol,
            accionEnCurso: modelo.accionEnCurso,
            folioCopiado: folioCopiado,
            copiarFolio: { copiar(detalle.folio) },
            escribir: { escribir(detalle) },
            llamar: { llamar(detalle) },
            reenviar: { Task { await modelo.reenviar(api: api, orden: detalle) } })
    }

    private func copiar(_ folio: String) {
        UIPasteboard.general.string = folio
        Haptica.exito()
        folioCopiado = true
        Task {
            try? await Task.sleep(nanoseconds: 2_000_000_000)
            folioCopiado = false
        }
    }

    private func escribir(_ detalle: AdminOrdenDetalle) {
        guard let correo = AdminCorreoRelleno.real(detalle.correo) else { return }
        if let url = Soporte.urlCorreo(para: correo, asunto: "Tu orden \(detalle.folio)", cuerpo: "") {
            abrirURL(url)
        }
    }

    private func llamar(_ detalle: AdminOrdenDetalle) {
        guard let telefono = detalle.telefono else { return }
        let digitos = telefono.filter { $0.isNumber || $0 == "+" }
        if !digitos.isEmpty, let url = URL(string: "tel:\(digitos)") {
            abrirURL(url)
        }
    }
}

/// Las acciones frecuentes en UNA fila compacta (ícono arriba, palabra corta abajo): escribir, llamar, reenviar y copiar
/// el folio. Si no caben en una fila, pasan a dos renglones PAREJOS (3 acciones: 2 y 1, y la sola ocupa todo el ancho: sin
/// hueco) y, en último caso, a uno por renglón con el texto en dos líneas. El reembolso no está aquí: va al final.
struct AdminOrdenAcciones: View {
    @Environment(\.piel) private var piel
    let detalle: AdminOrdenDetalle
    let rol: String?
    let accionEnCurso: AdminAccionOrden?
    let folioCopiado: Bool
    let copiarFolio: () -> Void
    let escribir: () -> Void
    let llamar: () -> Void
    let reenviar: () -> Void

    private var puedeReenviar: Bool {
        AdminPermisos.puedeReenviar(rol: rol, estado: detalle.estado, correo: AdminCorreoRelleno.real(detalle.correo))
    }

    private var acciones: [AdminAccionRapida] {
        AdminAccionesOrden.rapidas(
            correo: AdminCorreoRelleno.real(detalle.correo), telefono: detalle.telefono, puedeReenviar: puedeReenviar)
    }

    private func icono(_ accion: AdminAccionRapida) -> String {
        switch accion {
        case .escribir: return "envelope"
        case .llamar: return "phone"
        case .reenviar: return "paperplane"
        case .copiarFolio: return folioCopiado ? "checkmark" : "doc.on.doc"
        }
    }

    private func ejecutar(_ accion: AdminAccionRapida) {
        switch accion {
        case .escribir: escribir()
        case .llamar: llamar()
        case .reenviar: reenviar()
        case .copiarFolio: copiarFolio()
        }
    }

    /// `rigido`: el texto va en una sola línea y no se encoge, así «cabe en este renglón» se mide de verdad.
    private func boton(_ accion: AdminAccionRapida, rigido: Bool) -> some View {
        let titulo: String = AdminAccionesOrden.titulo(accion, folioCopiado: folioCopiado)
        let enCurso: Bool = accion == .reenviar && accionEnCurso == .reenviar
        return Button {
            ejecutar(accion)
        } label: {
            VStack(spacing: Esp.mini) {
                if enCurso {
                    ProgressView().frame(height: 22)
                } else {
                    Image(systemName: icono(accion))
                        .font(.system(size: 18, weight: .semibold))
                        .frame(height: 22)
                }
                Text(titulo)
                    .font(Tipografia.texto(12, .semibold))
                    .lineLimit(rigido ? 1 : 2)
                    .multilineTextAlignment(.center)
                    .fixedSize(horizontal: rigido, vertical: true)
            }
            .foregroundStyle(piel.tinta)
            .padding(.horizontal, Esp.s)
            .frame(maxWidth: .infinity, minHeight: 64)
            .background(piel.superficie, in: RoundedRectangle(cornerRadius: Radio.tarjeta, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: Radio.tarjeta, style: .continuous).stroke(piel.borde, lineWidth: 1)
            )
            .contentShape(RoundedRectangle(cornerRadius: Radio.tarjeta, style: .continuous))
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityLabel(titulo)
        .accessibilityIdentifier("admin-orden-accion-" + accion.rawValue)
    }

    /// Las acciones en renglones de a lo más `maximoPorFila`, repartidas parejo; los botones de un renglón se reparten todo
    /// el ancho, así el último, si queda solo, no deja un hueco al lado.
    private func renglones(maximoPorFila: Int, rigido: Bool) -> some View {
        let partes: [[AdminAccionRapida]] = AdminAccionesOrdenR7.renglones(acciones, maximoPorFila: maximoPorFila)
        return VStack(spacing: 8) {
            ForEach(Array(partes.enumerated()), id: \.offset) { _, fila in
                HStack(spacing: 8) {
                    ForEach(fila, id: \.rawValue) { (accion: AdminAccionRapida) in
                        boton(accion, rigido: rigido)
                    }
                }
            }
        }
    }

    var body: some View {
        let todas: Int = min(4, max(1, acciones.count))
        ViewThatFits(in: .horizontal) {
            renglones(maximoPorFila: todas, rigido: true)
            renglones(maximoPorFila: 2, rigido: true)
            renglones(maximoPorFila: 1, rigido: false)
        }
        .disabled(accionEnCurso != nil)
    }
}

/// «Solicitar reembolso»: lo único destructivo de la hoja, al final y con su confirmación.
struct AdminOrdenReembolsoAccion: View {
    @Environment(\.piel) private var piel
    let cargando: Bool
    let deshabilitado: Bool
    let solicitar: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: Esp.s) {
            // Aparte de las acciones de siempre (Escribir, Reenviar, Copiar folio): una raya y 24 pt de aire, y en texto rojo,
            // no una pastilla roja de ancho completo pegada a ellas cuando se llega al final (capturas iPhone, ronda 1).
            Divider().overlay(piel.borde)
            AdminSeccionTitulo(titulo: "Reembolso")
                .padding(.top, Esp.s)
            BotonBT(
                titulo: "Solicitar reembolso", estilo: .texto, icono: "arrow.uturn.backward",
                cargando: cargando, peligro: true, accion: solicitar)
                .disabled(deshabilitado)
                // El estilo de texto no se apaga solo al deshabilitarse: se atenúa a mano (salvo mientras gira).
                .opacity(deshabilitado && !cargando ? 0.5 : 1)
            Text("El dinero se devuelve desde el portal de pagos.")
                .font(Tipografia.texto(12))
                .foregroundStyle(piel.tintaSuave)
                .multilineTextAlignment(.leading)
        }
        .padding(.top, Esp.l)
    }
}

/// «Cancelar la orden»: solo una orden sin pagar. Libera sus boletos; no devuelve dinero. Va con su confirmación.
struct AdminOrdenCancelarAccion: View {
    @Environment(\.piel) private var piel
    let cargando: Bool
    let deshabilitado: Bool
    let solicitar: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: Esp.s) {
            Divider().overlay(piel.borde)
            AdminSeccionTitulo(titulo: "Cancelar")
                .padding(.top, Esp.s)
            BotonBT(
                titulo: "Cancelar la orden", estilo: .texto, icono: "ph_x_circle",
                cargando: cargando, peligro: true, accion: solicitar)
                .disabled(deshabilitado)
                .opacity(deshabilitado && !cargando ? 0.5 : 1)
            Text("La orden no se cobró: al cancelarla, sus boletos quedan libres. Si ya se pagó, pide el reembolso.")
                .font(Tipografia.texto(12))
                .foregroundStyle(piel.tintaSuave)
                .multilineTextAlignment(.leading)
        }
        .padding(.top, Esp.l)
    }
}

/// Lo que ya se sabe de la orden desde la lista: se ve de inmediato mientras llega el detalle. Cabecera compacta: nombre,
/// monto, estado y folio, sin botones; lo demás va debajo.
struct AdminOrdenCabecera: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    let fila: AdminOrdenFila
    /// `false` en el panel de la tableta: ahí no hay hoja que cerrar.
    var conCerrar = true
    var devolucion: Devolucion? = nil

    private var etiquetaEstado: some View {
        AdminEtiquetita(
            texto: AdminEtiquetas.etiquetaOrden(fila.estado, devolucion: devolucion),
            color: AdminEtiquetas.tonoOrden(fila.estado, devolucion: devolucion).color(piel),
            lineas: 2)
    }

    /// El folio crece con la letra del sistema (antes era de tamaño fijo y se quedaba chico entre letras grandes).
    private var textoFolio: some View {
        Text("Folio \(fila.folio)")
            .font(Font.system(.footnote, design: .monospaced, weight: .medium))
            .foregroundStyle(piel.tintaSuave)
            .textSelection(.enabled)
            .fixedSize(horizontal: false, vertical: true)
    }

    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            VStack(alignment: .leading, spacing: 6) {
                Text(fila.titulo)
                    .font(Tipografia.texto(22, .bold))
                    .foregroundStyle(piel.tinta)
                    .multilineTextAlignment(.leading)
                    .accessibilityAddTraits(.isHeader)
                Text(AdminFormato.importe(fila.esperado, moneda: fila.moneda))
                    .font(Tipografia.cifra(30))
                    .foregroundStyle(piel.tinta)
                    .lineLimit(1)
                    .minimumScaleFactor(0.6)
                if let devolucion {
                    Text(AdminEtiquetas.fraseDevolucion(devolucion))
                        .font(Tipografia.texto(15))
                        .foregroundStyle(piel.tintaSuave)
                        .fixedSize(horizontal: false, vertical: true)
                }
                if Adaptable.esLetraGrande(tamanoLetra) {
                    VStack(alignment: .leading, spacing: Esp.mini) {
                        etiquetaEstado
                        textoFolio
                    }
                } else {
                    ViewThatFits(in: .horizontal) {
                        HStack(spacing: 8) {
                            etiquetaEstado
                            textoFolio
                        }
                        VStack(alignment: .leading, spacing: Esp.mini) {
                            etiquetaEstado
                            textoFolio
                        }
                    }
                }
            }
            Spacer(minLength: 0)
            if conCerrar {
                AdminBotonCerrar()
            }
        }
    }
}

/// Un bloque con título y renglones dentro de una tarjeta.
struct AdminBloque<Contenido: View>: View {
    @Environment(\.piel) private var piel
    let titulo: String
    @ViewBuilder var contenido: () -> Contenido

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            AdminSeccionTitulo(titulo: titulo)
            VStack(spacing: 6) {
                contenido()
            }
            .tarjeta(piel, relleno: 14)
        }
    }
}

struct AdminOrdenSecciones: View {
    let detalle: AdminOrdenDetalle
    let fila: AdminOrdenFila

    /// Los datos de la orden, en el orden en que se consultan: la orden, el comprador, los boletos, los importes, el
    /// pago, lo que le pasó a la orden y sus reembolsos.
    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            AdminOrdenResumen(detalle: detalle)
            AdminOrdenComprador(detalle: detalle)
            if !detalle.partidas.isEmpty {
                AdminOrdenBoletos(detalle: detalle)
            }
            AdminOrdenImportes(detalle: detalle)
            if detalle.pago != nil {
                AdminOrdenPago(detalle: detalle, descuadre: fila.descuadre, cobrado: fila.cobrado)
            }
            AdminOrdenLineaTiempo(detalle: detalle)
            if !detalle.reembolsos.isEmpty {
                AdminOrdenReembolsos(detalle: detalle)
            }
        }
    }
}

/// Lo que la cabecera no dice: el evento, el canal y, si no hay bloque de pago, cómo se pagó. El estado y los boletos ya
/// van arriba y en su bloque; repetirlos aquí era relleno.
struct AdminOrdenResumen: View {
    let detalle: AdminOrdenDetalle

    var body: some View {
        AdminBloque(titulo: "La orden") {
            if let evento = detalle.evento {
                AdminFilaDato(titulo: "Evento", valor: evento)
            }
            AdminFilaDato(titulo: "Canal de venta", valor: AdminEtiquetas.canal(detalle.canal))
            if detalle.pago == nil, let metodo = detalle.metodoPago {
                AdminFilaDato(titulo: "Método de pago", valor: AdminEtiquetas.metodoPago(metodo))
            }
        }
    }
}

/// Quién compró, con su correo y su teléfono a la vista (los botones de arriba los usan). Con letra grande la etiqueta y
/// el dato se apilan: el correo no se parte a media palabra.
struct AdminFilaContacto: View {
    @Environment(\.piel) private var piel
    let titulo: String
    let valor: String

    var body: some View {
        EtiquetaValorBT(espacio: Esp.s) {
            Text(titulo)
                .font(Tipografia.texto(15))
                .foregroundStyle(piel.tintaSuave)
        } valor: {
            Text(valor)
                .font(Tipografia.texto(15, .semibold))
                .foregroundStyle(piel.tinta)
                .multilineTextAlignment(.leading)
                .lineLimit(2)
                .minimumScaleFactor(0.75)
                .fixedSize(horizontal: false, vertical: true)
                .textSelection(.enabled)
                .tnum()
        }
        .padding(.vertical, Esp.mini / 2)
        .accessibilityElement(children: .combine)
    }
}

struct AdminOrdenComprador: View {
    let detalle: AdminOrdenDetalle

    var body: some View {
        AdminBloque(titulo: "Comprador") {
            AdminFilaDato(titulo: "Nombre", valor: detalle.comprador ?? "Sin nombre")
            if let correo = AdminCorreoRelleno.real(detalle.correo) {
                AdminFilaContacto(titulo: "Correo", valor: correo)
            } else {
                AdminFilaDato(
                    titulo: "Correo",
                    valor: (detalle.canal ?? "").uppercased() == "TAQUILLA" ? "Venta en taquilla · sin correo" : "Sin correo")
            }
            if let telefono = detalle.telefono, !telefono.isEmpty {
                AdminFilaContacto(titulo: "Teléfono", valor: telefono)
            }
        }
    }
}

/// Lo que le pasó a la orden, del más viejo al más nuevo: creada, pagada, reembolsos.
struct AdminOrdenLineaTiempo: View {
    @Environment(\.piel) private var piel
    let detalle: AdminOrdenDetalle

    private var pasos: [AdminPasoTiempo] {
        AdminLineaTiempoOrden.pasos(
            creada: detalle.creada, completada: detalle.completada, reembolsada: detalle.reembolsada,
            reembolsos: detalle.reembolsos)
    }

    @ViewBuilder var body: some View {
        let lista: [AdminPasoTiempo] = pasos
        if !lista.isEmpty {
            AdminBloque(titulo: "Línea de tiempo") {
                VStack(alignment: .leading, spacing: 0) {
                    ForEach(Array(lista.enumerated()), id: \.element.id) { (indice: Int, paso: AdminPasoTiempo) in
                        let ultimo: Bool = indice == lista.count - 1
                        HStack(alignment: .top, spacing: 12) {
                            VStack(spacing: 0) {
                                Circle()
                                    .fill(ultimo ? piel.acento : piel.tintaSuave)
                                    .frame(width: 10, height: 10)
                                    .padding(.top, 5)
                                if !ultimo {
                                    Rectangle()
                                        .fill(piel.borde)
                                        .frame(width: 2)
                                        .frame(maxHeight: .infinity)
                                }
                            }
                            .frame(width: 10)
                            VStack(alignment: .leading, spacing: 2) {
                                Text(paso.titulo)
                                    .font(Tipografia.texto(15, .semibold))
                                    .foregroundStyle(piel.tinta)
                                    .multilineTextAlignment(.leading)
                                Text(AdminFormato.fechaHora(paso.iso) ?? "")
                                    .font(Tipografia.texto(13))
                                    .foregroundStyle(piel.tintaSuave)
                                    .tnum()
                            }
                            .padding(.bottom, ultimo ? 0 : 12)
                            .frame(maxWidth: .infinity, alignment: .leading)
                        }
                    }
                }
                .accessibilityElement(children: .combine)
            }
        }
    }
}

struct AdminOrdenImportes: View {
    let detalle: AdminOrdenDetalle

    private func texto(_ valor: Double) -> String {
        AdminFormato.importe(valor, moneda: detalle.moneda)
    }

    var body: some View {
        AdminBloque(titulo: "Importes") {
            if let subtotal = detalle.subtotal {
                AdminFilaDato(titulo: "Subtotal", valor: texto(subtotal))
            }
            if let cargos = detalle.cargos, cargos > 0 {
                AdminFilaDato(titulo: "Cargo por servicio", valor: texto(cargos))
            }
            if let descuento = detalle.descuento, descuento > 0 {
                AdminFilaDato(titulo: "Descuento", valor: "-" + texto(descuento))
            }
            if let impuestos = detalle.impuestos, impuestos > 0 {
                AdminFilaDato(titulo: "Impuestos", valor: texto(impuestos))
            }
            if let total = detalle.total {
                AdminFilaDato(titulo: "Total", valor: texto(total), destacado: true)
            }
            if detalle.reembolsado > 0 {
                AdminFilaDato(titulo: "Reembolsado", valor: texto(detalle.reembolsado))
            }
        }
    }
}

struct AdminOrdenPago: View {
    @Environment(\.piel) private var piel
    let detalle: AdminOrdenDetalle
    let descuadre: Bool
    let cobrado: Double?

    var body: some View {
        AdminBloque(titulo: "Pago") {
            if let pago = detalle.pago {
                AdminFilaDato(titulo: "Estado del cobro", valor: AdminEtiquetas.estadoPago(pago.estado))
                AdminFilaDato(titulo: "Pasarela", valor: AdminEtiquetas.pasarela(pago.pasarela))
                AdminFilaDato(titulo: "Forma de pago", valor: AdminEtiquetas.metodoPago(pago.metodo ?? detalle.metodoPago))
                if let tarjeta = pago.tarjeta {
                    AdminFilaDato(titulo: "Tarjeta", valor: tarjeta)
                }
                if let monto = pago.monto {
                    AdminFilaDato(titulo: "Cobrado", valor: AdminFormato.importe(monto, moneda: pago.moneda ?? detalle.moneda))
                }
                if let fecha = AdminFormato.fechaHora(pago.procesadoEn) {
                    AdminFilaDato(titulo: "Procesado", valor: fecha)
                }
                if let error = pago.error {
                    Text("Motivo del rechazo: \(error)")
                        .font(Tipografia.texto(14))
                        .foregroundStyle(piel.peligro)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
                if descuadre, let cobrado {
                    Text("El banco liquidó \(AdminFormato.importe(cobrado, moneda: detalle.moneda)) y la orden dice otra cantidad. Conviene revisarlo con finanzas.")
                        .font(Tipografia.texto(14))
                        .foregroundStyle(piel.aviso)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
            }
        }
    }
}

struct AdminOrdenBoletos: View {
    @Environment(\.piel) private var piel
    let detalle: AdminOrdenDetalle

    var body: some View {
        AdminBloque(titulo: "Boletos (\(detalle.cantidadBoletos))") {
            ForEach(detalle.partidas, id: \.id) { (partida: AdminPartida) in
                AdminPartidaView(partida: partida, moneda: detalle.moneda)
            }
        }
    }
}

struct AdminPartidaView: View {
    @Environment(\.piel) private var piel
    let partida: AdminPartida
    let moneda: String

    /// Cuántos renglones de boleto se listan por partida; el resto se resume en «y N más».
    private let maximo = 8

    /// «2 × Adulto»; con el tipo genérico («General») «1 boleto»: el renglón de abajo ya dice «Admisión general» (ADM-R3-08).
    private var titulo: String {
        AdminPartidaR8.titulo(cantidad: partida.cantidad, tipoComprador: partida.tipoComprador)
    }

    var body: some View {
        // La admisión general se junta en un renglón por estado («Admisión general × 3»): ni «Fila GENERAL · Asiento 1»
        // ni el código técnico de cada boleto (ADM-03).
        let filas: [AdminFilaBoleto] = AdminBoletoTexto.filas(partida.boletos)
        VStack(alignment: .leading, spacing: 6) {
            AdminFilaDato(
                titulo: titulo,
                valor: partida.subtotal.map { AdminFormato.importe($0, moneda: moneda) } ?? "")
            ForEach(Array(filas.prefix(maximo)), id: \.id) { (fila: AdminFilaBoleto) in
                AdminBoletoRenglon(fila: fila)
            }
            if filas.count > maximo {
                Text("y \(filas.count - maximo) más")
                    .font(Tipografia.texto(14, .semibold))
                    .foregroundStyle(piel.tintaSuave)
                    .padding(.leading, 12)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
    }
}

struct AdminBoletoRenglon: View {
    @Environment(\.piel) private var piel
    let fila: AdminFilaBoleto

    var body: some View {
        EtiquetaValorBT(espacio: 8) {
            VStack(alignment: .leading, spacing: 2) {
                Text(fila.texto)
                    .font(Tipografia.texto(14, .semibold))
                    .foregroundStyle(piel.tinta)
                    .multilineTextAlignment(.leading)
                    .fixedSize(horizontal: false, vertical: true)
                if let codigo = fila.codigo {
                    Text(codigo)
                        .font(Font.system(.caption, design: .monospaced, weight: .medium))
                        .foregroundStyle(piel.tintaSuave)
                        .lineLimit(1)
                        .minimumScaleFactor(0.7)
                        .textSelection(.enabled)
                }
            }
        } valor: {
            AdminEtiquetita(texto: AdminEtiquetas.estadoBoleto(fila.estado), color: piel.tintaSuave)
        }
        .padding(.leading, 12)
        .accessibilityElement(children: .combine)
    }
}

struct AdminOrdenReembolsos: View {
    @Environment(\.piel) private var piel
    let detalle: AdminOrdenDetalle

    var body: some View {
        AdminBloque(titulo: "Reembolsos") {
            ForEach(detalle.reembolsos, id: \.id) { (reembolso: AdminReembolso) in
                VStack(alignment: .leading, spacing: 2) {
                    AdminFilaDato(
                        titulo: AdminEtiquetas.motivoReembolso(reembolso.motivo),
                        valor: AdminFormato.importe(reembolso.monto, moneda: detalle.moneda))
                    Text(AdminEtiquetas.estadoReembolso(reembolso.estado))
                        .font(Tipografia.texto(13, .semibold))
                        .foregroundStyle(piel.tintaSuave)
                    if let notas = reembolso.notas {
                        Text(notas)
                            .font(Tipografia.texto(13))
                            .foregroundStyle(piel.tintaSuave)
                    }
                }
            }
        }
    }
}
