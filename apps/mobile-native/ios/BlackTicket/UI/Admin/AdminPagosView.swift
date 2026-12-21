import SwiftUI

// «Pagos y liquidaciones» del Perfil del admin: lo que se le debe a los organizadores (liquidaciones) y lo que se le debe a quien
// revendió un boleto. Se ve la lista, se abre uno y se marca como en proceso o como pagado cuando el depósito ya se hizo en el
// banco. La app no mueve dinero: solo deja asentado qué se pagó y con qué referencia. Gemela de la web (`/payouts` y
// `/resale/payouts`); lo que no se puede deshacer pide confirmación y la referencia del depósito.

enum AdminSeccionPagos: String, CaseIterable, Identifiable, Hashable {
    case liquidaciones
    case reventa

    var id: String { rawValue }

    var titulo: String {
        switch self {
        case .liquidaciones: return "Organizadores"
        case .reventa: return "Reventa"
        }
    }
}

@MainActor
struct AdminPagosView: View {
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar
    @Environment(SessionStore.self) private var sesion

    @State private var seccion: AdminSeccionPagos = .liquidaciones

    private var rol: String? { sesion.usuario?.role }

    private var secciones: [AdminSeccionPagos] {
        var lista: [AdminSeccionPagos] = []
        if AdminOperacionPermisos.puedeVerLiquidaciones(rol) { lista.append(.liquidaciones) }
        if AdminOperacionPermisos.puedeVerPagosDeReventa(rol) { lista.append(.reventa) }
        return lista
    }

    private var vigente: AdminSeccionPagos? {
        if secciones.contains(seccion) { return seccion }
        return secciones.first
    }

    var body: some View {
        VStack(spacing: 0) {
            TopBarBT(titulo: "Pagos y liquidaciones", alAtras: { cerrar() })
            if secciones.count > 1 {
                NegChips(opciones: secciones, elegido: vigente ?? .liquidaciones, titulo: { (s: AdminSeccionPagos) -> String in s.titulo }) {
                    (s: AdminSeccionPagos) in seccion = s
                }
                .padding(.bottom, Esp.s)
            }
            switch vigente {
            case .liquidaciones:
                AdminLiquidacionesLista(puedeLiquidar: AdminOperacionPermisos.puedeLiquidar(rol))
            case .reventa:
                AdminPagosReventaLista(puedeMarcar: AdminOperacionPermisos.puedeMarcarReventa(rol))
            case nil:
                EstadoVacioView(
                    icono: "lock.fill",
                    titulo: "Sin permiso para ver pagos",
                    detalle: "Tu rol no ve los pagos. Si los necesitas, pídeselos a un administrador.",
                    color: ColorModulo.ambar)
            }
        }
        .background(piel.fondo.ignoresSafeArea())
    }
}

// MARK: Piezas comunes

private func tonoDeLiquidacion(_ estado: String) -> NegEtiqueta.Tono {
    switch estado.uppercased() {
    case "COMPLETED": return .bueno
    case "PENDING", "PROCESSING": return .aviso
    case "FAILED": return .malo
    default: return .neutro
    }
}

/// El cuerpo de una lista de pagos: esqueleto mientras carga, error con «Reintentar», vacío con palabras o las tarjetas.
private struct AdminListaDePagos<Fila: View>: View {
    @Environment(\.piel) private var piel
    let estado: EstadoCarga<Int>
    let aviso: String?
    let vacioTitulo: String
    let vacioDetalle: String
    let reintentar: () -> Void
    let alRefrescar: () async -> Void
    @ViewBuilder let filas: () -> Fila

    var body: some View {
        ScrollView {
            VStack(spacing: Esp.s) { cuerpo }
                .padding(.horizontal, Esp.margen)
                .padding(.bottom, Esp.xl)
                .frame(maxWidth: 720)
                .frame(maxWidth: .infinity)
        }
        .refreshable { await alRefrescar() }
    }

