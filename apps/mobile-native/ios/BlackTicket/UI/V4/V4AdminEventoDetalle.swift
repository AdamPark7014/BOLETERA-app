import Charts
import SwiftUI

// El evento por dentro en el sistema v4 (maqueta `31-evento-resumen`): el arte a sangre con el título a la izquierda y la cara a la
// derecha (nunca letras ni botones sobre la cara), las pestañas Resumen · Zonas · Días · Dinero · Gestionar, la tarjeta oscura de
// «Boletos vendidos» con su anillo y los mosaicos de Disponibles, Apartados, Ya entraron y Cobrado. Mismos datos, mismos permisos y
// mismos identificadores que `AdminEventoDetalleView` (que se conserva para el panel de la tableta).

// MARK: Pestañas

/// Las pestañas del evento. «Gestionar» junta la operación, el recinto en 3D y las acciones de administrar, que antes eran botones
/// sueltos al pie del Resumen. Los ids (`admin-seccion-…`) son los de siempre: las capturas los buscan por ahí.
enum V4AdminPestanaEvento: String, CaseIterable, Identifiable {
    case resumen
    case zonas
    case dias
    case dinero
    case gestionar

    var id: String { rawValue }

    var titulo: String {
        switch self {
        case .resumen: return "Resumen"
        case .zonas: return "Zonas"
        case .dias: return "Días"
        case .dinero: return "Dinero"
        case .gestionar: return "Gestionar"
        }
    }

    var identificador: String { "admin-seccion-" + rawValue }

    init(_ seccion: AdminSeccionEvento) {
        switch seccion {
        case .resumen: self = .resumen
        case .zonas: self = .zonas
        case .dias: self = .dias
        case .dinero: self = .dinero
        }
    }

    /// Las que se dibujan: las de siempre (según haya zonas, días y dinero) y «Gestionar» al final.
    static func visibles(_ secciones: [AdminSeccionEvento]) -> [V4AdminPestanaEvento] {
        secciones.map { (s: AdminSeccionEvento) -> V4AdminPestanaEvento in V4AdminPestanaEvento(s) } + [.gestionar]
    }

    /// La elegida si todavía existe; si no (se quedó sin zonas, sin días…), la primera.
    static func activa(elegida: V4AdminPestanaEvento, visibles: [V4AdminPestanaEvento]) -> V4AdminPestanaEvento {
        if visibles.contains(elegida) { return elegida }
        return visibles.first ?? .resumen
    }
}

// MARK: Pantalla

@MainActor
struct V4AdminEventoDetalleView: View {
    let ficha: AdminEventoFicha
    /// Abre la pestaña de órdenes ya filtrada por este evento (o por una de sus zonas).
    let alVerOrdenes: (AdminOrdenesConsulta) -> Void
    /// Se editó, publicó, duplicó o canceló el evento: la lista se recarga.
    var alCambiar: (() -> Void)? = nil
    /// Va en el panel de la derecha, al lado de la lista (iPad acostado): sin botón de regreso, sin arte hasta el borde de arriba y,
    /// con ancho de sobra, «Gestionar» a la derecha del Resumen en lugar de pestaña.
    var incrustado = false

    @Environment(\.api) private var api
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    @Environment(SessionStore.self) private var sesion
    @State private var resumen = AdminEventoDetalleModelo()
    @State private var elegida: V4AdminPestanaEvento = .resumen
    @State private var gruposAbiertos: Set<String> = []
    @State private var edicion: AdminEvEdicionPedida?
    @State private var operacionAbierta = false
    @State private var promotoresAbiertos = false
    @State private var mapa3DAbierto = false

    // MARK: Datos

    private var datos: AdminResumenEvento? { resumen.pantalla.valor }
    private var zonas: [PromotorZona] { datos?.base.zonas ?? [] }
    private var dias: [PromotorDia] { datos?.base.dias ?? [] }
    private var interno: AdminInterno? { datos?.interno }
    private var totales: PromotorTotales? { datos?.base.totales }

    private var filtroEvento: AdminEventoFiltro {
        AdminEventoFiltro(id: ficha.id, titulo: ficha.titulo)
    }

    private var diasConVenta: [PromotorDia] {
        dias.filter { (d: PromotorDia) -> Bool in d.boletos > 0 || d.ingreso > 0 }
    }

    /// El evento no tiene ni una orden ligada. Mientras la ficha no llega no se sabe, y no se afirma.
    private var sinOrdenes: Bool {
        guard let totales else { return false }
        return totales.ordenes == 0
    }

    private var secciones: [V4AdminPestanaEvento] {
        let todas: [V4AdminPestanaEvento] = V4AdminPestanaEvento.visibles(
            AdminSeccionesEvento.visibles(
                hayZonas: !zonas.isEmpty, hayDias: !diasConVenta.isEmpty, sinOrdenes: sinOrdenes, conDinero: interno != nil))
        // Con «Gestionar» a la derecha del Resumen ya no hace falta la pestaña.
        if incrustado && anchoDelPanel >= V4AdminEventoDetalleView.anchoParaDosColumnas {
            return todas.filter { (p: V4AdminPestanaEvento) -> Bool in p != .gestionar }
        }
        return todas
    }

    /// Desde este ancho el Resumen lleva «Gestionar» al lado (solo en el panel del iPad acostado).
    static let anchoParaDosColumnas: CGFloat = 640
    @State private var anchoDelPanel: CGFloat = 0
    /// La cabecera ya subió: hace falta la barra con el nombre detrás del botón de regreso.
    @State private var desplazada = false

    private var pestanaActiva: V4AdminPestanaEvento {
        V4AdminPestanaEvento.activa(elegida: elegida, visibles: secciones)
    }

    private var tinte: V4Tinte { V4Tinte(matiz: ficha.artwork?.matiz, oscuro: piel.v4.oscuro) }

    /// El gerente de recinto no ve órdenes: sin «Ver N órdenes» y con las zonas de solo lectura.
    private var veOrdenes: Bool { NegSeccionOrdenes.deRol(sesion.usuario?.role).contains(.ordenes) }

    private var puedeAdministrar: Bool { AdminEvPermisos.puedeAdministrarEventos(rol: sesion.usuario?.role) }

    // MARK: Cuerpo

