import SwiftUI

/// Hoja de cobro: el importe enorme, la forma de pago y un solo botón grande abajo.
/// El efectivo con campo vacío cuenta como «importe exacto» (dos toques en total).
/// Mientras se envía, la hoja no se puede cerrar con el dedo.
@MainActor
struct TaquillaCobroHoja: View {
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar
    let modelo: TaquillaVenderModelo

    @State private var recibidoTexto = ""
    @State private var otroMonto = false
    // El PIN solo vive aquí, en memoria de esta hoja: no se guarda ni se registra en ningún lado.
    @State private var pin = ""
    @State private var motivo = ""
    @State private var confirmarSalida = false

    private var total: Double { return modelo.totalACobrar ?? 0 }

    var body: some View {
        Group {
            if let cobro = modelo.cobrado {
                TaquillaExitoView(
                    cobro: cobro,
                    total: modelo.totalCobrado,
                    metodo: modelo.metodo,
                    cambio: modelo.cambioEntregado,
                    aviso: modelo.avisoTotal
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
        .onChange(of: modelo.pinFallo) { _, nuevo in
            if nuevo == .invalido { pin = "" }
        }
        .onChange(of: modelo.cobrado) { _, _ in
            pin = ""
        }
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
    }

    // MARK: Formulario

    private var formulario: some View {
        ScrollView {
            VStack(spacing: 14) {
                resumen
                selectorMetodo
                seccionMetodo
                if let aviso = modelo.avisoCobro {
                    BannerAviso(texto: aviso, tipo: modelo.hayCobroSinConfirmar ? .aviso : .error, tamano: 17)
                }
            }
            .padding(16)
        }
        .scrollDismissesKeyboard(.interactively)
        .safeAreaInset(edge: .bottom, spacing: 0) { barraConfirmar }
    }

    private var resumen: some View {
        VStack(spacing: 4) {
            Text(modelo.metodo == .cortesia ? "Cortesía, sin cobro" : "Total a cobrar")
                .font(Tipografia.texto(19, .semibold))
                .foregroundStyle(piel.tintaSuave)
            Text(Formato.moneda(total))
                .font(Tipografia.cifra(60))
                .foregroundStyle(piel.tinta)
                .lineLimit(1)
                .minimumScaleFactor(0.5)
            Text(descripcion)
                .font(Tipografia.texto(17))
                .foregroundStyle(piel.tintaSuave)
                .multilineTextAlignment(.center)
        }
        .frame(maxWidth: .infinity)
        .padding(.top, 12)
        .accessibilityElement(children: .combine)
    }

    private var descripcion: String {
        let titulo: String = modelo.funcion?.titulo ?? ""
        if titulo.isEmpty { return modelo.resumenVenta }
        return modelo.resumenVenta + " · " + titulo
    }

    // MARK: Forma de pago

    private var bloqueado: Bool {
        return modelo.hayCobroSinConfirmar || modelo.cobrando
    }

    private var selectorMetodo: some View {
        HStack(spacing: 8) {
            ForEach(TaquillaMetodoPago.allCases) { metodo in
                botonMetodo(metodo)
            }
        }
    }

    private func botonMetodo(_ metodo: TaquillaMetodoPago) -> some View {
        let activo = metodo == modelo.metodo
        return Button {
            modelo.metodo = metodo
        } label: {
            VStack(spacing: 4) {
                Image(systemName: metodo.icono)
                    .font(.system(size: 24, weight: .semibold))
                Text(metodo.etiqueta)
                    .font(Tipografia.texto(17, .semibold))
            }
            .foregroundStyle(activo ? piel.sobreAcento : piel.tinta)
            .frame(maxWidth: .infinity, minHeight: 72)
            .background(
                activo ? piel.acento : piel.superficie,
                in: RoundedRectangle(cornerRadius: 14, style: .continuous)
            )
            .overlay(
                RoundedRectangle(cornerRadius: 14, style: .continuous)
                    .stroke(activo ? piel.acento : piel.borde, lineWidth: 1)
            )
            .opacity(bloqueado && !activo ? 0.45 : 1)
        }
        .buttonStyle(EstiloPresionado())
        .disabled(bloqueado)
        .accessibilityLabel(metodo.etiqueta)
        .accessibilityAddTraits(activo ? AccessibilityTraits([.isSelected, .isButton]) : AccessibilityTraits.isButton)
    }

    @ViewBuilder
    private var seccionMetodo: some View {
        switch modelo.metodo {
        case .efectivo:
            seccionEfectivo
        case .tarjeta:
            seccionTarjeta
        case .cortesia:
            seccionCortesia
        }
    }

    // MARK: Efectivo

    private var columnasFichas: [GridItem] {
        return [GridItem(.adaptive(minimum: 96), spacing: 8)]
    }

    private var seccionEfectivo: some View {
        let cambio = TaquillaDinero.calcularCambio(total: total, recibidoTexto: recibidoTexto)
        let opciones = TaquillaDinero.opcionesEfectivoRapido(total: total)
        return VStack(alignment: .leading, spacing: 12) {
            Text("¿Con cuánto paga?")
                .font(Tipografia.texto(17, .semibold))
                .foregroundStyle(piel.tintaSuave)
            LazyVGrid(columns: columnasFichas, spacing: 8) {
                ForEach(opciones, id: \.self) { valor in
                    TaquillaFicha(titulo: etiqueta(de: valor), activa: fichaActiva(valor)) {
                        elegirEfectivo(valor)
                    }
                }
                TaquillaFicha(titulo: "Otro monto", activa: otroMonto) {
                    otroMonto = true
                    recibidoTexto = ""
                }
            }
            if otroMonto {
                Text("$" + (recibidoTexto.isEmpty ? "0" : recibidoTexto))
                    .font(Tipografia.cifra(44))
                    .foregroundStyle(piel.tinta)
                    .lineLimit(1)
                    .minimumScaleFactor(0.6)
                    .accessibilityLabel("Recibido: \(recibidoTexto.isEmpty ? "cero" : recibidoTexto) pesos")
                TaquillaTeclado(texto: $recibidoTexto)
            }
            filaCambio(cambio)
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
                    .font(Tipografia.cifra(52))
                    .foregroundStyle(c.cambio > 0 ? piel.exito : piel.tinta)
                    .lineLimit(1)
                    .minimumScaleFactor(0.6)
            } else {
                Text("Faltan")
                    .font(Tipografia.texto(19, .semibold))
                    .foregroundStyle(piel.peligro)
                Text(Formato.moneda(c.falta))
                    .font(Tipografia.cifra(52))
                    .foregroundStyle(piel.peligro)
                    .lineLimit(1)
                    .minimumScaleFactor(0.6)
            }
        }
        .accessibilityElement(children: .combine)
    }

    // MARK: Tarjeta y cortesía

    private var seccionTarjeta: some View {
        BannerAviso(
            texto: "Cobra en la terminal del banco y, cuando el pago salga bien, toca «Cobrar». Aquí solo se registra la venta.",
            tipo: .info,
            tamano: 17
        )
    }

    private var errorPin: String? {
        return modelo.pinFallo == .invalido ? "PIN incorrecto." : nil
    }

    private var seccionCortesia: some View {
        VStack(alignment: .leading, spacing: 12) {
            BannerAviso(texto: "Una cortesía no se cobra y necesita el PIN del gerente.", tipo: .info, tamano: 17)
            CampoBT(
                titulo: "PIN de gerente",
                texto: $pin,
                marcador: "PIN",
                teclado: .numberPad,
                mayusculas: .never,
                corregir: false,
                error: errorPin,
                segura: true,
                tamano: 19
            )
            CampoBT(
                titulo: "Motivo (opcional)",
                texto: $motivo,
                marcador: "Prensa, patrocinio, invitado…",
                tamano: 19
            )
        }
        .tarjeta(piel)
    }

    // MARK: Botón

    private var puedeConfirmar: Bool {
        if modelo.cobrando || modelo.cotizacion == nil { return false }
        switch modelo.metodo {
        case .efectivo:
            return TaquillaDinero.calcularCambio(total: total, recibidoTexto: recibidoTexto).suficiente
        case .tarjeta:
            return true
        case .cortesia:
            return !pin.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        }
    }

    private var tituloConfirmar: String {
        if modelo.hayCobroSinConfirmar { return "Reintentar cobro" }
        switch modelo.metodo {
        case .cortesia: return "Dar cortesía"
        default: return "Cobrar \(Formato.moneda(total))"
        }
    }

    private var barraConfirmar: some View {
        TaquillaBarraInferior {
            BotonPrincipal(
                titulo: tituloConfirmar,
                icono: modelo.hayCobroSinConfirmar ? "arrow.clockwise" : "checkmark.circle.fill",
                cargando: modelo.cobrando,
                alto: 64,
                tamano: 19
            ) {
                enviar()
            }
            .disabled(!puedeConfirmar)
            BotonTexto(titulo: "Volver a la venta", color: piel.tintaSuave, tamano: 17) {
                salir()
            }
            .disabled(modelo.cobrando)
        }
    }

    private func enviar() {
        let recibido = recibidoTexto
        let pinActual = pin
        let razon = motivo
        Task {
            await modelo.cobrar(recibidoTexto: recibido, pin: pinActual, motivo: razon)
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

// MARK: Cobro hecho

/// Pantalla de éxito: lo que hay que entregar a la persona (cambio) en letra enorme.
@MainActor
struct TaquillaExitoView: View {
    @Environment(\.piel) private var piel
    let cobro: TaquillaCobro
    let total: Double
    let metodo: TaquillaMetodoPago
    let cambio: Double?
    let aviso: String?
    let nuevaVenta: () -> Void

    var body: some View {
        ScrollView {
            VStack(spacing: 14) {
                Image(systemName: "checkmark.circle.fill")
                    .font(.system(size: 76))
                    .foregroundStyle(piel.exito)
                    .padding(.top, 24)
                Text(metodo == .cortesia ? "Cortesía registrada" : "Cobro registrado")
                    .font(Tipografia.texto(26, .bold))
                    .foregroundStyle(piel.tinta)
                if metodo != .cortesia {
                    Text(Formato.moneda(total))
                        .font(Tipografia.cifra(56))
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
                Text("Dale de cambio")
                    .font(Tipografia.texto(19, .semibold))
                    .foregroundStyle(piel.tintaSuave)
                Text(Formato.moneda(c))
                    .font(Tipografia.cifra(68))
                    .foregroundStyle(piel.exito)
                    .lineLimit(1)
                    .minimumScaleFactor(0.5)
            }
            .tarjeta(piel)
            .accessibilityElement(children: .combine)
        }
    }

    private var detalle: some View {
        VStack(spacing: 6) {
            if cobro.boletos > 0 {
                Text(cobro.boletos == 1 ? "1 boleto" : "\(cobro.boletos) boletos")
                    .font(Tipografia.texto(19, .semibold))
                    .foregroundStyle(piel.tinta)
            }
            if !cobro.folio.isEmpty {
                Text("Folio \(cobro.folio)")
                    .font(Tipografia.codigo(19))
                    .foregroundStyle(piel.tintaSuave)
            }
        }
        .accessibilityElement(children: .combine)
    }
}
