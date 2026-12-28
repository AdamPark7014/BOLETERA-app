import SwiftUI

// «Comisiones e IVA»: cuánto paga el comprador y cuánto recibe el promotor (simulador con el mismo cálculo del pago), cada concepto de
// cobro y las tasas de la organización. Gemelo de `V4AdminCobros.kt` de Android; las reglas viven en `Data/Cobros.swift`.

private enum CobrosHoja: Identifiable {
    case concepto(ConceptoDeCobro)
    case tasas

    var id: String {
        switch self {
        case .concepto(let c): return c.clave
        case .tasas: return "tasas"
        }
    }
}

@MainActor
struct V4AdminCobrosView: View {
    let servicio: CobrosServicio
    let rol: String?
    let organizacionId: String?
    let alAtras: () -> Void

    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    @State private var leidos: ConceptosLeidos? = nil
    @State private var tasas: TasasLeidas? = nil
    @State private var error: String? = nil
    @State private var sinSenal = false
    @State private var aviso: String? = nil
    @State private var hoja: CobrosHoja? = nil
    /// Cada guardado vuelve a pedir la simulación con las reglas nuevas.
    @State private var version = 0

    /// Finanzas consulta: ni conceptos ni tasas se abren.
    private var cambia: Bool { Cobros.puedeCambiar(rol) }
    private var cambiaComisiones: Bool { Cobros.puedeCambiarComisiones(rol) }

    var body: some View {
        let c: V4Colores = piel.v4
        GeometryReader { (g: GeometryProxy) in
            let dosColumnas: Bool = g.size.width >= Adaptable.corteExpandida && !Adaptable.esLetraGrande(tamanoLetra)
            VStack(spacing: 0) {
                V4AdminBarraEdicion(titulo: "Comisiones e IVA", dosColumnas: dosColumnas, alAtras: alAtras)
                contenido(dosColumnas: dosColumnas)
            }
        }
        .v4Fondo()
        .task { await cargar() }
        .sheet(item: $hoja) { (h: CobrosHoja) in
            hojaDe(h).pielV2()
        }
    }

    @ViewBuilder private func contenido(dosColumnas: Bool) -> some View {
        if let leidos, let tasas {
            lista(leidos, tasas, dosColumnas: dosColumnas)
        } else if let error {
            V4AdminMensaje(
                glifo: sinSenal ? "wifi-slash" : "warning", titulo: sinSenal ? "Sin señal" : "No se pudieron abrir las comisiones",
                detalle: error, tono: sinSenal ? .aviso : .malo, accionTitulo: "Reintentar",
                accion: { Task { await cargar() } })
                .frame(maxWidth: .infinity, maxHeight: .infinity)
        } else {
            ScrollView {
                VStack(spacing: V4Espacio.s4) {
                    V4EsqueletoTarjeta(alto: 260)
                    V4EsqueletoTarjeta(alto: 220)
                }
                .frame(maxWidth: Adaptable.anchoPanel)
                .frame(maxWidth: .infinity)
                .padding(.horizontal, V4Espacio.margen)
                .padding(.top, V4Espacio.s2)
            }
            .accessibilityLabel("Abriendo las comisiones")
        }
    }

