import SwiftUI

// M-ADMIN-2 (iOS) · Pestaña «Reportes»: ventas del periodo, ocupación por evento, cupones y —según el rol— liquidaciones y
// conciliación. Hoy · 7 días · 30 días arriba; la plataforma (SUPER_ADMIN) también elige la organización. Todo se puede
// exportar a CSV y compartir. Gemela de `ReportesPantalla.kt` de Android.

struct NegReportesView: View {
    @Environment(\.api) private var api
    @Environment(\.piel) private var piel
    @Environment(SessionStore.self) private var sesion

    @State private var periodo: AdminPeriodo = .sieteDias
    @State private var seccion: NegSeccionReportes = .ventas
    @State private var orgElegida: String? = nil
    @State private var organizaciones: [NegOrganizacion] = []

    private var rol: String? { sesion.usuario?.role }
    private var orgPropiaId: String? { sesion.usuario?.organizationId }
    private var orgPropiaNombre: String? { sesion.usuario?.organizationName }
    private var puedeOrg: Bool { NegPermisos.puedeElegirOrganizacion(rol) }
    private var secciones: [NegSeccionReportes] { NegSeccionReportes.deRol(rol) }

    /// Elegir la propia equivale a no mandar nada: el API ya la usa.
    private var orgApi: String? {
        guard let o = orgElegida, o != orgPropiaId else { return nil }
        return o
    }

    private var orgNombre: String? {
        if let id = orgApi {
            for o in organizaciones where o.id == id { return o.nombre }
            return nil
        }
        return orgPropiaNombre
    }

    var body: some View {
        NavigationStack {
            VStack(spacing: 0) {
                TopBarBT(titulo: "Reportes", subtitulo: orgNombre)
                controles
                contenido
            }
            .background(piel.fondo.ignoresSafeArea())
            .toolbar(.hidden, for: .navigationBar)
        }
        .task(id: puedeOrg) {
            if puedeOrg {
                let lista: [NegOrganizacion]? = try? await NegServicio(api: api).organizaciones()
                organizaciones = lista ?? []
            }
        }
    }

    private var controles: some View {
        VStack(alignment: .leading, spacing: Esp.s) {
            if puedeOrg { selectorDeOrganizacion.padding(.horizontal, Esp.margen) }
            NegChips(opciones: AdminPeriodo.allCases, elegido: periodo, titulo: { (p: AdminPeriodo) -> String in p.titulo }) {
                (p: AdminPeriodo) in periodo = p
            }
            if secciones.count > 1 {
                NegChips(opciones: secciones, elegido: seccion, titulo: { (s: NegSeccionReportes) -> String in s.titulo }) {
                    (s: NegSeccionReportes) in seccion = s
                }
            }
        }
        .padding(.bottom, Esp.s)
    }

    private var selectorDeOrganizacion: some View {
        Menu {
            Button(orgPropiaNombre ?? "Mi organización") { orgElegida = nil }
            ForEach(organizaciones) { (o: NegOrganizacion) in
                if o.id != orgPropiaId {
                    Button(o.nombre) { orgElegida = o.id }
                }
            }
        } label: {
            HStack(spacing: Esp.s) {
                IconoBT("ph_buildings", tam: 18)
                Text(orgNombre ?? "Mi organización").btRol(BtLetra.callout).lineLimit(1)
                IconoBT("ph_caret_down", tam: 14)
            }
            .foregroundStyle(piel.bt.text1)
            .padding(.horizontal, Esp.m)
            .frame(minHeight: Alto.toque)
            .background(piel.bt.surface3, in: Capsule())
            .overlay(Capsule().stroke(piel.bt.controlLine, lineWidth: 1))
        }
        .accessibilityLabel("Organización: \(orgNombre ?? "la tuya")")
        .accessibilityHint("Elige de qué organización ver los reportes")
    }

    @ViewBuilder private var contenido: some View {
        switch seccion {
        case .ventas:
            NegVentasContenido(periodo: periodo, orgApi: orgApi, orgNombre: orgNombre)
        case .liquidaciones:
            NegLiquidacionesContenido(periodo: periodo, orgApi: orgApi, orgNombre: orgNombre)
        case .conciliacion:
            NegConciliacionContenido(periodo: periodo, orgApi: orgApi, orgNombre: orgNombre)
        }
    }
}

// MARK: Ventas

