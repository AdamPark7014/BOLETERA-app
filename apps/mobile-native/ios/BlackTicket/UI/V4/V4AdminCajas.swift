import SwiftUI

// «Cajas»: cuánto llevan las cajas abiertas, las ventas sin red que esperan decisión, los cortes y las reglas para cerrar turno. Se abre
// desde Más (administración y gerencia) y desde el Perfil de la taquilla (supervisión). Gemelo de `V4AdminCajas.kt` de Android; las
// reglas viven en `Data/Cajas.swift`.

private enum CajasHoja: Identifiable {
    case corte(CorteDeCaja)
    case sinRed
    case reglas

    var id: String {
        switch self {
        case .corte(let c): return c.id
        case .sinRed: return "sin-red"
        case .reglas: return "reglas"
        }
    }
}

private struct CajasDato: Identifiable {
    let titulo: String
    let valor: String
    var fuerte = false
    var id: String { titulo }
}

@MainActor
struct V4AdminCajasView: View {
    let servicio: CajasServicio
    let rol: String?
    let organizacionId: String?
    let alAtras: () -> Void

    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    @State private var leidas: CajasLeidas? = nil
    @State private var error: String? = nil
    @State private var sinSenal = false
    @State private var aviso: String? = nil
    @State private var hoja: CajasHoja? = nil
    @State private var ahora = Date()

    private var org: String { organizacionId ?? "" }

    var body: some View {
        let c: V4Colores = piel.v4
        GeometryReader { (g: GeometryProxy) in
            let dosColumnas: Bool = g.size.width >= Adaptable.corteExpandida && !Adaptable.esLetraGrande(tamanoLetra)
            VStack(spacing: 0) {
                V4AdminBarraEdicion(titulo: "Cajas", dosColumnas: dosColumnas, alAtras: alAtras)
                    .overlay(alignment: .topTrailing) {
                        V4BotonRedondo(glifo: "arrow-clockwise", etiqueta: "Actualizar") { Task { await cargar() } }
                            .padding(.top, V4Espacio.s2)
                            .frame(maxWidth: dosColumnas ? 1080 : Adaptable.anchoPanel, alignment: .trailing)
                            .frame(maxWidth: .infinity)
                            .padding(.horizontal, V4Espacio.margen)
                    }
                contenido(dosColumnas: dosColumnas)
            }
        }
        .v4Fondo()
        .task {
            // Las cajas siguen vendiendo mientras se miran: cada minuto se vuelve a leer, sin tapar nada.
            while !Task.isCancelled {
                await cargar()
                try? await Task.sleep(nanoseconds: 60_000_000_000)
            }
        }
        .sheet(item: $hoja) { (h: CajasHoja) in
            hojaDe(h).pielV2()
        }
    }

    @ViewBuilder private func contenido(dosColumnas: Bool) -> some View {
        if let leidas {
            lista(leidas, dosColumnas: dosColumnas)
        } else if let error {
            V4AdminMensaje(
                glifo: sinSenal ? "wifi-slash" : "warning", titulo: sinSenal ? "Sin señal" : "No se pudieron abrir las cajas",
                detalle: error, tono: sinSenal ? .aviso : .malo, accionTitulo: "Reintentar",
                accion: { Task { await cargar() } })
                .frame(maxWidth: .infinity, maxHeight: .infinity)
        } else {
            ScrollView {
                VStack(spacing: V4Espacio.s3) {
                    V4EsqueletoTarjeta(alto: 98)
                    V4EsqueletoTarjeta(alto: 146)
                    V4EsqueletoTarjeta(alto: 146)
                }
                .frame(maxWidth: Adaptable.anchoPanel)
                .frame(maxWidth: .infinity)
                .padding(.horizontal, V4Espacio.margen)
                .padding(.top, V4Espacio.s2)
            }
            .accessibilityLabel("Abriendo las cajas")
        }
    }

