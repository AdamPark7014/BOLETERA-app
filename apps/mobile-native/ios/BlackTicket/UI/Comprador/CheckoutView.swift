import SwiftUI

/// Pago de lugares apartados. Se empuja desde la ficha del evento.
/// El total sale del servidor; el cobro usa una llave de idempotencia por intento; sin toque doble.
@MainActor
struct CheckoutView: View {
    @Environment(SessionStore.self) private var sesion
    @Environment(\.piel) private var piel
    @Environment(\.medidasComprador) private var medidas
    @Environment(\.dynamicTypeSize) private var tamano
    @Environment(\.dismiss) private var cerrar
    // Opcional: la hoja de la lista de espera no lleva `CompradorNavegacion`.
    @Environment(CompradorNavegacion.self) private var nav: CompradorNavegacion?
    @Environment(\.cerrarHojaCompra) private var cerrarHoja
    @State private var modelo: CheckoutModelo
    @Environment(\.scenePhase) private var escena

    /// Se creó la orden: la ficha olvida los lugares apartados (ya están en la orden).
    let alCrearOrden: () -> Void
    /// Se terminó: la ficha cierra el pago.
    let alTerminar: () -> Void
    /// El apartado venció y la persona vuelve al evento.
    let alVencer: () -> Void
    /// «Elegir otra vez» / «Volver al evento» tras `HOLD_NOT_YOURS`: la ficha suelta los lugares y cierra el pago.
    let alElegirDeNuevo: () -> Void
    /// Los lugares ya se soltaron aquí (segundo rechazo): la ficha deja de ofrecer «Continuar al pago».
    let alSoltarse: () -> Void

    init(
        apartado: CompraApartado,
        rechazos: RechazosDeApartado = RechazosDeApartado(),
        alCrearOrden: @escaping () -> Void = {},
        alTerminar: @escaping () -> Void,
        alVencer: @escaping () -> Void,
        alElegirDeNuevo: (() -> Void)? = nil,
        alSoltarse: @escaping () -> Void = {}
    ) {
        _modelo = State(initialValue: CheckoutModelo(apartado: apartado, rechazos: rechazos))
        self.alElegirDeNuevo = alElegirDeNuevo ?? alVencer
        self.alSoltarse = alSoltarse
        self.alCrearOrden = alCrearOrden
        self.alTerminar = alTerminar
        self.alVencer = alVencer
    }

    /// El pago v4, en cualquier tamaño y posición. Con letra grande el pago se queda en v4 y solo se reacomoda (maqueta 9b); la compra
    /// terminada, que aún no se reacomoda, vuelve a la de siempre.
    private var usaV4: Bool {
        piel.v2 && !(modelo.fase == .pagado && Adaptable.esLetraGrande(tamano))
    }

    /// iPhone acostado o iPad horizontal: lo comprado, el total y «Pagar» a la izquierda; los datos y la forma de pago a la derecha.
    /// Con letra grande cada columna quedaría muy angosta: sigue en una.
    private var enDosColumnas: Bool {
        usaV4 && modelo.fase == .editando && !Adaptable.esLetraGrande(tamano)
            && Adaptable.dosPaneles(ancho: medidas.ancho, alto: medidas.alto)
    }

    var body: some View {
        marco
            .onAppear { modelo.prellenar(usuario: sesion.usuario) }
            // Con `id`, el reloj arranca otra vez si la orden se descarta (pago fallido) o si el servidor dice otro vencimiento.
            .task(id: modelo.idDeReloj) { await modelo.correrReloj() }
            // El reloj del apartado es el del servidor: se le pregunta al abrir y al volver a la app, y se renueva solo si la
            // persona sigue usando el pago.
            .task(id: escena) {
                guard escena == .active else { return }
                await modelo.confirmarApartado(api: sesion.comprador)
                while !Task.isCancelled {
                    try? await Task.sleep(nanoseconds: 1_000_000_000)
                    await modelo.renovarSiSigueEnElPago(api: sesion.comprador)
                }
            }
            .background(AnotaToques { modelo.notarActividad() })
            .onChange(of: modelo.campos) { modelo.camposCambiaron() }
            // Tipos, cupón, forma de pago y meses: cualquiera que cambie vuelve a pedir el total al servidor.
            .task(id: modelo.idDeCotizacion) { await modelo.cotizar(api: sesion.comprador) }
            .onChange(of: modelo.orden?.publicId) { (_: String?, nuevo: String?) in
                if nuevo != nil { alCrearOrden() }
            }
            .onChange(of: modelo.apartadoNoValido) { (_: ApartadoNoValido?, nuevo: ApartadoNoValido?) in
                if nuevo?.repetido == true { alSoltarse() }
            }
            .sheet(
                isPresented: $modelo.mostrarBanco,
                onDismiss: { Task { await modelo.bancoCerrado(api: sesion.comprador) } }
            ) {
                CheckoutBancoHoja(url: modelo.urlBanco)
            }
    }