    @ViewBuilder private var cuerpo: some View {
        switch estado {
        case .inicial, .cargando:
            ForEach(0..<3, id: \.self) { (_: Int) in
                RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous)
                    .fill(piel.bt.surface2)
                    .frame(height: 96)
                    .accessibilityHidden(true)
            }
        case .fallo(let mensaje, let sinSenal):
            EstadoErrorView(mensaje: mensaje, sinSenal: sinSenal, reintentar: reintentar)
        case .listo(let cuantas):
            if let aviso { BannerAviso(texto: aviso, tipo: .aviso) }
            if cuantas == 0 {
                EstadoVacioView(icono: "ph_check_circle", titulo: vacioTitulo, detalle: vacioDetalle, color: piel.exito)
            } else {
                filas()
            }
        }
    }
}

// MARK: Liquidaciones a organizadores

@MainActor
struct AdminLiquidacionesLista: View {
    @Environment(\.api) private var api
    @Environment(\.piel) private var piel

    let puedeLiquidar: Bool

    @State private var estado: EstadoCarga<[AdminLiquidacion]> = .inicial
    @State private var aviso: String? = nil
    @State private var abierta: AdminLiquidacion? = nil
    @State private var mensaje: MensajeHoja? = nil

    private var cuantas: EstadoCarga<Int> {
        switch estado {
        case .inicial: return .inicial
        case .cargando: return .cargando
        case .fallo(let m, let s): return .fallo(mensaje: m, sinSenal: s)
        case .listo(let lista): return .listo(lista.count)
        }
    }

    var body: some View {
        AdminListaDePagos(
            estado: cuantas, aviso: aviso,
            vacioTitulo: "Sin liquidaciones",
            vacioDetalle: "Cuando una venta cierre su periodo, la liquidación aparecerá aquí.",
            reintentar: { Task { await cargar(limpiar: true) } },
            alRefrescar: { await cargar(limpiar: false) }
        ) {
            if let lista = estado.valor {
                resumen(lista)
                ForEach(lista) { (l: AdminLiquidacion) in
                    Button { abierta = l } label: { fila(l) }
                        .buttonStyle(EstiloPresionado())
                        .accessibilityHint("Abre el detalle de la liquidación")
                }
            }
        }
        .task { await cargar(limpiar: true) }
        .sheet(item: $abierta) { (l: AdminLiquidacion) in
            AdminLiquidacionHoja(liquidacion: l, puedeLiquidar: puedeLiquidar) { (texto: String, bien: Bool) in
                mensaje = bien ? MensajeHoja.exito(texto) : MensajeHoja.error(texto)
                Task { await cargar(limpiar: false) }
            }
        }
        .hojaMensaje($mensaje)
    }

    private func cargar(limpiar: Bool) async {
        if limpiar || estado.valor == nil { estado = .cargando }
        do {
            let lista: [AdminLiquidacion] = try await AdminPagosServicio(api: api).liquidaciones()
            aviso = nil
            estado = .listo(lista)
        } catch {
            if esCancelacion(error) { return }
            if !limpiar, estado.valor != nil {
                aviso = "No pudimos actualizar la lista. Mostramos lo que ya tenías."
                return
            }
            estado = EstadoCarga<[AdminLiquidacion]>.desde(error)
        }
    }

    @ViewBuilder private func resumen(_ lista: [AdminLiquidacion]) -> some View {
        let abiertas: [AdminLiquidacion] = lista.filter { (l: AdminLiquidacion) -> Bool in l.abierta }
        let pagadas: [AdminLiquidacion] = lista.filter { (l: AdminLiquidacion) -> Bool in l.estado == "COMPLETED" }
        let porPagar: String? = AdminPagosLogica.totalDeUnaMoneda(
            abiertas.map { (l: AdminLiquidacion) -> (valor: Double, moneda: String?) in (valor: l.neto, moneda: l.moneda) })
        let yaPagado: String? = AdminPagosLogica.totalDeUnaMoneda(
            pagadas.map { (l: AdminLiquidacion) -> (valor: Double, moneda: String?) in (valor: l.neto, moneda: l.moneda) })
        NegDosColumnas {
            NegCifra(
                titulo: "Por pagar", valor: porPagar ?? (abiertas.isEmpty ? "$0" : "Varias monedas"),
                nota: abiertas.count == 1 ? "1 liquidación" : "\(abiertas.count) liquidaciones")
        } derecha: {
            NegCifra(
                titulo: "Ya pagado", valor: yaPagado ?? (pagadas.isEmpty ? "$0" : "Varias monedas"),
                nota: pagadas.count == 1 ? "1 liquidación" : "\(pagadas.count) liquidaciones")
        }
    }

