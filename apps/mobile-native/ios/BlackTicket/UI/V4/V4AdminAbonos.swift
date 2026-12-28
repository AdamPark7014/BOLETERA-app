import SwiftUI

// «Abonos y membresías» del lado de quien organiza: los pases de temporada (crear, cambiar, pausar la venta) y los planes de socios. Quien
// administra escribe; la gerencia de recinto lo lee. Gemelo de `AbonosPantalla.kt` de Android.

private struct AbonosLeidos: Equatable {
    let abonos: [OrgAbono]
    /// `nil` = no se pudieron leer: los abonos se siguen viendo.
    let planes: [OrgPlan]?
    let cifras: OrgCifrasDeSocios?
    /// Los eventos que se pueden meter a un abono; `nil` con otra organización elegida o si no llegaron.
    let eventos: [AdminEvento]?
}

private enum AbonosHoja: Identifiable {
    case abono(OrgAbono?)
    case plan
    case socio

    var id: String {
        switch self {
        case .abono(let a): return a?.id ?? "abono-nuevo"
        case .plan: return "plan"
        case .socio: return "socio"
        }
    }
}

@MainActor
struct V4AdminAbonosView: View {
    let servicio: MiOrganizacionServicio
    let rol: String?
    let propia: String?
    let alAtras: () -> Void

    @Environment(\.piel) private var piel
    @State private var org: String
    @State private var version = 0
    @State private var seccion = 0
    @State private var aviso: String? = nil
    @State private var hoja: AbonosHoja? = nil
    @State private var leidos: AbonosLeidos? = nil

    init(servicio: MiOrganizacionServicio, rol: String?, organizacionId: String?, alAtras: @escaping () -> Void) {
        self.servicio = servicio
        self.rol = rol
        self.propia = organizacionId
        self.alAtras = alAtras
        self._org = State(initialValue: organizacionId ?? "")
    }

    private var edita: Bool { MiOrganizacion.puedeEditarAbonos(rol) }

    var body: some View {
        OrgPantalla(
            titulo: "Abonos y membresías", servicio: servicio, propia: propia, eligeOrg: MiOrganizacion.puedeElegirOrganizacion(rol),
            org: $org, version: version, alAtras: alAtras, leer: { (o: String) in try await leer(o) }
        ) { (l: AbonosLeidos, dos: Bool) in
            pagina(l, dos: dos)
        }
        .sheet(item: $hoja) { (h: AbonosHoja) in
            hojaDe(h).pielV2()
        }
        .onChange(of: org) { aviso = nil }
    }

    private func leer(_ o: String) async throws -> AbonosLeidos {
        async let planes: [OrgPlan]? = try? servicio.planes(o)
        async let cifras: OrgCifrasDeSocios? = try? servicio.cifras(o)
        let abonos: [OrgAbono] = try await servicio.abonos(o)
        var eventos: [AdminEvento]? = nil
        if edita && o == propia { eventos = try? await servicio.eventos() }
        let todo = AbonosLeidos(abonos: abonos, planes: await planes, cifras: await cifras, eventos: eventos)
        try Task.checkCancellation()
        leidos = todo
        return todo
    }

    // MARK: La página

    private func pagina(_ l: AbonosLeidos, dos: Bool) -> some View {
        OrgLista(dosColumnas: dos) {
            V4Segmentado(opciones: ["Abonos", "Membresías"], seleccion: $seccion)
            if let aviso { V4AdminNota(texto: aviso, tono: .ok) }
            if seccion == 0 { deAbonos(l.abonos, dos: dos) } else { deMembresias(l, dos: dos) }
        }
        .safeAreaInset(edge: .bottom, spacing: 0) {
            if edita { pie(l) }
        }
        .onChange(of: seccion) { aviso = nil }
    }

    @ViewBuilder private func pie(_ l: AbonosLeidos) -> some View {
        if seccion == 0 {
            OrgPie(titulo: "Crear abono", identificador: "abonos.nuevo") { abrir(.abono(nil)) }
        } else if let planes = l.planes {
            AdminEvPieFijo {
                if planes.contains(where: { (p: OrgPlan) -> Bool in p.disponible }) {
                    V4Boton(titulo: "Dar de alta a un socio", estilo: .secundario) { abrir(.socio) }
                        .frame(maxWidth: Adaptable.anchoPanel)
                        .accessibilityIdentifier("abonos.socio")
                }
                V4Boton(titulo: "Crear plan", glifo: "plus") { abrir(.plan) }
                    .frame(maxWidth: Adaptable.anchoPanel)
                    .accessibilityIdentifier("abonos.plan")
            }
        }
    }