    private func lista(_ d: CajasLeidas, dosColumnas: Bool) -> some View {
        ScrollView {
            VStack(alignment: .leading, spacing: V4Espacio.s3) {
                if let error {
                    V4AdminAvisoActualizar(texto: error) { Task { await cargar() } }
                }
                if let aviso {
                    V4AdminNota(texto: aviso, tono: .ok)
                }
                if dosColumnas {
                    HStack(alignment: .top, spacing: V4Espacio.s5) {
                        VStack(alignment: .leading, spacing: V4Espacio.s3) { abiertas(d, conSinRed: false) }
                            .frame(maxWidth: .infinity, alignment: .top)
                        VStack(alignment: .leading, spacing: V4Espacio.s3) {
                            sinRed(d.sinRed)
                            cortes(d.cortes)
                            reglas(d.reglas)
                        }
                        .frame(maxWidth: .infinity, alignment: .top)
                    }
                } else {
                    abiertas(d, conSinRed: true)
                    cortes(d.cortes)
                    reglas(d.reglas)
                }
            }
            .frame(maxWidth: dosColumnas ? 1080 : Adaptable.anchoPanel, alignment: .leading)
            .frame(maxWidth: .infinity)
            .padding(.horizontal, V4Espacio.margen)
            .padding(.top, V4Espacio.s2)
            .padding(.bottom, V4Espacio.s6)
        }
        .refreshable { await cargar() }
    }

    // MARK: Cajas abiertas

    @ViewBuilder private func abiertas(_ d: CajasLeidas, conSinRed: Bool) -> some View {
        if d.abiertas.isEmpty {
            if conSinRed { sinRed(d.sinRed) }
            V4AdminMensaje(
                glifo: "storefront", titulo: "Ninguna caja abierta", detalle: "Cuando alguien abra turno, aquí ves cuánto lleva.")
                .frame(maxWidth: .infinity)
        } else {
            total(d)
            if conSinRed { sinRed(d.sinRed) }
            ForEach(d.abiertas) { (caja: CajaAbierta) in
                CajaTarjeta(caja: caja, ahora: ahora)
            }
        }
    }

