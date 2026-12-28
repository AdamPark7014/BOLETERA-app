import SwiftUI

// «Pagos» del administrador: lo que se le debe a los organizadores (liquidaciones) y lo que se le debe a quien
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

    private var posicion: Binding<Int> {
        Binding(
            get: { secciones.firstIndex { (s: AdminSeccionPagos) -> Bool in s == vigente } ?? 0 },
            set: { (i: Int) in if secciones.indices.contains(i) { seccion = secciones[i] } })
    }

    var body: some View {
        VStack(spacing: 0) {
            V4AdminBarraEdicion(titulo: "Pagos", dosColumnas: false, alAtras: { cerrar() })
            if secciones.count > 1 {
                V4Segmentado(opciones: secciones.map { (s: AdminSeccionPagos) -> String in s.titulo }, seleccion: posicion)
                    .frame(maxWidth: Adaptable.anchoPanel)
                    .frame(maxWidth: .infinity)
                    .padding(.horizontal, V4Espacio.margen)
                    .padding(.bottom, V4Espacio.s3)
            }
            switch vigente {
            case .liquidaciones:
                AdminLiquidacionesLista(puedeLiquidar: AdminOperacionPermisos.puedeLiquidar(rol))
            case .reventa:
                AdminPagosReventaLista(puedeMarcar: AdminOperacionPermisos.puedeMarcarReventa(rol))
            case nil:
                V4AdminMensaje(
                    glifo: "lock", titulo: "Sin permiso para ver pagos",
                    detalle: "Si los necesitas, pídeselos a un administrador.", tono: .aviso)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        .v4Fondo()
    }
}

// MARK: Piezas comunes

private func tonoDeLiquidacion(_ estado: String) -> V4TonoChip {
    switch estado.uppercased() {
    case "COMPLETED": return .ok
    case "PENDING", "PROCESSING": return .aviso
    case "FAILED": return .malo
    default: return .neutro
    }
}

/// Lo que se debe, en grande sobre el negro de la marca, y a la derecha lo que ya se pagó.
private struct PagosPortada: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    let titulo: String
    let valor: String
    var otroTitulo: String? = nil
    var otroValor: String = ""

    var body: some View {
        let forma = RoundedRectangle(cornerRadius: V4Radio.xl, style: .continuous)
        let marco = Adaptable.esLetraGrande(tamanoLetra)
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: V4Espacio.s3))
            : AnyLayout(HStackLayout(alignment: .lastTextBaseline, spacing: V4Espacio.s3))
        marco {
            VStack(alignment: .leading, spacing: V4Espacio.s1) {
                Text(titulo).font(V4Rol.etiqueta.font).foregroundStyle(Color.white.opacity(0.72))
                Text(valor).v4(.cifraL).foregroundStyle(V4Oro.c200).lineLimit(1).minimumScaleFactor(0.5)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            if let otroTitulo {
                VStack(alignment: .leading, spacing: V4Espacio.s1) {
                    Text(otroTitulo).font(V4Rol.etiqueta.font).foregroundStyle(Color.white.opacity(0.72))
                    Text(otroValor).v4(.cifraS).foregroundStyle(Color.white).lineLimit(1).minimumScaleFactor(0.6)
                }
            }
        }
        .padding(V4Espacio.s5)
        .background(forma.fill(V4Negro.marca))
        .overlay(forma.strokeBorder(V4Oro.c700, lineWidth: piel.oscura ? 1 : 0))
        .accessibilityElement(children: .combine)
    }
}

/// Un pago de la lista: de qué es, cuánto, en qué va y su referencia.
private struct PagoTarjeta: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    let titulo: String
    let detalle: String
    let importe: String
    let estado: String
    let tono: V4TonoChip
    let nota: String?

    var body: some View {
        let c: V4Colores = piel.v4
        let grande: Bool = Adaptable.esLetraGrande(tamanoLetra)
        let marco = grande
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: V4Espacio.s2))
            : AnyLayout(HStackLayout(alignment: .top, spacing: V4Espacio.s3))
        V4Tarjeta {
            VStack(alignment: .leading, spacing: V4Espacio.s3) {
                marco {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(titulo).font(V4Rol.fuerte.font).foregroundStyle(c.tx)
                        Text(detalle).font(V4Rol.meta.font).foregroundStyle(c.tx2)
                    }
                    .fixedSize(horizontal: false, vertical: true)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    Text(importe).v4(.cifraS).foregroundStyle(c.tx).lineLimit(1).minimumScaleFactor(0.6)
                }
                HStack(spacing: V4Espacio.s2) {
                    V4Chip(texto: estado, tono: tono)
                    if let nota { Text(nota).font(V4Rol.meta.font).foregroundStyle(c.tx2).lineLimit(grande ? 2 : 1) }
                    Spacer(minLength: 0)
                    V4Glifo("caret-right", .regular, tam: 18).foregroundStyle(c.tx3)
                }
            }
            .multilineTextAlignment(.leading)
        }
        .accessibilityElement(children: .combine)
    }
}