    private func rejilla(_ dos: Bool) -> [GridItem] {
        Array(repeating: GridItem(.flexible(), spacing: V4Espacio.s4, alignment: .top), count: dos ? 2 : 1)
    }

    @ViewBuilder private func deAbonos(_ lista: [OrgAbono], dos: Bool) -> some View {
        if lista.isEmpty {
            V4AdminMensaje(
                glifo: "ticket", titulo: "Todavía no hay abonos", detalle: edita ? "Vende la temporada completa en un solo pase." : nil)
        } else {
            LazyVGrid(columns: rejilla(dos), spacing: V4Espacio.s4) {
                ForEach(lista) { (a: OrgAbono) in
                    Button {
                        Haptica.toque(.light)
                        abrir(.abono(a))
                    } label: {
                        AbonoOrgTarjeta(a: a)
                    }
                    .buttonStyle(V4EstiloPulsado(hundimiento: 0.985))
                    .accessibilityIdentifier("abonos.fila")
                }
            }
        }
    }

    @ViewBuilder private func deMembresias(_ l: AbonosLeidos, dos: Bool) -> some View {
        if let planes = l.planes {
            if let cifras = l.cifras { cifrasDeSocios(cifras, dos: dos) }
            if planes.isEmpty {
                V4AdminMensaje(glifo: "identification-card", titulo: "Todavía no hay planes")
            } else {
                V4AdminTituloSeccion(titulo: "Planes").padding(.top, V4Espacio.s2)
                LazyVGrid(columns: rejilla(dos), spacing: V4Espacio.s4) {
                    ForEach(planes) { (p: OrgPlan) in PlanOrgTarjeta(p: p) }
                }
            }
        } else {
            V4AdminMensaje(
                glifo: "warning", titulo: "No se pudieron abrir las membresías", tono: .malo, accionTitulo: "Reintentar",
                accion: { version += 1 })
        }
    }

    private func cifrasDeSocios(_ m: OrgCifrasDeSocios, dos: Bool) -> some View {
        V4Tarjeta {
            LazyVGrid(
                columns: Array(repeating: GridItem(.flexible(), spacing: V4Espacio.s4, alignment: .topLeading), count: dos ? 4 : 2),
                alignment: .leading, spacing: V4Espacio.s4
            ) {
                cifra("Socios activos", Formato.entero(m.activos))
                cifra("Renovación", OrgPlanes.porcentaje(m.renovacion))
                cifra("Ingresos, 12 meses", Formato.precio(m.ingresos))
                cifra("Al mes", Formato.precio(m.alMes))
            }
        }
    }

    private func cifra(_ nombre: String, _ valor: String) -> some View {
        VStack(alignment: .leading, spacing: V4Espacio.s1) {
            Text(nombre).font(V4Rol.etiqueta.font).foregroundStyle(piel.v4.tx2)
            Text(valor).font(V4Rol.cifraM.font).foregroundStyle(piel.v4.tx).lineLimit(1).minimumScaleFactor(0.7)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
    }

    // MARK: Las hojas

    @ViewBuilder private func hojaDe(_ h: AbonosHoja) -> some View {
        switch h {
        case .abono(let a):
            AbonoOrgHoja(
                abono: a, existentes: leidos?.abonos ?? [], eventos: leidos?.eventos, org: org, edita: edita, servicio: servicio,
                alTerminar: { (t: String) in hecho(t) })
        case .plan:
            PlanOrgHoja(existentes: leidos?.planes ?? [], org: org, servicio: servicio, alTerminar: { (t: String) in hecho(t) })
        case .socio:
            SocioOrgHoja(planes: leidos?.planes ?? [], org: org, servicio: servicio, alTerminar: { (t: String) in hecho(t) })
        }
    }

    private func abrir(_ h: AbonosHoja) {
        aviso = nil
        hoja = h
    }

    private func hecho(_ mensaje: String) {
        aviso = mensaje
        hoja = nil
        version += 1
    }
}

// MARK: Tarjetas

private struct AbonoOrgTarjeta: View {
    @Environment(\.piel) private var piel
    let a: OrgAbono

    private var detalle: String {
        let funciones: String = a.funciones.isEmpty ? "" : " · " + MiOrganizacion.cuantos(a.funciones.count, "función", "funciones")
        return a.temporada + funciones
    }