    // MARK: Marco

    /// La pantalla con sus barras: la de siempre o la v4 (barra propia arriba, sin la del sistema).
    private var marco: some View {
        Group {
            if enDosColumnas { dosColumnas } else { unaColumna }
        }
        .scrollDismissesKeyboard(.interactively)
        .scrollIndicators(usaV4 ? .hidden : .automatic)
        .background((usaV4 ? piel.v4.bg : piel.fondo).ignoresSafeArea())
        // El pago va a pantalla completa: la barra de «Pagar» queda sola abajo, sin la de pestañas.
        .ocultaBarraInferior()
        .navigationTitle("Pago")
        .navigationBarTitleDisplayMode(.inline)
        .toolbarBackground(piel.fondo, for: .navigationBar)
        .toolbarBackground(.visible, for: .navigationBar)
        .toolbar(usaV4 ? Visibility.hidden : Visibility.visible, for: .navigationBar)
        // Confirmado el pago ya no se vuelve al formulario: ni flecha ni gesto.
        .background { if usaV4 && modelo.fase != .pagado { HabilitarGestoDeVolver() } }
        .navigationBarBackButtonHidden(modelo.fase == .pagado)
        .safeAreaInset(edge: .top, spacing: 0) { barraSuperiorV4 }
        .safeAreaInset(edge: .bottom, spacing: 0) { if usaV4 { if !enDosColumnas { barraPagoV4 } } else { barraPago } }
    }

