import SwiftUI

// T3: anular una venta del turno con el PIN de gerente (`POST taquilla/void`). El servidor devuelve los lugares a la venta y,
// si la orden ya estaba cobrada, registra el reembolso. Anular necesita señal: sin ella no se anula nada y la hoja lo dice.

/// La venta que se va a anular.
struct TaquillaVentaParaAnular: Identifiable, Equatable {
    let orderId: String
    let folio: String
    let boletos: Int
    let total: Double
    /// «Efectivo», «Tarjeta» o «Cortesía»; `nil` si no se sabe.
    let metodo: String?

    var id: String { return orderId }
}

@MainActor
struct TaquillaAnularHoja: View {
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar

    let venta: TaquillaVentaParaAnular
    let servicio: TaquillaServicio?
    /// El turno abierto: el servidor solo anula ventas de ese turno.
    let sessionId: String?
    /// Se llama cuando la venta ya quedó anulada (la pantalla de atrás vuelve a pedir el corte).
    let alAnular: (TaquillaAnulada) -> Void

    @State private var pin = ""
    @State private var motivo: TaquillaMotivoAnulacion = TaquillaMotivoAnulacion.error
    @State private var nota = ""
    @State private var anulando = false
    @State private var aviso: String?
    @State private var anulada: TaquillaAnulada?

    var body: some View {
        let colores: BtColores = piel.bt
        Group {
            if anulada != nil {
                resultado(colores)
            } else {
                formulario(colores)
            }
        }
        // Con letra grande el texto se desplazaba por debajo del reloj.
        .scrimBarraEstado()
        .background(colores.canvas.ignoresSafeArea())
        .presentationDetents([.large])
        .taquillaHojaAlta()
        .presentationDragIndicator(.visible)
        .interactiveDismissDisabled(anulando)
    }

    // MARK: Formulario