private struct NegVentasContenido: View {
    @Environment(\.api) private var api
    @Environment(\.piel) private var piel

    let periodo: AdminPeriodo
    let orgApi: String?
    let orgNombre: String?

    @State private var resumen: EstadoCarga<AdminResumen> = .inicial
    @State private var ritmo: EstadoCarga<[AdminRitmoEvento]> = .inicial
    @State private var cupones: EstadoCarga<[NegCupon]> = .inicial
    @State private var abierto: AdminRitmoEvento? = nil
    @State private var archivo: NegArchivo? = nil
    @State private var mensaje: MensajeHoja? = nil

    private var clave: String { periodo.rawValue + "|" + (orgApi ?? "") }
    private var servicio: NegServicio { NegServicio(api: api) }

    var body: some View {
        ScrollView {
            VStack(spacing: Esp.m) {
                CargaView(estado: resumen, textoCargando: "Cargando ventas…", reintentar: { Task { await cargarResumen(limpiar: true) } }) {
                    (r: AdminResumen) in
                    cuerpo(r)
                }
            }
            .padding(.horizontal, Esp.margen)
            .padding(.bottom, Esp.xl)
            .frame(maxWidth: 720)
            .frame(maxWidth: .infinity)
        }
        .refreshable { await recargarTodo() }
        .task(id: clave) { await cargarResumen(limpiar: true) }
        .task(id: clave + "|c") { await cargarCupones(limpiar: true) }
        .task(id: orgApi ?? "") { await cargarRitmo(limpiar: true) }
        .sheet(item: $abierto) { (e: AdminRitmoEvento) in
            NegAnaliticaHoja(evento: e, periodo: periodo, orgApi: orgApi)
        }
        .sheet(item: $archivo) { (a: NegArchivo) in HojaCompartir(elementos: [a.url]) }
        .hojaMensaje($mensaje)
    }

    // MARK: Carga

    private func recargarTodo() async {
        await cargarResumen(limpiar: false)
        await cargarRitmo(limpiar: false)
        await cargarCupones(limpiar: false)
    }

    private func cargarResumen(limpiar: Bool) async {
        if limpiar || resumen.valor == nil { resumen = .cargando }
        do {
            resumen = .listo(try await servicio.ventas(periodo: periodo, ahora: Date(), organizacionId: orgApi))
        } catch {
            if esCancelacion(error) { return }
            if !limpiar, resumen.valor != nil { return }
            resumen = EstadoCarga<AdminResumen>.desde(error)
        }
    }

    private func cargarRitmo(limpiar: Bool) async {
        if limpiar || ritmo.valor == nil { ritmo = .cargando }
        do {
            ritmo = .listo(try await servicio.ritmo(organizacionId: orgApi))
        } catch {
            if esCancelacion(error) { return }
            if !limpiar, ritmo.valor != nil { return }
            ritmo = EstadoCarga<[AdminRitmoEvento]>.desde(error)
        }
    }

    private func cargarCupones(limpiar: Bool) async {
        if limpiar || cupones.valor == nil { cupones = .cargando }
        do {
            cupones = .listo(try await servicio.cupones(periodo: periodo, ahora: Date(), organizacionId: orgApi))
        } catch {
            if esCancelacion(error) { return }
            if !limpiar, cupones.valor != nil { return }
            cupones = EstadoCarga<[NegCupon]>.desde(error)
        }
    }

    // MARK: Cuerpo