    var body: some View {
        let c: V4Colores = piel.v4
        GeometryReader { (geo: GeometryProxy) in
            // `ignoresSafeArea` de abajo le quita a `geo` el área de arriba (lee 0): lo que mide la barra de estado se toma de la ventana.
            let arriba: CGFloat = incrustado ? 0 : max(geo.safeAreaInsets.top, MainActor.assumeIsolated { AreaSegura.arriba })
            let anchoTotal: CGFloat = geo.size.width
            ScrollView {
                VStack(alignment: .leading, spacing: incrustado ? V4Espacio.s4 : 0) {
                    V4AdminHeroEvento(
                        ficha: ficha, areaSuperior: arriba, anchoTotal: anchoTotal, tarjeta: incrustado)
                        .background {
                            GeometryReader { (g: GeometryProxy) in
                                Color.clear.preference(key: V4AdminFichaDesplazada.self, value: g.frame(in: .global).minY < -12)
                            }
                        }
                    VStack(alignment: .leading, spacing: V4Espacio.seccion) {
                        pestanas
                        contenidoDeLaPestana
                        credito
                    }
                    .padding(.horizontal, incrustado ? 0 : V4Espacio.margen)
                    .padding(.top, incrustado ? 0 : V4Espacio.s4)
                    .padding(.bottom, V4Espacio.s8)
                    .frame(maxWidth: incrustado ? CGFloat.infinity : Adaptable.anchoPanel, alignment: .leading)
                    .frame(maxWidth: .infinity)
                }
                .padding(.horizontal, incrustado ? V4Espacio.margen : 0)
                .padding(.top, incrustado ? V4Espacio.s4 : 0)
            }
            // Cada pestaña arranca arriba: no hereda el desplazamiento de la anterior.
            .id(pestanaActiva.rawValue)
            .onPreferenceChange(V4AdminFichaDesplazada.self) { (nuevo: Bool) in
                Task { @MainActor in desplazada = nuevo }
            }
            // Al desplazarse, lo que sube pasa detrás de una barra con el nombre del evento, no por debajo del botón de regreso.
            .overlay(alignment: .top) {
                if !incrustado {
                    Text(ficha.titulo)
                        .font(V4Rol.fuerte.font)
                        .foregroundStyle(c.tx)
                        .lineLimit(1)
                        .dynamicTypeSize(...DynamicTypeSize.xxLarge)
                        .padding(.horizontal, V4Espacio.s4 + V4Espacio.toque + V4Espacio.s2)
                        .frame(maxWidth: .infinity, minHeight: V4Espacio.toque + V4Espacio.s2)
                        .padding(.top, arriba)
                        .background(c.bg)
                        .overlay(alignment: .bottom) { Rectangle().fill(c.line).frame(height: 1) }
                        .opacity(desplazada ? 1 : 0)
                        .animation(V4Mov.suave, value: desplazada)
                        .allowsHitTesting(false)
                        .accessibilityHidden(true)
                }
            }
            .overlay(alignment: .topLeading) {
                if !incrustado {
                    V4BotonRedondo(glifo: "caret-left", etiqueta: "Cerrar", peso: .negrita, lado: V4Espacio.toque, sobreArte: true) {
                        cerrar()
                    }
                    .padding(.leading, V4Espacio.s4)
                    .padding(.top, arriba + V4Espacio.s1)
                    .frame(maxWidth: Adaptable.anchoPanel, alignment: .leading)
                    .frame(maxWidth: .infinity)
                }
            }
            .onChange(of: anchoTotal, initial: true) { _, nuevo in
                anchoDelPanel = nuevo
            }
        }
        // El lector llega hasta arriba del todo (bajo la barra de estado) y el arte sube hasta el borde de la pantalla.
        .ignoresSafeArea(.container, edges: incrustado ? Edge.Set([]) : Edge.Set.top)
        .background {
            if !incrustado { c.bg.ignoresSafeArea() }
        }
        .environment(\.v4Tinte, tinte)
        .refreshable { await resumen.cargar(api: api, id: ficha.id) }
        .task { await resumen.cargar(api: api, id: ficha.id) }
        .sheet(isPresented: $operacionAbierta) {
            AdminOperacionEventoHoja(eventoId: ficha.id, titulo: ficha.titulo)
        }
        .sheet(isPresented: $promotoresAbiertos) {
            V4AdminPromotoresHoja(eventoId: ficha.id, eventoTitulo: ficha.titulo, servicio: MiOrganizacionServicio.de(api))
        }
        .fullScreenCover(isPresented: $mapa3DAbierto) {
            EventoMapa3DHoja(eventId: ficha.id, titulo: ficha.titulo, subtitulo: ficha.recinto, tituloEnPantalla: ficha.titulo)
        }
        .adminEvPresentaEdicion($edicion, alCambiar: {
            alCambiar?()
            Task { await resumen.cargar(api: api, id: ficha.id) }
        })
    }

    private func verOrdenes(_ consulta: AdminOrdenesConsulta) {
        if !incrustado { cerrar() }
        alVerOrdenes(consulta)
    }

    // MARK: Pestañas