    private func total(_ d: CajasLeidas) -> some View {
        let forma = RoundedRectangle(cornerRadius: V4Radio.xl, style: .continuous)
        return HStack(alignment: .lastTextBaseline, spacing: V4Espacio.s3) {
            VStack(alignment: .leading, spacing: V4Espacio.s1) {
                Text(Cajas.vendidoEn(d.abiertas.count)).font(V4Rol.etiqueta.font).foregroundStyle(Color.white.opacity(0.72))
                Text(Formato.pesos(d.vendido))
                    .v4(.cifraL)
                    .foregroundStyle(V4Oro.c200)
                    .lineLimit(1)
                    .minimumScaleFactor(0.5)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            Text(Cajas.ventas(d.ventas)).font(V4Rol.etiqueta.font).foregroundStyle(Color.white.opacity(0.72))
        }
        .padding(V4Espacio.s5)
        .background(forma.fill(V4Negro.marca))
        .overlay(forma.strokeBorder(V4Oro.c700, lineWidth: piel.oscura ? 1 : 0))
        .accessibilityElement(children: .combine)
    }

    @ViewBuilder private func sinRed(_ lista: [VentaSinRed]) -> some View {
        let c: V4Colores = piel.v4
        if !lista.isEmpty {
            Button { abrir(.sinRed) } label: {
                V4Tarjeta {
                    HStack(spacing: V4Espacio.s3) {
                        V4Glifo("wifi-slash", .regular, tam: 22).foregroundStyle(c.warn)
                        VStack(alignment: .leading, spacing: 2) {
                            Text("\(Cajas.ventas(lista.count)) sin red por revisar").font(V4Rol.fuerte.font).foregroundStyle(c.tx)
                            let donde: String = Cajas.cajas(de: lista)
                            if !donde.isEmpty { Text(donde).font(V4Rol.meta.font).foregroundStyle(c.tx2) }
                        }
                        .multilineTextAlignment(.leading)
                        .fixedSize(horizontal: false, vertical: true)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        V4Glifo("caret-right", .regular, tam: 18).foregroundStyle(c.tx3)
                    }
                }
            }
            .buttonStyle(V4EstiloPulsado(hundimiento: 0.985))
            .accessibilityIdentifier("cajas.sinred")
        }
    }

    // MARK: Cortes y reglas

    fileprivate static func tono(_ c: CorteDeCaja) -> V4TonoChip {
        switch c.resultado {
        case .cuadro: return .ok
        case .faltan: return .malo
        case .sobran: return .aviso
        case .sinConteo: return .neutro
        }
    }

    private func cortes(_ lista: [CorteDeCaja]) -> some View {
        VStack(alignment: .leading, spacing: V4Espacio.s3) {
            V4AdminTituloSeccion(titulo: "Cortes de caja")
            V4AdminGrupo {
                if lista.isEmpty {
                    Text("Todavía no hay cortes.")
                        .font(V4Rol.cuerpo.font)
                        .foregroundStyle(piel.v4.tx2)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(V4Espacio.s4)
                }
                ForEach(lista) { (corte: CorteDeCaja) in
                    if corte.id != lista.first?.id { V4AdminFilete(sangria: V4Espacio.s4) }
                    filaDeCorte(corte)
                }
            }
        }
        .padding(.top, V4Espacio.s3)
    }

    private func filaDeCorte(_ corte: CorteDeCaja) -> some View {
        let c: V4Colores = piel.v4
        // Con letra grande el resultado baja: ninguno de los dos se corta.
        let acomodo: AnyLayout = Adaptable.esLetraGrande(tamanoLetra)
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: V4Espacio.s2)) : AnyLayout(HStackLayout(spacing: V4Espacio.s3))
        return Button { abrir(.corte(corte)) } label: {
            acomodo {
                VStack(alignment: .leading, spacing: 2) {
                    Text(corte.caja).font(V4Rol.fuerte.font).foregroundStyle(c.tx)
                    Text(Cajas.unir([Formato.diaMes(corte.fin), corte.cajero])).font(V4Rol.meta.font).foregroundStyle(c.tx2)
                }
                .multilineTextAlignment(.leading)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
                V4Chip(texto: corte.textoDeResultado, tono: Self.tono(corte))
            }
            .padding(.horizontal, V4Espacio.s4)
            .padding(.vertical, V4Espacio.s3)
            .frame(minHeight: 64)
            .contentShape(Rectangle())
        }
        .buttonStyle(V4EstiloPulsado(hundimiento: 0.985))
        .accessibilityHint("Ver el corte")
        .accessibilityIdentifier("cajas.corte")
    }

    private func reglas(_ r: ReglasDelCorte) -> some View {
        let c: V4Colores = piel.v4
        let filas: [CajasDato] = [
            CajasDato(titulo: "Pedir PIN si la diferencia pasa de", valor: Formato.pesos(r.umbral)),
            CajasDato(titulo: "Seguir vendiendo después de la hora", valor: "\(r.horas) h"),
            CajasDato(titulo: "Corte ciego", valor: r.ciego ? "Sí" : "No"),
        ]
        return VStack(alignment: .leading, spacing: V4Espacio.s3) {
            V4AdminTituloSeccion(titulo: "Reglas del corte")
            Button { abrir(.reglas) } label: {
                V4AdminGrupo {
                    ForEach(filas) { (f: CajasDato) in
                        if f.id != filas.first?.id { V4AdminFilete(sangria: V4Espacio.s4) }
                        HStack(spacing: V4Espacio.s3) {
                            Text(f.titulo)
                                .font(V4Rol.fuerte.font)
                                .foregroundStyle(c.tx)
                                .multilineTextAlignment(.leading)
                                .fixedSize(horizontal: false, vertical: true)
                                .frame(maxWidth: .infinity, alignment: .leading)
                            Text(f.valor).v4(.cifraS).foregroundStyle(c.tx).lineLimit(1).fixedSize()
                            V4Glifo("caret-right", .regular, tam: 16).foregroundStyle(c.tx3)
                        }
                        .padding(.horizontal, V4Espacio.s4)
                        .padding(.vertical, V4Espacio.s3)
                        .frame(minHeight: 56)
                    }
                }
            }
            .buttonStyle(V4EstiloPulsado(hundimiento: 0.985))
            .accessibilityHint("Cambiar las reglas")
            .accessibilityIdentifier("cajas.reglas")
        }
        .padding(.top, V4Espacio.s3)
    }

    // MARK: Hojas y lectura

    @ViewBuilder private func hojaDe(_ h: CajasHoja) -> some View {
        switch h {
        case .corte(let corte):
            CorteHoja(corte: corte, ahora: ahora)
        case .sinRed:
            SinRedHoja(lista: leidas?.sinRed ?? [], org: org, ahora: ahora, servicio: servicio, alAtender: { Task { await cargar() } })
        case .reglas:
            if let reglas = leidas?.reglas {
                ReglasHoja(antes: reglas, cambiaCiego: Cajas.puedeCambiarCorteCiego(rol), servicio: servicio) {
                    aviso = "Reglas guardadas."
                    hoja = nil
                    Task { await cargar() }
                }
            }
        }
    }

    private func abrir(_ h: CajasHoja) {
        Haptica.toque(.light)
        aviso = nil
        hoja = h
    }

    private func cargar() async {
        ahora = Date()
        if org.isEmpty {
            error = "Tu cuenta no tiene una organización asignada."
            return
        }
        if leidas == nil { leidas = MemoriaDePantallas.leer("cajas-\(org)") }
        do {
            let nuevas: CajasLeidas = try await servicio.todo(org)
            leidas = nuevas
            MemoriaDePantallas.guardar("cajas-\(org)", nuevas)
            error = nil
        } catch {
            if esCancelacion(error) { return }
            sinSenal = (error as? ApiError)?.esSinSenal ?? false
            self.error = AdminErrores.mensaje(error)
        }
    }
}

