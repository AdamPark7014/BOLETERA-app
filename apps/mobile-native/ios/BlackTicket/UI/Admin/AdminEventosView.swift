import SwiftUI

// Pestaña «Eventos»: la lista de `admin/events` con las cifras de venta de `metrics/events/sales-pace`
// pegadas por evento. Tocar un evento abre su ficha en una hoja: ritmo contra la fecha (con palabras), las zonas que
// mejor y peor van, las ventas por día y, solo para el equipo, el dinero. De ahí se salta a las órdenes del evento
// o de una zona.

@MainActor
struct AdminEventosView: View {
    let modelo: AdminEventosModelo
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
        .padding(.horizontal, Esp.margen)
        .padding(.vertical, 8)
    }

    private var cuerpo: some View {
        ScrollView {
            AdminCargaView(
                pantalla: modelo.lista,
                textoCargando: "Cargando eventos…",
                detalleSinPermiso: "Tu rol no puede ver la lista de eventos. Las ventas de hoy sí las ves en la pestaña Hoy.",
                reintentar: { Task { await modelo.cargar(api: api) } }
            ) { _ in
                contenidoLista
            }
            .padding(.horizontal, Esp.margen)
            .padding(.bottom, 24)
            .frame(maxWidth: 720)
            .frame(maxWidth: .infinity)
        }
        .refreshable { await modelo.cargar(api: api) }
    }

    @ViewBuilder private var contenidoLista: some View {
        let eventos = modelo.visibles
        if !modelo.ritmoDisponible {
            BannerAviso(
                texto: "No se pudieron leer las ventas de los eventos. Ves la lista sin cifras; jala hacia abajo para reintentar.",
                tipo: .aviso)
        }
        if eventos.isEmpty {
            vacio
        } else {
            LazyVStack(spacing: 12) {
                ForEach(eventos, id: \.id) { (evento: AdminEvento) in
                    AdminEventoFila(evento: evento, ficha: modelo.ficha(de: evento)) {
                        fichaAbierta = modelo.ficha(de: evento)
                    }
                }
            }
            Text(AdminSemaforo.leyenda)
                .font(Tipografia.texto(12))
                .foregroundStyle(piel.tintaSuave)
        }
    }

    @ViewBuilder private var vacio: some View {
        if !modelo.consultaTexto.isEmpty {
            EstadoVacioView(
                icono: "magnifyingglass",
                titulo: "Sin resultados",
                detalle: "Ningún evento coincide con «\(modelo.consultaTexto)». Prueba con otro nombre, recinto o ciudad.",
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
}

// MARK: Renglón de evento

struct AdminEventoFila: View {
    @Environment(\.piel) private var piel
    let evento: AdminEvento
    let ficha: AdminEventoFicha?
    let accion: () -> Void

    private var lugar: String {
        var partes: [String] = []
        if let r = evento.recinto { partes.append(r) }
        if let c = evento.ciudad { partes.append(c) }
        return partes.joined(separator: " · ")
    }

    var body: some View {
        Button(action: accion) {
            VStack(alignment: .leading, spacing: 12) {
                encabezado
                if let ficha, ficha.tieneVentas {
                    AdminEventoAvanceResumen(ficha: ficha)
                }
            }
            .tarjeta(piel, relleno: 14)
            .contentShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityHint("Abre el detalle del evento")
    }

    private var encabezado: some View {
        HStack(alignment: .top, spacing: 12) {
            AdminCuadroFecha(iso: evento.inicia)
            VStack(alignment: .leading, spacing: 4) {
                Text(evento.titulo)
                    .font(Tipografia.texto(17, .bold))
                    .foregroundStyle(piel.tinta)
                    .multilineTextAlignment(.leading)
                    .lineLimit(2)
                if !lugar.isEmpty {
                    Text(lugar)
                        .font(Tipografia.texto(14))
                        .foregroundStyle(piel.tintaSuave)
                        .lineLimit(1)
                }
                Text(AdminFormato.fechaYCuando(evento.inicia))
                    .font(Tipografia.texto(13))
                    .foregroundStyle(piel.tintaSuave)
                    .lineLimit(1)
            }
            Spacer(minLength: 8)
            AdminEtiquetita(
                texto: AdminEtiquetas.estadoEvento(evento.estado),
                color: AdminEtiquetas.tonoEvento(evento.estado).color(piel))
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
        .frame(width: 52, height: 56)
        .background(piel.destacado, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
        .accessibilityHidden(true)
    }
}

/// Avance de venta de un evento: porcentaje, barra de ancho completo con la marca de lo esperado, boletos y el
/// semáforo con palabras.
struct AdminEventoAvanceResumen: View {
    @Environment(\.piel) private var piel
    let ficha: AdminEventoFicha

    private var riesgo: AdminNivelRiesgo? { ficha.riesgo }
    private var color: Color { (riesgo ?? .alCorriente).tono.color(piel) }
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
                .font(Tipografia.texto(13, .semibold).monospacedDigit())
                .foregroundStyle(piel.tinta)
            if let riesgo {
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    Image(systemName: riesgo.icono)
                        .font(.system(size: 12, weight: .semibold))
                        .foregroundStyle(colorTexto)
                    Text(riesgo.etiqueta)
                        .font(Tipografia.texto(12, .bold))
                        .foregroundStyle(colorTexto)
                    Spacer(minLength: 0)
                }
                if let explicacion = ficha.explicacionDelSemaforo {
                    Text(explicacion)
                        .font(Tipografia.texto(12))
                        .foregroundStyle(piel.tintaSuave)
                }
            }
        }
        .accessibilityElement(children: .combine)
    }
}

// MARK: Ficha del evento (hoja)

/// Los saltos del detalle: cada chip lleva a su sección.
private enum AdminSaltoEvento: String, CaseIterable, Identifiable {
    case resumen
    case zonas
    case dias
    case dinero

    var id: String { rawValue }

    var titulo: String {
        switch self {
        case .resumen: return "Resumen"
        case .zonas: return "Zonas"
        case .dias: return "Días"
        case .dinero: return "Dinero"
        }
    }
}

struct AdminEventoDetalleView: View {
    @Environment(\.api) private var api
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar
    let ficha: AdminEventoFicha
    /// Abre la pestaña de órdenes ya filtrada por este evento (o por una de sus zonas).
    let alVerOrdenes: (AdminOrdenesConsulta) -> Void
    @State private var resumen = AdminEventoDetalleModelo()
    @State private var gruposAbiertos: Set<String> = []

    private var lugar: String {
        var partes: [String] = []
        if let r = ficha.recinto { partes.append(r) }
        if let c = ficha.ciudad { partes.append(c) }
        return partes.joined(separator: " · ")
    }

    private var filtroEvento: AdminEventoFiltro {
        AdminEventoFiltro(id: ficha.id, titulo: ficha.titulo)
    }

    private var datos: AdminResumenEvento? { resumen.pantalla.valor }
    private var zonas: [PromotorZona] { datos?.base.zonas ?? [] }
    private var dias: [PromotorDia] { datos?.base.dias ?? [] }
    private var interno: AdminInterno? { datos?.interno }

    private var saltos: [AdminSaltoEvento] {
        var lista: [AdminSaltoEvento] = [.resumen]
        if !zonas.isEmpty { lista.append(.zonas) }
        if !dias.isEmpty { lista.append(.dias) }
        if interno != nil { lista.append(.dinero) }
        return lista
    }

    var body: some View {
        ScrollViewReader { lector in
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    cabecera
                    if saltos.count > 1 {
                        chipsDeSalto(lector)
                    }
                    seccionResumen
                    seccionZonas
                    seccionDias
                    seccionDinero
                    datosGenerales
                }
                .padding(.horizontal, Esp.margen)
                .padding(.top, 16)
                .padding(.bottom, 32)
            }
        }
        .background(piel.fondo.ignoresSafeArea())
        .refreshable { await resumen.cargar(api: api, id: ficha.id) }
        .task { await resumen.cargar(api: api, id: ficha.id) }
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
    }

    // MARK: Cabecera

    private var cabecera: some View {
        HStack(alignment: .top, spacing: 12) {
            VStack(alignment: .leading, spacing: 6) {
                Text(ficha.titulo)
                    .font(Tipografia.texto(24, .bold))
                    .foregroundStyle(piel.tinta)
                    .lineLimit(3)
                    .multilineTextAlignment(.leading)
                    .accessibilityAddTraits(.isHeader)
                HStack(spacing: 8) {
                    AdminEtiquetita(
                        texto: AdminEtiquetas.estadoEvento(ficha.estado),
                        color: AdminEtiquetas.tonoEvento(ficha.estado).color(piel))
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
            Spacer(minLength: 0)
            AdminBotonCerrar()
        }
    }

    private func chipsDeSalto(_ lector: ScrollViewProxy) -> some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                ForEach(saltos) { (salto: AdminSaltoEvento) in
                    AdminChip(titulo: salto.titulo, activo: false) {
                        withAnimation { lector.scrollTo(salto.rawValue, anchor: .top) }
                    }
                }
            }
        }
    }

    // MARK: Resumen

    @ViewBuilder private var seccionResumen: some View {
        VStack(alignment: .leading, spacing: 12) {
            if ficha.tieneVentas {
                AdminEventoVentasDetalle(ficha: ficha)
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
            botonVerOrdenes
        }
        .id(AdminSaltoEvento.resumen.rawValue)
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
        cerrar()
        alVerOrdenes(consulta)
    }

    // MARK: Zonas

    @ViewBuilder private var seccionZonas: some View {
        switch resumen.pantalla.estado {
        case .fallo(let mensaje, let sinSenal):
            if !resumen.pantalla.sinPermiso {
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
                    .id(AdminSaltoEvento.zonas.rawValue)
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
                    AdminFilaZona(zona: zona) { verOrdenes(ordenesDe(zona)) }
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
            AdminFilaZona(zona: zona) { verOrdenes(ordenesDe(zona)) }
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
                            AdminFilaZona(zona: zona) { verOrdenes(ordenesDe(zona)) }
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
            HStack {
                Text("\(Formato.entero(grupo.vendidos)) de \(Formato.entero(grupo.capacidad)) boletos")
                    .font(Tipografia.texto(13).monospacedDigit())
                    .foregroundStyle(piel.tintaSuave)
                Spacer(minLength: 8)
                Text(AdminZonas.textoIngreso(vendidos: grupo.vendidos, ingreso: grupo.ingreso))
                    .font(Tipografia.texto(13, .semibold).monospacedDigit())
                    .foregroundStyle(piel.tinta)
            }
        }
        .padding(.vertical, 10)
        .frame(maxWidth: .infinity, minHeight: 48, alignment: .leading)
        .contentShape(Rectangle())
    }

    // MARK: Ventas por día

    @ViewBuilder private var seccionDias: some View {
        if !dias.isEmpty {
            let recientes = Array(dias.suffix(10).reversed())
            VStack(alignment: .leading, spacing: 8) {
                AdminSeccionTitulo(titulo: "Ventas por día")
                VStack(spacing: 6) {
                    ForEach(recientes, id: \.id) { (dia: PromotorDia) in
                        AdminFilaDato(
                            titulo: PromotorFechas.etiquetaDia(dia.dia),
                            valor: "\(AdminFormato.boletos(dia.boletos)) · \(Formato.pesos(dia.ingreso))")
                    }
                }
                .tarjeta(piel, relleno: 14)
            }
            .id(AdminSaltoEvento.dias.rawValue)
        }
    }

    // MARK: Dinero (solo para el equipo)

    @ViewBuilder private var seccionDinero: some View {
        if let interno {
            VStack(alignment: .leading, spacing: 8) {
                AdminSeccionTitulo(titulo: "Dinero del evento")
                VStack(spacing: 6) {
                    if interno.sinCobros {
                        Text("Todavía no hay cobros en este evento.")
                            .font(Tipografia.texto(14))
                            .foregroundStyle(piel.tintaSuave)
                            .frame(maxWidth: .infinity, alignment: .leading)
                    } else {
                        AdminFilaDato(titulo: "Cobrado", valor: Formato.pesos(interno.cobrado), destacado: true)
                        AdminFilaDato(titulo: "Boletos", valor: Formato.pesos(interno.ingresoBoletos))
                        AdminFilaDato(titulo: "Cargos por servicio", valor: Formato.pesos(interno.cargosPorServicio))
                        AdminFilaDato(titulo: "Comisión", valor: Formato.pesos(interno.comision))
                        AdminFilaDato(titulo: "Impuestos", valor: Formato.pesos(interno.impuestos))
                        AdminFilaDato(titulo: "Descuentos", valor: Formato.pesos(interno.descuentos))
                        AdminFilaDato(titulo: "Margen de la boletera", valor: Formato.pesos(interno.margenNuestro))
                        AdminFilaDato(titulo: "Neto del promotor", valor: Formato.pesos(interno.netoPromotor))
                    }
                }
                .tarjeta(piel, relleno: 14)
                Text("Esto solo lo ve el equipo de la boletera; el promotor no lo recibe.")
                    .font(Tipografia.texto(12))
                    .foregroundStyle(piel.tintaSuave)
            }
            .id(AdminSaltoEvento.dinero.rawValue)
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

/// Una zona con su avance. Con acción, se toca y lleva a las órdenes de esa zona.
struct AdminFilaZona: View {
    @Environment(\.piel) private var piel
    let zona: PromotorZona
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
            HStack {
                Text("\(Formato.entero(zona.vendidos)) de \(Formato.entero(zona.capacidad)) boletos")
                    .font(Tipografia.texto(13).monospacedDigit())
                    .foregroundStyle(piel.tintaSuave)
                Spacer(minLength: 8)
                Text(AdminZonas.textoIngreso(vendidos: zona.vendidos, ingreso: zona.ingreso))
                    .font(Tipografia.texto(13, .semibold).monospacedDigit())
                    .foregroundStyle(piel.tinta)
            }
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
                AdminMiniDato(
                    titulo: "Ingresos",
                    valor: Formato.pesos(ficha.ingresos ?? 0),
                    color: piel.tinta)
            }
            if let real = ficha.porcentajeVendido, let esperado = ficha.porcentajeEsperado, ficha.riesgo != nil {
                Text("Lleva \(Formato.pctTexto(real)) del aforo vendido; por la fecha del evento debería ir en \(Formato.pctTexto(esperado)).")
                    .font(Tipografia.texto(14))
                    .foregroundStyle(piel.tintaSuave)
            }
        }
    }
}