    @ViewBuilder private var pestanas: some View {
        if secciones.count > 1 {
            ScrollViewReader { (proxy: ScrollViewProxy) in
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: V4Espacio.s2) {
                        ForEach(secciones) { (pestana: V4AdminPestanaEvento) in
                            V4AdminChipFiltro(
                                titulo: pestana.titulo, activo: pestana == pestanaActiva, identificador: pestana.identificador
                            ) {
                                elegida = pestana
                            }
                            .id(pestana)
                        }
                    }
                    .padding(.vertical, 2)
                }
                .padding(.horizontal, -V4Espacio.margen)
                .contentMargins(.horizontal, V4Espacio.margen, for: .scrollContent)
                // La pestaña elegida se ve completa: «Gestionar» quedaba cortada en el borde aun estando activa. El lector se rehace con
                // cada pestaña (`.id` de arriba), así que también se acomoda al aparecer: ahí el cambio ya pasó.
                .task { proxy.scrollTo(pestanaActiva, anchor: .center) }
                .onChange(of: pestanaActiva) { (_: V4AdminPestanaEvento, nueva: V4AdminPestanaEvento) in
                    withAnimation(V4Mov.suave) { proxy.scrollTo(nueva, anchor: .center) }
                }
            }
        }
    }

    /// «Gestionar» junto al Resumen: solo en el panel del iPad con ancho de sobra.
    private var gestionarAlLado: Bool {
        incrustado && anchoDelPanel >= V4AdminEventoDetalleView.anchoParaDosColumnas
    }

    @ViewBuilder private var contenidoDeLaPestana: some View {
        switch pestanaActiva {
        case .resumen where gestionarAlLado:
            HStack(alignment: .top, spacing: V4Espacio.s5) {
                seccionResumen
                    .frame(maxWidth: .infinity, alignment: .topLeading)
                seccionGestionar
                    .frame(maxWidth: .infinity, alignment: .topLeading)
            }
        case .resumen:
            seccionResumen
        case .zonas:
            seccionZonas
        case .dias:
            seccionDias
        case .dinero:
            seccionDinero
        case .gestionar:
            seccionGestionar
        }
    }

    /// El crédito de la foto, obligatorio cuando la licencia lo pide (CC BY): 13 pt, con enlace a la página de la foto si la hay.
    @ViewBuilder private var credito: some View {
        if let texto = ficha.artwork?.creditoVisible {
            let c: V4Colores = piel.v4
            if let enlace = ficha.artwork?.enlaceDelCredito {
                CreditoDeFoto(credito: texto, fuente: enlace) {
                    Text(texto)
                        .font(V4Rol.meta.font)
                        .underline()
                        .foregroundStyle(c.tx3)
                        .multilineTextAlignment(.leading)
                }
            } else {
                Text(texto)
                    .font(V4Rol.meta.font)
                    .foregroundStyle(c.tx3)
                    .multilineTextAlignment(.leading)
            }
        }
    }

    // MARK: Resumen

    @ViewBuilder private var seccionResumen: some View {
        VStack(alignment: .leading, spacing: V4Espacio.s4) {
            if ficha.tieneVentas {
                V4AdminTarjetaVendidos(
                    ficha: ficha, ordenes: totales?.ordenes ?? ficha.ordenesRegistradas, sinOrdenes: sinOrdenes || !veOrdenes
                ) {
                    verOrdenes(AdminOrdenesConsulta(filtro: .completadas, evento: filtroEvento))
                }
                tarjetaDelMapa
                mosaicos
            } else {
                tarjetaDelMapa
                V4AdminNota(
                    texto: "Este evento todavía no tiene cifras de venta aquí. Solo se muestran los eventos próximos o de los últimos 30 días.",
                    tono: .info)
            }
            if let totales, let nota = AdminNotaDinero.texto(
                vendidos: totales.vendidos, ordenes: totales.ordenes, valorVendido: totales.valorVendido,
                ingresoBoletos: totales.ingresoBoletos)
            {
                V4AdminNota(texto: nota, tono: .info)
            }
            estadoDeCarga
            datosGenerales
        }
    }

    /// «Mapa en 3D» en el color de Recintos: la sala del evento a un toque, sin buscarla en «Gestionar».
    private var tarjetaDelMapa: some View {
        Button {
            mapa3DAbierto = true
        } label: {
            V4Tarjeta(relleno: V4Espacio.s4) {
                HStack(spacing: V4Espacio.s3) {
                    V4IconoModulo("recintos", lado: 52)
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Mapa en 3D")
                            .font(Font.custom(V4Fuente.anchoSemibold, size: 18, relativeTo: .headline))
                            .foregroundStyle(Color.white)
                        if let recinto = ficha.recinto, !recinto.isEmpty {
                            Text(recinto)
                                .font(V4Rol.meta.font)
                                .foregroundStyle(V4Paleta.sobreColor.tx2)
                                .lineLimit(2)
                        }
                    }
                    .multilineTextAlignment(.leading)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    V4Glifo("caret-right", .regular, tam: 18).foregroundStyle(Color.white)
                }
            }
            .v4SobreColor("recintos")
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("admin.evento.mapa-3d")
    }

    private var disponibles: Int? { totales?.disponibles ?? ficha.disponibles }

    private func renglonDeCifra(_ modulo: String, _ titulo: String, _ valor: String) -> some View {
        let c: V4Colores = piel.v4
        return HStack(spacing: V4Espacio.s3) {
            V4IconoModulo(modulo, lado: 36)
            Text(titulo)
                .font(V4Rol.etiqueta.font)
                .foregroundStyle(c.tx2)
                .frame(maxWidth: .infinity, alignment: .leading)
            Text(valor)
                .v4(.cifraS)
                .foregroundStyle(c.tx)
                .lineLimit(1)
        }
        .padding(.horizontal, V4Espacio.s4)
        .padding(.vertical, V4Espacio.s3)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(titulo): \(valor)")
    }

    @ViewBuilder private var mosaicos: some View {
        let apilados: Bool = tamanoLetra.isAccessibilitySize
        let valorEntero: (Int?) -> String = { (n: Int?) -> String in n.map { (v: Int) -> String in Formato.entero(v) } ?? "—" }
        VStack(spacing: V4Espacio.s3) {
            if gestionarAlLado {
                // Media columna del iPad acostado: tres mosaicos partían «Disponibles»; en renglones cabe entero.
                V4AdminGrupo {
                    renglonDeCifra("boletos", "Disponibles", valorEntero(disponibles))
                    V4AdminFilete(sangria: V4Espacio.s4)
                    renglonDeCifra("a_atorados", "Apartados", valorEntero(totales?.apartados))
                    V4AdminFilete(sangria: V4Espacio.s4)
                    renglonDeCifra("puerta", "Ya entraron", valorEntero(totales?.adentro))
                }
            } else if apilados {
                V4AdminMosaico(modulo: "boletos", valor: valorEntero(disponibles), titulo: "Disponibles")
                V4AdminMosaico(
                    modulo: "a_atorados", valor: valorEntero(totales?.apartados), titulo: "Apartados")
                V4AdminMosaico(
                    modulo: "puerta", valor: valorEntero(totales?.adentro), titulo: "Ya entraron")
            } else {
                HStack(alignment: .top, spacing: V4Espacio.s3) {
                    V4AdminMosaico(
                        modulo: "boletos", valor: valorEntero(disponibles), titulo: "Disponibles")
                    V4AdminMosaico(
                        modulo: "a_atorados", valor: valorEntero(totales?.apartados),
                        titulo: "Apartados")
                    V4AdminMosaico(
                        modulo: "puerta", valor: valorEntero(totales?.adentro),
                        titulo: "Ya entraron")
                }
            }
            if !sinOrdenes {
                V4AdminMosaico(
                    modulo: "liquidaciones",
                    valor: Formato.pesos(ficha.ingresos ?? totales?.ingresoBoletos ?? 0),
                    titulo: "Cobrado por órdenes", ancho: true)
            }
        }
    }

    /// Mientras el detalle no llega, o si falla: el estado (con «Reintentar») va al pie del Resumen.
    @ViewBuilder private var estadoDeCarga: some View {
        switch resumen.pantalla.estado {
        case .fallo(let mensaje, let sinSenal):
            if resumen.pantalla.sesionVencida {
                V4AdminMensaje(
                    glifo: "warning", titulo: AdminErrores.tituloSesionVencida, detalle: AdminErrores.detalleSesionVencida,
                    tono: .aviso)
            } else if !resumen.pantalla.sinPermiso {
                V4AdminMensaje(
                    glifo: sinSenal ? "wifi-slash" : "warning", titulo: sinSenal ? "Sin señal" : "No se pudo cargar", detalle: mensaje,
                    tono: sinSenal ? .aviso : .malo, accionTitulo: "Reintentar",
                    accion: { Task { await resumen.cargar(api: api, id: ficha.id) } })
            }
        case .inicial, .cargando:
            V4AdminCargando(texto: "Cargando zonas y dinero…")
        case .listo:
            EmptyView()
        }
    }

    @ViewBuilder private var datosGenerales: some View {
        let c: V4Colores = piel.v4
        VStack(alignment: .leading, spacing: V4Espacio.tituloContenido) {
            V4AdminTituloSeccion(titulo: "Datos del evento")
            V4Tarjeta(relleno: V4Espacio.s4) {
                VStack(spacing: V4Espacio.s3) {
                    if let aforo = ficha.capacidad {
                        filaDeDato(ficha.capacidadEsDeVenta ? "Boletos a la venta" : "Aforo del evento", Formato.entero(aforo), c)
                    }
                    if let ordenes = ficha.ordenesRegistradas {
                        filaDeDato("Órdenes registradas", Formato.entero(ordenes), c)
                    }
                    filaDeDato("Estado", AdminEtiquetas.estadoEvento(ficha.estado), c)
                }
            }
        }
    }

    private func filaDeDato(_ titulo: String, _ valor: String, _ c: V4Colores) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: V4Espacio.s3) {
            Text(titulo)
                .font(V4Rol.cuerpo.font)
                .foregroundStyle(c.tx2)
                .fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: V4Espacio.s2)
            Text(valor)
                .font(V4Rol.fuerte.font)
                .monospacedDigit()
                .foregroundStyle(c.tx)
                .multilineTextAlignment(.trailing)
        }
        .accessibilityElement(children: .combine)
    }

    // MARK: Zonas

    private func colorDeZona(_ zona: PromotorZona) -> Color {
        let precios: [Double] = zonas.map { (z: PromotorZona) -> Double in z.precio }
        return tinte.zona(V4AdminLogica.puestoDeZona(precio: zona.precio, entre: precios), de: Set(precios).count)
    }

    private func ordenesDe(_ zona: PromotorZona) -> AdminOrdenesConsulta {
        AdminOrdenesConsulta(
            filtro: .completadas, evento: filtroEvento, zona: AdminZonaFiltro(id: zona.id, nombre: zona.nombre))
    }

    @ViewBuilder private var seccionZonas: some View {
        VStack(alignment: .leading, spacing: V4Espacio.seccion) {
            if AdminZonas.hayResumen(zonas) {
                bloqueDeZonas(titulo: "Las más vendidas", lista: AdminZonas.mejores(zonas))
                bloqueDeZonas(titulo: "Las menos vendidas", lista: AdminZonas.peores(zonas))
            }
            VStack(alignment: .leading, spacing: V4Espacio.tituloContenido) {
                V4AdminTituloSeccion(titulo: AdminZonas.hayResumen(zonas) ? "Todas las zonas" : "Zonas")
                V4Tarjeta(relleno: 0) {
                    VStack(spacing: 0) {
                        let grupos: [AdminGrupoZonas] = AdminZonas.agrupar(zonas)
                        ForEach(Array(grupos.enumerated()), id: \.element.id) { (item: (offset: Int, element: AdminGrupoZonas)) in
                            if item.offset > 0 { V4AdminFilete(sangria: V4Espacio.s4) }
                            filaDeGrupo(item.element)
                        }
                    }
                }
            }
        }
    }

    private func alTocarZona(_ zona: PromotorZona) -> (() -> Void)? {
        guard veOrdenes else { return nil }
        return { verOrdenes(ordenesDe(zona)) }
    }

    private func bloqueDeZonas(titulo: String, lista: [PromotorZona]) -> some View {
        VStack(alignment: .leading, spacing: V4Espacio.tituloContenido) {
            V4AdminTituloSeccion(titulo: titulo)
            V4Tarjeta(relleno: 0) {
                VStack(spacing: 0) {
                    ForEach(Array(lista.enumerated()), id: \.element.id) { (item: (offset: Int, element: PromotorZona)) in
                        if item.offset > 0 { V4AdminFilete(sangria: V4Espacio.s4) }
                        V4AdminFilaZona(
                            zona: item.element, mostrarIngreso: !sinOrdenes, color: colorDeZona(item.element),
                            alTocar: alTocarZona(item.element))
                    }
                }
            }
        }
    }

    /// Un grupo con una sola zona se pinta directo; con varias, se pliega y enseña su suma.
    @ViewBuilder private func filaDeGrupo(_ grupo: AdminGrupoZonas) -> some View {
        if grupo.zonas.count == 1, let zona = grupo.zonas.first {
            V4AdminFilaZona(
                zona: zona, mostrarIngreso: !sinOrdenes, color: colorDeZona(zona), alTocar: alTocarZona(zona))
        } else {
            let abierto: Bool = gruposAbiertos.contains(grupo.nombre)
            VStack(alignment: .leading, spacing: 0) {
                Button {
                    Haptica.toque(.light)
                    if abierto {
                        gruposAbiertos.remove(grupo.nombre)
                    } else {
                        gruposAbiertos.insert(grupo.nombre)
                    }
                } label: {
                    V4AdminCabeceraDeGrupo(
                        grupo: grupo, abierto: abierto, mostrarIngreso: !sinOrdenes,
                        color: grupo.zonas.first.map { (z: PromotorZona) -> Color in colorDeZona(z) } ?? tinte.ev)
                }
                .buttonStyle(V4EstiloPulsado(hundimiento: 0.99))
                .accessibilityHint(abierto ? "Pliega las zonas" : "Muestra las zonas")
                if abierto {
                    VStack(spacing: 0) {
                        ForEach(grupo.zonas, id: \.id) { (zona: PromotorZona) in
                            V4AdminFilete(sangria: V4Espacio.s4)
                            V4AdminFilaZona(
                                zona: zona, mostrarIngreso: !sinOrdenes, color: colorDeZona(zona), alTocar: alTocarZona(zona))
                            .padding(.leading, V4Espacio.s3)
                        }
                    }
                }
            }
        }
    }

    // MARK: Días

    @ViewBuilder private var seccionDias: some View {
        if !diasConVenta.isEmpty && !sinOrdenes {
            V4AdminVentasPorDia(dias: diasConVenta)
        }
    }

    // MARK: Dinero (solo para el equipo)

    @ViewBuilder private var seccionDinero: some View {
        if let interno {
            let c: V4Colores = piel.v4
            VStack(alignment: .leading, spacing: V4Espacio.seccion) {
                VStack(alignment: .leading, spacing: V4Espacio.tituloContenido) {
                    V4AdminTituloSeccion(titulo: "Dinero del evento")
                    V4Tarjeta(relleno: V4Espacio.s4) {
                        VStack(alignment: .leading, spacing: V4Espacio.s3) {
                            if sinOrdenes || interno.sinCobros {
                                // Ocho renglones en $0 no ayudan a decidir nada: una sola frase, sin adivinar el motivo.
                                Text(sinOrdenes ? AdminDineroTexto.sinOrdenes : AdminDineroTexto.sinCobros)
                                    .font(V4Rol.cuerpo.font)
                                    .foregroundStyle(c.tx2)
                                    .fixedSize(horizontal: false, vertical: true)
                            } else {
                                ForEach(AdminDineroLogica.filas(interno)) { (fila: AdminFilaDinero) in
                                    filaDeDinero(fila.titulo, Formato.pesos(fila.monto), destacado: fila.destacado, c)
                                }
                            }
                        }
                    }
                }
                if !sinOrdenes && !interno.sinCobros {
                    ingresosPorZona
                }
                Text("Esto solo lo ve el equipo de la boletera; el promotor no lo recibe.")
                    .font(V4Rol.meta.font)
                    .foregroundStyle(c.tx3)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
    }

    private func filaDeDinero(_ titulo: String, _ valor: String, destacado: Bool, _ c: V4Colores) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: V4Espacio.s3) {
            Text(titulo)
                .font(destacado ? V4Rol.fuerte.font : V4Rol.cuerpo.font)
                .foregroundStyle(destacado ? c.tx : c.tx2)
                .fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: V4Espacio.s2)
            Text(valor)
                .font(destacado ? V4Rol.cifraS.font : V4Rol.fuerte.font)
                .monospacedDigit()
                .foregroundStyle(c.tx)
                .lineLimit(1)
                .minimumScaleFactor(0.7)
        }
        .accessibilityElement(children: .combine)
    }

    /// Lo que dejó cada zona y qué parte del total es: sale de los mismos datos de la pestaña Zonas, pero dicho como dinero.
    @ViewBuilder private var ingresosPorZona: some View {
        let filas: [AdminFilaDineroZona] = AdminDineroPorZona.filas(zonas)
        if !filas.isEmpty {
            let c: V4Colores = piel.v4
            VStack(alignment: .leading, spacing: V4Espacio.tituloContenido) {
                V4AdminTituloSeccion(titulo: "Ingresos por zona")
                V4Tarjeta(relleno: V4Espacio.s4) {
                    VStack(spacing: V4Espacio.s4) {
                        ForEach(filas) { (fila: AdminFilaDineroZona) in
                            VStack(alignment: .leading, spacing: V4Espacio.s2) {
                                filaDeDinero(fila.nombre, Formato.pesos(fila.ingreso), destacado: false, c)
                                V4AdminBarraAvance(
                                    avance: fila.fraccion,
                                    color: zonas.first(where: { (z: PromotorZona) -> Bool in z.id == fila.id })
                                        .map { (z: PromotorZona) -> Color in colorDeZona(z) } ?? tinte.ev)
                            }
                        }
                    }
                }
            }
        }
    }

    // MARK: Gestionar

    @ViewBuilder private var seccionGestionar: some View {
        VStack(alignment: .leading, spacing: V4Espacio.seccion) {
            VStack(alignment: .leading, spacing: V4Espacio.tituloContenido) {
                V4AdminTituloSeccion(titulo: "En el evento")
                V4AdminGrupo {
                    // Trae la lista de espera (correos y teléfonos) y el estado de cuenta: es de quien administra.
                    if puedeAdministrar {
                        V4AdminFila(
                            glifo: "sliders-horizontal", color: V4Modulos.azul, titulo: "Operación del evento",
                            detalle: "Venta en vivo, avísame, lista de espera, meta, cupones y exportar", modulo: "vender",
                            identificador: "admin.evento.operacion"
                        ) {
                            operacionAbierta = true
                        }
                        V4AdminFilete()
                    }
                    if MiOrganizacion.vePromotores(sesion.usuario?.role, org: sesion.usuario?.organizationId) {
                        V4AdminFila(
                            glifo: "megaphone", color: V4Modulos.ambar, titulo: "Promotores",
                            detalle: "Quién vende este evento", modulo: "promotor", identificador: "admin.evento.promotores"
                        ) {
                            promotoresAbiertos = true
                        }
                        V4AdminFilete()
                    }
                    V4AdminFila(
                        glifo: "cube", color: V4Modulos.violeta, titulo: "Ver el recinto en 3D",
                        detalle: "El mapa del evento, con los asientos vendidos marcados", modulo: "recintos",
                        identificador: "admin.evento.ver-3d"
                    ) {
                        mapa3DAbierto = true
                    }
                }
            }
            if puedeAdministrar {
                VStack(alignment: .leading, spacing: V4Espacio.tituloContenido) {
                    V4AdminTituloSeccion(titulo: "Evento")
                    V4AdminGrupo {
                        V4AdminFila(
                            glifo: "pencil-simple", color: V4Modulos.azul, titulo: "Editar evento",
                            detalle: "Datos, horarios, zonas, fases y artistas", modulo: "eventos"
                        ) {
                            edicion = AdminEvEdicionPedida(eventoId: ficha.id, inicial: nil)
                        }
                        V4AdminFilete()
                        V4AdminFila(
                            glifo: "calendar-star", color: V4Modulos.azul, titulo: "Fechas",
                            detalle: "Agregar, mover o reprogramar", modulo: "agregar_calendario"
                        ) {
                            edicion = AdminEvEdicionPedida(eventoId: ficha.id, inicial: .fechas)
                        }
                        V4AdminFilete()
                        V4AdminFila(
                            glifo: "broadcast", color: V4Modulos.esmeralda, titulo: "Revisar y publicar",
                            detalle: "Lo que falta antes de que se venda", modulo: "ordenes"
                        ) {
                            edicion = AdminEvEdicionPedida(eventoId: ficha.id, inicial: .publicar)
                        }
                        V4AdminFilete()
                        V4AdminFila(
                            glifo: "copy", color: V4Modulos.pizarra, titulo: "Duplicar", detalle: "Una copia en otra fecha",
                            modulo: "calendario"
                        ) {
                            edicion = AdminEvEdicionPedida(eventoId: ficha.id, inicial: .duplicar)
                        }
                        if !incrustado {
                            V4AdminFilete()
                            filaCancelar
                        }
                    }
                }
                if incrustado {
                    // En el panel del iPad, lo que no se puede deshacer va aparte, con aire arriba y abajo.
                    V4AdminGrupo {
                        filaCancelar
                    }
                    .padding(.top, V4Espacio.s4)
                    .padding(.bottom, V4Espacio.s6)
                }
            }
        }
    }

    private var filaCancelar: some View {
        V4AdminFila(
            glifo: "prohibit", color: V4Modulos.coral, titulo: "Cancelar evento",
            detalle: "Devuelve el dinero de todas las órdenes", peligro: true
        ) {
            edicion = AdminEvEdicionPedida(eventoId: ficha.id, inicial: .cancelar)
        }
    }
}