    private func lista(_ leidos: ConceptosLeidos, _ tasas: TasasLeidas, dosColumnas: Bool) -> some View {
        ScrollView {
            VStack(alignment: .leading, spacing: V4Espacio.s4) {
                if let error {
                    V4AdminAvisoActualizar(texto: error) { Task { await cargar() } }
                }
                if let aviso {
                    V4AdminNota(texto: aviso, tono: .ok)
                }
                if dosColumnas {
                    HStack(alignment: .top, spacing: V4Espacio.s6) {
                        CobrosSimulador(servicio: servicio, version: version)
                            .v4ColumnaQueSigue()
                        VStack(alignment: .leading, spacing: V4Espacio.s6) { secciones(leidos, tasas) }
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    .fixedSize(horizontal: false, vertical: true)
                } else {
                    CobrosSimulador(servicio: servicio, version: version)
                    VStack(alignment: .leading, spacing: V4Espacio.s6) { secciones(leidos, tasas) }
                        .padding(.top, V4Espacio.s3)
                }
            }
            .frame(maxWidth: dosColumnas ? 1080 : Adaptable.anchoPanel, alignment: .leading)
            .frame(maxWidth: .infinity)
            .padding(.horizontal, V4Espacio.margen)
            .padding(.top, V4Espacio.s2)
            .padding(.bottom, V4Espacio.s6)
        }
        .scrollDismissesKeyboard(.interactively)
        .refreshable { await cargar() }
    }

    @ViewBuilder private func secciones(_ leidos: ConceptosLeidos, _ tasas: TasasLeidas) -> some View {
        ForEach(Cobros.grupos) { (grupo: GrupoDeCobros) in
            let filas: [ConceptoDeCobro] = grupo.claves.compactMap { (clave: String) -> ConceptoDeCobro? in
                leidos.conceptos.first { (c: ConceptoDeCobro) -> Bool in c.clave == clave }
            }
            if !filas.isEmpty {
                VStack(alignment: .leading, spacing: V4Espacio.s3) {
                    V4AdminTituloSeccion(titulo: grupo.titulo)
                    V4AdminGrupo {
                        ForEach(filas) { (c: ConceptoDeCobro) in
                            if c.clave != filas.first?.clave { V4AdminFilete(sangria: V4Espacio.s4) }
                            fila(c, leidos.reglas)
                        }
                    }
                }
            }
        }
        seccionDeTasas(tasas)
    }

    private func fila(_ c: ConceptoDeCobro, _ reglas: [ReglaGuardada]) -> some View {
        let detalle: String? = c.soloPorEvento ? nil : ([c.quienPaga] + Cobros.excepciones(c, reglas)).joined(separator: "\n")
        return CobrosFila(
            titulo: c.nombre, detalle: detalle, valor: c.soloPorEvento ? "Por evento" : Cobros.valor(c.vigente),
            apagado: c.soloPorEvento || (c.vigente?.sinCargo ?? true),
            accion: c.soloPorEvento || !cambia ? nil : {
                aviso = nil
                hoja = .concepto(c)
            })
            .accessibilityIdentifier("cobros.concepto")
    }

    private func seccionDeTasas(_ t: TasasLeidas) -> some View {
        VStack(alignment: .leading, spacing: V4Espacio.s3) {
            V4AdminTituloSeccion(titulo: "Tasas")
            V4AdminGrupo {
                CobrosFila(titulo: "IVA de los cargos", valor: Cobros.porcentaje(t.iva))
                if let comision = t.comision {
                    V4AdminFilete(sangria: V4Espacio.s4)
                    CobrosFila(titulo: "Comisión de la organización", detalle: "Se descuenta al liquidar", valor: Cobros.porcentaje(comision))
                }
                if let permite = t.permiteReventa {
                    V4AdminFilete(sangria: V4Espacio.s4)
                    CobrosFila(titulo: "Reventa", valor: permite ? "Permitida" : "Apagada", apagado: !permite)
                }
                if let reventa = t.comisionDeReventa {
                    V4AdminFilete(sangria: V4Espacio.s4)
                    CobrosFila(titulo: "Comisión de reventa", valor: Cobros.porcentaje(reventa))
                }
            }
            if cambia {
                V4Boton(titulo: "Cambiar tasas", estilo: .secundario) {
                    aviso = nil
                    hoja = .tasas
                }
                .accessibilityIdentifier("cobros.tasas")
            }
            if cambia && !cambiaComisiones && t.comision != nil {
                Text("Las comisiones las fija Black Ticket.")
                    .font(V4Rol.meta.font)
                    .foregroundStyle(piel.v4.tx3)
            }
        }
    }

    @ViewBuilder private func hojaDe(_ h: CobrosHoja) -> some View {
        switch h {
        case .concepto(let c):
            CobrosConceptoHoja(
                concepto: c, reglas: leidos?.reglas ?? [], esPlataforma: cambiaComisiones, servicio: servicio,
                alTerminar: { (texto: String) in hecho(texto) })
        case .tasas:
            if let tasas {
                CobrosTasasHoja(
                    tasas: tasas, organizacionId: organizacionId, cambiaComisiones: cambiaComisiones, servicio: servicio,
                    alTerminar: { (texto: String) in hecho(texto) })
            }
        }
    }

    private func hecho(_ texto: String) {
        aviso = texto
        hoja = nil
        version += 1
        Task { await cargar() }
    }

    private func cargar() async {
        do {
            async let conceptos: ConceptosLeidos = servicio.conceptos()
            async let nuevas: TasasLeidas = servicio.tasas(organizacionId: organizacionId)
            let listo: (ConceptosLeidos, TasasLeidas) = try await (conceptos, nuevas)
            leidos = listo.0
            tasas = listo.1
            error = nil
        } catch {
            if esCancelacion(error) { return }
            sinSenal = (error as? ApiError)?.esSinSenal ?? false
            self.error = AdminEvErrores.mensaje(error)
        }
    }
}

// MARK: Filas

/// El nombre a la izquierda y su cifra a la derecha. Con letra grande la cifra baja: ninguna de las dos se corta.
private struct CobrosFila: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    let titulo: String
    var detalle: String? = nil
    let valor: String
    var apagado = false
    var accion: (() -> Void)? = nil