    private var unaColumna: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: usaV4 ? V4Espacio.s3 : Esp.m) {
                if usaV4 { contenidoV4 } else { contenido }
            }
            // El pago es una columna centrada de 640 pt: en iPad y en iPhone acostado no se estira de lado a lado.
            .compradorAnchoLegible(Adaptable.anchoForma)
            .padding(usaV4 ? V4Espacio.margen : Esp.margen)
            .padding(.top, usaV4 ? V4Espacio.s1 : 0)
            .padding(.bottom, usaV4 ? V4Espacio.s6 : Esp.l)
        }
        // Al entrar el pago la pantalla empieza arriba: quien leía la referencia abajo tiene que ver «¡Listo!».
        .id(modelo.fase == .pagado)
    }

    private var dosColumnas: some View {
        HStack(alignment: .top, spacing: 0) {
            VStack(spacing: 0) {
                columna { V4PagoLoComprado(modelo: modelo) }
                barraPagoV4
            }
            // El teclado solo recorta la columna donde se escribe: aquí taparía el total.
            .ignoresSafeArea(.keyboard, edges: .bottom)
            columna { V4PagoDatosYMetodo(modelo: modelo) }
        }
        .frame(maxWidth: Adaptable.anchoContenido)
        .frame(maxWidth: .infinity)
    }

    private func columna<Contenido: View>(@ViewBuilder _ contenido: () -> Contenido) -> some View {
        ScrollView {
            VStack(alignment: .leading, spacing: V4Espacio.s3) { contenido() }
                .padding(.horizontal, V4Espacio.margen)
                .padding(.top, V4Espacio.s2)
                .padding(.bottom, V4Espacio.s4)
        }
        .frame(maxWidth: .infinity)
    }

    // MARK: v4

    @ViewBuilder
    private var barraSuperiorV4: some View {
        if usaV4 && modelo.fase != .pagado {
            let reloj: V4PagoRelojEstado = V4PagoLogica.reloj(
                segundos: modelo.segundos, vencido: modelo.vencido, hayOrden: modelo.orden != nil)
            V4PagoBarra(titulo: "Pago", reloj: reloj, alVolver: { cerrar() })
        }
    }

    /// Contenido por fase con el diseño v4; el pago confirmado conserva `CheckoutPagado`.
    @ViewBuilder
    private var contenidoV4: some View {
        switch modelo.fase {
        case .editando:
            V4PagoFormulario(modelo: modelo)
        case .verificando:
            V4PagoEvento(modelo: modelo)
            EstadoCargandoView(texto: "Revisando tu pago…")
        case .pendiente:
            V4PagoEvento(modelo: modelo)
            V4PagoPendiente(modelo: modelo)
        case .referencia:
            V4PagoEvento(modelo: modelo)
            V4PagoReferencia(modelo: modelo, alTerminar: alTerminar)
        case .pagado:
            CheckoutPagado(modelo: modelo, alTerminar: alTerminar)
        }
    }

    @ViewBuilder
    private var barraPagoV4: some View {
        if modelo.fase == .editando {
            V4PagoBarraInferior(
                modelo: modelo,
                conTotal: enDosColumnas,
                alVencer: alVencer,
                alElegirDeNuevo: alElegirDeNuevo,
                alPagar: { Task { await modelo.pagar(api: sesion.comprador) } },
                alVerCompra: { (enProceso: CompraEnProceso) in verCompraEnProceso(enProceso) }
            )
        }
    }

    /// «Ir a Mis boletos» / «Ver mi compra»: sale del pago a Boletos (a la orden si el API la nombró). No suelta los lugares ni vuelve
    /// a cobrar: el pago nunca es el destino.
    private func verCompraEnProceso(_ enProceso: CompraEnProceso) {
        var folio: String?
        if case .compra(let id) = enProceso.destino { folio = id }
        alTerminar()
        nav?.irABoletos(abrirOrden: folio)
        cerrarHoja?()
    }

    // MARK: Contenido por fase

    @ViewBuilder
    private var contenido: some View {
        switch modelo.fase {
        case .editando:
            CheckoutFormulario(modelo: modelo, alVencer: alVencer)
        case .verificando:
            CheckoutResumen(modelo: modelo)
            EstadoCargandoView(texto: "Revisando tu pago…")
        case .pendiente:
            CheckoutResumen(modelo: modelo)
            CheckoutPendiente(modelo: modelo)
        case .referencia:
            CheckoutResumen(modelo: modelo)
            CheckoutReferencia(modelo: modelo, alTerminar: alTerminar)
        case .pagado:
            CheckoutPagado(modelo: modelo, alTerminar: alTerminar)
        }
    }

    // MARK: Barra de pago

    @ViewBuilder
    private var barraPago: some View {
        if modelo.fase == .editando {
            VStack(spacing: 8) {
                if let enProceso = modelo.compraEnProceso {
                    // Un intento anterior sigue en curso y pudo cobrar: ni «Pagar» ni «no se cobró» (igual que la web).
                    BannerAviso(texto: CompraEnProceso.mensaje, tipo: .aviso)
                        .accessibilityIdentifier("checkout.compra-en-proceso")
                    BotonPrincipal(titulo: enProceso.tituloPrincipal, icono: "ticket.fill") {
                        verCompraEnProceso(enProceso)
                    }
                    .accessibilityIdentifier("checkout.ver-compra")
                    BotonSecundario(titulo: CompraEnProceso.revisarOtraVez, icono: "arrow.clockwise") {
                        Task { await modelo.pagar(api: sesion.comprador) }
                    }
                    .disabled(!modelo.puedePagar || modelo.procesando)
                    .accessibilityIdentifier("checkout.revisar-otra-vez")
                } else if let rechazo = modelo.apartadoNoValido {
                    BannerAviso(texto: rechazo.mensaje, tipo: .error)
                        .accessibilityIdentifier("checkout.apartado-no-valido")
                    BotonPrincipal(titulo: rechazo.boton, icono: "arrow.uturn.backward") {
                        alElegirDeNuevo()
                    }
                    .accessibilityIdentifier("checkout.elegir-de-nuevo")
                } else if modelo.vencido {
                    BotonPrincipal(titulo: "Volver al evento", icono: "arrow.uturn.backward") {
                        alVencer()
                    }
                } else {
                    // v2: el total ya es lo más grande de la pantalla (arriba) y el botón lo repite («Pagar $892.80»): la fila
                    // «Total» de la barra era el tercer aviso del mismo número.
                    if !piel.v2 { barraTotal }
                    // Con qué se paga, a la vista antes del botón: el método vive más abajo en la pantalla y no se veía.
                    resumenDePago
                    BotonPrincipal(
                        titulo: CheckoutLogica.textoBoton(
                            bloqueo: modelo.bloqueo,
                            metodo: modelo.metodo,
                            total: modelo.total
                        ),
                        icono: modelo.metodo == "CARD" ? "lock.fill" : "doc.text.fill",
                        cargando: modelo.procesando
                    ) {
                        Task { await modelo.pagar(api: sesion.comprador) }
                    }
                    .disabled(!modelo.puedePagar)
                    .accessibilityIdentifier("checkout.pagar")
                    if let motivo = motivoBloqueo {
                        Text(motivo)
                            .font(Tipografia.texto(13))
                            .foregroundStyle(piel.tintaSuave)
                            .multilineTextAlignment(.center)
                    }
                }
            }
            // El botón no se estira: columna centrada de 640 pt con el fondo de la barra a todo el ancho.
            .compradorAnchoLegible(Adaptable.anchoForma)
            .padding(.horizontal, Esp.margen)
            .padding(.top, 10)
            .padding(.bottom, Esp.s)
            .frame(maxWidth: .infinity)
            .background(piel.superficie.ignoresSafeArea(edges: .bottom))
            .overlay(alignment: .top) { Rectangle().fill(piel.borde).frame(height: 1) }
        }
    }

    /// «Pagas con tarjeta» (o SPEI, OXXO, MSI) junto al botón de pagar.
    @ViewBuilder
    private var resumenDePago: some View {
        if !modelo.metodos.isEmpty {
            HStack(spacing: Esp.s) {
                IconoBT(CompraTextos.iconoMetodo(modelo.metodo), tam: 16)
                    .foregroundStyle(piel.tintaSuave)
                    .accessibilityHidden(true)
                Text(modelo.resumenDePago)
                    .font(Tipografia.texto(13, .semibold))
                    .foregroundStyle(piel.tintaSuave)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .frame(maxWidth: .infinity, alignment: .center)
            .accessibilityElement(children: .combine)
            .accessibilityIdentifier("checkout.resumen-pago")
        }
    }

    /// «Total» y el monto en una fila; con letra grande, uno debajo del otro: el monto nunca se corta.
    private var barraTotal: some View {
        ViewThatFits(in: .horizontal) {
            HStack {
                Text("Total")
                    .font(Tipografia.texto(15, .semibold))
                    .foregroundStyle(piel.tintaSuave)
                Spacer()
                montoTotal
            }
            VStack(alignment: .leading, spacing: Esp.mini) {
                Text("Total")
                    .font(Tipografia.texto(15, .semibold))
                    .foregroundStyle(piel.tintaSuave)
                montoTotal
            }
        }
        .accessibilityElement(children: .combine)
    }

    @ViewBuilder
    private var montoTotal: some View {
        if let total = modelo.total {
            Text(Formato.precio(total))
                .font(Tipografia.cifra(24))
                .foregroundStyle(piel.acento)
                .fixedSize(horizontal: false, vertical: true)
        } else if modelo.cotizando {
            ProgressView().tint(piel.acento)
        } else {
            Text("—")
                .font(Tipografia.cifra(24))
                .foregroundStyle(piel.tintaSuave)
        }
    }

    /// Por qué el botón está apagado, salvo cuando el motivo ya se ve en otra parte de la pantalla.
    private var motivoBloqueo: String? {
        if modelo.errorCotizacion != nil { return nil }
        return CheckoutLogica.textoBloqueo(modelo.bloqueo)
    }
}

// MARK: Hoja del banco

/// El banco se abre dentro de la app. Al cerrarla se pregunta «¿Ya pagaste?».
struct CheckoutBancoHoja: View {
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar
    let url: URL?

    var body: some View {
        VStack(spacing: 0) {
            HStack {
                Text("Pago seguro")
                    .font(Tipografia.texto(17, .bold))
                    .foregroundStyle(piel.tinta)
                Spacer()
                Button("Cerrar") { cerrar() }
                    .font(Tipografia.texto(16, .semibold))
                    .foregroundStyle(piel.acento)
                    .frame(minWidth: 44, minHeight: 44)
                    .accessibilityIdentifier("checkout.banco-cerrar")
            }
            .padding(.horizontal, 16)
            .padding(.top, 10)
            .background(piel.fondo)
            if let url {
                VistaSafari(url: url)
            } else {
                EstadoErrorView(mensaje: "No se pudo abrir el banco. Inténtalo de nuevo.")
            }
        }
        .background(piel.fondo.ignoresSafeArea())
        .presentationDetents([.large])
        .presentationDragIndicator(.visible)
    }
}