// MARK: Una caja abierta

private struct CajaTarjeta: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    let caja: CajaAbierta
    let ahora: Date

    var body: some View {
        let c: V4Colores = piel.v4
        let grande: Bool = Adaptable.esLetraGrande(tamanoLetra)
        let olvidada: Bool = Cajas.olvidada(caja.inicio, ahora: ahora)
        let chip = V4Chip(texto: Cajas.tiempo(caja.inicio, ahora: ahora), tono: olvidada ? .aviso : .ok)
        V4Tarjeta {
            VStack(alignment: .leading, spacing: V4Espacio.s3) {
                HStack(spacing: V4Espacio.s3) {
                    V4IconoModulo("taquilla", lado: 40)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(caja.caja).font(V4Rol.fuerte.font).foregroundStyle(c.tx)
                        Text(Cajas.quienYDesde(caja, ahora: ahora).replacingOccurrences(of: " · ", with: "\n")).font(V4Rol.meta.font).foregroundStyle(c.tx2)
                    }
                    .fixedSize(horizontal: false, vertical: true)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    if !grande { chip }
                }
                if grande { chip }
                if olvidada {
                    Text("Quizá nadie la cerró.").font(V4Rol.etiqueta.font).foregroundStyle(c.warn)
                }
                if grande {
                    VStack(spacing: V4Espacio.s2) {
                        ForEach(datos) { (d: CajasDato) in CajasRenglon(dato: d) }
                    }
                } else {
                    HStack(spacing: 0) {
                        ForEach(datos) { (d: CajasDato) in
                            if d.id != datos.first?.id {
                                Rectangle().fill(c.line).frame(width: 1).padding(.trailing, V4Espacio.s3)
                            }
                            VStack(alignment: .leading, spacing: 2) {
                                Text(d.titulo).font(V4Rol.meta.font).foregroundStyle(c.tx2)
                                Text(d.valor).v4(.cifraS).foregroundStyle(c.tx).lineLimit(1).minimumScaleFactor(0.6)
                            }
                            .frame(maxWidth: .infinity, alignment: .leading)
                        }
                    }
                    .fixedSize(horizontal: false, vertical: true)
                }
            }
        }
        .accessibilityElement(children: .combine)
    }

    private var datos: [CajasDato] {
        [
            CajasDato(titulo: "Vendido", valor: Formato.pesos(caja.vendido)),
            CajasDato(titulo: "Ventas", valor: Formato.entero(caja.ventas)),
            CajasDato(titulo: "Fondo", valor: Formato.pesos(caja.fondo)),
        ]
    }
}

