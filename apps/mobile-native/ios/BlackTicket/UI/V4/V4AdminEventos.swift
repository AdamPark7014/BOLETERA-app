import SwiftUI

// «Eventos» del admin en el sistema v4 (maqueta `30-eventos`): título con el calendario y «＋ Crear», búsqueda en píldora, chips
// Todos · Próximos · Atrasados · Pasados y una tarjeta por evento con su cartel, su estado y el anillo de venta. Mismos modelos, mismos
// permisos, mismas hojas de crear y editar que `AdminEventosView` (que se conserva para la tableta con dos paneles).

// MARK: Lógica pura

/// Los filtros de la lista. «Atrasados» son los próximos que van abajo de su ritmo (En riesgo o Crítico).
enum V4AdminFiltroEventos: String, CaseIterable, Identifiable {
    case todos
    case proximos
    case atrasados
    case pasados

    var id: String { rawValue }

    var titulo: String {
        switch self {
        case .todos: return "Todos"
        case .proximos: return "Próximos"
        case .atrasados: return "Atrasados"
        case .pasados: return "Pasados"
        }
    }
}

enum V4AdminListaEventos {

    static let tituloPasados = "Pasados"
    static let tituloAtrasados = "Atrasados"

    /// Los eventos de cada filtro, ya agrupados en secciones con título: «Próximos 7 días» y un mes por grupo en los próximos; un
    /// solo grupo en «Atrasados» y en «Pasados». `riesgoPorId` trae el semáforo de cada evento (el que no está no se cuenta atrasado).
    static func grupos(
        eventos: [AdminEvento], filtro: V4AdminFiltroEventos, texto: String, riesgoPorId: [String: AdminNivelRiesgo],
        ahora: Date = Date()
    ) -> [AdminGrupoEventos] {
        let proximos: [AdminEvento] = AdminEventosLogica.visibles(eventos, proximos: true, texto: texto, ahora: ahora)
        let pasados: [AdminEvento] = AdminEventosLogica.visibles(eventos, proximos: false, texto: texto, ahora: ahora)
        switch filtro {
        case .proximos:
            return agruparProximos(proximos, ahora: ahora)
        case .pasados:
            return pasados.isEmpty ? [] : [AdminGrupoEventos(titulo: tituloPasados, eventos: pasados)]
        case .atrasados:
            let atrasados: [AdminEvento] = proximos.filter { (e: AdminEvento) -> Bool in
                riesgoPorId[e.id]?.esAlerta ?? false
            }
            return atrasados.isEmpty ? [] : [AdminGrupoEventos(titulo: tituloAtrasados, eventos: atrasados)]
        case .todos:
            var grupos: [AdminGrupoEventos] = agruparProximos(proximos, ahora: ahora)
            if !pasados.isEmpty {
                grupos.append(AdminGrupoEventos(titulo: tituloPasados, eventos: pasados))
            }
            return grupos
        }
    }

    /// Los próximos agrupados como en la lista de siempre («Próximos 7 días» y un mes por grupo; con pocos eventos, un solo grupo
    /// «Próximos»). La pantalla v4 sí pinta el título de ese grupo: en la maqueta cada bloque de la lista abre con el suyo.
    static func agruparProximos(_ lista: [AdminEvento], ahora: Date) -> [AdminGrupoEventos] {
        AdminAgrupacion.agruparProximos(lista, ahora: ahora)
    }

    /// Cuántos eventos hay en todos los grupos.
    static func total(_ grupos: [AdminGrupoEventos]) -> Int {
        grupos.reduce(0) { (suma: Int, g: AdminGrupoEventos) -> Int in suma + g.eventos.count }
    }

    /// El texto del chip de estado: la palabra de la maqueta (Atrasado, Al corriente, Adelantado, Vigilar) cuando el estado sale del
    /// semáforo; el resto de estados (Borrador, Agotado, Terminado…) conserva su palabra de siempre.
    static func textoDeEstado(_ etiqueta: AdminEtiquetaEvento, riesgo: AdminNivelRiesgo?) -> String {
        guard etiqueta.esDeRiesgo, let riesgo else { return etiqueta.texto }
        if etiqueta.texto == AdminEtiquetaDeEvento.sinVentas { return etiqueta.texto }
        switch riesgo {
        case .alCorriente: return "Al corriente"
        case .vigilar: return "Vigilar"
        case .enRiesgo: return "Atrasado"
        case .critico: return "Muy atrasado"
        }
    }