// MARK: Arte a sangre

/// ¿La cabecera de la ficha ya se desplazó hacia arriba?
private struct V4AdminFichaDesplazada: PreferenceKey {
    static let defaultValue: Bool = false
    static func reduce(value: inout Bool, nextValue: () -> Bool) {
        value = value || nextValue()
    }
}

/// El arte del evento con el título a la izquierda y la cara a la derecha. El arte ocupa solo la parte derecha del marco y se funde con
/// el negro hacia la izquierda: el texto nunca cae sobre la cara. Esquinas de abajo a 30 pt.
struct V4AdminHeroEvento: View {
    @Environment(\.piel) private var piel
    @Environment(\.displayScale) private var escala
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    let ficha: AdminEventoFicha
    /// Lo que mide la barra de estado: el arte llega hasta arriba del todo y el texto baja lo suyo.
    let areaSuperior: CGFloat
    /// Lo que mide el contenedor (para decidir dónde termina el texto antes de la cara del arte); 0 = no se sabe.
    var anchoTotal: CGFloat = 0
    /// En el panel del iPad: tarjeta con las cuatro esquinas redondas, sin botón de regreso, y el texto termina antes de la cara.
    var tarjeta = false

    /// Ancho del arte: los 250 de siempre; en el panel, poco más de la mitad de la tarjeta, sin pasar de 340.
    private var anchoArte: CGFloat {
        if tarjeta, anchoTotal > 0 { return min(340, max(220, anchoTotal * 0.52)) }
        return 250
    }