    var body: some View {
        if let accion {
            Button {
                Haptica.toque(.light)
                accion()
            } label: {
                contenido
            }
            .buttonStyle(V4EstiloPulsado(hundimiento: 0.985))
            .accessibilityHint("Cambiar")
        } else {
            contenido.accessibilityElement(children: .combine)
        }
    }

    private var contenido: some View {
        let c: V4Colores = piel.v4
        // «10 % · mín $15 · máx $250»: la cifra se queda a la derecha y los topes pasan al detalle.
        let piezas: [String] = valor.components(separatedBy: " · ")
        let topes: String = piezas.dropFirst().joined(separator: " · ")
        let abajo: String = [detalle ?? "", topes.prefix(1).uppercased() + String(topes.dropFirst())]
            .filter { (s: String) -> Bool in !s.isEmpty }.joined(separator: "\n")
            .replacingOccurrences(of: "ín $", with: "ín\u{00A0}$").replacingOccurrences(of: "áx $", with: "áx\u{00A0}$").sinPuntoAlInicio
        let apilada: Bool = Adaptable.esLetraGrande(tamanoLetra)
        return HStack(spacing: V4Espacio.s3) {
            VStack(alignment: .leading, spacing: 2) {
                Text(titulo).font(V4Rol.fuerte.font).foregroundStyle(c.tx)
                if !abajo.isEmpty { Text(abajo).font(V4Rol.meta.font).foregroundStyle(c.tx2) }
                if apilada { cifra(piezas[0], c) }
            }
            .multilineTextAlignment(.leading)
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity, alignment: .leading)
            if !apilada { cifra(piezas[0], c).multilineTextAlignment(.trailing).frame(maxWidth: 150, alignment: .trailing) }
            if accion != nil {
                V4Glifo("caret-right", .regular, tam: 18).foregroundStyle(c.tx3)
            }
        }
        .padding(.horizontal, V4Espacio.s4)
        .padding(.vertical, V4Espacio.s3)
        .frame(minHeight: 64)
        // En dos columnas el renglón de tres líneas se quedaba en 64 pt y pisaba la orilla de su tarjeta.
        .fixedSize(horizontal: false, vertical: true)
        .contentShape(Rectangle())
    }

    private func cifra(_ texto: String, _ c: V4Colores) -> some View {
        Text(texto)
            .font(apagado ? V4Rol.etiqueta.font : V4Rol.cifraS.font)
            .foregroundStyle(apagado ? c.tx3 : c.tx)
    }
}

private struct CobrosRenglon: View {
    @Environment(\.piel) private var piel
    let nombre: String
    let valor: Double

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: V4Espacio.s3) {
            Text(nombre)
                .foregroundStyle(piel.v4.tx2)
                .frame(maxWidth: .infinity, alignment: .leading)
            Text(Formato.precio(valor))
                .monospacedDigit()
                .foregroundStyle(piel.v4.tx)
        }
        .font(V4Rol.etiqueta.font)
        .accessibilityElement(children: .combine)
    }
}

// MARK: Simulador

@MainActor
private struct CobrosSimulador: View {
    @Environment(\.piel) private var piel
    let servicio: CobrosServicio
    let version: Int