    @ViewBuilder private func cuerpo(_ r: AdminResumen) -> some View {
        let ahora: Date = Date()
        let dias: [NegPuntoDia] = NegPeriodoLogica.rellenar(
            NegSerieLogica.porDia(r.serie), dias: NegPeriodoLogica.dias(periodo, ahora: ahora))
        heroDeVentas(r, dias: dias)
        NegDosColumnas {
            NegCifra(titulo: "Boletos", valor: Formato.entero(Int(r.boletos.valor)), nota: notaDeCambio(r.boletos.deltaPorcentaje))
        } derecha: {
            NegCifra(titulo: "Órdenes", valor: Formato.entero(Int(r.ordenes.valor)), nota: notaDeCambio(r.ordenes.deltaPorcentaje))
        }
        NegDosColumnas {
            NegCifra(titulo: "Boleto promedio", valor: Formato.pesos(r.ticketPromedio?.valor ?? 0))
        } derecha: {
            NegCifra(titulo: "Ventas netas", valor: Formato.pesos(r.ingresosNetos?.valor ?? 0))
        }
        if let p = r.proyeccion, periodo != .hoy, p.esExtrapolacion, p.ingresos > 0 {
            NegTarjeta {
                Text("Proyección del periodo").btRol(BtLetra.callout).foregroundStyle(piel.bt.text2)
                Text(Formato.pesos(p.ingresos)).btRol(BtLetra.title).foregroundStyle(piel.bt.text1)
                if p.boletos > 0 {
                    Text("Alrededor de \(Formato.boletos(p.boletos)) si sigue este ritmo.")
                        .btRol(BtLetra.caption).foregroundStyle(piel.bt.text2)
                }
            }
        }
        NegTitulo(texto: "Por canal")
        NegTarjeta {
            if r.canales.isEmpty {
                Text("Sin ventas por canal en el periodo.").btRol(BtLetra.body).foregroundStyle(piel.bt.text2)
            } else {
                NegRepartoView(filas: filasDeCanales(r.canales))
            }
        }
        ocupacionPorEvento
        cuponesDeReporte
        exportar(r, dias: dias)
    }

    private func notaDeCambio(_ pct: Double?) -> String? {
        guard periodo != .hoy, let t = AdminFormato.variacionConFlecha(pct) else { return nil }
        return t + " vs. antes"
    }

    private func filasDeCanales(_ canales: [AdminCanalIngreso]) -> [NegFilaReparto] {
        var filas: [NegFilaReparto] = []
        for c in canales {
            filas.append(NegFilaReparto(
                clave: c.clave, etiqueta: c.etiqueta, valor: c.valor, porcentaje: c.porcentaje, ordenes: 0, boletos: 0))
        }
        return filas
    }

    private func heroDeVentas(_ r: AdminResumen, dias: [NegPuntoDia]) -> some View {
        NegTarjeta(realce: true) {
            Text("Ventas brutas · \(periodo.titulo.lowercased())").btRol(BtLetra.callout).foregroundStyle(piel.bt.text2)
            Text(Formato.pesos(r.ingresosBrutos.valor))
                .btRol(BtLetra.money)
                .foregroundStyle(piel.bt.text1)
                .minimumScaleFactor(0.6)
                .lineLimit(1)
            if periodo != .hoy, let v = AdminFormato.variacionConFlecha(r.ingresosBrutos.deltaPorcentaje) {
                Text("\(v) \(periodo.comparacion)").btRol(BtLetra.caption).foregroundStyle(piel.bt.text2)
            }
            if r.sinVentas {
                Text("Todavía no hay ventas en este periodo.").btRol(BtLetra.callout).foregroundStyle(piel.bt.text2)
            } else if dias.count > 1 {
                NegBarrasPorDia(puntos: dias).padding(.top, Esp.s)
            }
        }
    }

    // MARK: Ocupación por evento