    private func fila(_ l: AdminLiquidacion) -> some View {
        NegTarjeta {
            HStack(alignment: .top, spacing: Esp.s) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(AdminPagosLogica.periodo(inicio: l.inicio, fin: l.fin))
                        .btRol(BtLetra.bodyStrong).foregroundStyle(piel.bt.text1).multilineTextAlignment(.leading)
                    Text("Venta \(AdminPagosLogica.importe(l.bruto, moneda: l.moneda)) · comisión \(AdminPagosLogica.importe(l.comision, moneda: l.moneda))")
                        .btRol(BtLetra.caption).foregroundStyle(piel.bt.text2).multilineTextAlignment(.leading)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                Text(AdminPagosLogica.importe(l.neto, moneda: l.moneda)).btRol(BtLetra.figure).foregroundStyle(piel.bt.text1)
            }
            HStack(spacing: Esp.s) {
                NegEtiqueta(texto: AdminPagosLogica.etiquetaLiquidacion(l.estado), tono: tonoDeLiquidacion(l.estado))
                if let ref = l.referencia {
                    Text("Ref. \(ref)").btRol(BtLetra.caption).foregroundStyle(piel.bt.text2).lineLimit(1)
                }
            }
        }
        .accessibilityElement(children: .combine)
    }
}

/// El detalle de una liquidación y, para quien administra, el paso siguiente: pasarla a «en proceso» y luego marcarla pagada con la
/// referencia del depósito. Un solo intento y sin reintento automático.
struct AdminLiquidacionHoja: View {
    @Environment(\.api) private var api
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar

    let liquidacion: AdminLiquidacion
    let puedeLiquidar: Bool
    /// Lo que hay que decirle a la persona y si salió bien; quien llama recarga la lista.
    let alTerminar: (String, Bool) -> Void

    @State private var confirmando = false
    @State private var referencia = ""
    @State private var enviando = false
    @State private var error: String? = nil

    private var l: AdminLiquidacion { liquidacion }
    private var pideReferencia: Bool { l.enProceso }

    var body: some View {
        NegHojaMarco(
            titulo: AdminPagosLogica.importe(l.neto, moneda: l.moneda),
            subtitulo: "Liquidación · " + AdminPagosLogica.periodo(inicio: l.inicio, fin: l.fin),
            puedeCerrar: !enviando
        ) {
            contenido
        } pie: {
            if puedeLiquidar && (l.pendiente || l.enProceso) {
                BotonBT(titulo: l.pendiente ? "Pasar a en proceso" : "Marcar como pagada", cargando: enviando) {
                    referencia = ""
                    confirmando = true
                }
                .disabled(enviando)
            }
        }
        .interactiveDismissDisabled(enviando)
        .hojaConfirmacion(
            $confirmando,
            titulo: l.pendiente ? "¿Pasar a en proceso?" : "¿Ya depositaste \(AdminPagosLogica.importe(l.neto, moneda: l.moneda))?",
            mensaje: l.pendiente
                ? "Avisa al equipo que el pago va en camino. Todavía no se marca como pagada."
                : "Al marcarla pagada el organizador recibe el aviso y no se puede deshacer. Escribe la referencia del depósito.",
            textoAccion: l.pendiente ? "Sí, en proceso" : "Sí, ya se pagó",
            peligro: false,
            accionHabilitada: !pideReferencia || AdminPagosLogica.referenciaLimpia(referencia) != nil,
            alConfirmar: { Task { await avanzar() } },
            contenido: {
                CampoBT(
                    titulo: pideReferencia ? "Referencia del depósito" : "Referencia (opcional)", texto: $referencia,
                    marcador: "Folio SPEI o de la transferencia", corregir: false)
            })
    }

