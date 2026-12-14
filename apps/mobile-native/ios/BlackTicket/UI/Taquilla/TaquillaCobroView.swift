import SwiftUI

/// Hoja de cobro: el importe enorme, de dónde sale (+ cargo + IVA) y un solo botón grande abajo.
/// La forma de pago ya se eligió en la barra de la venta: aquí solo se confirma.
///
/// - Efectivo: «Exacto» viene marcado (dos toques en total). Total, «¿Con cuánto paga?» y Cambio se ven sin desplazar;
///   con el teléfono acostado la hoja se parte en dos columnas (Total y Cambio a la izquierda, los montos a la
///   derecha). «Otro monto» sin monto tecleado deja el botón apagado.
/// - Tarjeta: se cobra en la terminal del banco; el botón dice el monto («Registrar cobro de $630.00 aprobado») y antes
///   de registrar se pide confirmar el monto de la terminal. Se puede anotar la referencia.
/// - Mixto: lo que se paga en efectivo; el resto va con tarjeta, con la misma confirmación del monto en tarjeta.
/// - Cortesía: sin cobro, ya autorizada con el PIN del gerente.
///
/// Mientras se envía, la hoja no se puede cerrar con el dedo.
@MainActor
struct TaquillaCobroHoja: View {
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar
    /// Teléfono acostado: poca altura, la hoja usa dos columnas y fichas de 52 pt.
    @Environment(\.verticalSizeClass) private var claseVertical
    let modelo: TaquillaVenderModelo

    @State private var recibidoTexto = ""
    @State private var otroMonto = false
    @State private var confirmarSalida = false
    @State private var confirmarMonto = false

    private var compacto: Bool { return claseVertical == .compact }

    private var metodo: TaquillaMetodoPago { return modelo.metodoEfectivo }
    /// Lo que se cobra: cero en cortesía.
    private var total: Double { return modelo.totalACobrar ?? 0 }
    /// Lo que valen los boletos, aunque sean cortesía.
    private var valorDeLosBoletos: Double { return modelo.cotizacion?.total ?? 0 }

    var body: some View {
        Group {
            if let cobro = modelo.cobrado {
                TaquillaExitoView(
                    cobro: cobro,
                    total: modelo.totalCobrado,
                    metodo: modelo.metodoCobrado,
                    cambio: modelo.cambioEntregado,
                    aviso: modelo.avisoTotal,
                    efectivoMixto: modelo.efectivoMixtoCobrado,
                    referencia: modelo.referenciaCobrada
                ) {
                    modelo.nuevaVenta()
                    cerrar()
                }
            } else {
                formulario
            }
        }
        .background(piel.fondo.ignoresSafeArea())
        .presentationDetents([.large])
        .presentationDragIndicator(.visible)
        .interactiveDismissDisabled(modelo.cobrando || modelo.cobrado != nil)
        .confirmationDialog(
            "¿Salir con el cobro sin confirmar?",
            isPresented: $confirmarSalida,
            titleVisibility: .visible
        ) {
            Button("Seguir intentando", role: .cancel) {}
            Button("Salir de todos modos", role: .destructive) {
                modelo.cancelarCobro()
                cerrar()
            }
        } message: {
            Text("Puede que el cobro sí haya llegado. Revisa el Corte antes de cobrar de nuevo.")
        }
        .alert(
            TaquillaTextos.preguntaMontoTarjeta(monto: montoEnTerminal),
            isPresented: $confirmarMonto
        ) {
            Button(TaquillaTextos.confirmarMontoTarjeta(monto: montoEnTerminal)) {
                enviar()
            }
            Button(TaquillaTextos.revisarMonto, role: .cancel) {}
        } message: {
            Text(detalleDeMonto)
        }
    }

    /// Lo que debe haber aprobado la terminal: todo el total con tarjeta; en el pago mixto, solo la parte de tarjeta.
    private var montoEnTerminal: Double {
        if metodo == .mixto {
            return TaquillaMixto.tarjeta(total: total, efectivoTexto: modelo.efectivoMixtoTexto)
        }
        return total
    }

