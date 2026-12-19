import SwiftUI

// MARK: Cobro hecho

/// Pantalla de éxito: lo que hay que entregar a la persona (cambio) en letra enorme, el folio y cómo se pagó.
///
/// TQ3-05: lo que sigue a un cobro es entregar los boletos. «Entregar boletos» es el botón principal y abre la
/// confirmación de ESA orden (sin buscarla); «Nueva venta» queda como secundario. Con los boletos ya entregados se
/// dice «Boletos entregados» y «Nueva venta» pasa a ser el principal. Pagando en efectivo, «Cambio: $X» queda a la vista.
/// TQ3-04: con el teléfono acostado la pantalla va en dos columnas (cobro a la izquierda, folio y pago a la derecha):
/// nada queda debajo de la barra de abajo.
///
/// TQ3-12: en un iPad (desde 700 pt de ancho libre y sin letra grande) es un mostrador, no el teléfono estirado: a la
/// izquierda lo cobrado y el cambio enorme; a la derecha el aviso clave, el folio, el pago y los dos botones (de 420 pt
/// como máximo, junto a los datos y no a todo lo ancho de la pantalla).
@MainActor
struct TaquillaExitoView: View {
    @Environment(\.piel) private var piel
    @Environment(\.verticalSizeClass) private var claseVertical
    @Environment(\.dynamicTypeSize) private var tamanoLetra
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

    /// Los tres acomodos: de pie (una columna), teléfono acostado (dos columnas y barra abajo) y mostrador de iPad.
    private enum Acomodo {
        case columna
        case telefonoApaisado
        case mostrador
    }

    /// Tamaños de las cifras de cada acomodo (todas de tamaño fijo: ya son enormes).
    private struct Medidas {
        let icono: CGFloat
        let titulo: CGFloat
        let total: CGFloat
        let cambio: CGFloat
    }

    private func acomodo(ancho: CGFloat) -> Acomodo {
        if claseVertical == .compact { return .telefonoApaisado }
        let grande: Bool = Adaptable.esLetraGrande(tamanoLetra)
        if TaquillaMostrador.dosPaneles(ancho: ancho, letraGrande: grande) { return .mostrador }
        return .columna
    }

    private func medidas(_ modo: Acomodo) -> Medidas {
        switch modo {
        case .columna: return Medidas(icono: 76, titulo: 34, total: 56, cambio: 68)
        case .telefonoApaisado: return Medidas(icono: 56, titulo: 34, total: 56, cambio: 68)
        case .mostrador: return Medidas(icono: 72, titulo: 40, total: 64, cambio: 84)
        }
    }

    private func anchoMaximo(_ modo: Acomodo) -> CGFloat {
        switch modo {
        case .columna: return MedidasEquipo.columnaMax
        case .telefonoApaisado: return 900
        case .mostrador: return TaquillaMostrador.anchoMaximo
        }
    }

    private var yaEntregada: Bool {
        guard let orden, let entregar else { return false }
        return entregar.entregadas.contains(orden.id)
    }

    private var puedeEntregar: Bool {
        return orden != nil && entregar != nil && !yaEntregada
    }

    var body: some View {
        GeometryReader { (geo: GeometryProxy) in
            let modo: Acomodo = acomodo(ancho: geo.size.width)
            ScrollView {
                contenido(modo)
                    .padding(modo == .mostrador ? Esp.l : Esp.m)
                    // En iPad el contenido no se estira de lado a lado: queda centrado y legible.
                    .columnaCentrada(maximo: anchoMaximo(modo))
                    // En el mostrador de iPad el contenido queda en el centro de la hoja y no pegado arriba con más de la mitad vacía.
                    .frame(minHeight: modo == .mostrador ? geo.size.height : nil, alignment: .center)
            }
            .safeAreaInset(edge: .bottom, spacing: 0) {
                // En el mostrador los botones van junto a los datos, no en una barra de ancho completo.
                if modo != .mostrador {
                    TaquillaBarraInferior(enFilaApaisado: true) { botones }
                        .letraAcotada()
                }
            }
        }
        .sheet(isPresented: confirmandoEntrega) { hojaEntrega }
    }

    // MARK: Acomodos

    @ViewBuilder
    private func contenido(_ modo: Acomodo) -> some View {
        switch modo {
        case .columna: unaColumna
        case .telefonoApaisado: dosColumnas
        case .mostrador: mostrador
        }
    }

    /// De pie: todo en una columna.
    private var unaColumna: some View {
        VStack(spacing: 14) {
            encabezadoExito(medidas(.columna), izquierda: false, arriba: 24)
            cuadroCambio(cifra: medidas(.columna).cambio)
            lineaCambio
            avisoClave
            avisoEntregada
            detalle
        }
    }

    /// Teléfono acostado: a la izquierda lo cobrado y el cambio; a la derecha el folio, los boletos y el pago.
    private var dosColumnas: some View {
        HStack(alignment: .top, spacing: 16) {
            VStack(spacing: 10) {
                encabezadoExito(medidas(.telefonoApaisado), izquierda: false, arriba: 0)
                cuadroCambio(cifra: medidas(.telefonoApaisado).cambio)
                lineaCambio
            }
            .frame(maxWidth: .infinity)
            VStack(spacing: 10) {
                avisoClave
                avisoEntregada
                detalle
            }
            .frame(maxWidth: .infinity)
        }
    }

