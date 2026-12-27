import SwiftUI

// Cobro con terminal, paso 2 (maqueta aprobada el 26-12-2026), gemelo de `TaquillaTerminalUi.kt`: «Cobra en la terminal» con la
// venta congelada (ya guardada en el teléfono) y «Ya cobré» / «No pasó»; si el registro falla, «Reintentar el registro» o
// «Anotar para el gerente y seguir»; anotada, «Pendiente de registrar». No se cierra: la venta queda fija hasta que se conteste.

/// Paso 2 con el cobro abierto: preguntando, registrando o sin registrar.
@MainActor
struct TaquillaTerminalView: View {
    @Environment(\.piel) private var piel
    let modelo: TaquillaVenderModelo
    let cobro: CobroEnTerminal

    @State private var preguntaNoPaso = false
    @State private var anotar = false
    @State private var conReferencia = false
    /// El segundo toque de un doble toque en «Confirmar total» no responde por la cajera.
    @State private var abiertoEn: TimeInterval = ProcessInfo.processInfo.systemUptime

    private var cobrada: Bool { return cobro.paso == .cobrada }
    private var registrando: Bool { return cobrada && modelo.registrando }

    var body: some View {
        TaquillaPaginaDeTerminal(alVolver: nil) {
            TaquillaChipsDeTerminal(modelo: modelo, resumen: cobro.resumen, pendientes: 0)
            TaquillaTarjetaDeVenta(resumen: cobro.resumen)
            centro
            if !cobrada { referencia }
            TaquillaBoletosDeVenta(resumen: cobro.resumen, total: cobro.total, fija: !cobrada)
        } pie: {
            botones
        }
        .sheet(isPresented: $preguntaNoPaso) {
            TaquillaNoPasoHoja { modelo.noPaso() }
        }
        .sheet(isPresented: $anotar) {
            TaquillaAnotarHoja(modelo: modelo, cobro: cobro)
        }
    }

    private var centro: some View {
        let c: V4Colores = piel.v4
        let titulo: String = !cobrada
            ? (modelo.cobroRecuperado ? CobroConTerminal.pregunta : CobroConTerminal.cobra)
            : (registrando ? CobroConTerminal.registrando : CobroConTerminal.sinRegistrar)
        return VStack(spacing: 8) {
            if registrando {
                ProgressView().controlSize(.large).frame(width: 64, height: 64)
            } else {
                TaquillaCirculoDeTerminal(
                    icono: cobrada ? "wifi.slash" : "creditcard.fill",
                    fondo: cobrada ? c.warnBg : c.bg2, tinta: c.tx
                )
            }
            Text(titulo)
                .font(V4Taq.titulo(20))
                .foregroundStyle(c.tx)
                .multilineTextAlignment(.center)
                .accessibilityAddTraits(.isHeader)
            Text(Formato.moneda(cobro.tarjeta))
                .font(V4Taq.cifra(56))
                .foregroundStyle(c.tx)
                .lineLimit(1)
                .minimumScaleFactor(0.5)
                .accessibilityIdentifier("taquilla.terminal.monto")
            if !cobrada {
                if modelo.cobroRecuperado { TaquillaTextoCentrado(CobroConTerminal.preguntaDetalle, color: c.tx) }
                TaquillaTextoCentrado(
                    cobro.metodo == .mixto
                        ? CobroConTerminal.conTarjeta(
                            efectivo: Formato.moneda(cobro.efectivo), total: Formato.moneda(cobro.total)
                        )
                        : CobroConTerminal.totalConfirmado,
                    color: c.tx2
                )
            } else if !registrando {
                TaquillaTextoCentrado(CobroConTerminal.noEntregues, color: c.tx, peso: .bold)
                TaquillaTextoCentrado(CobroConTerminal.noPudimos, color: c.tx2)
                if let error = modelo.errorRegistro {
                    TaquillaTextoCentrado(error, color: c.bad)
                        .accessibilityIdentifier("taquilla.terminal.error")
                }
            }
        }
        .frame(maxWidth: .infinity)
        .padding(.top, 8)
    }

