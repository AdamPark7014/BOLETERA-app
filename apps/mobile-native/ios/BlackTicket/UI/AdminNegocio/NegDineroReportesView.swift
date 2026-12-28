import SwiftUI

// M-ADMIN-2 (iOS) · Liquidaciones y conciliación: solo lectura. Lo que se le debe a la organización y si lo cobrado cuadra
// contra lo esperado. Nada de aquí mueve dinero. Gemelas de `DineroPantallas.kt` de Android.

// MARK: Liquidaciones

struct NegLiquidacionesContenido: View {
    @Environment(\.api) private var api
    @Environment(\.piel) private var piel

    let periodo: AdminPeriodo
    let orgApi: String?
    let orgNombre: String?

    @State private var estado: EstadoCarga<NegLiquidaciones> = .inicial
    @State private var archivo: NegArchivo? = nil
    @State private var mensaje: MensajeHoja? = nil

    private var clave: String { periodo.rawValue + "|" + (orgApi ?? "") }

    var body: some View {
        ScrollView {
            VStack(spacing: Esp.m) {
                CargaView(estado: estado, textoCargando: "Cargando liquidaciones…", reintentar: { Task { await cargar(limpiar: true) } }) {
                    (l: NegLiquidaciones) in
                    cuerpo(l)
                }
            }
            .padding(.horizontal, V4Espacio.margen)
            .padding(.bottom, Esp.xl)
            .frame(maxWidth: 720)
            .frame(maxWidth: .infinity)
        }
        .refreshable { await cargar(limpiar: false) }
        .task(id: clave) { await cargar(limpiar: true) }
        .sheet(item: $archivo) { (a: NegArchivo) in HojaCompartir(elementos: [a.url]) }
        .hojaMensaje($mensaje)
    }

    private func cargar(limpiar: Bool) async {
        let clave: String = "liquidaciones-\(periodo)-\(orgApi ?? "")"
        if limpiar || estado.valor == nil { estado = MemoriaDePantallas.estado(clave) }
        do {
            estado = .listo(try await NegServicio(api: api).liquidaciones(periodo: periodo, ahora: Date(), organizacionId: orgApi))
            if let nuevo = estado.valor { MemoriaDePantallas.guardar(clave, nuevo) }
        } catch {
            if esCancelacion(error) { return }
            if !limpiar, estado.valor != nil { return }
            estado = EstadoCarga<NegLiquidaciones>.desde(error)
        }
    }