    /// Ancho del texto: fijo en teléfono (188); en el panel, lo que queda a la izquierda del arte menos el margen, con el degradado
    /// ya fundido, para que el borde de la foto no roce el título.
    private var anchoTexto: CGFloat {
        if tarjeta, anchoTotal > 0 { return max(200, anchoTotal - anchoArte - V4Espacio.margen - V4Espacio.s2) }
        return 188
    }

    private var estado: (texto: String, tono: V4TonoChip) {
        if let etiqueta = AdminEtiquetaDeEvento.para(ficha: ficha), !etiqueta.esDeRiesgo {
            return (etiqueta.texto, V4AdminLogica.tonoChip(etiqueta.tono))
        }
        return V4AdminLogica.estadoDelEvento(ficha.estado)
    }

    private var piezasDeCuando: [String] {
        AdminLineaDeDatosLogica.piezasDeFechaYHora(ficha.inicia, zonaId: ficha.zonaHoraria)
    }

    /// «sáb 14 dic · 8:00 p. m.»: el día y la hora, siempre en UN renglón (si no cabe, la letra baja un poco; no se parte).
    private var cuando: String {
        piezasDeCuando.prefix(2).joined(separator: " · ")
    }

    /// «Hora de Cancún» y lo demás que acompañe a la fecha: va en su propio renglón, no pegado a ella.
    private var notaDeHora: String {
        piezasDeCuando.dropFirst(2).joined(separator: " · ")
    }

