import SwiftUI

// «Órdenes» en el sistema v4 (maqueta `32-ordenes`): el título, el buscador, los filtros como chips con menú (Estado, Canal, Evento,
// Fecha) y la lista de «Últimas órdenes» en tarjetas con el círculo de iniciales teñido con el color del evento, el nombre y el total,
// el evento, el canal con su ícono, cuándo y cuántos boletos, el folio en letra de código y el estado como chip. Mismos datos, mismos
// filtros (los reales del API: estado, canal, evento y fecha), mismas hojas y mismos identificadores que `AdminOrdenesView`, que se
// conserva para el panel de la tableta. El detalle de una orden sigue siendo `AdminOrdenDetalleView`.

@MainActor
struct V4AdminOrdenesView: View {
    let modelo: AdminOrdenesModelo
    /// Para el filtro de evento y para teñir cada orden con el color de su evento.
    let eventos: AdminEventosModelo
    /// «Buscar» desde Hoy abre esta pestaña con el cursor ya en el buscador.
    @Binding var enfocarBusqueda: Bool
    /// El título «Órdenes» lo pone la pieza de afuera (la que lleva Órdenes · Reembolsos · Compradores).
    var tituloAfuera = false
    /// Lo que mide el contenido en iPad (ventana menos riel) y el alto de la ventana: con 0 se supone teléfono (una columna).
    var anchoUtil: CGFloat = 0
    var alto: CGFloat = 0

    @Environment(\.api) private var api
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    @State private var ordenAbierta: AdminOrdenFila?
    @State private var ordenElegidaId: String?
    @FocusState private var campoEnfocado: Bool

    private var modo: AdminTabletaV4.Modo { AdminTabletaV4.modo(anchoUtil: anchoUtil, alto: alto) }
    /// iPad acostado: la lista a la izquierda y la orden elegida a la derecha.
    private var dosPaneles: Bool { modo == .horizontal }

    private var busquedaEnlazada: Binding<String> {
        Binding<String>(
            get: { modelo.busqueda },
            set: { (nuevo: String) in modelo.busqueda = nuevo })
    }

    /// El matiz del arte de cada evento, por id: lo que tiñe el círculo de cada orden.
    private var matizPorEvento: [String: Double] {
        var mapa: [String: Double] = [:]
        for evento in eventos.lista.valor ?? [] {
            if let matiz = evento.artwork?.matiz { mapa[evento.id] = matiz }
        }
        return mapa
    }

    /// Los eventos de la lista, por id: de ahí sale el cartel de cada venta.
    private var eventoPorId: [String: AdminEvento] {
        var mapa: [String: AdminEvento] = [:]
        for evento in eventos.lista.valor ?? [] { mapa[evento.id] = evento }
        return mapa
    }

    var body: some View {
        NavigationStack {
            Group {
                if dosPaneles {
                    HStack(spacing: 0) {
                        pagina(ancho: AdminTabletaV4.anchoLista(anchoUtil: anchoUtil))
                            .frame(width: AdminTabletaV4.anchoLista(anchoUtil: anchoUtil))
                        Rectangle().fill(piel.v4.line).frame(width: 1)
                        panelDeDetalle
                            .frame(maxWidth: .infinity, maxHeight: .infinity)
                    }
                } else {
                    pagina(ancho: AdminTabletaV4.anchoDeColumna(modo: modo))
                }
            }
            .toolbar(.hidden, for: .navigationBar)
            .task(id: modelo.consulta) {
                await modelo.alCambiarConsulta(api: api)
            }
            .task {
                await enfocarSiHaceFalta()
            }
            .onChange(of: enfocarBusqueda) { _, nuevo in
                if nuevo { Task { await enfocarSiHaceFalta() } }
            }
            // Con dos paneles el de la derecha no se queda en «Elige una orden»: se elige la primera de la lista.
            .onChange(of: claveDeSeleccion, initial: true) { _, _ in
                elegirPrimeraSiHaceFalta()
            }
            .sheet(item: $ordenAbierta) { (fila: AdminOrdenFila) in
                AdminOrdenDetalleView(fila: fila, alCambiar: {
                    Task { await modelo.recargar(api: api) }
                })
            }
        }
    }

