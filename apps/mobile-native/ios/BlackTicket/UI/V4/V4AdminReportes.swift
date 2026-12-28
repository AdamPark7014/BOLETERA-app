import Charts
import SwiftUI

// «Reportes» en el sistema v4 (maquetas `33-reportes` y `34-reportes-abajo`): título con la organización, Hoy · 7 días · 30 días,
// pestañas Ventas · Liquidaciones · Conciliación (según el rol), la tarjeta de «Ventas brutas» con sus barras y la cuadrícula de cifras,
// «Por canal» con su dona, «Avance de la meta» con los anillos del evento elegido y «Embudo de venta». Mismas llamadas, mismos
// permisos y mismas cifras que `NegReportesView`; Liquidaciones y Conciliación conservan su contenido de siempre dentro del marco nuevo.

// MARK: Lógica sin pantalla

enum V4AdminReportesLogica {

    private static let semana: [String] = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"]

    /// «dom», «lun»… para un día «yyyy-MM-dd» (calendario de México); el último, «hoy».
    static func nombreDelDia(_ iso: String, esHoy: Bool) -> String {
        if esHoy { return "hoy" }
        let partes: [Int] = iso.prefix(10).split(separator: "-").compactMap { (p: Substring) -> Int? in Int(p) }
        guard partes.count == 3 else { return iso }
        var calendario: Calendar = Calendar(identifier: .gregorian)
        calendario.timeZone = Formato.zona
        let componentes: DateComponents = DateComponents(year: partes[0], month: partes[1], day: partes[2], hour: 12)
        guard let fecha = calendario.date(from: componentes) else { return iso }
        let dia: Int = calendario.component(.weekday, from: fecha)
        return semana[min(max(dia - 1, 0), 6)]
    }

    /// Lo que va bajo cada barra: con siete días o menos, el nombre de cada día; con más, la fecha cada cinco días contando desde hoy
    /// (los demás, vacíos para que no se amontonen). El último siempre es «hoy».
    static func rotulos(_ dias: [String]) -> [String] {
        let total: Int = dias.count
        var salida: [String] = []
        for (i, dia) in dias.enumerated() {
            let esHoy: Bool = i == total - 1
            if total <= 7 {
                salida.append(nombreDelDia(dia, esHoy: esHoy))
            } else if esHoy {
                salida.append("hoy")
            } else if (total - 1 - i) % 5 == 0 && (total - 1 - i) >= 3 {
                salida.append(NegPeriodoLogica.etiquetaDeDia(dia))
            } else {
                salida.append("")
            }
        }
        return salida
    }

    /// «$242 k», «$1.3 M», «$950»: la cifra de arriba de la barra más alta.
    static func abreviar(_ valor: Double) -> String {
        let magnitud: Double = abs(valor)
        if magnitud >= 1_000_000 {
            let millones: Double = (valor / 100_000).rounded() / 10
            let texto: String = millones == millones.rounded() ? String(Int(millones)) : String(format: "%.1f", millones)
            return "$\(texto) M"
        }
        if magnitud >= 1_000 {
            return "$\(Int((valor / 1_000).rounded())) k"
        }
        return Formato.pesos(valor, decimales: 0)
    }

    /// Alto de una barra (0 a 1) contra la más alta; una barra con algo de venta nunca desaparece del todo.
    static func fraccionDeBarra(_ valor: Double, maximo: Double) -> Double {
        guard maximo > 0, valor.isFinite, valor > 0 else { return 0 }
        return min(1, max(0.04, valor / maximo))
    }

    /// El porcentaje de un paso del embudo sobre el anterior: «7.1 %» por debajo de 10 y «64 %» de ahí en adelante; `nil` sin base.
    static func conversion(_ parte: Int, de base: Int) -> String? {
        guard base > 0, parte >= 0 else { return nil }
        let pct: Double = Double(parte) / Double(base) * 100
        if pct < 10 {
            let redondeado: Double = (pct * 10).rounded() / 10
            if redondeado == redondeado.rounded() { return "\(Int(redondeado)) %" }
            return String(format: "%.1f %%", redondeado)
        }
        return "\(Int(pct.rounded())) %"
    }

    /// «7.1 % de las visitas».
    static func textoDeConversion(_ parte: Int, de base: Int, _ queEs: String) -> String? {
        conversion(parte, de: base).map { (pct: String) -> String in "\(pct) \(queEs)" }
    }

    /// El ancho (0 a 1) de un escalón del embudo contra el primero; ninguno baja de 0.45 para que su texto quepa.
    static func anchoDeEscalon(_ parte: Int, base: Int) -> Double {
        guard base > 0 else { return 1 }
        return min(1, max(0.45, Double(parte) / Double(base)))
    }

    /// El evento de la meta: el elegido si sigue en la lista; si no, el de más ingresos.
    static func eventoDeLaMeta(elegido: String?, lista: [AdminRitmoEvento]) -> AdminRitmoEvento? {
        if let elegido, let e = lista.first(where: { (e: AdminRitmoEvento) -> Bool in e.id == elegido }) { return e }
        return lista.first
    }
}

// MARK: Pantalla

@MainActor
struct V4AdminReportesView: View {
    /// Los eventos del admin: de ahí salen las fotos de los eventos del «Avance de la meta».
    let catalogo: [AdminEvento]
    /// Cuando Reportes no está en la barra de este rol se llega desde «Más» o desde Hoy: enseña el regreso.
    let alAtras: (() -> Void)?

    @Environment(\.api) private var api
    @Environment(\.piel) private var piel
    @Environment(SessionStore.self) private var sesion
    @Environment(\.dynamicTypeSize) private var tamanoLetra

    @State private var periodo: AdminPeriodo = .sieteDias
    @State private var seccion: NegSeccionReportes
    @State private var orgElegida: String? = nil
    @State private var organizaciones: [NegOrganizacion] = []

    init(catalogo: [AdminEvento] = [], enCuentas: Bool = false, alAtras: (() -> Void)? = nil) {
        self.catalogo = catalogo
        self.alAtras = alAtras
        self._seccion = State(initialValue: enCuentas ? .liquidaciones : .ventas)
    }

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

    private var indiceDePeriodo: Binding<Int> {
        Binding<Int>(
            get: { AdminPeriodo.allCases.firstIndex(of: periodo) ?? 0 },
            set: { (nuevo: Int) in
                if AdminPeriodo.allCases.indices.contains(nuevo) { periodo = AdminPeriodo.allCases[nuevo] }
            })
    }

    var body: some View {
        let c: V4Colores = piel.v4
        NavigationStack {
            VStack(spacing: 0) {
                encabezado
                contenido
            }
            .v4Fondo()
            .toolbar(.hidden, for: .navigationBar)
        }
        .task(id: puedeOrg) {
            if puedeOrg {
                let lista: [NegOrganizacion]? = try? await NegServicio(api: api).organizaciones()
                organizaciones = lista ?? []
            }
        }
    }

