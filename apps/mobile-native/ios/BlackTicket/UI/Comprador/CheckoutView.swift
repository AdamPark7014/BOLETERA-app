import SwiftUI

/// Pago de lugares apartados. Se empuja desde la ficha del evento.
/// El total sale del servidor; el cobro usa una llave de idempotencia por intento; sin toque doble.
@MainActor
struct CheckoutView: View {
    @Environment(SessionStore.self) private var sesion
    @Environment(\.piel) private var piel
    @State private var modelo: CheckoutModelo

    /// Se creó la orden: la ficha olvida los lugares apartados (ya están en la orden).
    let alCrearOrden: () -> Void
    /// Se terminó: la ficha cierra el pago.
    let alTerminar: () -> Void
    /// El apartado venció y la persona vuelve al evento.
    let alVencer: () -> Void

    init(
        apartado: CompraApartado,
        alCrearOrden: @escaping () -> Void = {},
        alTerminar: @escaping () -> Void,
        alVencer: @escaping () -> Void
    ) {
        _modelo = State(initialValue: CheckoutModelo(apartado: apartado))
        self.alCrearOrden = alCrearOrden
        self.alTerminar = alTerminar
        self.alVencer = alVencer
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Esp.m) {
                contenido
            }
            // El pago es una columna centrada de 640 pt: en iPad y en iPhone acostado no se estira de lado a lado.
            .compradorAnchoLegible(Adaptable.anchoForma)
            .padding(Esp.margen)
            .padding(.bottom, Esp.l)
        }
        .scrollDismissesKeyboard(.interactively)
        .background(piel.fondo.ignoresSafeArea())
        // El pago va a pantalla completa: la barra de «Pagar» queda sola abajo, sin la de pestañas.
        .ocultaBarraInferior()
        .navigationTitle("Pago")
        .navigationBarTitleDisplayMode(.inline)
        .toolbarBackground(piel.fondo, for: .navigationBar)
        .toolbarBackground(.visible, for: .navigationBar)
        .navigationBarBackButtonHidden(modelo.fase == .pagado)
        .safeAreaInset(edge: .bottom, spacing: 0) { barraPago }
        .onAppear { modelo.prellenar(usuario: sesion.usuario) }
        // Con `id`, el reloj arranca otra vez si la orden se descarta (pago fallido) y se vuelve a editar.
        .task(id: modelo.orden?.publicId) { await modelo.correrReloj() }
        .task(id: modelo.claveCotizacion) { await modelo.cotizar(api: sesion.comprador) }
        .onChange(of: modelo.orden?.publicId) { (_: String?, nuevo: String?) in
            if nuevo != nil { alCrearOrden() }
        }
        .sheet(
            isPresented: $modelo.mostrarBanco,
            onDismiss: { Task { await modelo.bancoCerrado(api: sesion.comprador) } }
        ) {
            CheckoutBancoHoja(url: modelo.urlBanco)
        }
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
                if modelo.vencido {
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