    private var detalleDeMonto: String {
        if metodo == .mixto {
            let efectivo = TaquillaDinero.efectivoDeMixto(total: total, tecleado: modelo.efectivoMixtoTexto)
            return "Efectivo " + Formato.moneda(efectivo) + " y tarjeta " + Formato.moneda(montoEnTerminal) + ". "
                + TaquillaTextos.detalleMontoTarjeta
        }
        return TaquillaTextos.detalleMontoTarjeta
    }

    // MARK: Formulario

    private var formulario: some View {
        Group {
            if compacto {
                dosColumnas
            } else {
                ScrollView {
                    VStack(spacing: 14) {
                        resumen
                        seccionMetodo(cambioAparte: false)
                        avisoDelCobro
                    }
                    .padding(16)
                    .columnaCentrada(maximo: MedidasEquipo.perfilMax)
                }
            }
        }
        .scrollDismissesKeyboard(.interactively)
        .safeAreaInset(edge: .bottom, spacing: 0) { barraConfirmar }
    }

    /// Teléfono acostado: el Total y el Cambio quedan fijos a la izquierda; los montos (y el teclado de «Otro monto»)
    /// se desplazan a la derecha. Así, antes de confirmar, siempre se ven el total y el cambio (TQ-08).
    private var dosColumnas: some View {
        HStack(alignment: .top, spacing: 0) {
            ScrollView {
                VStack(spacing: 12) {
                    resumen
                    if metodo == .efectivo {
                        filaCambio(TaquillaDinero.calcularCambio(total: total, recibidoTexto: recibidoTexto))
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .tarjeta(piel)
                    }
                    avisoDelCobro
                }
                .padding(16)
            }
            .frame(maxWidth: .infinity)
            Rectangle().fill(piel.borde).frame(width: 1)
            ScrollView {
                seccionMetodo(cambioAparte: true)
                    .padding(16)
            }
            .frame(maxWidth: .infinity)
        }
    }

    @ViewBuilder
    private var avisoDelCobro: some View {
        if let aviso = modelo.avisoCobro {
            BannerAviso(texto: aviso, tipo: modelo.hayCobroSinConfirmar ? .aviso : .error, tamano: 17)
        }
    }

    private var resumen: some View {
        VStack(spacing: 4) {
            Text(metodo == .cortesia ? "Valor de los boletos" : "Total a cobrar")
                .font(Tipografia.texto(19, .semibold))
                .foregroundStyle(piel.tintaSuave)
            Text(Formato.moneda(metodo == .cortesia ? valorDeLosBoletos : total))
                .font(Tipografia.cifra(compacto ? 44 : 60))
                .foregroundStyle(piel.tinta)
                .lineLimit(1)
                .minimumScaleFactor(0.5)
            if metodo == .cortesia {
                Text("Se cobra \(Formato.moneda(0))")
                    .font(Tipografia.texto(21, .bold))
                    .foregroundStyle(piel.exito)
            } else if let c = modelo.cotizacion {
                Text(c.desglose)
                    .font(Tipografia.texto(17))
                    .foregroundStyle(piel.tintaSuave)
                    .multilineTextAlignment(.center)
            }
            Text(descripcion)
                .font(Tipografia.texto(17))
                .foregroundStyle(piel.tintaSuave)
                .multilineTextAlignment(.center)
        }
        .frame(maxWidth: .infinity)
        .padding(.top, compacto ? 0 : 12)
        .accessibilityElement(children: .combine)
    }

    private var descripcion: String {
        let titulo: String = modelo.funcion?.titulo ?? ""
        if titulo.isEmpty { return modelo.resumenVenta }
        return modelo.resumenVenta + " · " + titulo
    }

    @ViewBuilder
    private func seccionMetodo(cambioAparte: Bool) -> some View {
        switch metodo {
        case .efectivo:
            seccionEfectivo(cambioAparte: cambioAparte)
        case .tarjeta:
            seccionTarjeta
        case .mixto:
            seccionMixto
        case .cortesia:
            seccionCortesia
        }
    }

    // MARK: Efectivo

    private var columnasFichas: [GridItem] {
        return [GridItem(.adaptive(minimum: 96), spacing: 8)]
    }