    /// La referencia es opcional: si la terminal ya la imprimió, se guarda con la venta.
    @ViewBuilder
    private var referencia: some View {
        if conReferencia || !modelo.referenciaTarjeta.isEmpty {
            CampoBT(
                titulo: "Referencia (opcional)",
                texto: Binding<String>(
                    get: { modelo.referenciaTarjeta },
                    set: { modelo.referenciaTarjeta = String($0.prefix(24)) }
                ),
                marcador: "Últimos 4 o autorización",
                teclado: .asciiCapable,
                mayusculas: .characters,
                corregir: false,
                tamano: 19
            )
            .accessibilityIdentifier(TaquillaIdsR8.cobroReferencia)
        } else {
            Button {
                conReferencia = true
            } label: {
                Text(CobroConTerminal.anotarReferencia)
                    .accessibilityIdentifier("taquilla.terminal.anotar-referencia")
                    .font(V4Taq.texto(17, .semibold))
                    .foregroundStyle(piel.tintaSuave)
                    .multilineTextAlignment(.center)
                    .frame(maxWidth: .infinity, minHeight: 48)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
        }
    }

    @ViewBuilder
    private var botones: some View {
        if !cobrada {
            if let error = modelo.errorRegistro {
                Text(error)
                    .font(V4Taq.texto(16, .semibold))
                    .foregroundStyle(piel.peligro)
                    .fixedSize(horizontal: false, vertical: true)
            }
            TaqBotonPrincipal(titulo: CobroConTerminal.yaCobre, alto: 64, tamano: 19) {
                conGracia { Task { await modelo.yaCobre() } }
            }
            .accessibilityIdentifier("taquilla.terminal.ya-cobre")
            TaqBotonSecundario(titulo: CobroConTerminal.noPaso, alto: 56, tamano: 19) {
                conGracia { preguntaNoPaso = true }
            }
            .accessibilityIdentifier("taquilla.terminal.no-paso")
        } else if registrando {
            TaqBotonPrincipal(titulo: CobroConTerminal.registrando, cargando: true, alto: 64, tamano: 19) {}
                .disabled(true)
        } else {
            TaqBotonPrincipal(titulo: CobroConTerminal.reintentar, alto: 64, tamano: 19) {
                Task { await modelo.reintentarRegistro() }
            }
            .accessibilityIdentifier("taquilla.terminal.reintentar")
            if modelo.sePuedeAnotar {
                TaqBotonSecundario(titulo: CobroConTerminal.anotar, alto: 56, tamano: 19) {
                    anotar = true
                }
                .accessibilityIdentifier("taquilla.terminal.anotar")
            }
        }
    }

    private func conGracia(_ accion: () -> Void) {
        guard GraciaDeCobro.aceptaElToque(abiertoEn: abiertoEn, ahora: ProcessInfo.processInfo.systemUptime) else { return }
        accion()
    }
}

/// La recién anotada: la caja ya está libre; se registra sola.
@MainActor
struct TaquillaPendienteView: View {
    @Environment(\.piel) private var piel
    let modelo: TaquillaVenderModelo
    let cobro: CobroEnTerminal
    let siguiente: () -> Void