    /// iPad: a la izquierda lo cobrado y el cambio enorme; a la derecha el aviso, el folio, el pago y los botones.
    private var mostrador: some View {
        HStack(alignment: .top, spacing: Esp.xl) {
            VStack(alignment: .leading, spacing: 16) {
                encabezadoExito(medidas(.mostrador), izquierda: true, arriba: 0)
                cuadroCambio(cifra: medidas(.mostrador).cambio)
                lineaCambio
            }
            .frame(maxWidth: .infinity, alignment: .topLeading)
            VStack(alignment: .leading, spacing: 16) {
                avisoClave
                avisoEntregada
                detalle
                VStack(spacing: 12) {
                    botones
                }
                .padding(.top, 8)
            }
            .frame(maxWidth: .infinity, alignment: .topLeading)
        }
    }

    private func encabezadoExito(_ m: Medidas, izquierda: Bool, arriba: CGFloat) -> some View {
        let alineacion: HorizontalAlignment = izquierda ? .leading : .center
        let marco: Alignment = izquierda ? .leading : .center
        return VStack(alignment: alineacion, spacing: 8) {
            Image(systemName: "checkmark.circle.fill")
                .font(.system(size: m.icono))
                .foregroundStyle(piel.exito)
                .padding(.top, arriba)
                .accessibilityHidden(true)
            // Las cifras grandes son de tamaño fijo: ya son enormes y con la letra del sistema se saldrían de la hoja.
            Text(metodo == .cortesia ? "CORTESÍA" : "COBRADO")
                .font(Tipografia.fijo(m.titulo, .heavy, condensada: true))
                .foregroundStyle(piel.tinta)
                .accessibilityAddTraits(.isHeader)
            if metodo != .cortesia {
                Text(Formato.moneda(total))
                    .font(Tipografia.fijo(m.total).monospacedDigit())
                    .foregroundStyle(piel.tinta)
                    .lineLimit(1)
                    .minimumScaleFactor(0.5)
                    .accessibilityIdentifier(TaquillaIdsR8.exitoTotal)
            }
        }
        .frame(maxWidth: .infinity, alignment: marco)
    }

    // MARK: Cambio

    /// Cambio por entregar (más de cero): la cifra enorme. TQ5-02: la etiqueta y la cifra empiezan en el mismo borde
    /// izquierdo (antes la etiqueta, centrada sobre una cifra más ancha, quedaba sangrada ~24 pt).
    @ViewBuilder
    private func cuadroCambio(cifra: CGFloat) -> some View {
        if let c = cambio, c > 0 {
            VStack(alignment: .leading, spacing: 2) {
                Text("Entrega de cambio")
                    .font(Tipografia.texto(20, .semibold))
                    .foregroundStyle(piel.tintaSuave)
                Text(Formato.moneda(c))
                    .font(Tipografia.fijo(cifra).monospacedDigit())
                    .foregroundStyle(piel.exito)
                    .lineLimit(1)
                    .minimumScaleFactor(0.5)
            }
            .tarjeta(piel)
            .accessibilityElement(children: .combine)
            .accessibilityLabel(TaquillaTextos.lineaDeCambio(metodo: metodo, cambio: c) ?? "Entrega de cambio")
            .accessibilityIdentifier(TaquillaIdsR8.exitoCambio)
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

    /// El aviso clave del cobro («Cobra en la terminal…»): 20 pt, legible de pie (TQ5-11).
    @ViewBuilder
    private var avisoClave: some View {
        if let aviso {
            BannerAviso(texto: aviso, tipo: .aviso, tamano: TaquillaMostrador.letraDeAviso)
                .accessibilityIdentifier(TaquillaIdsR8.exitoAvisoTotal)
        }
    }

    @ViewBuilder
    private var avisoEntregada: some View {
        if yaEntregada {
            BannerAviso(texto: TaquillaTextos.boletosEntregados, tipo: .exito, tamano: TaquillaMostrador.letraDeAviso)
        }
    }

    private var detalle: some View {
        VStack(spacing: 8) {
            if !cobro.folio.isEmpty {
                // TQ5-08: el folio en letra monoespaciada, en bloques de 4 y sin guion bajo (se lee en voz alta).
                TaquillaFilaDato(titulo: "Folio", valor: TaquillaFolio.legible(cobro.folio), codigo: true)
                    .accessibilityLabel("Folio, " + TaquillaFolio.paraVoz(cobro.folio))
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
    /// Ningún botón pasa de 420 pt: en un iPad no cruzan la pantalla.
    @ViewBuilder
    private var botones: some View {
        if puedeEntregar {
            BotonPrincipal(titulo: TaquillaTextos.entregarBoletos, icono: "shippingbox.fill", alto: 64, tamano: 19) {
                entregarAhora()
            }
            .frame(maxWidth: TaquillaMostrador.anchoBoton)
            .accessibilityIdentifier("taquilla.exito.entregar")
            BotonSecundario(titulo: TaquillaTextos.nuevaVenta, icono: "plus.circle.fill", alto: 64, tamano: 19) {
                nuevaVenta()
            }
            .frame(maxWidth: TaquillaMostrador.anchoBoton)
        } else {
            BotonPrincipal(titulo: TaquillaTextos.nuevaVenta, icono: "plus.circle.fill", alto: 64, tamano: 19) {
                nuevaVenta()
            }
            .frame(maxWidth: TaquillaMostrador.anchoBoton)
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