    /// `cambioAparte`: el Cambio ya se muestra en otra columna (teléfono acostado) y aquí no se repite.
    /// El Cambio va ANTES del teclado de «Otro monto»: con el teclado abierto sigue a la vista.
    private func seccionEfectivo(cambioAparte: Bool) -> some View {
        let cambio = TaquillaDinero.calcularCambio(total: total, recibidoTexto: recibidoTexto)
        let opciones = TaquillaDinero.opcionesEfectivoRapido(total: total)
        return VStack(alignment: .leading, spacing: 12) {
            Text("¿Con cuánto paga?")
                .font(Tipografia.texto(17, .semibold))
                .foregroundStyle(piel.tintaSuave)
            LazyVGrid(columns: columnasFichas, spacing: 8) {
                ForEach(opciones, id: \.self) { valor in
                    TaquillaFicha(titulo: etiqueta(de: valor), activa: fichaActiva(valor), alto: compacto ? 52 : 64) {
                        elegirEfectivo(valor)
                    }
                }
                TaquillaFicha(titulo: "Otro monto", activa: otroMonto, alto: compacto ? 52 : 64) {
                    otroMonto = true
                    recibidoTexto = ""
                }
            }
            if otroMonto {
                Text(TaquillaDinero.montoTecleado(recibidoTexto))
                    .font(Tipografia.cifra(compacto ? 36 : 44))
                    .foregroundStyle(piel.tinta)
                    .lineLimit(1)
                    .minimumScaleFactor(0.6)
                    .accessibilityLabel("Recibido: \(recibidoTexto.isEmpty ? "cero" : recibidoTexto) pesos")
            }
            if !cambioAparte {
                filaCambio(cambio)
            }
            if otroMonto {
                TaquillaTeclado(texto: $recibidoTexto, alturaTecla: compacto ? 56 : 64)
            }
        }
        .tarjeta(piel)
    }

    private func esExacta(_ valor: Double) -> Bool {
        return abs(valor - TaquillaDinero.redondear2(total)) < 0.005
    }

    private func etiqueta(de valor: Double) -> String {
        return esExacta(valor) ? "Exacto" : TaquillaDinero.billete(valor)
    }

    private func fichaActiva(_ valor: Double) -> Bool {
        if otroMonto { return false }
        if esExacta(valor) { return recibidoTexto.isEmpty }
        return recibidoTexto == TaquillaDinero.textoDeMonto(valor)
    }

    private func elegirEfectivo(_ valor: Double) {
        otroMonto = false
        recibidoTexto = esExacta(valor) ? "" : TaquillaDinero.textoDeMonto(valor)
    }