    @ViewBuilder private var contenido: some View {
        NegTarjeta {
            HStack {
                NegEtiqueta(texto: AdminPagosLogica.etiquetaLiquidacion(l.estado), tono: tonoDeLiquidacion(l.estado))
            }
            NegFilaDato(titulo: "Ventas del periodo", valor: AdminPagosLogica.importe(l.bruto, moneda: l.moneda))
            NegFilaDato(titulo: "Comisión", valor: "-" + AdminPagosLogica.importe(l.comision, moneda: l.moneda))
            NegFilaDato(titulo: "Se le paga", valor: AdminPagosLogica.importe(l.neto, moneda: l.moneda))
            if let ref = l.referencia { NegFilaDato(titulo: "Referencia", valor: ref) }
        }
        if l.moneda == nil {
            Text("Esta organización vende en varias monedas y el sistema no guarda la moneda de la liquidación: los importes van sin símbolo y no se pueden comparar entre sí.")
                .btRol(BtLetra.caption)
                .foregroundStyle(piel.bt.text2)
        }
        if !puedeLiquidar && l.abierta {
            Text("Marcar los pagos lo hace una persona con rol de administración.")
                .btRol(BtLetra.caption)
                .foregroundStyle(piel.bt.text2)
        }
        if let error { BannerAviso(texto: error, tipo: .error) }
    }

    private func avanzar() async {
        enviando = true
        error = nil
        defer { enviando = false }
        let servicio: AdminPagosServicio = AdminPagosServicio(api: api)
        let ref: String? = AdminPagosLogica.referenciaLimpia(referencia)
        do {
            if l.pendiente {
                try await servicio.procesar(id: l.id, referencia: ref)
                Haptica.exito()
                alTerminar("La liquidación quedó en proceso.", true)
            } else {
                guard let ref else { return }
                try await servicio.completar(id: l.id, referencia: ref)
                Haptica.exito()
                alTerminar("Liquidación marcada como pagada.", true)
            }
            cerrar()
        } catch {
            if esCancelacion(error) { return }
            Haptica.error()
            if let falla = error as? ApiError, (400..<500).contains(falla.codigo) {
                self.error = AdminErrores.mensaje(error)
            } else {
                self.error = "No supimos si quedó guardado. Cierra esta hoja y mira la lista antes de volver a intentarlo."
            }
        }
    }
}

// MARK: Pagos a vendedores de reventa

@MainActor
struct AdminPagosReventaLista: View {
    @Environment(\.api) private var api
    @Environment(\.piel) private var piel

    let puedeMarcar: Bool

    @State private var filtro: AdminFiltroPagosReventa = .porPagar
    @State private var estado: EstadoCarga<[AdminPagoReventa]> = .inicial
    @State private var aviso: String? = nil
    @State private var abierto: AdminPagoReventa? = nil
    @State private var mensaje: MensajeHoja? = nil

    private var cuantos: EstadoCarga<Int> {
        switch estado {
        case .inicial: return .inicial
        case .cargando: return .cargando
        case .fallo(let m, let s): return .fallo(mensaje: m, sinSenal: s)
        case .listo(let lista): return .listo(lista.count)
        }
    }