    @ViewBuilder private var ocupacionPorEvento: some View {
        NegTitulo(texto: "Ocupación por evento")
        switch ritmo {
        case .inicial, .cargando:
            RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous)
                .fill(piel.bt.surface2)
                .frame(height: 96)
                .accessibilityHidden(true)
        case .fallo:
            BannerAviso(texto: "No pudimos cargar la ocupación de los eventos. Jala hacia abajo para reintentar.", tipo: .aviso)
        case .listo(let lista):
            let filas: [AdminRitmoEvento] = eventosConAforo(lista)
            if filas.isEmpty {
                NegTarjeta {
                    Text("Todavía no hay eventos con aforo para medir.").btRol(BtLetra.body).foregroundStyle(piel.bt.text2)
                }
            } else {
                Text("Toca un evento para ver sus ventas por día, zona y canal, y exportarlas.")
                    .btRol(BtLetra.caption)
                    .foregroundStyle(piel.bt.text2)
                    .frame(maxWidth: .infinity, alignment: .leading)
                ForEach(filas) { (e: AdminRitmoEvento) in
                    Button { abierto = e } label: { filaDeEvento(e) }
                        .buttonStyle(EstiloPresionado())
                        .accessibilityHint("Abre el detalle de ventas del evento")
                }
            }
        }
    }

    private func eventosConAforo(_ lista: [AdminRitmoEvento]) -> [AdminRitmoEvento] {
        var con: [AdminRitmoEvento] = []
        for e in lista where e.capacidad > 0 { con.append(e) }
        con.sort { (a: AdminRitmoEvento, b: AdminRitmoEvento) -> Bool in
            if a.ingresos != b.ingresos { return a.ingresos > b.ingresos }
            return a.ocupacion > b.ocupacion
        }
        return Array(con.prefix(8))
    }

    private func tonoDeEtiqueta(_ t: AdminTono) -> NegEtiqueta.Tono {
        switch t {
        case .exito: return .bueno
        case .aviso: return .aviso
        case .peligro: return .malo
        case .neutro: return .neutro
        }
    }

    private func colorDeEtiqueta(_ t: AdminTono) -> Color {
        switch t {
        case .exito: return piel.bt.success
        case .aviso: return piel.bt.warn
        case .peligro: return piel.bt.danger
        case .neutro: return piel.bt.text3
        }
    }

    private func filaDeEvento(_ e: AdminRitmoEvento) -> some View {
        // La misma palabra que la lista de Eventos: «Agotado» a 40 de 40, «Sin ventas aún» en cero, el semáforo solo si dice algo.
        let etiqueta: AdminEtiquetaEvento? = AdminEtiquetaDeEvento.para(ritmo: e)
        let tono: AdminTono = etiqueta?.tono ?? e.riesgo.tono
        return NegTarjeta {
            HStack(alignment: .top, spacing: Esp.s) {
                Text(e.titulo)
                    .btRol(BtLetra.bodyStrong)
                    .foregroundStyle(piel.bt.text1)
                    .multilineTextAlignment(.leading)
                    .frame(maxWidth: .infinity, alignment: .leading)
                Text(Formato.pctTexto(Formato.pct(e.ocupacion))).btRol(BtLetra.figure).foregroundStyle(piel.bt.text1)
            }
            NegBarraAvance(avance: e.avance, esperado: e.ritmoEsperado, color: colorDeEtiqueta(tono))
            HStack(alignment: .firstTextBaseline, spacing: Esp.s) {
                Text("\(Formato.entero(e.vendidos)) de \(Formato.entero(e.capacidad)) · \(Formato.pesos(e.ingresos))")
                    .btRol(BtLetra.caption)
                    .foregroundStyle(piel.bt.text2)
                    .frame(maxWidth: .infinity, alignment: .leading)
                if let etiqueta {
                    NegEtiqueta(texto: etiqueta.texto, tono: tonoDeEtiqueta(etiqueta.tono))
                }
            }
        }
    }

    // MARK: Cupones

    @ViewBuilder private var cuponesDeReporte: some View {
        switch cupones {
        case .inicial, .cargando:
            EmptyView()
        case .fallo:
            NegTitulo(texto: "Cupones")
            BannerAviso(texto: "No pudimos cargar los cupones. Jala hacia abajo para reintentar.", tipo: .aviso)
        case .listo(let lista):
            if !lista.isEmpty {
                NegTitulo(texto: "Cupones")
                NegTarjeta {
                    ForEach(Array(lista.prefix(8))) { (c: NegCupon) in
                        filaDeCupon(c)
                    }
                }
            }
        }
    }

    private func filaDeCupon(_ c: NegCupon) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            HStack(alignment: .firstTextBaseline, spacing: Esp.s) {
                Text(c.codigo.isEmpty ? c.nombre : c.codigo)
                    .btRol(BtLetra.bodyStrong)
                    .foregroundStyle(piel.bt.text1)
                    .frame(maxWidth: .infinity, alignment: .leading)
                Text(Formato.pesos(c.ingresos)).btRol(BtLetra.bodyStrong).foregroundStyle(piel.bt.text1)
            }
            if !c.nombre.isEmpty && c.nombre != c.codigo {
                Text(c.nombre).btRol(BtLetra.caption).foregroundStyle(piel.bt.text2)
            }
            Text(detalleDeCupon(c)).btRol(BtLetra.caption).foregroundStyle(piel.bt.text2)
        }
        .padding(.vertical, 4)
        .accessibilityElement(children: .combine)
    }

    private func detalleDeCupon(_ c: NegCupon) -> String {
        var partes: [String] = []
        partes.append("\(c.ordenes) \(c.ordenes == 1 ? "orden" : "órdenes")")
        if c.descuento > 0 { partes.append("descuento \(Formato.pesos(c.descuento))") }
        if let limite = c.limite {
            partes.append("\(c.usos) de \(limite) usos")
        } else {
            partes.append("\(c.usos) \(c.usos == 1 ? "uso" : "usos")")
        }
        return partes.joined(separator: " · ")
    }

    // MARK: Exportar

    private func exportar(_ r: AdminResumen, dias: [NegPuntoDia]) -> some View {
        VStack(spacing: Esp.s) {
            BotonBT(titulo: "Exportar a CSV", estilo: .secundario, icono: "ph_export") {
                let eventos: [AdminRitmoEvento] = ritmo.valor ?? []
                let lista: [NegCupon] = cupones.valor ?? []
                let texto: String = NegCSV.reporteDeVentas(
                    periodo: periodo, organizacion: orgNombre, resumen: r, dias: dias, eventos: eventos, cupones: lista)
                let nombre: String = NegPeriodoLogica.nombreDeArchivo(prefijo: "reportes", periodo: periodo, ahora: Date())
                if let a = NegArchivos.escribirCsv(nombre: nombre, texto: texto) {
                    archivo = a
                } else {
                    mensaje = MensajeHoja.error("No pudimos preparar el archivo. Revisa que haya espacio en el teléfono.")
                }
            }
            Text("Ventas, canales, ocupación y cupones del periodo, listos para Excel.")
                .btRol(BtLetra.caption)
                .foregroundStyle(piel.bt.text2)
                .frame(maxWidth: .infinity, alignment: .leading)
        }
        .padding(.top, Esp.s)
    }
}