    /// El tono del chip: «Al corriente» va en azul (informa), no en verde: el verde se queda para lo que va mejor que lo esperado.
    static func tonoDeEstado(_ etiqueta: AdminEtiquetaEvento, riesgo: AdminNivelRiesgo?) -> V4TonoChip {
        if etiqueta.esDeRiesgo, riesgo == .alCorriente, etiqueta.texto != AdminEtiquetaDeEvento.sinVentas { return .info }
        // Un borrador no es una alerta: gris, no ámbar.
        if etiqueta.texto == AdminEtiquetas.estadoEvento("DRAFT") { return .neutro }
        return V4AdminLogica.tonoChip(etiqueta.tono)
    }
}

// MARK: Pantalla

@MainActor
struct V4AdminEventosView: View {
    let modelo: AdminEventosModelo
    /// Abre la pestaña de órdenes ya filtrada (por evento o por zona).
    let alVerOrdenes: (AdminOrdenesConsulta) -> Void
    /// Lo que mide el contenido en iPad (ventana menos riel) y el alto de la ventana: con 0 se supone teléfono (una columna).
    var anchoUtil: CGFloat = 0
    var alto: CGFloat = 0

    @Environment(\.api) private var api
    @Environment(\.piel) private var piel
    @Environment(SessionStore.self) private var sesion
    @State private var filtro: V4AdminFiltroEventos = .todos
    @State private var fichaAbierta: AdminEventoFicha?
    @State private var creando = false
    @State private var edicionNueva: AdminEvEdicionPedida?
    @State private var calendarioAbierto = false

    private var puedeCrear: Bool { AdminEvPermisos.puedeAdministrarEventos(rol: sesion.usuario?.role) }
    private var puedeVerCalendario: Bool { NegPermisos.puedeVerCalendario(sesion.usuario?.role) }

    private var modo: AdminTabletaV4.Modo { AdminTabletaV4.modo(anchoUtil: anchoUtil, alto: alto) }
    /// iPad acostado: la lista a la izquierda y el evento elegido a la derecha.
    private var dosPaneles: Bool { modo == .horizontal }

    private func recargarLista() {
        Task { await modelo.cargar(api: api) }
    }

    private var busquedaEnlazada: Binding<String> {
        Binding<String>(
            get: { modelo.busqueda },
            set: { (nuevo: String) in modelo.busqueda = nuevo })
    }

