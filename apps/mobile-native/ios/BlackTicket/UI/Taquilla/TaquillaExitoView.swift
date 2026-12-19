import SwiftUI

// MARK: Cobro hecho

/// Pantalla de éxito: lo que hay que entregar a la persona (cambio) en letra enorme, el folio y cómo se pagó.
///
/// TQ3-05: lo que sigue a un cobro es entregar los boletos. «Entregar boletos» es el botón principal y abre la
/// confirmación de ESA orden (sin buscarla); «Nueva venta» queda como secundario. Con los boletos ya entregados se
/// dice «Boletos entregados» y «Nueva venta» pasa a ser el principal. Pagando en efectivo, «Cambio: $X» queda a la vista.
/// TQ3-04: con el teléfono acostado la pantalla va en dos columnas (cobro a la izquierda, folio y pago a la derecha):
/// nada queda debajo de la barra de abajo.
@MainActor
struct TaquillaExitoView: View {
    @Environment(\.piel) private var piel
    @Environment(\.verticalSizeClass) private var claseVertical
    let cobro: TaquillaCobro
    let total: Double
    let metodo: TaquillaMetodoPago
    let cambio: Double?
    let aviso: String?
    /// Pago mixto: la parte que se pagó en efectivo.
    var efectivoMixto: Double? = nil
    /// Referencia de la terminal bancaria, si se anotó.
    var referencia: String? = nil
    /// La orden recién cobrada, para entregar sus boletos sin buscarla. `nil` si el servidor no devolvió su id.
    var orden: TaquillaOrden? = nil
    /// El modelo de «Entregar» (el mismo de la pestaña): guarda la confirmación y cuáles órdenes ya se entregaron.
    var entregar: TaquillaEntregarModelo? = nil
    let nuevaVenta: () -> Void

    private var apaisado: Bool { return claseVertical == .compact }

    private var yaEntregada: Bool {
        guard let orden, let entregar else { return false }
        return entregar.entregadas.contains(orden.id)
    }

    private var puedeEntregar: Bool {
        return orden != nil && entregar != nil && !yaEntregada
    }

    var body: some View {
        ScrollView {
            Group {
                if apaisado {
                    dosColumnas
                } else {
                    unaColumna
                }
            }
            .padding(16)
            // En iPad el contenido no se estira de lado a lado: queda centrado y legible (600 pt; más ancho acostado).
            .columnaCentrada(maximo: apaisado ? 900 : MedidasEquipo.columnaMax)
        }
        .safeAreaInset(edge: .bottom, spacing: 0) {
            TaquillaBarraInferior(enFilaApaisado: true) { botones }
                .letraAcotada()
        }
        .sheet(isPresented: confirmandoEntrega) { hojaEntrega }
    }

    // MARK: Acomodos

    /// De pie y en iPad: todo en una columna.
    private var unaColumna: some View {
        VStack(spacing: 14) {
            encabezadoExito(icono: 76)
            cuadroCambio
            lineaCambio
            if let aviso {
                BannerAviso(texto: aviso, tipo: .aviso, tamano: 17)
            }
            avisoEntregada
            detalle
        }
    }

    /// Teléfono acostado: a la izquierda lo cobrado y el cambio; a la derecha el folio, los boletos y el pago.
    private var dosColumnas: some View {
        HStack(alignment: .top, spacing: 16) {
            VStack(spacing: 10) {
                encabezadoExito(icono: 56)
                cuadroCambio
                lineaCambio
            }
            .frame(maxWidth: .infinity)
            VStack(spacing: 10) {
                if let aviso {
                    BannerAviso(texto: aviso, tipo: .aviso, tamano: 17)
                }
                avisoEntregada
                detalle
            }
            .frame(maxWidth: .infinity)
        }
    }

    private func encabezadoExito(icono: CGFloat) -> some View {
        VStack(spacing: 8) {
            Image(systemName: "checkmark.circle.fill")
                .font(.system(size: icono))
                .foregroundStyle(piel.exito)
                .padding(.top, icono > 60 ? 24 : 0)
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
        }
    }

    // MARK: Cambio

    /// Cambio por entregar (más de cero): la cifra enorme.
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
            .accessibilityLabel(TaquillaTextos.lineaDeCambio(metodo: metodo, cambio: c) ?? "Entrega de cambio")
        }
    }

    /// «Cambio: $0.00» cuando se pagó justo en efectivo: así se sabe que no hay nada que devolver.
    @ViewBuilder
    private var lineaCambio: some View {
        if let c = cambio, c <= 0, let linea = TaquillaTextos.lineaDeCambio(metodo: metodo, cambio: c) {
            Text(linea)
                .font(Tipografia.texto(21, .bold))
                .foregroundStyle(piel.tintaSuave)
        }
    }

    // MARK: Detalle

    @ViewBuilder
    private var avisoEntregada: some View {
        if yaEntregada {
            BannerAviso(texto: TaquillaTextos.boletosEntregados, tipo: .exito, tamano: 17)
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

    // MARK: Botones

    /// Con boletos por entregar: «Entregar boletos» (principal) y «Nueva venta» (secundario). Si no, solo «Nueva venta».
    @ViewBuilder
    private var botones: some View {
        if puedeEntregar {
            BotonPrincipal(titulo: TaquillaTextos.entregarBoletos, icono: "shippingbox.fill", alto: 64, tamano: 19) {
                entregarAhora()
            }
            .accessibilityIdentifier("taquilla.exito.entregar")
            BotonSecundario(titulo: TaquillaTextos.nuevaVenta, icono: "plus.circle.fill", alto: 64, tamano: 19) {
                nuevaVenta()
            }
        } else {
            BotonPrincipal(titulo: TaquillaTextos.nuevaVenta, icono: "plus.circle.fill", alto: 64, tamano: 19) {
                nuevaVenta()
            }
        }
    }

    private func entregarAhora() {
        guard let orden, let entregar else { return }
        entregar.pedirEntrega(orden)
    }

    // MARK: Confirmación de la entrega

    private var confirmandoEntrega: Binding<Bool> {
        return Binding<Bool>(
            get: { entregar?.paraEntregar != nil },
            set: { abierta in
                if !abierta { entregar?.cancelarEntrega() }
            }
        )
    }

    @ViewBuilder
    private var hojaEntrega: some View {
        if let entregar, let pedida = entregar.paraEntregar {
            TaquillaEntregaHoja(modelo: entregar, orden: pedida)
                .taquillaHoja(piel)
        } else {
            Color.clear
        }
    }
}
