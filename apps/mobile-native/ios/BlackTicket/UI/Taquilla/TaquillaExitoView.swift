import SwiftUI

// MARK: Cobro hecho

/// Pantalla de éxito: lo que hay que entregar a la persona (el cambio) en letra enorme, una línea con lo cobrado y UN botón
/// principal: «Nueva venta».
///
/// Jerarquía v2 (04-taquilla-puerta §4.10):
///  1º el cambio (72 pt, verde) o, si no hay cambio, el total cobrado; 2º la línea «Cobrado · 2 boletos · Efectivo» y el folio;
///  3º «Nueva venta» (64 pt, principal). Debajo, lo que se hace con los boletos de ESTA venta, en segundo plano:
///  «Enviar o imprimir boletos» (T1, botón tonal; VoiceOver sigue diciendo «Dar el boleto»), «Ya se los entregué en
///  mano» (registra la entrega sin buscar la orden; texto) y «Anular venta» (T3: PIN del gerente), que es un texto discreto.
///
/// T5: si la venta se hizo sin señal, la pantalla dice «Venta guardada»: el total es estimado, no hay folio todavía y los
/// boletos se dan cuando el servidor la reciba (la cola la manda sola). No hay «Entregar», «Dar el boleto» ni «Anular».
///
/// TQ3-04: con el teléfono acostado la pantalla va en dos columnas (cobro a la izquierda, folio y pago a la derecha): nada queda
/// debajo de la barra de abajo. TQ3-12: en un iPad (desde 700 pt de ancho libre y sin letra grande) es un mostrador: a la
/// izquierda lo cobrado y el cambio enorme; a la derecha el aviso clave, el folio, el pago y los botones.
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
    /// T5: la venta quedó guardada en el teléfono (sin señal) y todavía no llega al servidor.
    var guardadaSinSenal: Bool = false
    /// T5: el total lo calculó el teléfono, no el servidor.
    var estimado: Bool = false
    /// La caja: con ella se dan los boletos (T1) y se anula la venta (T3). Sin ella no se ofrecen.
    var caja: TaquillaCaja? = nil
    /// El correo de VERDAD que se capturó en la venta (el servidor ya mandó los boletos a ese correo); `nil` si no hay.
    var correo: String? = nil
    /// «General»: la zona de la venta, para la línea de resumen.
    var zona: String = ""
    /// Las zonas del evento y la de esta venta, para «Cambiar de zona o cantidad». `nil` si esta venta no se puede cambiar así
    /// (asientos exactos, cortesía o venta guardada sin señal).
    var origenDelCambio: TaquillaCambioOrigen? = nil
    let nuevaVenta: () -> Void

    @State private var paraDar: TaquillaBoletoParaDar?
    @State private var paraAnular: TaquillaVentaParaAnular?
    @State private var anulada = false
    @State private var paraCambiar: TaquillaCambioContexto?
    /// El cambio de boletos ya hecho: la venta de antes se anuló y la orden nueva es la que vale.
    @State private var cambiado: TaquillaCambioHecho?

    /// Los tres acomodos: de pie (una columna), teléfono acostado (dos columnas y barra abajo) y mostrador de iPad.
    private enum Acomodo {
        case columna
        case telefonoApaisado
        case mostrador
    }

    /// Tamaños de las cifras de cada acomodo (todas de tamaño fijo: ya son enormes).
    private struct Medidas {
        let icono: CGFloat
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
        case .columna: return Medidas(icono: 56, total: 72, cambio: 72)
        case .telefonoApaisado: return Medidas(icono: 44, total: 56, cambio: 64)
        case .mostrador: return Medidas(icono: 64, total: 84, cambio: 88)
        }
    }

    private func anchoMaximo(_ modo: Acomodo) -> CGFloat {
        switch modo {
        case .columna: return MedidasEquipo.columnaMax
        case .telefonoApaisado: return 900
        case .mostrador: return TaquillaMostrador.anchoMaximo
        }
    }

    // MARK: Qué se puede hacer con esta venta

    private var yaEntregada: Bool {
        guard let orden, let entregar else { return false }
        return entregar.entregadas.contains(orden.id)
    }

    private var puedeEntregar: Bool {
        return orden != nil && entregar != nil && !yaEntregada && !anulada && !guardadaSinSenal && cambiado == nil
    }

    /// La orden que vale: la nueva si ya se cambiaron los boletos; si no, la cobrada.
    private var cobroVigente: TaquillaCobro {
        return cambiado?.nueva ?? cobro
    }

    /// T1: hay una orden en el servidor y un servicio para pedir su recibo.
    private var puedeDarElBoleto: Bool {
        return !cobroVigente.orderId.isEmpty && !anulada && !guardadaSinSenal && caja?.servicio != nil
    }

    /// T3: además, el turno sigue abierto (el servidor solo anula ventas del turno actual). Tras un cambio, la orden nueva se
    /// anula desde el Corte.
    private var puedeAnular: Bool {
        return puedeDarElBoleto && caja?.turno != nil && cambiado == nil
    }

    /// Cambiar de zona o de cantidad: las mismas condiciones que anular (el servidor anula la venta de antes) y una sola vez.
    private var puedeCambiar: Bool {
        return puedeAnular && origenDelCambio != nil
    }

    private var tieneCambio: Bool {
        if let c = cambio, c > 0 { return true }
        return false
    }

    private var titulo: String {
        if anulada { return "Venta anulada" }
        if cambiado != nil { return "Boletos cambiados" }
        if guardadaSinSenal { return TaquillaSinSenal.guardadaTitulo }
        return metodo == .cortesia ? "Cortesía" : "Cobrado"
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
                    TaquillaBarraInferior(enFilaApaisado: true) { botonPrincipal }
                        .letraAcotada()
                }
            }
        }
        // Con letra grande el título y el monto se desplazaban por debajo del reloj.
        .scrimBarraEstado()
        .sheet(isPresented: confirmandoEntrega) { hojaEntrega }
        .hojaDarBoleto($paraDar, servicio: caja?.servicio, terminalId: caja?.terminal?.id)
        .hojaAnularVenta($paraAnular, servicio: caja?.servicio, sessionId: caja?.turno?.sessionId) { (_: TaquillaAnulada) in
            anulada = true
        }
        .hojaCambioDeBoletos(
            $paraCambiar, servicio: caja?.servicio, sessionId: caja?.turno?.sessionId, terminalId: caja?.terminal?.id
        ) { (hecho: TaquillaCambioHecho) in
            cambiado = hecho
        }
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

    /// De pie: todo en una columna. Los botones de lo que sigue con los boletos van debajo de lo cobrado, en segundo plano:
    /// el principal («Nueva venta») queda fijo en la barra de abajo.
    private var unaColumna: some View {
        VStack(spacing: BtEspacio.s4) {
            cifraPrincipal(medidas(.columna), izquierda: false, arriba: BtEspacio.s5)
            lineaDeResumen(izquierda: false)
            avisoClave
            avisoEntregada
            avisoGuardada
            avisoCambiado
            detalle
            accionesSecundarias
        }
    }

    /// Teléfono acostado: a la izquierda lo cobrado y el cambio; a la derecha el folio, los boletos y el pago.
    private var dosColumnas: some View {
        HStack(alignment: .top, spacing: BtEspacio.s4) {
            VStack(spacing: BtEspacio.s3) {
                cifraPrincipal(medidas(.telefonoApaisado), izquierda: false, arriba: 0)
                lineaDeResumen(izquierda: false)
            }
            .frame(maxWidth: .infinity)
            VStack(spacing: BtEspacio.s3) {
                avisoClave
                avisoEntregada
                avisoGuardada
                avisoCambiado
                detalle
                accionesSecundarias
            }
            .frame(maxWidth: .infinity)
        }
    }

    /// iPad: a la izquierda lo cobrado y el cambio enorme; a la derecha el aviso, el folio, el pago y los botones.
    private var mostrador: some View {
        HStack(alignment: .top, spacing: Esp.xl) {
            VStack(alignment: .leading, spacing: BtEspacio.s4) {
                cifraPrincipal(medidas(.mostrador), izquierda: true, arriba: 0)
                lineaDeResumen(izquierda: true)
            }
            .frame(maxWidth: .infinity, alignment: .topLeading)
            VStack(alignment: .leading, spacing: BtEspacio.s4) {
                avisoClave
                avisoEntregada
                avisoGuardada
                avisoCambiado
                detalle
                VStack(spacing: BtEspacio.s3) {
                    botonPrincipal
                    accionesSecundarias
                }
                .padding(.top, BtEspacio.s2)
            }
            .frame(maxWidth: .infinity, alignment: .topLeading)
        }
    }

    // MARK: Lo cobrado

    /// 1º de la pantalla: con cambio, el CAMBIO (es lo único que se dice en voz alta); sin cambio, el total cobrado.
    private func cifraPrincipal(_ m: Medidas, izquierda: Bool, arriba: CGFloat) -> some View {
        let c: BtColores = piel.bt
        let alineacion: HorizontalAlignment = izquierda ? .leading : .center
        let marco: Alignment = izquierda ? .leading : .center
        return VStack(alignment: alineacion, spacing: BtEspacio.s2) {
            IconoBT(anulada ? "ph_prohibit" : (guardadaSinSenal ? "ph_cloud_arrow_up" : "ph_check_circle"), tam: m.icono, relleno: true)
                .foregroundStyle(anulada ? c.danger : (guardadaSinSenal ? c.warn : c.success))
                .padding(.top, arriba)
                .accessibilityHidden(true)
            Text(titulo)
                .v4Rol(BtLetra.headline)
                .foregroundStyle(c.text1)
                .accessibilityAddTraits(.isHeader)
            if tieneCambio, let cambio {
                cuadroCambio(cambio, cifra: m.cambio, izquierda: izquierda)
                if metodo != .cortesia {
                    // El total va chico: el cambio es la cifra.
                    Text(textoDelTotal)
                        .v4Rol(BtLetra.bodyStrong)
                        .foregroundStyle(c.text2)
                        .accessibilityIdentifier(TaquillaIdsR8.exitoTotal)
                }
            } else if metodo != .cortesia {
                Text(Formato.moneda(total))
                    .font(V4Taq.fijo(m.total).monospacedDigit())
                    .foregroundStyle(c.text1)
                    .lineLimit(1)
                    .minimumScaleFactor(0.5)
                    .accessibilityIdentifier(TaquillaIdsR8.exitoTotal)
                if estimado {
                    Text(TaquillaSinSenal.estimadoRotulo)
                        .v4Rol(BtLetra.callout)
                        .foregroundStyle(c.warn)
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: marco)
    }

    /// «Cobrado $500.00» (o «Total estimado $500.00» si se calculó sin señal).
    private var textoDelTotal: String {
        let rotulo: String = estimado ? TaquillaSinSenal.estimadoRotulo : (guardadaSinSenal ? "Total" : "Cobrado")
        return rotulo + " " + Formato.moneda(total)
    }

    /// Cambio por entregar (más de cero): la cifra enorme, sin tarjeta alrededor. Etiqueta y cifra empiezan en el mismo borde.
    @ViewBuilder
    private func cuadroCambio(_ c: Double, cifra: CGFloat, izquierda: Bool) -> some View {
        let colores: BtColores = piel.bt
        VStack(alignment: izquierda ? .leading : .center, spacing: 2) {
            Text("Entrega de cambio")
                .v4Rol(BtLetra.bodyStrong)
                .foregroundStyle(colores.text2)
            Text(Formato.moneda(c))
                .font(V4Taq.fijo(cifra).monospacedDigit())
                .foregroundStyle(colores.success)
                .lineLimit(1)
                .minimumScaleFactor(0.5)
        }
        .frame(maxWidth: .infinity, alignment: izquierda ? .leading : .center)
        .accessibilityElement(children: .combine)
        .accessibilityLabel(TaquillaTextos.lineaDeCambio(metodo: metodo, cambio: c) ?? "Entrega de cambio")
        .accessibilityIdentifier(TaquillaIdsR8.exitoCambio)
    }

    /// 2º: «2 boletos · General · Efectivo» y, si no hubo cambio en efectivo, «Cambio: $0.00» (así se sabe que no hay nada que
    /// devolver).
    private func lineaDeResumen(izquierda: Bool) -> some View {
        let c: BtColores = piel.bt
        let cantidad: Int = cobro.boletos
        var partes: [String] = []
        if cantidad > 0 { partes.append(cantidad == 1 ? "1 boleto" : "\(cantidad) boletos") }
        if !zona.isEmpty { partes.append(zona) }
        partes.append(metodo.etiqueta)
        let cambioCero: String? = (cambio ?? 1) <= 0 ? TaquillaTextos.lineaDeCambio(metodo: metodo, cambio: cambio) : nil
        return VStack(alignment: izquierda ? .leading : .center, spacing: BtEspacio.s1) {
            V4Renglones(partes, centrado: !izquierda)
                .font(BtLetra.body.v4Font)
                .foregroundStyle(c.text2)
            if let cambioCero {
                Text(cambioCero)
                    .v4Rol(BtLetra.bodyStrong)
                    .foregroundStyle(c.text2)
            }
        }
        .frame(maxWidth: .infinity, alignment: izquierda ? .leading : .center)
    }

    // MARK: Avisos y detalle

    /// El aviso clave del cobro («Cobra en la terminal…»): legible de pie (TQ5-11).
    @ViewBuilder
    private var avisoClave: some View {
        if let aviso, !guardadaSinSenal {
            BannerAviso(texto: aviso, tipo: .aviso, tamano: TaquillaMostrador.letraDeAviso)
                .accessibilityIdentifier(TaquillaIdsR8.exitoAvisoTotal)
        }
    }

    @ViewBuilder
    private var avisoEntregada: some View {
        if yaEntregada && !anulada {
            BannerAviso(texto: TaquillaTextos.boletosEntregados, tipo: .exito, tamano: TaquillaMostrador.letraDeAviso)
        }
    }

    /// T5: lo que pasa con una venta guardada sin señal, dicho claro.
    @ViewBuilder
    private var avisoGuardada: some View {
        if guardadaSinSenal {
            BannerAviso(texto: TaquillaSinSenal.guardadaDetalle, tipo: .aviso, tamano: TaquillaMostrador.letraDeAviso)
                .accessibilityIdentifier("taquilla.exito.guardada")
        }
        if anulada, let linea = devolucionDeLaAnulacion {
            BannerAviso(texto: linea, tipo: .info, tamano: TaquillaMostrador.letraDeAviso)
        }
    }

    /// Tras cambiar los boletos: el folio nuevo y qué se hace con la diferencia de dinero.
    @ViewBuilder
    private var avisoCambiado: some View {
        if let cambiado {
            let diferencia: Double = TaquillaCambioReglas.diferencia(
                nuevo: cambiado.nueva.total, anterior: cambiado.totalAnterior)
            let pago: TaquillaPagoCambio = cambiado.nueva.metodo == "CARD" ? TaquillaPagoCambio.tarjeta : TaquillaPagoCambio.efectivo
            BannerAviso(
                texto: "Boletos cambiados: ahora valen \(Formato.moneda(cambiado.nueva.total, centavos: true)). "
                    + TaquillaCambioReglas.textoDeDiferencia(diferencia, pago: pago) + ".",
                tipo: .exito, tamano: TaquillaMostrador.letraDeAviso
            )
            .accessibilityIdentifier("taquilla.exito.cambiado")
        }
    }

    /// Qué hay que devolver al comprador cuando se anuló esta venta (efectivo, tarjeta o cortesía).
    private var devolucionDeLaAnulacion: String? {
        return TaquillaAnular.textoDeDevolucion(metodo: metodo.etiqueta, total: cobro.total > 0 ? cobro.total : total)
    }

    /// El folio (se lee en voz alta o se compara con el boleto), el reparto de un pago mixto y la referencia de la terminal.
    /// Sin tarjeta alrededor ni renglones que ya dice la línea de resumen.
    @ViewBuilder
    private var detalle: some View {
        let hayFilas: Bool = !cobroVigente.folio.isEmpty || (metodo == .mixto && efectivoMixto != nil) || !(referencia ?? "").isEmpty
        if hayFilas {
            VStack(spacing: BtEspacio.s2) {
                if !cobroVigente.folio.isEmpty {
                    // TQ5-08: el folio en letra monoespaciada, en bloques de 4 y sin guion bajo (se lee en voz alta).
                    TaquillaFilaDato(titulo: "Folio", valor: TaquillaFolio.legible(cobroVigente.folio), codigo: true)
                        .accessibilityLabel("Folio, " + TaquillaFolio.paraVoz(cobroVigente.folio))
                }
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
            .taqTarjeta(piel)
        }
    }

    // MARK: Botones

    /// El principal de la pantalla: «Nueva venta» (64 pt). Queda fijo abajo (o junto a los datos en el mostrador).
    private var botonPrincipal: some View {
        TaqBotonPrincipal(titulo: TaquillaTextos.nuevaVenta, icono: "plus.circle.fill", alto: 64, tamano: 19) {
            nuevaVenta()
        }
        .frame(maxWidth: TaquillaMostrador.anchoBoton)
        .accessibilityIdentifier("taquilla.exito.nueva-venta")
    }

    /// Lo que sigue con los boletos de esta venta: entregarlos aquí, dárselos por WhatsApp o correo, o anular la venta.
    @ViewBuilder
    private var accionesSecundarias: some View {
        if puedeEntregar || puedeDarElBoleto {
            VStack(spacing: BtEspacio.s2) {
                // Dos cosas distintas, dichas distinto: MANDAR el boleto digital (WhatsApp, correo o QR) es el botón de relleno; MARCAR
                // que ya se entregó en mano es una acción de texto. Antes eran dos botones de borde casi iguales.
                if puedeDarElBoleto {
                    TaquillaEntregarBoton(titulo: "Enviar o imprimir boletos", icono: "ph_export", tipo: .tonal) {
                        darElBoleto()
                    }
                    .frame(maxWidth: TaquillaMostrador.anchoBoton)
                    .accessibilityIdentifier("taquilla.exito.dar-boleto")
                    .accessibilityLabel("Dar el boleto")
                    .accessibilityHint("Abre el boleto para mandarlo por WhatsApp o correo, o enseñar su QR")
                }
                if puedeEntregar && puedeDarElBoleto {
                    BotonTexto(titulo: "Ya se los entregué en mano", tamano: 17) {
                        entregarAhora()
                    }
                    .accessibilityIdentifier("taquilla.exito.entregar")
                    .accessibilityLabel(TaquillaTextos.entregarBoletos)
                    .accessibilityHint("Registra que los boletos de esta venta ya se entregaron")
                } else if puedeEntregar {
                    // Sin boleto digital que mandar, entregar es la única acción: va de relleno, no de texto.
                    TaquillaEntregarBoton(titulo: "Ya se los entregué en mano", icono: "ph_package", tipo: .tonal) {
                        entregarAhora()
                    }
                    .frame(maxWidth: TaquillaMostrador.anchoBoton)
                    .accessibilityIdentifier("taquilla.exito.entregar")
                    .accessibilityLabel(TaquillaTextos.entregarBoletos)
                    .accessibilityHint("Registra que los boletos de esta venta ya se entregaron")
                }
                if puedeCambiar {
                    BotonTexto(titulo: "Cambiar de zona o cantidad", tamano: 17) {
                        cambiarBoletos()
                    }
                    .accessibilityIdentifier("taquilla.exito.cambiar")
                }
                if puedeAnular {
                    // Con forma de botón (lavado rojo suave, letra roja): antes era una palabra roja suelta, que no se sabía si se
                    // tocaba (capturas iPhone, ronda 1). Sigue sin competir con «Nueva venta».
                    TaquillaEntregarBoton(titulo: "Anular venta", icono: "ph_trash", tipo: .destructivo, alto: 48) {
                        anularVenta()
                    }
                    .frame(maxWidth: TaquillaMostrador.anchoBoton)
                    .accessibilityIdentifier("taquilla.exito.anular")
                }
            }
        }
    }

    private func entregarAhora() {
        guard let orden, let entregar else { return }
        entregar.pedirEntrega(orden)
    }

    private func cambiarBoletos() {
        guard let origenDelCambio else { return }
        paraCambiar = TaquillaCambioContexto(
            venta: TaquillaVentaParaAnular(
                orderId: cobro.orderId,
                folio: cobro.folio,
                boletos: cobro.boletos,
                total: cobro.total > 0 ? cobro.total : total,
                metodo: metodo.etiqueta
            ),
            origen: origenDelCambio
        )
    }

    private func darElBoleto() {
        paraDar = TaquillaBoletoParaDar(
            orderId: cobroVigente.orderId,
            folio: cobroVigente.folio,
            boletos: cobroVigente.boletos,
            total: cobroVigente.total > 0 ? cobroVigente.total : total,
            correo: correo,
            enlace: cobroVigente.shareUrl
        )
    }

    private func anularVenta() {
        paraAnular = TaquillaVentaParaAnular(
            orderId: cobro.orderId,
            folio: cobro.folio,
            boletos: cobro.boletos,
            total: cobro.total > 0 ? cobro.total : total,
            metodo: metodo.etiqueta
        )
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
