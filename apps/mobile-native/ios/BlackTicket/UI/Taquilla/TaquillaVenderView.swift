import SwiftUI

/// Vender: elegir función y zona, cuántos boletos y cobrar. Pensada para una mano y de pie.
///
/// - Teléfono vertical: una columna. La cantidad `[− N +]` va bajo las zonas y la barra de abajo lleva la forma de pago
///   `[Efectivo | Tarjeta | Mixto]` y `[Cobrar $X]`. Con la letra grande del sistema la barra es de una sola línea
///   (solo el botón con el total) y la forma de pago pasa al desplazamiento (TQ-06).
/// - iPad: dos paneles. A la izquierda la función, las zonas (en rejilla) y el comprador; a la derecha la venta con su
///   cantidad, el total, la forma de pago y el botón de cobrar pegado al total (TQ-09).
/// - Teléfono acostado: dos paneles, con una barra de cobro de una sola línea (solo el botón) anclada abajo del panel de
///   la venta; la forma de pago va dentro de la tarjeta.
///
/// Un solo desglose del total por pantalla (el de la tarjeta de la venta) y un solo formato de dinero. Una zona sola se
/// elige sola y el total del servidor va siempre a la vista.
@MainActor
struct TaquillaVenderView: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    @Environment(\.verticalSizeClass) private var claseVertical
    let caja: TaquillaCaja
    let modelo: TaquillaVenderModelo
    /// El modelo de «Entregar»: con él, la pantalla de «Cobrado» entrega los boletos recién vendidos (TQ3-05).
    var entregar: TaquillaEntregarModelo? = nil

    @State private var mostrarFunciones = false
    @State private var mostrarComprador = false
    @State private var mostrarCobro = false
    @State private var autorizar: TaquillaAutorizacion?

    var body: some View {
        NavigationStack {
            GeometryReader { geo in
                disposicion(ancho: Double(geo.size.width), alto: Double(geo.size.height))
            }
            .background(piel.fondo.ignoresSafeArea())
            // TQ3-07: lo que se desplaza no pasa por debajo del reloj sin un fondo que lo tape.
            .scrimBarraEstado()
            .toolbar(.hidden, for: .navigationBar)
        }
        .task(id: caja.generacion) { await modelo.cargar() }
        .sheet(isPresented: $mostrarFunciones) { hojaFunciones }
        .sheet(isPresented: $mostrarComprador) { hojaComprador }
        .sheet(isPresented: $mostrarCobro, onDismiss: { modelo.alCerrarCobro() }) { hojaCobro }
        .sheet(item: $autorizar) { tipo in hojaAutorizar(tipo) }
    }

    /// Las funciones a la venta, solo si la caja está abierta y ya cargaron; si no, la pantalla muestra su estado.
    private var funcionesListas: [TaquillaFuncion]? {
        guard caja.abierta, let lista = modelo.funciones.valor, !lista.isEmpty else { return nil }
        return lista
    }

    private var letraGrande: Bool { return Adaptable.esLetraGrande(tamanoLetra) }

    /// Teléfono acostado: mide poco de alto.
    private var apaisado: Bool { return claseVertical == .compact }

    /// La forma de pago va dentro de la tarjeta de la venta (en el desplazamiento) y no en la barra de abajo: con letra
    /// grande y con el teléfono acostado la barra queda de una sola línea.
    private var pagoEnDesplazamiento: Bool {
        return !TaquillaDisposicion.controlesEnBarra(letraGrande: letraGrande, telefonoApaisado: apaisado)
    }

    /// ¿Hay una venta armada que se pueda cobrar?
    private var cobroVisible: Bool {
        return caja.abierta && modelo.venta != nil && modelo.cobrado == nil
    }

    // MARK: Disposición

    @ViewBuilder
    private func disposicion(ancho: Double, alto: Double) -> some View {
        if let lista = funcionesListas, TaquillaDisposicion.dosPaneles(ancho: ancho, alto: alto) {
            dosPaneles(lista, ancho: ancho, enLinea: TaquillaDisposicion.cobroEnLinea(ancho: ancho, alto: alto))
        } else {
            unaColumna
        }
    }

    private var unaColumna: some View {
        ScrollView {
            VStack(spacing: 14) {
                TaquillaCabecera(titulo: "Vender", subtitulo: caja.subtitulo, sinSenal: caja.sinSenal)
                avisos
                contenidoPrincipal
                if funcionesListas != nil, modelo.oferta != nil {
                    resumenDeVenta(conBoletos: false, conPago: pagoEnDesplazamiento, conCobro: false)
                }
            }
            // En iPad la columna no se estira de lado a lado: 640 pt, con la misma x de título que las demás pestañas.
            .taquillaColumna()
        }
        .scrollDismissesKeyboard(.interactively)
        .refreshable { await modelo.cargar() }
        .safeAreaInset(edge: .bottom, spacing: 0) { barraCobro }
    }

    private func dosPaneles(_ lista: [TaquillaFuncion], ancho: Double, enLinea: Bool) -> some View {
        HStack(spacing: 0) {
            ScrollView {
                VStack(spacing: 14) {
                    TaquillaCabecera(titulo: "Vender", subtitulo: caja.subtitulo, sinSenal: caja.sinSenal)
                    avisos
                    contenidoVenta(lista, conBoletos: false)
                }
                .taquillaColumna()
            }
            .scrollDismissesKeyboard(.interactively)
            .refreshable { await modelo.cargar() }
            .frame(maxWidth: .infinity)

            Rectangle().fill(piel.borde).frame(width: 1)

            panelDeVenta(enLinea: enLinea)
                .frame(width: CGFloat(TaquillaDisposicion.anchoDelPanelDeVenta(ancho: ancho)))
                .background(piel.fondo)
        }
    }

    /// Panel derecho: lo que se está vendiendo. Con el panel alto (iPad) el botón de cobrar va dentro de la tarjeta,
    /// pegado al total; con el teléfono acostado va anclado abajo.
    private func panelDeVenta(enLinea: Bool) -> some View {
        VStack(spacing: 0) {
            ScrollView {
                VStack(spacing: 14) {
                    if modelo.oferta != nil {
                        resumenDeVenta(
                            conBoletos: true,
                            conPago: enLinea || pagoEnDesplazamiento,
                            conCobro: enLinea && cobroVisible
                        )
                    } else {
                        TaquillaMensaje(
                            icono: "hand.tap.fill",
                            titulo: "Elige una zona",
                            detalle: "Toca una zona para armar la venta."
                        )
                    }
                }
                .padding(16)
            }
            if !enLinea {
                barraCobro
            }
        }
    }

    // MARK: Avisos

    @ViewBuilder
    private var avisos: some View {
        if let aviso = TaquillaTurno.avisoDeTurnoLargo(caja.inicioDelTurno), caja.abierta {
            BannerAviso(texto: aviso, tipo: .aviso, tamano: 17)
        }
        if modelo.hayCobroSinConfirmar {
            BannerAviso(
                texto: "Quedó un cobro sin confirmar. Si repites la misma venta y tocas «Cobrar», no se cobra doble.",
                tipo: .aviso, tamano: 17
            )
        }
        if let aviso = modelo.avisoRefresco {
            BannerAviso(texto: aviso + " Se muestran las funciones de la última vez.", tipo: .aviso, tamano: 17)
        }
    }

    // MARK: Contenido

    @ViewBuilder
    private var contenidoPrincipal: some View {
        if !caja.abierta {
            TaquillaMensaje(
                icono: "lock.fill",
                titulo: "Caja cerrada",
                detalle: "Abre la caja para empezar a vender. Entregar boletos no necesita turno.",
                accionTitulo: "Abrir caja",
                accion: { caja.pedirApertura = true }
            )
        } else {
            switch modelo.funciones {
            case .inicial, .cargando:
                TaquillaCargando(texto: "Buscando funciones…")
            case .fallo(let mensaje, let sinSenal):
                TaquillaMensaje(
                    icono: sinSenal ? "wifi.slash" : "exclamationmark.triangle.fill",
                    titulo: sinSenal ? "Sin señal" : "No se pudo cargar",
                    detalle: mensaje,
                    tono: .aviso,
                    accionTitulo: "Reintentar",
                    accion: { Task { await modelo.cargar() } }
                )
            case .listo(let lista):
                if lista.isEmpty {
                    TaquillaMensaje(
                        icono: "ticket",
                        titulo: "No hay funciones a la venta",
                        detalle: "Cuando haya una función disponible para tu taquilla aparece aquí. Desliza hacia abajo para actualizar.",
                        accionTitulo: "Actualizar",
                        accion: { Task { await modelo.cargar() } }
                    )
                } else {
                    contenidoVenta(lista, conBoletos: true)
                }
            }
        }
    }

    /// La función, las zonas y, bajo ellas, la cantidad (solo con una columna: en dos paneles la cantidad vive en el
    /// panel de la venta), los descuentos y el comprador.
    @ViewBuilder
    private func contenidoVenta(_ lista: [TaquillaFuncion], conBoletos: Bool) -> some View {
        selectorFuncion(cantidadDeFunciones: lista.count)
        if let f = modelo.funcion {
            seccionZonas(f)
            if modelo.oferta != nil {
                if conBoletos {
                    filaBoletos.tarjeta(piel)
                }
                seccionTipos
                filaComprador
            }
        }
    }

    // MARK: Función

    /// La tarjeta de la función: el nombre del evento es el título y, debajo, cuándo y dónde, una sola vez (TQ-03).
    private func selectorFuncion(cantidadDeFunciones: Int) -> some View {
        let momento: TaquillaMomento = TaquillaFunciones.momento(modelo.funcion?.inicio)
        return Button {
            if cantidadDeFunciones > 1 { mostrarFunciones = true }
        } label: {
            HStack(spacing: 12) {
                VStack(alignment: .leading, spacing: 4) {
                    if let etiqueta = momento.etiqueta, modelo.funcion != nil {
                        Insignia(texto: etiqueta, color: momento == .enCurso ? piel.exito : piel.acento, tamano: 14)
                    }
                    Text(modelo.funcion?.titulo ?? "Elige una función")
                        .font(Tipografia.texto(22, .bold))
                        .foregroundStyle(piel.tinta)
                        .multilineTextAlignment(.leading)
                        .fixedSize(horizontal: false, vertical: true)
                    if let detalle = modelo.funcion?.detalle, !detalle.isEmpty {
                        // TQ3-11: «Sáb 20 dic · 8:00 p. m. · Foro» en un renglón o una parte por renglón; sin «·» colgado.
                        TaquillaLineaDePartes(texto: detalle)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                if cantidadDeFunciones > 1 {
                    Image(systemName: "chevron.up.chevron.down")
                        .font(.system(size: 20, weight: .semibold))
                        .foregroundStyle(ColorModulo.ambar)
                        .accessibilityHidden(true)
                }
            }
            .tarjeta(piel)
            .frame(minHeight: 64)
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityIdentifier("taquilla.vender.funcion")
        .accessibilityLabel("Evento: " + (modelo.funcion?.titulo ?? "sin elegir") + ", " + (modelo.funcion?.detalle ?? ""))
        .accessibilityHint(cantidadDeFunciones > 1 ? "Toca para cambiar de función" : "")
    }

    // MARK: Zonas

    @ViewBuilder
    private func seccionZonas(_ f: TaquillaFuncion) -> some View {
        if f.ofertas.isEmpty {
            TaquillaMensaje(
                icono: "ticket",
                titulo: "Sin boletos a la venta",
                detalle: "Esta función no tiene zonas disponibles ahora."
            )
        } else {
            TaquillaZonasView(ofertas: f.ofertas, elegida: modelo.ofertaId, conCargosAparte: modelo.cotizacionTraeCargos) { id in
                modelo.elegirOferta(id)
            }
            .id(f.id)
        }
    }

    // MARK: Tipos de comprador

    @ViewBuilder
    private var seccionTipos: some View {
        let disponibles = modelo.tiposDisponibles
        if !disponibles.isEmpty {
            VStack(alignment: .leading, spacing: 12) {
                Text("Descuentos")
                    .font(Tipografia.texto(17, .semibold))
                    .foregroundStyle(piel.tintaSuave)
                ForEach(disponibles) { tipo in
                    filaTipo(tipo)
                }
                if let aviso = modelo.avisoTipos {
                    BannerAviso(texto: aviso, tipo: .error, tamano: 17)
                }
            }
            .tarjeta(piel)
        }
    }

    private func filaTipo(_ tipo: TaquillaTipoComprador) -> some View {
        let valor = modelo.tipos[tipo.id] ?? 0
        let tope = TaquillaTipos.maximoParaTipo(cantidad: modelo.cantidad, tipo: tipo, seleccion: modelo.tipos)
        return VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 8) {
                Text(tipo.nombre)
                    .font(Tipografia.texto(19, .bold))
                    .foregroundStyle(piel.tinta)
                if tipo.descuento > 0 {
                    Text("-\(tipo.descuento)%")
                        .font(Tipografia.texto(17, .bold))
                        .foregroundStyle(piel.exito)
                }
            }
            if let nota = tipo.notaPuerta {
                Text(nota)
                    .font(Tipografia.texto(17))
                    .foregroundStyle(piel.tintaSuave)
                    .fixedSize(horizontal: false, vertical: true)
            }
            TaquillaContador(
                valor: valor,
                minimo: 0,
                maximo: max(valor, tope),
                tamanoCifra: 32,
                nombre: tipo.nombre
            ) { nueva in
                modelo.cambiarTipo(tipo.id, a: nueva)
            }
            .frame(maxWidth: .infinity, alignment: .trailing)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    // MARK: Comprador

    private var filaComprador: some View {
        Button {
            mostrarComprador = true
        } label: {
            HStack(spacing: 12) {
                Image(systemName: "person.crop.circle.fill")
                    .font(.system(size: 26))
                    .foregroundStyle(ColorModulo.azul)
                VStack(alignment: .leading, spacing: 2) {
                    Text("Datos del comprador")
                        .font(Tipografia.texto(19, .semibold))
                        .foregroundStyle(piel.tinta)
                    Text(modelo.comprador.estaVacio ? "Opcional: nombre, correo o celular" : modelo.comprador.resumen)
                        .font(Tipografia.texto(17))
                        .foregroundStyle(piel.tintaSuave)
                        .lineLimit(1)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                Image(systemName: "chevron.right")
                    .font(.system(size: 17, weight: .semibold))
                    .foregroundStyle(piel.tintaSuave)
            }
            .tarjeta(piel)
            .frame(minHeight: 64)
        }
        .buttonStyle(EstiloPresionado())
    }

    // MARK: Cantidad y forma de pago

    /// Un renglón «etiqueta + control»: en un renglón con letra normal; apilados con letra grande (ninguna palabra se
    /// parte y el control no se corta).
    private func renglonConControl<Control: View>(_ etiqueta: String, @ViewBuilder control: () -> Control) -> some View {
        let disposicion: AnyLayout = letraGrande
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 8))
            : AnyLayout(HStackLayout(alignment: .center, spacing: 12))
        return disposicion {
            Text(etiqueta)
                .font(Tipografia.texto(17, .semibold))
                .foregroundStyle(piel.tintaSuave)
                .frame(maxWidth: .infinity, alignment: .leading)
            control()
        }
    }

    /// `[− N +]` con botones de 56 pt: cuántos boletos lleva esta venta.
    private var filaBoletos: some View {
        renglonConControl("Boletos") {
            TaquillaContador(
                valor: modelo.cantidad,
                minimo: 1,
                maximo: max(1, modelo.maxCantidad),
                lado: 56,
                tamanoCifra: 32,
                nombre: "Boletos",
                espacio: 8,
                anchoCifra: 44
            ) { nueva in
                modelo.cambiarCantidad(nueva)
            }
        }
    }

    /// `[Efectivo | Tarjeta | Mixto]`, o «Sin cobro: cortesía» si la venta es una cortesía.
    @ViewBuilder
    private var selectorDePago: some View {
        if modelo.esCortesia {
            Text("Sin cobro: cortesía")
                .font(Tipografia.texto(17, .semibold))
                .foregroundStyle(piel.tinta)
                .frame(maxWidth: .infinity, minHeight: 56)
                .background(piel.destacado, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
        } else {
            TaquillaSelectorMetodo(
                opciones: TaquillaMetodoPago.deCobro,
                seleccion: modelo.metodo,
                bloqueado: modelo.hayCobroSinConfirmar || modelo.cobrando
            ) { metodo in
                modelo.elegirMetodo(metodo)
            }
        }
    }

    // MARK: Resumen de la venta

    /// La venta: qué se vende, de dónde sale el total (UN solo desglose por pantalla: el de aquí), la cantidad y la forma
    /// de pago cuando no van en la barra de abajo, el botón de cobrar cuando va pegado al total, el descuento y las dos
    /// autorizaciones del gerente.
    private func resumenDeVenta(conBoletos: Bool, conPago: Bool, conCobro: Bool) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            if modelo.oferta != nil {
                VStack(alignment: .leading, spacing: 2) {
                    Text("Venta")
                        .font(Tipografia.texto(17, .semibold))
                        .foregroundStyle(piel.tintaSuave)
                    // «1 boleto · General»: la zona se nombra una sola vez.
                    TaquillaLineaDePartes(texto: modelo.resumenVenta, tamano: 21, peso: .bold, color: piel.tinta)
                }
            }
            if conBoletos {
                filaBoletos
            }
            if let c = modelo.cotizacion {
                VStack(alignment: .leading, spacing: 6) {
                    TaquillaFilaDato(titulo: "Total", valor: Formato.moneda(c.total), resaltar: true)
                    Text(c.desglose)
                        .font(Tipografia.texto(17))
                        .foregroundStyle(piel.tintaSuave)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            if conPago && cobroVisible && modelo.errorCotizacion == nil {
                selectorDePago
            }
            if conCobro {
                botonDeCobro
            }
            if !modelo.codigoPromo.isEmpty {
                filaCodigoAplicado
            }
            if modelo.esCortesia {
                filaCortesiaAutorizada
            }
            Divider().overlay(piel.borde)
            opcionesDelGerente
        }
        .tarjeta(piel)
    }

    private var filaCodigoAplicado: some View {
        HStack(spacing: 10) {
            Image(systemName: "tag.fill")
                .foregroundStyle(piel.exito)
                .accessibilityHidden(true)
            Text("Código \(modelo.codigoPromo)")
                .font(Tipografia.texto(17, .semibold))
                .foregroundStyle(piel.tinta)
                .lineLimit(1)
            Spacer(minLength: 8)
            Button("Quitar") { modelo.quitarCodigo() }
                .font(Tipografia.texto(17, .semibold))
                .foregroundStyle(piel.peligro)
                .frame(minHeight: 44)
        }
    }

    private var filaCortesiaAutorizada: some View {
        HStack(spacing: 10) {
            Image(systemName: "gift.fill")
                .foregroundStyle(piel.acento)
                .accessibilityHidden(true)
            Text("Cortesía autorizada")
                .font(Tipografia.texto(17, .semibold))
                .foregroundStyle(piel.tinta)
            Spacer(minLength: 8)
            Button("Quitar") { modelo.quitarCortesia() }
                .font(Tipografia.texto(17, .semibold))
                .foregroundStyle(piel.peligro)
                .frame(minHeight: 44)
        }
    }

    /// «Cortesía» y «Código» piden el PIN del gerente antes de aplicarse; la línea de arriba dice qué hace cada una.
    private var opcionesDelGerente: some View {
        let disposicion: AnyLayout = letraGrande
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 8))
            : AnyLayout(HStackLayout(alignment: .center, spacing: 8))
        return VStack(alignment: .leading, spacing: 8) {
            Text("Con el PIN del gerente: cortesía (sin cobro) o código de descuento.")
                .font(Tipografia.texto(15))
                .foregroundStyle(piel.tintaSuave)
                .fixedSize(horizontal: false, vertical: true)
            disposicion {
                fichaDelGerente(
                    titulo: "Cortesía",
                    icono: "gift.fill",
                    activa: modelo.esCortesia,
                    habilitada: modelo.cotizacion != nil
                ) {
                    if modelo.esCortesia { modelo.quitarCortesia() } else { autorizar = .cortesia }
                }
                fichaDelGerente(
                    titulo: "Código",
                    icono: "tag.fill",
                    activa: !modelo.codigoPromo.isEmpty,
                    habilitada: modelo.cotizacion != nil && !modelo.esCortesia
                ) {
                    if modelo.codigoPromo.isEmpty { autorizar = .codigo } else { modelo.quitarCodigo() }
                }
            }
        }
    }

    private func fichaDelGerente(
        titulo: String,
        icono: String,
        activa: Bool,
        habilitada: Bool,
        accion: @escaping () -> Void
    ) -> some View {
        Button(action: accion) {
            HStack(spacing: 8) {
                Image(systemName: activa ? "checkmark.circle.fill" : icono)
                    .font(.system(size: 18, weight: .semibold))
                Text(titulo)
                    .font(Tipografia.texto(17, .bold))
            }
            .foregroundStyle(activa ? piel.sobreAcento : piel.tinta)
            .frame(maxWidth: .infinity, minHeight: 52)
            .background(
                activa ? piel.acento : piel.superficie,
                in: RoundedRectangle(cornerRadius: 14, style: .continuous)
            )
            .overlay(
                RoundedRectangle(cornerRadius: 14, style: .continuous)
                    .stroke(activa ? piel.acento : piel.borde, lineWidth: 1)
            )
            .opacity(habilitada || activa ? 1 : 0.45)
        }
        .buttonStyle(EstiloPresionado())
        .disabled(!habilitada && !activa)
        .accessibilityLabel(activa ? "\(titulo) aplicada. Toca para quitarla" : "\(titulo), con el PIN del gerente")
    }

    // MARK: Barra de cobro

    /// La barra anclada abajo. Con letra normal lleva la forma de pago y el botón; con letra grande, solo el botón con
    /// el total (una línea) y la forma de pago está en el desplazamiento (TQ-06). El desglose NO se repite aquí: ya está
    /// en la tarjeta de la venta.
    @ViewBuilder
    private var barraCobro: some View {
        if cobroVisible {
            TaquillaBarraInferior {
                if !pagoEnDesplazamiento && modelo.errorCotizacion == nil {
                    selectorDePago
                }
                botonDeCobro
            }
        }
    }

    /// El botón «Cobrar $X» (o, si falló la cotización, el aviso y «Calcular el total otra vez»). 64 pt de alto.
    @ViewBuilder
    private var botonDeCobro: some View {
        if let error = modelo.errorCotizacion {
            BannerAviso(texto: error, tipo: .error, tamano: 17)
            BotonPrincipal(titulo: "Calcular el total otra vez", icono: "arrow.clockwise", alto: 64, tamano: 19) {
                modelo.reintentarCotizacion()
            }
        } else {
            BotonPrincipal(
                titulo: tituloDeCobrar,
                icono: modelo.esCortesia ? "gift.fill" : "creditcard.fill",
                cargando: modelo.cotizando,
                alto: 64,
                tamano: 20
            ) {
                mostrarCobro = true
            }
            .disabled(!modelo.puedeCobrar)
            .accessibilityIdentifier("taquilla.vender.cobrar")
        }
    }

    private var tituloDeCobrar: String {
        if modelo.cotizando { return "Calculando…" }
        if modelo.esCortesia { return "Cortesía" }
        guard let c = modelo.cotizacion else { return "Cobrar" }
        return "Cobrar " + Formato.moneda(c.total)
    }

    // MARK: Hojas

    private var hojaFunciones: some View {
        TaquillaFuncionesHoja(
            funciones: modelo.funciones.valor ?? [],
            elegida: modelo.funcionId
        ) { id in
            modelo.elegirFuncion(id)
        }
        .taquillaHoja(piel)
    }

    private var hojaComprador: some View {
        let enlace = Binding<TaquillaComprador>(
            get: { modelo.comprador },
            set: { modelo.comprador = $0 }
        )
        return TaquillaCompradorHoja(comprador: enlace)
            .taquillaHoja(piel)
    }

    private var hojaCobro: some View {
        TaquillaCobroHoja(modelo: modelo, entregar: entregar)
            .taquillaHoja(piel)
    }

    private func hojaAutorizar(_ tipo: TaquillaAutorizacion) -> some View {
        TaquillaAutorizarHoja(modelo: modelo, tipo: tipo)
            .taquillaHoja(piel)
    }
}