// MARK: Analítica de un evento

struct NegAnaliticaHoja: View {
    @Environment(\.api) private var api
    @Environment(\.piel) private var piel

    let evento: AdminRitmoEvento
    let periodo: AdminPeriodo
    let orgApi: String?

    @State private var analitica: EstadoCarga<NegAnalitica> = .inicial
    @State private var zonas: EstadoCarga<[NegOcupacionZona]> = .inicial
    @State private var archivo: NegArchivo? = nil
    @State private var preparando = false
    @State private var mensaje: MensajeHoja? = nil

    private var servicio: NegServicio { NegServicio(api: api) }

    var body: some View {
        NegHojaMarco(titulo: evento.titulo, subtitulo: "Ventas · \(periodo.titulo.lowercased())") {
            CargaView(estado: analitica, textoCargando: "Cargando analítica…", reintentar: { Task { await cargar() } }) {
                (a: NegAnalitica) in
                cuerpo(a)
            }
        } pie: {
            if let a = analitica.valor {
                BotonBT(titulo: "Exportar a CSV", estilo: .secundario, icono: "ph_export", cargando: preparando) {
                    Task { await exportar(a) }
                }
            }
        }
        .task { await cargar() }
        .task { await cargarZonas() }
        .sheet(item: $archivo) { (a: NegArchivo) in HojaCompartir(elementos: [a.url]) }
        .hojaMensaje($mensaje)
    }

    private func cargar() async {
        analitica = .cargando
        do {
            analitica = .listo(try await servicio.analitica(
                eventoId: evento.id, periodo: periodo, ahora: Date(), organizacionId: orgApi))
        } catch {
            if esCancelacion(error) { return }
            analitica = EstadoCarga<NegAnalitica>.desde(error)
        }
    }

    private func cargarZonas() async {
        zonas = .cargando
        do {
            zonas = .listo(try await servicio.ocupacionDeZonas(eventoId: evento.id, organizacionId: orgApi))
        } catch {
            if esCancelacion(error) { return }
            zonas = EstadoCarga<[NegOcupacionZona]>.desde(error)
        }
    }