private struct CajasRenglon: View {
    @Environment(\.piel) private var piel
    let dato: CajasDato

    var body: some View {
        let c: V4Colores = piel.v4
        HStack(alignment: .firstTextBaseline, spacing: V4Espacio.s4) {
            Text(dato.titulo)
                .font(dato.fuerte ? V4Rol.fuerte.font : V4Rol.cuerpo.font)
                .foregroundStyle(dato.fuerte ? c.tx : c.tx2)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
            Text(dato.valor).font(V4Rol.fuerte.font).foregroundStyle(c.tx).multilineTextAlignment(.trailing)
        }
        .accessibilityElement(children: .combine)
    }
}

// MARK: Un corte

private struct CorteHoja: View {
    @Environment(\.piel) private var piel
    let corte: CorteDeCaja
    let ahora: Date

    var body: some View {
        AdminHojaMarco(titulo: corte.caja, subtitulo: Cajas.unir([corte.cajero, turno])) {
            V4Chip(texto: corte.textoDeResultado, tono: V4AdminCajasView.tono(corte))
            cuenta("Cuenta del efectivo", efectivo)
            cuenta("Vendido", vendido)
            if corte.huboSinRed {
                cuenta("Ventas sin red", sinRed)
                if !corte.motivo.isEmpty {
                    Text("Motivo del cierre: \(corte.motivo)").font(V4Rol.cuerpo.font).foregroundStyle(piel.v4.tx2)
                }
            }
        }
    }

    private var turno: String {
        [Cajas.momento(corte.inicio, ahora: ahora), Cajas.momento(corte.fin, ahora: ahora)]
            .filter { (s: String) -> Bool in !s.isEmpty }.joined(separator: " a ")
    }

    private func pesos(_ v: Double?) -> String { v.map { (d: Double) -> String in Formato.pesos(d) } ?? "Sin dato" }

    private var efectivo: [CajasDato] {
        let retiros: String = (corte.retiros ?? 0) > 0 ? "−" + pesos(corte.retiros) : pesos(corte.retiros)
        return [
            CajasDato(titulo: "Fondo", valor: pesos(corte.fondo)),
            CajasDato(titulo: "Efectivo vendido", valor: pesos(corte.efectivo)),
            CajasDato(titulo: "Retiros", valor: retiros),
            CajasDato(titulo: "Debía haber", valor: pesos(corte.esperado), fuerte: true),
            CajasDato(titulo: "Se contó", valor: pesos(corte.contado), fuerte: true),
        ]
    }

    private var vendido: [CajasDato] {
        var filas: [CajasDato] = corte.porForma.map { (v: VendidoPorForma) -> CajasDato in
            CajasDato(titulo: v.nombre, valor: Formato.pesos(v.monto))
        }
        let titulo: String = corte.operaciones.map { (n: Int) -> String in Cajas.ventas(n) } ?? "Total"
        filas.append(CajasDato(titulo: titulo, valor: pesos(corte.vendido), fuerte: true))
        return filas
    }

    private var sinRed: [CajasDato] {
        var filas: [CajasDato] = []
        if let p = corte.sinRegistrar { filas.append(CajasDato(titulo: "Sin registrar al cerrar (\(p.cuantas))", valor: Formato.pesos(p.monto))) }
        if let p = corte.subieronDespues {
            filas.append(CajasDato(titulo: "Subieron después (\(p.cuantas)), en efectivo", valor: Formato.pesos(p.monto)))
        }
        if let p = corte.devueltas { filas.append(CajasDato(titulo: "Devueltas o anuladas (\(p.cuantas))", valor: Formato.pesos(p.monto))) }
        return filas
    }