    private func filaCambio(_ c: TaquillaCambio) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            if c.suficiente {
                Text("Cambio")
                    .font(Tipografia.texto(19, .semibold))
                    .foregroundStyle(piel.tintaSuave)
                Text(Formato.moneda(c.cambio))
                    .font(Tipografia.cifra(compacto ? 40 : 52))
                    .foregroundStyle(c.cambio > 0 ? piel.exito : piel.tinta)
                    .lineLimit(1)
                    .minimumScaleFactor(0.6)
            } else {
                Text("Faltan")
                    .font(Tipografia.texto(19, .semibold))
                    .foregroundStyle(piel.peligro)
                Text(Formato.moneda(c.falta))
                    .font(Tipografia.cifra(compacto ? 40 : 52))
                    .foregroundStyle(piel.peligro)
                    .lineLimit(1)
                    .minimumScaleFactor(0.6)
            }
        }
        .accessibilityElement(children: .combine)
    }

    // MARK: Tarjeta

    private var enlaceReferencia: Binding<String> {
        return Binding<String>(
            get: { modelo.referenciaTarjeta },
            set: { modelo.referenciaTarjeta = String($0.prefix(24)) }
        )
    }

    private var campoReferencia: some View {
        CampoBT(
            titulo: "Referencia (opcional)",
            texto: enlaceReferencia,
            marcador: "Últimos 4 o autorización",
            teclado: .asciiCapable,
            mayusculas: .characters,
            corregir: false,
            ayuda: TaquillaTextos.ayudaReferencia(aparato: TextosSalida.aparatoActual()),
            tamano: 19
        )
    }

    private var seccionTarjeta: some View {
        VStack(alignment: .leading, spacing: 12) {
            BannerAviso(
                texto: TaquillaTextos.avisoTarjeta(total: total),
                tipo: .info,
                tamano: 17
            )
            campoReferencia
        }
        .tarjeta(piel)
    }

    // MARK: Mixto

    private var enlaceMixto: Binding<String> {
        return Binding<String>(
            get: { modelo.efectivoMixtoTexto },
            set: { modelo.efectivoMixtoTexto = $0 }
        )
    }

    private var seccionMixto: some View {
        let efectivo = TaquillaDinero.efectivoDeMixto(total: total, tecleado: modelo.efectivoMixtoTexto)
        let tarjeta = TaquillaMixto.tarjeta(total: total, efectivoTexto: modelo.efectivoMixtoTexto)
        return VStack(alignment: .leading, spacing: 12) {
            Text("¿Cuánto paga en efectivo?")
                .font(Tipografia.texto(17, .semibold))
                .foregroundStyle(piel.tintaSuave)
            Text(TaquillaDinero.montoTecleado(modelo.efectivoMixtoTexto))
                .font(Tipografia.cifra(44))
                .foregroundStyle(piel.tinta)
                .lineLimit(1)
                .minimumScaleFactor(0.6)
                .accessibilityLabel("Efectivo: \(modelo.efectivoMixtoTexto.isEmpty ? "cero" : modelo.efectivoMixtoTexto) pesos")
            TaquillaTeclado(texto: enlaceMixto, alturaTecla: compacto ? 56 : 64)
            VStack(spacing: 8) {
                TaquillaFilaDato(titulo: "Efectivo", valor: Formato.moneda(efectivo))
                TaquillaFilaDato(titulo: "Tarjeta (el resto)", valor: Formato.moneda(tarjeta))
            }
            if let falta = modelo.faltaParaCobrar {
                Text(falta)
                    .font(Tipografia.texto(17, .semibold))
                    .foregroundStyle(piel.aviso)
            }
            campoReferencia
        }
        .tarjeta(piel)
    }

    // MARK: Cortesía

    private var seccionCortesia: some View {
        let motivo = (modelo.cortesia?.motivo ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        return VStack(alignment: .leading, spacing: 12) {
            BannerAviso(
                texto: "Motivo: \(motivo.isEmpty ? "sin motivo" : motivo). Queda registrada con tu nombre y el PIN del gerente.",
                tipo: .info,
                tamano: 17
            )
        }
        .tarjeta(piel)
    }

    // MARK: Botón

    private var puedeConfirmar: Bool {
        if modelo.cobrando || modelo.cotizacion == nil { return false }
        switch metodo {
        case .efectivo:
            return TaquillaEfectivo.puedeConfirmar(total: total, recibidoTexto: recibidoTexto, otroMonto: otroMonto)
        case .tarjeta:
            return true
        case .mixto:
            return modelo.faltaParaCobrar == nil
        case .cortesia:
            return modelo.cortesia != nil
        }
    }

    private var tituloConfirmar: String {
        if modelo.hayCobroSinConfirmar { return "Reintentar cobro" }
        switch metodo {
        case .efectivo: return "Confirmar cobro \(Formato.moneda(total))"
        case .tarjeta: return TaquillaTextos.cobroTarjeta(total: total)
        case .mixto: return TaquillaTextos.cobroMixto(tarjeta: montoEnTerminal)
        case .cortesia: return "Registrar cortesía"
        }
    }

    private var barraConfirmar: some View {
        TaquillaBarraInferior(enFilaApaisado: true) {
            BotonPrincipal(
                titulo: tituloConfirmar,
                icono: modelo.hayCobroSinConfirmar ? "arrow.clockwise" : "checkmark.circle.fill",
                cargando: modelo.cobrando,
                alto: compacto ? 56 : 64,
                tamano: 19
            ) {
                tocarConfirmar()
            }
            .disabled(!puedeConfirmar)
            .accessibilityIdentifier("taquilla.cobro.confirmar")
            BotonTexto(titulo: "Volver a la venta", color: piel.tintaSuave, tamano: 17) {
                salir()
            }
            .disabled(modelo.cobrando)
        }
    }

    /// Con tarjeta (y con el pago mixto) el primer toque pide confirmar el monto de la terminal; el reintento de un
    /// cobro que ya se confirmó no lo vuelve a pedir.
    private func tocarConfirmar() {
        if modelo.hayCobroSinConfirmar {
            enviar()
            return
        }
        switch metodo {
        case .tarjeta, .mixto:
            confirmarMonto = true
        case .efectivo, .cortesia:
            enviar()
        }
    }

    private func enviar() {
        let recibido = recibidoTexto
        Task {
            await modelo.cobrar(recibidoTexto: recibido)
        }
    }

    private func salir() {
        if modelo.hayCobroSinConfirmar {
            confirmarSalida = true
        } else {
            modelo.cancelarCobro()
            cerrar()
        }
    }
}

