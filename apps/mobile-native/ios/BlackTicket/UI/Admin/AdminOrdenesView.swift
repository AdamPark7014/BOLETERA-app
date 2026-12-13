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

    @Environment(\.api) private var api
    @Environment(\.piel) private var piel
    @State private var ordenAbierta: AdminOrdenFila?
    @State private var buscando = false
    @State private var filtrosAbiertos = false

    private var busquedaEnlazada: Binding<String> {
        Binding<String>(
            get: { modelo.busqueda },
            set: { (nuevo: String) in modelo.busqueda = nuevo })
    }

    var body: some View {
        NavigationStack {
            VStack(spacing: 0) {
                barraDeFiltros
                cuerpo
            }
            .background(piel.fondo.ignoresSafeArea())
            .adminTituloBarra("Órdenes")
            .searchable(
                text: busquedaEnlazada,
                isPresented: $buscando,
                placement: .navigationBarDrawer(displayMode: .always),
                prompt: "Folio, correo o nombre")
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
                AdminOrdenDetalleView(fila: fila) {
                    Task { await modelo.recargar(api: api) }
                }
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
        buscando = true
        enfocarBusqueda = false
    }

    // MARK: Filtros

    private var barraDeFiltros: some View {
        VStack(spacing: 0) {
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 8) {
                    botonFiltros
                    ForEach(AdminFiltroEstado.allCases, id: \.id) { (filtro: AdminFiltroEstado) in
                        AdminChip(titulo: filtro.titulo, activo: filtro == modelo.filtro) {
                            modelo.filtro = filtro
                        }
                    }
                }
                .padding(.horizontal, Esp.margen)
                .padding(.vertical, 8)
            }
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
            .foregroundStyle(cuantos > 0 ? piel.sobreDestacado : piel.tinta)
            .padding(.horizontal, 14)
            .frame(minHeight: 44)
            .background(cuantos > 0 ? piel.destacado : piel.superficie, in: Capsule())
            .overlay(Capsule().stroke(cuantos > 0 ? piel.destacado : piel.borde, lineWidth: 1))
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
            // Las órdenes van en dos columnas cuando el ancho útil lo permite (iPad, teléfono acostado).
            let anchoUtil: CGFloat = Adaptable.anchoUtil(geo.size.width, maximo: Adaptable.anchoPanel) - 2 * Esp.margen
            let columnas: Int = AdminDisposicion.columnasDeTarjetas(anchoUtil: anchoUtil)
            ScrollView {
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
                .frame(maxWidth: Adaptable.anchoPanel)
                .frame(maxWidth: .infinity)
            }
            .refreshable { await modelo.recargar(api: api) }
        }
    }

    private func rejilla(_ columnas: Int) -> [GridItem] {
        Array(repeating: GridItem(.flexible(), spacing: 10, alignment: .top), count: max(1, columnas))
    }

    @ViewBuilder
    private func contenidoLista(columnas: Int) -> some View {
        avisos
        let filas = modelo.visibles
        if filas.isEmpty {
            vacio
        } else {
            encabezadoLista(cantidad: filas.count)
            LazyVGrid(columns: rejilla(columnas), spacing: 10) {
                ForEach(filas, id: \.id) { (fila: AdminOrdenFila) in
                    AdminOrdenRenglon(fila: fila) {
                        ordenAbierta = fila
                    }
                    .onAppear {
                        if fila.id == filas.last?.id {
                            Task { await modelo.cargarMas(api: api) }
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
        ForEach(modelo.avisos, id: \.self) { (texto: String) in
            BannerAviso(texto: texto, tipo: .info)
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
            .background(piel.fondo.ignoresSafeArea())
            .adminTituloBarra("Filtros")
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
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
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
    let fila: AdminOrdenFila
    let accion: () -> Void

    private var tono: AdminTono { AdminEtiquetas.tonoOrden(fila.estado) }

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
            VStack(alignment: .leading, spacing: 8) {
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
                if fila.descuadre {
                    descuadre
                }
            }
            .tarjeta(piel, relleno: 14)
            .contentShape(RoundedRectangle(cornerRadius: Radio.tarjeta, style: .continuous))
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityHint("Abre el detalle de la orden")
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
            .minimumScaleFactor(0.7)
    }

    /// Nombre e importe en un renglón; con letra grande o un nombre largo, uno debajo del otro: el importe nunca se corta.
    private var primeraLinea: some View {
        ViewThatFits(in: .horizontal) {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                textoTitulo.lineLimit(1)
                Spacer(minLength: 8)
                textoImporte
            }
            VStack(alignment: .leading, spacing: Esp.mini) {
                textoTitulo.lineLimit(3)
                textoImporte
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private var etiquetaEstado: some View {
        AdminEtiquetita(texto: AdminEtiquetas.estadoOrden(fila.estado), color: tono.color(piel))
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

@MainActor
struct AdminOrdenDetalleView: View {
    @Environment(\.api) private var api
    @Environment(\.piel) private var piel
    @Environment(\.openURL) private var abrirURL
    @Environment(SessionStore.self) private var sesion
    let fila: AdminOrdenFila
    /// Se llama cuando la orden cambió (un reembolso pedido): la lista de atrás se vuelve a pedir.
    var alCambiar: () -> Void = {}
    @State private var modelo = AdminOrdenDetalleModelo()
    @State private var confirmarReembolso = false
    @State private var folioCopiado = false

    private var rol: String? { sesion.usuario?.role }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                AdminOrdenCabecera(fila: fila)
                AdminCargaView(
                    pantalla: modelo.pantalla,
                    textoCargando: "Cargando la orden…",
                    detalleSinPermiso: "Tu rol no puede ver el detalle de las órdenes.",
                    reintentar: { Task { await modelo.cargar(api: api, id: fila.id) } }
                ) { (detalle: AdminOrdenDetalle) in
                    VStack(alignment: .leading, spacing: 16) {
                        AdminOrdenAcciones(
                            detalle: detalle,
                            rol: rol,
                            accionEnCurso: modelo.accionEnCurso,
                            folioCopiado: folioCopiado,
                            copiarFolio: { copiar(detalle.folio) },
                            escribir: { escribir(detalle) },
                            llamar: { llamar(detalle) },
                            reenviar: { Task { await modelo.reenviar(api: api, orden: detalle) } },
                            reembolsar: { confirmarReembolso = true })
                        AdminOrdenSecciones(detalle: detalle, fila: fila)
                    }
                }
            }
            .padding(.horizontal, Esp.margen)
            .padding(.top, 16)
            .padding(.bottom, 32)
        }
        .background(piel.fondo.ignoresSafeArea())
        .refreshable { await modelo.cargar(api: api, id: fila.id) }
        .task { await modelo.cargar(api: api, id: fila.id) }
        .onChange(of: modelo.cambios) { _, _ in alCambiar() }
        .hojaConfirmacion(
            $confirmarReembolso,
            titulo: "¿Pedir el reembolso de \(importeDelReembolso)?",
            mensaje: "Se registra la solicitud de la orden \(fila.folio). El dinero se devuelve después desde el portal de pagos; aquí solo queda la solicitud y no se puede deshacer.",
            textoAccion: "Sí, pedir reembolso",
            peligro: true,
            alConfirmar: {
                if let detalle = modelo.pantalla.valor {
                    Task { await modelo.reembolsar(api: api, orden: detalle) }
                }
            }
        )
        .hojaMensaje($modelo.mensaje)
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
    }

    private var importeDelReembolso: String {
        let detalle = modelo.pantalla.valor
        let total = detalle?.total ?? fila.esperado
        return AdminFormato.importe(total, moneda: detalle?.moneda ?? fila.moneda)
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
        guard let correo = detalle.correo else { return }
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

/// Lo que se puede hacer con la orden. Reenviar y reembolsar dependen del rol y del estado de la orden.
struct AdminOrdenAcciones: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    let detalle: AdminOrdenDetalle
    let rol: String?
    let accionEnCurso: AdminAccionOrden?
    let folioCopiado: Bool
    let copiarFolio: () -> Void
    let escribir: () -> Void
    let llamar: () -> Void
    let reenviar: () -> Void
    let reembolsar: () -> Void

    private var puedeReenviar: Bool {
        AdminPermisos.puedeReenviar(rol: rol, estado: detalle.estado, correo: detalle.correo)
    }

    private var puedeReembolsar: Bool {
        AdminPermisos.puedeReembolsar(rol: rol, estado: detalle.estado)
    }

    /// Dos botones por renglón; con letra grande, uno por renglón y a lo ancho (el texto no se corta).
    private var columnas: [GridItem] {
        let cuantas = Adaptable.esLetraGrande(tamanoLetra) ? 1 : 2
        return Array(repeating: GridItem(.flexible(), spacing: 10), count: cuantas)
    }

    /// El dato de contacto a la vista, justo encima de los botones que lo usan.
    @ViewBuilder private var contacto: some View {
        if detalle.correo != nil || detalle.telefono != nil {
            VStack(alignment: .leading, spacing: Esp.mini) {
                if let correo = detalle.correo {
                    datoDeContacto(icono: "envelope", texto: correo)
                }
                if let telefono = detalle.telefono {
                    datoDeContacto(icono: "phone", texto: telefono)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    private func datoDeContacto(icono: String, texto: String) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: Esp.s) {
            Image(systemName: icono)
                .font(Tipo.secundarioSemi)
                .foregroundStyle(piel.tintaSuave)
                .accessibilityHidden(true)
            Text(texto)
                .font(Tipo.cuerpo)
                .foregroundStyle(piel.tinta)
                .multilineTextAlignment(.leading)
                .textSelection(.enabled)
                .tnum()
        }
    }

    /// Arriba lo que se hace con la orden: a quién escribirle o llamarle (con su dato a la vista), reenviar, copiar el
    /// folio y, al final, el reembolso. Antes había que bajar tres pantallas para llegar a los botones.
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            contacto
            LazyVGrid(columns: columnas, spacing: 10) {
                if detalle.correo != nil {
                    BotonBT(titulo: "Escribir", estilo: .secundario, icono: "envelope", accion: escribir)
                }
                if detalle.telefono != nil {
                    BotonBT(titulo: "Llamar", estilo: .secundario, icono: "phone", accion: llamar)
                }
                if puedeReenviar {
                    BotonBT(
                        titulo: "Reenviar boletos", estilo: .secundario, icono: "paperplane",
                        cargando: accionEnCurso == .reenviar, accion: reenviar)
                }
                BotonBT(
                    titulo: folioCopiado ? "Folio copiado" : "Copiar folio", estilo: .secundario,
                    icono: folioCopiado ? "checkmark" : "doc.on.doc", accion: copiarFolio)
            }
            if puedeReembolsar {
                BotonBT(
                    titulo: "Solicitar reembolso", estilo: .secundario, icono: "arrow.uturn.backward",
                    cargando: accionEnCurso == .reembolsar, peligro: true, accion: reembolsar)
            }
        }
        .disabled(accionEnCurso != nil)
    }
}

/// Lo que ya se sabe de la orden desde la lista: se ve de inmediato mientras llega el detalle.
struct AdminOrdenCabecera: View {
    @Environment(\.piel) private var piel
    let fila: AdminOrdenFila

    private var etiquetaEstado: some View {
        AdminEtiquetita(
            texto: AdminEtiquetas.estadoOrden(fila.estado),
            color: AdminEtiquetas.tonoOrden(fila.estado).color(piel))
    }

    private var textoFolio: some View {
        Text("Folio \(fila.folio)")
            .font(Tipografia.codigo(13))
            .foregroundStyle(piel.tintaSuave)
            .textSelection(.enabled)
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
            Spacer(minLength: 0)
            AdminBotonCerrar()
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

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            AdminOrdenResumen(detalle: detalle)
            AdminOrdenComprador(detalle: detalle)
            AdminOrdenImportes(detalle: detalle)
            if detalle.pago != nil {
                AdminOrdenPago(detalle: detalle, descuadre: fila.descuadre, cobrado: fila.cobrado)
            }
            if !detalle.partidas.isEmpty {
                AdminOrdenBoletos(detalle: detalle)
            }
            if !detalle.reembolsos.isEmpty {
                AdminOrdenReembolsos(detalle: detalle)
            }
        }
    }
}

struct AdminOrdenResumen: View {
    let detalle: AdminOrdenDetalle

    var body: some View {
        AdminBloque(titulo: "La orden") {
            if let evento = detalle.evento {
                AdminFilaDato(titulo: "Evento", valor: evento)
            }
            AdminFilaDato(titulo: "Estado", valor: AdminEtiquetas.estadoOrden(detalle.estado))
            AdminFilaDato(titulo: "Canal de venta", valor: AdminEtiquetas.canal(detalle.canal))
            if let metodo = detalle.metodoPago {
                AdminFilaDato(titulo: "Método de pago", valor: AdminEtiquetas.metodoPago(metodo))
            }
            // Una orden cobrada sin partidas (sembrada o importada) no dice «0 boletos»: el renglón se calla.
            if let boletos = AdminOrdenesTexto.boletos(detalle.cantidadBoletos) {
                AdminFilaDato(titulo: "Boletos", valor: boletos)
            }
            if let creada = AdminFormato.fechaHora(detalle.creada) {
                AdminFilaDato(titulo: "Creada", valor: creada)
            }
            if let completada = AdminFormato.fechaHora(detalle.completada) {
                AdminFilaDato(titulo: "Pagada", valor: completada)
            }
            if let reembolsada = AdminFormato.fechaHora(detalle.reembolsada) {
                AdminFilaDato(titulo: "Reembolsada", valor: reembolsada)
            }
        }
    }
}

struct AdminOrdenComprador: View {
    let detalle: AdminOrdenDetalle

    var body: some View {
        // El correo y el teléfono ya van arriba, con sus botones: aquí no se repiten.
        AdminBloque(titulo: "Comprador") {
            AdminFilaDato(titulo: "Nombre", valor: detalle.comprador ?? "Sin nombre")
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

    /// Cuántos boletos se listan; el resto se resume en «y N más».
    private let maximo = 8

    var body: some View {
        AdminBloque(titulo: "Boletos (\(detalle.cantidadBoletos))") {
            let todos = detalle.boletos
            if todos.count <= maximo {
                ForEach(detalle.partidas, id: \.id) { (partida: AdminPartida) in
                    AdminPartidaView(partida: partida, moneda: detalle.moneda)
                }
            } else {
                ForEach(Array(todos.prefix(maximo)), id: \.id) { (boleto: AdminBoleto) in
                    AdminBoletoRenglon(boleto: boleto)
                }
                Text("y \(todos.count - maximo) más")
                    .font(Tipografia.texto(14, .semibold))
                    .foregroundStyle(piel.tintaSuave)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
    }
}

struct AdminPartidaView: View {
    @Environment(\.piel) private var piel
    let partida: AdminPartida
    let moneda: String

    private var titulo: String {
        let tipo = partida.tipoComprador ?? "General"
        return "\(partida.cantidad) × \(tipo)"
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            AdminFilaDato(
                titulo: titulo,
                valor: partida.subtotal.map { AdminFormato.importe($0, moneda: moneda) } ?? "")
            ForEach(partida.boletos, id: \.id) { (boleto: AdminBoleto) in
                AdminBoletoRenglon(boleto: boleto)
            }
        }
    }
}

struct AdminBoletoRenglon: View {
    @Environment(\.piel) private var piel
    let boleto: AdminBoleto

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            VStack(alignment: .leading, spacing: 2) {
                Text(boleto.lugar)
                    .font(Tipografia.texto(14, .semibold))
                    .foregroundStyle(piel.tinta)
                Text(boleto.codigo)
                    .font(Tipografia.codigo(12))
                    .foregroundStyle(piel.tintaSuave)
                    .lineLimit(1)
                    .textSelection(.enabled)
            }
            Spacer(minLength: 8)
            AdminEtiquetita(texto: AdminEtiquetas.estadoBoleto(boleto.estado), color: piel.tintaSuave)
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