    private struct Pedido: Equatable {
        let precio: String
        let canal: Int
        let pago: Int
        let version: Int
    }

    @State private var precio = "500"
    @State private var canal = 0
    @State private var pago = 0
    @State private var resultado: SimulacionDeCobro? = nil
    @State private var error: String? = nil

    var body: some View {
        let c: V4Colores = piel.v4
        V4Tarjeta(relleno: V4Espacio.s5) {
            VStack(alignment: .leading, spacing: V4Espacio.s3) {
                V4AdminTituloSeccion(titulo: "Simulador", detalle: "1 boleto")
                CampoBT(
                    titulo: "Precio del boleto", texto: $precio, teclado: .decimalPad, prefijo: "$",
                    formato: { (t: String) -> String in Cobros.soloNumero(t) })
                V4Segmentado(opciones: Cobros.canales.map(\.nombre), seleccion: $canal)
                V4Segmentado(opciones: Cobros.pagos.map(\.nombre), seleccion: $pago)
                if let error {
                    Text(error).font(V4Rol.etiqueta.font).foregroundStyle(c.bad)
                }
                if let r = resultado {
                    desglose(r, c)
                } else if error == nil {
                    V4EsqueletoTarjeta(alto: 96)
                }
            }
        }
        .task(id: Pedido(precio: precio, canal: canal, pago: pago, version: version)) { await simular() }
    }

    private func desglose(_ r: SimulacionDeCobro, _ c: V4Colores) -> some View {
        VStack(alignment: .leading, spacing: V4Espacio.s3) {
            ForEach(Array(r.delComprador.enumerated()), id: \.offset) { (item: (offset: Int, element: LineaDeCobro)) in
                CobrosRenglon(nombre: item.element.nombre, valor: item.element.monto)
            }
            if r.iva > 0 { CobrosRenglon(nombre: "IVA", valor: r.iva) }
            Rectangle().fill(c.line).frame(height: 1)
            HStack(alignment: .firstTextBaseline, spacing: V4Espacio.s3) {
                Text("Paga el comprador")
                    .font(V4Rol.fuerte.font)
                    .foregroundStyle(c.tx)
                    .frame(maxWidth: .infinity, alignment: .leading)
                Text(Formato.precio(r.total))
                    .v4(.cifraM)
                    .foregroundStyle(c.goldText)
            }
            .accessibilityElement(children: .combine)
            CobrosRenglon(nombre: "Recibe el promotor", valor: r.recibeElPromotor)
            if r.absorbeElPromotor > 0 { CobrosRenglon(nombre: "Absorbe el promotor", valor: r.absorbeElPromotor) }
        }
    }

    private func simular() async {
        // Espera a que deje de teclear: cada letra no es una llamada.
        try? await Task.sleep(nanoseconds: 300_000_000)
        if Task.isCancelled { return }
        do {
            resultado = try await servicio.simular(
                Cobros.cuerpoDeSimulacion(
                    precio: Double(precio) ?? 0, canal: Cobros.canales[canal].clave, pago: Cobros.pagos[pago].clave, borrador: nil))
            error = nil
        } catch {
            if esCancelacion(error) { return }
            self.error = AdminEvErrores.mensaje(error)
        }
    }
}

// MARK: Tasas

@MainActor
private struct CobrosTasasHoja: View {
    let organizacionId: String?
    let cambiaComisiones: Bool
    let servicio: CobrosServicio
    let alTerminar: (String) -> Void

    @Environment(\.dismiss) private var cerrar
    @State private var accion: AdminEvEditarAccion = AdminEvEditarAccion()
    /// Si una de las dos partes ya se guardó y la otra no, el siguiente intento solo manda la que falta.
    @State private var guardadas: TasasLeidas
    @State private var e: TasasEscritas
    @State private var intento = false

    init(
        tasas: TasasLeidas, organizacionId: String?, cambiaComisiones: Bool, servicio: CobrosServicio, alTerminar: @escaping (String) -> Void
    ) {
        self.organizacionId = organizacionId
        self.cambiaComisiones = cambiaComisiones
        self.servicio = servicio
        self.alTerminar = alTerminar
        self._guardadas = State(initialValue: tasas)
        self._e = State(initialValue: TasasEscritas(tasas))
    }