    @ViewBuilder private func cuenta(_ titulo: String, _ filas: [CajasDato]) -> some View {
        if !filas.isEmpty {
            VStack(alignment: .leading, spacing: V4Espacio.s3) {
                V4AdminTituloSeccion(titulo: titulo)
                V4Tarjeta {
                    VStack(spacing: V4Espacio.s3) {
                        ForEach(Array(filas.enumerated()), id: \.offset) { (item: (offset: Int, element: CajasDato)) in
                            // Una línea separa lo que suma del resultado.
                            if item.offset > 0 && item.element.fuerte && !filas[item.offset - 1].fuerte { V4AdminFilete(sangria: 0) }
                            CajasRenglon(dato: item.element)
                        }
                    }
                }
            }
            .padding(.top, V4Espacio.s2)
        }
    }
}

// MARK: Ventas sin red

@MainActor
private struct SinRedHoja: View {
    let lista: [VentaSinRed]
    let org: String
    let ahora: Date
    let servicio: CajasServicio
    let alAtender: () -> Void

    @Environment(\.piel) private var piel
    @State private var accion: AdminEvEditarAccion = AdminEvEditarAccion()
    @State private var abierta: String? = nil
    @State private var nota = ""
    /// Las que ya se anotaron se quitan aquí mismo, sin esperar a que se vuelva a leer la lista.
    @State private var atendidas: Set<String> = []

    var body: some View {
        let quedan: [VentaSinRed] = lista.filter { (v: VentaSinRed) -> Bool in !atendidas.contains(v.id) }
        AdminHojaMarco(titulo: "Ventas sin red", subtitulo: "Se cobraron y el servidor no las tiene.") {
            if quedan.isEmpty {
                Text("Ya no queda ninguna por revisar.").font(V4Rol.cuerpo.font).foregroundStyle(piel.v4.tx2)
            }
            ForEach(quedan) { (v: VentaSinRed) in tarjeta(v) }
        }
        .scrollDismissesKeyboard(.interactively)
        .interactiveDismissDisabled(accion.trabajando || !nota.isEmpty)
        .onChange(of: nota) { accion.limpiar() }
    }

    private func tarjeta(_ v: VentaSinRed) -> some View {
        let c: V4Colores = piel.v4
        let que: String = Cajas.unir([v.cliente.isEmpty ? "" : v.forma, v.detalle])
        let donde: String = Cajas.unir([v.caja, v.cajero, Cajas.momento(v.creada, ahora: ahora)])
        return V4Tarjeta {
            VStack(alignment: .leading, spacing: V4Espacio.s2) {
                HStack(alignment: .firstTextBaseline, spacing: V4Espacio.s3) {
                    Text(v.cliente.isEmpty ? v.forma : v.cliente)
                        .font(V4Rol.fuerte.font)
                        .foregroundStyle(c.tx)
                        .frame(maxWidth: .infinity, alignment: .leading)
                    Text(Formato.pesos(v.total)).v4(.cifraS).foregroundStyle(c.tx)
                }
                if !que.isEmpty { Text(que).font(V4Rol.meta.font).foregroundStyle(c.tx2) }
                if !donde.isEmpty { Text(donde).font(V4Rol.meta.font).foregroundStyle(c.tx2) }
                if !v.razon.isEmpty { Text(v.razon).font(V4Rol.etiqueta.font).foregroundStyle(c.warn) }
                if abierta == v.id {
                    CampoBT(titulo: "Qué hiciste con ella", texto: $nota, marcador: "Devolví el dinero, la registré aparte…", error: accion.error)
                        .padding(.top, V4Espacio.s2)
                    V4Boton(titulo: "Guardar", cargando: accion.trabajando) { atender(v) }
                        .disabled(accion.trabajando || !Cajas.notaValida(nota))
                } else {
                    V4Boton(titulo: "Ya la atendí", estilo: .secundario, alto: 48) {
                        nota = ""
                        abierta = v.id
                    }
                    .disabled(accion.trabajando)
                    .padding(.top, V4Espacio.s2)
                }
            }
            .fixedSize(horizontal: false, vertical: true)
        }
    }

