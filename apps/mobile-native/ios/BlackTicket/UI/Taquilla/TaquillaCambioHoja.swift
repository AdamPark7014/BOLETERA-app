import SwiftUI

// Cambio de boletos (`POST taquilla/exchange`): el cliente quiere otra zona u otra cantidad. Se vende lo nuevo y se anula la venta
// de antes, con el PIN del gerente. La hoja enseña ANTES de confirmar cuánto cuesta lo nuevo y qué pasa con el dinero (cobrar la
// diferencia o devolverla). Necesita señal: sin ella no se cambia nada y la hoja lo dice.

/// De dónde sale lo que se puede elegir en el cambio: el evento de la venta y sus zonas.
struct TaquillaCambioOrigen: Equatable {
    let eventId: String
    let ofertas: [TaquillaOferta]
    /// La zona que tenía la venta.
    let ofertaActualId: String?
}

/// La venta que se va a cambiar, con lo que se puede elegir.
struct TaquillaCambioContexto: Identifiable, Equatable {
    let venta: TaquillaVentaParaAnular
    let origen: TaquillaCambioOrigen

    var id: String { return venta.orderId }
}

@MainActor
struct TaquillaCambioHoja: View {
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar

    let contexto: TaquillaCambioContexto
    let servicio: TaquillaServicio?
    /// El turno abierto y la terminal: el servidor solo cambia ventas de ese turno.
    let sessionId: String?
    let terminalId: String?
    /// Se llama cuando el cambio ya quedó hecho (la pantalla de atrás pasa a trabajar con la orden nueva).
    let alCambiar: (TaquillaCambioHecho) -> Void

    @State private var ofertaId: String?
    @State private var cantidad: Int
    @State private var pago: TaquillaPagoCambio
    @State private var pin = ""
    /// El total de lo nuevo que dio el servidor y la clave (zona, cantidad y pago) para la que se pidió.
    @State private var cotizado: Double?
    @State private var claveCotizada: String?
    @State private var cotizando = false
    @State private var avisoCotizacion: String?
    @State private var cambiando = false
    @State private var aviso: String?
    @State private var hecho: TaquillaCambioHecho?

    init(
        contexto: TaquillaCambioContexto,
        servicio: TaquillaServicio?,
        sessionId: String?,
        terminalId: String?,
        alCambiar: @escaping (TaquillaCambioHecho) -> Void
    ) {
        self.contexto = contexto
        self.servicio = servicio
        self.sessionId = sessionId
        self.terminalId = terminalId
        self.alCambiar = alCambiar
        _ofertaId = State(initialValue: contexto.origen.ofertaActualId)
        _cantidad = State(initialValue: max(1, contexto.venta.boletos))
        _pago = State(initialValue: TaquillaPagoCambio.inicial(paraMetodo: contexto.venta.metodo))
    }

    var body: some View {
        let colores: BtColores = piel.bt
        Group {
            if let hecho {
                resultado(colores, hecho)
            } else {
                formulario(colores)
            }
        }
        .background(colores.canvas.ignoresSafeArea())
        .interactiveDismissDisabled(cambiando)
        .task(id: claveActual) { await cotizar() }
    }

    // MARK: Lo que se eligió

    private var ofertas: [TaquillaOferta] {
        return TaquillaOferta.ordenadas(contexto.origen.ofertas)
    }

    private var ofertaElegida: TaquillaOferta? {
        guard let ofertaId else { return nil }
        return contexto.origen.ofertas.first(where: { (o: TaquillaOferta) -> Bool in o.id == ofertaId })
    }

    /// Hasta cuántos boletos se pueden pedir: los libres de la zona (el servidor vende lo nuevo ANTES de liberar lo de antes).
    private var maximoDeBoletos: Int {
        let libres: Int = ofertaElegida?.libres ?? 50
        return max(1, min(50, libres))
    }

    private var claveActual: String {
        return (ofertaId ?? "") + "|" + String(cantidad) + "|" + pago.rawValue
    }

    /// El total nuevo, solo si se pidió para lo que está elegido ahora (no el de una elección anterior).
    private var totalNuevo: Double? {
        return claveCotizada == claveActual ? cotizado : nil
    }

    private var diferencia: Double? {
        guard let totalNuevo else { return nil }
        return TaquillaCambioReglas.diferencia(nuevo: totalNuevo, anterior: contexto.venta.total)
    }

    private var puedeConfirmar: Bool {
        return TaquillaCambioReglas.puedeConfirmar(
            ofertaId: ofertaId, ofertaActualId: contexto.origen.ofertaActualId,
            cantidad: cantidad, cantidadActual: contexto.venta.boletos,
            pin: pin, cotizado: totalNuevo != nil
        )
    }

    // MARK: Formulario