    private var conOrganizacion: Bool { organizacionId != nil && guardadas.comision != nil }
    private var faltas: [String: String] { intento ? Cobros.faltas(e) : [:] }

    var body: some View {
        AdminHojaMarco(titulo: "Tasas") {
            CobrosCampo(titulo: "IVA de los cargos (%)", texto: $e.iva, error: faltas["iva"])
            if conOrganizacion {
                if cambiaComisiones {
                    CobrosCampo(titulo: "Comisión de la organización (%)", texto: $e.comision, error: faltas["comision"])
                    CobrosCampo(titulo: "Comisión de reventa (%)", texto: $e.comisionDeReventa, error: faltas["reventa"])
                }
                AdminEvFilaConInterruptor(titulo: "Permitir reventa", valor: $e.permiteReventa, habilitado: !accion.trabajando)
            }
        }
        .scrollDismissesKeyboard(.interactively)
        .safeAreaInset(edge: .bottom, spacing: 0) {
            AdminEvPieFijo {
                if let mensaje = accion.error { AdminV2Aviso(texto: mensaje, tipo: .error) }
                BotonBT(titulo: "Guardar cambios", cargando: accion.trabajando) { guardar() }
            }
        }
        .interactiveDismissDisabled(accion.trabajando || e != TasasEscritas(guardadas))
    }

    private func guardar() {
        intento = true
        if !Cobros.faltas(e).isEmpty { return }
        let iva: [String: Any]? = Cobros.cuerpoDeIva(guardadas, e)
        let comisiones: [String: Any]? = conOrganizacion ? Cobros.cuerpoDeComisiones(guardadas, e, cambiaComisiones: cambiaComisiones) : nil
        if iva == nil && comisiones == nil {
            cerrar()
            return
        }
        Task {
            let bien: Bool = await accion.correr {
                if let iva {
                    try await servicio.guardarIva(iva)
                    guardadas.iva = AdminEvJSON.numero(iva, "taxRate") ?? guardadas.iva
                }
                if let comisiones, let id = organizacionId { try await servicio.guardarComisiones(organizacionId: id, comisiones) }
            }
            if bien { alTerminar("Tasas guardadas.") }
        }
    }
}

// MARK: Un concepto

private struct CobrosCampo: View {
    let titulo: String
    @Binding var texto: String
    var marcador = ""
    var error: String? = nil

    var body: some View {
        CampoBT(
            titulo: titulo, texto: $texto, marcador: marcador, teclado: .decimalPad, error: error,
            formato: { (t: String) -> String in Cobros.soloNumero(t) })
    }
}

@MainActor
private struct CobrosConceptoHoja: View {
    let concepto: ConceptoDeCobro
    let reglas: [ReglaGuardada]
    let esPlataforma: Bool
    let servicio: CobrosServicio
    let alTerminar: (String) -> Void

    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar
    @State private var accion: AdminEvEditarAccion = AdminEvEditarAccion()
    @State private var b: BorradorDeCobro
    @State private var intento = false
    @State private var preguntaHeredar = false
    @State private var totales: [Double]? = nil

    private static let precios: [Double] = [150, 500, 1500]

    init(
        concepto: ConceptoDeCobro, reglas: [ReglaGuardada], esPlataforma: Bool, servicio: CobrosServicio, alTerminar: @escaping (String) -> Void
    ) {
        self.concepto = concepto
        self.reglas = reglas
        self.esPlataforma = esPlataforma
        self.servicio = servicio
        self.alTerminar = alTerminar
        self._b = State(initialValue: BorradorDeCobro(concepto.vigente))
    }

    private var conCambios: Bool { b != BorradorDeCobro(concepto.vigente) }
    private var faltas: [String: String] { intento ? Cobros.faltas(b) : [:] }
    private var existente: ReglaGuardada? { Cobros.reglaQueSeCambia(concepto.clave, b, reglas) }