    private var lugar: String {
        AdminLineaDeDatosLogica.limpiar([ficha.recinto ?? "", ficha.ciudad ?? ""]).joined(separator: " · ")
    }

    var body: some View {
        let altoMinimo: CGFloat = tarjeta ? 200 : max(266, areaSuperior + 220)
        let radioArriba: CGFloat = tarjeta ? 30 : 0
        let forma: UnevenRoundedRectangle = UnevenRoundedRectangle(
            topLeadingRadius: radioArriba, bottomLeadingRadius: 30, bottomTrailingRadius: 30, topTrailingRadius: radioArriba,
            style: .continuous)
        // El alto lo manda el texto (con un mínimo): arriba se deja el sitio del botón de regreso, así el chip de estado nunca queda
        // debajo de él aunque el título ocupe varios renglones.
        textos
            .frame(maxWidth: tarjeta ? CGFloat.infinity : Adaptable.anchoPanel, alignment: .leading)
            .padding(.top, tarjeta ? V4Espacio.s6 : areaSuperior + 60)
            .frame(maxWidth: .infinity, minHeight: altoMinimo, alignment: .bottom)
            .background(alignment: .trailing) {
                V4Arte(
                    V4AdminLogica.fuenteDeArte(
                        arte: ficha.artwork, imagen: ficha.imagen, variante: "poster", ancho: anchoArte, escala: escala),
                    glifo: V4Modulo.glifoDelEvento(icono: ficha.artwork?.icono, categoria: nil)
                )
                .frame(width: anchoArte)
                .frame(maxHeight: .infinity)
                .overlay {
                    // Se funde con el negro hacia el texto, y se oscurece un poco abajo para el borde redondeado.
                    LinearGradient(
                        stops: [
                            .init(color: V4Negro.boleto, location: 0),
                            .init(color: V4Negro.boleto.opacity(0.55), location: 0.35),
                            .init(color: V4Negro.boleto.opacity(0), location: 0.8),
                        ],
                        startPoint: .leading, endPoint: .trailing)
                }
            }
            .background(V4Negro.boleto)
            .clipShape(forma)
            .accessibilityElement(children: .contain)
    }

    private var textos: some View {
        VStack(alignment: .leading, spacing: V4Espacio.s2) {
            V4Chip(texto: estado.texto, tono: estado.tono)
            Text(AdminTextoSinCortes.sinHuerfano(ficha.titulo))
                .font(Font.custom(V4Fuente.anchoBold, size: 30, relativeTo: .largeTitle))
                .foregroundStyle(Color.white)
                .lineLimit(4)
                .minimumScaleFactor(0.55)
                .multilineTextAlignment(.leading)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityAddTraits(.isHeader)
            if !cuando.isEmpty {
                Text(cuando)
                    .font(V4Rol.cuerpo.font)
                    .foregroundStyle(Color.white.opacity(0.88))
                    .lineLimit(tamanoLetra.isAccessibilitySize ? 3 : 1)
                    .minimumScaleFactor(tamanoLetra.isAccessibilitySize ? 1 : 0.7)
                    .multilineTextAlignment(.leading)
            }
            if !notaDeHora.isEmpty {
                Text(notaDeHora)
                    .font(V4Rol.meta.font)
                    .foregroundStyle(Color.white.opacity(0.75))
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
            }
            if !lugar.isEmpty {
                Text(lugar)
                    .font(V4Rol.meta.font)
                    .foregroundStyle(Color.white.opacity(0.75))
                    .lineLimit(2)
                    .multilineTextAlignment(.leading)
            }
        }
        .frame(width: tamanoLetra.isAccessibilitySize ? nil : anchoTexto, alignment: .leading)
        .frame(maxWidth: tamanoLetra.isAccessibilitySize ? .infinity : anchoTexto, alignment: .leading)
        .padding(.leading, V4Espacio.margen)
        .padding(.bottom, V4Espacio.s6)
    }
}

// MARK: Tarjeta oscura de «Boletos vendidos»

struct V4AdminTarjetaVendidos: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    let ficha: AdminEventoFicha
    /// Las órdenes del evento (para «Ver 248 órdenes»); `nil` si no se sabe.
    let ordenes: Int?
    let sinOrdenes: Bool
    let alVerOrdenes: () -> Void

    private var vendidos: Int { ficha.vendidos ?? 0 }
    private var capacidad: Int { ficha.capacidad ?? 0 }

    private var chip: (texto: String, tono: V4TonoChip)? {
        if let estado = ficha.estadoDeRitmo {
            return (estado.texto, V4AdminLogica.tonoChip(estado.tono))
        }
        if ficha.riesgo == .alCorriente, vendidos > 0 { return ("Al corriente", .info) }
        return nil
    }

    private var botonOrdenes: String {
        if let ordenes, ordenes > 0 { return ordenes == 1 ? "Ver 1 venta" : "Ver \(Formato.entero(ordenes)) ventas" }
        return "Ver ventas"
    }

    private var etiquetaAccesible: String {
        var partes: [String] = ["Boletos vendidos: \(Formato.entero(vendidos))"]
        if capacidad > 0 { partes.append("de \(Formato.entero(capacidad)) del aforo") }
        partes.append("\(ficha.porcentajeVendido ?? 0) % vendido")
        if ficha.riesgo != nil, let esperado = ficha.porcentajeEsperado { partes.append("esperado por la fecha: \(esperado) %") }
        return partes.joined(separator: ", ")
    }

    var body: some View {
        let forma: RoundedRectangle = RoundedRectangle(cornerRadius: V4Radio.xl, style: .continuous)
        VStack(alignment: .leading, spacing: V4Espacio.s4) {
            V4FilaAdaptable(espacio: V4Espacio.s2) {
                Text("Boletos vendidos")
                    .font(V4Rol.etiqueta.font)
                    .foregroundStyle(Color.white.opacity(0.78))
                    .frame(maxWidth: .infinity, alignment: .leading)
                if let chip {
                    V4Chip(texto: chip.texto, tono: chip.tono)
                }
            }
            cifras
            if ficha.riesgo != nil, let esperado = ficha.porcentajeEsperado {
                Text("Esperado por la fecha: \(esperado) %")
                    .font(V4Rol.cuerpo.font)
                    .foregroundStyle(Color.white.opacity(0.78))
            }
            if !sinOrdenes {
                Button {
                    Haptica.toque(.light)
                    alVerOrdenes()
                } label: {
                    Text(botonOrdenes)
                        .font(V4Rol.fuerte.font)
                        .foregroundStyle(V4Negro.marca)
                        .lineLimit(1)
                        .minimumScaleFactor(0.8)
                        .frame(maxWidth: .infinity, minHeight: V4Espacio.toque)
                        .background(Capsule(style: .continuous).fill(V4Oro.c300))
                        .contentShape(Capsule(style: .continuous))
                }
                .buttonStyle(V4EstiloPulsado(hundimiento: 0.98))
                .accessibilityLabel(botonOrdenes)
            }
        }
        .padding(V4Espacio.s5)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background {
            ZStack {
                forma.fill(V4Negro.boleto)
                RadialGradient(
                    colors: [V4Oro.c600.opacity(0.32), Color.clear], center: .topTrailing, startRadius: 0, endRadius: 260)
                    .clipShape(forma)
                forma.strokeBorder(V4Oro.c300.opacity(0.28), lineWidth: 1)
            }
        }
        .accessibilityElement(children: .contain)
    }

    @ViewBuilder private var cifras: some View {
        if tamanoLetra.isAccessibilitySize {
            VStack(alignment: .leading, spacing: V4Espacio.s3) {
                numero
                anillo
            }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(etiquetaAccesible)
        } else {
            HStack(alignment: .center, spacing: V4Espacio.s3) {
                numero
                Spacer(minLength: V4Espacio.s2)
                anillo
            }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(etiquetaAccesible)
        }
    }

    private var numero: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(Formato.entero(vendidos))
                .font(Font.custom(V4Fuente.anchoBold, size: 58, relativeTo: .largeTitle))
                .monospacedDigit()
                .foregroundStyle(Color.white)
                .lineLimit(1)
                .minimumScaleFactor(0.5)
            if capacidad > 0 {
                Text("de \(Formato.entero(capacidad)) del aforo")
                    .font(V4Rol.cuerpo.font)
                    .foregroundStyle(Color.white.opacity(0.78))
                    .lineLimit(2)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
    }

    private var anillo: some View {
        V4AdminAnillo(
            avance: ficha.fraccionReal ?? 0, esperado: ficha.riesgo == nil ? nil : ficha.ritmoEsperado, lado: 112, grosor: 11,
            color: V4Oro.c300, sobreOscuro: true, leyenda: "vendido")
    }
}