/// Un dato del detalle: qué es a la izquierda y cuánto a la derecha.
private struct PagoRenglon: View {
    @Environment(\.piel) private var piel
    let titulo: String
    let valor: String
    var fuerte = false

    var body: some View {
        let c: V4Colores = piel.v4
        HStack(alignment: .firstTextBaseline, spacing: V4Espacio.s4) {
            Text(titulo)
                .font(fuerte ? V4Rol.fuerte.font : V4Rol.cuerpo.font)
                .foregroundStyle(fuerte ? c.tx : c.tx2)
                .frame(maxWidth: .infinity, alignment: .leading)
            Text(valor).font(V4Rol.fuerte.font).foregroundStyle(c.tx).multilineTextAlignment(.trailing)
        }
        .fixedSize(horizontal: false, vertical: true)
        .accessibilityElement(children: .combine)
    }
}

/// El cuerpo de una lista de pagos: esqueleto mientras carga, error con «Reintentar», vacío con palabras o las tarjetas.
private struct AdminListaDePagos<Fila: View>: View {
    let estado: EstadoCarga<Int>
    let aviso: String?
    let vacioTitulo: String
    let vacioDetalle: String
    let reintentar: () -> Void
    let alRefrescar: () async -> Void
    @ViewBuilder let filas: () -> Fila

    var body: some View {
        ScrollView {
            VStack(spacing: V4Espacio.s3) { cuerpo }
                .frame(maxWidth: Adaptable.anchoPanel)
                .frame(maxWidth: .infinity)
                .padding(.horizontal, V4Espacio.margen)
                .padding(.bottom, V4Espacio.s6)
        }
        .refreshable { await alRefrescar() }
    }