    var body: some View {
        AdminHojaMarco(titulo: concepto.nombre, subtitulo: "Hoy: " + Cobros.valor(concepto.vigente)) {
            alcance
            montos
            CobrosCampo(titulo: "IVA del cargo (%)", texto: $b.iva, error: faltas["iva"])
            interruptores
            muestra
        }
        .scrollDismissesKeyboard(.interactively)
        .safeAreaInset(edge: .bottom, spacing: 0) { pie }
        .interactiveDismissDisabled(accion.trabajando || conCambios)
        .onChange(of: b) { accion.limpiar() }
        .task(id: b) { await calcular() }
        .confirmationDialog("¿Volver al valor heredado?", isPresented: $preguntaHeredar, titleVisibility: .visible) {
            Button("Volver") { heredar() }
            Button("Cancelar", role: .cancel) {}
        } message: {
            Text("Se apaga esta regla y vuelve a valer la del nivel de arriba.")
        }
    }

    @ViewBuilder private var alcance: some View {
        if esPlataforma {
            conEtiqueta("Dónde aplica") {
                V4Segmentado(
                    opciones: ["Mi organización", "Toda la plataforma"],
                    seleccion: Binding(get: { b.enTodaLaPlataforma ? 1 : 0 }, set: { (i: Int) in b.enTodaLaPlataforma = i == 1 }))
            }
        }
        conEtiqueta("Canal") {
            V4Segmentado(opciones: ["Todos"] + Cobros.canales.map(\.nombre), seleccion: canal)
        }
        conEtiqueta("Cómo se cobra") {
            V4Segmentado(opciones: FormaDeCobro.allCases.map(\.etiqueta), seleccion: forma)
        }
    }

    private var canal: Binding<Int> {
        Binding(
            get: { (Cobros.canales.firstIndex { (c: OpcionDeCobro) -> Bool in c.clave == b.canal } ?? -1) + 1 },
            set: { (i: Int) in b.canal = i == 0 ? nil : Cobros.canales[i - 1].clave })
    }

    private var forma: Binding<Int> {
        Binding(
            get: { b.forma.rawValue },
            set: { (i: Int) in
                b.forma = FormaDeCobro(rawValue: i) ?? .porcentaje
                if b.forma == .escalones && b.escalones.isEmpty {
                    b.escalones = [EscalonEscrito(hasta: "", porcentaje: b.porcentaje, fijo: "0")]
                }
            })
    }

    @ViewBuilder private var montos: some View {
        if b.forma == .escalones {
            ForEach(Array(b.escalones.indices), id: \.self) { (i: Int) in escalon(i) }
            if let falta = faltas["escalones"] {
                Text(falta).font(V4Rol.etiqueta.font).foregroundStyle(piel.v4.bad)
            }
            BotonBT(titulo: "Agregar escalón", estilo: .secundario) {
                b.escalones.append(EscalonEscrito(hasta: "", porcentaje: "10", fijo: "0"))
            }
            .disabled(accion.trabajando)
        } else {
            if b.forma != .fijo { CobrosCampo(titulo: "Porcentaje (%)", texto: $b.porcentaje, error: faltas["porcentaje"]) }
            if b.forma != .porcentaje { CobrosCampo(titulo: "Monto fijo ($)", texto: $b.fijo, error: faltas["fijo"]) }
            HStack(alignment: .top, spacing: V4Espacio.s3) {
                CobrosCampo(titulo: "Mínimo ($)", texto: $b.minimo, marcador: "Sin mínimo", error: faltas["minimo"])
                CobrosCampo(titulo: "Máximo ($)", texto: $b.maximo, marcador: "Sin tope", error: faltas["maximo"])
            }
        }
    }

    private func escalon(_ i: Int) -> some View {
        V4Tarjeta {
            VStack(alignment: .leading, spacing: V4Espacio.s3) {
                HStack {
                    Text("Escalón \(i + 1)")
                        .font(V4Rol.fuerte.font)
                        .foregroundStyle(piel.v4.tx)
                        .frame(maxWidth: .infinity, alignment: .leading)
                    if b.escalones.count > 1 {
                        V4BotonRedondo(glifo: "x", etiqueta: "Quitar el escalón \(i + 1)", peso: .negrita, lado: 44) {
                            if b.escalones.indices.contains(i) { b.escalones.remove(at: i) }
                        }
                    }
                }
                CobrosCampo(titulo: "Boletos de hasta ($)", texto: parte(i, \.hasta), marcador: "Sin tope")
                HStack(alignment: .top, spacing: V4Espacio.s3) {
                    CobrosCampo(titulo: "Porcentaje (%)", texto: parte(i, \.porcentaje))
                    CobrosCampo(titulo: "Fijo ($)", texto: parte(i, \.fijo))
                }
            }
        }
    }