// MARK: Mosaico

/// Un mosaico del Resumen: el ícono 3D del módulo, la cifra y su nombre. `ancho` lo estira a todo el ancho (Cobrado por órdenes).
struct V4AdminMosaico: View {
    @Environment(\.piel) private var piel
    let modulo: String
    let valor: String
    let titulo: String
    var ancho = false

    var body: some View {
        let c: V4Colores = piel.v4
        V4Tarjeta(relleno: V4Espacio.s3) {
            if ancho {
                HStack(spacing: V4Espacio.s3) {
                    V4IconoModulo(modulo, lado: 52)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(titulo)
                            .font(V4Rol.meta.font)
                            .foregroundStyle(c.tx2)
                        Text(valor)
                            .v4(.cifraM)
                            .foregroundStyle(c.tx)
                            .lineLimit(1)
                            .minimumScaleFactor(0.6)
                    }
                    Spacer(minLength: 0)
                }
            } else {
                VStack(alignment: .leading, spacing: V4Espacio.s2) {
                    V4IconoModulo(modulo, lado: 44)
                    Text(titulo)
                        .font(V4Rol.meta.font)
                        .foregroundStyle(c.tx2)
                        .lineLimit(2)
                        .fixedSize(horizontal: false, vertical: true)
                    Text(valor)
                        .v4(.cifraS)
                        .foregroundStyle(c.tx)
                        .lineLimit(1)
                        .minimumScaleFactor(0.6)
                }
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(titulo): \(valor)")
    }
}

// MARK: Barra de avance

/// Una barra de avance fina con su color; `avance` de 0 a 1.
struct V4AdminBarraAvance: View {
    @Environment(\.piel) private var piel
    let avance: Double
    let color: Color
    var alto: CGFloat = 8

    var body: some View {
        GeometryReader { (geo: GeometryProxy) in
            ZStack(alignment: .leading) {
                Capsule(style: .continuous).fill(piel.v4.bg2)
                Capsule(style: .continuous)
                    .fill(color)
                    .frame(width: max(avance > 0 ? alto : 0, geo.size.width * CGFloat(V4AdminLogica.fraccion(avance))))
            }
        }
        .frame(height: alto)
        .accessibilityHidden(true)
    }
}

// MARK: Zonas

/// Una zona con su avance. Toda la fila se toca y lleva a las órdenes de esa zona.
struct V4AdminFilaZona: View {
    @Environment(\.piel) private var piel
    let zona: PromotorZona
    var mostrarIngreso = true
    let color: Color
    /// Nil para quien no ve órdenes: la fila solo informa.
    let alTocar: (() -> Void)?

    var body: some View {
        if let alTocar {
            Button {
                Haptica.toque(.light)
                alTocar()
            } label: {
                contenido
            }
            .buttonStyle(V4EstiloPulsado(hundimiento: 0.99))
            .accessibilityElement(children: .combine)
            .accessibilityHint("Abre las ventas de esta zona")
        } else {
            contenido
                .accessibilityElement(children: .combine)
        }
    }

    private var contenido: some View {
        let c: V4Colores = piel.v4
        return VStack(alignment: .leading, spacing: V4Espacio.s2) {
            // Si el nombre, el estado y el porcentaje no caben juntos, el nombre se queda con su renglón («Balcó / n» con letra grande).
            ViewThatFits(in: .horizontal) {
                HStack(alignment: .firstTextBaseline, spacing: V4Espacio.s2) {
                    nombre(c).lineLimit(1)
                    estado
                    Spacer(minLength: V4Espacio.s2)
                    porcentaje(c)
                }
                VStack(alignment: .leading, spacing: V4Espacio.s1) {
                    nombre(c).fixedSize(horizontal: false, vertical: true)
                    HStack(spacing: V4Espacio.s2) {
                        estado
                        Spacer(minLength: V4Espacio.s2)
                        porcentaje(c)
                    }
                }
            }
            V4AdminBarraAvance(avance: zona.fraccionVendida, color: color)
            V4AdminBoletosEIngreso(
                boletos: "\(Formato.entero(zona.vendidos)) de \(Formato.entero(zona.capacidad)) boletos",
                ingreso: AdminZonas.textoIngreso(vendidos: zona.vendidos, ingreso: zona.ingreso, mostrarIngreso: mostrarIngreso))
        }
        .padding(.horizontal, V4Espacio.s4)
        .padding(.vertical, V4Espacio.s3)
        .frame(maxWidth: .infinity, minHeight: V4Espacio.toque, alignment: .leading)
        .contentShape(Rectangle())
    }

    private func nombre(_ c: V4Colores) -> some View {
        Text(zona.nombre)
            .font(V4Rol.fuerte.font)
            .foregroundStyle(c.tx)
            .multilineTextAlignment(.leading)
    }

    @ViewBuilder
    private var estado: some View {
        if AdminZonaAgotada.esAgotada(zona) {
            V4Chip(texto: AdminZonaAgotada.etiqueta, tono: .ok)
        }
    }

    private func porcentaje(_ c: V4Colores) -> some View {
        Text(Formato.pctTexto(zona.porcentajeVendido))
            .v4(.cifraS)
            .foregroundStyle(c.tx)
            .lineLimit(1)
    }
}

/// La cabecera de un grupo de zonas plegado: su nombre, cuántas zonas trae, su porcentaje y su suma.
private struct V4AdminCabeceraDeGrupo: View {
    @Environment(\.piel) private var piel
    let grupo: AdminGrupoZonas
    let abierto: Bool
    let mostrarIngreso: Bool
    let color: Color