    var body: some View {
        let c: V4Colores = piel.v4
        TaquillaPaginaDeTerminal(alVolver: siguiente) {
            TaquillaChipsDeTerminal(
                modelo: modelo, resumen: cobro.resumen, pendientes: modelo.cajaDeLaVenta?.cobrosAnotados.count ?? 0
            )
            TaquillaTarjetaDeVenta(resumen: cobro.resumen)
            VStack(spacing: 8) {
                TaquillaCirculoDeTerminal(icono: "clock.fill", fondo: c.warnBg, tinta: c.tx)
                Text(CobroConTerminal.pendiente)
                    .font(V4Taq.titulo(20))
                    .foregroundStyle(c.tx)
                    .multilineTextAlignment(.center)
                    .accessibilityAddTraits(.isHeader)
                Text(Formato.moneda(cobro.tarjeta))
                    .font(V4Taq.cifra(56))
                    .foregroundStyle(c.tx)
                    .lineLimit(1)
                    .minimumScaleFactor(0.5)
                TaquillaTextoCentrado(CobroConTerminal.referenciaDe(cobro.referencia, motivo: cobro.motivo), color: c.tx2)
                TaquillaTextoCentrado(
                    CobroConTerminal.pendienteSinBoletos + " " + CobroConTerminal.salenAlRegistrar, color: c.tx, peso: .bold
                )
            }
            .frame(maxWidth: .infinity)
            .padding(.top, 8)
            VStack(alignment: .leading, spacing: 6) {
                TaquillaVineta(CobroConTerminal.seRegistraSola)
                if let vence = Formato.fecha(cobro.resumen.venceIso), vence > Date() {
                    TaquillaVineta(CobroConTerminal.apartadosHasta(Formato.hora(vence)))
                }
                TaquillaVineta(CobroConTerminal.siNoSePuede)
                TaquillaVineta(CobroConTerminal.quedaAnotado)
            }
            .padding(.vertical, 4)
            TaquillaBoletosDeVenta(resumen: cobro.resumen, total: cobro.total, fija: false)
        } pie: {
            TaqBotonPrincipal(titulo: CobroConTerminal.siguienteVenta, alto: 64, tamano: 19) { siguiente() }
                .accessibilityIdentifier("taquilla.terminal.siguiente")
            TaqBotonSecundario(titulo: CobroConTerminal.reintentarAhora, alto: 56, tamano: 19) {
                Task { await modelo.revisarPendientes() }
            }
            .accessibilityIdentifier("taquilla.terminal.reintentar-ahora")
        }
    }
}

/// «¿Seguro que la terminal no cobró?»
@MainActor
struct TaquillaNoPasoHoja: View {
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar
    let confirmar: () -> Void

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                Text(CobroConTerminal.confirmarNoPaso)
                    .font(V4Taq.titulo(22))
                    .foregroundStyle(piel.tinta)
                    .accessibilityAddTraits(.isHeader)
                Text(CobroConTerminal.confirmarNoPasoDetalle)
                    .font(V4Taq.texto(17))
                    .foregroundStyle(piel.tintaSuave)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(20)
        }
        .background(piel.fondo.ignoresSafeArea())
        .safeAreaInset(edge: .bottom, spacing: 0) {
            TaquillaBarraInferior(enFilaApaisado: true) {
                TaqBotonPrincipal(titulo: CobroConTerminal.siNoCobro, alto: 64, tamano: 19) {
                    cerrar()
                    confirmar()
                }
                .accessibilityIdentifier("taquilla.terminal.si-no-cobro")
                TaqBotonSecundario(titulo: CobroConTerminal.volver, alto: 56, tamano: 19) { cerrar() }
            }
            .letraAcotada()
        }
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
    }
}

/// «Anotar para el gerente»: la referencia de la terminal o, si no la hay, el motivo.
@MainActor
struct TaquillaAnotarHoja: View {
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar
    let modelo: TaquillaVenderModelo
    let cobro: CobroEnTerminal

    @State private var referencia = ""
    @State private var motivo = ""
    @State private var error: String?