    var body: some View {
        let c: V4Colores = piel.v4
        V4Tarjeta {
            VStack(alignment: .leading, spacing: V4Espacio.s3) {
                HStack(alignment: .top, spacing: V4Espacio.s3) {
                    VStack(alignment: .leading, spacing: V4Espacio.s1) {
                        Text(a.nombre).font(V4Rol.fuerte.font).foregroundStyle(c.tx)
                        Text(detalle).font(V4Rol.etiqueta.font).foregroundStyle(c.tx2)
                    }
                    .multilineTextAlignment(.leading)
                    .fixedSize(horizontal: false, vertical: true)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    V4Chip(texto: a.estado, tono: a.enVenta ? .ok : .neutro)
                }
                Text(Formato.precio(a.precio)).font(V4Rol.cifraM.font).foregroundStyle(c.tx).lineLimit(1)
                if a.cupo > 0 {
                    V4AdminBarraAvance(avance: a.avance, color: V4Degradado.acento("abonos", oscuro: c.oscuro))
                    Text("\(Formato.entero(a.vendidos)) de \(Formato.entero(a.cupo)) vendidos").font(V4Rol.etiqueta.font).foregroundStyle(c.tx2)
                }
            }
        }
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
    }
}

private struct PlanOrgTarjeta: View {
    @Environment(\.piel) private var piel
    let p: OrgPlan

    var body: some View {
        let c: V4Colores = piel.v4
        V4Tarjeta {
            VStack(alignment: .leading, spacing: V4Espacio.s2) {
                HStack(alignment: .top, spacing: V4Espacio.s3) {
                    Text(p.nombre).font(V4Rol.fuerte.font).foregroundStyle(c.tx).frame(maxWidth: .infinity, alignment: .leading)
                    V4Chip(texto: p.estado, tono: p.disponible ? .ok : .neutro)
                }
                Text("\(Formato.precio(p.precio)) · \(p.cadaCuanto)").font(V4Rol.cifraS.font).foregroundStyle(c.tx)
                Text(p.gente).font(V4Rol.etiqueta.font).foregroundStyle(c.tx2)
            }
            .fixedSize(horizontal: false, vertical: true)
        }
        .accessibilityElement(children: .combine)
    }
}

// MARK: Un abono

@MainActor
private struct AbonoOrgHoja: View {
    let abono: OrgAbono?
    let existentes: [OrgAbono]
    let eventos: [AdminEvento]?
    let org: String
    let edita: Bool
    let servicio: MiOrganizacionServicio
    let alTerminar: (String) -> Void

    @Environment(\.piel) private var piel
    @State private var accion: AdminEvEditarAccion = AdminEvEditarAccion(decir: AdminErrores.mensaje)
    @State private var editando: Bool
    @State private var f: OrgAbonoEscrito
    @State private var intento = false
    @State private var pregunta: String? = nil

    init(
        abono: OrgAbono?, existentes: [OrgAbono], eventos: [AdminEvento]?, org: String, edita: Bool, servicio: MiOrganizacionServicio,
        alTerminar: @escaping (String) -> Void
    ) {
        self.abono = abono
        self.existentes = existentes
        self.eventos = eventos
        self.org = org
        self.edita = edita
        self.servicio = servicio
        self.alTerminar = alTerminar
        self._editando = State(initialValue: abono == nil)
        self._f = State(initialValue: OrgAbonoEscrito(abono))
    }

    private var titulo: String {
        guard let abono else { return "Nuevo abono" }
        return editando ? "Editar abono" : abono.nombre
    }

    var body: some View {
        AdminHojaMarco(titulo: titulo, subtitulo: editando ? nil : abono?.temporada) {
            if editando { campos } else if let abono { ficha(abono) }
        }
        .scrollDismissesKeyboard(.interactively)
        .safeAreaInset(edge: .bottom, spacing: 0) {
            if edita { pie }
        }
        .interactiveDismissDisabled(accion.trabajando || (editando && f != OrgAbonoEscrito(abono)))
        .onChange(of: f) { accion.limpiar() }
        .confirmationDialog(
            "¿Guardar el cambio?", isPresented: Binding<Bool>(get: { pregunta != nil }, set: { (si: Bool) in if !si { pregunta = nil } }),
            titleVisibility: .visible
        ) {
            Button("Guardar") { guardar() }
            Button("Cancelar", role: .cancel) {}
        } message: {
            Text(pregunta ?? "")
        }
    }

