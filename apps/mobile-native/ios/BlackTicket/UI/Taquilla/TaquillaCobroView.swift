import SwiftUI

/// Hoja de cobro: el importe enorme, de dónde sale (+ cargo + IVA) y un solo botón grande abajo.
/// Rediseño 10 (20-12-2026): la forma de pago `[Efectivo | Tarjeta | Mixto]` se elige AQUÍ, arriba, y se puede cambiar con la hoja
/// abierta; con efectivo, «Exacto», los billetes sugeridos y «Otro monto», y el cambio grande antes de confirmar.
///
/// - Efectivo: «Exacto» viene marcado (dos toques en total). Total, «¿Con cuánto paga?» y Cambio se ven sin desplazar;
///   con el teléfono acostado la hoja se parte en dos columnas (Total y Cambio a la izquierda, los montos a la
///   derecha). «Otro monto» sin monto tecleado deja el botón apagado.
/// - Tarjeta: se cobra en la terminal del banco, en dos pasos. «Confirmar total» aparta y ensaya en el servidor (la terminal
///   no se toca); «Cobra en la terminal» (`TaquillaTerminalView`) enseña la venta congelada y «Ya cobré» la registra.
/// - Mixto: lo que se paga en efectivo; el resto va con tarjeta, con los mismos dos pasos por la parte de tarjeta.
/// - Cortesía: sin cobro, ya autorizada con el PIN del gerente.
///
/// Mientras se envía, la hoja no se puede cerrar con el dedo.
@MainActor
struct TaquillaCobroHoja: View {
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar
    /// Teléfono acostado: poca altura, la hoja usa dos columnas y fichas de 52 pt.
    @Environment(\.verticalSizeClass) private var claseVertical
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    let modelo: TaquillaVenderModelo
    /// Para entregar los boletos recién cobrados desde la pantalla de «Cobrado» (TQ3-05). Sin él no se ofrece entregar.
    var entregar: TaquillaEntregarModelo? = nil
    /// Abierta para una venta que quedó con la terminal de por medio (al reabrir la app): al resolverla, la hoja se cierra.
    var recuperacion = false

    @State private var recibidoTexto = ""
    @State private var otroMonto = false
    @State private var confirmarSalida = false
    /// Cuándo se abrió Cobrar (reloj monótono): recién abierto, confirmar no hace nada (`GraciaDeCobro`).
    @State private var abiertoEn = ProcessInfo.processInfo.systemUptime

    private var compacto: Bool { return claseVertical == .compact }

    /// Lo que hace falta para «Cambiar de zona o cantidad» tras cobrar: el evento y sus zonas. No se ofrece con asientos exactos
    /// (el cambio por zona no los conserva), con cortesía ni con la venta guardada sin señal.
    private var origenDelCambio: TaquillaCambioOrigen? {
        if let c = modelo.cobradoDeTerminal {
            // La venta de la terminal es la congelada, aunque en Vender ya haya otra cosa a la vista.
            guard c.resumen.asientos.isEmpty, let f = modelo.funciones.valor?.first(where: { $0.id == c.eventoId }) else {
                return nil
            }
            return TaquillaCambioOrigen(eventId: f.id, ofertas: f.ofertas, ofertaActualId: c.ofertaId)
        }
        guard let f = modelo.funcion else { return nil }
        if modelo.conAsientos || modelo.guardadaSinSenal || modelo.metodoCobrado == .cortesia { return nil }
        return TaquillaCambioOrigen(eventId: f.id, ofertas: f.ofertas, ofertaActualId: modelo.oferta?.id)
    }

    private var comprador: TaquillaComprador { return modelo.cobradoDeTerminal?.comprador ?? modelo.comprador }

    /// Tarjeta o mixto sin red: no se cobra con la terminal.
    private var sinRed: Bool {
        return CobroConTerminal.sinRed(
            metodo: metodo, cortesia: modelo.esCortesia, sinConexion: modelo.cajaDeLaVenta?.sinSenal == true
        )
    }

    /// La recuperación ya no tiene nada que enseñar (se contestó «No pasó», se pasó a devolver…).
    private var sinNadaQueRecuperar: Bool {
        return recuperacion && modelo.cobrado == nil && modelo.cobroEnTerminal == nil && modelo.anotadoAhora == nil
    }