    var body: some View {
        ScrollViewReader { (proxy: ScrollViewProxy) in
            ScrollView {
                VStack(alignment: .leading, spacing: 12) {
                    Text(CobroConTerminal.anotarTitulo)
                        .font(V4Taq.titulo(22))
                        .foregroundStyle(piel.tinta)
                        .accessibilityAddTraits(.isHeader)
                    Text(CobroConTerminal.cobradosEnLaTerminal(Formato.moneda(cobro.tarjeta)))
                        .font(V4Taq.texto(17))
                        .foregroundStyle(piel.tintaSuave)
                    CampoBT(
                        titulo: CobroConTerminal.campoReferencia,
                        texto: Binding<String>(
                            get: { referencia },
                            set: {
                                referencia = String($0.filter { $0.isLetter || $0.isNumber }.prefix(12))
                                error = nil
                            }
                        ),
                        teclado: .asciiCapable,
                        mayusculas: .characters,
                        corregir: false,
                        tamano: 19
                    )
                    .accessibilityIdentifier("taquilla.terminal.referencia")
                    CampoBT(
                        titulo: CobroConTerminal.campoMotivo,
                        texto: Binding<String>(
                            get: { motivo },
                            set: {
                                motivo = String($0.prefix(80))
                                error = nil
                            }
                        ),
                        tamano: 19
                    )
                    .accessibilityIdentifier("taquilla.terminal.motivo")
                    Text(CobroConTerminal.ejemploMotivo)
                        .font(V4Taq.texto(15))
                        .foregroundStyle(piel.v4.tx3)
                    Text(CobroConTerminal.sinBoletos)
                        .font(V4Taq.texto(17, .bold))
                        .foregroundStyle(piel.tinta)
                    Text(CobroConTerminal.seReintenta)
                        .font(V4Taq.texto(17))
                        .foregroundStyle(piel.tintaSuave)
                    if let error {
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
        .safeAreaInset(edge: .bottom, spacing: 0) {
            TaquillaBarraInferior(enFilaApaisado: true) {
                TaqBotonPrincipal(titulo: CobroConTerminal.anotarYSeguir, alto: 64, tamano: 19) {
                    error = modelo.anotarParaElGerente(referencia: referencia, motivo: motivo)
                    if error == nil { cerrar() }
                }
                .accessibilityIdentifier("taquilla.terminal.anotar-y-seguir")
                TaqBotonSecundario(titulo: CobroConTerminal.volver, alto: 56, tamano: 19) { cerrar() }
            }
            .letraAcotada()
        }
        .presentationDetents([.large])
        .taquillaHojaAlta()
        .presentationDragIndicator(.visible)
        .onAppear {
            referencia = modelo.referenciaTarjeta.isEmpty ? (cobro.referencia ?? "") : modelo.referenciaTarjeta
        }
    }
}

// MARK: Piezas

/// «Cobrar» arriba (la flecha apagada mientras la venta esté fija), el contenido que se desplaza y los botones abajo.
@MainActor
struct TaquillaPaginaDeTerminal<Contenido: View, Pie: View>: View {
    @Environment(\.piel) private var piel
    let alVolver: (() -> Void)?
    @ViewBuilder var contenido: () -> Contenido
    @ViewBuilder var pie: () -> Pie

    var body: some View {
        ScrollViewReader { (proxy: ScrollViewProxy) in
            ScrollView {
                VStack(spacing: 10) {
                    barra
                    contenido()
                    TaquillaMarcaDeFin()
                }
                .padding(16)
                .columnaCentrada(maximo: MedidasEquipo.perfilMax)
            }
            .scrollDismissesKeyboard(.interactively)
            .desplazaAlAbrirElTeclado(proxy)
        }
        .safeAreaInset(edge: .bottom, spacing: 0) {
            TaquillaBarraInferior(enFilaApaisado: true) { pie() }
                .letraAcotada()
        }
        // Al escribir la referencia la hoja se desplaza sola: lo de arriba no debe quedar debajo del reloj.
        .scrimBarraEstado()
    }

    private var barra: some View {
        let c: V4Colores = piel.v4
        return HStack(spacing: 12) {
            Button {
                alVolver?()
            } label: {
                V4Glifo("caret-left", .negrita, tam: 20)
                    .foregroundStyle(c.tx)
                    .frame(width: 44, height: 44)
                    .background(Circle().fill(c.card))
            }
            .buttonStyle(V4EstiloPulsado())
            .disabled(alVolver == nil)
            .opacity(alVolver == nil ? 0.4 : 1)
            .accessibilityLabel(alVolver == nil ? "Volver no disponible" : "Volver")
            Text("Cobrar")
                .font(V4Taq.titulo(32))
                .foregroundStyle(c.tx)
                .lineLimit(1)
                .minimumScaleFactor(0.7)
                .accessibilityAddTraits(.isHeader)
            Spacer(minLength: 0)
        }
    }
}

/// «Apartado 4:12», «Sin red» y cuántas quedan por registrar.
@MainActor
struct TaquillaChipsDeTerminal: View {
    let modelo: TaquillaVenderModelo
    let resumen: ResumenDeCobro
    let pendientes: Int

    var body: some View {
        TimelineView(.periodic(from: Date(), by: 1)) { contexto in
            fila(ahora: contexto.date)
        }
    }

    private func segundos(ahora: Date) -> Int {
        if let apartado = modelo.apartadoEstado.apartado { return apartado.segundosRestantes(ahora: ahora) }
        guard let vence = Formato.fecha(resumen.venceIso) else { return 0 }
        return max(0, Int(vence.timeIntervalSince(ahora)))
    }

    private func fila(ahora: Date) -> some View {
        let quedan: Int = segundos(ahora: ahora)
        return HStack(spacing: 8) {
            if pendientes > 0 {
                V4Chip(texto: "\(pendientes) por registrar", tono: .aviso)
            } else if quedan > 0 {
                V4Chip(texto: String(format: "Apartado %d:%02d", quedan / 60, quedan % 60), tono: .aviso)
            }
            if modelo.cajaDeLaVenta?.sinSenal == true {
                V4Chip(texto: "Sin red", tono: .malo)
            }
            Spacer(minLength: 0)
        }
    }
}

/// Función y lugares de la venta congelada.
@MainActor
struct TaquillaTarjetaDeVenta: View {
    @Environment(\.piel) private var piel
    let resumen: ResumenDeCobro

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            if !resumen.funcion.isEmpty {
                Text(resumen.funcion)
                    .font(V4Taq.texto(15))
                    .foregroundStyle(piel.v4.tx2)
                    .fixedSize(horizontal: false, vertical: true)
            }
            Text(resumen.lugares)
                .font(V4Taq.texto(17, .semibold))
                .foregroundStyle(piel.v4.tx)
                .fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .taqTarjeta(piel, relleno: 16, radio: V4Radio.lg)
        .accessibilityElement(children: .combine)
    }
}

/// Los boletos de la venta con su cuenta; con la venta fija, el candado lo dice.
@MainActor
struct TaquillaBoletosDeVenta: View {
    @Environment(\.piel) private var piel
    let resumen: ResumenDeCobro
    let total: Double
    let fija: Bool

    var body: some View {
        let c: V4Colores = piel.v4
        VStack(alignment: .leading, spacing: 6) {
            Text(resumen.boletos == 1 ? "1 boleto" : "\(resumen.boletos) boletos")
                .font(V4Taq.texto(18, .bold))
                .foregroundStyle(c.tx)
            ForEach(Array(resumen.asientos.enumerated()), id: \.offset) { par in
                VStack(alignment: .leading, spacing: 0) {
                    Text(par.element).font(V4Taq.texto(17, .semibold)).foregroundStyle(c.tx)
                    if !resumen.zona.isEmpty { Text(resumen.zona).font(V4Taq.texto(15)).foregroundStyle(c.tx2) }
                }
                .padding(.vertical, 2)
            }
            if resumen.asientos.isEmpty && !resumen.zona.isEmpty {
                Text(resumen.zona).font(V4Taq.texto(15)).foregroundStyle(c.tx2)
            }
            Rectangle().fill(c.line).frame(height: 1)
            renglon("Boletos", Formato.moneda(resumen.subtotal))
            renglon("Cargo por servicio", Formato.moneda(resumen.cargos))
            if resumen.impuestos > 0.004 { renglon("Impuestos", Formato.moneda(resumen.impuestos)) }
            if resumen.descuento > 0.004 { renglon("Descuento", "-" + Formato.moneda(resumen.descuento)) }
            renglon("Total", Formato.moneda(total), grande: true)
            if fija {
                Rectangle().fill(c.line).frame(height: 1)
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    Image(systemName: "lock.fill").foregroundStyle(c.tx2).accessibilityHidden(true)
                    Text(CobroConTerminal.ventaFija)
                        .font(V4Taq.texto(16))
                        .foregroundStyle(c.tx2)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .padding(.top, 4)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .taqTarjeta(piel, relleno: 16, radio: V4Radio.xl)
    }

    private func renglon(_ titulo: String, _ valor: String, grande: Bool = false) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            Text(titulo)
                .font(V4Taq.texto(grande ? 19 : 16, grande ? .bold : .regular))
                .foregroundStyle(grande ? piel.v4.tx : piel.v4.tx2)
            Spacer(minLength: 8)
            Text(valor)
                .font(V4Taq.cifra(grande ? 22 : 17, grande ? .bold : .regular))
                .foregroundStyle(piel.v4.tx)
                .lineLimit(1)
                .minimumScaleFactor(0.6)
        }
        .accessibilityElement(children: .combine)
    }
}

struct TaquillaCirculoDeTerminal: View {
    let icono: String
    let fondo: Color
    let tinta: Color

    var body: some View {
        Image(systemName: icono)
            .font(.system(size: 28, weight: .semibold))
            .foregroundStyle(tinta)
            .frame(width: 64, height: 64)
            .background(Circle().fill(fondo))
            .accessibilityHidden(true)
    }
}

struct TaquillaTextoCentrado: View {
    let texto: String
    let color: Color
    var peso: Font.Weight = .regular

    init(_ texto: String, color: Color, peso: Font.Weight = .regular) {
        self.texto = texto
        self.color = color
        self.peso = peso
    }

    var body: some View {
        Text(texto)
            .font(V4Taq.texto(17, peso))
            .foregroundStyle(color)
            .multilineTextAlignment(.center)
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity)
    }
}

@MainActor
struct TaquillaVineta: View {
    @Environment(\.piel) private var piel
    let texto: String

    init(_ texto: String) {
        self.texto = texto
    }

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            Text("•").accessibilityHidden(true)
            Text(texto).fixedSize(horizontal: false, vertical: true)
        }
        .font(V4Taq.texto(17))
        .foregroundStyle(piel.v4.tx2)
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 4)
    }
}