    private var pie: some View {
        AdminEvPieFijo {
            if let mensaje = accion.error { AdminV2Aviso(texto: mensaje, tipo: .error) }
            if editando {
                V4Boton(titulo: abono == nil ? "Crear abono" : "Guardar cambios", cargando: accion.trabajando) { intentar() }
                    .disabled(accion.trabajando)
            } else if let abono {
                V4Boton(titulo: "Editar abono", glifo: "pencil-simple", estilo: .principal) { editando = true }
                    .disabled(accion.trabajando)
                V4Boton(titulo: abono.activo ? "Pausar la venta" : "Reanudar la venta", estilo: .secundario, cargando: accion.trabajando) {
                    alternar(abono)
                }
                .disabled(accion.trabajando)
            }
        }
    }

    // MARK: Ver

    @ViewBuilder private func ficha(_ a: OrgAbono) -> some View {
        V4Chip(texto: a.estado, tono: a.enVenta ? .ok : .neutro)
        V4Tarjeta {
            VStack(spacing: V4Espacio.s3) {
                OrgDato("Precio", Formato.precio(a.precio))
                OrgDato("Vendidos", "\(Formato.entero(a.vendidos)) de \(Formato.entero(a.cupo))")
                if let e = a.empieza { OrgDato("Empieza", Formato.fechaHora(e)) }
                if let t = a.termina { OrgDato("Termina", Formato.fechaHora(t)) }
            }
        }
        if !a.descripcion.isEmpty { Text(a.descripcion).font(V4Rol.cuerpo.font).foregroundStyle(piel.v4.tx) }
        V4AdminTituloSeccion(titulo: "Funciones", conteo: String(a.funciones.count))
        if a.funciones.isEmpty {
            V4AdminNota(texto: "Sin funciones, este abono todavía no da entrada a nada.", tono: .aviso)
        } else {
            V4Tarjeta {
                VStack(spacing: V4Espacio.s3) {
                    ForEach(a.funciones) { (x: OrgFuncion) in
                        OrgDato(x.titulo.isEmpty ? "Evento" : x.titulo, x.empieza.map { (s: String) -> String in Formato.fechaHora(s) } ?? "")
                    }
                }
            }
        }
    }

    // MARK: Escribir

    private var faltas: [String: String] { intento ? OrgAbonos.faltas(f, existentes: existentes, editando: abono) : [:] }

    @ViewBuilder private var campos: some View {
        let e: [String: String] = faltas
        CampoBT(titulo: "Nombre", texto: $f.nombre, error: e["nombre"]).accessibilityIdentifier("abonos.nombre")
        CampoBT(titulo: "Temporada", texto: $f.temporada, marcador: "2027", error: e["temporada"])
        CampoBT(
            titulo: "Precio", texto: $f.precio, teclado: .decimalPad, error: e["precio"], prefijo: "$", formato: MiOrganizacion.soloPrecio)
        CampoBT(
            titulo: "Cuántos se venden", texto: $f.cupo, teclado: .numberPad, error: e["cupo"],
            formato: { (t: String) -> String in Facturacion.soloDigitos(t, 7) })
        AdminEvCampoFecha(titulo: "Empieza", texto: $f.empieza, error: e["empieza"])
        AdminEvCampoFecha(titulo: "Termina", texto: $f.termina, error: e["termina"])
        AdminEvTextoLargo(
            titulo: "Descripción (opcional)", texto: $f.descripcion, error: e["descripcion"], lineasMinimas: 3, lineasMaximas: 6,
            maximoDeLetras: 1000)
        funciones
    }

    @ViewBuilder private var funciones: some View {
        if let eventos {
            let opciones: [OrgFuncion] = OrgAbonos.opciones(eventos, abono, ahora: Date())
            V4AdminTituloSeccion(titulo: "Funciones", conteo: String(f.eventos.count))
            if opciones.isEmpty {
                Text("No hay eventos próximos para agregar.").font(V4Rol.cuerpo.font).foregroundStyle(piel.v4.tx2)
            }
            VStack(alignment: .leading, spacing: 0) {
                ForEach(opciones) { (x: OrgFuncion) in
                    CasillaBT(marcada: marcada(x.id), texto: AttributedString(renglon(x)), alineadaAlBorde: true)
                }
            }
        } else {
            Text("Las funciones se eligen desde la organización dueña del abono.").font(V4Rol.etiqueta.font).foregroundStyle(piel.v4.tx2)
        }
    }