    @ViewBuilder private func cuerpo(_ a: NegAnalitica) -> some View {
        NegDosColumnas {
            NegCifra(titulo: NegAnaliticaTextos.tituloVendido(periodo), valor: Formato.pesos(a.ingresos), nota: a.metaIngresos.map { (m: Double) -> String in
                "Meta \(Formato.pesos(m))"
            })
        } derecha: {
            NegCifra(titulo: NegAnaliticaTextos.tituloBoletos(periodo), valor: Formato.entero(a.boletos), nota: a.metaBoletos.map { (m: Int) -> String in
                "Meta \(Formato.entero(m))"
            })
        }
        if a.metaBoletos != nil || a.metaIngresos != nil {
            NegTarjeta {
                Text("Avance de la meta").btRol(BtLetra.callout).foregroundStyle(piel.bt.text2)
                if a.metaIngresos != nil {
                    NegBarraAvance(avance: a.avanceIngresos / 100)
                    Text("Ingresos: \(Formato.pctTexto(Formato.pct(a.avanceIngresos)))").btRol(BtLetra.caption).foregroundStyle(piel.bt.text2)
                }
                if a.metaBoletos != nil {
                    NegBarraAvance(avance: a.avanceBoletos / 100)
                    Text("Boletos: \(Formato.pctTexto(Formato.pct(a.avanceBoletos)))").btRol(BtLetra.caption).foregroundStyle(piel.bt.text2)
                }
            }
        }
        if !a.hayVentas {
            BannerAviso(
                texto: NegAnaliticaTextos.avisoSinVentas(
                    periodo: periodo, boletosYaVendidos: NegAnaliticaTextos.boletosVendidosEnZonas(zonas.valor ?? [])),
                tipo: .info)
        }
        NegTitulo(texto: "Embudo")
        NegTarjeta {
            NegFilaDato(titulo: "Visitas a la ficha", valor: Formato.entero(a.embudo.visitas))
            NegFilaDato(titulo: "Con boletos apartados", valor: Formato.entero(a.embudo.apartados))
            NegFilaDato(titulo: "Órdenes iniciadas", valor: Formato.entero(a.embudo.ordenes))
            NegFilaDato(titulo: "Órdenes pagadas", valor: Formato.entero(a.embudo.pagadas))
        }
        let dias: [NegPuntoDia] = a.porDia
        if dias.count > 1 {
            NegTitulo(texto: "Por día")
            NegTarjeta { NegBarrasPorDia(puntos: dias) }
        }
        if !a.porCanal.isEmpty {
            NegTitulo(texto: "Por canal")
            NegTarjeta { NegRepartoView(filas: a.porCanal, mostrarOrdenes: true) }
        }
        if !a.porMetodo.isEmpty {
            NegTitulo(texto: "Por forma de pago")
            NegTarjeta { NegRepartoView(filas: a.porMetodo, mostrarOrdenes: true) }
        }
        if !a.porZona.isEmpty {
            NegTitulo(texto: "Por zona")
            NegTarjeta { NegRepartoView(filas: a.porZona, mostrarOrdenes: true) }
        }
        ocupacion
    }

    @ViewBuilder private var ocupacion: some View {
        if let lista = zonas.valor, !lista.isEmpty {
            NegTitulo(texto: NegAnaliticaTextos.tituloOcupacion)
            NegTarjeta {
                ForEach(lista) { (z: NegOcupacionZona) in
                    VStack(alignment: .leading, spacing: 6) {
                        HStack(alignment: .firstTextBaseline, spacing: Esp.s) {
                            Text(z.zona).btRol(BtLetra.body).foregroundStyle(piel.bt.text1).frame(maxWidth: .infinity, alignment: .leading)
                            Text("\(Formato.entero(z.vendidos)) de \(Formato.entero(z.total))")
                                .btRol(BtLetra.bodyStrong).foregroundStyle(piel.bt.text1)
                        }
                        NegBarraAvance(avance: z.ocupacion / 100)
                        if z.apartados > 0 {
                            Text("\(Formato.entero(z.apartados)) apartados en este momento")
                                .btRol(BtLetra.caption).foregroundStyle(piel.bt.text2)
                        }
                    }
                    .accessibilityElement(children: .combine)
                }
            }
        }
    }

    /// Primero el CSV del servidor (las mismas cifras del panel web); si no llega, el que se arma con lo que se ve en pantalla.
    private func exportar(_ a: NegAnalitica) async {
        preparando = true
        defer { preparando = false }
        let nombre: String = NegPeriodoLogica.nombreDeArchivo(prefijo: "analitica", periodo: periodo, ahora: Date())
        do {
            let datos: Data = try await servicio.analiticaCsv(
                eventoId: evento.id, periodo: periodo, ahora: Date(), organizacionId: orgApi)
            if let f = NegArchivos.escribirCsv(nombre: nombre, datos: datos) { archivo = f; return }
        } catch {
            if esCancelacion(error) { return }
        }
        if let f = NegArchivos.escribirCsv(nombre: nombre, texto: NegCSV.analiticaLocal(a)) {
            archivo = f
        } else {
            mensaje = MensajeHoja.error("No pudimos preparar el archivo. Revisa que haya espacio en el teléfono.")
        }
    }
}