    var body: some View {
        VStack(spacing: 0) {
            NegChips(opciones: AdminFiltroPagosReventa.allCases, elegido: filtro, titulo: { (f: AdminFiltroPagosReventa) -> String in f.titulo }) {
                (f: AdminFiltroPagosReventa) in filtro = f
            }
            .padding(.bottom, Esp.s)
            AdminListaDePagos(
                estado: cuantos, aviso: aviso,
                vacioTitulo: filtro == .porPagar ? "Nada por pagar" : "Sin pagos de reventa",
                vacioDetalle: filtro == .porPagar
                    ? "Todos los vendedores de reventa ya recibieron su dinero."
                    : "Cuando alguien venda un boleto en la reventa, su pago aparecerá aquí.",
                reintentar: { Task { await cargar(limpiar: true) } },
                alRefrescar: { await cargar(limpiar: false) }
            ) {
                if let lista = estado.valor {
                    resumen(lista)
                    ForEach(lista) { (p: AdminPagoReventa) in
                        Button { abierto = p } label: { fila(p) }
                            .buttonStyle(EstiloPresionado())
                            .accessibilityHint("Abre el detalle del pago")
                    }
                }
            }
        }
        .task(id: filtro.rawValue) { await cargar(limpiar: true) }
        .sheet(item: $abierto) { (p: AdminPagoReventa) in
            AdminPagoReventaHoja(pago: p, puedeMarcar: puedeMarcar) { (texto: String, bien: Bool) in
                mensaje = bien ? MensajeHoja.exito(texto) : MensajeHoja.error(texto)
                Task { await cargar(limpiar: false) }
            }
        }
        .hojaMensaje($mensaje)
    }

    private func cargar(limpiar: Bool) async {
        if limpiar || estado.valor == nil { estado = .cargando }
        do {
            let lista: [AdminPagoReventa] = try await AdminPagosServicio(api: api).pagosDeReventa(estado: filtro.estado)
            aviso = nil
            estado = .listo(lista)
        } catch {
            if esCancelacion(error) { return }
            if !limpiar, estado.valor != nil {
                aviso = "No pudimos actualizar la lista. Mostramos lo que ya tenías."
                return
            }
            estado = EstadoCarga<[AdminPagoReventa]>.desde(error)
        }
    }

    @ViewBuilder private func resumen(_ lista: [AdminPagoReventa]) -> some View {
        let pendientes: [AdminPagoReventa] = lista.filter { (p: AdminPagoReventa) -> Bool in !p.pagado }
        if !pendientes.isEmpty {
            let total: String? = AdminPagosLogica.totalDeUnaMoneda(
                pendientes.map { (p: AdminPagoReventa) -> (valor: Double, moneda: String?) in (valor: p.neto, moneda: p.moneda) })
            NegTarjeta(realce: true) {
                Text("Por depositar a vendedores").btRol(BtLetra.callout).foregroundStyle(piel.bt.text2)
                Text(total ?? "Varias monedas").btRol(BtLetra.title).foregroundStyle(piel.bt.text1)
                Text(pendientes.count == 1 ? "1 pago pendiente en esta lista" : "\(pendientes.count) pagos pendientes en esta lista")
                    .btRol(BtLetra.caption).foregroundStyle(piel.bt.text2)
            }
        }
    }

    private func fila(_ p: AdminPagoReventa) -> some View {
        NegTarjeta {
            HStack(alignment: .top, spacing: Esp.s) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(p.evento).btRol(BtLetra.bodyStrong).foregroundStyle(piel.bt.text1).multilineTextAlignment(.leading)
                    Text("Orden \(p.folio)").btRol(BtLetra.caption).foregroundStyle(piel.bt.text2)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                Text(AdminPagosLogica.importe(p.neto, moneda: p.moneda)).btRol(BtLetra.figure).foregroundStyle(piel.bt.text1)
            }
            HStack(spacing: Esp.s) {
                NegEtiqueta(texto: p.pagado ? "Depositado" : "Por pagar", tono: p.pagado ? .bueno : .aviso)
                if let clabe = p.clabe {
                    Text("CLABE \(clabe)").btRol(BtLetra.caption).foregroundStyle(piel.bt.text2).lineLimit(1)
                }
            }
        }
        .accessibilityElement(children: .combine)
    }
}