    @ViewBuilder private var cuerpo: some View {
        switch estado {
        case .inicial, .cargando:
            V4EsqueletoTarjeta(alto: 98)
            V4EsqueletoTarjeta(alto: 112)
            V4EsqueletoTarjeta(alto: 112)
        case .fallo(let mensaje, let sinSenal):
            V4AdminMensaje(
                glifo: sinSenal ? "wifi-slash" : "warning", titulo: sinSenal ? "Sin señal" : "No se pudieron abrir los pagos",
                detalle: mensaje, tono: sinSenal ? .aviso : .malo, accionTitulo: "Reintentar", accion: reintentar)
        case .listo(let cuantas):
            if let aviso { V4AdminAvisoActualizar(texto: aviso, reintentar: reintentar) }
            if cuantas == 0 {
                V4AdminMensaje(glifo: "check-circle", titulo: vacioTitulo, detalle: vacioDetalle, tono: .ok)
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
        let clave: String = "pagos-organizadores"
        if limpiar || estado.valor == nil { estado = MemoriaDePantallas.estado(clave) }
        do {
            let lista: [AdminLiquidacion] = try await AdminPagosServicio(api: api).liquidaciones()
            aviso = nil
            estado = .listo(lista)
            if let nuevo = estado.valor { MemoriaDePantallas.guardar(clave, nuevo) }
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
        PagosPortada(
            titulo: "Por pagar", valor: porPagar ?? (abiertas.isEmpty ? "$0" : "Varias monedas"),
            otroTitulo: "Ya pagado", otroValor: yaPagado ?? (pagadas.isEmpty ? "$0" : "Varias monedas"))
    }

    private func fila(_ l: AdminLiquidacion) -> some View {
        PagoTarjeta(
            titulo: AdminPagosLogica.periodo(inicio: l.inicio, fin: l.fin),
            detalle: "Vendido \(AdminPagosLogica.importe(l.bruto, moneda: l.moneda))",
            importe: AdminPagosLogica.importe(l.neto, moneda: l.moneda),
            estado: AdminPagosLogica.etiquetaLiquidacion(l.estado), tono: tonoDeLiquidacion(l.estado),
            nota: l.referencia.map { (r: String) -> String in "Ref. \(r)" })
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
            subtitulo: "Al organizador · " + AdminPagosLogica.periodo(inicio: l.inicio, fin: l.fin),
            puedeCerrar: !enviando
        ) {
            contenido
        } pie: {
            if puedeLiquidar && (l.pendiente || l.enProceso) {
                BotonBT(titulo: l.pendiente ? "Poner en proceso" : "Marcar como pagada", cargando: enviando) {
                    referencia = ""
                    confirmando = true
                }
                .disabled(enviando)
            }
        }
        .interactiveDismissDisabled(enviando)
        .hojaConfirmacion(
            $confirmando,
            titulo: l.pendiente ? "¿Poner en proceso?" : "¿Ya depositaste \(AdminPagosLogica.importe(l.neto, moneda: l.moneda))?",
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
        V4Tarjeta {
            VStack(alignment: .leading, spacing: V4Espacio.s3) {
                V4Chip(texto: AdminPagosLogica.etiquetaLiquidacion(l.estado), tono: tonoDeLiquidacion(l.estado))
                PagoRenglon(titulo: "Vendido", valor: AdminPagosLogica.importe(l.bruto, moneda: l.moneda))
                PagoRenglon(titulo: "Comisión", valor: "−" + AdminPagosLogica.importe(l.comision, moneda: l.moneda))
                Rectangle().fill(piel.v4.line).frame(height: 1)
                PagoRenglon(titulo: "Se le paga", valor: AdminPagosLogica.importe(l.neto, moneda: l.moneda), fuerte: true)
                if let ref = l.referencia { PagoRenglon(titulo: "Referencia", valor: ref) }
            }
        }
        if l.moneda == nil {
            Text("Vendes en varias monedas: revisa en cuál va este pago antes de depositarlo.")
                .btRol(BtLetra.caption)
                .foregroundStyle(piel.bt.text2)
        }
        if !puedeLiquidar && l.abierta {
            Text("Lo marca como pagado una persona de administración.")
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
        let clave: String = "pagos-reventa-\(filtro.estado ?? "")"
        if limpiar || estado.valor == nil { estado = MemoriaDePantallas.estado(clave) }
        do {
            let lista: [AdminPagoReventa] = try await AdminPagosServicio(api: api).pagosDeReventa(estado: filtro.estado)
            aviso = nil
            estado = .listo(lista)
            if let nuevo = estado.valor { MemoriaDePantallas.guardar(clave, nuevo) }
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
            PagosPortada(titulo: "Por depositar", valor: total ?? "Varias monedas")
        }
    }

    private func fila(_ p: AdminPagoReventa) -> some View {
        PagoTarjeta(
            titulo: p.evento, detalle: "Orden \(p.folio)", importe: AdminPagosLogica.importe(p.neto, moneda: p.moneda),
            estado: p.pagado ? "Depositado" : "Por pagar", tono: p.pagado ? .ok : .aviso,
            nota: p.clabe.map { (t: String) -> String in "CLABE \(t)" })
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
        V4Tarjeta {
            VStack(alignment: .leading, spacing: V4Espacio.s3) {
                V4Chip(texto: p.pagado ? "Depositado" : "Por pagar", tono: p.pagado ? .ok : .aviso)
                PagoRenglon(titulo: "Evento", valor: p.evento)
                PagoRenglon(titulo: "Se le deposita", valor: AdminPagosLogica.importe(p.neto, moneda: p.moneda), fuerte: true)
                PagoRenglon(titulo: "Cargo de la plataforma", valor: AdminPagosLogica.importe(p.cargo, moneda: p.moneda))
                if let clabe = p.clabe { PagoRenglon(titulo: "CLABE", valor: clabe) }
                if let ref = p.referencia { PagoRenglon(titulo: "Referencia", valor: ref) }
                if let pagadoEl = p.pagadoEl { PagoRenglon(titulo: "Depositado el", valor: Formato.fechaHora(pagadoEl)) }
                if let vendidaEl = p.completadaEl { PagoRenglon(titulo: "Se vendió el", valor: Formato.fechaHora(vendidaEl)) }
            }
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