    // MARK: Encabezado

    private var letraGrande: Bool { Adaptable.esLetraGrande(tamanoLetra) }

    private var encabezado: some View {
        let c: V4Colores = piel.v4
        return VStack(alignment: .leading, spacing: V4Espacio.s3) {
            HStack(spacing: V4Espacio.s3) {
                if let alAtras {
                    V4BotonRedondo(glifo: "caret-left", etiqueta: "Atrás", accion: alAtras)
                }
                V4AdminTitulo(titulo: "Reportes", identificador: "admin.reportes.titulo") {
                    if !letraGrande { organizacion }
                }
            }
            // Con letra grande baja a su renglón: a un lado, el título quedaba en «Repor…».
            if letraGrande { organizacion }
            V4Segmentado(opciones: AdminPeriodo.allCases.map { (p: AdminPeriodo) -> String in p.titulo }, seleccion: indiceDePeriodo)
            if secciones.count > 1 {
                V4AdminPestanasSubrayadas(
                    titulos: secciones.map { (s: NegSeccionReportes) -> String in s.titulo },
                    seleccion: Binding<Int>(
                        get: { secciones.firstIndex(of: seccion) ?? 0 },
                        set: { (nuevo: Int) in
                            if secciones.indices.contains(nuevo) { seccion = secciones[nuevo] }
                        }))
            }
        }
        .padding(.horizontal, V4Espacio.margen)
        .padding(.top, V4Espacio.s2)
        .padding(.bottom, V4Espacio.s2)
        .frame(maxWidth: Adaptable.anchoPanel, alignment: .leading)
        .frame(maxWidth: .infinity)
        .background(V4FondoLavado().ignoresSafeArea(edges: .top))
    }

    /// La organización a la derecha del título: texto fijo para quien solo ve la suya; menú para la plataforma.
    @ViewBuilder private var organizacion: some View {
        let c: V4Colores = piel.v4
        if puedeOrg {
            Menu {
                Button(orgPropiaNombre ?? "Mi organización") { orgElegida = nil }
                ForEach(organizaciones) { (o: NegOrganizacion) in
                    if o.id != orgPropiaId {
                        Button(o.nombre) { orgElegida = o.id }
                    }
                }
            } label: {
                HStack(spacing: V4Espacio.s1) {
                    Text(orgNombre ?? "Mi organización")
                        .font(V4Rol.etiqueta.font)
                        .lineLimit(2)
                        .multilineTextAlignment(.trailing)
                    V4Glifo("caret-down", .negrita, tam: 12)
                }
                .foregroundStyle(c.tx2)
                .frame(minHeight: V4Espacio.toque)
                .contentShape(Rectangle())
            }
            .frame(maxWidth: letraGrande ? .infinity : 190, alignment: letraGrande ? .leading : .trailing)
            .accessibilityLabel("Organización: \(orgNombre ?? "la tuya")")
            .accessibilityHint("Elige de qué organización ver los reportes")
        } else if let nombre = orgNombre, !nombre.isEmpty {
            Text(nombre)
                .font(V4Rol.etiqueta.font)
                .foregroundStyle(c.tx2)
                .lineLimit(2)
                .multilineTextAlignment(.trailing)
                .frame(maxWidth: letraGrande ? .infinity : 190, alignment: letraGrande ? .leading : .trailing)
        }
    }

    @ViewBuilder private var contenido: some View {
        switch seccion {
        case .ventas:
            V4AdminVentasContenido(periodo: periodo, orgApi: orgApi, orgNombre: orgNombre, catalogo: catalogo)
        case .liquidaciones:
            NegLiquidacionesContenido(periodo: periodo, orgApi: orgApi, orgNombre: orgNombre)
        case .conciliacion:
            NegConciliacionContenido(periodo: periodo, orgApi: orgApi, orgNombre: orgNombre)
        }
    }
}

// MARK: Pestañas subrayadas

/// «Ventas · Liquidaciones · Conciliación»: texto con un trazo champaña bajo la elegida y un filete debajo de todas.
struct V4AdminPestanasSubrayadas: View {
    @Environment(\.piel) private var piel
    @Environment(\.v4Modulo) private var modulo
    @Namespace private var espacio
    let titulos: [String]
    @Binding var seleccion: Int

    var body: some View {
        let c: V4Colores = piel.v4
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: V4Espacio.s6) {
                ForEach(Array(titulos.enumerated()), id: \.offset) { (item: (offset: Int, element: String)) in
                    let activa: Bool = item.offset == seleccion
                    Button {
                        guard !activa else { return }
                        Haptica.toque(.light)
                        withAnimation(V4Mov.suave) { seleccion = item.offset }
                    } label: {
                        VStack(spacing: V4Espacio.s2) {
                            Text(item.element)
                                .font(Font.custom(activa ? V4Fuente.semibold : V4Fuente.medium, size: 17, relativeTo: .headline))
                                .foregroundStyle(activa ? c.tx : c.tx3)
                                .lineLimit(1)
                            ZStack {
                                Capsule().fill(Color.clear).frame(height: 4)
                                if activa {
                                    Capsule()
                                        .fill(modulo.map { (m: String) -> Color in V4Degradado.acento(m, oscuro: c.oscuro) } ?? V4Oro.c500)
                                        .frame(height: 4)
                                        .matchedGeometryEffect(id: "subrayado", in: espacio)
                                }
                            }
                        }
                        .frame(minHeight: V4Espacio.toque, alignment: .bottom)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(item.element)
                    .accessibilityAddTraits(activa ? AccessibilityTraits([.isButton, .isSelected]) : AccessibilityTraits.isButton)
                }
            }
            .padding(.trailing, V4FilaDeLado.aire)
        }
        .v4SigueDeLado()
        .overlay(alignment: .bottom) {
            Rectangle().fill(c.line).frame(height: 1)
        }
    }
}

// MARK: Ventas

@MainActor
struct V4AdminVentasContenido: View {
    let periodo: AdminPeriodo
    let orgApi: String?
    let orgNombre: String?
    let catalogo: [AdminEvento]

    @Environment(\.api) private var api
    @Environment(\.piel) private var piel

    @State private var resumen: EstadoCarga<AdminResumen> = .inicial
    @State private var ritmo: EstadoCarga<[AdminRitmoEvento]> = .inicial
    @State private var cupones: EstadoCarga<[NegCupon]> = .inicial
    @State private var analitica: EstadoCarga<NegAnalitica> = .inicial
    @State private var eventoElegido: String? = nil
    @State private var abierto: AdminRitmoEvento? = nil
    @State private var archivo: NegArchivo? = nil
    @State private var mensaje: MensajeHoja? = nil