    private var metodo: TaquillaMetodoPago { return modelo.metodoEfectivo }
    /// Con tarjeta o mixto la cifra no se enseña hasta que el servidor la confirma (TQ5-01): antes sería una cotización sin
    /// verificar, y esa es la que el cajero teclearía en la terminal. Efectivo y cortesía: siempre.
    private var cifraLista: Bool { return !modelo.exigeTotalVerificado || modelo.totalVerificado || modelo.hayCobroSinConfirmar }
    private var textoDelTotal: String { return cifraLista ? Formato.moneda(total) : "—" }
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
                    referencia: modelo.referenciaCobrada,
                    orden: ordenCobrada(cobro),
                    entregar: entregar,
                    guardadaSinSenal: modelo.guardadaSinSenal,
                    estimado: modelo.guardadaSinSenal && modelo.cotizacionEstimada,
                    caja: modelo.cajaDeLaVenta,
                    correo: TaquillaCompartir.correoRealDe(comprador),
                    zona: modelo.cobradoDeTerminal?.resumen.zona ?? modelo.oferta?.nombre ?? "",
                    origenDelCambio: origenDelCambio
                ) {
                    modelo.nuevaVenta()
                    cerrar()
                }
            } else if let anotada = modelo.anotadoAhora {
                TaquillaPendienteView(modelo: modelo, cobro: anotada) {
                    modelo.siguienteVentaTrasAnotar()
                    if modelo.cobroEnTerminal == nil { cerrar() }
                }
            } else if let pendiente = modelo.cobroEnTerminal {
                TaquillaTerminalView(modelo: modelo, cobro: pendiente)
                    .id(pendiente.clientSaleId)
            } else {
                formulario
            }
        }
        .background(piel.fondo.ignoresSafeArea())
        .presentationDetents([.large])
        .presentationDragIndicator(.visible)
        .taquillaHojaAlta()
        .interactiveDismissDisabled(
            modelo.cobrando || modelo.cobrado != nil || modelo.cobroEnTerminal != nil || modelo.abriendoTerminal
        )
        .onChange(of: sinNadaQueRecuperar) { _, nada in
            if nada { cerrar() }
        }
        // TQ5-01: con tarjeta o mixto, la cifra de la terminal se confirma con el servidor al abrir la hoja.
        // Y se renueva sola mientras la hoja sigue abierta (`mantenerTotalVerificado`): una confirmación vieja no vale.
        .task { await modelo.mantenerTotalVerificado() }
        // TQ6-02: se apartan los asientos al abrir el cobro y se renuevan mientras la hoja siga abierta.
        .task { await modelo.mantenerApartado() }
        // Sin toques ni captura el apartado no se renueva.
        .background(AnotaToques { modelo.notarActividad() })
        .onChange(of: recibidoTexto) { modelo.notarActividad() }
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
        // 409 `ORDER_TOTAL_CHANGED`: antes y ahora; nada se cobra hasta que el cajero lo confirme. Con la terminal ya cobrada pide
        // solo la diferencia o cancelar para devolver.
        .sheet(item: totalCambiadoPendiente) { (cambio: TaquillaTotalCambiado) in
            V4TaquillaTotalCambio(
                cambio: cambio,
                confirmar: { confirmarTotalNuevo() },
                cancelar: {
                    if modelo.cancelarTotalCambiado() { cerrar() }
                },
                // Si la devolución no se pudo guardar, la hoja se queda y lo dice.
                error: modelo.avisoCobro == CobroConTerminal.noSeGuardoLaDevolucion ? modelo.avisoCobro : nil
            )
        }
        // 409 `SETTLEMENT_REFUND_REQUIRED` (o venta cancelada con la terminal ya cobrada): esta hoja se cierra y la raíz de la
        // taquilla enseña «Devuelve $X al cliente». Aquí no sale «vendido», ni boletos, ni impresión.
        .onChange(of: modelo.devolverAlCerrar) { _, nuevo in
            if nuevo { cerrar() }
        }
        // La pantalla de devolver espera a que esta hoja termine de cerrarse (no se presentan dos a la vez). Va en un fondo propio:
        // el cuerpo cambia de rama (formulario / «Cobrado») y en un `Group` cada rama dispararía su propio aparecer y desaparecer.
        .background {
            Color.clear
                .onAppear { modelo.cajaDeLaVenta?.hojaDeCobroAbierta = true }
                .onDisappear { modelo.cajaDeLaVenta?.hojaDeCobroAbierta = false }
        }
    }

    private var totalCambiadoPendiente: Binding<TaquillaTotalCambiado?> {
        return Binding<TaquillaTotalCambiado?>(
            get: { modelo.totalCambiado },
            set: { _ in }
        )
    }

    /// «Cobrar $B» / «Ya cobré los $D» / «Ya recibí los $D»: se reenvía la MISMA venta (misma `clientSaleId`) con `expectedTotal`
    /// igual al total nuevo.
    private func confirmarTotalNuevo() {
        guard let esperado = modelo.aceptarTotalCambiado() else { return }
        // En efectivo el cajero acaba de cobrar la diferencia al cliente: lo recibido sube al total nuevo si se quedó corto.
        if metodo == .efectivo, !recibidoTexto.isEmpty,
           let tecleado = TaquillaDinero.montoDeTexto(recibidoTexto), tecleado + 0.004 < esperado {
            recibidoTexto = ""
            otroMonto = false
        }
        let recibido = recibidoTexto
        Task {
            await modelo.cobrar(recibidoTexto: recibido, totalEsperado: esperado)
        }
    }

    // MARK: Formulario

    /// «Otro monto» (efectivo) y el pago mixto se escriben con el teclado numérico COMPLETO: usan el reparto de las hojas
    /// de dinero (`TaquillaHojaDinero`, TQ3-02): el teclado se ve sin desplazar, en horizontal y en iPad va a la derecha.
    /// Exacto, tarjeta y cortesía no llevan teclado y conservan su acomodo.
    private var conTeclado: Bool {
        switch metodo {
        case .efectivo: return otroMonto
        case .mixto: return true
        case .tarjeta, .cortesia: return false
        }
    }

    private var formulario: some View {
        Group {
            if conTeclado {
                hojaConTeclado
            } else if compacto {
                dosColumnas
            } else {
                // TQ6-04 / TQ6-12: al abrirse el teclado (la referencia de tarjeta) el formulario sube hasta el campo.
                ScrollViewReader { (proxy: ScrollViewProxy) in
                    ScrollView {
                        VStack(spacing: 14) {
                            cabeceraDelCobro
                            tarjetaDelEvento
                            // Maqueta 08: el total, la forma de pago, «¿Con cuánto paga?» y el cambio van en UNA tarjeta.
                            VStack(alignment: .leading, spacing: 16) {
                                totalDelCobro
                                selectorDeMetodo
                                seccionMetodo(cambioAparte: false)
                            }
                            .taqTarjeta(piel, relleno: 20, radio: V4Radio.xl)
                            avisoDelCobro
                            TaquillaMarcaDeFin()
                        }
                        .padding(16)
                        .columnaCentrada(maximo: MedidasEquipo.perfilMax)
                    }
                    .desplazaAlAbrirElTeclado(proxy)
                }
            }
        }
        .scrollDismissesKeyboard(.interactively)
        .safeAreaInset(edge: .bottom, spacing: 0) { barraConfirmar }
        // Al desplazar, el total no debe quedar debajo del reloj.
        .scrimBarraEstado()
    }

    /// Maqueta 08: «Cobrar» a la izquierda y, a la derecha, la caja abierta con la hora en que se abrió el turno. «Volver a la venta»
    /// es la flecha redonda de la izquierda (el mismo botón de siempre, con su identificador).
    private var cabeceraDelCobro: some View {
        let c: V4Colores = piel.v4
        let hora: String = V4TaqFormato.hora(iso: modelo.cajaDeLaVenta?.turno?.inicio)
        let flecha: some View = Button {
            salir()
        } label: {
            V4Glifo("caret-left", .negrita, tam: 20)
                .foregroundStyle(c.tx)
                .frame(width: 44, height: 44)
                .background(Circle().fill(c.card))
                .v4Sombra(1, radio: 22, c)
        }
        .buttonStyle(V4EstiloPulsado())
        .disabled(modelo.cobrando)
        .accessibilityLabel("Volver a la venta")
        .accessibilityIdentifier(TaquillaIdsR8.cobroVolver)
        let titulo: some View = Text("Cobrar")
            .font(V4Taq.titulo(32))
            .foregroundStyle(c.tx)
            .lineLimit(1)
            .minimumScaleFactor(0.7)
            .accessibilityAddTraits(.isHeader)
        return ViewThatFits(in: .horizontal) {
            HStack(alignment: .center, spacing: 12) {
                flecha
                titulo
                Spacer(minLength: 8)
                if !hora.isEmpty { V4TaqPildoraCaja(hora: hora) }
            }
            VStack(alignment: .leading, spacing: 10) {
                HStack(spacing: 12) {
                    flecha
                    titulo
                }
                if !hora.isEmpty { V4TaqPildoraCaja(hora: hora) }
            }
        }
        // «Cobrar» a la izquierda como los títulos de Vender, Entregar, Corte y Perfil (el segundo acomodo no se estiraba y la
        // columna lo centraba).
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    /// El evento que se cobra: su cartel (solo si el API lo manda), el nombre, cuándo, la zona y los lugares, y debajo
    /// «N boletos × precio» con su importe. Maqueta 08.
    @ViewBuilder
    private var tarjetaDelEvento: some View {
        if let funcion = modelo.funcion {
            let c: V4Colores = piel.v4
            let cartel: URL? = Configuracion.urlImagen(funcion.imagen)
            let partes: [String] = lineaDelEvento(funcion)
            VStack(alignment: .leading, spacing: 14) {
                HStack(alignment: .center, spacing: 14) {
                    if let cartel {
                        V4Arte(url: cartel, glifo: "ticket")
                            .frame(width: 64, height: 80)
                            .clipShape(RoundedRectangle(cornerRadius: V4Radio.sm, style: .continuous))
                    }
                    VStack(alignment: .leading, spacing: 4) {
                        Text(funcion.titulo)
                            .font(V4Taq.nombre(21))
                            .foregroundStyle(c.tx)
                            .multilineTextAlignment(.leading)
                            .fixedSize(horizontal: false, vertical: true)
                        if !partes.isEmpty {
                            Text(partes.joined(separator: " · "))
                                .font(V4Taq.texto(15))
                                .foregroundStyle(c.tx2)
                                .multilineTextAlignment(.leading)
                                .fixedSize(horizontal: false, vertical: true)
                        }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
                if let renglon = renglonDeBoletos {
                    Rectangle().fill(c.line).frame(height: 1)
                    // Con letra de accesibilidad el importe baja a su propio renglón: lado a lado, «1 boleto × $500.00» se partía en tres.
                    let apilado: Bool = tamanoLetra.isAccessibilitySize
                    let acomodo: AnyLayout = apilado
                        ? AnyLayout(VStackLayout(alignment: .leading, spacing: 4))
                        : AnyLayout(HStackLayout(alignment: .firstTextBaseline, spacing: 8))
                    acomodo {
                        Text(renglon.izquierda)
                            .font(V4Taq.texto(17))
                            .foregroundStyle(c.tx2)
                            .fixedSize(horizontal: false, vertical: true)
                        if !apilado { Spacer(minLength: 8) }
                        Text(renglon.derecha)
                            .font(V4Taq.cifra(19, .semibold))
                            .foregroundStyle(c.tx)
                            .lineLimit(1)
                            .minimumScaleFactor(0.6)
                    }
                    .accessibilityElement(children: .combine)
                }
            }
            .taqTarjeta(piel, relleno: 16, radio: V4Radio.xl)
            .accessibilityIdentifier("taquilla.cobro.evento")
        }
    }

    /// «sáb 27 feb · 21:00», la zona y los lugares elegidos (hasta tres; con más, cuántos son).
    private func lineaDelEvento(_ funcion: TaquillaFuncion) -> [String] {
        var partes: [String] = []
        if funcion.inicio != nil { partes.append(V4TaqFormato.fechaHoraDelEvento(funcion.inicio, zonaId: funcion.zona)) }
        if let zona = modelo.oferta?.nombre, !zona.isEmpty { partes.append(zona) }
        let lugares: [AsientoElegido] = modelo.asientos
        if !lugares.isEmpty {
            if lugares.count <= 3 {
                partes.append(lugares.map { (a: AsientoElegido) -> String in a.descripcion }.joined(separator: ", "))
            } else {
                partes.append(TaquillaAsientos.titulo(cantidad: lugares.count))
            }
        }
        return partes
    }

    /// «2 boletos × $1,500.00» con su importe. Con lugares de varias zonas no hay un solo precio: solo «N boletos» y el subtotal
    /// del servidor.
    private var renglonDeBoletos: (izquierda: String, derecha: String)? {
        guard let oferta = modelo.oferta else { return nil }
        let lugares: [AsientoElegido] = modelo.asientos
        let cantidad: Int = lugares.isEmpty ? modelo.cantidad : lugares.count
        let palabra: String = cantidad == 1 ? "boleto" : "boletos"
        let variasZonas: Bool = Set(lugares.map { (a: AsientoElegido) -> String in a.ofertaId }).count > 1
        if variasZonas {
            guard let subtotal = modelo.cotizacion?.subtotal else { return nil }
            return ("\(cantidad) \(palabra)", Formato.moneda(subtotal))
        }
        return ("\(cantidad) \(palabra) × \(Formato.moneda(oferta.precio))", Formato.moneda(oferta.precio * Double(cantidad)))
    }

    /// «Total a cobrar», la cifra y su descripción, sin tarjeta propia: la tarjeta es la de todo el cobro.
    private var totalDelCobro: some View {
        VStack(alignment: .leading, spacing: 2) {
            etiquetaTotal
            resumenContenido
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    /// «Volver a la venta» va arriba, no abajo: así la barra de abajo es un solo botón (confirmar) y deja más alto al cuerpo.
    private var botonVolver: some View { botonDeVolver(corto: false) }

    private func botonDeVolver(corto: Bool) -> some View {
        // TQ5-06: el mismo «Cancelar» con borde de todas las hojas de la taquilla (antes, texto suelto).
        TaquillaBotonCancelar(titulo: corto ? "Volver" : "Volver a la venta") {
            salir()
        }
        .disabled(modelo.cobrando)
        .accessibilityLabel("Volver a la venta")
        .accessibilityIdentifier(TaquillaIdsR8.cobroVolver)
    }

    /// TQ4-07: «Total a cobrar» (a la izquierda) y «Volver a la venta» (a la derecha) van SIEMPRE en el mismo renglón de arriba,
    /// igual con Efectivo, Otro monto, Tarjeta o Mixto, de pie o acostado. Si no caben juntos, el botón baja bajo el título.
    private var filaEncabezado: some View {
        // El selector de forma de pago ya no va aquí: «Total a cobrar» y la cifra van juntos y las formas de pago debajo, con 12 pt
        // de aire (`selectorBajoLaCifra`).
        ViewThatFits(in: .horizontal) {
            HStack(alignment: .center, spacing: 8) {
                etiquetaTotal
                Spacer(minLength: 8)
                botonVolver
            }
            // Con letra grande «Volver» a secas cabe en el mismo renglón y le deja sitio al teclado.
            HStack(alignment: .center, spacing: 8) {
                etiquetaTotal
                Spacer(minLength: 8)
                botonDeVolver(corto: true)
            }
            VStack(alignment: .leading, spacing: 0) {
                etiquetaTotal
                botonVolver
            }
        }
    }

    /// `[Efectivo | Tarjeta | Mixto]` debajo de la cifra del total, separado 12 pt (antes quedaba entre el rótulo y la cifra y la
    /// cifra pegaba con los botones).
    private var selectorBajoLaCifra: some View {
        selectorDeMetodo
            .padding(.top, 12)
    }

    /// `[Efectivo | Tarjeta | Mixto]` arriba de la hoja, en todos sus acomodos (con teclado, de pie, acostado). Con una cortesía
    /// autorizada no hay nada que elegir: no se enseña. Cambiarlo con la hoja abierta vuelve a cotizar y a confirmar el total.
    @ViewBuilder
    private var selectorDeMetodo: some View {
        if !modelo.esCortesia {
            TaquillaSelectorMetodo(
                opciones: TaquillaMetodoPago.deCobro,
                seleccion: modelo.metodo,
                bloqueado: modelo.hayCobroSinConfirmar || modelo.cobrando || modelo.ventaBloqueada,
                alto: compacto || conTeclado ? 52 : 92,
                enFila: conTeclado
            ) { (nuevo: TaquillaMetodoPago) in
                modelo.elegirMetodo(nuevo)
            }
        }
    }

    /// La hoja con teclado completo: arriba el total, lo que se escribe (y el cambio) y, si hace falta, la referencia.
    private var hojaConTeclado: some View {
        // La referencia del pago mixto va en el encabezado, sobre el teclado (no debajo): antes quedaba bajo la barra de «Registrar
        // cobro» y no se veía sin desplazar. La hoja mide el encabezado completo y reparte el alto de las teclas con él.
        TaquillaHojaDinero(
            texto: textoDelTeclado,
            conCampos: false,
            encabezado: { (bajo: Bool) in encabezadoDinero(bajo: bajo) },
            campos: { EmptyView() }
        )
    }

    private var textoDelTeclado: Binding<String> {
        return metodo == .mixto ? enlaceMixto : $recibidoTexto
    }

    /// `bajo`: el cuerpo de la hoja es bajo (teléfono de pie con poco alto, o acostado): todo se escribe más compacto.
    private func encabezadoDinero(bajo: Bool) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            filaTotal(bajo: bajo)
            if metodo == .mixto {
                bloqueMixto(bajo: bajo)
            } else {
                bloqueEfectivo(bajo: bajo)
            }
            avisoDelCobro
        }
    }

    private var etiquetaTotal: some View {
        Text(metodo == .cortesia ? "Valor de los boletos" : "Total a cobrar")
            .font(V4Taq.texto(19, .semibold))
            .foregroundStyle(piel.tintaSuave)
    }

    private func filaTotal(bajo: Bool) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            filaEncabezado
            Text(textoDelTotal)
                .font(V4Taq.cifra(bajo ? 36 : 44))
                .foregroundStyle(piel.tinta)
                .lineLimit(1)
                .minimumScaleFactor(0.5)
                .accessibilityIdentifier(TaquillaIdsR8.cobroTotal)
            if bajo { selectorBajoLaCifra }
            if !bajo {
                // TQ6-06: sin cargos ni descuento, el desglose repetiría el total sin rótulo y no se enseña.
                if let c = modelo.cotizacion, cifraLista, let desglose = c.desgloseSiAporta {
                    Text(desglose)
                        .font(V4Taq.texto(17))
                        .foregroundStyle(piel.tintaSuave)
                }
                Text(descripcion)
                    .font(V4Taq.texto(17))
                    .foregroundStyle(piel.tintaSuave)
                selectorBajoLaCifra
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    /// Efectivo con «Otro monto»: las fichas (para volver a «Exacto»), lo recibido y el cambio, lado a lado.
    private func bloqueEfectivo(bajo: Bool) -> some View {
        // TQ4-05: con «Otro monto» y nada escrito, lo recibido es $0 y se dice «Faltan $…», no «Cambio $0.00».
        let cambio = TaquillaDinero.calcularCambioVista(total: total, recibidoTexto: recibidoTexto, otroMonto: otroMonto)
        // Lo que manda es el CAMBIO (lo único que se le dice al cliente): la cifra más grande de la hoja. Lo recibido, que ya
        // sabe quien cobra porque lo acaba de teclear, queda un paso más chico. Antes las dos pesaban igual y la frase verde de
        // «Total confirmado» les ganaba la atención.
        let tamanoRecibido: CGFloat = bajo ? 26 : 32
        let tamanoCambio: CGFloat = bajo ? 44 : 56
        return VStack(alignment: .leading, spacing: 8) {
            fichasDeEfectivo(alto: bajo ? 48 : 64, compactas: bajo, acotada: true)
            // Lado a lado solo si las dos cifras caben enteras; si no (letra grande, montos largos), un renglón para cada una. Antes
            // lo recibido se quedaba con lo que sobraba y salía partido: «Reci / bido» y «$5,0…».
            ViewThatFits(in: .horizontal) {
                HStack(alignment: .top, spacing: 12) {
                    VStack(alignment: .leading, spacing: 2) {
                        tituloRecibido
                        cifraRecibida(tamanoRecibido)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    filaCambio(cambio, tamano: tamanoCambio)
                        .layoutPriority(1)
                }
                VStack(alignment: .leading, spacing: 4) {
                    HStack(alignment: .firstTextBaseline, spacing: 12) {
                        tituloRecibido
                        Spacer(minLength: 0)
                        cifraRecibida(22)
                    }
                    filaCambio(cambio, tamano: bajo ? 38 : 48, enRenglon: true)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .taqTarjeta(piel, relleno: bajo ? 12 : 16)
        }
    }

    private var tituloRecibido: some View {
        Text("Recibido")
            .font(V4Taq.texto(17, .semibold))
            .foregroundStyle(piel.tintaSuave)
            .lineLimit(1)
    }

    private func cifraRecibida(_ tamano: CGFloat) -> some View {
        Text(TaquillaDinero.montoTecleado(recibidoTexto))
            .font(V4Taq.cifra(tamano))
            .foregroundStyle(piel.tintaSuave)
            .lineLimit(1)
            .minimumScaleFactor(0.5)
            .accessibilityLabel("Recibido: \(recibidoTexto.isEmpty ? "cero" : recibidoTexto) pesos")
            .accessibilityIdentifier(TaquillaIdsR8.cobroRecibido)
    }

    /// Pago mixto: lo que se paga en efectivo (se escribe con el teclado) y lo que queda para la tarjeta.
    private func bloqueMixto(bajo: Bool) -> some View {
        // La cifra de la tarjeta es la que confirma el API: aquí no se calcula.
        let tarjeta: Double? = cifraLista ? modelo.parteEnTarjeta(total) : nil
        return VStack(alignment: .leading, spacing: 8) {
            // TQ6-04 / TQ6-12: efectivo y «Tarjeta (el resto)» van en UNA tarjeta (antes eran dos) y la cifra baja un paso:
            // en el teléfono de pie el teclado de 56 pt, la tarjeta y la referencia caben sobre la barra.
            VStack(alignment: .leading, spacing: 6) {
                Text("¿Cuánto paga en efectivo?")
                    .font(V4Taq.texto(17, .semibold))
                    .foregroundStyle(piel.tintaSuave)
                Text(TaquillaDinero.montoTecleado(modelo.efectivoMixtoTexto))
                    .font(V4Taq.cifra(bajo ? 36 : 44))
                    .foregroundStyle(piel.tinta)
                    .lineLimit(1)
                    .minimumScaleFactor(0.6)
                    .accessibilityLabel("Efectivo: \(modelo.efectivoMixtoTexto.isEmpty ? "cero" : modelo.efectivoMixtoTexto) pesos")
                    .accessibilityIdentifier(TaquillaIdsR8.cobroMixtoEfectivo)
                Divider().overlay(piel.borde)
                TaquillaFilaDato(titulo: "Tarjeta (el resto)", valor: tarjeta.map { Formato.moneda(max(0, $0)) } ?? "—")
                    .accessibilityIdentifier(TaquillaIdsR8.cobroMixtoTarjeta)
            }
            .taqTarjeta(piel, relleno: bajo ? 12 : 14)
            // El aviso fijo «Escribe cuánto paga en efectivo.» ya no se repite: el botón de abajo está apagado y el título de la
            // tarjeta lo dice. Solo se enseña cuando ya hay algo escrito que no cuadra.
            if let falta = modelo.faltaParaCobrar, !modelo.efectivoMixtoTexto.isEmpty {
                Text(falta)
                    .font(V4Taq.texto(17, .semibold))
                    .foregroundStyle(piel.aviso)
                    .fixedSize(horizontal: false, vertical: true)
            }
            infoDeTerminal
        }
    }

    /// Teléfono acostado: el Total y el Cambio quedan fijos a la izquierda; los montos se desplazan a la derecha. Así,
    /// antes de confirmar, siempre se ven el total y el cambio (TQ-08).
    private var dosColumnas: some View {
        HStack(alignment: .top, spacing: 0) {
            ScrollView {
                VStack(spacing: 12) {
                    // TQ4-07: el encabezado (título y «Volver a la venta») es el mismo renglón de siempre; el título que antes
                    // vivía dentro del resumen se quitó de ahí, así la columna no mide más que antes (TQ5-03).
                    bloqueDelTotal
                    if metodo == .efectivo {
                        filaCambio(TaquillaDinero.calcularCambioVista(total: total, recibidoTexto: recibidoTexto, otroMonto: otroMonto))
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .taqTarjeta(piel)
                    }
                    avisoDelCobro
                }
                .padding(16)
            }
            .frame(maxWidth: .infinity)
            Rectangle().fill(piel.borde).frame(width: 1)
            ScrollView {
                VStack(spacing: 12) {
                    seccionMetodo(cambioAparte: true)
                }
                .padding(16)
            }
            .frame(maxWidth: .infinity)
        }
    }

    @ViewBuilder
    private var avisoDelCobro: some View {
        // TQ6-01: lo más grave primero: la terminal ya cobró y el servidor no registró la venta.
        if let incidente = modelo.incidente {
            TaquillaIncidenteAviso(incidente: incidente)
        }
        // T5: sin señal el total es una cuenta del teléfono; la venta se guarda y se envía sola.
        if modelo.cotizacionEstimada {
            BannerAviso(
                texto: "Sin señal: la venta se guarda en este teléfono. " + TaquillaSinSenal.seEnviaSola + " "
                    + TaquillaSinSenal.totalEstimado,
                tipo: .aviso, tamano: 17
            )
            .accessibilityIdentifier("taquilla.cobro.sin-senal")
        }
        if sinRed {
            BannerAviso(
                texto: CobroConTerminal.sinConexion + ". " + CobroConTerminal.sinConexionDetalle, tipo: .error, tamano: 17
            )
            .accessibilityIdentifier("taquilla.cobro.sin-red")
        }
        estadoDelTotal
        // TQ6-02: «Asientos apartados · N min», o el aviso de que otro aparato ya los tomó.
        TaquillaApartadoLinea(estado: modelo.apartadoEstado)
        if let aviso = modelo.avisoSinSoltar {
            BannerAviso(texto: aviso, tipo: .aviso, tamano: 17)
                .onTapGesture { modelo.descartarAvisoSinSoltar() }
                .accessibilityIdentifier("taquilla.cobro.sin-soltar")
        }
        if let aviso = modelo.avisoCobro {
            BannerAviso(texto: aviso, tipo: modelo.hayCobroSinConfirmar ? .aviso : .error, tamano: 17)
                .accessibilityIdentifier(TaquillaIdsR8.cobroAviso)
        }
        // El servidor no reconoce un turno activo de este cajero: «Abrir turno» cierra la hoja y abre la caja.
        if modelo.pideAbrirTurno {
            TaqBotonPrincipal(titulo: TaquillaTurnoPerdido.boton, icono: "lock.open.fill", alto: 56, tamano: 19) {
                abrirTurno()
            }
            .accessibilityIdentifier(TaquillaIdsR8.cobroAbrirTurno)
        }
    }

    /// TQ5-01: con tarjeta o mixto dice si el total ya lo confirmó el servidor (con el canal y la forma de pago de la
    /// orden), si está confirmándose o si no hubo señal. Hasta confirmarse no se puede registrar el cobro.
    @ViewBuilder
    private var estadoDelTotal: some View {
        if modelo.exigeTotalVerificado && modelo.verificandoTotal {
            BannerAviso(texto: TaquillaTotalVerificado.confirmando, tipo: .info, tamano: 17)
        } else if modelo.exigeTotalVerificado, let error = modelo.errorVerificacion {
            BannerAviso(texto: error, tipo: .error, tamano: 17)
            BotonTexto(titulo: TaquillaTotalVerificado.reintentar, color: piel.acento, tamano: 17) {
                Task { await modelo.verificarTotalParaTerminal() }
            }
        }
        // Ya no se escribe «Total confirmado por el servidor: $…»: el total que se ve es el que se cobra (maqueta 08). Los avisos de
        // «confirmando» y de error siguen, porque con tarjeta o mixto el cobro no se registra hasta que el total se confirme.
    }

    /// TQ4-07: «Total a cobrar», la cifra y su descripción, SIEMPRE pegados a la izquierda y en el mismo lugar: igual con
    /// Efectivo (Exacto u Otro monto), Tarjeta, Mixto o Cortesía. Antes la cifra iba centrada en Exacto y Tarjeta y a la
    /// izquierda (más arriba) en Otro monto y Mixto.
    private var bloqueDelTotal: some View {
        VStack(alignment: .leading, spacing: 0) {
            filaEncabezado
            resumen
            selectorBajoLaCifra
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private var resumen: some View {
        resumenContenido
            .taqTarjeta(piel, relleno: compacto ? 12 : 16)
    }

    private var resumenContenido: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(metodo == .cortesia ? Formato.moneda(valorDeLosBoletos) : textoDelTotal)
                .font(V4Taq.cifra(compacto ? 40 : 48))
                .foregroundStyle(piel.tinta)
                .lineLimit(1)
                .minimumScaleFactor(0.5)
                .accessibilityIdentifier(TaquillaIdsR8.cobroTotal)
            if metodo == .cortesia {
                Text("Se cobra \(Formato.moneda(0))")
                    .font(V4Taq.texto(21, .bold))
                    .foregroundStyle(piel.exito)
            } else if let c = modelo.cotizacion, cifraLista, let desglose = c.desgloseSiAporta {
                // TQ6-06: solo si dice algo que el total no dice.
                Text(desglose)
                    .font(V4Taq.texto(17))
                    .foregroundStyle(piel.tintaSuave)
                    .multilineTextAlignment(.leading)
            }
            Text(descripcion)
                .font(V4Taq.texto(17))
                .foregroundStyle(piel.tintaSuave)
                .multilineTextAlignment(.leading)
            // Lo que costaría con cada forma de pago, cuando no cuestan igual (importes del servidor).
            if metodo != .cortesia && cifraLista, let c = modelo.cotizacion,
               let formas = TaquillaEnsayo.textoPorForma(porForma: c.porForma, ahorros: c.ahorros) {
                Text(formas)
                    .font(V4Taq.texto(15, .medium))
                    .foregroundStyle(piel.tintaSuave)
                    .multilineTextAlignment(.leading)
                    .accessibilityIdentifier("taquilla.cobro.por-forma")
            }
            // La taquilla no cobra cargo por servicio (maqueta 08): se dice para que nadie lo busque.
            if metodo != .cortesia && cifraLista && modelo.cotizacion?.desgloseSiAporta == nil {
                Text("Sin cargo por servicio")
                    .font(V4Taq.texto(15, .medium))
                    .foregroundStyle(piel.v4.tx3)
                    .padding(.top, 2)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
    }

    private var descripcion: String {
        let titulo: String = modelo.funcion?.titulo ?? ""
        return TaquillaTextos.unir([modelo.resumenVenta, titulo])
    }

    @ViewBuilder
    private func seccionMetodo(cambioAparte: Bool) -> some View {
        switch metodo {
        case .efectivo:
            seccionEfectivo(cambioAparte: cambioAparte)
        case .tarjeta:
            seccionTarjeta
        case .mixto:
            // El pago mixto siempre va en la hoja con teclado (`hojaConTeclado`); aquí no se llega.
            EmptyView()
        case .cortesia:
            seccionCortesia
        }
    }

    // MARK: Efectivo

    /// `compactas`: el teléfono acostado con «Otro monto». Con 96 pt de mínimo «Otro monto» caía a un segundo renglón y la tarjeta
    /// Recibido / Cambio quedaba a medias bajo la barra (TQ4-02); con 70 pt las cuatro fichas caben en una fila.
    ///
    /// TQ7-01 / TQ3-06: con letra de accesibilidad las fichas van de una en una, a todo el ancho (ninguna cifra se parte a media
    /// cifra); con letra grande la columna mínima crece con la letra para que «Otro monto» quepa en una línea.
    ///
    /// TQ8-01: `acotada` = las fichas están dentro de una hoja de dinero (`TaquillaHojaDinero.letraAcotada`): su texto no pasa de
    /// xxxLarge, así que la rejilla se reparte con esa escala (con AX2 vuelve a 3 columnas / 2 si la hoja es alta, no a una
    /// columna de 3 × 96 pt que empujaba el teclado bajo la barra).
    private func columnasFichas(compactas: Bool, acotada: Bool = false, cantidad: Int = 0) -> [GridItem] {
        let escala: CGFloat = TaquillaFichas.escalaDeReparto(
            escala: Adaptable.escalaDeLetra(tamanoLetra),
            acotada: acotada,
            tope: Adaptable.escalaDeLetra(MedidasEquipo.letraTopeDinamica)
        )
        if TaquillaFichas.unaColumna(escala: escala) {
            return [GridItem(.flexible(), spacing: 8)]
        }
        if let fijas = TaquillaFichas.columnasFijas(cantidad: cantidad, compactas: compactas, escala: escala) {
            return Array(repeating: GridItem(.flexible(), spacing: 8), count: fijas)
        }
        let minimo: CGFloat = TaquillaFichas.anchoMinimoDeColumna(compactas: compactas, escala: escala)
        return [GridItem(.adaptive(minimum: minimo), spacing: 8)]
    }

    /// Las fichas de «¿Con cuánto paga?»: los montos rápidos (el exacto dice «Exacto») y «Otro monto».
    private func fichasDeEfectivo(alto: CGFloat, compactas: Bool = false, acotada: Bool = false) -> some View {
        let opciones = TaquillaDinero.opcionesEfectivoRapido(total: total)
        let piso: CGFloat = acotada ? 56 : 96
        return LazyVGrid(columns: columnasFichas(compactas: compactas, acotada: acotada, cantidad: opciones.count + 1), spacing: 8) {
            ForEach(opciones, id: \.self) { valor in
                TaquillaFicha(titulo: etiqueta(de: valor), activa: fichaActiva(valor), alto: alto, pisoConLetraGrande: piso) {
                    elegirEfectivo(valor)
                }
                .accessibilityIdentifier(esExacta(valor) ? TaquillaIdsR8.cobroFichaExacto : TaquillaIdsR8.cobroFichaBillete(Int(valor.rounded())))
            }
            // «Otro» (no «Otro monto»): en una ficha de 100 pt «Otro monto» caía a dos renglones y la ficha parecía de otra altura
            // (capturas iPhone, ronda 1). Para VoiceOver sigue siendo «Otro monto».
            TaquillaFicha(titulo: "Otro", activa: otroMonto, alto: alto, pisoConLetraGrande: piso) {
                otroMonto = true
                recibidoTexto = ""
            }
            .accessibilityLabel("Otro monto")
            .accessibilityIdentifier(TaquillaIdsR8.cobroFichaOtroMonto)
        }
    }

    /// `cambioAparte`: el Cambio ya se muestra en otra columna (teléfono acostado) y aquí no se repite.
    /// Con «Otro monto» la hoja pasa a `hojaConTeclado` (el teclado completo, sin desplazar): aquí no hay teclado.
    private func seccionEfectivo(cambioAparte: Bool) -> some View {
        let cambio = TaquillaDinero.calcularCambio(total: total, recibidoTexto: recibidoTexto)
        // Pantalla 10: sin caja alrededor de las fichas; el cambio es lo único con fondo (verde si hay que devolver).
        return VStack(alignment: .leading, spacing: 12) {
            Text("¿Con cuánto paga?")
                .font(V4Taq.texto(17, .semibold))
                .foregroundStyle(piel.tintaSuave)
            fichasDeEfectivo(alto: compacto ? 52 : 64)
            if !cambioAparte {
                panelDeCambio(cambio)
            }
        }
    }

    /// Lo recibido y el cambio, en un panel que se lee de un vistazo: verde si hay que devolver, rojo si falta, neutro si es exacto.
    /// Las dos cifras salen de `TaquillaDinero.calcularCambio` (total del servidor y lo que se marcó), no de un dato de ejemplo.
    private func panelDeCambio(_ c: TaquillaCambio) -> some View {
        let v4: V4Colores = piel.v4
        let fondo: Color = !c.suficiente ? v4.badBg : (c.cambio > 0 ? v4.okBg : v4.bg2)
        let color: Color = !c.suficiente ? v4.bad : (c.cambio > 0 ? v4.ok : v4.tx)
        let etiqueta: String = c.suficiente ? "Cambio" : "Faltan"
        let monto: Double = c.suficiente ? c.cambio : c.falta
        // Con letra de accesibilidad la cifra va debajo: al lado dejaba a «Cambio» 79 pt y la palabra se partía en tres renglones.
        let acomodo: AnyLayout = tamanoLetra.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 8))
            : AnyLayout(HStackLayout(alignment: .center, spacing: 12))
        return acomodo {
            VStack(alignment: .leading, spacing: 2) {
                Text(etiqueta)
                    .font(V4Taq.texto(22, .semibold))
                    .foregroundStyle(color)
                Text("Recibido " + Formato.moneda(c.recibido))
                    .font(V4Taq.texto(16))
                    .foregroundStyle(v4.tx2)
                    .lineLimit(1)
                    .minimumScaleFactor(0.7)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            Text(Formato.moneda(monto))
                .font(V4Taq.cifra(compacto ? 34 : 40))
                .foregroundStyle(color)
                .lineLimit(1)
                .minimumScaleFactor(0.5)
                .layoutPriority(1)
        }
        .padding(.horizontal, 20)
        .padding(.vertical, 16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(fondo, in: RoundedRectangle(cornerRadius: V4Radio.lg, style: .continuous))
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier(TaquillaIdsR8.cobroCambio)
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

    /// `tamano`: el tamaño de la cifra; sin él, el de la hoja normal (40 acostado, 52 de pie).
    /// `enRenglon`: el título a la izquierda y la cifra a la derecha, en un solo renglón.
    private func filaCambio(_ c: TaquillaCambio, tamano: CGFloat? = nil, enRenglon: Bool = false) -> some View {
        let cifra: CGFloat = tamano ?? (compacto ? 40 : 52)
        let acomodo: AnyLayout = enRenglon
            ? AnyLayout(HStackLayout(alignment: .firstTextBaseline, spacing: 12))
            : AnyLayout(VStackLayout(alignment: .leading, spacing: 2))
        return acomodo {
            if c.suficiente {
                Text("Cambio")
                    .font(V4Taq.texto(19, .semibold))
                    .foregroundStyle(piel.tintaSuave)
                    .lineLimit(1)
                    .layoutPriority(enRenglon ? 1 : 0)
                if enRenglon { Spacer(minLength: 0) }
                Text(Formato.moneda(c.cambio))
                    .font(V4Taq.cifra(cifra))
                    .foregroundStyle(c.cambio > 0 ? piel.exito : piel.tinta)
                    .lineLimit(1)
                    .minimumScaleFactor(0.6)
            } else {
                Text("Faltan")
                    .font(V4Taq.texto(19, .semibold))
                    .foregroundStyle(piel.peligro)
                    .lineLimit(1)
                    .layoutPriority(enRenglon ? 1 : 0)
                if enRenglon { Spacer(minLength: 0) }
                Text(Formato.moneda(c.falta))
                    .font(V4Taq.cifra(cifra))
                    .foregroundStyle(piel.peligro)
                    .lineLimit(1)
                    .minimumScaleFactor(0.6)
            }
        }
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier(TaquillaIdsR8.cobroCambio)
    }

    // MARK: Tarjeta

    /// «Cobro con terminal bancaria»: en este paso todavía no se pasa la tarjeta. La referencia se anota después, con la
    /// terminal ya cobrada (`TaquillaTerminalView`).
    private var infoDeTerminal: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(CobroConTerminal.tituloTerminal)
                .font(V4Taq.texto(17, .bold))
                .foregroundStyle(piel.v4.tx)
            Text(sinRed ? CobroConTerminal.sinConfirmarNoSeUsa : CobroConTerminal.antesDeLaTerminal)
                .font(V4Taq.texto(16))
                .foregroundStyle(piel.v4.tx2)
                .fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 16)
        .padding(.vertical, 14)
        .background(piel.v4.bg2, in: RoundedRectangle(cornerRadius: V4Radio.lg, style: .continuous))
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier("taquilla.cobro.info-terminal")
    }

    private var seccionTarjeta: some View {
        infoDeTerminal
    }

    // MARK: Mixto

    private var enlaceMixto: Binding<String> {
        return Binding<String>(
            get: { modelo.efectivoMixtoTexto },
            // Con la venta congelada o un cobro sin respuesta el teclado no cambia el efectivo.
            set: { modelo.cambiarEfectivoMixto($0) }
        )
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
    }

    // MARK: Botón

    private var puedeConfirmar: Bool {
        if modelo.cobrando || modelo.abriendoTerminal || modelo.cotizacion == nil { return false }
        // TQ6-02: si otro aparato ya tomó los asientos, no se cobra.
        if modelo.apartadoEstado.estaOcupado { return false }
        if !modelo.totalVerificado && !modelo.hayCobroSinConfirmar { return false }
        if sinRed { return false }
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

    /// El total se está confirmando con el servidor (todavía sin error): el botón enseña una ruedita.
    private var esperandoElTotal: Bool {
        return modelo.abriendoTerminal || (!cifraLista && modelo.errorVerificacion == nil && !modelo.hayCobroSinConfirmar)
    }

    private var tituloConfirmar: String {
        if modelo.hayCobroSinConfirmar { return "Reintentar cobro" }
        if sinRed { return CobroConTerminal.confirmar }
        if !cifraLista {
            return modelo.errorVerificacion == nil ? TaquillaTotalVerificado.botonConfirmando : TaquillaTotalVerificado.botonSinConfirmar
        }
        // Lo que falta de la persona (cuánto recibe, cuánto paga en efectivo): el botón lo dice, en vez de quedar apagado sin motivo.
        if !modelo.hayCobroSinConfirmar, let falta = TaquillaFaltaEnElBoton.titulo(
            metodo: metodo, total: total, recibidoTexto: recibidoTexto, otroMonto: otroMonto,
            efectivoMixtoTexto: modelo.efectivoMixtoTexto
        ) {
            return falta
        }
        // Con tarjeta o mixto son dos pasos: primero «Confirmar total» y luego, con la venta fija, la terminal.
        switch metodo {
        case .efectivo: return "Confirmar cobro \(Formato.moneda(total))"
        case .tarjeta, .mixto: return CobroConTerminal.confirmar
        case .cortesia: return "Registrar cortesía"
        }
    }

    private var barraConfirmar: some View {
        TaquillaBarraInferior(enFilaApaisado: true) {
            TaqBotonPrincipal(
                titulo: tituloConfirmar,
                icono: modelo.hayCobroSinConfirmar ? "arrow.clockwise" : "checkmark.circle.fill",
                // «Confirmando el total…» lleva su ruedita: se ve que el botón espera al servidor y no que está roto.
                cargando: modelo.cobrando || esperandoElTotal,
                alto: compacto ? 56 : 64,
                tamano: 19
            ) {
                tocarConfirmar()
            }
            .disabled(!puedeConfirmar)
            .accessibilityIdentifier("taquilla.cobro.confirmar")
        }
        // «Volver a la venta» está arriba (`botonVolver`): abajo queda un solo botón.
        .letraAcotada()
    }

    /// La orden que se acaba de cobrar, con lo que se sabe de la venta, para entregar sus boletos desde «Cobrado».
    private func ordenCobrada(_ cobro: TaquillaCobro) -> TaquillaOrden? {
        return TaquillaEntregas.ordenDeCobro(
            cobro: cobro,
            funcion: modelo.cobradoDeTerminal?.resumen.funcion ?? modelo.funcion?.titulo ?? "",
            comprador: comprador.nombre,
            cantidad: modelo.cobradoDeTerminal?.resumen.boletos ?? modelo.cantidad
        )
    }

    /// Con tarjeta (y con el pago mixto) este toque es «Confirmar total»: se aparta, se ensaya y, si cuadra, la venta queda fija
    /// y la hoja pasa a «Cobra en la terminal».
    private func tocarConfirmar() {
        // El segundo toque de un doble toque en «Cobrar» cae aquí: recién abierto, no confirma.
        guard GraciaDeCobro.aceptaElToque(abiertoEn: abiertoEn, ahora: ProcessInfo.processInfo.systemUptime) else { return }
        if modelo.hayCobroSinConfirmar {
            enviar()
            return
        }
        switch metodo {
        case .tarjeta, .mixto:
            // Si el total cambió no se abre: la hoja ya enseña el nuevo y se vuelve a tocar.
            Task { await modelo.abrirTerminal() }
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

    /// Sale de la hoja de cobro y pide abrir turno. La hoja de abrir caja cuelga de la raíz: se pide cuando esta hoja ya terminó
    /// de cerrarse, o SwiftUI la descarta.
    private func abrirTurno() {
        modelo.cancelarCobro()
        cerrar()
        Task {
            try? await Task.sleep(nanoseconds: 700_000_000)
            modelo.pedirAbrirTurno()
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
        return tipo == .cortesia ? "Dar una cortesía" : "Código de descuento"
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
        // TQ6-04 / TQ6-12: al abrirse el teclado el formulario baja hasta el último campo, sobre la barra y sobre el teclado.
        ScrollViewReader { (proxy: ScrollViewProxy) in
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Text(titulo)
                    .v4Rol(BtLetra.title)
                    .foregroundStyle(piel.tinta)
                    .accessibilityAddTraits(.isHeader)
                Text(explicacion)
                    .font(V4Taq.texto(17))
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
                TaquillaMarcaDeFin()
            }
            .padding(16)
        }
        .scrollDismissesKeyboard(.interactively)
        .desplazaAlAbrirElTeclado(proxy)
        }
        .background(piel.fondo.ignoresSafeArea())
        .safeAreaInset(edge: .bottom, spacing: 0) { barra }
        .presentationDetents([.large])
        .taquillaHojaAlta()
        .presentationDragIndicator(.visible)
        .interactiveDismissDisabled(modelo.verificandoPin)
        .onAppear { modelo.limpiarErrorAutorizar() }
    }

    private var barra: some View {
        TaquillaBarraInferior(enFilaApaisado: true) {
            TaqBotonPrincipal(
                titulo: tituloBoton,
                icono: "lock.open.fill",
                cargando: modelo.verificandoPin,
                alto: 64,
                tamano: 19
            ) {
                autorizar()
            }
            // Del mismo alto y ancho que el botón de arriba (igual que «No anular» y «No cambiar»).
            BotonBT(titulo: "Cancelar", estilo: .secundario, alto: 64, tamano: 19) {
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
