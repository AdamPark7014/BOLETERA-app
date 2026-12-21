import SwiftUI

/// Una página web para abrir dentro de la app (el pago del banco).
struct ReventaPaginaPago: Identifiable {
    let id = UUID()
    let url: URL
}

/// Hoja para comprar un boleto de la reventa oficial.
///
/// 1. «Comprar» pide al servidor que aparte el boleto (`POST resale/listings/:id/buy`) y devuelve la liga de pago.
/// 2. La liga se abre dentro de la app (`VistaSafari`) y, mientras se paga, se pregunta cada 3 segundos
///    (`GET resale/checkouts/:publicId`) hasta que el estado cambie o pasen 2 minutos.
/// 3. Ya pagado, el comprador recibe un QR nuevo y el del vendedor deja de servir: eso lo hace el servidor.
///
/// El precio, el cargo y el total los calcula el servidor; aquí solo se enseñan.
@MainActor
struct ReventaComprarHoja: View {
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar
    @Environment(SessionStore.self) private var sesion
    @Environment(\.medidasComprador) private var medidas
    @Environment(\.verticalSizeClass) private var claseVertical
    @Environment(\.dynamicTypeSize) private var tamanoLetra

    let anuncio: ReventaAnuncio
    /// Se llama una sola vez cuando el pago quedó confirmado, con el folio de la orden nueva si se conoce.
    var alPagarse: (String?) -> Void = { _ in }

    private enum Fase {
        case confirmar
        case iniciando
        case esperandoPago
        case pagada
        case fallo(String)
        case devolucion
        case sinRespuesta
    }

    @State private var fase: Fase = .confirmar
    @State private var compra: ReventaCompraIniciada?
    @State private var paginaPago: ReventaPaginaPago?
    /// Sube cada vez que la persona pide revisar el pago otra vez.
    @State private var intentoDeRevision = 0