/// El detalle de un pago a vendedor de reventa y, para quien puede, marcarlo como depositado con la referencia SPEI.
struct AdminPagoReventaHoja: View {
    @Environment(\.api) private var api
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar

    let pago: AdminPagoReventa
    let puedeMarcar: Bool
    let alTerminar: (String, Bool) -> Void

    @State private var confirmando = false
    @State private var referencia = ""
    @State private var enviando = false
    @State private var error: String? = nil

    private var p: AdminPagoReventa { pago }

    var body: some View {
        NegHojaMarco(
            titulo: AdminPagosLogica.importe(p.neto, moneda: p.moneda),
            subtitulo: "Pago al vendedor · orden \(p.folio)",
            puedeCerrar: !enviando
        ) {
            contenido
        } pie: {
            if puedeMarcar && !p.pagado {
                BotonBT(titulo: "Marcar como depositado", cargando: enviando) {
                    referencia = ""
                    confirmando = true
                }
                .disabled(enviando)
            }
        }
        .interactiveDismissDisabled(enviando)
        .hojaConfirmacion(
            $confirmando,
            titulo: "¿Ya depositaste \(AdminPagosLogica.importe(p.neto, moneda: p.moneda))?",
            mensaje: "Hazlo solo cuando la transferencia ya salió del banco. Queda registrada con tu nombre y no se puede deshacer.",
            textoAccion: "Sí, ya se depositó",
            peligro: false,
            accionHabilitada: AdminPagosLogica.referenciaLimpia(referencia) != nil,
            alConfirmar: { Task { await marcar() } },
            contenido: {
                CampoBT(
                    titulo: "Referencia SPEI del depósito", texto: $referencia,
                    marcador: "Folio o clave de rastreo", corregir: false)
            })
    }

    @ViewBuilder private var contenido: some View {
        NegTarjeta {
            HStack {
                NegEtiqueta(texto: p.pagado ? "Depositado" : "Por pagar", tono: p.pagado ? .bueno : .aviso)
            }
            NegFilaDato(titulo: "Evento", valor: p.evento)
            NegFilaDato(titulo: "Se le deposita", valor: AdminPagosLogica.importe(p.neto, moneda: p.moneda))
            NegFilaDato(titulo: "Cargo de la plataforma", valor: AdminPagosLogica.importe(p.cargo, moneda: p.moneda))
            if let clabe = p.clabe { NegFilaDato(titulo: "CLABE del vendedor", valor: clabe) }
            if let ref = p.referencia { NegFilaDato(titulo: "Referencia", valor: ref) }
            if let pagadoEl = p.pagadoEl { NegFilaDato(titulo: "Depositado el", valor: Formato.fechaHora(pagadoEl)) }
            if let vendidaEl = p.completadaEl { NegFilaDato(titulo: "Se vendió el", valor: Formato.fechaHora(vendidaEl)) }
        }
        if !puedeMarcar && !p.pagado {
            Text("Marcar los depósitos lo hace una persona con rol de administración o finanzas.")
                .btRol(BtLetra.caption)
                .foregroundStyle(piel.bt.text2)
        }
        if let error { BannerAviso(texto: error, tipo: .error) }
    }

    private func marcar() async {
        guard let ref = AdminPagosLogica.referenciaLimpia(referencia) else { return }
        enviando = true
        error = nil
        defer { enviando = false }
        do {
            try await AdminPagosServicio(api: api).marcarReventaPagada(id: p.id, referencia: ref)
            Haptica.exito()
            alTerminar("Pago marcado como depositado.", true)
            cerrar()
        } catch {
            if esCancelacion(error) { return }
            Haptica.error()
            if let falla = error as? ApiError, (400..<500).contains(falla.codigo) {
                self.error = AdminErrores.mensaje(error)
            } else {
                self.error = "No supimos si quedó guardado. Cierra esta hoja y mira la lista antes de volver a intentarlo."
            }
        }
    }
}