    private func formulario(_ colores: BtColores) -> some View {
        ScrollViewReader { (proxy: ScrollViewProxy) in
            ScrollView {
                VStack(alignment: .leading, spacing: BtEspacio.s5) {
                    Text("Cambiar boletos")
                        .v4Rol(BtLetra.headline)
                        .foregroundStyle(colores.text1)
                        .accessibilityAddTraits(.isHeader)
                    resumen(colores)
                    Text("Se venden los boletos nuevos y se anula esta venta. Necesita el PIN del gerente.")
                        .v4Rol(BtLetra.body)
                        .foregroundStyle(colores.text2)
                        .fixedSize(horizontal: false, vertical: true)
                    zonas(colores)
                    cantidadDeBoletos(colores)
                    formasDePago(colores)
                    diferenciaDelCambio(colores)
                    CampoBT(
                        titulo: "PIN de gerente", texto: $pin, marcador: "PIN", teclado: .numberPad,
                        mayusculas: .never, corregir: false, segura: true, tamano: 17
                    )
                    if let aviso {
                        BannerAviso(texto: aviso, tipo: .error, tamano: 16)
                    }
                    TaquillaMarcaDeFin()
                }
                .padding(BtEspacio.margen)
                .frame(maxWidth: 560, alignment: .leading)
                .frame(maxWidth: .infinity)
            }
            .scrollDismissesKeyboard(.interactively)
            .desplazaAlAbrirElTeclado(proxy)
        }
        .safeAreaInset(edge: .bottom, spacing: 0) { barra }
        // Con letra grande el texto se desplazaba por debajo del reloj.
        .scrimBarraEstado()
    }