    @ViewBuilder private func cuerpo(_ l: NegLiquidaciones) -> some View {
        if l.vacia {
            EstadoVacioView(
                icono: "ph_bank", titulo: "Sin liquidaciones en este periodo",
                detalle: "Cuando haya ventas o pagos a la organización, aparecen aquí.", color: piel.bt.text2)
        } else {
            NegTarjeta(realce: true) {
                Text("Neto a pagar · \(periodo.titulo.lowercased())").btRol(BtLetra.callout).foregroundStyle(piel.bt.text2)
                Text(Formato.pesos(l.resumen.netoAPagar))
                    .btRol(BtLetra.money)
                    .foregroundStyle(piel.bt.text1)
                    .minimumScaleFactor(0.6)
                    .lineLimit(1)
                Text("Ventas menos reembolsos y comisión de Black Ticket.").btRol(BtLetra.caption).foregroundStyle(piel.bt.text2)
            }
            NegDosColumnas {
                NegCifra(titulo: "Ventas brutas", valor: Formato.pesos(l.resumen.ventasBrutas))
            } derecha: {
                NegCifra(titulo: "Reembolsos", valor: Formato.pesos(l.resumen.reembolsos))
            }
            NegDosColumnas {
                NegCifra(titulo: "Comisión", valor: Formato.pesos(l.resumen.comision))
            } derecha: {
                NegCifra(titulo: "Pagos pendientes", valor: Formato.pesos(l.resumen.pagosPendientes))
            }
            NegCifra(titulo: "Pagos completados", valor: Formato.pesos(l.resumen.pagosCompletados))
            if !l.porEvento.isEmpty {
                NegTitulo(texto: "Por evento")
                ForEach(l.porEvento) { (e: NegLiquidacionEvento) in
                    NegTarjeta {
                        Text(e.titulo.isEmpty ? "Evento" : e.titulo).btRol(BtLetra.bodyStrong).foregroundStyle(piel.bt.text1)
                        NegFilaDato(titulo: "Vendido", valor: Formato.pesos(e.vendido))
                        NegFilaDato(titulo: "Comisiones", valor: Formato.pesos(e.comisiones))
                        NegFilaDato(titulo: "Reembolsos", valor: Formato.pesos(e.reembolsos))
                        NegFilaDato(titulo: "Neto", valor: Formato.pesos(e.neto))
                    }
                }
            }
            if !l.pagos.isEmpty {
                NegTitulo(texto: "Pagos a la organización")
                ForEach(l.pagos) { (p: NegPagoLiquidacion) in
                    filaDePago(p)
                }
            }
            BotonBT(titulo: "Exportar a CSV", estilo: .secundario, icono: "ph_export") {
                let texto: String = NegCSV.liquidaciones(l, periodo: periodo, organizacion: orgNombre)
                let nombre: String = NegPeriodoLogica.nombreDeArchivo(prefijo: "liquidaciones", periodo: periodo, ahora: Date())
                if let a = NegArchivos.escribirCsv(nombre: nombre, texto: texto) {
                    archivo = a
                } else {
                    mensaje = MensajeHoja.error("No pudimos preparar el archivo. Revisa que haya espacio en este \(TextosSalida.aparatoActual()).")
                }
            }
            .padding(.top, Esp.s)
            Text("Solo lectura: aquí no se mueve dinero.")
                .btRol(BtLetra.caption)
                .foregroundStyle(piel.bt.text2)
                .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    private func tono(_ estado: String) -> NegEtiqueta.Tono {
        switch estado.uppercased() {
        case "COMPLETED": return .bueno
        case "FAILED", "CANCELLED": return .malo
        case "PENDING", "PROCESSING": return .aviso
        default: return .neutro
        }
    }

    private func filaDePago(_ p: NegPagoLiquidacion) -> some View {
        NegTarjeta {
            HStack(alignment: .firstTextBaseline, spacing: Esp.s) {
                Text("\(NegPeriodoLogica.etiquetaDeDia(String((p.desde ?? "").prefix(10)))) a \(NegPeriodoLogica.etiquetaDeDia(String((p.hasta ?? "").prefix(10))))")
                    .btRol(BtLetra.bodyStrong)
                    .foregroundStyle(piel.bt.text1)
                    .frame(maxWidth: .infinity, alignment: .leading)
                NegEtiqueta(texto: NegLiquidaciones.etiquetaDeEstadoDePago(p.estado), tono: tono(p.estado))
            }
            NegFilaDato(titulo: "Bruto", valor: Formato.pesos(p.bruto))
            NegFilaDato(titulo: "Comisión", valor: Formato.pesos(p.comision))
            NegFilaDato(titulo: "Neto", valor: Formato.pesos(p.neto))
            if let ref = p.referencia {
                NegFilaDato(titulo: "Referencia", valor: ref)
            }
            if let hecho = p.procesado, let fecha = Formato.fecha(hecho) {
                NegFilaDato(titulo: "Procesado", valor: Formato.fechaHora(Formato.iso(fecha)))
            }
        }
    }
}

// MARK: Conciliación

struct NegConciliacionContenido: View {
    @Environment(\.api) private var api
    @Environment(\.piel) private var piel

    let periodo: AdminPeriodo
    let orgApi: String?
    let orgNombre: String?

    @State private var estado: EstadoCarga<NegConciliacion> = .inicial
    @State private var archivo: NegArchivo? = nil
    @State private var mensaje: MensajeHoja? = nil

    private var clave: String { periodo.rawValue + "|" + (orgApi ?? "") }

    var body: some View {
        ScrollView {
            VStack(spacing: Esp.m) {
                CargaView(estado: estado, textoCargando: "Revisando lo cobrado…", reintentar: { Task { await cargar(limpiar: true) } }) {
                    (c: NegConciliacion) in
                    cuerpo(c)
                }
            }
            .padding(.horizontal, V4Espacio.margen)
            .padding(.bottom, Esp.xl)
            .frame(maxWidth: 720)
            .frame(maxWidth: .infinity)
        }
        .refreshable { await cargar(limpiar: false) }
        .task(id: clave) { await cargar(limpiar: true) }
        .sheet(item: $archivo) { (a: NegArchivo) in HojaCompartir(elementos: [a.url]) }
        .hojaMensaje($mensaje)
    }

    private func cargar(limpiar: Bool) async {
        let clave: String = "conciliacion-\(periodo)-\(orgApi ?? "")"
        if limpiar || estado.valor == nil { estado = MemoriaDePantallas.estado(clave) }
        do {
            estado = .listo(try await NegServicio(api: api).conciliacion(periodo: periodo, ahora: Date(), organizacionId: orgApi))
            if let nuevo = estado.valor { MemoriaDePantallas.guardar(clave, nuevo) }
        } catch {
            if esCancelacion(error) { return }
            if !limpiar, estado.valor != nil { return }
            estado = EstadoCarga<NegConciliacion>.desde(error)
        }
    }

    @ViewBuilder private func cuerpo(_ c: NegConciliacion) -> some View {
        NegTarjeta(realce: true) {
            HStack(spacing: Esp.s) {
                IconoBT(c.cuadra ? "ph_check_circle" : "ph_warning", tam: 24)
                    .foregroundStyle(c.cuadra ? piel.bt.success : piel.bt.warn)
                Text(c.cuadra ? "Lo cobrado cuadra con lo esperado" : "Hay diferencias que revisar")
                    .btRol(BtLetra.headline)
                    .foregroundStyle(piel.bt.text1)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
            Text("\(Formato.entero(c.ordenesRevisadas)) órdenes revisadas en el periodo.")
                .btRol(BtLetra.caption)
                .foregroundStyle(piel.bt.text2)
        }
        if c.incompleta {
            BannerAviso(
                texto: "Hay tantas órdenes que la revisión quedó incompleta: se revisaron las más recientes. Acota el periodo para ver el resto.",
                tipo: .aviso)
        }
        if let nota = c.nota {
            BannerAviso(texto: nota, tipo: .info)
        }
        if c.monedas.isEmpty {
            EstadoVacioView(
                icono: "ph_receipt", titulo: "Sin cobros en este periodo",
                detalle: "Cuando haya órdenes cobradas, aquí se compara lo esperado con lo liquidado.", color: piel.bt.text2)
        }
        ForEach(c.monedas) { (m: NegCuadreMoneda) in
            NegTarjeta {
                HStack(alignment: .firstTextBaseline, spacing: Esp.s) {
                    Text(m.moneda).btRol(BtLetra.bodyStrong).foregroundStyle(piel.bt.text1).frame(maxWidth: .infinity, alignment: .leading)
                    NegEtiqueta(texto: m.cuadra ? "Cuadra" : "No cuadra", tono: m.cuadra ? .bueno : .malo)
                }
                NegFilaDato(titulo: "Órdenes", valor: Formato.entero(m.ordenes))
                NegFilaDato(titulo: "Esperado", valor: importe(m.esperado, m.moneda))
                NegFilaDato(titulo: "Liquidado", valor: importe(m.liquidado, m.moneda))
                NegFilaDato(titulo: "Reembolsado", valor: importe(m.reembolsado, m.moneda))
                if m.reembolsosPendientes > 0 {
                    NegFilaDato(titulo: "Reembolsos por cerrar", valor: importe(m.reembolsosPendientes, m.moneda), color: piel.bt.warn)
                }
                NegFilaDato(
                    titulo: "Diferencia", valor: importe(m.diferencia, m.moneda),
                    color: abs(m.diferencia) > 0.009 ? piel.bt.danger : nil)
                NegFilaDato(titulo: "Neto", valor: importe(m.neto, m.moneda))
                if m.sinPago > 0 {
                    NegFilaDato(titulo: "Órdenes sin pago", valor: Formato.entero(m.sinPago), color: piel.bt.warn)
                }
                if m.descuadradas > 0 {
                    NegFilaDato(titulo: "Órdenes que no cuadran", valor: Formato.entero(m.descuadradas), color: piel.bt.danger)
                }
            }
        }
        if !c.descuadres.isEmpty {
            NegTitulo(texto: "Órdenes que no cuadran")
            ForEach(c.descuadres) { (d: NegDescuadre) in
                NegTarjeta {
                    Text(d.folio.isEmpty ? "Orden" : d.folio).btRol(BtLetra.bodyStrong).foregroundStyle(piel.bt.text1)
                    Text(NegDescuadreTexto.motivo(d.motivo)).btRol(BtLetra.caption).foregroundStyle(piel.bt.text2)
                    if let e = d.esperado { NegFilaDato(titulo: "Esperado", valor: importe(e, d.moneda)) }
                    if let l = d.liquidado { NegFilaDato(titulo: "Liquidado", valor: importe(l, d.moneda)) }
                    if let dif = d.diferencia { NegFilaDato(titulo: "Diferencia", valor: importe(dif, d.moneda), color: piel.bt.danger) }
                }
            }
        }
        if !c.revisiones.isEmpty {
            NegTitulo(texto: "Revisiones automáticas")
            NegTarjeta {
                ForEach(c.revisiones) { (r: NegRevisionConciliacion) in
                    HStack(alignment: .top, spacing: Esp.s) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(r.etiqueta).btRol(BtLetra.body).foregroundStyle(piel.bt.text1)
                            if r.cantidad > 0, let que = NegDescuadreTexto.revision(r.id) {
                                Text(que).btRol(BtLetra.caption).foregroundStyle(piel.bt.text2)
                            }
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                        NegEtiqueta(texto: r.cantidad == 0 ? "Bien" : "\(r.cantidad)", tono: tonoDeRevision(r))
                    }
                    .padding(.vertical, 4)
                    .accessibilityElement(children: .combine)
                }
            }
        }
        BotonBT(titulo: "Exportar a CSV", estilo: .secundario, icono: "ph_export") {
            let texto: String = NegCSV.conciliacion(c, periodo: periodo, organizacion: orgNombre)
            let nombre: String = NegPeriodoLogica.nombreDeArchivo(prefijo: "conciliacion", periodo: periodo, ahora: Date())
            if let a = NegArchivos.escribirCsv(nombre: nombre, texto: texto) {
                archivo = a
            } else {
                mensaje = MensajeHoja.error("No pudimos preparar el archivo. Revisa que haya espacio en este \(TextosSalida.aparatoActual()).")
            }
        }
        .padding(.top, Esp.s)
        Text("Solo lectura: aquí no se corrige nada. Los ajustes se hacen desde el panel web.")
            .btRol(BtLetra.caption)
            .foregroundStyle(piel.bt.text2)
            .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func importe(_ valor: Double, _ moneda: String) -> String {
        AdminFormato.importe(valor, moneda: moneda)
    }

    private func tonoDeRevision(_ r: NegRevisionConciliacion) -> NegEtiqueta.Tono {
        if r.cantidad == 0 { return .bueno }
        switch r.estado.lowercased() {
        case "error": return .malo
        case "warn", "warning": return .aviso
        default: return .neutro
        }
    }
}

// MARK: Motivos

/// Los motivos del API vienen en minúsculas, sin punto y a veces con una palabra en inglés («orden sin Payment asociado»): se dicen en
/// español claro. Uno que no se conoce se capitaliza y se le pone punto. Igual que Android (`textoDeDescuadre`).
enum NegDescuadreTexto {
    static func motivo(_ crudo: String) -> String {
        let m: String = crudo.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let primera = m.first else { return "" }
        let bajo: String = m.lowercased()
        if bajo.contains("sin payment") { return "La orden no tiene un pago registrado." }
        if bajo.hasPrefix("importe liquidado") { return "El importe cobrado no coincide con el total de la orden." }
        let resto: String = (primera.uppercased() + m.dropFirst()).replacingOccurrences(of: "payment", with: "pago", options: .caseInsensitive)
        return resto.hasSuffix(".") ? resto : resto + "."
    }

    /// Qué significa una revisión con pendientes. La descripción del API habla de estados y columnas («COMPLETED sin paymentId») y
    /// no se enseña; una revisión nueva que aún no está aquí sale solo con su nombre. Igual que Android (`explicacionDeRevision`).
    static func revision(_ id: String) -> String? {
        switch id {
        case "orders_without_payment": return "Se marcaron como completadas, pero no tienen un pago confirmado."
        case "payment_without_order": return "Se cobró, pero el cobro no está ligado a ninguna orden."
        case "orphan_tickets": return "Están vendidos o apartados sin una orden vigente."
        case "expired_active_holds": return "El tiempo del apartado ya terminó y los lugares siguen ocupados."
        case "sold_tickets_open_order": return "El boleto dice vendido, pero su orden no está completada."
        case "available_ticket_order_link": return "Están a la venta, pero siguen ligados a una orden."
        case "hold_on_sold_seat": return "Hay un apartado activo en un lugar que ya se vendió."
        case "refunded_order_no_refund": return "La orden dice reembolsada, pero no hay una devolución terminada."
        case "refund_completed_order_open": return "El dinero ya se devolvió y la orden sigue como completada."
        case "payment_refunded_order_open": return "El pago dice reembolsado, pero la orden no."
        case "closed_order_with_money": return "La orden se canceló o falló y el cobro no se ha devuelto completo."
        case "refund_amount_mismatch": return "Lo devuelto no coincide con el total de la orden."
        default: return nil
        }
    }
}