    private func renglon(_ x: OrgFuncion) -> String {
        let titulo: String = x.titulo.isEmpty ? "Evento" : x.titulo
        guard let e = x.empieza else { return titulo }
        return "\(titulo) · \(Formato.diaMes(e))"
    }

    private func marcada(_ id: String) -> Binding<Bool> {
        Binding<Bool>(
            get: { f.eventos.contains(id) },
            set: { (si: Bool) in
                f.eventos.remove(id)
                if si { f.eventos.insert(id) }
            })
    }

    private func intentar() {
        intento = true
        if !OrgAbonos.faltas(f, existentes: existentes, editando: abono).isEmpty { return }
        guard let abono else {
            guardar()
            return
        }
        guard let cuerpo = OrgAbonos.cuerpoEditado(abono, f) else {
            editando = false
            return
        }
        if let aviso = OrgAbonos.aviso(abono, cuerpo) { pregunta = aviso } else { guardar() }
    }

    private func guardar() {
        let escrito: OrgAbonoEscrito = f
        let original: OrgAbono? = abono
        Task {
            let bien: Bool = await accion.correr {
                if let original {
                    if let cuerpo = OrgAbonos.cuerpoEditado(original, escrito) { try await servicio.editarAbono(org, original.id, cuerpo) }
                } else {
                    try await servicio.crearAbono(org, escrito)
                }
            }
            if bien { alTerminar(original == nil ? "Abono creado." : "Abono guardado.") }
        }
    }

    private func alternar(_ a: OrgAbono) {
        Task {
            if await accion.correr({ try await servicio.editarAbono(org, a.id, ["active": !a.activo]) }) {
                alTerminar(a.activo ? "Venta pausada." : "Venta reanudada.")
            }
        }
    }
}

// MARK: Un plan nuevo

@MainActor
private struct PlanOrgHoja: View {
    let existentes: [OrgPlan]
    let org: String
    let servicio: MiOrganizacionServicio
    let alTerminar: (String) -> Void

    @Environment(\.piel) private var piel
    @State private var accion: AdminEvEditarAccion = AdminEvEditarAccion(decir: AdminErrores.mensaje)
    @State private var f = OrgPlanEscrito()
    @State private var intento = false

    private var periodo: Binding<Int> {
        Binding<Int>(
            get: { OrgPeriodo.allCases.firstIndex(of: f.periodo) ?? 0 },
            set: { (i: Int) in if OrgPeriodo.allCases.indices.contains(i) { f.periodo = OrgPeriodo.allCases[i] } })
    }

    var body: some View {
        AdminHojaMarco(titulo: "Nuevo plan") { campos }
            .scrollDismissesKeyboard(.interactively)
            .safeAreaInset(edge: .bottom, spacing: 0) {
                AdminEvPieFijo {
                    if let mensaje = accion.error { AdminV2Aviso(texto: mensaje, tipo: .error) }
                    V4Boton(titulo: "Crear plan", cargando: accion.trabajando) { crear() }
                        .disabled(accion.trabajando)
                }
            }
            .interactiveDismissDisabled(accion.trabajando || f != OrgPlanEscrito())
            .onChange(of: f) { accion.limpiar() }
    }

    @ViewBuilder private var campos: some View {
        let e: [String: String] = intento ? OrgPlanes.faltas(f, existentes: existentes) : [:]
        CampoBT(titulo: "Nombre", texto: $f.nombre, error: e["nombre"])
        CampoBT(
            titulo: "Precio", texto: $f.precio, teclado: .decimalPad, error: e["precio"], prefijo: "$", formato: MiOrganizacion.soloPrecio)
        VStack(alignment: .leading, spacing: V4Espacio.s2) {
            Text("Cada cuánto se paga").font(V4Rol.etiqueta.font).foregroundStyle(piel.v4.tx2)
            V4Segmentado(opciones: OrgPeriodo.allCases.map { (p: OrgPeriodo) -> String in p.etiqueta }, seleccion: periodo)
        }
        CampoBT(titulo: "Nivel (opcional)", texto: $f.nivel, marcador: "Oro", error: e["nivel"])
        CampoBT(
            titulo: "Cupo de socios (opcional)", texto: $f.cupo, marcador: "Sin tope", teclado: .numberPad, error: e["cupo"],
            formato: { (t: String) -> String in Facturacion.soloDigitos(t, 7) })
        AdminEvTextoLargo(
            titulo: "Descripción (opcional)", texto: $f.descripcion, error: e["descripcion"], lineasMinimas: 3, lineasMaximas: 6,
            maximoDeLetras: 1000)
    }