    private func atender(_ v: VentaSinRed) {
        let texto: String = nota
        Task {
            if await accion.correr({ try await servicio.atender(org, venta: v.id, nota: texto) }) {
                atendidas.insert(v.id)
                abierta = nil
                nota = ""
                alAtender()
            }
        }
    }
}

// MARK: Reglas

@MainActor
private struct ReglasHoja: View {
    let antes: ReglasDelCorte
    let cambiaCiego: Bool
    let servicio: CajasServicio
    let alTerminar: () -> Void

    @State private var accion: AdminEvEditarAccion = AdminEvEditarAccion()
    /// Lo que había al abrir: la lectura de cada minuto no cambia lo que se está escribiendo.
    @State private var inicial: ReglasDelCorte
    @State private var umbral: String
    @State private var horas: String
    @State private var ciego: Bool

    init(antes: ReglasDelCorte, cambiaCiego: Bool, servicio: CajasServicio, alTerminar: @escaping () -> Void) {
        self.antes = antes
        self.cambiaCiego = cambiaCiego
        self.servicio = servicio
        self.alTerminar = alTerminar
        self._inicial = State(initialValue: antes)
        self._umbral = State(initialValue: TaquillaAjustesReglas.textoDeUmbral(antes.umbral))
        self._horas = State(initialValue: String(antes.horas))
        self._ciego = State(initialValue: antes.ciego)
    }

    private var escritas: ReglasDelCorte? {
        guard let u = TaquillaAjustesReglas.umbral(umbral), let h = TaquillaAjustesReglas.horas(horas) else { return nil }
        return ReglasDelCorte(umbral: u, horas: h, ciego: ciego)
    }

    private var hayCambios: Bool {
        guard let e = escritas else { return false }
        return e != inicial
    }

    var body: some View {
        AdminHojaMarco(titulo: "Reglas del corte", subtitulo: "Valen para todas las cajas.") {
            CampoBT(
                titulo: "Pedir PIN si la diferencia pasa de", texto: $umbral, marcador: "50", teclado: .decimalPad,
                error: umbral.isEmpty || TaquillaAjustesReglas.umbral(umbral) != nil ? nil : "Escribe un monto en pesos, por ejemplo 50.",
                prefijo: "$")
            CampoBT(
                titulo: "Horas para seguir vendiendo después de la hora", texto: $horas, marcador: "12", teclado: .numberPad,
                error: horas.isEmpty || TaquillaAjustesReglas.horas(horas) != nil ? nil : "Escribe de 1 a 168 horas.")
            AdminEvFilaConInterruptor(
                titulo: "Corte ciego", subtitulo: cambiaCiego ? "La caja cuenta sin ver cuánto debería haber." : "Solo un administrador lo cambia.",
                valor: $ciego, habilitado: cambiaCiego && !accion.trabajando)
        }
        .scrollDismissesKeyboard(.interactively)
        .safeAreaInset(edge: .bottom, spacing: 0) {
            AdminEvPieFijo {
                if let mensaje = accion.error { AdminV2Aviso(texto: mensaje, tipo: .error) }
                V4Boton(titulo: "Guardar cambios", cargando: accion.trabajando) { guardar() }
                    .disabled(accion.trabajando || !hayCambios)
            }
        }
        .interactiveDismissDisabled(accion.trabajando || hayCambios)
        .onChange(of: escritas) { accion.limpiar() }
    }

    private func guardar() {
        guard let e = escritas, let cuerpo = Cajas.cuerpo(antes: inicial, ahora: e) else { return }
        Task {
            if await accion.correr({ try await servicio.guardar(cuerpo) }) { alTerminar() }
        }
    }
}