    /// La columna de la lista: título, búsqueda, filtros y las órdenes.
    private func pagina(ancho: CGFloat) -> some View {
        V4AdminPagina(anchoMaximo: ancho) {
            if !tituloAfuera {
                V4AdminTitulo(titulo: "Ventas", identificador: "admin.ordenes.titulo") { EmptyView() }
            }
            VStack(alignment: .leading, spacing: V4Espacio.s3) {
                V4AdminBusqueda(
                    placeholder: "Folio, nombre o correo", texto: busquedaEnlazada,
                    identificador: "admin-ordenes-busqueda", identificadorBorrar: "admin-ordenes-busqueda-borrar",
                    enfoque: $campoEnfocado)
                filtros
            }
            contenido
        }
        .refreshable { await modelo.recargar(api: api) }
        .toolbar(.hidden, for: .navigationBar)
    }

    // MARK: Dos paneles (iPad acostado)

    private var idsVisibles: [String] {
        modelo.visibles.map { (f: AdminOrdenFila) -> String in f.id }
    }

    /// Cambia cuando llegan órdenes, se busca o se filtra, o se pasa de una columna a dos paneles.
    private var claveDeSeleccion: String {
        (dosPaneles ? "2|" : "1|") + (ordenElegidaId ?? "") + "|" + idsVisibles.joined(separator: ",")
    }

    private func elegirPrimeraSiHaceFalta() {
        if let id = AdminSeleccionInicial.idPorElegir(elegido: ordenElegidaId, visibles: idsVisibles, dosPaneles: dosPaneles) {
            ordenElegidaId = id
        }
    }

    /// Tocar una orden: en el panel de la derecha (iPad acostado) o en una hoja.
    private func abrir(_ fila: AdminOrdenFila) {
        if dosPaneles {
            ordenElegidaId = fila.id
        } else {
            ordenAbierta = fila
        }
    }

    @ViewBuilder private var panelDeDetalle: some View {
        if let id = ordenElegidaId, let fila = modelo.visibles.first(where: { (f: AdminOrdenFila) -> Bool in f.id == id }) {
            AdminOrdenDetalleView(
                fila: fila, alCambiar: { Task { await modelo.recargar(api: api) } }, incrustado: true)
                .id(fila.id)
                .contenidoCentrado(maximo: Adaptable.anchoPanel)
        } else {
            AdminOrdenSinElegir()
        }
    }

    /// Da un momento a que la pestaña termine de aparecer y entonces pone el cursor en el buscador.
    private func enfocarSiHaceFalta() async {
        guard enfocarBusqueda else { return }
        try? await Task.sleep(nanoseconds: 350_000_000)
        campoEnfocado = true
        enfocarBusqueda = false
    }

    // MARK: Filtros