    var body: some View {
        let c: V4Colores = piel.v4
        VStack(alignment: .leading, spacing: V4Espacio.s2) {
            HStack(alignment: .firstTextBaseline, spacing: V4Espacio.s2) {
                V4Glifo(abierto ? "caret-down" : "caret-right", .negrita, tam: 14)
                    .foregroundStyle(c.tx3)
                // El nombre y cuántas zonas trae: juntos si caben; si no, uno debajo del otro.
                ViewThatFits(in: .horizontal) {
                    HStack(alignment: .firstTextBaseline, spacing: V4Espacio.s2) {
                        nombre(c).lineLimit(1)
                        cuantas(c)
                    }
                    VStack(alignment: .leading, spacing: 0) {
                        nombre(c).fixedSize(horizontal: false, vertical: true)
                        cuantas(c)
                    }
                }
                Spacer(minLength: V4Espacio.s2)
                Text(Formato.pctTexto(grupo.porcentaje))
                    .v4(.cifraS)
                    .foregroundStyle(c.tx)
                    .lineLimit(1)
                    .fixedSize()
            }
            V4AdminBarraAvance(avance: Double(grupo.porcentaje) / 100, color: color)
            V4AdminBoletosEIngreso(
                boletos: "\(Formato.entero(grupo.vendidos)) de \(Formato.entero(grupo.capacidad)) boletos",
                ingreso: AdminZonas.textoIngreso(vendidos: grupo.vendidos, ingreso: grupo.ingreso, mostrarIngreso: mostrarIngreso))
        }
        .padding(.horizontal, V4Espacio.s4)
        .padding(.vertical, V4Espacio.s3)
        .frame(maxWidth: .infinity, minHeight: V4Espacio.toque, alignment: .leading)
        .contentShape(Rectangle())
    }

    private func nombre(_ c: V4Colores) -> some View {
        Text(grupo.nombre)
            .font(V4Rol.fuerte.font)
            .foregroundStyle(c.tx)
            .multilineTextAlignment(.leading)
    }

    private func cuantas(_ c: V4Colores) -> some View {
        Text("\(grupo.zonas.count) zonas")
            .font(V4Rol.meta.font)
            .foregroundStyle(c.tx3)
            .lineLimit(1)
    }
}

/// Boletos y dinero de una zona: en un renglón, o uno debajo del otro si no caben.
struct V4AdminBoletosEIngreso: View {
    @Environment(\.piel) private var piel
    let boletos: String
    let ingreso: String?

    var body: some View {
        let c: V4Colores = piel.v4
        if let ingreso {
            ViewThatFits(in: .horizontal) {
                HStack(spacing: V4Espacio.s2) {
                    Text(boletos).font(V4Rol.meta.font).foregroundStyle(c.tx3).monospacedDigit()
                    Spacer(minLength: V4Espacio.s2)
                    Text(ingreso).font(V4Rol.etiqueta.font).foregroundStyle(c.tx).monospacedDigit()
                }
                VStack(alignment: .leading, spacing: 2) {
                    Text(boletos).font(V4Rol.meta.font).foregroundStyle(c.tx3).monospacedDigit()
                    Text(ingreso).font(V4Rol.etiqueta.font).foregroundStyle(c.tx).monospacedDigit()
                }
            }
        } else {
            Text(boletos)
                .font(V4Rol.meta.font)
                .foregroundStyle(c.tx3)
                .monospacedDigit()
                .frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}

// MARK: Ventas por día

/// «Ventas por día»: las barras de los últimos días (el último, en champaña) y la lista debajo, con los boletos y el dinero de cada uno.
struct V4AdminVentasPorDia: View {
    @Environment(\.piel) private var piel
    let dias: [PromotorDia]

    var body: some View {
        let c: V4Colores = piel.v4
        let grafica: [AdminDiaVenta] = AdminVentasPorDiaR7.serie(dias, maximo: AdminVentasPorDiaR7.diasDeLaGrafica)
        let lista: [AdminDiaVenta] = AdminVentasPorDiaR7.serie(dias, maximo: AdminVentasPorDiaR7.diasDeLaLista)
        VStack(alignment: .leading, spacing: V4Espacio.tituloContenido) {
            V4AdminTituloSeccion(titulo: "Ventas por día")
            V4Tarjeta(relleno: V4Espacio.s4) {
                VStack(alignment: .leading, spacing: V4Espacio.s4) {
                    if grafica.count >= AdminVentasPorDiaR7.minimoDeDiasConVenta {
                        Chart(grafica) { (d: AdminDiaVenta) in
                            BarMark(x: .value("Día", d.etiqueta), y: .value("Ventas", d.ingreso))
                                .foregroundStyle(d.esUltimo ? V4Oro.c500 : (c.oscuro ? Color.white.opacity(0.30) : V4Negro.marca))
                                .cornerRadius(4)
                        }
                        .chartYAxis(.hidden)
                        .chartXAxis {
                            AxisMarks { (valor: AxisValue) in
                                AxisValueLabel {
                                    Text(valor.as(String.self) ?? "")
                                        .font(V4Rol.meta.font)
                                        .foregroundStyle(c.tx3)
                                }
                            }
                        }
                        // Las fechas de abajo caben sin encimarse; con letra grande la lista las repite completas.
                        .dynamicTypeSize(...DynamicTypeSize.large)
                        .frame(height: 140)
                        .accessibilityHidden(true)
                    }
                    VStack(spacing: V4Espacio.s3) {
                        ForEach(lista) { (d: AdminDiaVenta) in
                            ViewThatFits(in: .horizontal) {
                                HStack(alignment: .firstTextBaseline, spacing: V4Espacio.s3) {
                                    dia(d, c)
                                    Spacer(minLength: V4Espacio.s2)
                                    boletos(d, c)
                                    dinero(d, c)
                                }
                                // Con letra grande los boletos bajan completos, en vez de partirse en una columna angosta.
                                VStack(alignment: .leading, spacing: 0) {
                                    HStack(alignment: .firstTextBaseline, spacing: V4Espacio.s3) {
                                        dia(d, c)
                                        Spacer(minLength: V4Espacio.s2)
                                        dinero(d, c).minimumScaleFactor(0.7)
                                    }
                                    boletos(d, c)
                                }
                            }
                            .accessibilityElement(children: .combine)
                        }
                    }
                }
            }
        }
    }

    private func dia(_ d: AdminDiaVenta, _ c: V4Colores) -> some View {
        Text(d.etiqueta)
            .font(V4Rol.cuerpo.font)
            .foregroundStyle(c.tx2)
            .lineLimit(1)
    }

    private func boletos(_ d: AdminDiaVenta, _ c: V4Colores) -> some View {
        Text(AdminFormato.boletos(d.boletos))
            .font(V4Rol.meta.font)
            .foregroundStyle(c.tx3)
            .lineLimit(1)
    }

    private func dinero(_ d: AdminDiaVenta, _ c: V4Colores) -> some View {
        Text(Formato.pesos(d.ingreso))
            .font(V4Rol.fuerte.font)
            .monospacedDigit()
            .foregroundStyle(c.tx)
            .lineLimit(1)
    }
}