    private func formulario(_ colores: BtColores) -> some View {
        ScrollViewReader { (proxy: ScrollViewProxy) in
            ScrollView {
                VStack(alignment: .leading, spacing: BtEspacio.s5) {
                    Text("Anular venta")
                        .v4Rol(BtLetra.headline)
                        .foregroundStyle(colores.text1)
                        .accessibilityAddTraits(.isHeader)
                    resumen(colores)
                    Text("Se devuelven los lugares y queda el reembolso a tu nombre. Necesita el PIN del gerente.")
                        .v4Rol(BtLetra.body)
                        .foregroundStyle(colores.text2)
                        .fixedSize(horizontal: false, vertical: true)
                    motivos(colores)
                    CampoBT(
                        titulo: "Nota (opcional)", texto: $nota, marcador: "Qué pasó", tamano: 17
                    )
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
    }

    private func resumen(_ colores: BtColores) -> some View {
        VStack(alignment: .leading, spacing: BtEspacio.s2) {
            TaquillaFilaDato(titulo: "Folio", valor: TaquillaFolio.legible(venta.folio), codigo: true)
                .accessibilityLabel("Folio, " + TaquillaFolio.paraVoz(venta.folio))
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

    private func motivos(_ colores: BtColores) -> some View {
        VStack(alignment: .leading, spacing: BtEspacio.s2) {
            Text("Motivo")
                .v4Rol(BtLetra.overline)
                .foregroundStyle(colores.text2)
            ForEach(TaquillaMotivoAnulacion.allCases) { (opcion: TaquillaMotivoAnulacion) in
                let elegido: Bool = opcion == motivo
                Button {
                    motivo = opcion
                } label: {
                    HStack(spacing: BtEspacio.s3) {
                        IconoBT(elegido ? "ph_check_circle" : "ph_circle", tam: 22, relleno: elegido)
                            .foregroundStyle(elegido ? colores.goldText : colores.text2)
                        Text(opcion.rawValue)
                            .v4Rol(BtLetra.body)
                            .foregroundStyle(colores.text1)
                            .multilineTextAlignment(.leading)
                            .frame(maxWidth: .infinity, alignment: .leading)
                    }
                    .padding(.horizontal, BtEspacio.s4)
                    .frame(minHeight: BtTamano.fila)
                    .background(
                        elegido ? colores.goldWash : colores.surface2,
                        in: RoundedRectangle(cornerRadius: BtRadio.sm, style: .continuous)
                    )
                    .overlay(
                        RoundedRectangle(cornerRadius: BtRadio.sm, style: .continuous)
                            .stroke(elegido ? colores.gold : colores.hairline, lineWidth: elegido ? 1.25 : 1)
                    )
                    .contentShape(Rectangle())
                }
                .buttonStyle(EstiloPresionado())
                .accessibilityLabel(opcion.rawValue)
                .accessibilityAddTraits(elegido ? AccessibilityTraits([.isSelected, .isButton]) : AccessibilityTraits.isButton)
            }
        }
    }

    private var barra: some View {
        TaquillaBarraInferior(enFilaApaisado: true) {
            BotonBT(
                titulo: "Anular venta", estilo: .primario, icono: "ph_trash", cargando: anulando, peligro: true,
                alto: BtTamano.botonQuiosco
            ) {
                anular()
            }
            .disabled(!TaquillaAnular.pinCompleto(pin))
            .accessibilityIdentifier("taquilla.anular.confirmar")
            // Del mismo alto y ancho que «Anular venta»: antes era una cápsula chica junto a un botón de 64 pt (capturas iPhone).
            BotonBT(titulo: "No anular", estilo: .secundario, alto: BtTamano.botonQuiosco) { cerrar() }
                .disabled(anulando)
                .accessibilityIdentifier("taquilla.anular.cancelar")
        }
    }

    // MARK: Resultado

    private func resultado(_ colores: BtColores) -> some View {
        let devolver: Bool = TaquillaAnular.hayQueDevolver(metodo: venta.metodo, total: venta.total)
        return VStack(spacing: BtEspacio.s5) {
            Spacer(minLength: BtEspacio.s7)
            IconoBT("ph_check_circle", tam: 56, relleno: true)
                .foregroundStyle(colores.success)
            Text("Venta anulada")
                .v4Rol(BtLetra.headline)
                .foregroundStyle(colores.text1)
                .accessibilityAddTraits(.isHeader)
            Text(TaquillaAnular.textoDeDevolucion(metodo: venta.metodo, total: venta.total))
                .v4Rol(BtLetra.body)
                .foregroundStyle(devolver ? colores.text1 : colores.text2)
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: BtEspacio.s5)
            BotonBT(titulo: "Listo", estilo: .primario, alto: BtTamano.botonQuiosco) { cerrar() }
                .accessibilityIdentifier("taquilla.anular.listo")
        }
        .padding(BtEspacio.margen)
        .frame(maxWidth: 560)
        .frame(maxWidth: .infinity)
    }

    // MARK: Anular

    private func anular() {
        guard let servicio, !anulando else { return }
        let pinActual: String = TaquillaComprador.soloDigitos(pin)
        let razon: String = TaquillaAnular.motivo(motivo, nota: nota)
        anulando = true
        aviso = nil
        Task {
            do {
                let respuesta: TaquillaAnulada = try await servicio.anular(
                    orderId: venta.orderId, sessionId: sessionId, motivo: razon, pin: pinActual
                )
                pin = ""
                anulando = false
                Haptica.exito()
                anulada = respuesta
                alAnular(respuesta)
            } catch {
                pin = ""
                anulando = false
                aviso = TaquillaAnular.aviso(error)
            }
        }
    }
}

// MARK: Presentarla desde cualquier pantalla

private struct TaquillaHojaAnularModificador: ViewModifier {
    @Environment(\.piel) private var piel
    @Binding var venta: TaquillaVentaParaAnular?
    let servicio: TaquillaServicio?
    let sessionId: String?
    let alAnular: (TaquillaAnulada) -> Void

    func body(content: Content) -> some View {
        // Pantalla completa: anular pide el PIN del gerente y no se hace con una hoja a medias (ni con la agarradera encima del título).
        content.fullScreenCover(item: $venta) { (item: TaquillaVentaParaAnular) in
            TaquillaAnularHoja(venta: item, servicio: servicio, sessionId: sessionId, alAnular: alAnular)
                .taquillaHoja(piel)
        }
    }
}

extension View {
    func hojaAnularVenta(
        _ venta: Binding<TaquillaVentaParaAnular?>,
        servicio: TaquillaServicio?,
        sessionId: String?,
        alAnular: @escaping (TaquillaAnulada) -> Void
    ) -> some View {
        modifier(TaquillaHojaAnularModificador(venta: venta, servicio: servicio, sessionId: sessionId, alAnular: alAnular))
    }
}