    /// La hoja v4 (teléfono vertical, letra normal); en iPad, iPhone acostado o letra enorme sigue la de siempre.
    private var usaV4: Bool {
        piel.v2 && V4InicioContenido.aplica(ancho: medidas.ancho) && claseVertical != .compact && !Adaptable.esLetraGrande(tamanoLetra)
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: usaV4 ? V4Espacio.s4 : 16) {
                if usaV4 {
                    V4HojaCabecera(titulo: "Boleto de reventa", evento: anuncio.evento ?? "Evento", detalle: anuncio.lugar)
                } else {
                    encabezado
                }
                cuerpo
            }
            .padding(usaV4 ? V4Espacio.margen : 20)
        }
        .scrollIndicators(.hidden)
        .background((usaV4 ? piel.v4.bg : piel.fondo).ignoresSafeArea())
        .presentationDetents([.large])
        .presentationDragIndicator(.visible)
        .presentationBackground(usaV4 ? piel.v4.bg : piel.fondo)
        .presentationCornerRadius(usaV4 ? V4Radio.xxl : nil)
        .interactiveDismissDisabled(estaIniciando)
        .task(id: idDeRevision) {
            await revisarPago()
        }
        .sheet(item: $paginaPago) { pagina in
            VistaSafari(url: pagina.url).ignoresSafeArea()
        }
    }

    private var estaIniciando: Bool {
        if case .iniciando = fase { return true }
        return false
    }

    /// Cambia al empezar el cobro y cada vez que se pide revisar de nuevo: reinicia la espera.
    private var idDeRevision: String? {
        guard let compra, case .esperandoPago = fase else { return nil }
        return "\(compra.publicId)-\(intentoDeRevision)"
    }

    // MARK: Partes

    private var encabezado: some View {
        HStack(spacing: 12) {
            IconoCuadro(sistema: "tag.fill", color: BtAccion.marca, lado: 44)
            VStack(alignment: .leading, spacing: 2) {
                Text("Boleto de reventa")
                    .font(Tipografia.texto(20, .bold))
                    .foregroundStyle(piel.tinta)
                    .accessibilityAddTraits(.isHeader)
                Text(anuncio.evento ?? "Evento")
                    .font(Tipografia.texto(14, .semibold))
                    .foregroundStyle(piel.tintaSuave)
                    .lineLimit(2)
                if let lugar = anuncio.lugar, !lugar.isEmpty {
                    Text(lugar)
                        .font(Tipografia.texto(13))
                        .foregroundStyle(piel.tintaSuave)
                        .lineLimit(2)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    @ViewBuilder
    private var cuerpo: some View {
        switch fase {
        case .confirmar, .iniciando:
            if usaV4 { confirmacionV4 } else { confirmacion }
        case .esperandoPago:
            if usaV4 { esperandoPagoV4 } else { esperandoPago }
        case .pagada:
            if usaV4 { pagadaV4 } else { pagada }
        case .fallo(let mensaje):
            if usaV4 { falloV4(mensaje) } else { fallo(mensaje) }
        case .devolucion:
            if usaV4 { devolucionV4 } else { devolucion }
        case .sinRespuesta:
            if usaV4 { sinRespuestaV4 } else { sinRespuesta }
        }
    }

    // MARK: Sistema v4

    /// El total que manda el API (precio + `fee` del anuncio), las tres garantías y «Pagar $…».
    @ViewBuilder
    private var confirmacionV4: some View {
        let c: V4Colores = piel.v4
        let total: Double = V4ReventaLogica.totalAPagar(precio: anuncio.precio, cargo: anuncio.cargo) ?? anuncio.precio
        V4ReventaTotales(anuncio: anuncio)
        V4Tarjeta(relleno: V4Espacio.s4, radio: V4Radio.xl) {
            VStack(alignment: .leading, spacing: V4Espacio.s4) {
                V4ReventaGarantia(glifo: "seal-check", texto: "Reventa oficial: el boleto sale de la misma boletera.")
                V4ReventaGarantia(glifo: "shield-check", texto: "Verificado: el servidor revisa que el boleto siga vigente.")
                V4ReventaGarantia(glifo: "qr-code", texto: "QR nuevo al comprar: el del vendedor deja de servir.")
            }
        }
        Text(anuncio.cargo == nil
            ? "Pagas con tarjeta en la página segura del banco. El total, con el cargo por servicio, lo calcula el servidor al empezar el pago."
            : "Pagas con tarjeta en la página segura del banco.")
            .font(V4Rol.cuerpo.font)
            .foregroundStyle(c.tx2)
            .fixedSize(horizontal: false, vertical: true)
        V4Boton(
            titulo: anuncio.cargo == nil ? "Comprar por \(Formato.precio(anuncio.precio))" : "Pagar \(Formato.precio(total))",
            glifo: "lock-simple", cargando: estaIniciando
        ) {
            tocarComprar()
        }
        .disabled(estaIniciando)
        V4Boton(titulo: "Cancelar", estilo: .texto, alto: V4Espacio.toque) { cerrar() }
            .disabled(estaIniciando)
    }

    @ViewBuilder
    private var esperandoPagoV4: some View {
        let c: V4Colores = piel.v4
        V4Tarjeta(relleno: V4Espacio.s5, radio: V4Radio.xl) {
            VStack(spacing: V4Espacio.s3) {
                ProgressView().controlSize(.large).tint(c.goldText)
                Text("Esperando tu pago")
                    .v4(.cifraM)
                    .foregroundStyle(c.tx)
                if let total = compra?.total {
                    Text("Total a pagar: \(Formato.precio(total))")
                        .font(V4Rol.fuerte.font)
                        .foregroundStyle(c.tx)
                }
                Text("Termina el pago en la página del banco. En cuanto se confirme, el boleto aparece en Boletos. "
                    + "Si cierras esta hoja, aparecerá ahí cuando el pago se confirme.")
                    .font(V4Rol.cuerpo.font)
                    .foregroundStyle(c.tx2)
                    .multilineTextAlignment(.center)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .frame(maxWidth: .infinity)
            .accessibilityElement(children: .combine)
        }
        if let url = urlDePagoActual {
            V4Boton(titulo: "Abrir la página de pago", glifo: "credit-card", estilo: .tonal) {
                paginaPago = ReventaPaginaPago(url: url)
            }
        }
        V4Boton(titulo: "Ya pagué, revisar ahora", glifo: "arrow-clockwise") {
            intentoDeRevision += 1
        }
        V4Boton(titulo: "Cerrar", estilo: .texto, alto: V4Espacio.toque) { cerrar() }
    }

    @ViewBuilder
    private var pagadaV4: some View {
        V4ReventaResultado(
            glifo: "check-circle", tono: .ok, titulo: "¡Listo, es tuyo!",
            detalle: "Se confirmó el pago. Tu boleto ya está en Boletos, con un QR nuevo que solo funciona en este teléfono.")
        V4Boton(titulo: "Ver mis boletos", glifo: "ticket") { cerrar() }
    }

    @ViewBuilder
    private func falloV4(_ mensaje: String) -> some View {
        V4ReventaResultado(glifo: "warning-octagon", tono: .malo, titulo: "No se pudo comprar", detalle: mensaje)
        V4Boton(titulo: "Intentar de nuevo") {
            compra = nil
            fase = .confirmar
        }
        V4Boton(titulo: "Cerrar", estilo: .texto, alto: V4Espacio.toque) { cerrar() }
    }

    @ViewBuilder
    private var devolucionV4: some View {
        V4ReventaResultado(
            glifo: "arrow-u-up-left", tono: .info, titulo: "Estamos devolviendo tu pago",
            detalle: "El boleto ya no estaba disponible cuando se confirmó el pago. El servidor está regresando el importe a tu tarjeta.")
        V4Boton(titulo: "Entendido") { cerrar() }
    }

    @ViewBuilder
    private var sinRespuestaV4: some View {
        V4ReventaResultado(
            glifo: "clock-countdown", tono: .info, titulo: "Todavía no vemos tu pago",
            detalle: "Si ya pagaste, puede tardar un poco en confirmarse: el boleto aparecerá en Boletos. "
                + "Si no terminaste el pago, ábrelo otra vez.")
        V4Boton(titulo: "Revisar de nuevo", glifo: "arrow-clockwise") {
            fase = .esperandoPago
            intentoDeRevision += 1
        }
        if let url = urlDePagoActual {
            V4Boton(titulo: "Abrir la página de pago", glifo: "credit-card", estilo: .tonal) {
                fase = .esperandoPago
                paginaPago = ReventaPaginaPago(url: url)
            }
        }
        V4Boton(titulo: "Cerrar", estilo: .texto, alto: V4Espacio.toque) { cerrar() }
    }

    // MARK: Confirmar

    @ViewBuilder
    private var confirmacion: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text("PRECIO DEL BOLETO")
                .font(Tipografia.texto(11, .bold))
                .foregroundStyle(piel.tintaSuave)
            Text(Formato.precio(anuncio.precio))
                .font(Tipografia.cifra(34, .heavy))
                .foregroundStyle(piel.tinta)
            if let original = anuncio.precioOriginal, original > 0 {
                Text("Precio original: \(Formato.precio(original))")
                    .font(Tipografia.cifra(13, .regular))
                    .foregroundStyle(piel.tintaSuave)
            }
        }
        .tarjeta(piel)
        .accessibilityElement(children: .combine)

        VStack(alignment: .leading, spacing: 10) {
            garantia(icono: "checkmark.seal.fill", color: BtAccion.marca, texto: "Reventa oficial: el boleto sale de la misma boletera.")
            garantia(icono: "lock.shield.fill", color: BtAccion.marca, texto: "Verificado: el servidor revisa que el boleto siga vigente.")
            garantia(icono: "qrcode", color: BtAccion.marca, texto: "QR nuevo al comprar: el del vendedor deja de servir.")
        }
        .tarjeta(piel)

        Text("Pagas con tarjeta en la página segura del banco. El total, con el cargo por servicio, lo calcula el servidor al empezar el pago.")
            .font(Tipografia.texto(13))
            .foregroundStyle(piel.tintaSuave)

        BotonPrincipal(
            titulo: "Comprar por \(Formato.precio(anuncio.precio))",
            icono: "lock.fill",
            cargando: estaIniciando
        ) {
            tocarComprar()
        }
        .disabled(estaIniciando)
        BotonTexto(titulo: "Cancelar", color: piel.tintaSuave) { cerrar() }
            .frame(maxWidth: .infinity)
            .disabled(estaIniciando)
    }

    private func garantia(icono: String, color: Color, texto: String) -> some View {
        HStack(alignment: .top, spacing: 10) {
            IconoBT(icono, tam: 22).foregroundStyle(color)
            Text(texto)
                .font(Tipografia.texto(14))
                .foregroundStyle(piel.tinta)
                .frame(maxWidth: .infinity, alignment: .leading)
        }
        .accessibilityElement(children: .combine)
    }

    // MARK: Esperando

    @ViewBuilder
    private var esperandoPago: some View {
        VStack(spacing: 12) {
            ProgressView().controlSize(.large).tint(piel.acento)
            Text("Esperando tu pago")
                .font(Tipografia.texto(20, .bold))
                .foregroundStyle(piel.tinta)
            if let total = compra?.total {
                Text("Total a pagar: \(Formato.precio(total))")
                    .font(Tipografia.cifra(17, .semibold))
                    .foregroundStyle(piel.tinta)
            }
            Text("Termina el pago en la página del banco. En cuanto se confirme, el boleto aparece en Boletos. "
                + "Si cierras esta hoja, aparecerá ahí cuando el pago se confirme.")
                .font(Tipografia.texto(14))
                .foregroundStyle(piel.tintaSuave)
                .multilineTextAlignment(.center)
        }
        .frame(maxWidth: .infinity)
        .tarjeta(piel)
        .accessibilityElement(children: .combine)

        if let url = urlDePagoActual {
            BotonSecundario(titulo: "Abrir la página de pago", icono: "creditcard.fill", color: BtAccion.marca) {
                paginaPago = ReventaPaginaPago(url: url)
            }
        }
        BotonPrincipal(titulo: "Ya pagué, revisar ahora", icono: "arrow.clockwise") {
            intentoDeRevision += 1
        }
        BotonTexto(titulo: "Cerrar", color: piel.tintaSuave) { cerrar() }
            .frame(maxWidth: .infinity)
    }

    // MARK: Resultados

    @ViewBuilder
    private var pagada: some View {
        VStack(spacing: 12) {
            IconoBT("checkmark.circle.fill", tam: 57)
                .font(.system(size: 52, weight: .semibold))
                .foregroundStyle(piel.exito)
            Text("¡Listo, es tuyo!")
                .font(Tipografia.texto(22, .bold))
                .foregroundStyle(piel.tinta)
            Text("Se confirmó el pago. Tu boleto ya está en Boletos, con un QR nuevo que solo funciona en este teléfono.")
                .font(Tipografia.texto(15))
                .foregroundStyle(piel.tintaSuave)
                .multilineTextAlignment(.center)
        }
        .frame(maxWidth: .infinity)
        .padding(.top, 8)
        .accessibilityElement(children: .combine)
        BotonPrincipal(titulo: "Ver mis boletos", icono: "ticket.fill") { cerrar() }
    }

    @ViewBuilder
    private func fallo(_ mensaje: String) -> some View {
        VStack(spacing: 12) {
            IconoBT("xmark.octagon.fill", tam: 51)
                .font(.system(size: 46, weight: .semibold))
                .foregroundStyle(piel.peligro)
            Text("No se pudo comprar")
                .font(Tipografia.texto(20, .bold))
                .foregroundStyle(piel.tinta)
            Text(mensaje)
                .font(Tipografia.texto(15))
                .foregroundStyle(piel.tintaSuave)
                .multilineTextAlignment(.center)
        }
        .frame(maxWidth: .infinity)
        .padding(.top, 8)
        .accessibilityElement(children: .combine)
        BotonPrincipal(titulo: "Intentar de nuevo") {
            compra = nil
            fase = .confirmar
        }
        BotonTexto(titulo: "Cerrar", color: piel.tintaSuave) { cerrar() }
            .frame(maxWidth: .infinity)
    }

    @ViewBuilder
    private var devolucion: some View {
        VStack(spacing: 12) {
            IconoBT("arrow.uturn.backward.circle.fill", tam: 51)
                .font(.system(size: 46, weight: .semibold))
                .foregroundStyle(BtAccion.marca)
            Text("Estamos devolviendo tu pago")
                .font(Tipografia.texto(20, .bold))
                .foregroundStyle(piel.tinta)
                .multilineTextAlignment(.center)
            Text("El boleto ya no estaba disponible cuando se confirmó el pago. El servidor está regresando el importe a tu tarjeta.")
                .font(Tipografia.texto(15))
                .foregroundStyle(piel.tintaSuave)
                .multilineTextAlignment(.center)
        }
        .frame(maxWidth: .infinity)
        .padding(.top, 8)
        .accessibilityElement(children: .combine)
        BotonPrincipal(titulo: "Entendido") { cerrar() }
    }

    @ViewBuilder
    private var sinRespuesta: some View {
        VStack(spacing: 12) {
            IconoBT("clock.fill", tam: 51)
                .font(.system(size: 46, weight: .semibold))
                .foregroundStyle(BtAccion.marca)
            Text("Todavía no vemos tu pago")
                .font(Tipografia.texto(20, .bold))
                .foregroundStyle(piel.tinta)
                .multilineTextAlignment(.center)
            Text("Si ya pagaste, puede tardar un poco en confirmarse: el boleto aparecerá en Boletos. "
                + "Si no terminaste el pago, ábrelo otra vez.")
                .font(Tipografia.texto(15))
                .foregroundStyle(piel.tintaSuave)
                .multilineTextAlignment(.center)
        }
        .frame(maxWidth: .infinity)
        .padding(.top, 8)
        .accessibilityElement(children: .combine)
        BotonPrincipal(titulo: "Revisar de nuevo", icono: "arrow.clockwise") {
            fase = .esperandoPago
            intentoDeRevision += 1
        }
        if let url = urlDePagoActual {
            BotonSecundario(titulo: "Abrir la página de pago", icono: "creditcard.fill", color: BtAccion.marca) {
                fase = .esperandoPago
                paginaPago = ReventaPaginaPago(url: url)
            }
        }
        BotonTexto(titulo: "Cerrar", color: piel.tintaSuave) { cerrar() }
            .frame(maxWidth: .infinity)
    }

    // MARK: Lógica

    private var urlDePagoActual: URL? {
        CompradorBoletosLogica.urlDePago(compra?.urlPago)
    }

    private func tocarComprar() {
        guard !estaIniciando else { return }
        Task { await comprar() }
    }

    private func comprar() async {
        guard !estaIniciando else { return }
        fase = .iniciando
        do {
            let ruta = "resale/listings/\(ApiComprador.segmento(anuncio.id))/buy"
            let iniciada: ReventaCompraIniciada = try await sesion.api.post(ruta, json: [:], como: ReventaCompraIniciada.self)
            compra = iniciada
            if let url = CompradorBoletosLogica.urlDePago(iniciada.urlPago) {
                fase = .esperandoPago
                paginaPago = ReventaPaginaPago(url: url)
            } else if iniciada.demo {
                // Servidor de pruebas: no hay banco, se confirma el cobro de prueba.
                fase = .esperandoPago
                await confirmarDemo(iniciada.publicId)
            } else {
                compra = nil
                Haptica.error()
                fase = .fallo("El servidor no mandó la página de pago. Inténtalo de nuevo en un momento.")
            }
        } catch {
            if esCancelacion(error) {
                fase = .confirmar
                return
            }
            Haptica.error()
            fase = .fallo(mensajeDe(error))
        }
    }

    /// `POST resale/checkouts/:publicId/demo-confirm` (solo existe fuera de producción).
    private func confirmarDemo(_ publicId: String) async {
        do {
            let ruta = "resale/checkouts/\(ApiComprador.segmento(publicId))/demo-confirm"
            _ = try await sesion.api.post(ruta, json: [:])
        } catch {
            if esCancelacion(error) { return }
            compra = nil
            Haptica.error()
            fase = .fallo(mensajeDe(error))
        }
    }

    /// Pregunta cada 3 segundos hasta que el pago se resuelva o pasen 2 minutos.
    private func revisarPago() async {
        guard let compra, case .esperandoPago = fase else { return }
        let inicio = Date()
        while !Task.isCancelled {
            do {
                let ruta = "resale/checkouts/\(ApiComprador.segmento(compra.publicId))"
                let estado: ReventaPagoEstado = try await sesion.api.get(ruta, como: ReventaPagoEstado.self)
                switch CompradorBoletosLogica.resultadoPago(estado.estado) {
                case .pagada:
                    Haptica.exito()
                    fase = .pagada
                    alPagarse(estado.ordenPublicId)
                    return
                case .fallida:
                    Haptica.error()
                    fase = .fallo(CompradorBoletosLogica.mensajePagoFallido(estadoDelServidor: estado.estado))
                    return
                case .devolucion:
                    Haptica.aviso()
                    fase = .devolucion
                    return
                case .pendiente:
                    break
                }
            } catch {
                if esCancelacion(error) { return }
                // Una sesión vencida ya cerró la app; un mal momento de la señal no corta la espera.
                if (error as? ApiError)?.esNoAutorizado == true { return }
            }
            if Date().timeIntervalSince(inicio) >= CompradorBoletosLogica.esperaMaximaPago {
                fase = .sinRespuesta
                return
            }
            let pausa = UInt64(CompradorBoletosLogica.segundosEntreRevisiones) * 1_000_000_000
            try? await Task.sleep(nanoseconds: pausa)
        }
    }
}