    private var filtros: some View {
        let consulta: AdminOrdenesConsulta = modelo.consulta
        return ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: V4Espacio.s2) {
                menuDeEstado
                menuDeCanal
                menuDeEvento
                menuDeFecha
                if let zona = consulta.zona {
                    V4AdminChipFiltro(titulo: "Zona: \(zona.nombre) ✕", activo: true) { modelo.zona = nil }
                        .accessibilityLabel("Quitar la zona \(zona.nombre)")
                }
                if consulta.cantidadDeFiltros > 0 {
                    Button {
                        Haptica.toque(.light)
                        modelo.quitarFiltros()
                    } label: {
                        Text("Quitar filtros")
                            .font(V4Rol.etiqueta.font)
                            .foregroundStyle(piel.v4.info)
                            .padding(.horizontal, V4Espacio.s3)
                            .frame(minHeight: V4Espacio.toqueMinimo)
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                }
            }
            .padding(.vertical, 2)
        }
        // Los chips llegan hasta el borde de la pantalla al desplazarse, no hasta el margen.
        .padding(.horizontal, -V4Espacio.margen)
        .contentMargins(.horizontal, V4Espacio.margen, for: .scrollContent)
    }

    private var menuDeEstado: some View {
        V4AdminChipMenu(
            titulo: modelo.filtro == .todas ? "Estado" : modelo.filtro.titulo, activo: modelo.filtro != .todas,
            identificador: "admin-ordenes-estado", accesibilidad: "Estado de la orden"
        ) {
            ForEach(AdminFiltroEstado.allCases, id: \.id) { (filtro: AdminFiltroEstado) in
                V4AdminOpcionMenu(titulo: filtro.titulo, elegida: filtro == modelo.filtro) {
                    modelo.filtro = filtro
                }
            }
        }
    }

    private var menuDeCanal: some View {
        V4AdminChipMenu(
            titulo: modelo.canal.map { (c: String) -> String in AdminEtiquetas.canal(c) } ?? "Canal", activo: modelo.canal != nil,
            identificador: "admin-ordenes-canal", accesibilidad: "Canal de venta"
        ) {
            V4AdminOpcionMenu(titulo: "Todos los canales", elegida: modelo.canal == nil) {
                modelo.canal = nil
            }
            ForEach(AdminEtiquetas.canalesFiltro, id: \.self) { (canal: String) in
                V4AdminOpcionMenu(titulo: AdminEtiquetas.canal(canal), elegida: modelo.canal == canal) {
                    modelo.canal = canal
                }
            }
        }
    }

    private var menuDeEvento: some View {
        let lista: [AdminEvento] = eventos.lista.valor ?? []
        return V4AdminChipMenu(
            titulo: modelo.evento?.titulo ?? "Evento", activo: modelo.evento != nil,
            identificador: "admin-ordenes-evento", accesibilidad: "Evento"
        ) {
            if lista.isEmpty {
                Text(eventos.lista.estado.estaCargando ? "Cargando eventos…" : "No hay eventos para elegir.")
            } else {
                V4AdminOpcionMenu(titulo: "Todos los eventos", elegida: modelo.evento == nil) {
                    modelo.evento = nil
                    modelo.zona = nil
                }
                ForEach(lista, id: \.id) { (evento: AdminEvento) in
                    V4AdminOpcionMenu(titulo: evento.titulo, elegida: modelo.evento?.id == evento.id) {
                        if modelo.evento?.id != evento.id { modelo.zona = nil }
                        modelo.evento = AdminEventoFiltro(id: evento.id, titulo: evento.titulo)
                    }
                }
            }
        }
    }

    private var menuDeFecha: some View {
        V4AdminChipMenu(
            titulo: modelo.rango == .cualquiera ? "Fecha" : modelo.rango.titulo, activo: modelo.rango != .cualquiera,
            identificador: "admin-ordenes-fecha", accesibilidad: "Fecha de la orden"
        ) {
            ForEach(AdminRangoFecha.allCases) { (rango: AdminRangoFecha) in
                V4AdminOpcionMenu(titulo: rango.titulo, elegida: rango == modelo.rango) {
                    modelo.rango = rango
                }
            }
        }
    }

    // MARK: Lista

    @ViewBuilder private var contenido: some View {
        V4AdminCarga(
            pantalla: modelo.lista,
            textoCargando: "Cargando ventas…",
            detalleSinPermiso: "Tu rol no puede ver las ventas de personas. Lo del día sí las ves en la pestaña Hoy.",
            reintentar: { Task { await modelo.recargar(api: api) } }
        ) { (_: [AdminOrdenFila]) in
            contenidoLista
        }
    }

    @ViewBuilder private var contenidoLista: some View {
        VStack(alignment: .leading, spacing: V4Espacio.seccion) {
            avisos
            let filas: [AdminOrdenFila] = modelo.visibles
            if filas.isEmpty {
                vacio
            } else {
                VStack(alignment: .leading, spacing: V4Espacio.tituloContenido) {
                    V4AdminTituloSeccion(
                        titulo: modelo.consulta.esVacia ? "Últimas ventas" : "Resultados",
                        detalle: PromotorTexto.ordenes(filas.count))
                    tarjetas(filas)
                }
                pie
            }
        }
    }

    @ViewBuilder private func tarjetas(_ filas: [AdminOrdenFila]) -> some View {
        let matices: [String: Double] = matizPorEvento
        let carteles: [String: AdminEvento] = eventoPorId
        if modo == .vertical {
            // iPad de pie: una tabla (una fila por orden) con el nombre hasta en dos renglones, sin «…».
            V4Tarjeta(relleno: 0) {
                LazyVStack(spacing: 0) {
                    ForEach(filas, id: \.id) { (fila: AdminOrdenFila) in
                        V4AdminOrdenFilaTabla(
                            fila: fila, evento: fila.eventoId.flatMap { (id: String) -> AdminEvento? in carteles[id] },
                            matiz: fila.eventoId.flatMap { (id: String) -> Double? in matices[id] },
                            ultima: fila.id == filas.last?.id
                        ) {
                            abrir(fila)
                        }
                        .onAppear {
                            if fila.id == filas.last?.id {
                                Task { await modelo.cargarMas(api: api) }
                            }
                        }
                    }
                }
            }
        } else {
            LazyVGrid(
                columns: [GridItem(.adaptive(minimum: 340), spacing: V4Espacio.s3, alignment: .top)], spacing: V4Espacio.s3
            ) {
                ForEach(filas, id: \.id) { (fila: AdminOrdenFila) in
                    V4AdminOrdenTarjeta(
                        fila: fila, evento: fila.eventoId.flatMap { (id: String) -> AdminEvento? in carteles[id] },
                        matiz: fila.eventoId.flatMap { (id: String) -> Double? in matices[id] },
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
            }
        }
    }

    @ViewBuilder private var avisos: some View {
        if modelo.cargandoConsulta {
            ProgressView()
                .frame(maxWidth: .infinity, minHeight: 28)
                .accessibilityLabel("Actualizando")
        }
        if let aviso = modelo.avisoFiltroLocal {
            V4AdminNota(texto: aviso, tono: .info)
        }
        // Nunca se enseña el aviso crudo del servidor: solo se dice el periodo en palabras y se ofrece ampliarlo.
        if AdminPeriodoOrdenes.mostrarFranja(avisos: modelo.avisos, consulta: modelo.consulta) {
            franjaDelPeriodo
        }
    }

    private var franjaDelPeriodo: some View {
        let c: V4Colores = piel.v4
        return ViewThatFits(in: .horizontal) {
            HStack(spacing: V4Espacio.s2) {
                Text(AdminPeriodoOrdenes.texto).font(V4Rol.meta.font).foregroundStyle(c.tx3)
                enlaceDeAmpliar
            }
            VStack(alignment: .leading, spacing: 0) {
                Text(AdminPeriodoOrdenes.texto).font(V4Rol.meta.font).foregroundStyle(c.tx3)
                enlaceDeAmpliar
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private var enlaceDeAmpliar: some View {
        Button {
            Haptica.toque(.light)
            modelo.rango = .todoElHistorial
        } label: {
            Text(AdminPeriodoOrdenes.botonAmpliar)
                .font(V4Rol.etiqueta.font)
                .foregroundStyle(piel.v4.info)
                .underline()
                .frame(minHeight: V4Espacio.toqueMinimo, alignment: .leading)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityHint("Busca en todas las ventas, no solo en las de los últimos 90 días")
    }

    /// Lo que va debajo de la lista: girador, error al paginar o el final.
    @ViewBuilder private var pie: some View {
        let c: V4Colores = piel.v4
        if modelo.cargandoMas {
            ProgressView()
                .frame(maxWidth: .infinity, minHeight: V4Espacio.toque)
                .accessibilityLabel("Cargando más ventas")
        } else if let error = modelo.errorMas {
            V4AdminAvisoActualizar(texto: "No se pudieron cargar más ventas. \(error)") {
                Task { await modelo.cargarMas(api: api) }
            }
        } else if !modelo.hayMas {
            Text("Eso es todo: \(Formato.entero(modelo.cargadas)) ventas cargadas")
                .font(V4Rol.meta.font)
                .foregroundStyle(c.tx3)
                .monospacedDigit()
                .frame(maxWidth: .infinity, minHeight: V4Espacio.toque)
        }
    }

    /// Lo que dice la lista cuando no hay nada: «Nada con «x»» si lo que no apareció fue un texto, y nunca culpa a «los filtros»
    /// cuando no hay ninguno puesto (frases en `AdminOrdenesTexto`, gemelas de Android).
    @ViewBuilder private var vacio: some View {
        let mensaje: (titulo: String, detalle: String) = AdminOrdenesTexto.mensajeVacias(modelo.consulta)
        let accion: (titulo: String?, accion: (() -> Void)?) = accionVacio
        V4AdminMensaje(
            glifo: modelo.consulta.esVacia ? "receipt" : "magnifying-glass", titulo: mensaje.titulo, detalle: mensaje.detalle,
            accionTitulo: accion.titulo, accion: accion.accion)
    }

    /// Con más páginas por pedir se ofrece «Buscar en más órdenes»; si no, quitar los filtros o actualizar.
    private var accionVacio: (titulo: String?, accion: (() -> Void)?) {
        if modelo.hayMas {
            let pedir: () -> Void = { Task { await modelo.cargarMas(api: api) } }
            return ("Buscar en más ventas", pedir)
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

// MARK: Tarjeta de una orden

/// Una orden: círculo de iniciales con el color de su evento, nombre y total, evento, canal · cuándo · boletos, folio y estado.
struct V4AdminOrdenTarjeta: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    let fila: AdminOrdenFila
    /// Su evento, si ya se cargó: de él sale el cartel. Sin foto van las iniciales de quien compró.
    var evento: AdminEvento? = nil
    /// El matiz del arte de su evento, si se sabe.
    var matiz: Double? = nil
    /// La orden abierta en el panel de la derecha (iPad acostado).
    var resaltada = false
    let accion: () -> Void

    private var tinte: V4Tinte { V4Tinte(matiz: matiz, oscuro: piel.v4.oscuro) }

    private var cuando: String? {
        guard let fecha = Formato.fecha(fila.creada) else { return nil }
        return V4AdminLogica.cuandoDeOrden(fecha)
    }

    private var boletos: String? { AdminOrdenesTexto.boletos(fila.boletos) }

    private var reembolsos: String? {
        guard fila.reembolsos > 0 else { return nil }
        return fila.reembolsos == 1 ? "1 reembolso" : "\(fila.reembolsos) reembolsos"
    }

    private var importe: String { AdminFormato.importe(fila.esperado, moneda: fila.moneda) }

    private var estado: (texto: String, tono: V4TonoChip) {
        (AdminEtiquetas.etiquetaOrden(fila.estado, devolucion: fila.devolucion),
         V4AdminLogica.tonoChip(AdminEtiquetas.tonoOrden(fila.estado, devolucion: fila.devolucion)))
    }

    /// Las frases largas («Cobrado sin boleto…», «Cancelada · dinero devuelto») van en su renglón o en dos.
    private var estadoLargo: Bool { fila.estado == "PENDING_REFUND" || fila.devolucion != nil }

    /// Lo que lee VoiceOver y buscan las capturas: «Nombre, $1,200.00, Evento, Estado, 2 boletos, hoy 21:36, Folio».
    private var etiquetaAccesible: String {
        var partes: [String] = [fila.titulo, importe]
        if let evento = fila.evento { partes.append(evento) }
        partes.append(estado.texto)
        partes.append(AdminEtiquetas.canal(fila.canal))
        if let boletos { partes.append(boletos) }
        if let reembolsos { partes.append(reembolsos) }
        if let cuando { partes.append(cuando) }
        partes.append("Folio \(fila.folio)")
        if let devolucion = fila.devolucion { partes.append(AdminEtiquetas.fraseDevolucion(devolucion)) }
        if fila.descuadre { partes.append("El cobro no coincide con lo facturado") }
        return partes.joined(separator: ", ")
    }

    var body: some View {
        let c: V4Colores = piel.v4
        Button {
            Haptica.toque(.light)
            accion()
        } label: {
            HStack(alignment: .top, spacing: V4Espacio.s3) {
                if !tamanoLetra.isAccessibilitySize {
                    if let evento, evento.tieneFoto {
                        V4AdminCartel(arte: evento.artwork, imagen: evento.imagen, ancho: 60, radio: V4Radio.sm, conFecha: false)
                    } else {
                        circulo
                    }
                }
                VStack(alignment: .leading, spacing: V4Espacio.s1) {
                    primeraLinea(c)
                    if let evento = fila.evento, !evento.isEmpty {
                        Text(evento)
                            .font(V4Rol.cuerpo.font)
                            .foregroundStyle(c.tx2)
                            .lineLimit(2)
                            .multilineTextAlignment(.leading)
                    }
                    meta(c)
                    if let devolucion = fila.devolucion {
                        Text(AdminEtiquetas.fraseDevolucion(devolucion))
                            .font(V4Rol.meta.font)
                            .foregroundStyle(c.tx2)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    if fila.descuadre { descuadre(c) }
                    pie(c)
                        .padding(.top, V4Espacio.s1)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .padding(V4Espacio.s4)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background {
                ZStack {
                    RoundedRectangle(cornerRadius: V4Radio.xl, style: .continuous)
                        .fill(c.card)
                    if resaltada {
                        RoundedRectangle(cornerRadius: V4Radio.xl, style: .continuous)
                            .strokeBorder(tinte.ev, lineWidth: 2)
                    }
                }
                .v4Sombra(1, radio: V4Radio.xl, c)
            }
            .contentShape(RoundedRectangle(cornerRadius: V4Radio.xl, style: .continuous))
        }
        .buttonStyle(V4EstiloPulsado(hundimiento: 0.985))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(etiquetaAccesible)
        .accessibilityHint("Abre el detalle de la orden")
        .accessibilityAddTraits(resaltada ? AccessibilityTraits([.isButton, .isSelected]) : AccessibilityTraits.isButton)
    }

    private var circulo: some View {
        let c: V4Colores = piel.v4
        return Text(V4AdminLogica.inicialesDeOrden(fila.titulo))
            .font(Font.custom(V4Fuente.anchoBold, size: 18, relativeTo: .headline))
            .foregroundStyle(c.tx)
            .minimumScaleFactor(0.7)
            .lineLimit(1)
            .frame(width: 52, height: 52)
            .background(Circle().fill(c.bg2))
            .overlay(Circle().strokeBorder(c.line2, lineWidth: 1))
            .accessibilityHidden(true)
    }

    /// El nombre hasta en dos renglones y el total fijo a la derecha; con letra muy grande el total baja debajo del nombre.
    @ViewBuilder private func primeraLinea(_ c: V4Colores) -> some View {
        if tamanoLetra.isAccessibilitySize {
            VStack(alignment: .leading, spacing: V4Espacio.s1) {
                nombre(c)
                total(c)
            }
        } else {
            HStack(alignment: .firstTextBaseline, spacing: V4Espacio.s2) {
                nombre(c)
                total(c)
            }
        }
    }

    private func nombre(_ c: V4Colores) -> some View {
        Text(fila.titulo)
            .font(Font.custom(V4Fuente.anchoSemibold, size: 17, relativeTo: .headline))
            .foregroundStyle(c.tx)
            .lineLimit(2)
            .multilineTextAlignment(.leading)
            .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func total(_ c: V4Colores) -> some View {
        Text(importe)
            .v4(.cifraS)
            .foregroundStyle(c.tx)
            .lineLimit(1)
            .fixedSize(horizontal: true, vertical: false)
    }

    /// «▢ App · hoy 21:36 · 2 boletos»: lo que no se sabe se calla.
    @ViewBuilder private func meta(_ c: V4Colores) -> some View {
        let canal: String? = fila.canal.isEmpty ? nil : AdminEtiquetas.canal(fila.canal)
        // Si no cabe en un renglón, se parte entre «Taquilla · hoy 21:36» y «2 boletos», nunca después de un punto.
        let renglones: [String] = [[canal, cuando], [boletos, reembolsos]]
            .map { (grupo: [String?]) -> String in
                grupo.compactMap { (t: String?) -> String? in t }.joined(separator: " · ")
            }
            .filter { (t: String) -> Bool in !t.isEmpty }
        HStack(alignment: .firstTextBaseline, spacing: V4Espacio.s1) {
            if canal != nil {
                V4Glifo(V4AdminLogica.glifoDelCanal(fila.canal), .regular, tam: 16)
                    .foregroundStyle(c.tx2)
            }
            V4Renglones(renglones)
                .font(V4Rol.meta.font)
                .foregroundStyle(c.tx2)
                .monospacedDigit()
        }
    }

    private func descuadre(_ c: V4Colores) -> some View {
        HStack(spacing: V4Espacio.s1) {
            V4Glifo("warning", .relleno, tam: 14)
                .foregroundStyle(c.warn)
            Text("El cobro no coincide con lo facturado")
                .font(V4Rol.meta.font)
                .foregroundStyle(c.warn)
                .fixedSize(horizontal: false, vertical: true)
        }
    }

    /// El folio en letra de código y el estado, uno al lado del otro (uno debajo del otro con letra muy grande).
    @ViewBuilder private func pie(_ c: V4Colores) -> some View {
        // La frase larga va en su renglón: al lado dejaría el folio sin lugar.
        if tamanoLetra.isAccessibilitySize || estadoLargo {
            VStack(alignment: .leading, spacing: V4Espacio.s2) {
                folio(c)
                V4Chip(texto: estado.texto, tono: estado.tono, lineas: 2)
            }
        } else {
            HStack(alignment: .center, spacing: V4Espacio.s2) {
                folio(c)
                Spacer(minLength: V4Espacio.s2)
                V4Chip(texto: estado.texto, tono: estado.tono)
            }
        }
    }

    private func folio(_ c: V4Colores) -> some View {
        Text(fila.folio)
            .font(V4Rol.mono.font)
            .foregroundStyle(c.tx3)
            .lineLimit(1)
            .minimumScaleFactor(0.8)
    }
}

// MARK: Fila de tabla (iPad de pie)

/// Una orden como renglón de tabla: iniciales, nombre (hasta dos renglones) y folio, evento y canal, total y estado. Con letra muy grande
/// vuelve a la tarjeta de siempre, que apila todo.
struct V4AdminOrdenFilaTabla: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    let fila: AdminOrdenFila
    var evento: AdminEvento? = nil
    var matiz: Double? = nil
    /// La última fila no lleva filete debajo.
    var ultima = false
    let accion: () -> Void

    private var tinte: V4Tinte { V4Tinte(matiz: matiz, oscuro: piel.v4.oscuro) }

    private var cuando: String? {
        guard let fecha = Formato.fecha(fila.creada) else { return nil }
        return V4AdminLogica.cuandoDeOrden(fecha)
    }

    private var importe: String { AdminFormato.importe(fila.esperado, moneda: fila.moneda) }

    private var estado: (texto: String, tono: V4TonoChip) {
        (AdminEtiquetas.etiquetaOrden(fila.estado, devolucion: fila.devolucion),
         V4AdminLogica.tonoChip(AdminEtiquetas.tonoOrden(fila.estado, devolucion: fila.devolucion)))
    }

    /// Las frases largas («Cobrado sin boleto…», «Cancelada · dinero devuelto») van en su renglón o en dos.
    private var estadoLargo: Bool { fila.estado == "PENDING_REFUND" || fila.devolucion != nil }

    /// «App · hoy 21:36 · 2 boletos»: lo que no se sabe se calla.
    private var detalleDelCanal: String {
        var partes: [String] = []
        if !fila.canal.isEmpty { partes.append(AdminEtiquetas.canal(fila.canal)) }
        if let cuando { partes.append(cuando) }
        if let boletos = AdminOrdenesTexto.boletos(fila.boletos) { partes.append(boletos) }
        if fila.reembolsos > 0 { partes.append(fila.reembolsos == 1 ? "1 reembolso" : "\(fila.reembolsos) reembolsos") }
        return partes.joined(separator: " · ")
    }

    private var etiquetaAccesible: String {
        var partes: [String] = [fila.titulo, importe]
        if let evento = fila.evento { partes.append(evento) }
        partes.append(estado.texto)
        if !detalleDelCanal.isEmpty { partes.append(detalleDelCanal) }
        partes.append("Folio \(fila.folio)")
        if let devolucion = fila.devolucion { partes.append(AdminEtiquetas.fraseDevolucion(devolucion)) }
        if fila.descuadre { partes.append("El cobro no coincide con lo facturado") }
        return partes.joined(separator: ", ")
    }

    var body: some View {
        if tamanoLetra.isAccessibilitySize {
            V4AdminOrdenTarjeta(fila: fila, evento: evento, matiz: matiz, accion: accion)
                .padding(V4Espacio.s2)
        } else {
            renglon
        }
    }

    private var renglon: some View {
        let c: V4Colores = piel.v4
        return Button {
            Haptica.toque(.light)
            accion()
        } label: {
            VStack(spacing: 0) {
                HStack(alignment: .center, spacing: V4Espacio.s4) {
                    if let evento, evento.tieneFoto {
                        V4AdminCartel(arte: evento.artwork, imagen: evento.imagen, ancho: 44, radio: 10, conFecha: false)
                    } else {
                        Text(V4AdminLogica.inicialesDeOrden(fila.titulo))
                            .font(Font.custom(V4Fuente.anchoBold, size: 16, relativeTo: .headline))
                            .foregroundStyle(c.tx)
                            .minimumScaleFactor(0.7)
                            .lineLimit(1)
                            .frame(width: 44, height: 44)
                            .background(Circle().fill(c.bg2))
                            .overlay(Circle().strokeBorder(c.line2, lineWidth: 1))
                            .accessibilityHidden(true)
                    }
                    VStack(alignment: .leading, spacing: 2) {
                        Text(fila.titulo)
                            .font(Font.custom(V4Fuente.anchoSemibold, size: 17, relativeTo: .headline))
                            .foregroundStyle(c.tx)
                            .lineLimit(3)
                            .multilineTextAlignment(.leading)
                        Text(fila.folio)
                            .font(V4Rol.mono.font)
                            .foregroundStyle(c.tx3)
                            .lineLimit(1)
                            .minimumScaleFactor(0.8)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    VStack(alignment: .leading, spacing: 2) {
                        if let evento = fila.evento, !evento.isEmpty {
                            Text(evento)
                                .font(V4Rol.cuerpo.font)
                                .foregroundStyle(c.tx2)
                                .lineLimit(2)
                                .multilineTextAlignment(.leading)
                        }
                        if !detalleDelCanal.isEmpty {
                            Text(detalleDelCanal)
                                .font(V4Rol.meta.font)
                                .foregroundStyle(c.tx3)
                                .monospacedDigit()
                                .lineLimit(2)
                                .multilineTextAlignment(.leading)
                        }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    VStack(alignment: .trailing, spacing: V4Espacio.s2) {
                        Text(importe)
                            .v4(.cifraS)
                            .foregroundStyle(c.tx)
                            .lineLimit(1)
                            .fixedSize(horizontal: true, vertical: false)
                        V4Chip(texto: estado.texto, tono: estado.tono, lineas: estadoLargo ? 2 : 1)
                            .frame(maxWidth: estadoLargo ? 180 : nil, alignment: .trailing)
                        if let devolucion = fila.devolucion {
                            Text(AdminEtiquetas.fraseDevolucion(devolucion))
                                .font(V4Rol.meta.font)
                                .foregroundStyle(c.tx3)
                                .multilineTextAlignment(.trailing)
                                .frame(maxWidth: 220, alignment: .trailing)
                                .fixedSize(horizontal: false, vertical: true)
                        }
                    }
                }
                .padding(.horizontal, V4Espacio.s4)
                .padding(.vertical, V4Espacio.s3)
                .frame(minHeight: 76)
                if !ultima {
                    Rectangle().fill(c.line).frame(height: 1).padding(.leading, 76)
                }
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(V4EstiloPulsado(hundimiento: 0.995))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(etiquetaAccesible)
        .accessibilityHint("Abre el detalle de la orden")
        .accessibilityAddTraits(.isButton)
    }
}