    private var clave: String { periodo.rawValue + "|" + (orgApi ?? "") }
    private var servicio: NegServicio { NegServicio(api: api) }

    /// Los eventos con aforo, de más a menos ingresos (máximo ocho): los que se pueden medir contra una meta.
    private var eventosMedibles: [AdminRitmoEvento] {
        var con: [AdminRitmoEvento] = []
        for e in ritmo.valor ?? [] where e.capacidad > 0 { con.append(e) }
        con.sort { (a: AdminRitmoEvento, b: AdminRitmoEvento) -> Bool in
            if a.ingresos != b.ingresos { return a.ingresos > b.ingresos }
            return a.ocupacion > b.ocupacion
        }
        return Array(con.prefix(8))
    }

    private var eventoDeLaMeta: AdminRitmoEvento? {
        V4AdminReportesLogica.eventoDeLaMeta(elegido: eventoElegido, lista: eventosMedibles)
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: V4Espacio.seccion) {
                carga
            }
            .padding(.horizontal, V4Espacio.margen)
            .padding(.top, V4Espacio.s2)
            .padding(.bottom, V4Espacio.s8)
            .frame(maxWidth: Adaptable.anchoPanel)
            .frame(maxWidth: .infinity)
        }
        .refreshable { await recargarTodo() }
        .task(id: clave) { await cargarResumen(limpiar: true) }
        .task(id: clave + "|c") { await cargarCupones(limpiar: true) }
        .task(id: orgApi ?? "") { await cargarRitmo(limpiar: true) }
        .task(id: clave + "|a|" + (eventoDeLaMeta?.id ?? "")) { await cargarAnalitica() }
        .sheet(item: $abierto) { (e: AdminRitmoEvento) in
            NegAnaliticaHoja(evento: e, periodo: periodo, orgApi: orgApi)
        }
        .sheet(item: $archivo) { (a: NegArchivo) in HojaCompartir(elementos: [a.url]) }
        .hojaMensaje($mensaje)
    }

    // MARK: Carga

    @ViewBuilder private var carga: some View {
        switch resumen {
        case .inicial, .cargando:
            V4AdminCargando(texto: "Cargando ventas…")
        case .fallo(let mensaje, let sinSenal):
            V4AdminMensaje(
                glifo: sinSenal ? "wifi-slash" : "warning", titulo: sinSenal ? "Sin señal" : "No se pudieron cargar las ventas", detalle: mensaje,
                tono: sinSenal ? .aviso : .malo, accionTitulo: "Reintentar",
                accion: { Task { await cargarResumen(limpiar: true) } })
        case .listo(let r):
            cuerpo(r)
        }
    }

    private func recargarTodo() async {
        await cargarResumen(limpiar: false)
        await cargarRitmo(limpiar: false)
        await cargarCupones(limpiar: false)
        await cargarAnalitica()
    }

    private func cargarResumen(limpiar: Bool) async {
        let clave: String = "reporte-\(periodo)-\(orgApi ?? "")"
        if limpiar || resumen.valor == nil { resumen = MemoriaDePantallas.estado(clave) }
        do {
            resumen = .listo(try await servicio.ventas(periodo: periodo, ahora: Date(), organizacionId: orgApi))
            if let nuevo = resumen.valor { MemoriaDePantallas.guardar(clave, nuevo) }
        } catch {
            if esCancelacion(error) { return }
            if !limpiar, resumen.valor != nil { return }
            resumen = EstadoCarga<AdminResumen>.desde(error)
        }
    }

    private func cargarRitmo(limpiar: Bool) async {
        let clave: String = "reporte-ritmo-\(orgApi ?? "")"
        if limpiar || ritmo.valor == nil { ritmo = MemoriaDePantallas.estado(clave) }
        do {
            ritmo = .listo(try await servicio.ritmo(organizacionId: orgApi))
            if let nuevo = ritmo.valor { MemoriaDePantallas.guardar(clave, nuevo) }
        } catch {
            if esCancelacion(error) { return }
            if !limpiar, ritmo.valor != nil { return }
            ritmo = EstadoCarga<[AdminRitmoEvento]>.desde(error)
        }
    }

    private func cargarCupones(limpiar: Bool) async {
        let clave: String = "reporte-cupones-\(periodo)-\(orgApi ?? "")"
        if limpiar || cupones.valor == nil { cupones = MemoriaDePantallas.estado(clave) }
        do {
            cupones = .listo(try await servicio.cupones(periodo: periodo, ahora: Date(), organizacionId: orgApi))
            if let nuevo = cupones.valor { MemoriaDePantallas.guardar(clave, nuevo) }
        } catch {
            if esCancelacion(error) { return }
            if !limpiar, cupones.valor != nil { return }
            cupones = EstadoCarga<[NegCupon]>.desde(error)
        }
    }

    /// La meta y el embudo del evento elegido (`metrics/events/:id/analytics`): sin evento con aforo no hay nada que pedir.
    private func cargarAnalitica() async {
        guard let evento = eventoDeLaMeta else { return }
        analitica = .cargando
        do {
            analitica = .listo(try await servicio.analitica(
                eventoId: evento.id, periodo: periodo, ahora: Date(), organizacionId: orgApi))
        } catch {
            if esCancelacion(error) { return }
            analitica = EstadoCarga<NegAnalitica>.desde(error)
        }
    }

    // MARK: Cuerpo

    @ViewBuilder private func cuerpo(_ r: AdminResumen) -> some View {
        let ahora: Date = Date()
        let dias: [NegPuntoDia] = NegPeriodoLogica.rellenar(
            NegSerieLogica.porDia(r.serie), dias: NegPeriodoLogica.dias(periodo, ahora: ahora))
        tarjetaDeVentas(r, dias: dias)
        proyeccion(r)
        porCanal(r)
        avanceDeLaMeta
        embudo
        ocupacionPorEvento
        cuponesDeReporte
        exportar(r, dias: dias)
    }

    // MARK: Ventas brutas

    private func tarjetaDeVentas(_ r: AdminResumen, dias: [NegPuntoDia]) -> some View {
        let c: V4Colores = V4Paleta.sobreColor
        let delta: AdminDeltaHoy? = periodo == .hoy ? nil : AdminHoyV2Vista.deltaDelPeriodo(r.ingresosBrutos)
        return V4Tarjeta(relleno: V4Espacio.s5, radio: V4Radio.xl) {
            VStack(alignment: .leading, spacing: V4Espacio.s3) {
                Text("Ventas brutas · \(periodo.titulo.lowercased())")
                    .font(V4Rol.cuerpo.font)
                    .foregroundStyle(c.tx2)
                Text(Formato.pesos(r.ingresosBrutos.valor))
                    .font(Font.custom(V4Fuente.anchoBold, size: 40, relativeTo: .largeTitle))
                    .monospacedDigit()
                    .foregroundStyle(c.tx)
                    .lineLimit(1)
                    .minimumScaleFactor(0.5)
                if r.sinVentas {
                    // Sin ventas no se pintan cuatro ceros ni «▼ 100 %»: se dice qué pasó y cuánto iba antes.
                    sinVentas(r)
                } else {
                    if periodo != .hoy, let antes = AdminFormato.antesSiElCambioEsAbsurdo(r.ingresosBrutos) {
                        Text(antes)
                            .font(V4Rol.etiqueta.font)
                            .foregroundStyle(c.tx2)
                    } else if let delta {
                        V4AdminVariacion(sentido: delta.sentido, texto: delta.texto, comparacion: periodo.comparacion)
                    }
                    if dias.count > 1 {
                        V4AdminBarrasVentas(dias: dias)
                            .padding(.top, V4Espacio.s2)
                    }
                    cuadricula(r)
                        .padding(.top, V4Espacio.s2)
                }
            }
        }
        .v4SobreColor("reportes")
    }

    private func sinVentas(_ r: AdminResumen) -> some View {
        let c: V4Colores = V4Paleta.sobreColor
        let antes: Double = periodo == .hoy ? 0 : (r.ingresosBrutos.anterior ?? 0)
        return HStack(alignment: .center, spacing: V4Espacio.s4) {
            V4IconoModulo("reportes", lado: 56)
            VStack(alignment: .leading, spacing: V4Espacio.s1) {
                Text("Todavía no hay ventas en este periodo.")
                    .font(V4Rol.fuerte.font)
                    .foregroundStyle(c.tx)
                if antes > 0 {
                    Text("En el periodo anterior vendiste \(Formato.pesos(antes)).")
                        .font(V4Rol.etiqueta.font)
                        .foregroundStyle(c.tx2)
                }
            }
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .padding(.top, V4Espacio.s2)
    }

    private func cuadricula(_ r: AdminResumen) -> some View {
        let c: V4Colores = V4Paleta.sobreColor
        let promedio: String = Formato.pesos(r.ticketPromedio?.valor ?? 0)
        let netas: String = Formato.pesos(r.ingresosNetos?.valor ?? 0)
        return VStack(spacing: 0) {
            Rectangle().fill(c.line).frame(height: 1)
            HStack(alignment: .top, spacing: 0) {
                celda("Boletos", icono: "boletos", Formato.entero(Int(r.boletos.valor)), nota: notaDeCambio(r.boletos))
                Rectangle().fill(c.line).frame(width: 1)
                celda("Ventas", icono: "ordenes", Formato.entero(Int(r.ordenes.valor)), nota: notaDeCambio(r.ordenes), margen: true)
            }
            Rectangle().fill(c.line).frame(height: 1)
            HStack(alignment: .top, spacing: 0) {
                celda("Promedio por venta", icono: "tarjeta", promedio)
                Rectangle().fill(c.line).frame(width: 1)
                celda("Ventas netas", icono: "efectivo", netas, margen: true)
            }
        }
    }

    private func celda(_ titulo: String, icono: String, _ valor: String, nota: String? = nil, margen: Bool = false) -> some View {
        let c: V4Colores = V4Paleta.sobreColor
        return VStack(alignment: .leading, spacing: 2) {
            V4IconoModulo(icono, lado: 32)
                .padding(.bottom, V4Espacio.s1)
            Text(titulo)
                .font(V4Rol.cuerpo.font)
                .foregroundStyle(c.tx2)
                .lineLimit(2)
            Text(valor)
                .v4(.cifraM)
                .foregroundStyle(c.tx)
                .lineLimit(1)
                .minimumScaleFactor(0.6)
            if let nota {
                Text(nota)
                    .font(V4Rol.meta.font)
                    .foregroundStyle(c.tx3)
                    .lineLimit(2)
            }
        }
        .padding(.vertical, V4Espacio.s3)
        .padding(.leading, margen ? V4Espacio.s4 : 0)
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
    }

    private func notaDeCambio(_ kpi: AdminKpi) -> String? {
        guard periodo != .hoy else { return nil }
        if let antes = AdminFormato.antesSiElCambioEsAbsurdo(kpi) { return antes }
        guard let t = AdminFormato.variacionConFlecha(kpi.deltaPorcentaje) else { return nil }
        return t + " vs. antes"
    }

    @ViewBuilder private func proyeccion(_ r: AdminResumen) -> some View {
        if let p = r.proyeccion, periodo != .hoy, p.esExtrapolacion, p.ingresos > 0 {
            let detalle: String = p.boletos > 0 ? " Alrededor de \(Formato.boletos(p.boletos)) si sigue este ritmo." : ""
            V4AdminNota(texto: "Proyección del periodo: \(Formato.pesos(p.ingresos)).\(detalle)", tono: .info)
        }
    }

    // MARK: Por canal

    @ViewBuilder private func porCanal(_ r: AdminResumen) -> some View {
        if !r.canales.isEmpty {
            VStack(alignment: .leading, spacing: V4Espacio.tituloContenido) {
                V4AdminTituloSeccion(titulo: "Por canal")
                V4Tarjeta(relleno: V4Espacio.s5, radio: V4Radio.xl) {
                    V4AdminDonaDeCanales(canales: r.canales, ordenes: Int(r.ordenes.valor))
                }
            }
        }
    }

    // MARK: Avance de la meta y embudo

    @ViewBuilder private var avanceDeLaMeta: some View {
        if let evento = eventoDeLaMeta {
            VStack(alignment: .leading, spacing: V4Espacio.tituloContenido) {
                V4AdminTituloSeccion(titulo: "Avance de la meta")
                V4Tarjeta(relleno: V4Espacio.s5, radio: V4Radio.xl) {
                    VStack(alignment: .leading, spacing: V4Espacio.s4) {
                        selectorDeEvento(evento)
                        Rectangle().fill(piel.v4.line).frame(height: 1)
                        switch analitica {
                        case .inicial, .cargando:
                            V4AdminCargando(texto: "Cargando la meta…")
                        case .fallo(let mensaje, _):
                            V4AdminAvisoActualizar(texto: mensaje) { Task { await cargarAnalitica() } }
                        case .listo(let a):
                            metaDelEvento(a, evento: evento)
                        }
                    }
                }
            }
        }
    }

    private func selectorDeEvento(_ evento: AdminRitmoEvento) -> some View {
        let c: V4Colores = piel.v4
        let lista: [AdminRitmoEvento] = eventosMedibles
        return Menu {
            ForEach(lista) { (e: AdminRitmoEvento) in
                V4AdminOpcionMenu(titulo: e.titulo, elegida: e.id == evento.id) {
                    eventoElegido = e.id
                }
            }
        } label: {
            HStack(spacing: V4Espacio.s2) {
                Text(evento.titulo)
                    .font(Font.custom(V4Fuente.anchoSemibold, size: 17, relativeTo: .headline))
                    .foregroundStyle(c.tx)
                    .lineLimit(2)
                    .multilineTextAlignment(.leading)
                    .frame(maxWidth: .infinity, alignment: .leading)
                if lista.count > 1 {
                    V4Glifo("caret-down", .negrita, tam: 16)
                        .foregroundStyle(c.tx2)
                }
            }
            .frame(minHeight: V4Espacio.toque)
            .contentShape(Rectangle())
        }
        .disabled(lista.count < 2)
        // Sin el nombre en la etiqueta: «Evento» y, como valor, el elegido (así la fila del mismo evento en «Ocupación» es la única que lo nombra).
        .accessibilityLabel("Evento de la meta")
        .accessibilityValue(evento.titulo)
    }

    @ViewBuilder private func metaDelEvento(_ a: NegAnalitica, evento: AdminRitmoEvento) -> some View {
        let c: V4Colores = piel.v4
        let conIngresos: Bool = a.metaIngresos != nil
        let conBoletos: Bool = a.metaBoletos != nil
        if !conIngresos && !conBoletos {
            Text("Este evento no tiene una meta de ventas definida.")
                .font(V4Rol.cuerpo.font)
                .foregroundStyle(c.tx2)
                .fixedSize(horizontal: false, vertical: true)
        } else {
            let ficha: AdminEvento? = catalogo.first(where: { (e: AdminEvento) -> Bool in e.id == evento.id })
            ViewThatFits(in: .horizontal) {
                HStack(alignment: .center, spacing: V4Espacio.s5) {
                    V4AdminAnillosDeMeta(
                        exterior: conIngresos ? a.avanceIngresos / 100 : nil,
                        interior: conBoletos ? a.avanceBoletos / 100 : nil,
                        arte: ficha?.artwork, imagen: ficha?.imagen)
                    cifrasDeLaMeta(a)
                }
                VStack(alignment: .leading, spacing: V4Espacio.s4) {
                    V4AdminAnillosDeMeta(
                        exterior: conIngresos ? a.avanceIngresos / 100 : nil,
                        interior: conBoletos ? a.avanceBoletos / 100 : nil,
                        arte: ficha?.artwork, imagen: ficha?.imagen)
                    cifrasDeLaMeta(a)
                }
            }
        }
    }

    private func cifrasDeLaMeta(_ a: NegAnalitica) -> some View {
        VStack(alignment: .leading, spacing: V4Espacio.s4) {
            if let meta = a.metaIngresos {
                cifraDeMeta(
                    "Ingresos", pct: a.avanceIngresos, detalle: "\(Formato.pesos(a.ingresos)) de \(Formato.pesos(meta))",
                    color: V4Modulos.azul)
            }
            if let meta = a.metaBoletos {
                cifraDeMeta(
                    "Boletos", pct: a.avanceBoletos, detalle: "\(Formato.entero(a.boletos)) de \(Formato.entero(meta))",
                    color: V4Oro.c500)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func cifraDeMeta(_ titulo: String, pct: Double, detalle: String, color: Color) -> some View {
        let c: V4Colores = piel.v4
        return HStack(alignment: .top, spacing: V4Espacio.s3) {
            Capsule().fill(color).frame(width: 4)
            VStack(alignment: .leading, spacing: 2) {
                Text(titulo).font(V4Rol.cuerpo.font).foregroundStyle(c.tx2)
                Text(Formato.pctTexto(Formato.pct(pct)))
                    .font(Font.custom(V4Fuente.anchoBold, size: 34, relativeTo: .title))
                    .monospacedDigit()
                    .foregroundStyle(c.tx)
                    .lineLimit(1)
                    .minimumScaleFactor(0.6)
                Text(detalle)
                    .font(V4Rol.meta.font)
                    .foregroundStyle(c.tx2)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .fixedSize(horizontal: false, vertical: true)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(titulo): \(Formato.pctTexto(Formato.pct(pct))), \(detalle)")
    }

    @ViewBuilder private var embudo: some View {
        if eventoDeLaMeta != nil, let a = analitica.valor {
            VStack(alignment: .leading, spacing: V4Espacio.tituloContenido) {
                V4AdminTituloSeccion(titulo: "Embudo de venta")
                V4Tarjeta(relleno: V4Espacio.s5, radio: V4Radio.xl) {
                    V4AdminEmbudo(embudo: a.embudo)
                }
            }
        }
    }

    // MARK: Ocupación por evento

    @ViewBuilder private var ocupacionPorEvento: some View {
        let c: V4Colores = piel.v4
        VStack(alignment: .leading, spacing: V4Espacio.tituloContenido) {
            V4AdminTituloSeccion(titulo: "Ocupación por evento")
            switch ritmo {
            case .inicial, .cargando:
                RoundedRectangle(cornerRadius: V4Radio.lg, style: .continuous)
                    .fill(c.bg2)
                    .frame(height: 96)
                    .accessibilityHidden(true)
            case .fallo:
                V4AdminNota(texto: "No pudimos cargar la ocupación de los eventos. Jala hacia abajo para reintentar.")
            case .listo:
                let filas: [AdminRitmoEvento] = eventosMedibles
                if filas.isEmpty {
                    V4AdminNota(texto: "Todavía no hay eventos con aforo para medir.", tono: .info)
                } else {
                    VStack(spacing: V4Espacio.s3) {
                        ForEach(filas) { (e: AdminRitmoEvento) in
                            filaDeEvento(e)
                        }
                    }
                }
            }
        }
    }

    private func filaDeEvento(_ e: AdminRitmoEvento) -> some View {
        let c: V4Colores = piel.v4
        // La misma palabra que la lista de Eventos: «Agotado» a 40 de 40, «Sin ventas aún» en cero, el semáforo solo si dice algo.
        let etiqueta: AdminEtiquetaEvento? = AdminEtiquetaDeEvento.para(ritmo: e)
        let tono: AdminTono = etiqueta?.tono ?? e.riesgo.tono
        let color: Color = tono == .peligro ? c.bad : (tono == .aviso ? c.warn : (tono == .exito ? c.ok : c.tx3))
        return Button {
            Haptica.toque(.light)
            abierto = e
        } label: {
            V4Tarjeta(relleno: V4Espacio.s4) {
                VStack(alignment: .leading, spacing: V4Espacio.s2) {
                    HStack(alignment: .firstTextBaseline, spacing: V4Espacio.s2) {
                        Text(e.titulo)
                            .font(V4Rol.fuerte.font)
                            .foregroundStyle(c.tx)
                            .multilineTextAlignment(.leading)
                            .frame(maxWidth: .infinity, alignment: .leading)
                        Text(Formato.pctTexto(Formato.pct(e.ocupacion)))
                            .v4(.cifraS)
                            .foregroundStyle(c.tx)
                    }
                    V4AdminBarraAvance(avance: e.avance, color: color)
                    V4FilaAdaptable(alineacion: .firstTextBaseline, espacio: V4Espacio.s2) {
                        V4Renglones(["\(Formato.entero(e.vendidos)) de \(Formato.entero(e.capacidad))", Formato.pesos(e.ingresos)])
                            .font(V4Rol.meta.font)
                            .foregroundStyle(c.tx3)
                            .monospacedDigit()
                            .frame(maxWidth: .infinity, alignment: .leading)
                        if let etiqueta {
                            V4Chip(texto: etiqueta.texto, tono: V4AdminLogica.tonoChip(etiqueta.tono))
                        }
                    }
                }
            }
        }
        .buttonStyle(V4EstiloPulsado(hundimiento: 0.985))
        .accessibilityHint("Abre el detalle de ventas del evento")
    }

    // MARK: Cupones

    @ViewBuilder private var cuponesDeReporte: some View {
        switch cupones {
        case .inicial, .cargando:
            EmptyView()
        case .fallo:
            VStack(alignment: .leading, spacing: V4Espacio.tituloContenido) {
                V4AdminTituloSeccion(titulo: "Cupones")
                V4AdminNota(texto: "No pudimos cargar los cupones. Jala hacia abajo para reintentar.")
            }
        case .listo(let lista):
            if !lista.isEmpty {
                VStack(alignment: .leading, spacing: V4Espacio.tituloContenido) {
                    V4AdminTituloSeccion(titulo: "Cupones")
                    V4Tarjeta(relleno: 0) {
                        VStack(spacing: 0) {
                            let primeros: [NegCupon] = Array(lista.prefix(8))
                            ForEach(Array(primeros.enumerated()), id: \.element.id) { (item: (offset: Int, element: NegCupon)) in
                                if item.offset > 0 { V4AdminFilete(sangria: V4Espacio.s4) }
                                filaDeCupon(item.element)
                            }
                        }
                    }
                }
            }
        }
    }

    private func filaDeCupon(_ cupon: NegCupon) -> some View {
        let c: V4Colores = piel.v4
        return VStack(alignment: .leading, spacing: 2) {
            HStack(alignment: .firstTextBaseline, spacing: V4Espacio.s2) {
                Text(cupon.codigo.isEmpty ? cupon.nombre : cupon.codigo)
                    .font(V4Rol.fuerte.font)
                    .foregroundStyle(c.tx)
                    .frame(maxWidth: .infinity, alignment: .leading)
                Text(Formato.pesos(cupon.ingresos))
                    .v4(.cifraS)
                    .foregroundStyle(c.tx)
            }
            if !cupon.nombre.isEmpty && cupon.nombre != cupon.codigo {
                Text(cupon.nombre).font(V4Rol.meta.font).foregroundStyle(c.tx3)
            }
            Text(detalleDeCupon(cupon)).font(V4Rol.meta.font).foregroundStyle(c.tx3)
        }
        .padding(.horizontal, V4Espacio.s4)
        .padding(.vertical, V4Espacio.s3)
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
    }

    private func detalleDeCupon(_ cupon: NegCupon) -> String {
        var partes: [String] = []
        partes.append("\(cupon.ordenes) \(cupon.ordenes == 1 ? "venta" : "ventas")")
        if cupon.descuento > 0 { partes.append("descuento \(Formato.pesos(cupon.descuento))") }
        if let limite = cupon.limite {
            partes.append("\(cupon.usos) de \(limite) usos")
        } else {
            partes.append("\(cupon.usos) \(cupon.usos == 1 ? "uso" : "usos")")
        }
        return partes.joined(separator: " · ")
    }

    // MARK: Exportar

    private func exportar(_ r: AdminResumen, dias: [NegPuntoDia]) -> some View {
        let c: V4Colores = piel.v4
        return VStack(alignment: .leading, spacing: V4Espacio.s2) {
            Button {
                Haptica.toque(.light)
                let eventos: [AdminRitmoEvento] = ritmo.valor ?? []
                let lista: [NegCupon] = cupones.valor ?? []
                let texto: String = NegCSV.reporteDeVentas(
                    periodo: periodo, organizacion: orgNombre, resumen: r, dias: dias, eventos: eventos, cupones: lista)
                let nombre: String = NegPeriodoLogica.nombreDeArchivo(prefijo: "reportes", periodo: periodo, ahora: Date())
                if let a = NegArchivos.escribirCsv(nombre: nombre, texto: texto) {
                    archivo = a
                } else {
                    mensaje = MensajeHoja.error("No pudimos preparar el archivo. Revisa que haya espacio en este \(TextosSalida.aparatoActual()).")
                }
            } label: {
                HStack(spacing: V4Espacio.s2) {
                    V4Glifo("export", .regular, tam: 20)
                    Text("Exportar CSV").font(V4Rol.fuerte.font)
                }
                .foregroundStyle(c.tx)
                .frame(maxWidth: .infinity, minHeight: 56)
                .background(RoundedRectangle(cornerRadius: V4Radio.lg, style: .continuous).fill(c.bg2))
                .contentShape(RoundedRectangle(cornerRadius: V4Radio.lg, style: .continuous))
            }
            .buttonStyle(V4EstiloPulsado(hundimiento: 0.98))
            .accessibilityLabel("Exportar a CSV")
            Text("Ventas, canales, ocupación y cupones del periodo, listos para Excel.")
                .font(V4Rol.meta.font)
                .foregroundStyle(c.tx3)
                .fixedSize(horizontal: false, vertical: true)
        }
    }
}

// MARK: Barras de ventas por día

/// Las ventas de cada día en barras oscuras con la de hoy rayada en champaña; arriba de la más alta, su cifra («$242 k»).
struct V4AdminBarrasVentas: View {
    @Environment(\.piel) private var piel
    let dias: [NegPuntoDia]
    var alto: CGFloat = 150

    private var maximo: Double {
        var m: Double = 0
        for d in dias where d.valor > m { m = d.valor }
        return m
    }

    private var indiceDelMaximo: Int? {
        guard maximo > 0 else { return nil }
        return dias.firstIndex(where: { (d: NegPuntoDia) -> Bool in d.valor == maximo })
    }

    var body: some View {
        let c: V4Colores = piel.v4
        let separacion: CGFloat = dias.count > 15 ? 3 : 8
        let rotulos: [String] = V4AdminReportesLogica.rotulos(dias.map { (d: NegPuntoDia) -> String in d.dia })
        VStack(spacing: V4Espacio.s2) {
            HStack(alignment: .bottom, spacing: separacion) {
                ForEach(Array(dias.enumerated()), id: \.offset) { (item: (offset: Int, element: NegPuntoDia)) in
                    let ultimo: Bool = item.offset == dias.count - 1
                    let fraccion: Double = V4AdminReportesLogica.fraccionDeBarra(item.element.valor, maximo: maximo)
                    barra(ultimo: ultimo, c: c)
                        .frame(height: max(4, alto * CGFloat(fraccion)))
                        .frame(maxWidth: .infinity)
                        .overlay(alignment: .top) {
                            if item.offset == indiceDelMaximo {
                                Text(V4AdminReportesLogica.abreviar(item.element.valor))
                                    .font(V4Rol.etiqueta.font)
                                    .foregroundStyle(c.tx2)
                                    .fixedSize()
                                    .offset(y: -24)
                            }
                        }
                }
            }
            .frame(height: alto, alignment: .bottom)
            .padding(.top, 28)
            HStack(alignment: .top, spacing: separacion) {
                ForEach(Array(rotulos.enumerated()), id: \.offset) { (item: (offset: Int, element: String)) in
                    let ultimo: Bool = item.offset == rotulos.count - 1
                    Text(item.element)
                        .font(ultimo ? Font.custom(V4Fuente.semibold, size: 14, relativeTo: .subheadline) : V4Rol.etiqueta.font)
                        .foregroundStyle(ultimo ? (piel.sobre == nil ? c.goldText : c.tx) : c.tx3)
                        .lineLimit(1)
                        .minimumScaleFactor(0.6)
                        .fixedSize(horizontal: dias.count > 7, vertical: false)
                        // `minWidth: 0`: sin él, treinta rótulos de ancho fijo ensanchaban la pantalla entera con letra grande.
                        .frame(minWidth: 0, maxWidth: .infinity)
                }
            }
        }
        .dynamicTypeSize(...DynamicTypeSize.xLarge)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(etiquetaAccesible)
    }

    @ViewBuilder private func barra(ultimo: Bool, c: V4Colores) -> some View {
        let forma: UnevenRoundedRectangle = UnevenRoundedRectangle(
            topLeadingRadius: 10, bottomLeadingRadius: 4, bottomTrailingRadius: 4, topTrailingRadius: 10, style: .continuous)
        if ultimo {
            if piel.sobre != nil {
                forma.fill(V4Degradado.brillo)
            } else {
                V4AdminRayas(fondo: V4Oro.c300, raya: V4Oro.c500)
                    .clipShape(forma)
            }
        } else if piel.sobre != nil {
            forma.fill(LinearGradient(colors: [Color.white, Color.white.opacity(0.72)], startPoint: .top, endPoint: .bottom))
        } else {
            forma.fill(
                LinearGradient(
                    colors: c.oscuro ? [Color.white.opacity(0.42), Color.white.opacity(0.22)] : [V4Negro.marca.opacity(0.88), V4Negro.marca],
                    startPoint: .top, endPoint: .bottom))
        }
    }

    private var etiquetaAccesible: String {
        var mejor: NegPuntoDia? = nil
        for p in dias where p.valor > (mejor?.valor ?? -1) { mejor = p }
        guard let m = mejor, m.valor > 0 else { return "Ventas por día: sin ventas." }
        return "Ventas por día. El mejor fue el \(NegPeriodoLogica.etiquetaDeDia(m.dia)) con \(Formato.pesos(m.valor))."
    }
}

/// Rayas diagonales de dos tonos: la barra «de hoy» (todavía se está vendiendo).
struct V4AdminRayas: View {
    let fondo: Color
    let raya: Color

    var body: some View {
        Canvas { (contexto: inout GraphicsContext, tam: CGSize) in
            contexto.fill(Path(CGRect(origin: .zero, size: tam)), with: .color(fondo))
            let paso: CGFloat = 11
            var x: CGFloat = -tam.height
            while x < tam.width {
                var trazo: Path = Path()
                trazo.move(to: CGPoint(x: x, y: tam.height))
                trazo.addLine(to: CGPoint(x: x + tam.height, y: 0))
                contexto.stroke(trazo, with: .color(raya), lineWidth: 5)
                x += paso
            }
        }
        .accessibilityHidden(true)
    }
}

// MARK: Dona de canales

/// «Por canal»: la dona con las órdenes al centro y, a la derecha, cada canal con su color, su importe y su porcentaje.
struct V4AdminDonaDeCanales: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    let canales: [AdminCanalIngreso]
    let ordenes: Int

    private func color(_ puesto: Int) -> Color {
        V4AdminColores.canal(canales[puesto].clave, puesto: puesto)
    }

    var body: some View {
        if tamanoLetra.isAccessibilitySize {
            VStack(alignment: .leading, spacing: V4Espacio.s4) {
                dona
                leyenda
            }
        } else {
            HStack(alignment: .center, spacing: V4Espacio.s4) {
                dona
                leyenda
            }
        }
    }

    private var dona: some View {
        let c: V4Colores = piel.v4
        return Chart(Array(canales.enumerated()), id: \.element.id) { (item: (offset: Int, element: AdminCanalIngreso)) in
            SectorMark(
                angle: .value("Ventas", max(item.element.valor, 0.0001)), innerRadius: .ratio(0.64), angularInset: 1.5)
                .foregroundStyle(color(item.offset))
                .cornerRadius(3)
        }
        .chartLegend(.hidden)
        .frame(width: 140, height: 140)
        .overlay {
            VStack(spacing: 0) {
                Text(Formato.entero(ordenes))
                    .font(Font.custom(V4Fuente.anchoBold, size: 28, relativeTo: .title))
                    .monospacedDigit()
                    .foregroundStyle(c.tx)
                    .lineLimit(1)
                    .minimumScaleFactor(0.5)
                Text(ordenes == 1 ? "venta" : "ventas")
                    .font(V4Rol.meta.font)
                    .foregroundStyle(c.tx2)
            }
            .frame(width: 84)
        }
        .accessibilityHidden(true)
    }

    private var leyenda: some View {
        let c: V4Colores = piel.v4
        return VStack(spacing: V4Espacio.s3) {
            ForEach(Array(canales.enumerated()), id: \.element.id) { (item: (offset: Int, element: AdminCanalIngreso)) in
                HStack(alignment: .center, spacing: V4Espacio.s2) {
                    RoundedRectangle(cornerRadius: 3, style: .continuous)
                        .fill(color(item.offset))
                        .frame(width: 12, height: 12)
                        .accessibilityHidden(true)
                    VStack(alignment: .leading, spacing: 0) {
                        Text(item.element.etiqueta)
                            .font(V4Rol.fuerte.font)
                            .foregroundStyle(c.tx)
                            .lineLimit(1)
                        Text(Formato.pesos(item.element.valor))
                            .font(V4Rol.meta.font)
                            .foregroundStyle(c.tx2)
                            .monospacedDigit()
                            .lineLimit(1)
                            .minimumScaleFactor(0.7)
                    }
                    Spacer(minLength: V4Espacio.s1)
                    Text(Formato.pctTexto(Formato.pct(item.element.porcentaje)))
                        .v4(.cifraS)
                        .foregroundStyle(c.tx)
                        .lineLimit(1)
                }
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(
                    "\(item.element.etiqueta): \(Formato.pesos(item.element.valor)), \(Formato.pctTexto(Formato.pct(item.element.porcentaje)))")
            }
        }
        .frame(maxWidth: .infinity)
    }
}

// MARK: Anillos de la meta

/// Dos anillos concentricos (ingresos por fuera, boletos por dentro) con la foto del evento al centro. Cada uno se dibuja hasta el 100 %
/// aunque el avance real pase de ahí (la cifra de al lado dice el porcentaje de verdad). Sin una de las metas, solo se dibuja el anillo que hay.
struct V4AdminAnillosDeMeta: View {
    @Environment(\.piel) private var piel
    @Environment(\.displayScale) private var escala
    /// 0 a 1 (o más); `nil` = ese evento no tiene esa meta.
    let exterior: Double?
    let interior: Double?
    let arte: EventoArte?
    let imagen: String?

    private let lado: CGFloat = 150
    private let grosor: CGFloat = 14

    var body: some View {
        let c: V4Colores = piel.v4
        let tinte: V4Tinte = V4Tinte(matiz: arte?.matiz, oscuro: c.oscuro)
        let hueco: CGFloat = (exterior != nil && interior != nil) ? 2 * (grosor + 8) : 0
        ZStack {
            if let exterior {
                anillo(avance: exterior, color: V4Modulos.azul, lado: lado, pista: c.bg2)
            }
            if let interior {
                anillo(
                    avance: interior, color: V4Oro.c500, lado: exterior == nil ? lado : lado - hueco, pista: c.bg2)
            }
            V4Arte(
                V4AdminLogica.fuenteDeArte(arte: arte, imagen: imagen, variante: "icon", ancho: 70, escala: escala),
                glifo: V4Modulo.glifoDelEvento(icono: arte?.icono, categoria: nil)
            )
            .environment(\.v4Tinte, tinte)
            .frame(width: 66, height: 66)
            .clipShape(Circle())
            .overlay(Circle().strokeBorder(c.card, lineWidth: 3))
            .v4Sombra(2, radio: 33, c)
        }
        .frame(width: lado, height: lado)
        .accessibilityHidden(true)
    }

    private func anillo(avance: Double, color: Color, lado: CGFloat, pista: Color) -> some View {
        ZStack {
            Circle().stroke(color.opacity(0.18), lineWidth: grosor)
            Circle()
                .trim(from: 0, to: CGFloat(V4AdminLogica.fraccion(avance)))
                .stroke(color, style: StrokeStyle(lineWidth: grosor, lineCap: .round))
                .rotationEffect(.degrees(-90))
        }
        .padding(grosor / 2)
        .frame(width: lado, height: lado)
    }
}

// MARK: Embudo

/// «Embudo de venta»: las visitas a la ficha y tres escalones que se angostan (Apartados, Órdenes, Pagadas), cada uno con su porcentaje
/// sobre el anterior. Sin visitas no se calcula ningún porcentaje (no se divide entre cero).
struct V4AdminEmbudo: View {
    @Environment(\.piel) private var piel
    let embudo: NegEmbudo

    private struct Escalon: Identifiable {
        let id: String
        let titulo: String
        let valor: Int
        let texto: String?
        let tono: Double
    }

    private var escalones: [Escalon] {
        [
            Escalon(
                id: "apartados", titulo: "Apartados", valor: embudo.apartados,
                texto: V4AdminReportesLogica.textoDeConversion(embudo.apartados, de: embudo.visitas, "de las visitas"), tono: 1),
            Escalon(
                id: "ordenes", titulo: "Ventas iniciadas", valor: embudo.ordenes,
                texto: V4AdminReportesLogica.textoDeConversion(embudo.ordenes, de: embudo.apartados, "de los apartados"), tono: 0.82),
            Escalon(
                id: "pagadas", titulo: "Pagadas", valor: embudo.pagadas,
                texto: V4AdminReportesLogica.textoDeConversion(embudo.pagadas, de: embudo.ordenes, "de las iniciadas"), tono: 0.66),
        ]
    }

    var body: some View {
        let c: V4Colores = piel.v4
        VStack(spacing: V4Espacio.s3) {
            VStack(spacing: 0) {
                Text("Visitas a la ficha")
                    .font(V4Rol.cuerpo.font)
                    .foregroundStyle(c.tx2)
                Text(Formato.entero(embudo.visitas))
                    .font(Font.custom(V4Fuente.anchoBold, size: 48, relativeTo: .largeTitle))
                    .monospacedDigit()
                    .foregroundStyle(c.tx)
                    .lineLimit(1)
                    .minimumScaleFactor(0.5)
            }
            .accessibilityElement(children: .combine)
            ForEach(escalones) { (e: Escalon) in
                VStack(spacing: V4Espacio.s2) {
                    if let texto = e.texto {
                        Text(texto)
                            .font(V4Rol.etiqueta.font)
                            .foregroundStyle(c.tx2)
                    }
                    GeometryReader { (geo: GeometryProxy) in
                        let ancho: CGFloat = geo.size.width * CGFloat(V4AdminReportesLogica.anchoDeEscalon(e.valor, base: embudo.apartados))
                        HStack {
                            Text(e.titulo).font(V4Rol.fuerte.font)
                            Spacer(minLength: V4Espacio.s2)
                            Text(Formato.entero(e.valor)).v4(.cifraS)
                        }
                        .foregroundStyle(c.onInk)
                        .lineLimit(1)
                        .padding(.horizontal, V4Espacio.s4)
                        .frame(width: ancho, height: 52)
                        .background(
                            RoundedRectangle(cornerRadius: V4Radio.md, style: .continuous).fill(c.ink.opacity(e.tono))
                        )
                        .frame(maxWidth: .infinity)
                    }
                    .frame(height: 52)
                }
                .accessibilityElement(children: .ignore)
                .accessibilityLabel("\(e.titulo): \(Formato.entero(e.valor))" + (e.texto.map { (t: String) -> String in ", \(t)" } ?? ""))
            }
        }
        .frame(maxWidth: .infinity)
    }
}