// MARK: Autorizar con el PIN del gerente

/// Cortesía o código de descuento: piden el PIN del gerente ANTES de aplicarse. El PIN solo vive en esta hoja
/// (y en la venta, si es cortesía): no se guarda en ningún lado.
@MainActor
struct TaquillaAutorizarHoja: View {
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar
    let modelo: TaquillaVenderModelo
    let tipo: TaquillaAutorizacion

    @State private var pin = ""
    @State private var motivo = ""
    @State private var codigo = ""

    private var titulo: String {
        return tipo == .cortesia ? "DAR UNA CORTESÍA" : "CÓDIGO DE DESCUENTO"
    }

    private var explicacion: String {
        switch tipo {
        case .cortesia:
            return "La venta sale sin cobro. Necesita el PIN del gerente y queda registrada a tu nombre."
        case .codigo:
            return "Escribe el código y el PIN del gerente. El descuento lo calcula el servidor."
        }
    }

    private var tituloBoton: String {
        return tipo == .cortesia ? "Autorizar cortesía" : "Aplicar código"
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Text(titulo)
                    .font(Tipografia.titulo(30))
                    .foregroundStyle(piel.tinta)
                    .accessibilityAddTraits(.isHeader)
                Text(explicacion)
                    .font(Tipografia.texto(17))
                    .foregroundStyle(piel.tintaSuave)
                if tipo == .codigo {
                    CampoBT(
                        titulo: "Código",
                        texto: $codigo,
                        marcador: "Ej. PRENSA20",
                        mayusculas: .characters,
                        corregir: false,
                        tamano: 19
                    )
                }
                CampoBT(
                    titulo: "PIN de gerente",
                    texto: $pin,
                    marcador: "PIN",
                    teclado: .numberPad,
                    mayusculas: .never,
                    corregir: false,
                    segura: true,
                    tamano: 19
                )
                if tipo == .cortesia {
                    CampoBT(
                        titulo: "Motivo (opcional)",
                        texto: $motivo,
                        marcador: "Prensa, patrocinio, invitado…",
                        tamano: 19
                    )
                }
                if let error = modelo.errorAutorizar {
                    BannerAviso(texto: error, tipo: .error, tamano: 17)
                }
            }
            .padding(16)
        }
        .scrollDismissesKeyboard(.interactively)
        .background(piel.fondo.ignoresSafeArea())
        .safeAreaInset(edge: .bottom, spacing: 0) { barra }
        .presentationDetents([.large])
        .presentationDragIndicator(.visible)
        .interactiveDismissDisabled(modelo.verificandoPin)
        .onAppear { modelo.limpiarErrorAutorizar() }
    }

    private var barra: some View {
        TaquillaBarraInferior(enFilaApaisado: true) {
            BotonPrincipal(
                titulo: tituloBoton,
                icono: "lock.open.fill",
                cargando: modelo.verificandoPin,
                alto: 64,
                tamano: 19
            ) {
                autorizar()
            }
            BotonTexto(titulo: "Cancelar", color: piel.tintaSuave, tamano: 17) {
                cerrar()
            }
            .disabled(modelo.verificandoPin)
        }
    }

    private func autorizar() {
        let pinActual = pin
        let razon = motivo
        let codigoActual = codigo
        Task {
            let listo = await modelo.autorizar(tipo, pin: pinActual, motivo: razon, codigo: codigoActual)
            if listo {
                pin = ""
                Haptica.exito()
                cerrar()
            } else {
                pin = ""
            }
        }
    }
}