    /// Un escalón que se quitó puede pedir su valor una vez más antes de desaparecer: por eso se revisa la posición.
    private func parte(_ i: Int, _ campo: WritableKeyPath<EscalonEscrito, String>) -> Binding<String> {
        Binding(
            get: { b.escalones.indices.contains(i) ? b.escalones[i][keyPath: campo] : "" },
            set: { (nuevo: String) in if b.escalones.indices.contains(i) { b.escalones[i][keyPath: campo] = nuevo } })
    }

    @ViewBuilder private var interruptores: some View {
        if concepto.esDelComprador {
            AdminEvFilaConInterruptor(titulo: "Lo absorbe el promotor", valor: $b.loAbsorbeElPromotor, habilitado: !accion.trabajando)
            AdminEvFilaConInterruptor(titulo: "El comprador lo elige", valor: $b.opcional, habilitado: !accion.trabajando)
        }
        AdminEvFilaConInterruptor(titulo: "Se devuelve si se cancela", valor: $b.seDevuelve, habilitado: !accion.trabajando)
    }

    /// Cuánto pagaría el comprador con el cambio sin guardar, en tres precios típicos.
    @ViewBuilder private var muestra: some View {
        if let totales, totales.count == Self.precios.count {
            conEtiqueta("Con este cambio, el comprador paga") {
                V4Tarjeta {
                    VStack(spacing: V4Espacio.s3) {
                        ForEach(Array(Self.precios.indices), id: \.self) { (i: Int) in
                            CobrosRenglon(nombre: "Boleto de \(Formato.precio(Self.precios[i]))", valor: totales[i])
                        }
                    }
                }
            }
        }
    }

    private var pie: some View {
        AdminEvPieFijo {
            if let mensaje = accion.error { AdminV2Aviso(texto: mensaje, tipo: .error) }
            BotonBT(titulo: "Guardar cambios", cargando: accion.trabajando) { guardar() }
            if existente != nil {
                BotonBT(titulo: "Volver al valor heredado", estilo: .secundario) { preguntaHeredar = true }
                    .disabled(accion.trabajando)
            }
        }
    }

    private func conEtiqueta<Contenido: View>(_ etiqueta: String, @ViewBuilder _ contenido: () -> Contenido) -> some View {
        VStack(alignment: .leading, spacing: V4Espacio.s2) {
            Text(etiqueta).font(V4Rol.etiqueta.font).foregroundStyle(piel.v4.tx2)
            contenido()
        }
    }

    private func guardar() {
        intento = true
        if !Cobros.faltas(b).isEmpty { return }
        if !conCambios {
            cerrar()
            return
        }
        let cuerpo: [String: Any] = Cobros.cuerpo(concepto, b)
        let id: String? = existente?.id
        Task {
            if await accion.correr({ try await servicio.guardar(reglaId: id, cuerpo) }) { alTerminar("\(concepto.nombre): cambio guardado.") }
        }
    }

    private func heredar() {
        guard let id = existente?.id else { return }
        Task {
            if await accion.correr({ try await servicio.volverALoHeredado(id) }) {
                alTerminar("\(concepto.nombre): vuelve al valor heredado.")
            }
        }
    }

    private func calcular() async {
        try? await Task.sleep(nanoseconds: 350_000_000)
        if Task.isCancelled { return }
        if !Cobros.faltas(b).isEmpty {
            totales = nil
            return
        }
        var nuevos: [Double] = []
        for precio in Self.precios {
            let pedido: [String: Any] = Cobros.cuerpoDeSimulacion(
                precio: precio, canal: b.canal ?? "WEB", pago: "CARD", borrador: Cobros.cuerpo(concepto, b))
            // Es una ayuda: si no se pudo calcular, no se enseña.
            guard let r = try? await servicio.simular(pedido) else {
                if !Task.isCancelled { totales = nil }
                return
            }
            nuevos.append(r.total)
        }
        totales = nuevos
    }
}