    private func resumen(_ colores: BtColores) -> some View {
        let venta: TaquillaVentaParaAnular = contexto.venta
        return VStack(alignment: .leading, spacing: BtEspacio.s2) {
            TaquillaFilaDato(titulo: "Folio", valor: venta.folio, codigo: true)
            TaquillaFilaDato(
                titulo: venta.boletos == 1 ? "1 boleto" : "\(venta.boletos) boletos",
                valor: Formato.moneda(venta.total, centavos: true), resaltar: true
            )
            if let metodo = venta.metodo {
                TaquillaFilaDato(titulo: "Pagó con", valor: metodo)
            }
        }
        .padding(BtEspacio.s4)
        .background(colores.surface2, in: RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous).stroke(colores.hairline, lineWidth: 1))
    }

    // MARK: Zona, cantidad y pago

    private func zonas(_ colores: BtColores) -> some View {
        VStack(alignment: .leading, spacing: BtEspacio.s2) {
            Text("Pasar a")
                .v4Rol(BtLetra.overline)
                .foregroundStyle(colores.text2)
            ForEach(ofertas) { (oferta: TaquillaOferta) in
                let esLaActual: Bool = oferta.id == contexto.origen.ofertaActualId
                let libre: Bool = !oferta.agotada || esLaActual
                opcion(
                    titulo: esLaActual ? oferta.nombre + " (la de antes)" : oferta.nombre,
                    detalle: detalleDeZona(oferta),
                    elegida: oferta.id == ofertaId,
                    habilitada: libre
                ) {
                    ofertaId = oferta.id
                    cantidad = min(cantidad, max(1, oferta.libres ?? 50))
                }
            }
        }
    }

    private func detalleDeZona(_ oferta: TaquillaOferta) -> String {
        if oferta.agotada { return "Agotada" }
        let precio: String = Formato.moneda(oferta.precio)
        if let libres = oferta.libres { return "\(precio) · quedan \(libres)" }
        return precio
    }

    private func cantidadDeBoletos(_ colores: BtColores) -> some View {
        HStack(spacing: BtEspacio.s3) {
            Text("Boletos")
                .v4Rol(BtLetra.bodyStrong)
                .foregroundStyle(colores.text1)
                .frame(maxWidth: .infinity, alignment: .leading)
            TaquillaContador(
                valor: cantidad, minimo: 1, maximo: maximoDeBoletos, lado: 52, tamanoCifra: 32, nombre: "Boletos",
                espacio: 10, anchoCifra: 44
            ) { (nueva: Int) in
                cantidad = nueva
            }
        }
    }

    private func formasDePago(_ colores: BtColores) -> some View {
        VStack(alignment: .leading, spacing: BtEspacio.s2) {
            Text("Cómo se paga lo nuevo")
                .v4Rol(BtLetra.overline)
                .foregroundStyle(colores.text2)
            ForEach(TaquillaPagoCambio.allCases) { (forma: TaquillaPagoCambio) in
                opcion(titulo: forma.titulo, detalle: nil, elegida: forma == pago, habilitada: true) {
                    pago = forma
                }
            }
        }
    }

    /// Una fila elegible (zona o forma de pago): la elegida va en dorado, con su palomita.
    private func opcion(
        titulo: String, detalle: String?, elegida: Bool, habilitada: Bool, accion: @escaping () -> Void
    ) -> some View {
        let colores: BtColores = piel.bt
        return Button(action: accion) {
            HStack(spacing: BtEspacio.s3) {
                IconoBT(elegida ? "ph_check_circle" : "ph_circle", tam: 22, relleno: elegida)
                    .foregroundStyle(elegida ? colores.goldText : colores.text2)
                VStack(alignment: .leading, spacing: 2) {
                    Text(titulo)
                        .v4Rol(BtLetra.body)
                        .foregroundStyle(colores.text1)
                        .multilineTextAlignment(.leading)
                    if let detalle {
                        Text(detalle)
                            .v4Rol(BtLetra.callout)
                            .foregroundStyle(colores.text2)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .padding(.horizontal, BtEspacio.s4)
            .padding(.vertical, BtEspacio.s2)
            .frame(minHeight: BtTamano.fila)
            .background(
                elegida ? colores.goldWash : colores.surface2,
                in: RoundedRectangle(cornerRadius: BtRadio.sm, style: .continuous)
            )
            .overlay(
                RoundedRectangle(cornerRadius: BtRadio.sm, style: .continuous)
                    .stroke(elegida ? colores.gold : colores.hairline, lineWidth: elegida ? 1.25 : 1)
            )
            .opacity(habilitada ? 1 : 0.5)
            .contentShape(Rectangle())
        }
        .buttonStyle(EstiloPresionado())
        .disabled(!habilitada)
        .accessibilityLabel(detalle.map { (d: String) -> String in titulo + ", " + d } ?? titulo)
        .accessibilityAddTraits(elegida ? AccessibilityTraits([.isSelected, .isButton]) : AccessibilityTraits.isButton)
    }

    // MARK: Diferencia

    /// Lo que cuesta lo nuevo, contra lo de antes, y lo que se hace con el dinero. Sin elegir otra cosa, no hay nada que calcular.
    private func diferenciaDelCambio(_ colores: BtColores) -> some View {
        VStack(alignment: .leading, spacing: BtEspacio.s2) {
            TaquillaFilaDato(titulo: "Total de antes", valor: Formato.moneda(contexto.venta.total, centavos: true))
            if let totalNuevo {
                TaquillaFilaDato(titulo: "Total nuevo", valor: Formato.moneda(totalNuevo, centavos: true))
            } else if cotizando {
                HStack(spacing: BtEspacio.s2) {
                    ProgressView()
                    Text("Calculando el total nuevo…")
                        .v4Rol(BtLetra.body)
                        .foregroundStyle(colores.text2)
                }
            } else if let avisoCotizacion {
                BannerAviso(texto: avisoCotizacion, tipo: .aviso, tamano: 16)
            }
            if let diferencia {
                Rectangle().fill(colores.hairline).frame(height: 1).accessibilityHidden(true)
                TaquillaFilaDato(
                    titulo: TaquillaCambioReglas.rotuloDeDiferencia(diferencia),
                    valor: Formato.moneda(abs(diferencia), centavos: true), resaltar: true
                )
                Text(TaquillaCambioReglas.textoDeDiferencia(diferencia, pago: pago))
                    .v4Rol(BtLetra.bodyStrong)
                    .foregroundStyle(colores.text1)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier("taquilla.cambio.diferencia")
            }
        }
        .padding(BtEspacio.s4)
        .background(colores.surface2, in: RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous).stroke(colores.hairline, lineWidth: 1))
    }

    private var barra: some View {
        TaquillaBarraInferior(enFilaApaisado: true) {
            BotonBT(
                titulo: "Hacer el cambio", estilo: .primario, icono: "ph_arrows_left_right", cargando: cambiando,
                alto: BtTamano.botonQuiosco
            ) {
                cambiar()
            }
            .disabled(!puedeConfirmar)
            .accessibilityIdentifier("taquilla.cambio.confirmar")
            // Del mismo alto y ancho que «Hacer el cambio» (igual que «No anular»).
            BotonBT(titulo: "No cambiar", estilo: .secundario, alto: BtTamano.botonQuiosco) { cerrar() }
                .disabled(cambiando)
                .accessibilityIdentifier("taquilla.cambio.cancelar")
        }
    }

    // MARK: Resultado

    private func resultado(_ colores: BtColores, _ hecho: TaquillaCambioHecho) -> some View {
        let diferenciaReal: Double = TaquillaCambioReglas.diferencia(nuevo: hecho.nueva.total, anterior: hecho.totalAnterior)
        return VStack(spacing: BtEspacio.s5) {
            Spacer(minLength: BtEspacio.s7)
            IconoBT("ph_check_circle", tam: 56, relleno: true)
                .foregroundStyle(colores.success)
            Text("Cambio hecho")
                .v4Rol(BtLetra.headline)
                .foregroundStyle(colores.text1)
                .accessibilityAddTraits(.isHeader)
            VStack(spacing: BtEspacio.s2) {
                TaquillaFilaDato(titulo: "Folio nuevo", valor: TaquillaFolio.legible(hecho.nueva.folio), codigo: true)
                TaquillaFilaDato(titulo: "Antes", valor: Formato.moneda(hecho.totalAnterior, centavos: true))
                TaquillaFilaDato(titulo: "Ahora", valor: Formato.moneda(hecho.nueva.total, centavos: true), resaltar: true)
            }
            .padding(BtEspacio.s4)
            .background(colores.surface2, in: RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous).stroke(colores.hairline, lineWidth: 1))
            Text(TaquillaCambioReglas.textoDeDiferencia(diferenciaReal, pago: pago))
                .v4Rol(BtLetra.bodyStrong)
                .foregroundStyle(colores.text1)
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
            Text("Los boletos de antes ya no valen. Entrega los nuevos.")
                .v4Rol(BtLetra.body)
                .foregroundStyle(colores.text2)
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: BtEspacio.s5)
            BotonBT(titulo: "Listo", estilo: .primario, alto: BtTamano.botonQuiosco) { cerrar() }
                .accessibilityIdentifier("taquilla.cambio.listo")
        }
        .padding(BtEspacio.margen)
        .frame(maxWidth: 560)
        .frame(maxWidth: .infinity)
    }

    // MARK: Cotizar y cambiar

    /// Pide al servidor lo que cuesta lo nuevo (la misma cuenta del cobro: cargos, IVA y descuentos).
    private func cotizar() async {
        guard let servicio, let ofertaId, hecho == nil else { return }
        let clave: String = claveActual
        cotizando = true
        avisoCotizacion = nil
        do {
            let metodo: TaquillaMetodoPago = pago == .tarjeta ? TaquillaMetodoPago.tarjeta : TaquillaMetodoPago.efectivo
            let c: TaquillaCotizacion = try await servicio.cotizar(
                eventId: contexto.origen.eventId, offerId: ofertaId, cantidad: cantidad, tipos: [:], metodo: metodo
            )
            if Task.isCancelled { return }
            cotizado = c.total
            claveCotizada = clave
            cotizando = false
        } catch {
            if esCancelacion(error) || Task.isCancelled { return }
            cotizando = false
            avisoCotizacion = TaquillaErrores.aviso(error, porOmision: "No pudimos calcular el total nuevo. Inténtalo de nuevo.")
        }
    }

    private func cambiar() {
        guard !cambiando, let ofertaId else { return }
        guard let servicio, let sessionId, let terminalId else {
            aviso = "Abre la caja otra vez para poder hacer cambios."
            return
        }
        let pinActual: String = TaquillaComprador.soloDigitos(pin)
        let formaDePago: TaquillaPagoCambio = pago
        let boletos: Int = cantidad
        cambiando = true
        aviso = nil
        Task {
            do {
                let respuesta: TaquillaCambioHecho = try await servicio.cambiar(
                    orderId: contexto.venta.orderId, sessionId: sessionId, terminalId: terminalId, ofertaId: ofertaId,
                    cantidad: boletos, pago: formaDePago, pin: pinActual
                )
                pin = ""
                cambiando = false
                Haptica.exito()
                hecho = respuesta
                alCambiar(respuesta)
            } catch {
                pin = ""
                cambiando = false
                aviso = TaquillaCambioReglas.aviso(error)
            }
        }
    }
}