    private var riesgoPorId: [String: AdminNivelRiesgo] {
        var mapa: [String: AdminNivelRiesgo] = [:]
        for evento in modelo.lista.valor ?? [] {
            if let riesgo = modelo.ficha(de: evento)?.riesgo { mapa[evento.id] = riesgo }
        }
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
            .task {
                if modelo.lista.valor == nil {
                    await modelo.cargar(api: api)
                }
            }
            // Con dos paneles el de la derecha no se queda en «Elige un evento»: se elige el primero de la lista.
            .onChange(of: claveDeSeleccion, initial: true) { _, _ in
                elegirPrimeroSiHaceFalta()
            }
            .fullScreenCover(item: $fichaAbierta) { (ficha: AdminEventoFicha) in
                V4AdminEventoDetalleView(ficha: ficha, alVerOrdenes: alVerOrdenes, alCambiar: { recargarLista() })
                    .pielV2()
            }
        }
        .adminEvPresentaCreacion($creando, edicion: $edicionNueva, alCambiar: { recargarLista() })
        .adminEvPresentaEdicion($edicionNueva, alCambiar: { recargarLista() })
        .fullScreenCover(isPresented: $calendarioAbierto) {
            AdminNegocioRaiz(destino: .calendario, alAtras: { calendarioAbierto = false })
        }
    }

    /// La columna de la lista: título con el calendario y «Crear», búsqueda, chips y las tarjetas.
    private func pagina(ancho: CGFloat) -> some View {
        V4AdminPagina(anchoMaximo: ancho) {
            V4AdminTitulo(titulo: "Eventos", identificador: "admin.eventos.titulo") {
                if puedeVerCalendario {
                    V4BotonRedondo(glifo: "calendar-dots", etiqueta: "Ver el calendario", lado: V4Espacio.toque) {
                        calendarioAbierto = true
                    }
                }
                if puedeCrear {
                    botonCrear
                }
            }
            VStack(alignment: .leading, spacing: V4Espacio.s3) {
                V4AdminBusqueda(
                    placeholder: "Buscar evento o sede", texto: busquedaEnlazada,
                    identificador: "admin-eventos-busqueda", identificadorBorrar: "admin-eventos-busqueda-borrar")
                chips
            }
            contenido
        }
        .refreshable { await modelo.cargar(api: api) }
        .toolbar(.hidden, for: .navigationBar)
    }

    // MARK: Dos paneles (iPad acostado)

    /// Los ids de la lista tal como se ve (con el filtro y la búsqueda de ahora), en orden.
    private var idsVisibles: [String] {
        let grupos: [AdminGrupoEventos] = V4AdminListaEventos.grupos(
            eventos: modelo.lista.valor ?? [], filtro: filtro, texto: modelo.consultaTexto, riesgoPorId: riesgoPorId)
        return grupos.flatMap { (g: AdminGrupoEventos) -> [String] in
            g.eventos.map { (e: AdminEvento) -> String in e.id }
        }
    }

    /// Cambia cuando se arma la lista, se busca algo, se cambia de filtro o se pasa a dos paneles.
    private var claveDeSeleccion: String {
        (dosPaneles ? "2|" : "1|") + (modelo.eventoElegido ?? "") + "|" + idsVisibles.joined(separator: ",")
    }

    private func elegirPrimeroSiHaceFalta() {
        if let id = AdminSeleccionInicial.idPorElegir(elegido: modelo.eventoElegido, visibles: idsVisibles, dosPaneles: dosPaneles) {
            modelo.eventoElegido = id
        }
    }

    /// El evento elegido, con su detalle a todo el ancho del panel. Sin evento (lista vacía) se dice qué hacer.
    @ViewBuilder private var panelDeDetalle: some View {
        Group {
            if let ficha = modelo.fichaElegida {
                V4AdminEventoDetalleView(
                    ficha: ficha, alVerOrdenes: alVerOrdenes, alCambiar: { recargarLista() }, incrustado: true)
                    .id(ficha.id)
            } else {
                V4AdminMensaje(
                    glifo: "calendar-star", titulo: "Elige un evento",
                    detalle: "Toca uno de la lista para ver sus ventas, sus zonas y lo que puedes hacer con él.")
                    .padding(V4Espacio.margen)
                    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
            }
        }
        .v4Fondo()
    }

    private func abrir(_ evento: AdminEvento) {
        Haptica.toque(.light)
        if dosPaneles {
            modelo.eventoElegido = evento.id
        } else {
            fichaAbierta = modelo.ficha(de: evento)
        }
    }

    private var botonCrear: some View {
        Button {
            Haptica.toque(.light)
            creando = true
        } label: {
            HStack(spacing: V4Espacio.s2) {
                V4Glifo("plus", .negrita, tam: 18)
                Text("Crear")
            }
        }
        .buttonStyle(V4EstiloDeBoton(estilo: .principal, alto: V4Espacio.toque, ancho: false))
        .accessibilityLabel("Crear evento")
    }

    private var chips: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: V4Espacio.s2) {
                ForEach(V4AdminFiltroEventos.allCases) { (opcion: V4AdminFiltroEventos) in
                    V4AdminChipFiltro(
                        titulo: opcion.titulo, activo: filtro == opcion,
                        identificador: "admin-eventos-filtro-\(opcion.rawValue)"
                    ) {
                        filtro = opcion
                    }
                }
            }
            .padding(.vertical, 2)
        }
        // Los chips llegan hasta el borde de la pantalla al desplazarse, no hasta el margen.
        .padding(.horizontal, -V4Espacio.margen)
        .contentMargins(.horizontal, V4Espacio.margen, for: .scrollContent)
    }

    // MARK: Lista

    @ViewBuilder private var contenido: some View {
        V4AdminCarga(
            pantalla: modelo.lista,
            textoCargando: "Cargando eventos…",
            detalleSinPermiso: "Tu rol no puede ver la lista de eventos. Las ventas de hoy sí las ves en la pestaña Hoy.",
            reintentar: { Task { await modelo.cargar(api: api) } }
        ) { (eventos: [AdminEvento]) in
            listaDe(eventos)
        }
    }

    @ViewBuilder private func listaDe(_ eventos: [AdminEvento]) -> some View {
        let grupos: [AdminGrupoEventos] = V4AdminListaEventos.grupos(
            eventos: eventos, filtro: filtro, texto: modelo.consultaTexto, riesgoPorId: riesgoPorId)
        VStack(alignment: .leading, spacing: V4Espacio.seccion) {
            if !modelo.ritmoDisponible {
                V4AdminNota(
                    texto: "No se pudieron leer las ventas de los eventos. Ves la lista sin cifras; jala hacia abajo para reintentar.")
            }
            if grupos.isEmpty {
                vacio
            } else {
                let fichas: [AdminEventoFicha] = grupos.flatMap { (g: AdminGrupoEventos) -> [AdminEventoFicha] in
                    g.eventos.compactMap { (e: AdminEvento) -> AdminEventoFicha? in modelo.ficha(de: e) }
                }
                if AdminRayaR8.hayRaya(fichas: fichas) {
                    Text("La raya del anillo marca hasta dónde debería ir la venta por la fecha.")
                        .font(V4Rol.meta.font)
                        .foregroundStyle(piel.v4.tx3)
                        .fixedSize(horizontal: false, vertical: true)
                }
                ForEach(grupos) { (grupo: AdminGrupoEventos) in
                    VStack(alignment: .leading, spacing: V4Espacio.tituloContenido) {
                        V4AdminTituloSeccion(titulo: grupo.titulo, conteo: "\(grupo.eventos.count)")
                        VStack(spacing: V4Espacio.s3) {
                            ForEach(grupo.eventos, id: \.id) { (evento: AdminEvento) in
                                V4AdminEventoTarjeta(
                                    evento: evento, ficha: modelo.ficha(de: evento),
                                    resaltado: dosPaneles && modelo.eventoElegido == evento.id,
                                    ancha: modo == .vertical
                                ) {
                                    abrir(evento)
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    @ViewBuilder private var vacio: some View {
        if !modelo.consultaTexto.isEmpty {
            V4AdminMensaje(
                glifo: "magnifying-glass", titulo: "Nada con «\(modelo.consultaTexto)»",
                detalle: "Buscamos en el nombre del evento, el recinto y la ciudad. Prueba con otra palabra.")
        } else {
            switch filtro {
            case .atrasados:
                V4AdminMensaje(
                    glifo: "check-circle", titulo: "Ningún evento va atrasado",
                    detalle: "Aquí aparecen los eventos que venden abajo de lo que deberían por su fecha.", tono: .neutro)
            case .pasados:
                V4AdminMensaje(
                    glifo: "calendar-star", titulo: "Todavía no hay eventos pasados",
                    detalle: "Los eventos que ya terminaron o se cancelaron se guardan aquí.")
            case .proximos, .todos:
                V4AdminMensaje(
                    glifo: "calendar-star", titulo: "No hay eventos próximos",
                    detalle: "Cuando se programe un evento, aparecerá aquí con sus ventas.",
                    accionTitulo: "Actualizar", accion: { Task { await modelo.cargar(api: api) } })
            }
        }
    }
}

// MARK: Aviso

/// Una nota sobre la lista o una pantalla (por ejemplo, que las cifras de venta no llegaron). `.aviso` ámbar, `.info` azul,
/// `.ok` verde (algo salió bien) y `.malo` rojo.
struct V4AdminNota: View {
    @Environment(\.piel) private var piel
    let texto: String
    var tono: V4TonoChip = .aviso

    var body: some View {
        let c: V4Colores = piel.v4
        let par: (glifo: String, color: Color, fondo: Color) = estilo(c)
        HStack(alignment: .top, spacing: V4Espacio.s3) {
            V4Glifo(par.glifo, .relleno, tam: 20)
                .foregroundStyle(par.color)
            Text(texto)
                .font(V4Rol.meta.font)
                .foregroundStyle(c.tx)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
        }
        .padding(.horizontal, V4Espacio.s4)
        .padding(.vertical, V4Espacio.s3)
        .background(RoundedRectangle(cornerRadius: V4Radio.md, style: .continuous).fill(par.fondo))
        .accessibilityElement(children: .combine)
    }

    private func estilo(_ c: V4Colores) -> (glifo: String, color: Color, fondo: Color) {
        switch tono {
        case .info: return ("info", c.info, c.infoBg)
        case .ok: return ("check-circle", c.ok, c.okBg)
        case .malo: return ("warning", c.bad, c.badBg)
        default: return ("info", c.warn, c.warnBg)
        }
    }
}

// MARK: Tarjeta de evento

/// El evento en la lista: cartel con la fecha en su franja negra, título, cuándo y dónde, su estado y el anillo de venta. El resplandor
/// de la esquina lleva el color del evento. Con letra grande el anillo baja junto al estado y el cartel se achica.
struct V4AdminEventoTarjeta: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    let evento: AdminEvento
    let ficha: AdminEventoFicha?
    var resaltado = false
    /// iPad de pie: la tarjeta es más alta y agrega, abajo, lo vendido, lo que queda y lo cobrado (solo lo que el API dio).
    var ancha = false
    let accion: () -> Void

    private var tinte: V4Tinte { V4Tinte(matiz: evento.artwork?.matiz, oscuro: piel.v4.oscuro) }

    /// Las cifras de la franja de abajo en la tarjeta ancha; las que el API no trae no salen.
    private var datosDeVenta: [(titulo: String, valor: String)] {
        guard ancha, let ficha, ficha.tieneVentas else { return [] }
        var datos: [(titulo: String, valor: String)] = []
        if let vendidos = ficha.vendidos, let capacidad = ficha.capacidad, capacidad > 0 {
            datos.append((titulo: "Vendidos de aforo", valor: "\(Formato.entero(vendidos)) de \(Formato.entero(capacidad))"))
        }
        if let disponibles = ficha.disponibles {
            datos.append((titulo: "Disponibles", valor: Formato.entero(disponibles)))
        }
        if let ingresos = ficha.ingresos {
            datos.append((titulo: "Cobrado por órdenes", valor: Formato.pesos(ingresos, decimales: 0)))
        }
        return datos
    }

    private var apilada: Bool { tamanoLetra >= .accessibility1 }

    private var etiqueta: AdminEtiquetaEvento? {
        AdminEtiquetaDeEvento.para(evento: evento, ficha: ficha)
    }

    private var lugar: String {
        AdminLineaDeDatosLogica.limpiar([evento.recinto ?? "", evento.ciudad ?? ""]).joined(separator: " · ")
    }

    private var cuando: String {
        AdminLineaDeDatosLogica.piezasDeFechaYHora(evento.inicia, zonaId: evento.zonaHoraria).joined(separator: " · ")
    }

    private var hayAnillo: Bool {
        guard let ficha, ficha.tieneVentas, let capacidad = ficha.capacidad, capacidad > 0 else { return false }
        return true
    }

    private var textoDelEstado: String? {
        guard let etiqueta else { return nil }
        return V4AdminListaEventos.textoDeEstado(etiqueta, riesgo: ficha?.riesgo)
    }

    private var etiquetaAccesible: String {
        var partes: [String] = [evento.titulo]
        if !cuando.isEmpty { partes.append(cuando) }
        if !lugar.isEmpty { partes.append(lugar) }
        if let texto = textoDelEstado { partes.append(texto) }
        if hayAnillo, let ficha, let vendidos = ficha.vendidos, let capacidad = ficha.capacidad {
            partes.append("\(ficha.porcentajeVendido ?? 0) % vendido, \(Formato.entero(vendidos)) de \(Formato.entero(capacidad)) boletos")
        }
        return partes.joined(separator: ", ")
    }

    var body: some View {
        let c: V4Colores = piel.v4
        let forma: RoundedRectangle = RoundedRectangle(cornerRadius: V4Radio.lg, style: .continuous)
        Button(action: accion) {
            VStack(alignment: .leading, spacing: V4Espacio.s3) {
                HStack(alignment: .top, spacing: V4Espacio.s3) {
                    V4AdminCartel(
                        arte: evento.artwork, imagen: evento.imagen, iso: evento.inicia,
                        ancho: apilada ? 64 : (ancha ? 104 : 84), radio: V4Radio.sm)
                    textos
                    if hayAnillo, !apilada {
                        anillo
                    }
                }
                if !datosDeVenta.isEmpty {
                    franjaDeVenta(c)
                }
            }
            .padding(V4Espacio.s3)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background {
                ZStack {
                    forma.fill(c.card)
                    RadialGradient(
                        colors: [tinte.evGlow, Color.clear], center: .topTrailing, startRadius: 0, endRadius: 150)
                        .clipShape(forma)
                    if resaltado {
                        forma.strokeBorder(tinte.ev, lineWidth: 2)
                    }
                }
                .v4Sombra(1, radio: V4Radio.lg, c)
            }
            .contentShape(forma)
        }
        .buttonStyle(V4EstiloPulsado(hundimiento: 0.985))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(etiquetaAccesible)
        .accessibilityHint("Abre el detalle del evento")
        .accessibilityAddTraits(resaltado ? AccessibilityTraits([.isButton, .isSelected]) : AccessibilityTraits.isButton)
    }

    /// Una línea de datos bajo el cartel: etiqueta chica y cifra grande, separadas por un filete.
    private func franjaDeVenta(_ c: V4Colores) -> some View {
        VStack(alignment: .leading, spacing: V4Espacio.s3) {
            Rectangle().fill(c.line).frame(height: 1)
            ViewThatFits(in: .horizontal) {
                HStack(alignment: .top, spacing: V4Espacio.s5) {
                    ForEach(Array(datosDeVenta.enumerated()), id: \.offset) { (item: (offset: Int, element: (titulo: String, valor: String))) in
                        dato(item.element.titulo, item.element.valor, c)
                    }
                    Spacer(minLength: 0)
                }
                VStack(alignment: .leading, spacing: V4Espacio.s2) {
                    ForEach(Array(datosDeVenta.enumerated()), id: \.offset) { (item: (offset: Int, element: (titulo: String, valor: String))) in
                        dato(item.element.titulo, item.element.valor, c)
                    }
                }
            }
        }
    }

    private func dato(_ titulo: String, _ valor: String, _ c: V4Colores) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(titulo)
                .font(V4Rol.meta.font)
                .foregroundStyle(c.tx3)
                .lineLimit(1)
            Text(valor)
                .font(V4Rol.fuerte.font)
                .monospacedDigit()
                .foregroundStyle(c.tx)
                .lineLimit(1)
                .minimumScaleFactor(0.8)
        }
    }

    private var textos: some View {
        let c: V4Colores = piel.v4
        return VStack(alignment: .leading, spacing: V4Espacio.s1) {
            Text(AdminTextoSinCortes.sinHuerfano(evento.titulo))
                .font(Font.custom(V4Fuente.semibold, size: 17, relativeTo: .headline))
                .foregroundStyle(c.tx)
                .multilineTextAlignment(.leading)
                .lineLimit(3)
            if !cuando.isEmpty {
                Text(cuando)
                    .font(V4Rol.meta.font)
                    .foregroundStyle(c.tx2)
                    .lineLimit(2)
                    .multilineTextAlignment(.leading)
            }
            if !lugar.isEmpty {
                Text(lugar)
                    .font(V4Rol.meta.font)
                    .foregroundStyle(c.tx3)
                    .lineLimit(2)
                    .multilineTextAlignment(.leading)
            }
            HStack(spacing: V4Espacio.s2) {
                if let etiqueta, let texto = textoDelEstado {
                    chipDeEstado(texto, V4AdminListaEventos.tonoDeEstado(etiqueta, riesgo: ficha?.riesgo))
                }
                if hayAnillo, apilada {
                    anillo
                }
            }
            .padding(.top, V4Espacio.s1)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    /// El estado con su punto («● Atrasado») cuando lleva color de estado; con el color del evento, la pastilla de siempre.
    @ViewBuilder private func chipDeEstado(_ texto: String, _ tono: V4TonoChip) -> some View {
        switch tono {
        case .ok, .aviso, .malo, .info:
            V4AdminChipConPunto(texto: texto, tono: tono)
        default:
            V4Chip(texto: texto, tono: tono)
        }
    }

    @ViewBuilder private var anillo: some View {
        if let ficha, let vendidos = ficha.vendidos, let capacidad = ficha.capacidad {
            VStack(spacing: V4Espacio.s1) {
                V4AdminAnillo(
                    avance: ficha.fraccionReal ?? 0, esperado: ficha.riesgo == nil ? nil : ficha.ritmoEsperado,
                    lado: 70, grosor: 8, color: tinte.ev)
                Text("\(Formato.entero(vendidos))/\(Formato.entero(capacidad))")
                    .font(V4Rol.meta.font)
                    .monospacedDigit()
                    .foregroundStyle(piel.v4.tx3)
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
            }
        }
    }
}