    private func crear() {
        intento = true
        if !OrgPlanes.faltas(f, existentes: existentes).isEmpty { return }
        let escrito: OrgPlanEscrito = f
        Task {
            if await accion.correr({ try await servicio.crearPlan(org, escrito) }) { alTerminar("Plan creado.") }
        }
    }
}

// MARK: Un socio

@MainActor
private struct SocioOrgHoja: View {
    let planes: [OrgPlan]
    let org: String
    let servicio: MiOrganizacionServicio
    let alTerminar: (String) -> Void

    @Environment(\.piel) private var piel
    @State private var accion: AdminEvEditarAccion = AdminEvEditarAccion(decir: AdminErrores.mensaje)
    @State private var plan: OrgPlan? = nil
    @State private var correo = ""
    @State private var intento = false
    @State private var pregunta = false

    private var disponibles: [OrgPlan] { planes.filter { (p: OrgPlan) -> Bool in p.disponible } }

    var body: some View {
        AdminHojaMarco(titulo: "Nuevo socio", subtitulo: "Ya debe tener cuenta en Black Ticket") {
            OrgCampoLiteral(
                titulo: "Correo de su cuenta", texto: $correo, teclado: .emailAddress,
                error: intento && !MiOrganizacion.correoValido(correo) ? "Escribe un correo válido." : nil)
            VStack(alignment: .leading, spacing: V4Espacio.s2) {
                Text("Plan").font(V4Rol.etiqueta.font).foregroundStyle(piel.v4.tx2)
                V4AdminGrupo {
                    ForEach(disponibles) { (p: OrgPlan) in
                        if p.id != disponibles.first?.id { V4AdminFilete(sangria: V4Espacio.s4) }
                        opcion(p)
                    }
                }
                if intento && plan == nil { Text("Elige un plan.").font(V4Rol.etiqueta.font).foregroundStyle(piel.v4.bad) }
            }
        }
        .scrollDismissesKeyboard(.interactively)
        .safeAreaInset(edge: .bottom, spacing: 0) {
            AdminEvPieFijo {
                if let mensaje = accion.error { AdminV2Aviso(texto: mensaje, tipo: .error) }
                V4Boton(titulo: "Dar de alta", cargando: accion.trabajando) {
                    intento = true
                    if plan != nil && MiOrganizacion.correoValido(correo) { pregunta = true }
                }
                .disabled(accion.trabajando)
            }
        }
        .interactiveDismissDisabled(accion.trabajando || !correo.isEmpty)
        .onChange(of: correo) { accion.limpiar() }
        .onAppear { if plan == nil && disponibles.count == 1 { plan = disponibles.first } }
        .confirmationDialog("¿Dar de alta a \(MiOrganizacion.limpio(correo))?", isPresented: $pregunta, titleVisibility: .visible) {
            Button("Dar de alta") { alta() }
            Button("Cancelar", role: .cancel) {}
        } message: {
            Text(plan.map { (p: OrgPlan) -> String in OrgPlanes.avisoDeAlta(p) + " No se puede deshacer desde la app." } ?? "")
        }
    }

    private func opcion(_ p: OrgPlan) -> some View {
        let c: V4Colores = piel.v4
        let elegido: Bool = plan?.id == p.id
        return Button {
            Haptica.toque(.light)
            plan = p
            accion.limpiar()
        } label: {
            HStack(spacing: V4Espacio.s3) {
                VStack(alignment: .leading, spacing: V4Espacio.s1) {
                    Text(p.nombre).font(V4Rol.fuerte.font).foregroundStyle(c.tx)
                    Text("\(Formato.precio(p.precio)) · \(p.cadaCuanto)").font(V4Rol.etiqueta.font).foregroundStyle(c.tx2)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                if elegido { V4Glifo("check-circle", .relleno, tam: 24).foregroundStyle(c.goldText) }
            }
            .padding(.horizontal, V4Espacio.s4)
            .frame(minHeight: 64)
            .contentShape(Rectangle())
        }
        .buttonStyle(V4EstiloPulsado(hundimiento: 0.985))
        .accessibilityAddTraits(elegido ? .isSelected : [])
    }

    private func alta() {
        guard let plan else { return }
        let suyo: String = correo
        Task {
            if await accion.correr({ try await servicio.altaDeSocio(org, plan: plan.id, correo: suyo) }) { alTerminar("Socio dado de alta.") }
        }
    }
}