// MARK: Presentarla desde cualquier pantalla

private struct TaquillaHojaCambioModificador: ViewModifier {
    @Environment(\.piel) private var piel
    @Binding var contexto: TaquillaCambioContexto?
    let servicio: TaquillaServicio?
    let sessionId: String?
    let terminalId: String?
    let alCambiar: (TaquillaCambioHecho) -> Void

    func body(content: Content) -> some View {
        // Pantalla completa, igual que anular: pide el PIN del gerente y mueve dinero.
        content.fullScreenCover(item: $contexto) { (item: TaquillaCambioContexto) in
            TaquillaCambioHoja(
                contexto: item, servicio: servicio, sessionId: sessionId, terminalId: terminalId, alCambiar: alCambiar
            )
            .taquillaHoja(piel)
        }
    }
}

extension View {
    func hojaCambioDeBoletos(
        _ contexto: Binding<TaquillaCambioContexto?>,
        servicio: TaquillaServicio?,
        sessionId: String?,
        terminalId: String?,
        alCambiar: @escaping (TaquillaCambioHecho) -> Void
    ) -> some View {
        modifier(
            TaquillaHojaCambioModificador(
                contexto: contexto, servicio: servicio, sessionId: sessionId, terminalId: terminalId, alCambiar: alCambiar
            )
        )
    }
}