// MARK: Cobro hecho

/// Pantalla de éxito: lo que hay que entregar a la persona (cambio) en letra enorme, el folio y cómo se pagó.
@MainActor
struct TaquillaExitoView: View {
    @Environment(\.piel) private var piel
    let cobro: TaquillaCobro
    let total: Double
    let metodo: TaquillaMetodoPago
    let cambio: Double?
    let aviso: String?
    /// Pago mixto: la parte que se pagó en efectivo.
    var efectivoMixto: Double? = nil
    /// Referencia de la terminal bancaria, si se anotó.
    var referencia: String? = nil
    let nuevaVenta: () -> Void

    var body: some View {
        ScrollView {
            VStack(spacing: 14) {
                Image(systemName: "checkmark.circle.fill")
                    .font(.system(size: 76))
                    .foregroundStyle(piel.exito)
                    .padding(.top, 24)
                    .accessibilityHidden(true)
                // Las cifras grandes son de tamaño fijo: ya son enormes y con la letra del sistema se saldrían de la hoja.
                Text(metodo == .cortesia ? "CORTESÍA" : "COBRADO")
                    .font(Tipografia.fijo(34, .heavy, condensada: true))
                    .foregroundStyle(piel.tinta)
                    .accessibilityAddTraits(.isHeader)
                if metodo != .cortesia {
                    Text(Formato.moneda(total))
                        .font(Tipografia.fijo(56).monospacedDigit())
                        .foregroundStyle(piel.tinta)
                        .lineLimit(1)
                        .minimumScaleFactor(0.5)
                }
                cuadroCambio
                if let aviso {
                    BannerAviso(texto: aviso, tipo: .aviso, tamano: 17)
                }
                detalle
            }
            .padding(16)
            // En iPad el contenido no se estira de lado a lado: queda centrado y legible (600 pt).
            .columnaCentrada()
        }
        .safeAreaInset(edge: .bottom, spacing: 0) {
            TaquillaBarraInferior {
                BotonPrincipal(titulo: "Nueva venta", icono: "plus.circle.fill", alto: 64, tamano: 19) {
                    nuevaVenta()
                }
            }
        }
    }

    @ViewBuilder
    private var cuadroCambio: some View {
        if let c = cambio, c > 0 {
            VStack(spacing: 2) {
                Text("Entrega de cambio")
                    .font(Tipografia.texto(19, .semibold))
                    .foregroundStyle(piel.tintaSuave)
                Text(Formato.moneda(c))
                    .font(Tipografia.fijo(68).monospacedDigit())
                    .foregroundStyle(piel.exito)
                    .lineLimit(1)
                    .minimumScaleFactor(0.5)
            }
            .tarjeta(piel)
            .accessibilityElement(children: .combine)
        }
    }

    private var detalle: some View {
        VStack(spacing: 8) {
            if !cobro.folio.isEmpty {
                TaquillaFilaDato(titulo: "Folio", valor: cobro.folio)
            }
            if cobro.boletos > 0 {
                TaquillaFilaDato(titulo: "Boletos", valor: cobro.boletos == 1 ? "1 boleto" : "\(cobro.boletos) boletos")
            }
            TaquillaFilaDato(titulo: "Pago", valor: metodo.etiqueta)
            if metodo == .mixto, let efectivo = efectivoMixto {
                TaquillaFilaDato(titulo: "En efectivo", valor: Formato.moneda(efectivo))
                TaquillaFilaDato(
                    titulo: "Con tarjeta",
                    valor: Formato.moneda(TaquillaDinero.redondear2(max(0, total - efectivo)))
                )
            }
            if let referencia, !referencia.isEmpty {
                TaquillaFilaDato(titulo: "Referencia", valor: referencia)
            }
        }
        .tarjeta(piel)
    }
}
